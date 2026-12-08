import 'dotenv/config';
import express from 'express';
import type { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/heic',
  'image/heif',
]);

interface ExtractCardBillRequest {
  imageBase64?: unknown;
  mimeType?: unknown;
  cardName?: unknown;
  activeMonth?: unknown;
  knownMonths?: unknown;
}

interface ExtractedBillEntryRaw {
  rawMonthText?: string;
  dueDateText?: string;
  billingThaiMonth?: string;
  dueThaiMonth?: string;
  amount?: number;
  isPaid?: boolean;
  confidence?: string;
}

interface ExtractCardBillResponse {
  detectedSource?: string;
  summaryNote?: string;
  statementTotalUsed?: number;
  minimumPayment?: number;
  entries?: ExtractedBillEntryRaw[];
}

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function validateImageRequestBody(rawBody: unknown):
  | {
      ok: true;
      cleanBase64: string;
      mimeType: string;
      cardName: string;
      activeMonth: string;
      knownMonths: string[];
    }
  | { ok: false; status: number; error: string } {
  const body = (rawBody || {}) as ExtractCardBillRequest;
  const rawBase64Input =
    typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';
  let mimeType =
    typeof body.mimeType === 'string' ? body.mimeType.trim().toLowerCase() : '';

  let cleanBase64 = rawBase64Input;
  const dataUrlMatch = /^data:([a-zA-Z0-9/+.-]+);base64,(.+)$/.exec(
    rawBase64Input
  );
  if (dataUrlMatch) {
    if (!mimeType) {
      mimeType = dataUrlMatch[1].toLowerCase();
    }
    cleanBase64 = dataUrlMatch[2];
  }

  if (mimeType === 'image/jpg') {
    mimeType = 'image/jpeg';
  }

  if (!cleanBase64 || !mimeType || !ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    return {
      ok: false,
      status: 400,
      error: 'รองรับเฉพาะไฟล์รูปภาพ PNG, JPG, WEBP หรือ HEIC เท่านั้น',
    };
  }

  cleanBase64 = cleanBase64.replace(/\s+/g, '');
  if (
    cleanBase64.length > 14_000_000 ||
    !/^[A-Za-z0-9+/=]+$/.test(cleanBase64)
  ) {
    return {
      ok: false,
      status: 400,
      error: 'ไฟล์รูปภาพไม่ถูกต้องหรือมีขนาดใหญ่เกินไป (สูงสุด 10 MB)',
    };
  }

  const cardName =
    typeof body.cardName === 'string'
      ? body.cardName.trim().slice(0, 80)
      : '';
  const activeMonth =
    typeof body.activeMonth === 'string'
      ? body.activeMonth.trim().slice(0, 24)
      : '';
  const knownMonths = Array.isArray(body.knownMonths)
    ? body.knownMonths
        .filter((item): item is string => typeof item === 'string')
        .map((item) => item.trim().slice(0, 24))
        .filter(Boolean)
        .slice(0, 24)
    : [];

  return {
    ok: true,
    cleanBase64,
    mimeType,
    cardName,
    activeMonth,
    knownMonths,
  };
}

async function generateGeminiStructuredJson(
  ai: GoogleGenAI,
  mimeType: string,
  cleanBase64: string,
  promptText: string,
  responseSchema: Record<string, unknown>
) {
  let response = null;
  const candidateModels = ['gemini-4-hydrogen', 'gemini-3.1-flash-lite'];
  let lastErr: unknown = null;

  for (const modelName of candidateModels) {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        response = await ai.models.generateContent({
          model: modelName,
          contents: {
            parts: [
              {
                inlineData: {
                  mimeType,
                  data: cleanBase64,
                },
              },
              {
                text: promptText,
              },
            ],
          },
          config: {
            responseMimeType: 'application/json',
            responseSchema,
          },
        });
        lastErr = null;
        break;
      } catch (attemptErr: unknown) {
        lastErr = attemptErr;
        const code =
          typeof attemptErr === 'object' &&
          attemptErr !== null &&
          'status' in attemptErr
            ? Number((attemptErr as { status?: unknown }).status)
            : 0;
        const isRetryable =
          code === 503 || code === 500 || code === 429 || code === 502;
        if (!isRetryable) {
          throw attemptErr;
        }
        if (attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
      }
    }
    if (response) break;
  }

  if (!response) {
    throw lastErr || new Error('Empty Gemini response');
  }
  return response;
}

function respondGeminiError(res: Response, err: unknown, fallbackLabel: string) {
  const msg =
    err instanceof Error ? err.message : fallbackLabel;
  const errStatus =
    typeof err === 'object' && err !== null && 'status' in err
      ? Number((err as { status?: unknown }).status)
      : 0;
  console.error(`${fallbackLabel}:`, errStatus, msg);
  const lower = msg.toLowerCase();
  if (
    errStatus === 403 ||
    lower.includes('api key') ||
    lower.includes('api_key') ||
    lower.includes('permission') ||
    lower.includes('unauthenticated') ||
    lower.includes('insufficient authentication')
  ) {
    res.status(403).json({
      error:
        'การยืนยันสิทธิ์ Gemini API ไม่สำเร็จ กรุณาตรวจสอบ GEMINI_API_KEY ใน Settings > Secrets',
    });
    return;
  }
  if (
    errStatus === 429 ||
    lower.includes('quota') ||
    lower.includes('429') ||
    lower.includes('exhausted')
  ) {
    res.status(429).json({
      error: 'ใช้งานโควตาอ่านรูปภาพเต็มชั่วคราว กรุณารอสักครู่แล้วลองใหม่',
    });
    return;
  }
  if (errStatus === 503 || lower.includes('unavailable') || lower.includes('high demand')) {
    res.status(503).json({
      error:
        'ระบบอ่านรูปภาพ AI กำลังหนาแน่นชั่วคราว (503)',
    });
    return;
  }
  if (errStatus === 404 || lower.includes('not_found') || lower.includes('not found')) {
    res.status(502).json({
      error: 'ไม่พบโมเดลอ่านรูปภาพที่ระบุบนเซิร์ฟเวอร์',
    });
    return;
  }
  res.status(500).json({
    error: `${fallbackLabel} (${errStatus || 'server error'})`,
  });
}

async function startServer() {
  const app = express();
  const PORT = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/extract-card-bill', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์',
      });
      return;
    }

    const validated = validateImageRequestBody(req.body);
    if (!validated.ok) {
      res.status(validated.status).json({ error: validated.error });
      return;
    }

    const { cleanBase64, mimeType, cardName, activeMonth, knownMonths } = validated;

    const promptText = [
      'วิเคราะห์รูปภาพหน้าจอบิล/ยอดเรียกเก็บจากแอปการเงิน บัตรเครดิต หรือ SPayLater ของประเทศไทย แล้วดึงข้อมูลยอดเงินรายเดือนและยอดบิลออกมาเป็น JSON ตาม schema',
      cardName ? `ชื่อบัตรเป้าหมาย: "${cardName}"` : '',
      activeMonth ? `เดือนปัจจุบันในแผนของผู้ใช้: "${activeMonth}"` : '',
      knownMonths.length > 0
        ? `ตัวอย่างรูปแบบชื่อเดือนในแอป (ตัวย่อไทย + พ.ศ. 2 หลัก): ${knownMonths.join(', ')}`
        : 'รูปแบบชื่อเดือนไทยในแอปใช้ "ม.ค. 70", "ก.พ. 70", "มี.ค. 70", "ธ.ค. 69" (พ.ศ. = ค.ศ. + 543 ตัดเอา 2 หลักท้าย)',
      'หลักการอ่านสำคัญ:',
      '1) หากภาพเป็นรายการบิลหลายเดือน (เช่น ธ.ค., ม.ค., ก.พ., มี.ค. พร้อมวันครบกำหนดและสถานะ ยังไม่ได้ชำระ/ชำระเงินแล้ว) ให้ใส่ครบทุกเดือนที่เห็นใน entries',
      '2) การหาปี พ.ศ. 2 หลักของ billingThaiMonth: ดูความสัมพันธ์ระหว่างชื่อเดือนรอบบิลกับวันครบกำหนด เช่น รอบบิล "ธ.ค." แต่วันครบกำหนดชำระ "01 ม.ค. 2027" แสดงว่ารอบบิลคือ ธันวาคม ค.ศ. 2026 = พ.ศ. 2569 -> billingThaiMonth = "ธ.ค. 69" และ dueThaiMonth = "ม.ค. 70" ส่วนรอบบิล "ม.ค." ครบกำหนด "01 ก.พ. 2027" -> billingThaiMonth = "ม.ค. 70" และ dueThaiMonth = "ก.พ. 70"',
      '3) ใช้ยอดเงินหลักที่ต้องชำระของแต่ละเดือน (เช่น ฿5,834.68 -> 5834.68) รักษาทศนิยมให้ครบถ้วน ไม่ต้องใส่คอมมาหรือสัญลักษณ์ ฿',
      '4) isPaid = true เฉพาะรายการที่ระบุชัดว่า "ชำระเงินแล้ว" / "จ่ายแล้ว" / "Paid" และ false สำหรับ "ยังไม่ได้ชำระ" / "รอชำระ" / "Unpaid"',
      '5) หากภาพแสดงแค่บิลเดือนเดียวหรือสรุปยอดบัตร (เช่น ยอดคงค้างรวม หรือยอดขั้นต่ำที่ต้องชำระ) ให้ใส่ใน entries 1 รายการ (อิงเดือนที่เห็นในภาพหรือเดือนปัจจุบัน) และระบุ statementTotalUsed / minimumPayment หากมีแสดงชัดเจนในภาพ (ถ้าไม่แสดงให้ใส่ 0)',
      '6) ถ้าอ่านค่าไม่ชัดเจนให้ระบุ confidence เป็น "medium" หรือ "low" และห้ามเดาตัวเลขที่ไม่มีในภาพ',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const response = await generateGeminiStructuredJson(
        ai,
        mimeType,
        cleanBase64,
        promptText,
        {
          type: Type.OBJECT,
          properties: {
            detectedSource: {
              type: Type.STRING,
              description:
                'ชื่อบริการ/บัตรที่ตรวจพบในภาพ เช่น SPayLater, KTC, กสิกรไทย',
            },
            summaryNote: {
              type: Type.STRING,
              description: 'สรุปสั้นๆ ภาษาไทยว่าตรวจพบกี่รายการ',
            },
            statementTotalUsed: {
              type: Type.NUMBER,
              description: 'ยอดใช้จ่ายคงค้างรวมในบัตรหากมีระบุในภาพ มิฉะนั้น 0',
            },
            minimumPayment: {
              type: Type.NUMBER,
              description: 'ยอดชำระขั้นต่ำหากมีระบุในภาพ มิฉะนั้น 0',
            },
            entries: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  rawMonthText: {
                    type: Type.STRING,
                    description: 'ข้อความเดือนที่อ่านได้จากภาพ เช่น ธ.ค., ม.ค.',
                  },
                  dueDateText: {
                    type: Type.STRING,
                    description: 'วันครบกำหนดชำระที่อ่านได้จากภาพ เช่น 01 ม.ค. 2027',
                  },
                  billingThaiMonth: {
                    type: Type.STRING,
                    description: 'เดือนรอบบิลในรูปแบบแอป เช่น ธ.ค. 69, ม.ค. 70',
                  },
                  dueThaiMonth: {
                    type: Type.STRING,
                    description: 'เดือนวันครบกำหนดในรูปแบบแอป เช่น ม.ค. 70',
                  },
                  amount: {
                    type: Type.NUMBER,
                    description: 'จำนวนเงินของเดือนนั้นเป็นตัวเลข',
                  },
                  isPaid: {
                    type: Type.BOOLEAN,
                    description: 'สถานะชำระเงินแล้วหรือไม่',
                  },
                  confidence: {
                    type: Type.STRING,
                    description: 'ระดับความมั่นใจ high, medium หรือ low',
                  },
                },
              },
            },
          },
        }
      );

      const jsonText = (response.text ?? '{}').trim();
      let parsed: ExtractCardBillResponse;
      try {
        parsed = JSON.parse(jsonText) as ExtractCardBillResponse;
      } catch {
        res.status(502).json({
          error: 'ไม่สามารถแปลงผลลัพธ์จากรูปภาพได้ กรุณาลองใหม่อีกครั้ง',
        });
        return;
      }

      const cleanEntries = Array.isArray(parsed.entries)
        ? parsed.entries
            .map((entry) => ({
              rawMonthText: String(entry.rawMonthText || '').trim(),
              dueDateText: String(entry.dueDateText || '').trim(),
              billingThaiMonth: String(entry.billingThaiMonth || '').trim(),
              dueThaiMonth: String(entry.dueThaiMonth || '').trim(),
              amount: Math.max(
                0,
                Math.round((Number(entry.amount) || 0) * 100) / 100
              ),
              isPaid: Boolean(entry.isPaid),
              confidence:
                entry.confidence === 'low' || entry.confidence === 'medium'
                  ? entry.confidence
                  : 'high',
            }))
            .filter((entry) => entry.amount > 0 || entry.rawMonthText !== '')
        : [];

      res.json({
        detectedSource: String(parsed.detectedSource || '').trim(),
        summaryNote: String(parsed.summaryNote || '').trim(),
        statementTotalUsed: Math.max(
          0,
          Math.round((Number(parsed.statementTotalUsed) || 0) * 100) / 100
        ),
        minimumPayment: Math.max(
          0,
          Math.round((Number(parsed.minimumPayment) || 0) * 100) / 100
        ),
        entries: cleanEntries,
      });
    } catch (err: unknown) {
      respondGeminiError(res, err, 'อ่านรูปภาพบิลไม่สำเร็จ');
    }
  });

  app.post('/api/extract-slip', async (req: Request, res: Response) => {
    const ai = getGeminiClient();
    if (!ai) {
      res.status(503).json({
        error: 'ยังไม่ได้ตั้งค่า GEMINI_API_KEY บนเซิร์ฟเวอร์',
      });
      return;
    }

    const validated = validateImageRequestBody(req.body);
    if (!validated.ok) {
      res.status(validated.status).json({ error: validated.error });
      return;
    }

    const { cleanBase64, mimeType, activeMonth, knownMonths } = validated;

    const promptText = [
      'อ่านสลิปการโอนเงิน / สแกนจ่าย / ใบเสร็จชำระเงินของประเทศไทย (เช่น K PLUS, SCB, Krungthai NEXT, กรุงเทพ, กรุงศรี, ttb, PromptPay, TrueMoney) แล้วสกัดข้อมูลสำคัญออกมาเป็น JSON',
      activeMonth ? `เดือนปัจจุบันในแอป: "${activeMonth}"` : '',
      knownMonths.length > 0
        ? `รูปแบบชื่อเดือนในแอป: ${knownMonths.join(', ')}`
        : 'รูปแบบชื่อเดือนใช้ "ธ.ค. 69", "ม.ค. 70"',
      'ข้อกำหนด:',
      '1) amount = จำนวนเงินที่จ่าย/โอนจริงเป็นตัวเลข (ไม่เอาค่าธรรมเนียม 0.00 หรือรหัสอ้างอิง)',
      '2) recipientName = ชื่อผู้รับเงิน / ร้านค้า / บริษัท / Biller ที่ได้รับเงิน (ฝั่ง "ไปยัง" หรือร้านค้า)',
      '3) memo = บันทึกช่วยจำหรือหมายเหตุที่ผู้โอนพิมพ์ไว้ในสลิป (ถ้ามี)',
      '4) suggestedName = ชื่อรายการค่าใช้จ่ายภาษาไทยที่สั้นกระชับเหมาะสม (เช่น ถ้ามีบันทึกช่วยจำชัดเจนให้ใช้เป็นชื่อรายการ หรือสรุปจากชื่อร้าน/ผู้รับ)',
      '5) bankOrWallet = ชื่อธนาคาร/กระเป๋าเงินที่ใช้จ่าย เช่น K PLUS, SCB, กรุงไทย, TrueMoney',
      '6) dateText = วันที่และเวลาในสลิปที่อ่านได้, detectedMonth = เดือน พ.ศ. 2 หลัก เช่น "ธ.ค. 69"',
    ]
      .filter(Boolean)
      .join('\n');

    try {
      const response = await generateGeminiStructuredJson(
        ai,
        mimeType,
        cleanBase64,
        promptText,
        {
          type: Type.OBJECT,
          properties: {
            amount: { type: Type.NUMBER, description: 'จำนวนเงินที่โอน/จ่ายจริง' },
            suggestedName: { type: Type.STRING, description: 'ชื่อรายการค่าใช้จ่ายแนะนำ' },
            recipientName: { type: Type.STRING, description: 'ชื่อผู้รับเงิน/ร้านค้า' },
            memo: { type: Type.STRING, description: 'บันทึกช่วยจำในสลิป' },
            bankOrWallet: { type: Type.STRING, description: 'ธนาคารหรือกระเป๋าเงิน' },
            dateText: { type: Type.STRING, description: 'วันที่และเวลาในสลิป' },
            detectedMonth: { type: Type.STRING, description: 'เดือนในรูปแบบแอป เช่น ธ.ค. 69' },
            confidence: { type: Type.STRING, description: 'high, medium หรือ low' },
          },
        }
      );

      const jsonText = (response.text ?? '{}').trim();
      const parsed = JSON.parse(jsonText) as Record<string, unknown>;
      const rawAmt =
        typeof parsed.amount === 'string'
          ? Number(parsed.amount.replace(/[^\d.]/g, ''))
          : Number(parsed.amount);
      const cleanRecipient = String(parsed.recipientName || '').trim();
      const cleanMemo = String(parsed.memo || '').trim();
      const cleanSuggested =
        String(parsed.suggestedName || '').trim() ||
        cleanMemo ||
        cleanRecipient;
      res.json({
        amount: Math.max(
          0,
          Math.round(((Number.isFinite(rawAmt) ? rawAmt : 0) || 0) * 100) / 100
        ),
        suggestedName: cleanSuggested,
        recipientName: cleanRecipient,
        memo: cleanMemo,
        bankOrWallet: String(parsed.bankOrWallet || '').trim(),
        dateText: String(parsed.dateText || '').trim(),
        detectedMonth: String(parsed.detectedMonth || '').trim() || activeMonth,
        confidence:
          parsed.confidence === 'low' || parsed.confidence === 'medium'
            ? parsed.confidence
            : 'high',
      });
    } catch (err: unknown) {
      respondGeminiError(res, err, 'อ่านสลิปไม่สำเร็จ');
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, ws: { server: httpServer } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

void startServer();
