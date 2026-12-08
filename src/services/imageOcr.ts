import { BudgetCategory, EssentialSubcategory, ExpenseItem } from '../types/budget';
import {
  THAI_MONTHS_SHORT,
  detectEssentialSubcategory,
  parseThaiMonthIndex,
} from '../data/defaultBudget';

export type OcrEngineUsed = 'ai' | 'ocr';

export interface OcrProgressInfo {
  stage: 'uploading' | 'preparing' | 'recognizing' | 'parsing';
  progress: number; // 0..100
  message: string;
}

export interface RawExtractedBillEntry {
  rawMonthText: string;
  dueDateText: string;
  billingThaiMonth: string;
  dueThaiMonth: string;
  amount: number;
  isPaid: boolean;
  confidence: 'high' | 'medium' | 'low';
}

export interface CardBillExtractionResult {
  detectedSource: string;
  summaryNote: string;
  statementTotalUsed: number;
  minimumPayment: number;
  entries: RawExtractedBillEntry[];
  engineUsed: OcrEngineUsed;
  rawText?: string;
}

export interface PaymentSlipExtractionResult {
  amount: number;
  suggestedName: string;
  recipientName: string;
  memo: string;
  bankOrWallet: string;
  dateText: string;
  detectedMonth: string;
  note: string;
  suggestedCategory: BudgetCategory;
  suggestedSubCategory?: EssentialSubcategory;
  isPaidDefault: boolean;
  confidence: 'high' | 'medium' | 'low';
  engineUsed: OcrEngineUsed;
  rawText?: string;
}

interface TesseractSymbolLike {
  text?: string;
  bbox?: { x0: number; y0: number; x1: number; y1: number };
}

interface TesseractWordLike {
  text?: string;
  bbox?: { x0: number; y0: number; x1: number; y1: number };
  symbols?: TesseractSymbolLike[];
}

interface TesseractLineLike {
  text?: string;
  bbox?: { x0: number; y0: number; x1: number; y1: number };
  words?: TesseractWordLike[];
}

// Re-use a single Tesseract worker across scans so Thai+Eng traineddata only loads once per session.
let workerPromise: Promise<import('tesseract.js').Worker> | null = null;
let workerQueue: Promise<unknown> = Promise.resolve();
let activeProgressListener: ((pct: number, status: string) => void) | null = null;

function isStaticOnlyHostname(): boolean {
  if (typeof window === 'undefined') return false;
  const host = (window.location.hostname || '').toLowerCase();
  return (
    host.endsWith('.github.io') ||
    host === 'github.io' ||
    host.endsWith('.pages.dev') ||
    host.endsWith('.netlify.app') ||
    window.location.protocol === 'file:'
  );
}

export function isAcceptedImageFile(file: File): boolean {
  if (!file) return false;
  if (file.type && file.type.startsWith('image/')) return true;
  if (/\.(png|jpe?g|webp|gif|bmp|heic|heif)$/i.test(file.name || '')) {
    return true;
  }
  // Some mobile browsers leave file.type empty for photo-library picks
  return !file.type;
}

function getLocalOcrAssetPaths(): {
  workerPath: string;
  corePath: string;
  langPath: string;
} | null {
  if (typeof window === 'undefined') return null;
  try {
    if (typeof import.meta !== 'undefined' && typeof import.meta.url === 'string' && /\/assets\//.test(import.meta.url)) {
      return {
        workerPath: new URL('../ocr/worker.min.js', import.meta.url).href,
        corePath: new URL('../ocr', import.meta.url).href,
        langPath: new URL('../ocr/lang', import.meta.url).href,
      };
    }
    const baseHref =
      (typeof document !== 'undefined' && document.baseURI) ||
      window.location.href;
    return {
      workerPath: new URL('ocr/worker.min.js', baseHref).href,
      corePath: new URL('ocr', baseHref).href,
      langPath: new URL('ocr/lang', baseHref).href,
    };
  } catch {
    return null;
  }
}

async function createWorkerWithTimeout(
  createFn: () => Promise<import('tesseract.js').Worker>,
  timeoutMs = 45000
): Promise<import('tesseract.js').Worker> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      createFn(),
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(new Error('หมดเวลาโหลดระบบอ่านภาษาไทย (Timeout)'));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

async function getSharedTesseractWorker(): Promise<import('tesseract.js').Worker> {
  if (!workerPromise) {
    workerPromise = (async () => {
      const { createWorker } = await import('tesseract.js');
      const localPaths = getLocalOcrAssetPaths();

      const buildLogger = () => (m: { progress?: number; status?: string }) => {
        if (activeProgressListener) {
          const p =
            typeof m?.progress === 'number' ? Math.round(m.progress * 100) : 0;
          activeProgressListener(p, String(m?.status || ''));
        }
      };

      // 1) Try same-origin self-hosted OCR assets first (zero cross-origin CDN / iOS Safari Blob Worker issues)
      if (localPaths) {
        let localReject: ((err: unknown) => void) | null = null;
        try {
          const localWorker = await createWorkerWithTimeout(
            () =>
              new Promise((resolve, reject) => {
                localReject = reject;
                createWorker(['tha', 'eng'], 1, {
                  workerPath: localPaths.workerPath,
                  workerBlobURL: false,
                  corePath: localPaths.corePath,
                  langPath: localPaths.langPath,
                  cacheMethod: 'write',
                  logger: buildLogger(),
                  errorHandler: (err) => {
                    localReject?.(
                      err instanceof Error ? err : new Error(String(err || 'OCR worker error'))
                    );
                  },
                })
                  .then(resolve)
                  .catch(reject);
              }),
            40000
          );
          return localWorker;
        } catch (localErr) {
          console.warn('Local OCR worker init failed, trying CDN fallback:', localErr);
        }
      }

      // 2) Fallback to CDN worker if local ocr/ assets are unavailable
      let cdnReject: ((err: unknown) => void) | null = null;
      const cdnWorker = await createWorkerWithTimeout(
        () =>
          new Promise((resolve, reject) => {
            cdnReject = reject;
            createWorker(['tha', 'eng'], 1, {
              cacheMethod: 'write',
              logger: buildLogger(),
              errorHandler: (err) => {
                cdnReject?.(
                  err instanceof Error ? err : new Error(String(err || 'CDN OCR worker error'))
                );
              },
            })
              .then(resolve)
              .catch(reject);
          }),
        45000
      );
      return cdnWorker;
    })().catch((err) => {
      workerPromise = null;
      throw err;
    });
  }
  return workerPromise;
}

export async function prepareImageDataUrl(
  file: File
): Promise<{ base64: string; mimeType: string; previewUrl: string }> {
  const previewUrl = URL.createObjectURL(file);
  const fallbackRead = (): Promise<{
    base64: string;
    mimeType: string;
    previewUrl: string;
  }> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        const result = String(reader.result || '');
        const commaIdx = result.indexOf(',');
        const base64 = commaIdx >= 0 ? result.slice(commaIdx + 1) : result;
        resolve({
          base64,
          mimeType: file.type || 'image/jpeg',
          previewUrl,
        });
      };
      reader.onerror = () => reject(new Error('อ่านไฟล์รูปภาพไม่สำเร็จ'));
      reader.readAsDataURL(file);
    });

  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return fallbackRead();
  }

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode failed'));
      el.src = previewUrl;
    });

    const maxDim = 1800;
    const longest = Math.max(img.naturalWidth || 0, img.naturalHeight || 0);
    if (longest <= 0) {
      return fallbackRead();
    }

    const scale = longest > maxDim ? maxDim / longest : 1;
    const targetW = Math.max(1, Math.round(img.naturalWidth * scale));
    const targetH = Math.max(1, Math.round(img.naturalHeight * scale));

    if (
      scale === 1 &&
      file.size <= 2_500_000 &&
      (file.type === 'image/png' ||
        file.type === 'image/jpeg' ||
        file.type === 'image/webp')
    ) {
      return fallbackRead();
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return fallbackRead();
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const outMime =
      file.type === 'image/png' && file.size <= 1_200_000 ? 'image/png' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(outMime, 0.92);
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    return { base64, mimeType: outMime, previewUrl };
  } catch {
    return fallbackRead();
  }
}

async function prepareInputForTesseract(file: File): Promise<File | Blob> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return file;
  }
  const tmpUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('decode failed'));
      el.src = tmpUrl;
    });
    const w = img.naturalWidth || 0;
    const h = img.naturalHeight || 0;
    if (w <= 0 || h <= 0) return file;

    // Upscale small mobile thumbnails or clamp ultra-huge photos so Tesseract reads Thai glyphs cleanly
    const longest = Math.max(w, h);
    let scale = 1;
    if (longest < 1000) {
      scale = Math.min(2, 1200 / longest);
    } else if (longest > 2400) {
      scale = 2400 / longest;
    }

    const needsCanvas =
      scale !== 1 ||
      (file.type !== 'image/png' && file.type !== 'image/jpeg');

    if (!needsCanvas) {
      return file;
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const pngBlob = await new Promise<Blob | null>((resolve) => {
      try {
        canvas.toBlob((blob) => resolve(blob), 'image/png');
      } catch {
        resolve(null);
      }
    });
    return pngBlob || file;
  } catch {
    return file;
  } finally {
    URL.revokeObjectURL(tmpUrl);
  }
}

function reconstructLineTextWithBahtFix(line: TesseractLineLike): string {
  const words = Array.isArray(line.words) ? line.words : [];
  const baseLineText = String(line.text || '');
  if (words.length === 0) {
    return baseLineText;
  }

  const replacements: Array<[string, string]> = [];
  for (const word of words) {
    const rawWord = String(word.text || '');
    const syms = Array.isArray(word.symbols) ? word.symbols : [];
    // Detect misread Thai Baht symbol "฿" -> Tesseract often outputs "8" or "B" before numbers like "85,834.68" or "B1,066.65".
    // True "฿" glyph has vertical stroke extending both above cap-height and below baseline (~12–25% taller than adjacent digits).
    if (
      syms.length >= 4 &&
      /^[8BS$][\d,]+(?:\.\d{1,2})?$/.test(rawWord)
    ) {
      const s0 = syms[0];
      const digitSyms = syms
        .slice(1)
        .filter((s) => /^\d$/.test(String(s.text || '')) && s.bbox);
      if (s0?.bbox && digitSyms.length >= 2) {
        const s0Height = s0.bbox.y1 - s0.bbox.y0;
        const digitHeights = digitSyms
          .map((s) => s.bbox!.y1 - s.bbox!.y0)
          .sort((a, b) => a - b);
        const digitY0s = digitSyms
          .map((s) => s.bbox!.y0)
          .sort((a, b) => a - b);
        const digitY1s = digitSyms
          .map((s) => s.bbox!.y1)
          .sort((a, b) => a - b);

        const mid = Math.floor(digitHeights.length / 2);
        const medH = digitHeights[mid];
        const medY0 = digitY0s[mid];
        const medY1 = digitY1s[mid];

        const isTallerGlyph =
          medH > 0 &&
          s0Height >= medH * 1.11 &&
          s0.bbox.y0 <= medY0 - 1 &&
          s0.bbox.y1 >= medY1 + 1;

        const isLeadingNonDigitCurrency = /^[BS$]$/.test(String(s0.text || ''));

        if (isTallerGlyph || isLeadingNonDigitCurrency) {
          replacements.push([rawWord, `฿${rawWord.slice(1)}`]);
        }
      } else if (/^B[\d,]+(?:\.\d{1,2})?$/.test(rawWord)) {
        replacements.push([rawWord, `฿${rawWord.slice(1)}`]);
      }
    }
  }

  let out = baseLineText || words.map((w) => String(w.text || '')).join('');
  for (const [from, to] of replacements) {
    out = out.replace(from, to);
  }
  return out;
}

function extractLinesFromTesseractData(data: unknown): {
  lines: string[];
  rawText: string;
} {
  const d = (data || {}) as {
    text?: string;
    blocks?: Array<{
      paragraphs?: Array<{
        lines?: TesseractLineLike[];
      }>;
    }>;
  };

  const lines: string[] = [];
  if (Array.isArray(d.blocks)) {
    for (const block of d.blocks) {
      for (const para of block.paragraphs || []) {
        for (const line of para.lines || []) {
          const reconstructed = reconstructLineTextWithBahtFix(line).trim();
          if (reconstructed) {
            lines.push(reconstructed);
          }
        }
      }
    }
  }

  if (lines.length === 0 && typeof d.text === 'string') {
    d.text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .forEach((l) => lines.push(l));
  }

  const rawText = lines.length > 0 ? lines.join('\n') : String(d.text || '');
  return { lines, rawText };
}

async function runBrowserTesseractOcr(
  file: File,
  onProgress?: (info: OcrProgressInfo) => void
): Promise<{ lines: string[]; rawText: string }> {
  const task = workerQueue.then(async () => {
    onProgress?.({
      stage: 'preparing',
      progress: 8,
      message: 'กำลังเตรียมระบบอ่านภาษาไทยในเบราว์เซอร์...',
    });

    const input = await prepareInputForTesseract(file);

    activeProgressListener = (pct, status) => {
      if (status.includes('recognizing text')) {
        const mapped = Math.min(94, 25 + Math.round(pct * 0.68));
        onProgress?.({
          stage: 'recognizing',
          progress: mapped,
          message: `กำลังอ่านข้อความในรูปภาพ ${pct}%`,
        });
      } else if (status.includes('loading') || status.includes('initializing')) {
        onProgress?.({
          stage: 'preparing',
          progress: Math.min(24, 10 + Math.round(pct * 0.14)),
          message: 'กำลังโหลดพจนานุกรมภาษาไทย–อังกฤษ (ครั้งแรกครั้งเดียว)...',
        });
      }
    };

    try {
      const worker = await getSharedTesseractWorker();
      onProgress?.({
        stage: 'recognizing',
        progress: 26,
        message: 'กำลังสแกนข้อความและตัวเลขในรูปภาพ...',
      });
      const res = await worker.recognize(input, {}, { blocks: true, text: true });
      onProgress?.({
        stage: 'parsing',
        progress: 96,
        message: 'กำลังจัดหมวดหมู่ข้อมูลจากข้อความที่อ่านได้...',
      });
      return extractLinesFromTesseractData(res?.data);
    } finally {
      activeProgressListener = null;
    }
  });

  workerQueue = task.catch(() => undefined);
  return task;
}

function normalizeThaiOcrText(raw: string): string {
  // Normalize Unicode NFC and collapse stray combining vowel/tone noise inside Thai month abbreviations (e.g. "ก.ุพ." -> "ก.พ.")
  let text = String(raw || '').normalize('NFC');
  // Convert Thai digits ๐-๙ to Arabic 0-9
  const thaiDigits = '๐๑๒๓๔๕๖๗๘๙';
  text = text.replace(/[๐-๙]/g, (ch) => String(thaiDigits.indexOf(ch)));
  // Collapse sara am decomposed form (ํ + า) into ำ
  text = text.replace(/\u0e4d\u0e32/g, '\u0e33');

  const monthAbbrevFixes: Array<[RegExp, string]> = [
    [/ม\s*\.\s*[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]*\s*ค\s*\./g, 'ม.ค.'],
    [/ก\s*\.\s*[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]*\s*พ\s*\./g, 'ก.พ.'],
    [/มี\s*\.\s*[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]*\s*ค\s*\./g, 'มี.ค.'],
    [/เม\s*\.\s*[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]*\s*ย\s*\./g, 'เม.ย.'],
    [/พ\s*\.\s*[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]*\s*ค\s*\./g, 'พ.ค.'],
    [/มิ\s*\.\s*[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]*\s*ย\s*\./g, 'มิ.ย.'],
    [/ก\s*\.\s*[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]*\s*ค\s*\./g, 'ก.ค.'],
    [/ส\s*\.\s*[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]*\s*ค\s*\./g, 'ส.ค.'],
    [/ก\s*\.\s*[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]*\s*ย\s*\./g, 'ก.ย.'],
    [/ต\s*\.\s*[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]*\s*ค\s*\./g, 'ต.ค.'],
    [/พ\s*\.\s*[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]*\s*ย\s*\./g, 'พ.ย.'],
    [/ธ\s*\.\s*[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]*\s*ค\s*\./g, 'ธ.ค.'],
  ];

  for (const [re, replacement] of monthAbbrevFixes) {
    text = text.replace(re, replacement);
  }
  return text;
}

const THAI_MONTH_KEYWORDS: Array<{ short: string; aliases: string[] }> = [
  { short: 'ม.ค.', aliases: ['ม.ค.', 'มกราคม', 'มกรา', 'jan', 'january'] },
  { short: 'ก.พ.', aliases: ['ก.พ.', 'กุมภาพันธ์', 'กุมภา', 'feb', 'february'] },
  { short: 'มี.ค.', aliases: ['มี.ค.', 'มีนาคม', 'มีนา', 'mar', 'march'] },
  { short: 'เม.ย.', aliases: ['เม.ย.', 'เมษายน', 'เมษา', 'apr', 'april'] },
  { short: 'พ.ค.', aliases: ['พ.ค.', 'พฤษภาคม', 'พฤษภา', 'may'] },
  { short: 'มิ.ย.', aliases: ['มิ.ย.', 'มิถุนายน', 'มิถุนา', 'jun', 'june'] },
  { short: 'ก.ค.', aliases: ['ก.ค.', 'กรกฎาคม', 'กรกฎา', 'jul', 'july'] },
  { short: 'ส.ค.', aliases: ['ส.ค.', 'สิงหาคม', 'สิงหา', 'aug', 'august'] },
  { short: 'ก.ย.', aliases: ['ก.ย.', 'กันยายน', 'กันยา', 'sep', 'sept', 'september'] },
  { short: 'ต.ค.', aliases: ['ต.ค.', 'ตุลาคม', 'ตุลา', 'oct', 'october'] },
  { short: 'พ.ย.', aliases: ['พ.ย.', 'พฤศจิกายน', 'พฤศจิกา', 'nov', 'november'] },
  { short: 'ธ.ค.', aliases: ['ธ.ค.', 'ธันวาคม', 'ธันวา', 'dec', 'december'] },
];

function findMonthShortInText(text: string): string | null {
  const norm = normalizeThaiOcrText(text);
  const lower = norm.toLowerCase();
  for (const item of THAI_MONTH_KEYWORDS) {
    for (const alias of item.aliases) {
      if (/[a-z]/.test(alias)) {
        const re = new RegExp(`\\b${alias}\\b`, 'i');
        if (re.test(lower)) return item.short;
      } else if (norm.includes(alias)) {
        return item.short;
      }
    }
  }
  return null;
}

function toTwoDigitBeYearFromAny(yearNum: number): number {
  if (yearNum >= 2400) return yearNum % 100;
  if (yearNum >= 1900) return (yearNum + 543) % 100;
  if (yearNum >= 50 && yearNum <= 99) return yearNum % 100;
  return (yearNum + 2000 + 543) % 100;
}

function buildCanonicalMonthFromParts(
  shortMonth: string,
  yearRaw: number | null,
  fallbackActiveMonth: string
): string {
  if (yearRaw !== null) {
    const yr2 = toTwoDigitBeYearFromAny(yearRaw);
    return `${shortMonth} ${String(yr2).padStart(2, '0')}`;
  }
  const activeIdx = parseThaiMonthIndex(fallbackActiveMonth);
  const activeYr2 = activeIdx !== null ? Math.floor(activeIdx / 12) % 100 : 69;
  const activeMo = activeIdx !== null ? ((activeIdx % 12) + 12) % 12 : 0;
  const targetMo = THAI_MONTHS_SHORT.indexOf(
    shortMonth as (typeof THAI_MONTHS_SHORT)[number]
  );
  // Handle Nov/Dec -> Jan..May wraparound cleanly
  const yr2 =
    activeMo >= 9 && targetMo >= 0 && targetMo <= 4
      ? (activeYr2 + 1) % 100
      : activeYr2;
  return `${shortMonth} ${String(yr2).padStart(2, '0')}`;
}

function parseAmountsFromLine(line: string): number[] {
  const norm = normalizeThaiOcrText(line);
  // Match currency / decimal amounts or comma-grouped numbers
  const matches = norm.match(
    /(?:฿|THB|B)?\s*\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|(?:฿|THB|B)?\s*\d+\.\d{2}/gi
  );
  if (!matches) return [];

  const values: number[] = [];
  for (const m of matches) {
    const cleaned = m.replace(/[^\d.]/g, '');
    const num = Number(cleaned);
    if (Number.isFinite(num) && num > 0 && num < 50_000_000) {
      values.push(Math.round(num * 100) / 100);
    }
  }
  return values;
}

export function parseBillScheduleFromOcrText(
  rawLines: string[],
  rawText: string,
  activeMonth: string
): CardBillExtractionResult {
  const lines = rawLines.map((l) => normalizeThaiOcrText(l)).filter(Boolean);
  const fullNormalized = normalizeThaiOcrText(rawText);

  let detectedSource = '';
  if (/spaylater/i.test(fullNormalized) || (/บิลของฉัน/.test(fullNormalized) && /รอบบิลถัดไป/.test(fullNormalized))) {
    detectedSource = 'SPayLater';
  } else if (/lazpaylater/i.test(fullNormalized)) {
    detectedSource = 'LazPayLater';
  } else if (/ktc|เคทีซี/i.test(fullNormalized)) {
    detectedSource = 'บัตรเครดิต KTC';
  } else if (/กสิกร|kbank|k\s*plus/i.test(fullNormalized)) {
    detectedSource = 'กสิกรไทย';
  } else if (/scb|ไทยพาณิชย์/i.test(fullNormalized)) {
    detectedSource = 'ไทยพาณิชย์ (SCB)';
  } else if (/กรุงศรี|krungsri|first\s*choice/i.test(fullNormalized)) {
    detectedSource = 'กรุงศรี / First Choice';
  } else if (/ttb|ทีทีบี/i.test(fullNormalized)) {
    detectedSource = 'ttb';
  }

  // Detect whether the whole screen is ONLY viewing Paid tab vs Unpaid tab (ignoring dual-tab headers that contain both)
  const hasUnpaidTab = /ยังไม่ได้ชำระ|รอชำระ/.test(fullNormalized);
  const hasPaidTabHeader = /ชำระเงินแล้ว|จ่ายแล้ว/.test(fullNormalized);
  const screenDefaultPaid = !hasUnpaidTab && hasPaidTabHeader;

  interface BillCandidateBlock {
    rawMonthText: string;
    monthShort: string;
    explicitYear: number | null;
    dueDateText: string;
    dueShort: string | null;
    dueYear: number | null;
    primaryAmount: number;
    isPaid: boolean;
  }

  const blocks: BillCandidateBlock[] = [];
  let currentBlock: BillCandidateBlock | null = null;
  let statementTotalUsed = 0;
  let minimumPayment = 0;

  for (const line of lines) {
    const isDueDateLine = /วันครบกำหนด|กำหนดชำระ|due\s*date/i.test(line);
    const isSubFromLine = /^(?:จาก|from)\b/i.test(line.trim());
    const isHeaderTabLine = /ยังไม่ได้ชำระ/.test(line) && /ชำระเงินแล้ว/.test(line);

    if (isHeaderTabLine) continue;

    // Extract statement-level minimum or total balance hints if present
    if (/ขั้นต่ำ|minimum/i.test(line)) {
      const amts = parseAmountsFromLine(line);
      if (amts.length > 0 && minimumPayment === 0) {
        minimumPayment = amts[0];
      }
    }
    if (/ยอดคงค้าง|ยอดใช้จ่ายรวม|ยอดเรียกเก็บทั้งหมด|total\s*balance|statement\s*balance/i.test(line)) {
      const amts = parseAmountsFromLine(line);
      if (amts.length > 0 && statementTotalUsed === 0) {
        statementTotalUsed = amts[0];
      }
    }

    if (isDueDateLine) {
      const dueShort = findMonthShortInText(line);
      const dueDateSnippet =
        /(\d{1,2}\s*(?:ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.|ต\.ค\.|พ\.ย\.|ธ\.ค\.|มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s*(?:20\d{2}|25\d{2}|\d{2})?)/i.exec(
          line
        )?.[1] || line.replace(/วันครบกำหนดชำระ|วันครบกำหนด|กำหนดชำระ/g, '').trim();
      const yrMatch = /(20\d{2}|25\d{2})/.exec(line);
      const dueYear = yrMatch ? Number(yrMatch[1]) : null;

      if (currentBlock) {
        currentBlock.dueDateText = dueDateSnippet.trim();
        currentBlock.dueShort = dueShort;
        currentBlock.dueYear = dueYear;
      }
      continue;
    }

    if (isSubFromLine) {
      // Secondary line such as "จาก ฿5,834.68" — do not overwrite primaryAmount unless primaryAmount is still 0
      if (currentBlock && currentBlock.primaryAmount === 0) {
        const amts = parseAmountsFromLine(line);
        if (amts.length > 0) currentBlock.primaryAmount = amts[0];
      }
      continue;
    }

    const foundMonth = findMonthShortInText(line);
    const lineAmounts = parseAmountsFromLine(line);
    const lineYrMatch = /(20\d{2}|25\d{2})/.exec(line);
    const lineYear = lineYrMatch ? Number(lineYrMatch[1]) : null;

    // A line with a Thai/Eng month (and not purely a tab header) starts a new monthly row
    if (foundMonth && !/บิลของฉัน|รอบบิลถัดไป|รายการ/.test(line)) {
      if (currentBlock) {
        blocks.push(currentBlock);
      }
      currentBlock = {
        rawMonthText: lineYrMatch ? `${foundMonth} ${lineYrMatch[1]}` : foundMonth,
        monthShort: foundMonth,
        explicitYear: lineYear,
        dueDateText: '',
        dueShort: null,
        dueYear: null,
        primaryAmount: lineAmounts[0] || 0,
        isPaid:
          /ชำระเงินแล้ว|ชำระแล้ว|จ่ายแล้ว|\bpaid\b/i.test(line) &&
          !/ยังไม่ได้ชำระ|ยังไม่จ่าย|unpaid/i.test(line)
            ? true
            : screenDefaultPaid,
      };
      continue;
    }

    // If current block doesn't have an amount yet, attach primary amount from this line (e.g., SPayLater puts month and amount on consecutive lines)
    if (currentBlock && currentBlock.primaryAmount === 0 && lineAmounts.length > 0) {
      currentBlock.primaryAmount = lineAmounts[0];
      if (/ชำระเงินแล้ว|ชำระแล้ว|จ่ายแล้ว|\bpaid\b/i.test(line) && !/ยังไม่ได้ชำระ/i.test(line)) {
        currentBlock.isPaid = true;
      }
    }
  }

  if (currentBlock) {
    blocks.push(currentBlock);
  }

  const entries: RawExtractedBillEntry[] = blocks
    .filter((b) => b.primaryAmount > 0)
    .map((b) => {
      let billingYear = b.explicitYear;
      const dueYear = b.dueYear;
      if (billingYear === null && dueYear !== null && b.dueShort) {
        const billIdx = THAI_MONTHS_SHORT.indexOf(
          b.monthShort as (typeof THAI_MONTHS_SHORT)[number]
        );
        const dueIdx = THAI_MONTHS_SHORT.indexOf(
          b.dueShort as (typeof THAI_MONTHS_SHORT)[number]
        );
        if (billIdx >= 0 && dueIdx >= 0) {
          billingYear = billIdx > dueIdx ? dueYear - 1 : dueYear;
        }
      }

      const billingThaiMonth = buildCanonicalMonthFromParts(
        b.monthShort,
        billingYear,
        activeMonth
      );
      const dueThaiMonth = b.dueShort
        ? buildCanonicalMonthFromParts(b.dueShort, dueYear, activeMonth)
        : billingThaiMonth;

      return {
        rawMonthText: b.rawMonthText,
        dueDateText: b.dueDateText,
        billingThaiMonth,
        dueThaiMonth,
        amount: b.primaryAmount,
        isPaid: b.isPaid,
        confidence: b.dueDateText ? 'high' : 'medium',
      };
    });

  // Fallback for single-summary screens that didn't match a monthly row
  if (entries.length === 0) {
    const candidateAmt = statementTotalUsed || minimumPayment;
    if (candidateAmt > 0) {
      entries.push({
        rawMonthText: activeMonth,
        dueDateText: '',
        billingThaiMonth: activeMonth,
        dueThaiMonth: activeMonth,
        amount: candidateAmt,
        isPaid: screenDefaultPaid,
        confidence: 'medium',
      });
    } else {
      // Pick the largest plausible money amount from the screenshot if any exists
      const allAmounts = lines.flatMap(parseAmountsFromLine).filter((n) => n > 0);
      if (allAmounts.length > 0) {
        const top = Math.max(...allAmounts);
        entries.push({
          rawMonthText: activeMonth,
          dueDateText: '',
          billingThaiMonth: activeMonth,
          dueThaiMonth: activeMonth,
          amount: top,
          isPaid: screenDefaultPaid,
          confidence: 'low',
        });
      }
    }
  }

  return {
    detectedSource: detectedSource || 'OCR ในเครื่อง',
    summaryNote:
      entries.length > 0
        ? `อ่านจากรูปภาพด้วย OCR ในเบราว์เซอร์ พบ ${entries.length} รายการ (โปรดตรวจตัวเลขก่อนบันทึก)`
        : 'ไม่พบตัวเลขยอดบิลชัดเจนในภาพ',
    statementTotalUsed,
    minimumPayment,
    entries,
    engineUsed: 'ocr',
    rawText,
  };
}

function detectBankOrWalletFromSlip(fullText: string): string {
  const t = fullText.toLowerCase();
  if (/k\s*plus|kasikorn|kbank|กสิกร/.test(t)) return 'K PLUS (กสิกรไทย)';
  if (/scb\s*easy|\bscb\b|ไทยพาณิชย์/.test(t)) return 'SCB (ไทยพาณิชย์)';
  if (/krungthai|next|\bktb\b|กรุงไทย/.test(t)) return 'Krungthai NEXT (กรุงไทย)';
  if (/bangkok\s*bank|\bbbl\b|กรุงเทพ/.test(t)) return 'ธนาคารกรุงเทพ (BBL)';
  if (/krungsri|\bkma\b|\bbay\b|กรุงศรี/.test(t)) return 'กรุงศรี (Krungsri)';
  if (/\bttb\b|ทีทีบี|ทีเอ็มบีธนชาต/.test(t)) return 'ttb';
  if (/mymo|\bgsb\b|ออมสิน/.test(t)) return 'ธนาคารออมสิน (MyMo)';
  if (/truemoney|ทรูมันนี่/.test(t)) return 'TrueMoney Wallet';
  if (/shopeepay|ช้อปปี้เพย์/.test(t)) return 'ShopeePay';
  if (/line\s*bk/.test(t)) return 'LINE BK';
  if (/promptpay|พร้อมเพย์/.test(t)) return 'พร้อมเพย์';
  return '';
}

function detectSlipDateAndMonth(
  lines: string[],
  activeMonth: string
): { dateText: string; detectedMonth: string } {
  for (const line of lines) {
    // Thai formatted date: e.g. "7 ธ.ค. 69", "07 ธ.ค. 2569", "14 ม.ค. 2027"
    const thaiMatch =
      /(\d{1,2})\s*(ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.|ต\.ค\.|พ\.ย\.|ธ\.ค\.|มกราคม|กุมภาพันธ์|มีนาคม|เมษายน|พฤษภาคม|มิถุนายน|กรกฎาคม|สิงหาคม|กันยายน|ตุลาคม|พฤศจิกายน|ธันวาคม)\s*(25\d{2}|20\d{2}|\d{2})?/i.exec(
        line
      );
    if (thaiMatch) {
      const shortM = findMonthShortInText(thaiMatch[2]);
      if (shortM) {
        const yrRaw = thaiMatch[3] ? Number(thaiMatch[3]) : null;
        const timeMatch = /(\d{1,2}:\d{2}(?:\s*น\.)?)/.exec(line);
        const dateText = [
          `${thaiMatch[1]} ${shortM}${thaiMatch[3] ? ` ${thaiMatch[3]}` : ''}`,
          timeMatch ? timeMatch[1] : '',
        ]
          .filter(Boolean)
          .join(' ');
        return {
          dateText,
          detectedMonth: buildCanonicalMonthFromParts(shortM, yrRaw, activeMonth),
        };
      }
    }

    // English formatted date: "07 Dec 2026" or "7 Dec 69"
    const engMatch =
      /(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\s+(20\d{2}|25\d{2}|\d{2})/i.exec(
        line
      );
    if (engMatch) {
      const shortM = findMonthShortInText(engMatch[2]);
      if (shortM) {
        const yrRaw = Number(engMatch[3]);
        const timeMatch = /(\d{1,2}:\d{2})/.exec(line);
        return {
          dateText: [
            `${engMatch[1]} ${engMatch[2]} ${engMatch[3]}`,
            timeMatch ? timeMatch[1] : '',
          ]
            .filter(Boolean)
            .join(' '),
          detectedMonth: buildCanonicalMonthFromParts(shortM, yrRaw, activeMonth),
        };
      }
    }

    // Slash formatted date: "07/12/2026" or "07/12/69" or "07-12-2569"
    const slashMatch = /(\d{1,2})[/-](\d{1,2})[/-](25\d{2}|20\d{2}|\d{2})/.exec(line);
    if (slashMatch) {
      const monthNum = Number(slashMatch[2]);
      if (monthNum >= 1 && monthNum <= 12) {
        const shortM = THAI_MONTHS_SHORT[monthNum - 1];
        const yrRaw = Number(slashMatch[3]);
        const timeMatch = /(\d{1,2}:\d{2})/.exec(line);
        return {
          dateText: [
            `${slashMatch[1]}/${slashMatch[2]}/${slashMatch[3]}`,
            timeMatch ? timeMatch[1] : '',
          ]
            .filter(Boolean)
            .join(' '),
          detectedMonth: buildCanonicalMonthFromParts(shortM, yrRaw, activeMonth),
        };
      }
    }
  }

  return { dateText: '', detectedMonth: activeMonth };
}

function isSlipNoiseLine(line: string): boolean {
  const t = line.trim();
  if (!t || t.length < 2) return true;
  if (/^[xX*\d\s\-.:/]+$/.test(t)) return true;
  if (/^(?:xxx|x{2,})/i.test(t)) return true;
  if (/^(?:ธ\.|ธนาคาร|bank|bangkok bank|kasikorn|scb|krungthai|krungsri|ttb|gsb|พร้อมเพย์|promptpay|biller\s*id|ref|รหัสอ้างอิง|เลขที่รายการ|รหัสตรวจสอบ)/i.test(t)) {
    return true;
  }
  if (/^(?:โอนเงินสำเร็จ|ชำระเงินสำเร็จ|ทำรายการสำเร็จ|โอนสำเร็จ|สแกนจ่ายสำเร็จ|สำเร็จ|transfer\s*successful|successful)/i.test(t)) {
    return true;
  }
  if (/^(?:จาก|from|ไปยัง|to|ผู้รับเงิน|จำนวนเงิน|จำนวน|ค่าธรรมเนียม|fee|บันทึกช่วยจำ|หมายเหตุ|note|memo)\s*:?\s*$/i.test(t)) {
    return true;
  }
  return false;
}

function inferSlipCategoryAndName(
  candidateText: string,
  expenses: ExpenseItem[]
): {
  suggestedName: string;
  suggestedCategory: BudgetCategory;
  suggestedSubCategory?: EssentialSubcategory;
} {
  const combined = candidateText.trim();
  const lower = combined.toLowerCase();

  // Check fuel / gas stations first so BlueCard routing kicks in automatically
  if (
    /ptt|ปตท|bangchak|บางจาก|caltex|คาลเท็กซ์|shell|เชลล์|susco|ซัสโก้|esso|เอสโซ่|pt\s*max|station|น้ำมัน|เติมน้ำมัน/.test(
      lower
    )
  ) {
    return {
      suggestedName: combined ? `ค่าน้ำมัน (${combined.slice(0, 32)})` : 'ค่าน้ำมัน',
      suggestedCategory: 'ค่าใช้จ่ายจำเป็น (40%)',
      suggestedSubCategory: 'ค่าน้ำมัน',
    };
  }

  // Check matching existing expenses for instant name & category consistency
  if (combined.length >= 2) {
    const matchedExpense = expenses.find((e) => {
      const en = e.name.toLowerCase();
      return lower.includes(en) || en.includes(lower);
    });
    if (matchedExpense) {
      return {
        suggestedName: matchedExpense.name,
        suggestedCategory: matchedExpense.category,
        suggestedSubCategory:
          matchedExpense.category === 'ค่าใช้จ่ายจำเป็น (40%)'
            ? matchedExpense.subCategory || detectEssentialSubcategory(matchedExpense.name)
            : undefined,
      };
    }
  }

  // Debt / credit card / utilities / food heuristics
  if (/spaylater|lazpay|ktc|บัตรเครดิต|สินเชื่อ|ผ่อน|อิออน|aeon|first\s*choice|umay|กยศ|ออมสิน/.test(lower)) {
    return {
      suggestedName: combined || 'จ่ายค่างวด / บัตรเครดิต',
      suggestedCategory: 'ภาระผ่อนหนี้ (30%)',
    };
  }

  if (/กฟน|กฟภ|การไฟฟ้า|ประปา|ais|true|dtac|3bb|nt|อินเทอร์เน็ต|ค่าเน็ต|ค่าไฟ|ค่าน้ำ|ค่าห้อง|ค่าเช่า/.test(lower)) {
    return {
      suggestedName: combined || 'ค่าสาธารณูปโภค',
      suggestedCategory: 'ค่าใช้จ่ายจำเป็น (40%)',
      suggestedSubCategory: 'จำเป็นอื่นๆ',
    };
  }

  const essentialSub = detectEssentialSubcategory(combined);
  if (essentialSub === 'ค่าอาหาร / น้ำ / ขนม') {
    return {
      suggestedName: combined,
      suggestedCategory: 'ค่าใช้จ่ายจำเป็น (40%)',
      suggestedSubCategory: 'ค่าอาหาร / น้ำ / ขนม',
    };
  }

  if (/grab|line\s*man|foodpanda|robinhood|7-eleven|เซเว่น|กาแฟ|amazon|starbucks|kfc|mk|อาหาร|ข้าว|ก๋วยเตี๋ยว|ชานม|ขนม/.test(lower)) {
    return {
      suggestedName: combined || 'ค่าอาหาร / เครื่องดื่ม',
      suggestedCategory: 'ค่าใช้จ่ายจำเป็น (40%)',
      suggestedSubCategory: 'ค่าอาหาร / น้ำ / ขนม',
    };
  }

  if (/กองทุน|ออม|สลาก|ประกัน/.test(lower)) {
    return {
      suggestedName: combined || 'เงินออม / ลงทุน',
      suggestedCategory: 'เงินออม + ลงทุน (20%)',
    };
  }

  return {
    suggestedName: combined || 'รายจ่ายจากสลิป',
    suggestedCategory: 'ค่าใช้จ่ายจำเป็น (40%)',
    suggestedSubCategory: essentialSub,
  };
}

export function parsePaymentSlipFromOcrText(
  rawLines: string[],
  rawText: string,
  activeMonth: string,
  expenses: ExpenseItem[] = []
): PaymentSlipExtractionResult {
  const lines = rawLines.map((l) => normalizeThaiOcrText(l)).filter(Boolean);
  const fullNormalized = normalizeThaiOcrText(rawText);
  const bankOrWallet = detectBankOrWalletFromSlip(fullNormalized);
  const { dateText, detectedMonth } = detectSlipDateAndMonth(lines, activeMonth);

  // 1) Extract slip transfer amount (ignore fee 0.00 / reference IDs / masked account numbers)
  let amount = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/ค่าธรรมเนียม|fee|รหัสอ้างอิง|เลขที่รายการ|ref/i.test(line)) {
      continue;
    }
    if (/จำนวนเงิน|จำนวน|ยอดโอน|ยอดชำระ|ยอดสุทธิ|amount|total/i.test(line)) {
      const onSameLine = parseAmountsFromLine(line);
      if (onSameLine.length > 0) {
        amount = onSameLine[0];
        break;
      }
      if (i + 1 < lines.length && !/ค่าธรรมเนียม|fee/i.test(lines[i + 1])) {
        const onNextLine = parseAmountsFromLine(lines[i + 1]);
        if (onNextLine.length > 0) {
          amount = onNextLine[0];
          break;
        }
      }
    }
  }

  if (amount === 0) {
    // Fallback: line with "บาท" or "THB" or "฿" not on a fee line
    for (const line of lines) {
      if (/ค่าธรรมเนียม|fee/i.test(line)) continue;
      if (/บาท|thb|฿/i.test(line)) {
        const amts = parseAmountsFromLine(line);
        if (amts.length > 0) {
          amount = amts[0];
          break;
        }
      }
    }
  }

  if (amount === 0) {
    // Final numeric fallback: largest clean 2-decimal number under 1,000,000 not on fee/ref/date line
    const fallbackCandidates: number[] = [];
    for (const line of lines) {
      if (/ค่าธรรมเนียม|fee|รหัส|ref|เลขที่/i.test(line)) continue;
      const matches = line.match(/\d{1,3}(?:,\d{3})*\.\d{2}/g) || [];
      for (const m of matches) {
        const v = Number(m.replace(/,/g, ''));
        if (Number.isFinite(v) && v > 0 && v < 1_000_000) {
          fallbackCandidates.push(Math.round(v * 100) / 100);
        }
      }
    }
    if (fallbackCandidates.length > 0) {
      amount = fallbackCandidates[0];
    }
  }

  // 2) Extract Memo (บันทึกช่วยจำ / หมายเหตุ)
  let memo = '';
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const memoMatch = /^(?:บันทึกช่วยจำ|หมายเหตุ|note|memo)\s*:?\s*(.*)$/i.exec(line);
    if (memoMatch) {
      const inlineMemo = memoMatch[1].trim();
      if (inlineMemo && !isSlipNoiseLine(inlineMemo)) {
        memo = inlineMemo;
      } else if (i + 1 < lines.length && !isSlipNoiseLine(lines[i + 1])) {
        memo = lines[i + 1].trim();
      }
      break;
    }
  }

  // 3) Extract Recipient / Merchant name (after "ไปยัง" / "To" / "ผู้รับเงิน" / "ชำระให้" / "ร้านค้า")
  let recipientName = '';
  let toIndex = -1;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const toMatch = /(?:ไปยัง|ผู้รับเงิน|ผู้รับโอน|ร้านค้า|ชำระให้|จ่ายให้|biller|\bto\b)\s*:?\s*(.*)$/i.exec(
      line
    );
    if (toMatch) {
      toIndex = i;
      const inlineTarget = toMatch[1]
        .replace(/^(?:นาย|นาง|นางสาว|บริษัท)?\s*/i, (m) => m)
        .trim();
      if (inlineTarget && !isSlipNoiseLine(inlineTarget)) {
        recipientName = inlineTarget;
        break;
      }
      for (let j = i + 1; j <= Math.min(lines.length - 1, i + 3); j++) {
        const nextLine = lines[j].trim();
        if (/จำนวนเงิน|จำนวน|ค่าธรรมเนียม|รหัสอ้างอิง|บันทึกช่วยจำ/i.test(nextLine)) {
          break;
        }
        if (!isSlipNoiseLine(nextLine)) {
          recipientName = nextLine;
          break;
        }
      }
      if (recipientName) break;
    }
  }

  // Secondary recipient scan if slip omitted explicit "ไปยัง"/"To" keyword (skip first few header lines / sender)
  if (!recipientName && toIndex < 0) {
    const nonNoise = lines.filter(
      (l) =>
        !isSlipNoiseLine(l) &&
        !/\d{1,2}:\d{2}/.test(l) &&
        !/\d{1,3}(?:,\d{3})*\.\d{2}/.test(l) &&
        !/จำนวน|ค่าธรรมเนียม|บันทึกช่วยจำ/.test(l)
    );
    if (nonNoise.length >= 2) {
      // Often index 0 is sender name, index 1 is recipient/merchant
      recipientName = nonNoise[1];
    } else if (nonNoise.length === 1) {
      recipientName = nonNoise[0];
    }
  }

  // Clean trailing QR/amount junk if stuck on same line
  recipientName = recipientName
    .replace(/\s+(?:฿|THB)?\s*\d{1,3}(?:,\d{3})*\.\d{2}.*$/i, '')
    .trim()
    .slice(0, 60);

  const primaryKeywordSource = memo || recipientName;
  const inferred = inferSlipCategoryAndName(primaryKeywordSource, expenses);

  const noteParts: string[] = [];
  if (dateText) noteParts.push(dateText);
  if (bankOrWallet) noteParts.push(bankOrWallet);
  if (memo && recipientName && memo !== recipientName) {
    noteParts.push(`โอนให้ ${recipientName}`);
  }

  return {
    amount,
    suggestedName: inferred.suggestedName,
    recipientName,
    memo,
    bankOrWallet,
    dateText,
    detectedMonth,
    note: noteParts.join(' · ') || 'บันทึกจากสลิป',
    suggestedCategory: inferred.suggestedCategory,
    suggestedSubCategory: inferred.suggestedSubCategory,
    isPaidDefault: true,
    confidence: amount > 0 && (recipientName || memo) ? 'high' : amount > 0 ? 'medium' : 'low',
    engineUsed: 'ocr',
    rawText,
  };
}

async function tryPostJsonWithTimeout<T>(
  url: string,
  payload: unknown,
  timeoutMs = 15000
): Promise<{ ok: true; data: T } | { ok: false }> {
  if (isStaticOnlyHostname()) {
    return { ok: false };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok || !contentType.includes('application/json')) {
      return { ok: false };
    }
    const data = (await res.json()) as T;
    return { ok: true, data };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

export async function extractCardBillSmart(
  file: File,
  prepared: { base64: string; mimeType: string },
  context: {
    cardName: string;
    activeMonth: string;
    knownMonths: string[];
  },
  onProgress?: (info: OcrProgressInfo) => void
): Promise<CardBillExtractionResult> {
  if (!isStaticOnlyHostname()) {
    onProgress?.({
      stage: 'uploading',
      progress: 20,
      message: 'กำลังอ่านรูปบิลด้วยระบบอัจฉริยะ...',
    });
    const serverTry = await tryPostJsonWithTimeout<{
      detectedSource?: string;
      summaryNote?: string;
      statementTotalUsed?: number;
      minimumPayment?: number;
      entries?: RawExtractedBillEntry[];
    }>('/api/extract-card-bill', {
      imageBase64: prepared.base64,
      mimeType: prepared.mimeType,
      cardName: context.cardName,
      activeMonth: context.activeMonth,
      knownMonths: context.knownMonths,
    });

    if (serverTry.ok && Array.isArray(serverTry.data.entries)) {
      onProgress?.({
        stage: 'parsing',
        progress: 100,
        message: 'อ่านข้อมูลจากรูปภาพสำเร็จ',
      });
      return {
        detectedSource: String(serverTry.data.detectedSource || '').trim(),
        summaryNote: String(serverTry.data.summaryNote || '').trim(),
        statementTotalUsed: Math.max(0, Number(serverTry.data.statementTotalUsed) || 0),
        minimumPayment: Math.max(0, Number(serverTry.data.minimumPayment) || 0),
        entries: serverTry.data.entries,
        engineUsed: 'ai',
      };
    }
  }

  // Seamless fallback (or primary on static hosts like GitHub Pages): browser OCR
  const { lines, rawText } = await runBrowserTesseractOcr(file, onProgress);
  const parsed = parseBillScheduleFromOcrText(lines, rawText, context.activeMonth);
  onProgress?.({
    stage: 'parsing',
    progress: 100,
    message: 'อ่านรูปภาพด้วย OCR ในเบราว์เซอร์เสร็จสิ้น',
  });
  return parsed;
}

export async function extractPaymentSlipSmart(
  file: File,
  prepared: { base64: string; mimeType: string },
  context: {
    activeMonth: string;
    knownMonths: string[];
    expenses: ExpenseItem[];
  },
  onProgress?: (info: OcrProgressInfo) => void
): Promise<PaymentSlipExtractionResult> {
  if (!isStaticOnlyHostname()) {
    onProgress?.({
      stage: 'uploading',
      progress: 20,
      message: 'กำลังอ่านสลิปจ่ายเงิน...',
    });
    const serverTry = await tryPostJsonWithTimeout<{
      amount?: number;
      suggestedName?: string;
      recipientName?: string;
      memo?: string;
      bankOrWallet?: string;
      dateText?: string;
      detectedMonth?: string;
      suggestedCategory?: BudgetCategory;
      suggestedSubCategory?: EssentialSubcategory;
      confidence?: 'high' | 'medium' | 'low';
    }>('/api/extract-slip', {
      imageBase64: prepared.base64,
      mimeType: prepared.mimeType,
      activeMonth: context.activeMonth,
      knownMonths: context.knownMonths,
    });

    if (serverTry.ok && (Number(serverTry.data.amount) > 0 || serverTry.data.recipientName || serverTry.data.suggestedName)) {
      const d = serverTry.data;
      const inferred = inferSlipCategoryAndName(
        d.memo || d.suggestedName || d.recipientName || '',
        context.expenses
      );
      const noteParts: string[] = [];
      if (d.dateText) noteParts.push(String(d.dateText).trim());
      if (d.bankOrWallet) noteParts.push(String(d.bankOrWallet).trim());
      if (d.memo && d.recipientName && d.memo !== d.recipientName) {
        noteParts.push(`โอนให้ ${String(d.recipientName).trim()}`);
      }
      onProgress?.({
        stage: 'parsing',
        progress: 100,
        message: 'อ่านสลิปสำเร็จ',
      });
      return {
        amount: Math.max(0, Math.round((Number(d.amount) || 0) * 100) / 100),
        suggestedName: String(d.suggestedName || '').trim() || inferred.suggestedName,
        recipientName: String(d.recipientName || '').trim(),
        memo: String(d.memo || '').trim(),
        bankOrWallet: String(d.bankOrWallet || '').trim(),
        dateText: String(d.dateText || '').trim(),
        detectedMonth: String(d.detectedMonth || '').trim() || context.activeMonth,
        note: noteParts.join(' · ') || 'บันทึกจากสลิป',
        suggestedCategory: d.suggestedCategory || inferred.suggestedCategory,
        suggestedSubCategory: d.suggestedSubCategory || inferred.suggestedSubCategory,
        isPaidDefault: true,
        confidence:
          d.confidence === 'low' || d.confidence === 'medium' ? d.confidence : 'high',
        engineUsed: 'ai',
      };
    }
  }

  // Browser-side OCR fallback / GitHub Pages primary
  const { lines, rawText } = await runBrowserTesseractOcr(file, onProgress);
  const parsed = parsePaymentSlipFromOcrText(
    lines,
    rawText,
    context.activeMonth,
    context.expenses
  );
  onProgress?.({
    stage: 'parsing',
    progress: 100,
    message: 'อ่านสลิปด้วย OCR ในเบราว์เซอร์เสร็จสิ้น',
  });
  return parsed;
}
