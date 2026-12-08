import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Clock,
  ImagePlus,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CreditCardId } from '../types/budget';
import {
  ComputedCreditCardMetrics,
  THAI_MONTHS_SHORT,
  buildFutureMonthSequence,
  fmt,
  parseThaiMonthIndex,
} from '../data/defaultBudget';

export interface BillImportMonthlyUpdate {
  cardId: CreditCardId;
  month: string;
  amount: number;
  paid: boolean;
}

export interface BillImportApplyPayload {
  cardId: CreditCardId;
  updates: BillImportMonthlyUpdate[];
  switchToScheduleMode: boolean;
  updateMinimumPayment?: number;
  updateCustomBalance?: number;
}

interface CardBillImportModalProps {
  cardMetric: ComputedCreditCardMetrics | null;
  months: string[];
  activeMonth: string;
  onClose: () => void;
  onApply: (payload: BillImportApplyPayload) => void;
}

interface RawExtractedEntry {
  rawMonthText: string;
  dueDateText: string;
  billingThaiMonth: string;
  dueThaiMonth: string;
  amount: number;
  isPaid: boolean;
  confidence: 'high' | 'medium' | 'low';
}

interface ReviewBillRow {
  id: string;
  selected: boolean;
  rawMonthText: string;
  dueDateText: string;
  billingMonth: string;
  dueMonth: string;
  amountInput: string;
  isPaid: boolean;
  confidence: 'high' | 'medium' | 'low';
}

const THAI_SHORT_MONTH_SET = new Set<string>(THAI_MONTHS_SHORT);

function normalizeThaiShortMonth(raw: string): string | null {
  const s = String(raw || '').trim();
  for (const shortM of THAI_MONTHS_SHORT) {
    if (s.includes(shortM)) return shortM;
  }
  const engMap: Record<string, string> = {
    jan: 'ม.ค.',
    feb: 'ก.พ.',
    mar: 'มี.ค.',
    apr: 'เม.ย.',
    may: 'พ.ค.',
    jun: 'มิ.ย.',
    jul: 'ก.ค.',
    aug: 'ส.ค.',
    sep: 'ก.ย.',
    oct: 'ต.ค.',
    nov: 'พ.ย.',
    dec: 'ธ.ค.',
  };
  const lower = s.toLowerCase();
  for (const [k, v] of Object.entries(engMap)) {
    if (lower.includes(k)) return v;
  }
  return null;
}

function extractTwoDigitBeYear(text: string): number | null {
  const fourDigitMatch = /(20\d{2}|25\d{2})/.exec(String(text || ''));
  if (!fourDigitMatch) return null;
  const num = Number(fourDigitMatch[1]);
  if (!Number.isFinite(num)) return null;
  const beYear = num >= 2400 ? num : num + 543;
  return beYear % 100;
}

function resolveCanonicalThaiMonth(
  candidate: string,
  rawMonthText: string,
  dueDateText: string,
  activeMonth: string,
  mode: 'billing' | 'due'
): string {
  const cleanCandidate = String(candidate || '').trim();
  const parsedCandidate = parseThaiMonthIndex(cleanCandidate);

  // When dueDateText contains an explicit year (e.g. "01 ม.ค. 2027"), derive year deterministically
  const dueShort = normalizeThaiShortMonth(dueDateText);
  const dueYear2 = extractTwoDigitBeYear(dueDateText);
  const billShort = normalizeThaiShortMonth(rawMonthText);

  if (mode === 'due' && dueShort && dueYear2 !== null) {
    return `${dueShort} ${String(dueYear2).padStart(2, '0')}`;
  }

  if (mode === 'billing' && billShort && dueShort && dueYear2 !== null) {
    const billIdx = THAI_MONTHS_SHORT.indexOf(billShort as (typeof THAI_MONTHS_SHORT)[number]);
    const dueIdx = THAI_MONTHS_SHORT.indexOf(dueShort as (typeof THAI_MONTHS_SHORT)[number]);
    if (billIdx >= 0 && dueIdx >= 0) {
      // Example: billing "ธ.ค." (11) due "01 ม.ค. 2027" (0, year 70) -> billing is year 69
      const billYear2 = billIdx > dueIdx ? dueYear2 - 1 : dueYear2;
      return `${billShort} ${String(billYear2).padStart(2, '0')}`;
    }
  }

  if (parsedCandidate !== null) {
    const idx = ((parsedCandidate % 12) + 12) % 12;
    const yr = Math.floor(parsedCandidate / 12) % 100;
    return `${THAI_MONTHS_SHORT[idx]} ${String(yr).padStart(2, '0')}`;
  }

  // Fallback using activeMonth's BE year
  const activeIdx = parseThaiMonthIndex(activeMonth);
  const activeYear2 =
    activeIdx !== null ? Math.floor(activeIdx / 12) % 100 : 69;
  const shortPick =
    (mode === 'due' ? dueShort : billShort) ||
    billShort ||
    dueShort;
  if (shortPick && THAI_SHORT_MONTH_SET.has(shortPick)) {
    const activeMonthOnly = activeIdx !== null ? ((activeIdx % 12) + 12) % 12 : 0;
    const pickIdx = THAI_MONTHS_SHORT.indexOf(shortPick as (typeof THAI_MONTHS_SHORT)[number]);
    const yr =
      activeMonthOnly >= 9 && pickIdx <= 4
        ? (activeYear2 + 1) % 100
        : activeYear2;
    return `${shortPick} ${String(yr).padStart(2, '0')}`;
  }

  return activeMonth;
}

async function prepareImageForOcr(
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

    // Preserve small/crisp PNGs as-is when <= 2.5MB, otherwise compress smoothly to JPEG
    if (scale === 1 && file.size <= 2_500_000 && (file.type === 'image/png' || file.type === 'image/jpeg' || file.type === 'image/webp')) {
      return fallbackRead();
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return fallbackRead();
    }
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const outMime = file.type === 'image/png' && file.size <= 1_200_000 ? 'image/png' : 'image/jpeg';
    const dataUrl = canvas.toDataURL(outMime, 0.9);
    const commaIdx = dataUrl.indexOf(',');
    const base64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    return { base64, mimeType: outMime, previewUrl };
  } catch {
    return fallbackRead();
  }
}

export const CardBillImportModal: React.FC<CardBillImportModalProps> = ({
  cardMetric,
  months,
  activeMonth,
  onClose,
  onApply,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastFileRef = useRef<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [detectedSource, setDetectedSource] = useState('');
  const [summaryNote, setSummaryNote] = useState('');
  const [monthMappingMode, setMonthMappingMode] = useState<'billing' | 'due'>('billing');
  const [rows, setRows] = useState<ReviewBillRow[]>([]);
  const [statementTotalUsed, setStatementTotalUsed] = useState(0);
  const [detectedMinPayment, setDetectedMinPayment] = useState(0);
  const [applyMinPayment, setApplyMinPayment] = useState(false);
  const [applyCustomBalance, setApplyCustomBalance] = useState(false);
  const [switchToScheduleMode, setSwitchToScheduleMode] = useState(true);
  const [isDragging, setIsDragging] = useState(false);

  useEffect(() => {
    return () => {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
      }
    };
  }, [previewUrl]);

  useEffect(() => {
    if (!cardMetric) {
      lastFileRef.current = null;
      setRows([]);
      setErrorMsg('');
      setDetectedSource('');
      setSummaryNote('');
      setStatementTotalUsed(0);
      setDetectedMinPayment(0);
      setApplyMinPayment(false);
      setApplyCustomBalance(false);
      setSwitchToScheduleMode(true);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    } else {
      setSwitchToScheduleMode(true);
    }
  }, [cardMetric]);

  const monthOptions = useMemo(() => {
    const seq = buildFutureMonthSequence(
      months,
      months[0] || activeMonth,
      24
    ).map((entry) => entry.month);
    const set = new Set<string>(seq);
    rows.forEach((r) => {
      const m = monthMappingMode === 'due' ? r.dueMonth : r.billingMonth;
      if (m) set.add(m);
    });
    return Array.from(set).sort((a, b) => {
      const ia = parseThaiMonthIndex(a);
      const ib = parseThaiMonthIndex(b);
      if (ia !== null && ib !== null) return ia - ib;
      return a.localeCompare(b, 'th');
    });
  }, [months, activeMonth, rows, monthMappingMode]);

  const processImageFile = async (file: File) => {
    if (!cardMetric) return;
    if (!file.type.startsWith('image/')) {
      setErrorMsg('กรุณาเลือกไฟล์รูปภาพ (PNG, JPG, WEBP หรือ HEIC)');
      return;
    }

    lastFileRef.current = file;
    setErrorMsg('');
    setIsAnalyzing(true);
    try {
      const prepared = await prepareImageForOcr(file);
      setPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return prepared.previewUrl;
      });

      const res = await fetch('/api/extract-card-bill', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: prepared.base64,
          mimeType: prepared.mimeType,
          cardName: cardMetric.card.name,
          activeMonth,
          knownMonths: months,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMsg(
          typeof data?.error === 'string'
            ? data.error
            : 'อ่านรูปภาพบิลไม่สำเร็จ กรุณาลองใหม่'
        );
        setRows([]);
        return;
      }

      const rawEntries: RawExtractedEntry[] = Array.isArray(data?.entries)
        ? data.entries
        : [];

      const mappedRows: ReviewBillRow[] = rawEntries.map((entry, idx) => {
        const billingMonth = resolveCanonicalThaiMonth(
          entry.billingThaiMonth || '',
          entry.rawMonthText || '',
          entry.dueDateText || '',
          activeMonth,
          'billing'
        );
        const dueMonth = resolveCanonicalThaiMonth(
          entry.dueThaiMonth || entry.billingThaiMonth || '',
          entry.rawMonthText || '',
          entry.dueDateText || '',
          activeMonth,
          'due'
        );
        return {
          id: `bill_row_${Date.now()}_${idx}`,
          selected: Number(entry.amount) > 0,
          rawMonthText: entry.rawMonthText || '',
          dueDateText: entry.dueDateText || '',
          billingMonth,
          dueMonth,
          amountInput:
            Number(entry.amount) > 0 ? String(Number(entry.amount)) : '0',
          isPaid: Boolean(entry.isPaid),
          confidence:
            entry.confidence === 'low' || entry.confidence === 'medium'
              ? entry.confidence
              : 'high',
        };
      });

      setDetectedSource(String(data?.detectedSource || '').trim());
      setSummaryNote(String(data?.summaryNote || '').trim());
      const stUsed = Math.max(0, Number(data?.statementTotalUsed) || 0);
      const minPay = Math.max(0, Number(data?.minimumPayment) || 0);
      setStatementTotalUsed(stUsed);
      setDetectedMinPayment(minPay);
      setApplyMinPayment(minPay > 0);
      setApplyCustomBalance(false);
      setMonthMappingMode('billing');
      setRows(mappedRows);

      if (mappedRows.length === 0) {
        setErrorMsg(
          'ไม่พบรายการยอดเงินรายเดือนในรูปภาพ ลองเลือกรูปที่เห็นเดือนและตัวเลขชัดเจน หรือเพิ่มแถวเองด้านล่าง'
        );
      }
    } catch {
      setErrorMsg('ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์อ่านรูปภาพได้ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const processImageFileRef = useRef(processImageFile);
  processImageFileRef.current = processImageFile;

  useEffect(() => {
    if (!cardMetric) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void processImageFileRef.current(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [cardMetric]);

  if (!cardMetric) return null;

  const { card } = cardMetric;
  const hasSeparateDueMonths = rows.some(
    (r) => r.dueMonth && r.billingMonth && r.dueMonth !== r.billingMonth
  );

  const selectedRows = rows.filter(
    (r) => r.selected && (Number(r.amountInput) || 0) >= 0
  );
  const selectedUnpaidTotal =
    Math.round(
      selectedRows
        .filter((r) => !r.isPaid)
        .reduce((sum, r) => sum + Math.max(0, Number(r.amountInput) || 0), 0) *
        100
    ) / 100;
  const selectedAllTotal =
    Math.round(
      selectedRows.reduce(
        (sum, r) => sum + Math.max(0, Number(r.amountInput) || 0),
        0
      ) * 100
    ) / 100;

  const updateRowMonth = (rowId: string, nextMonth: string) => {
    setRows((prev) =>
      prev.map((r) =>
        r.id !== rowId
          ? r
          : monthMappingMode === 'due'
          ? { ...r, dueMonth: nextMonth }
          : { ...r, billingMonth: nextMonth }
      )
    );
  };

  const handleAddBlankRow = () => {
    setRows((prev) => [
      ...prev,
      {
        id: `bill_row_${Date.now()}_manual`,
        selected: true,
        rawMonthText: 'เพิ่มเอง',
        dueDateText: '',
        billingMonth: activeMonth,
        dueMonth: activeMonth,
        amountInput: '',
        isPaid: false,
        confidence: 'high',
      },
    ]);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedRows.length === 0) {
      setErrorMsg('กรุณาเลือกอย่างน้อย 1 เดือนเพื่อบันทึกเข้าบัตร');
      return;
    }

    // Merge rows targeting the same month cleanly if any duplicate exists
    const byMonth = new Map<
      string,
      { amount: number; paid: boolean }
    >();
    selectedRows.forEach((r) => {
      const targetMon =
        monthMappingMode === 'due' ? r.dueMonth : r.billingMonth;
      if (!targetMon) return;
      const amt = Math.round(Math.max(0, Number(r.amountInput) || 0) * 100) / 100;
      const existing = byMonth.get(targetMon);
      if (existing) {
        byMonth.set(targetMon, {
          amount: Math.round((existing.amount + amt) * 100) / 100,
          paid: existing.paid && r.isPaid,
        });
      } else {
        byMonth.set(targetMon, { amount: amt, paid: r.isPaid });
      }
    });

    const updates: BillImportMonthlyUpdate[] = Array.from(byMonth.entries()).map(
      ([month, info]) => ({
        cardId: card.id,
        month,
        amount: info.amount,
        paid: info.paid,
      })
    );

    if (updates.length === 0) {
      setErrorMsg('ไม่พบเดือนที่ถูกต้องสำหรับบันทึก');
      return;
    }

    onApply({
      cardId: card.id,
      updates,
      switchToScheduleMode: applyCustomBalance ? false : switchToScheduleMode,
      updateMinimumPayment:
        applyMinPayment && detectedMinPayment > 0
          ? detectedMinPayment
          : undefined,
      updateCustomBalance:
        applyCustomBalance && statementTotalUsed > 0
          ? statementTotalUsed
          : undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bill-import-modal-title"
    >
      <div className="bg-white rounded-t-2xl sm:rounded-xl border border-slate-200 w-full max-w-4xl max-h-[92vh] overflow-y-auto p-4 sm:p-6 shadow-xl">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-3 pb-3.5 border-b border-slate-100">
          <div className="min-w-0">
            <h3
              id="bill-import-modal-title"
              className="text-base sm:text-lg font-heading font-bold text-slate-900 flex items-center gap-2"
            >
              <Camera className="w-5 h-5 text-[#006A63] shrink-0" />
              <span className="truncate">
                อัพรูปยอดบิลเข้าบัตร — {card.name}
              </span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              อัปโหลดหรือวางรูปหน้าจอบิลรายเดือน (เช่น SPayLater, บัตรเครดิต, แอปธนาคาร) ระบบจะอ่านเดือน จำนวนเงิน และสถานะชำระให้ตรวจสอบก่อนบันทึก
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg shrink-0"
            aria-label="ปิดหน้าต่าง"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                void processImageFile(file);
              }
              e.target.value = '';
            }}
          />

          {/* Upload Dropzone + Preview Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <div className={previewUrl ? 'lg:col-span-4' : 'lg:col-span-12'}>
              {!previewUrl ? (
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setIsDragging(true);
                  }}
                  onDragLeave={() => setIsDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setIsDragging(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file) void processImageFile(file);
                  }}
                  className={`rounded-xl border-2 border-dashed p-6 sm:p-8 text-center transition ${
                    isDragging
                      ? 'border-[#006A63] bg-[#E6F3F2]/50'
                      : 'border-slate-300 bg-slate-50/70 hover:border-[#006A63]/60'
                  }`}
                >
                  <div className="w-12 h-12 rounded-full bg-[#E6F3F2] text-[#006A63] flex items-center justify-center mx-auto mb-3">
                    <ImagePlus className="w-6 h-6" />
                  </div>
                  <div className="text-sm sm:text-base font-heading font-bold text-slate-900">
                    เลือกรูปยอดบิลจากมือถือหรือคอมพิวเตอร์
                  </div>
                  <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                    รองรับภาพแคปหน้าจอบิลหลายเดือนหรือบิลเดือนเดียว สามารถลากรูปมาวาง หรือกด Ctrl+V เพื่อวางภาพหน้าจอได้ทันที
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={isAnalyzing}
                      className="inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-lg bg-[#006A63] hover:bg-[#004D48] text-white text-sm font-heading font-semibold transition whitespace-nowrap disabled:opacity-60"
                    >
                      <Upload className="w-4 h-4" />
                      <span>เลือกรูปภาพบิล</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleAddBlankRow}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs sm:text-sm font-heading font-medium transition whitespace-nowrap"
                    >
                      <Plus className="w-4 h-4" />
                      <span>เพิ่มแถวกรอกเอง</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
                    <img
                      src={previewUrl}
                      alt="ตัวอย่างรูปภาพบิลที่อัปโหลด"
                      className="w-full max-h-[340px] object-contain mx-auto"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isAnalyzing}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 min-h-[42px] rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-heading font-semibold text-slate-700 transition whitespace-nowrap disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isAnalyzing ? 'animate-spin' : ''}`} />
                    <span>เปลี่ยนรูปภาพใหม่</span>
                  </button>
                </div>
              )}
            </div>

            {/* Extracted & Editable Results Column */}
            {(previewUrl || rows.length > 0 || isAnalyzing || errorMsg) && (
              <div className={previewUrl ? 'lg:col-span-8 space-y-3.5' : 'lg:col-span-12 space-y-3.5'}>
                {isAnalyzing && (
                  <div className="rounded-xl border border-[#006A63]/25 bg-[#E6F3F2]/60 p-5 flex items-center gap-3 text-sm font-heading text-[#004D48]">
                    <Loader2 className="w-5 h-5 animate-spin text-[#006A63] shrink-0" />
                    <div>
                      <div className="font-bold">
                        กำลังอ่านเดือน จำนวนเงิน และสถานะชำระจากรูปภาพ...
                      </div>
                      <div className="text-xs opacity-80 mt-0.5">
                        ใช้เวลาประมาณ 1–3 วินาที
                      </div>
                    </div>
                  </div>
                )}

                {errorMsg && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-3 space-y-2.5 text-xs font-heading text-rose-700">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{errorMsg}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pl-6">
                      {lastFileRef.current && (
                        <button
                          type="button"
                          disabled={isAnalyzing}
                          onClick={() => {
                            if (lastFileRef.current) {
                              void processImageFile(lastFileRef.current);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-white border border-rose-200 hover:bg-rose-100 text-rose-800 font-semibold transition whitespace-nowrap"
                        >
                          <RefreshCw className="w-3.5 h-3.5" />
                          <span>ลองอ่านรูปนี้อีกครั้ง</span>
                        </button>
                      )}
                      {rows.length === 0 && (
                        <button
                          type="button"
                          onClick={handleAddBlankRow}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-semibold transition whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>เพิ่มเดือนกรอกเอง</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {!isAnalyzing && rows.length > 0 && (
                  <>
                    {/* Summary Metadata Strip (Unboxed Typography) */}
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 pb-2 border-b border-slate-100">
                      <div className="text-xs font-heading text-slate-600">
                        <strong className="text-slate-900">
                          {detectedSource || card.name}
                        </strong>
                        <span aria-hidden="true"> · </span>
                        <span>พบ {rows.length} รายการ</span>
                        {summaryNote && (
                          <>
                            <span aria-hidden="true"> · </span>
                            <span className="text-slate-500">{summaryNote}</span>
                          </>
                        )}
                      </div>

                      <div className="text-xs font-heading text-slate-700 whitespace-nowrap">
                        รวมที่เลือก:{' '}
                        <strong className="font-num text-orange-700">
                          ฿{fmt(selectedUnpaidTotal)}
                        </strong>
                        {selectedAllTotal !== selectedUnpaidTotal && (
                          <span className="text-slate-500 font-num">
                            {' '}
                            (ทั้งหมด ฿{fmt(selectedAllTotal)})
                          </span>
                        )}
                      </div>
                    </div>

                    {/* Month Mapping Mode Switcher (Billing month vs Due date month) */}
                    {hasSeparateDueMonths && (
                      <div className="rounded-lg bg-slate-50 border border-slate-200 p-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                        <span className="text-xs font-heading text-slate-700">
                          การจับคู่เดือนลงตารางรายจ่าย:
                        </span>
                        <div className="grid grid-cols-2 sm:inline-flex p-0.5 bg-white border border-slate-200 rounded-lg">
                          <button
                            type="button"
                            onClick={() => setMonthMappingMode('billing')}
                            className={`px-2.5 py-1.5 sm:py-1 rounded-md text-[11px] font-heading font-semibold transition whitespace-nowrap ${
                              monthMappingMode === 'billing'
                                ? 'bg-[#006A63] text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            ตามเดือนรอบบิล (เช่น ธ.ค. 69)
                          </button>
                          <button
                            type="button"
                            onClick={() => setMonthMappingMode('due')}
                            className={`px-2.5 py-1.5 sm:py-1 rounded-md text-[11px] font-heading font-semibold transition whitespace-nowrap ${
                              monthMappingMode === 'due'
                                ? 'bg-[#006A63] text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            ตามเดือนครบกำหนด (เช่น ม.ค. 70)
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Mobile Review List */}
                    <div className="md:hidden rounded-lg border border-slate-200 divide-y divide-slate-200 bg-white">
                      {rows.map((row) => {
                        const targetMonth =
                          monthMappingMode === 'due'
                            ? row.dueMonth
                            : row.billingMonth;
                        return (
                          <div
                            key={row.id}
                            className={`p-3 space-y-2.5 ${
                              row.selected ? 'bg-white' : 'bg-slate-50/80 opacity-60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <label className="inline-flex items-center gap-2 cursor-pointer min-w-0">
                                <input
                                  type="checkbox"
                                  checked={row.selected}
                                  onChange={(e) =>
                                    setRows((prev) =>
                                      prev.map((item) =>
                                        item.id === row.id
                                          ? { ...item, selected: e.target.checked }
                                          : item
                                      )
                                    )
                                  }
                                  className="w-4 h-4 accent-[#006A63] rounded"
                                />
                                <div className="min-w-0">
                                  <div className="text-xs font-heading font-bold text-slate-900 truncate">
                                    ในรูป: {row.rawMonthText || targetMonth}
                                  </div>
                                  {row.dueDateText && (
                                    <div className="text-[11px] font-heading text-slate-500 truncate">
                                      ครบกำหนด {row.dueDateText}
                                    </div>
                                  )}
                                </div>
                              </label>

                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRows((prev) =>
                                      prev.map((item) =>
                                        item.id === row.id
                                          ? { ...item, isPaid: !item.isPaid }
                                          : item
                                      )
                                    )
                                  }
                                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-[11px] font-heading font-semibold whitespace-nowrap ${
                                    row.isPaid
                                      ? 'bg-emerald-50 text-[#0F766E]'
                                      : 'bg-amber-50 text-amber-800'
                                  }`}
                                >
                                  {row.isPaid ? (
                                    <>
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>จ่ายแล้ว</span>
                                    </>
                                  ) : (
                                    <>
                                      <Clock className="w-3.5 h-3.5" />
                                      <span>รอจ่าย</span>
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setRows((prev) =>
                                      prev.filter((item) => item.id !== row.id)
                                    )
                                  }
                                  className="p-1.5 text-slate-400 hover:text-rose-600 rounded"
                                  aria-label="ลบแถว"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>

                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <span className="block text-[11px] font-heading text-slate-500 mb-1">
                                  บันทึกลงเดือน
                                </span>
                                <select
                                  value={targetMonth}
                                  onChange={(e) =>
                                    updateRowMonth(row.id, e.target.value)
                                  }
                                  className="w-full min-h-[40px] border border-slate-300 rounded-lg px-2.5 py-1.5 text-base font-heading font-semibold bg-white focus:outline-none focus:border-[#006A63]"
                                >
                                  {monthOptions.map((mon) => (
                                    <option key={mon} value={mon}>
                                      {mon}
                                    </option>
                                  ))}
                                </select>
                              </div>

                              <div>
                                <span className="block text-[11px] font-heading text-slate-500 mb-1">
                                  จำนวนเงิน (บาท)
                                </span>
                                <input
                                  type="number"
                                  inputMode="decimal"
                                  min="0"
                                  step="0.01"
                                  value={row.amountInput}
                                  onChange={(e) =>
                                    setRows((prev) =>
                                      prev.map((item) =>
                                        item.id === row.id
                                          ? { ...item, amountInput: e.target.value }
                                          : item
                                      )
                                    )
                                  }
                                  className="w-full min-h-[40px] border border-slate-300 rounded-lg px-2.5 py-1.5 text-right text-base font-num font-bold text-slate-900 focus:outline-none focus:border-[#006A63]"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {/* Desktop Review Table */}
                    <div className="hidden md:block overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-slate-100 text-slate-700 font-heading border-b border-slate-200">
                            <th className="py-2.5 px-2.5 text-center whitespace-nowrap">
                              เลือก
                            </th>
                            <th className="py-2.5 px-3 whitespace-nowrap">
                              ข้อมูลจากรูป
                            </th>
                            <th className="py-2.5 px-3 whitespace-nowrap">
                              บันทึกลงเดือน
                            </th>
                            <th className="py-2.5 px-3 text-right whitespace-nowrap">
                              จำนวนเงิน (บาท)
                            </th>
                            <th className="py-2.5 px-3 text-center whitespace-nowrap">
                              สถานะ
                            </th>
                            <th className="py-2.5 px-2 text-center whitespace-nowrap">
                              ลบ
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {rows.map((row) => {
                            const targetMonth =
                              monthMappingMode === 'due'
                                ? row.dueMonth
                                : row.billingMonth;
                            return (
                              <tr
                                key={row.id}
                                className={
                                  row.selected
                                    ? 'bg-white hover:bg-slate-50/70'
                                    : 'bg-slate-50/80 opacity-60'
                                }
                              >
                                <td className="py-2 px-2.5 text-center">
                                  <input
                                    type="checkbox"
                                    checked={row.selected}
                                    onChange={(e) =>
                                      setRows((prev) =>
                                        prev.map((item) =>
                                          item.id === row.id
                                            ? { ...item, selected: e.target.checked }
                                            : item
                                        )
                                      )
                                    }
                                    aria-label={`เลือกรายการ ${row.rawMonthText}`}
                                    className="w-4 h-4 accent-[#006A63] rounded cursor-pointer"
                                  />
                                </td>
                                <td className="py-2 px-3">
                                  <div className="font-heading font-semibold text-slate-900">
                                    {row.rawMonthText || targetMonth}
                                    {row.confidence === 'low' && (
                                      <span className="ml-1.5 text-[10px] text-amber-700 font-medium">
                                        (ควรตรวจซ้ำ)
                                      </span>
                                    )}
                                  </div>
                                  {row.dueDateText && (
                                    <div className="text-[11px] font-heading text-slate-500">
                                      ครบกำหนด {row.dueDateText}
                                    </div>
                                  )}
                                </td>
                                <td className="py-2 px-3">
                                  <select
                                    value={targetMonth}
                                    onChange={(e) =>
                                      updateRowMonth(row.id, e.target.value)
                                    }
                                    className="border border-slate-300 rounded-md px-2 py-1 text-xs font-heading font-semibold bg-white focus:outline-none focus:border-[#006A63]"
                                  >
                                    {monthOptions.map((mon) => (
                                      <option key={mon} value={mon}>
                                        {mon}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="py-2 px-3 text-right">
                                  <input
                                    type="number"
                                    inputMode="decimal"
                                    min="0"
                                    step="0.01"
                                    value={row.amountInput}
                                    onChange={(e) =>
                                      setRows((prev) =>
                                        prev.map((item) =>
                                          item.id === row.id
                                            ? {
                                                ...item,
                                                amountInput: e.target.value,
                                              }
                                            : item
                                        )
                                      )
                                    }
                                    className="w-28 border border-slate-300 rounded-md px-2 py-1 text-right text-xs font-num font-bold text-slate-900 focus:outline-none focus:border-[#006A63]"
                                  />
                                </td>
                                <td className="py-2 px-3 text-center">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRows((prev) =>
                                        prev.map((item) =>
                                          item.id === row.id
                                            ? { ...item, isPaid: !item.isPaid }
                                            : item
                                        )
                                      )
                                    }
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-heading font-semibold whitespace-nowrap transition ${
                                      row.isPaid
                                        ? 'bg-emerald-50 text-[#0F766E] hover:bg-emerald-100'
                                        : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                                    }`}
                                  >
                                    {row.isPaid ? (
                                      <>
                                        <CheckCircle2 className="w-3 h-3" />
                                        <span>จ่ายแล้ว</span>
                                      </>
                                    ) : (
                                      <>
                                        <Clock className="w-3 h-3" />
                                        <span>รอจ่าย</span>
                                      </>
                                    )}
                                  </button>
                                </td>
                                <td className="py-2 px-2 text-center">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRows((prev) =>
                                        prev.filter((item) => item.id !== row.id)
                                      )
                                    }
                                    className="p-1 text-slate-400 hover:text-rose-600 rounded"
                                    aria-label="ลบแถว"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={handleAddBlankRow}
                        className="inline-flex items-center gap-1 text-xs font-heading font-semibold text-[#006A63] hover:underline py-1"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>เพิ่มเดือนเองอีกแถว</span>
                      </button>

                      {!cardMetric.linkedExpense && (
                        <span className="text-[11px] font-heading text-slate-500">
                          บัตรนี้ยังไม่ได้เชื่อมรายการจ่าย ระบบจะสร้างรายการ "{card.name}" และเชื่อมให้อัตโนมัติ
                        </span>
                      )}
                    </div>

                    {/* Sync Behavior Checkboxes */}
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs font-heading text-slate-700">
                      <label className="flex items-start gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={switchToScheduleMode && !applyCustomBalance}
                          disabled={applyCustomBalance}
                          onChange={(e) =>
                            setSwitchToScheduleMode(e.target.checked)
                          }
                          className="mt-0.5 accent-[#006A63] rounded"
                        />
                        <span>
                          รวมยอดค้างใช้จ่ายของบัตรอัตโนมัติจากตารางรายเดือนที่บันทึกนี้ (ใช้โหมดรวมตามตารางจ่าย)
                        </span>
                      </label>

                      {detectedMinPayment > 0 && (
                        <label className="flex items-start gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={applyMinPayment}
                            onChange={(e) =>
                              setApplyMinPayment(e.target.checked)
                            }
                            className="mt-0.5 accent-[#006A63] rounded"
                          />
                          <span>
                            บันทึกยอดชำระขั้นต่ำที่ตรวจพบในภาพ:{' '}
                            <strong className="font-num text-slate-900">
                              ฿{fmt(detectedMinPayment)}
                            </strong>
                          </span>
                        </label>
                      )}

                      {statementTotalUsed > 0 && (
                        <label className="flex items-start gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={applyCustomBalance}
                            onChange={(e) =>
                              setApplyCustomBalance(e.target.checked)
                            }
                            className="mt-0.5 accent-[#006A63] rounded"
                          />
                          <span>
                            อัปเดตยอดใช้จ่ายคงค้างรวมแบบกำหนดเองตามภาพ:{' '}
                            <strong className="font-num text-orange-700">
                              ฿{fmt(statementTotalUsed)}
                            </strong>
                          </span>
                        </label>
                      )}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Modal Footer Actions */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-4 py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading text-slate-600 hover:bg-slate-100"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              disabled={isAnalyzing || selectedRows.length === 0}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-5 py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading font-semibold bg-[#006A63] hover:bg-[#004D48] text-white disabled:opacity-50 whitespace-nowrap"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>
                บันทึกตามรูปเข้าบัตร ({selectedRows.length} เดือน)
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
