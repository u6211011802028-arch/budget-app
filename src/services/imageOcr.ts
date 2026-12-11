import { BudgetCategory, EssentialSubcategory, ExpenseItem } from '../types/budget';
import {
  THAI_MONTHS_SHORT,
  detectEssentialSubcategory,
  parseFlexibleDateToIso,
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
  isoDate?: string;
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

export interface OcrVisualRow {
  text: string;
  yCenter: number;
  height: number;
  maxWordHeight: number;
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

async function prepareInputForTesseract(
  file: File,
  mode: 'bill' | 'slip' = 'bill',
  pass: 1 | 2 = 1
): Promise<File | Blob> {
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

    // Upscale small mobile e-slips/thumbnails or clamp ultra-huge photos so Tesseract reads Thai glyphs cleanly
    const longest = Math.max(w, h);
    let scale = 1;
    if (mode === 'slip') {
      if (w < 1300) {
        scale = Math.min(2.6, 1400 / w);
      }
      if (longest * scale > 2600) {
        scale = 2600 / longest;
      }
    } else {
      if (longest < 1000) {
        scale = Math.min(2, 1200 / longest);
      } else if (longest > 2400) {
        scale = 2400 / longest;
      }
    }

    const needsCanvas =
      mode === 'slip' ||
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

    // For payment slips, normalize dark-mode backgrounds & suppress bank watermarks so labels & amounts read crisply
    if (mode === 'slip') {
      try {
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const data = imgData.data;
        const totalPixels = canvas.width * canvas.height;
        const step = Math.max(1, Math.floor(totalPixels / 12000));
        const hist = new Uint32Array(256);
        let lumSum = 0;
        let sampleCount = 0;

        for (let p = 0; p < totalPixels; p += step) {
          const idx = p * 4;
          const lum = Math.round(
            0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]
          );
          hist[lum]++;
          lumSum += lum;
          sampleCount++;
        }

        const meanLum = sampleCount > 0 ? lumSum / sampleCount : 240;
        const isDarkTheme = meanLum < 120;

        // Compute 5th and 85th percentile anchors (after inversion if dark-mode)
        const findPercentile = (pct: number): number => {
          const target = Math.floor(sampleCount * pct);
          let acc = 0;
          if (!isDarkTheme) {
            for (let v = 0; v < 256; v++) {
              acc += hist[v];
              if (acc >= target) return v;
            }
          } else {
            for (let v = 255; v >= 0; v--) {
              acc += hist[v];
              if (acc >= target) return 255 - v;
            }
          }
          return 128;
        };

        const fgBlack = Math.min(95, Math.max(0, findPercentile(0.05)));
        const bgWhite = Math.max(
          fgBlack + 45,
          Math.min(250, findPercentile(0.82))
        );
        const whiteCutoff = pass === 2 ? bgWhite * 0.78 : bgWhite - 10;
        const span = Math.max(24, whiteCutoff - fgBlack);

        for (let i = 0; i < data.length; i += 4) {
          let lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
          if (isDarkTheme) lum = 255 - lum;

          let out: number;
          if (lum >= whiteCutoff) {
            out = 255;
          } else if (pass === 2) {
            // Sharper pass for faint gray text or textured backgrounds
            const norm = Math.max(0, Math.min(1, (lum - fgBlack) / span));
            out = norm > 0.68 ? 255 : Math.round(norm * 195);
          } else {
            const norm = Math.max(0, Math.min(1, (lum - fgBlack) / span));
            out = Math.round(Math.pow(norm, 1.15) * 235);
          }
          data[i] = out;
          data[i + 1] = out;
          data[i + 2] = out;
          data[i + 3] = 255;
        }
        ctx.putImageData(imgData, 0, 0);
      } catch {
        // Ignore SecurityError / memory limits and continue with drawn canvas
      }
    }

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
  visualRows: OcrVisualRow[];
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
  const positionedLines: Array<{
    text: string;
    x0: number;
    y0: number;
    y1: number;
    yCenter: number;
    height: number;
    maxWordHeight: number;
  }> = [];

  if (Array.isArray(d.blocks)) {
    for (const block of d.blocks) {
      for (const para of block.paragraphs || []) {
        for (const line of para.lines || []) {
          const reconstructed = reconstructLineTextWithBahtFix(line).trim();
          if (reconstructed) {
            lines.push(reconstructed);
            const bbox = line.bbox;
            if (bbox && Number.isFinite(bbox.y0) && Number.isFinite(bbox.y1)) {
              const height = Math.max(1, bbox.y1 - bbox.y0);
              const words = Array.isArray(line.words) ? line.words : [];
              let maxWordHeight = height;
              for (const w of words) {
                if (w.bbox && Number.isFinite(w.bbox.y0) && Number.isFinite(w.bbox.y1)) {
                  const wh = w.bbox.y1 - w.bbox.y0;
                  if (wh > maxWordHeight) maxWordHeight = wh;
                }
              }
              positionedLines.push({
                text: reconstructed,
                x0: Number.isFinite(bbox.x0) ? bbox.x0 : 0,
                y0: bbox.y0,
                y1: bbox.y1,
                yCenter: (bbox.y0 + bbox.y1) / 2,
                height,
                maxWordHeight,
              });
            }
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

  // Merge 2-column left-label + right-value lines sharing the same horizontal visual band
  const visualRows: OcrVisualRow[] = [];
  if (positionedLines.length > 0) {
    const sorted = [...positionedLines].sort((a, b) => a.yCenter - b.yCenter);
    const groups: Array<typeof positionedLines> = [];
    for (const item of sorted) {
      const lastGroup = groups[groups.length - 1];
      if (lastGroup) {
        const anchor = lastGroup[0];
        const tol = Math.max(12, Math.min(anchor.height, item.height) * 0.7);
        const overlapsVertically =
          Math.min(anchor.y1, item.y1) - Math.max(anchor.y0, item.y0) >
          Math.min(anchor.height, item.height) * 0.25;
        if (Math.abs(item.yCenter - anchor.yCenter) <= tol || overlapsVertically) {
          lastGroup.push(item);
          continue;
        }
      }
      groups.push([item]);
    }

    for (const grp of groups) {
      grp.sort((a, b) => a.x0 - b.x0);
      visualRows.push({
        text: grp.map((g) => g.text).join(' ').replace(/\s{2,}/g, ' ').trim(),
        yCenter: grp.reduce((s, g) => s + g.yCenter, 0) / grp.length,
        height: Math.max(...grp.map((g) => g.height)),
        maxWordHeight: Math.max(...grp.map((g) => g.maxWordHeight)),
      });
    }
  } else {
    lines.forEach((t, idx) =>
      visualRows.push({
        text: t,
        yCenter: idx * 24,
        height: 20,
        maxWordHeight: 20,
      })
    );
  }

  const rawText = lines.length > 0 ? lines.join('\n') : String(d.text || '');
  return { lines, rawText, visualRows };
}

async function runBrowserTesseractOcr(
  file: File,
  onProgress?: (info: OcrProgressInfo) => void,
  mode: 'bill' | 'slip' = 'bill',
  pass: 1 | 2 = 1
): Promise<{ lines: string[]; rawText: string; visualRows: OcrVisualRow[] }> {
  const task = workerQueue.then(async () => {
    onProgress?.({
      stage: 'preparing',
      progress: pass === 2 ? 45 : 8,
      message:
        pass === 2
          ? 'กำลังสแกนซ้ำด้วยโหมดความคมชัดสูง...'
          : 'กำลังเตรียมระบบอ่านภาษาไทยในเบราว์เซอร์...',
    });

    const input = await prepareInputForTesseract(file, mode, pass);

    activeProgressListener = (pct, status) => {
      if (status.includes('recognizing text')) {
        const mapped = Math.min(
          94,
          (pass === 2 ? 50 : 25) + Math.round(pct * (pass === 2 ? 0.44 : 0.68))
        );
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

    let changedPsm = false;
    try {
      const worker = await getSharedTesseractWorker();
      if (mode === 'slip' && pass === 2) {
        try {
          await worker.setParameters({ tessedit_pageseg_mode: '4' as unknown as import('tesseract.js').PSM });
          changedPsm = true;
        } catch {
          // ignore if parameter unsupported
        }
      }
      onProgress?.({
        stage: 'recognizing',
        progress: pass === 2 ? 52 : 26,
        message: 'กำลังสแกนข้อความและตัวเลขในรูปภาพ...',
      });
      const res = await worker.recognize(input, {}, { blocks: true, text: true });
      if (changedPsm) {
        try {
          await worker.setParameters({ tessedit_pageseg_mode: '3' as unknown as import('tesseract.js').PSM });
        } catch {
          // ignore
        }
      }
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

function cleanNumericOcrText(line: string): string {
  return normalizeThaiOcrText(line)
    // Fix OCR spacing inside numbers: "1, 500.00" -> "1,500.00", "500 . 00" -> "500.00"
    .replace(/(\d)\s*,\s*(\d{3})\b/g, '$1,$2')
    .replace(/(\d)\s*\.\s*(\d{2})\b/g, '$1.$2')
    // Fix OCR decimal comma before currency or end: "350,00 บาท" -> "350.00 บาท"
    .replace(/\b(\d{1,6}),(\d{2})(?=\s*(?:บาท|บาก|บาต|บำท|บ่าท|THB|TH8|฿|$))/gi, '$1.$2')
    // Fix common OCR typos for Thai Baht & amount keyword
    .replace(/(?:บาก|บาต|บำท|บ่าท)(?=\s|$)/g, 'บาท')
    .replace(/\bTH8\b/gi, 'THB')
    .replace(/จ\s*[\u0e4d\u0e31\u0e34-\u0e3a]*\s*า\s*นวน/g, 'จำนวน');
}

function parseAmountsFromLine(line: string, allowStandaloneInt = false): number[] {
  const norm = cleanNumericOcrText(line);
  // Match currency / decimal amounts or comma-grouped numbers (avoid truncating 4+ digit decimals!)
  const matches = norm.match(
    allowStandaloneInt
      ? /(?:฿|THB|B)?\s*\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|(?:฿|THB|B)?\s*\d+\.\d{1,2}|(?:฿|THB)\s*\d+|\d+\s*(?:บาท|THB|฿)/gi
      : /(?:฿|THB|B)?\s*\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|(?:฿|THB|B)?\s*\d+\.\d{2}/gi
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
      const allAmounts = lines.flatMap((line) => parseAmountsFromLine(line)).filter((n) => n > 0);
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
  const t = cleanNumericOcrText(line).trim();
  if (!t || t.length < 2) return true;
  if (/^[^\p{L}\p{N}]+$/u.test(t)) return true;
  if (/^[xX*\d\s\-.:/()]+$/.test(t)) return true;
  if (/^(?:xxx|x{2,}|0[689]\d?[-x*]{2,})/i.test(t)) return true;
  // Masked phone/account anywhere as primary content
  if (/(?:x{3,}|[*]{3,}|[x*]{2,}-\d)/i.test(t) && t.length <= 28) return true;
  // Date & time lines (including dot-formatted time like "14.25 น.")
  if (/\d{1,2}[:.]\d{2}\s*(?:น\.?|am|pm)?/i.test(t) && t.length <= 36) return true;
  if (/^\d{1,2}\s*(?:ม\.ค\.|ก\.พ\.|มี\.ค\.|เม\.ย\.|พ\.ค\.|มิ\.ย\.|ก\.ค\.|ส\.ค\.|ก\.ย\.|ต\.ค\.|พ\.ย\.|ธ\.ค\.|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(t)) {
    return true;
  }
  // Bank names, app headers, QR verification labels, reference IDs
  if (
    /^(?:ธ\.|ธนาคาร|บมจ\.?ธนาคาร|bank|bangkok\s*bank|kasikorn|kbank|k\s*plus|k\+|make\s*by|scb|scb\s*easy|krungthai|next|krungsri|kma|bualuang|ttb|gsb|mymo|truemoney|shopeepay|กสิกรไทย|ไทยพาณิชย์|กรุงไทย|กรุงเทพ|กรุงศรี|ออมสิน|ทีทีบี|ทีเอ็มบีธนชาต|พร้อมเพย์|รหัสพร้อมเพย์|promptpay|e-?slip|สแกน|ตรวจสอบสลิป|biller\s*id|merchant\s*id|terminal|ref|reference|รหัสอ้างอิง|เลขที่อ้างอิง|เลขที่รายการ|รหัสรายการ)/i.test(
      t
    )
  ) {
    return true;
  }
  // Pure alphanumeric ref token (e.g. 015342142500BOR12345 or 202612071425AB123)
  if (/^[A-Za-z0-9\-_]{8,}$/.test(t) && /\d{4,}/.test(t)) {
    return true;
  }
  if (/^(?:โอนเงินสำเร็จ|ชำระเงินสำเร็จ|ทำรายการสำเร็จ|โอนสำเร็จ|สแกนจ่ายสำเร็จ|จ่ายบิลสำเร็จ|เติมเงินสำเร็จ|สำเร็จ|transfer\s*successful|payment\s*successful|successful)/i.test(t)) {
    return true;
  }
  if (/^(?:จาก|จากบัญชี|ผู้โอน|ผู้ชำระ|ต้นทาง|ไปยัง|ไปยังบัญชี|ไปที่|ผู้รับเงิน|ผู้รับโอน|บัญชีผู้รับ|ปลายทาง|จำนวนเงิน|จำนวน|ยอดโอน|ยอดชำระ|ยอดสุทธิ|ค่าธรรมเนียม|fee|from|sender|to|amount|total|บันทึกช่วยจำ|หมายเหตุ|note|memo)\s*:?\s*$/i.test(t)) {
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

function cleanExtractedSlipName(raw: string): string {
  return cleanNumericOcrText(raw)
    .replace(/\s+(?:(?:฿|THB)\s*[\d,]+(?:\.\d{1,2})?|[\d,]+\.\d{2}(?:\s*(?:บาท|THB|฿))?|\d+(?:,\d{3})+\s*(?:บาท|THB|฿)?).*$/i, '')
    .replace(/\s+(?:x{2,}[-\dx*]+|\d{3}-x-\d+).*$/i, '')
    .replace(/^[:\-–•|]+\s*/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 60);
}

export function parsePaymentSlipFromOcrText(
  rawLines: string[],
  rawText: string,
  activeMonth: string,
  expenses: ExpenseItem[] = [],
  visualRows: OcrVisualRow[] = []
): PaymentSlipExtractionResult {
  // Prefer visual-row-merged lines when available (fixes 2-column SCB/KTB/BBL slips), keeping rawLines as fallback
  const mergedRows: OcrVisualRow[] =
    visualRows.length > 0
      ? visualRows
          .map((r) => ({ ...r, text: cleanNumericOcrText(r.text).trim() }))
          .filter((r) => Boolean(r.text))
      : rawLines
          .map((l, idx) => ({
            text: cleanNumericOcrText(l).trim(),
            yCenter: idx * 24,
            height: 20,
            maxWordHeight: 20,
          }))
          .filter((r) => Boolean(r.text));

  const lines = mergedRows.map((r) => r.text);
  const fullNormalized = cleanNumericOcrText(rawText);
  const bankOrWallet = detectBankOrWalletFromSlip(fullNormalized);
  const { dateText, detectedMonth } = detectSlipDateAndMonth(lines, activeMonth);

  // 1) Extract slip transfer amount (ignore fee 0.00 / reference IDs / masked account numbers / timestamps)
  const amountLabelRe = /(?:จำนวนเงิน|จำนวน|ยอดโอน|ยอดชำระ|ยอดสุทธิ|ยอดเงิน|รวมทั้งสิ้น|amount|total|net\s*amount)/i;
  let amount = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (amountLabelRe.test(line)) {
      // Slice from the amount label up to any trailing fee label on the same visual row
      const labelPos = line.search(amountLabelRe);
      let segment = labelPos >= 0 ? line.slice(labelPos) : line;
      const feePos = segment.search(/(?:ค่าธรรมเนียม|fee|รหัสอ้างอิง|เลขที่รายการ|ref)/i);
      if (feePos > 0) {
        segment = segment.slice(0, feePos);
      }
      const onSameLine = parseAmountsFromLine(segment, true);
      if (onSameLine.length > 0) {
        amount = onSameLine[0];
        break;
      }
      // Look up to 3 lines ahead in case OCR placed a symbol/spacer between label and value
      for (let j = i + 1; j <= Math.min(lines.length - 1, i + 3); j++) {
        const nextLine = lines[j];
        if (/(?:ค่าธรรมเนียม|fee|บันทึกช่วยจำ|หมายเหตุ)/i.test(nextLine)) break;
        const onNext = parseAmountsFromLine(nextLine, true);
        if (onNext.length > 0) {
          amount = onNext[0];
          break;
        }
      }
      if (amount > 0) break;
    }
  }

  if (amount === 0) {
    // Pass B: line with explicit Thai Baht currency not on a fee/balance line
    for (const line of lines) {
      if (/ค่าธรรมเนียม|fee|ยอดคงเหลือ|balance/i.test(line)) continue;
      if (/บาท|thb|฿/i.test(line)) {
        const amts = parseAmountsFromLine(line, true);
        if (amts.length > 0) {
          amount = amts[0];
          break;
        }
      }
    }
  }

  if (amount === 0) {
    // Pass C: Rank numeric 2-decimal candidates across visual rows by font height & slip context
    const rankedCandidates: Array<{ value: number; score: number }> = [];
    for (const row of mergedRows) {
      const line = row.text;
      if (/ค่าธรรมเนียม|fee|รหัส|ref|เลขที่|ยอดคงเหลือ|balance/i.test(line)) continue;
      // Strip clock times like "14.25 น." before matching amounts
      const lineWithoutTime = line.replace(/\b\d{1,2}\.\d{2}\s*น\.?/gi, ' ');
      const matches = lineWithoutTime.match(/(?:\d{1,3}(?:,\d{3})+|\d{1,6})\.\d{2}/g) || [];
      for (const m of matches) {
        const v = Number(m.replace(/,/g, ''));
        if (Number.isFinite(v) && v > 0 && v < 1_000_000) {
          const rounded = Math.round(v * 100) / 100;
          const heightBonus = row.maxWordHeight * 10;
          const currencyBonus = /บาท|thb|฿/i.test(line) ? 200 : 0;
          rankedCandidates.push({
            value: rounded,
            score: heightBonus + currencyBonus + (rounded >= 10 ? 20 : 0),
          });
        }
      }
    }
    if (rankedCandidates.length > 0) {
      rankedCandidates.sort((a, b) => b.score - a.score);
      amount = rankedCandidates[0].value;
    }
  }

  // 2) Extract Memo (บันทึกช่วยจำ / หมายเหตุ)
  let memo = '';
  const memoLabelRe = /(?:บันทึกช่วยจำ|บันทึกช่วยจํา|หมายเหตุ|note|memo)\s*:?\s*(.*)$/i;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const memoMatch = memoLabelRe.exec(line);
    if (memoMatch) {
      const inlineMemo = cleanExtractedSlipName(memoMatch[1]);
      if (inlineMemo && !isSlipNoiseLine(inlineMemo)) {
        memo = inlineMemo;
      } else if (i + 1 < lines.length) {
        const nextClean = cleanExtractedSlipName(lines[i + 1]);
        if (nextClean && !isSlipNoiseLine(nextClean)) {
          memo = nextClean;
        }
      }
      break;
    }
  }

  // 3) Extract Recipient / Merchant name
  let recipientName = '';
  let toIndex = -1;
  const recipientLabelRe =
    /(?:ไปยังบัญชี|ไปยัง|ไปที่|ผู้รับเงิน|ผู้รับโอน|ชื่อผู้รับ|บัญชีผู้รับ|ชื่อบัญชีปลายทาง|ปลายทาง|เข้าบัญชี|โอนให้|ชำระให้|จ่ายให้|จ่ายบิล|ร้านค้า|ชื่อร้านค้า|biller|merchant|recipient|beneficiary|\bto\b)\s*:?\s*(.*)$/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    // Avoid mistaking "ไปยัง" inside "สแกนเพื่อ..." or "จาก ... ไปยัง ..."
    const toMatch = recipientLabelRe.exec(line);
    if (toMatch) {
      toIndex = i;
      const inlineTarget = cleanExtractedSlipName(toMatch[1]);
      if (inlineTarget && !isSlipNoiseLine(inlineTarget)) {
        recipientName = inlineTarget;
        break;
      }
      for (let j = i + 1; j <= Math.min(lines.length - 1, i + 3); j++) {
        const nextLine = cleanExtractedSlipName(lines[j]);
        if (/จำนวนเงิน|จำนวน|ยอดโอน|ยอดชำระ|ค่าธรรมเนียม|รหัสอ้างอิง|เลขที่รายการ|บันทึกช่วยจำ/i.test(nextLine)) {
          break;
        }
        if (nextLine && !isSlipNoiseLine(nextLine)) {
          recipientName = nextLine;
          break;
        }
      }
      if (recipientName) break;
    }
  }

  // Secondary recipient scan for K PLUS / PromptPay slips without an explicit "ไปยัง" keyword:
  // Skip header + sender block (first account/bank marker) and look before amount/ref section
  if (!recipientName && toIndex < 0) {
    const amountSectionIdx = lines.findIndex((l) =>
      /(?:จำนวนเงิน|จำนวน|ยอดโอน|ยอดชำระ|ค่าธรรมเนียม|เลขที่รายการ|รหัสอ้างอิง)/i.test(l)
    );
    const bodyLimit = amountSectionIdx > 0 ? amountSectionIdx : lines.length;
    const bodyLines = lines.slice(0, bodyLimit);

    // Find end of sender block: first masked account line or sender's bank line
    let senderEndIdx = -1;
    let passedSenderName = false;
    for (let i = 0; i < bodyLines.length; i++) {
      const l = bodyLines[i];
      if (/^(?:จาก|จากบัญชี|ผู้โอน|ผู้ชำระ|from|sender)\b/i.test(l)) {
        passedSenderName = true;
      }
      const isAccountOrBank =
        /(?:x{3,}|[*]{3,})/i.test(l) ||
        /^(?:ธ\.|ธนาคาร|กสิกรไทย|ไทยพาณิชย์|กรุงไทย|กรุงเทพ|กรุงศรี|ออมสิน|ทีทีบี)/i.test(l);
      if (isAccountOrBank) {
        senderEndIdx = i;
        if (passedSenderName || i >= 2) break;
      }
    }

    if (senderEndIdx >= 0) {
      for (let i = senderEndIdx + 1; i < bodyLines.length; i++) {
        const candidate = cleanExtractedSlipName(bodyLines[i]);
        if (candidate && !isSlipNoiseLine(candidate) && !parseAmountsFromLine(candidate).length) {
          recipientName = candidate;
          break;
        }
      }
    }

    if (!recipientName) {
      const nonNoise = bodyLines
        .map((l) => cleanExtractedSlipName(l))
        .filter(
          (l) =>
            Boolean(l) &&
            !isSlipNoiseLine(l) &&
            !/\d{1,2}[:.]\d{2}/.test(l) &&
            !parseAmountsFromLine(l).length &&
            !/จำนวน|ค่าธรรมเนียม|บันทึกช่วยจำ/.test(l)
        );
      if (nonNoise.length >= 2) {
        // Index 0 is usually sender name, index 1 is recipient/merchant
        recipientName = nonNoise[1];
      } else if (nonNoise.length === 1) {
        recipientName = nonNoise[0];
      }
    }
  }

  recipientName = cleanExtractedSlipName(recipientName);

  const primaryKeywordSource =
    memo ||
    recipientName ||
    (bankOrWallet ? `โอนผ่าน ${bankOrWallet}` : '');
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
    isoDate: parseFlexibleDateToIso(dateText, detectedMonth) || undefined,
    detectedMonth,
    note: noteParts.join(' · ') || 'บันทึกจากสลิป',
    suggestedCategory: inferred.suggestedCategory,
    suggestedSubCategory: inferred.suggestedSubCategory,
    isPaidDefault: true,
    confidence:
      amount > 0 && (recipientName || memo)
        ? 'high'
        : amount > 0 || recipientName || memo
        ? 'medium'
        : 'low',
    engineUsed: 'ocr',
    rawText,
  };
}

async function tryPostJsonWithTimeout<T>(
  url: string,
  payload: unknown,
  timeoutMs = 12000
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
      const detectedMon = String(d.detectedMonth || '').trim() || context.activeMonth;
      const dateStr = String(d.dateText || '').trim();
      return {
        amount: Math.max(0, Math.round((Number(d.amount) || 0) * 100) / 100),
        suggestedName: String(d.suggestedName || '').trim() || inferred.suggestedName,
        recipientName: String(d.recipientName || '').trim(),
        memo: String(d.memo || '').trim(),
        bankOrWallet: String(d.bankOrWallet || '').trim(),
        dateText: dateStr,
        isoDate: parseFlexibleDateToIso(dateStr, detectedMon) || undefined,
        detectedMonth: detectedMon,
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

  // Browser-side OCR fallback / GitHub Pages primary (Pass 1 normalized canvas, Pass 2 sharp/PSM-4 if incomplete)
  const pass1 = await runBrowserTesseractOcr(file, onProgress, 'slip', 1);
  let best = parsePaymentSlipFromOcrText(
    pass1.lines,
    pass1.rawText,
    context.activeMonth,
    context.expenses,
    pass1.visualRows
  );

  if (best.amount === 0 || (!best.recipientName && !best.memo)) {
    try {
      const pass2 = await runBrowserTesseractOcr(file, onProgress, 'slip', 2);
      const parsed2 = parsePaymentSlipFromOcrText(
        pass2.lines,
        pass2.rawText,
        context.activeMonth,
        context.expenses,
        pass2.visualRows
      );

      const score1 =
        (best.amount > 0 ? 10 : 0) +
        (best.memo ? 5 : 0) +
        (best.recipientName ? 4 : 0) +
        (best.bankOrWallet ? 1 : 0);
      const score2 =
        (parsed2.amount > 0 ? 10 : 0) +
        (parsed2.memo ? 5 : 0) +
        (parsed2.recipientName ? 4 : 0) +
        (parsed2.bankOrWallet ? 1 : 0);

      if (score2 > score1) {
        best = parsed2;
      } else if (best.amount === 0 && parsed2.amount > 0) {
        best = {
          ...best,
          amount: parsed2.amount,
          confidence: best.recipientName || best.memo ? 'high' : 'medium',
        };
      } else if (!best.recipientName && !best.memo && (parsed2.recipientName || parsed2.memo)) {
        best = {
          ...best,
          suggestedName: parsed2.suggestedName,
          recipientName: parsed2.recipientName,
          memo: parsed2.memo,
          suggestedCategory: parsed2.suggestedCategory,
          suggestedSubCategory: parsed2.suggestedSubCategory,
          confidence: best.amount > 0 ? 'high' : 'medium',
        };
      }
    } catch {
      // Keep pass 1 result if pass 2 encounters any issue
    }
  }

  onProgress?.({
    stage: 'parsing',
    progress: 100,
    message: 'อ่านสลิปด้วย OCR ในเบราว์เซอร์เสร็จสิ้น',
  });
  return best;
}
