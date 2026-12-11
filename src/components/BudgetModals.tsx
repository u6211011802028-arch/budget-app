import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Loader2,
  Receipt,
  RefreshCw,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { BudgetCategory, EssentialSubcategory, ExpenseItem } from '../types/budget';
import {
  ESSENTIAL_SUBCATEGORIES,
  EXPENSE_CATEGORY_OPTIONS,
  ExpenseNameSuggestion,
  buildExpenseNameCatalog,
  buildFutureMonthSequence,
  detectEssentialSubcategory,
  findSimilarExistingExpenses,
  fmt,
  getAutocompleteExpenseSuggestions,
  getThaiMonthLabelFromIsoDate,
  getTodayIsoDate,
  isFuelExpenseInput,
  isValidIsoDate,
  recordExpenseNameHistory,
  resolveBlueCardTargetMonth,
  resolveEssentialSubcategory,
} from '../data/defaultBudget';
import {
  OcrProgressInfo,
  PaymentSlipExtractionResult,
  extractPaymentSlipSmart,
  isAcceptedImageFile,
  prepareImageDataUrl,
} from '../services/imageOcr';

interface AddExpenseModalProps {
  isOpen: boolean;
  initialSlipMode?: boolean;
  months: string[];
  activeMonth: string;
  expenses: ExpenseItem[];
  onClose: () => void;
  onRenameExistingExpense?: (expenseIds: number[], newName: string) => void;
  onSubmit: (data: {
    name: string;
    amount: number;
    note: string;
    category: BudgetCategory;
    subCategory?: EssentialSubcategory;
    recurring: boolean;
    recurringStartMonth: string;
    recurringEndMonth: string;
    recurringMonths: number;
    paid: boolean;
    chargeToBlueCard?: boolean;
    targetMonth?: string;
    expenseDate?: string;
  }) => void;
}

export const AddExpenseModal: React.FC<AddExpenseModalProps> = ({
  isOpen,
  initialSlipMode = false,
  months,
  activeMonth,
  expenses,
  onClose,
  onRenameExistingExpense,
  onSubmit,
}) => {
  const slipFileInputRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState<string>(() => getTodayIsoDate());
  const [note, setNote] = useState('');
  const [category, setCategory] = useState<BudgetCategory>('ค่าใช้จ่ายจำเป็น (40%)');
  const [subCategory, setSubCategory] = useState<EssentialSubcategory>('จำเป็นอื่นๆ');
  const [categoryManual, setCategoryManual] = useState(false);
  const [subCategoryManual, setSubCategoryManual] = useState(false);
  const [recurring, setRecurring] = useState(false);
  const [recurringMode, setRecurringMode] = useState<'split' | 'fixed'>('split');
  const [recurringStartMonth, setRecurringStartMonth] = useState(activeMonth);
  const [singleTargetMonth, setSingleTargetMonth] = useState(activeMonth);
  const [durationMonths, setDurationMonths] = useState('');
  const [recurringEndMonth, setRecurringEndMonth] = useState('');
  const [paid, setPaid] = useState(false);
  const [chargeToBlueCard, setChargeToBlueCard] = useState(true);
  const [isNameDropdownOpen, setIsNameDropdownOpen] = useState(false);
  const [renamedNotice, setRenamedNotice] = useState('');
  const [slipPreviewUrl, setSlipPreviewUrl] = useState<string | null>(null);
  const [isScanningSlip, setIsScanningSlip] = useState(false);
  const [slipProgress, setSlipProgress] = useState<OcrProgressInfo | null>(null);
  const [slipResult, setSlipResult] = useState<PaymentSlipExtractionResult | null>(null);
  const [slipError, setSlipError] = useState('');
  const [isSlipDragging, setIsSlipDragging] = useState(false);

  const nameCatalog = useMemo(
    () => buildExpenseNameCatalog(expenses, activeMonth),
    [expenses, activeMonth]
  );

  const autocompleteSuggestions = useMemo(
    () => getAutocompleteExpenseSuggestions(name, nameCatalog, [], 7),
    [name, nameCatalog]
  );

  const similarMatches = useMemo(
    () => findSimilarExistingExpenses(name, nameCatalog, [], 2),
    [name, nameCatalog]
  );

  const shouldShowNameDropdown =
    isNameDropdownOpen &&
    autocompleteSuggestions.length > 0 &&
    !(
      autocompleteSuggestions.length === 1 &&
      autocompleteSuggestions[0].name.trim() === name.trim()
    );

  const parsedDuration = Math.max(0, parseInt(durationMonths, 10) || 0);

  const startMonthOptions = useMemo(
    () => buildFutureMonthSequence(months, months[0] || activeMonth, 24),
    [months, activeMonth]
  );

  const effectiveStartMonth = recurringStartMonth || activeMonth;

  const futureOptions = useMemo(
    () =>
      buildFutureMonthSequence(
        months,
        effectiveStartMonth,
        Math.max(36, parsedDuration + 6)
      ),
    [months, effectiveStartMonth, parsedDuration]
  );

  const isFuel = useMemo(
    () => isFuelExpenseInput(name, category, subCategory),
    [name, category, subCategory]
  );
  const shouldChargeBlueCard = isFuel && chargeToBlueCard;

  const blueCardResolution = useMemo(
    () =>
      resolveBlueCardTargetMonth(
        expenses,
        months,
        recurring ? effectiveStartMonth : singleTargetMonth || activeMonth
      ),
    [expenses, months, recurring, effectiveStartMonth, singleTargetMonth, activeMonth]
  );

  useEffect(() => {
    return () => {
      if (slipPreviewUrl) {
        URL.revokeObjectURL(slipPreviewUrl);
      }
    };
  }, [slipPreviewUrl]);

  useEffect(() => {
    if (isOpen) {
      setName('');
      setAmount('');
      setExpenseDate(getTodayIsoDate());
      setNote('');
      setCategory('ค่าใช้จ่ายจำเป็น (40%)');
      setSubCategory('จำเป็นอื่นๆ');
      setCategoryManual(false);
      setSubCategoryManual(false);
      setRecurring(false);
      setRecurringMode('split');
      setRecurringStartMonth(activeMonth);
      setSingleTargetMonth(activeMonth);
      setDurationMonths('');
      setRecurringEndMonth('');
      setPaid(false);
      setChargeToBlueCard(true);
      setIsNameDropdownOpen(false);
      setRenamedNotice('');
      setIsScanningSlip(false);
      setSlipProgress(null);
      setSlipResult(null);
      setSlipError('');
      setSlipPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return null;
      });
    }
  }, [isOpen, activeMonth]);

  const processSlipFile = async (file: File) => {
    if (!isAcceptedImageFile(file)) {
      setSlipError('กรุณาเลือกไฟล์รูปภาพสลิป (PNG, JPG, WEBP หรือ HEIC)');
      return;
    }

    setSlipError('');
    setSlipResult(null);
    setSlipProgress({
      stage: 'preparing',
      progress: 10,
      message: 'กำลังเตรียมรูปสลิป...',
    });
    setIsScanningSlip(true);

    try {
      const prepared = await prepareImageDataUrl(file);
      setSlipPreviewUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return prepared.previewUrl;
      });

      const result = await extractPaymentSlipSmart(
        file,
        { base64: prepared.base64, mimeType: prepared.mimeType },
        {
          activeMonth,
          knownMonths: months,
          expenses,
        },
        (progressInfo) => setSlipProgress(progressInfo)
      );

      setSlipResult(result);
      const hasDetectedName = Boolean(
        result.suggestedName && result.suggestedName !== 'รายจ่ายจากสลิป'
      );

      if (result.amount > 0) {
        setAmount(String(result.amount));
        if (!hasDetectedName && !result.recipientName && !result.memo) {
          setSlipError(
            'อ่านยอดเงินได้แล้ว แต่ไม่พบชื่อผู้รับ/บันทึกช่วยจำในสลิป กรุณาตรวจสอบชื่อรายการด้านล่าง'
          );
        }
      } else if (hasDetectedName || result.recipientName || result.memo) {
        setAmount('');
        setSlipError('อ่านสลิปได้บางส่วน แต่ไม่พบตัวเลขยอดเงินชัดเจน กรุณากรอกยอดเงินด้านล่าง');
      } else {
        setAmount('');
        setSlipError(
          'ไม่สามารถอ่านชื่อรายการและจำนวนเงินจากรูปสลิปนี้ได้ชัดเจน กรุณาลองเลือกรูปที่คมชัดขึ้น หรือกรอกข้อมูลด้านล่าง'
        );
      }

      if (result.suggestedName && (hasDetectedName || result.amount > 0)) {
        setName(result.suggestedName);
      }
      if (result.note) {
        setNote(result.note);
      }
      if (!categoryManual) {
        setCategory(result.suggestedCategory);
      }
      if (!subCategoryManual && result.suggestedSubCategory) {
        setSubCategory(result.suggestedSubCategory);
      }
      if (result.isoDate && isValidIsoDate(result.isoDate)) {
        setExpenseDate(result.isoDate);
      }
      const detectedMon =
        result.detectedMonth ||
        (result.isoDate ? getThaiMonthLabelFromIsoDate(result.isoDate) : null);
      if (detectedMon) {
        setSingleTargetMonth(detectedMon);
      }
      setPaid(result.isPaidDefault);
    } catch (err: unknown) {
      const detail = err instanceof Error && err.message ? ` (${err.message})` : '';
      setSlipError(
        `ไม่สามารถอ่านสลิปนี้ได้${detail} ลองเลือกรูปที่คมชัดขึ้น หรือกรอกข้อมูลด้วยตนเองด้านล่าง`
      );
    } finally {
      setIsScanningSlip(false);
      setSlipProgress(null);
    }
  };

  const processSlipFileRef = useRef(processSlipFile);
  processSlipFileRef.current = processSlipFile;

  useEffect(() => {
    if (!isOpen) return;
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void processSlipFileRef.current(file);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [isOpen]);

  if (!isOpen) return null;

  const numAmt = Number(amount) || 0;
  const effectiveMonths =
    recurring && recurringMode === 'split'
      ? Math.max(1, parsedDuration || 3)
      : parsedDuration;
  const effectiveMonthlyAmount =
    recurring && recurringMode === 'split'
      ? Math.round((numAmt / effectiveMonths) * 100) / 100
      : numAmt;

  const syncEndMonthForDuration = (startM: string, monthsCount: number) => {
    const seq = buildFutureMonthSequence(
      months,
      startM,
      Math.max(36, monthsCount + 6)
    );
    const target = seq[monthsCount - 1];
    if (target) setRecurringEndMonth(target.month);
  };

  const handleStartMonthChange = (nextStart: string) => {
    setRecurringStartMonth(nextStart);
    if (parsedDuration >= 1) {
      syncEndMonthForDuration(nextStart, parsedDuration);
    } else if (recurringMode === 'split') {
      setDurationMonths('3');
      syncEndMonthForDuration(nextStart, 3);
    }
  };

  const handleDurationChange = (raw: string) => {
    setDurationMonths(raw);
    const n = parseInt(raw, 10);
    if (!isNaN(n) && n >= 1) {
      syncEndMonthForDuration(effectiveStartMonth, n);
    } else if (raw.trim() === '' && recurringMode === 'fixed') {
      setRecurringEndMonth('');
    }
  };

  const handleEndMonthSelect = (endMonth: string) => {
    setRecurringEndMonth(endMonth);
    if (!endMonth) {
      setDurationMonths('');
      return;
    }
    const found = futureOptions.find((o) => o.month === endMonth);
    if (found) {
      setDurationMonths(String(found.countFromActive));
    }
  };

  const handleModeSwitch = (mode: 'split' | 'fixed') => {
    setRecurringMode(mode);
    if (mode === 'split' && (!parsedDuration || parsedDuration < 1)) {
      const defaultN = Math.min(3, futureOptions.length);
      setDurationMonths(String(defaultN));
      if (futureOptions[defaultN - 1]) {
        setRecurringEndMonth(futureOptions[defaultN - 1].month);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || numAmt <= 0) return;

    const finalEndMonth =
      recurring && recurringMode === 'split'
        ? recurringEndMonth ||
          futureOptions[effectiveMonths - 1]?.month ||
          effectiveStartMonth
        : recurring
        ? recurringEndMonth
        : '';

    recordExpenseNameHistory({
      name: name.trim(),
      category,
      subCategory:
        category === 'ค่าใช้จ่ายจำเป็น (40%)' ? subCategory : undefined,
      note: note.trim(),
      amount: effectiveMonthlyAmount,
    });

    onSubmit({
      name: name.trim(),
      amount: effectiveMonthlyAmount,
      note: note.trim() || '-',
      category,
      subCategory:
        category === 'ค่าใช้จ่ายจำเป็น (40%)' ? subCategory : undefined,
      recurring,
      recurringStartMonth: effectiveStartMonth,
      recurringEndMonth: finalEndMonth,
      recurringMonths: recurring ? effectiveMonths : 1,
      paid: shouldChargeBlueCard ? false : paid,
      chargeToBlueCard: shouldChargeBlueCard,
      targetMonth: recurring ? effectiveStartMonth : singleTargetMonth || activeMonth,
      expenseDate: isValidIsoDate(expenseDate) ? expenseDate : undefined,
    });
    onClose();
  };

  const handleNameChange = (nextName: string) => {
    setName(nextName);
    setRenamedNotice('');
    const detected = detectEssentialSubcategory(nextName);
    if (!subCategoryManual) {
      setSubCategory(detected);
    }
    if (
      !categoryManual &&
      (detected === 'ค่าอาหาร / น้ำ / ขนม' || detected === 'ค่าน้ำมัน')
    ) {
      setCategory('ค่าใช้จ่ายจำเป็น (40%)');
    }
  };

  const handleSelectSuggestion = (item: ExpenseNameSuggestion) => {
    setName(item.name);
    setRenamedNotice('');
    if (!categoryManual) {
      setCategory(item.category);
    }
    if (!subCategoryManual) {
      setSubCategory(item.subCategory || detectEssentialSubcategory(item.name));
    }
    if (!note.trim() && item.note) {
      setNote(item.note);
    }
    setIsNameDropdownOpen(false);
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white rounded-t-2xl sm:rounded-xl max-w-md w-full p-4 sm:p-6 border border-slate-200 shadow-lg max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-3.5 sm:mb-4 gap-2">
          <h3 className="text-base sm:text-lg font-heading font-bold text-slate-900">
            เพิ่มรายการรายจ่าย
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-2 sm:p-1 rounded-md shrink-0"
            aria-label="ปิด"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <input
            ref={slipFileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                void processSlipFile(file);
              }
              e.target.value = '';
            }}
          />

          {/* Thai Payment Slip Auto-Fill Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsSlipDragging(true);
            }}
            onDragLeave={() => setIsSlipDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsSlipDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void processSlipFile(file);
            }}
            className={`rounded-xl border p-3 transition ${
              isSlipDragging
                ? 'border-[#006A63] bg-[#E6F3F2]'
                : initialSlipMode || slipPreviewUrl
                ? 'border-[#006A63]/35 bg-[#E6F3F2]/55'
                : 'border-dashed border-slate-300 bg-slate-50/80 hover:border-[#006A63]/50'
            }`}
          >
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-[#E6F3F2] text-[#006A63] flex items-center justify-center shrink-0">
                  {isScanningSlip ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : slipPreviewUrl ? (
                    <Camera className="w-4 h-4" />
                  ) : (
                    <Receipt className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-heading font-semibold text-slate-900 truncate">
                    อัพรูปสลิปจ่ายเงิน (กรอกให้อัตโนมัติ)
                  </div>
                  <div className="text-[11px] font-heading text-slate-500 truncate">
                    {isScanningSlip
                      ? slipProgress?.message || 'กำลังอ่านข้อมูลจากสลิป...'
                      : 'สลิปธนาคาร / พร้อมเพย์ / วอลเล็ท · รองรับวางภาพ Ctrl+V'}
                  </div>
                </div>
              </div>

              <button
                type="button"
                disabled={isScanningSlip}
                onClick={() => slipFileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-lg bg-[#006A63] hover:bg-[#004D48] text-white text-xs font-heading font-semibold transition whitespace-nowrap shrink-0 disabled:opacity-60"
              >
                {slipPreviewUrl ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>เปลี่ยนสลิป</span>
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    <span>เลือกรูปสลิป</span>
                  </>
                )}
              </button>
            </div>

            {isScanningSlip && (
              <div className="mt-2.5 w-full h-1.5 rounded-full bg-white overflow-hidden">
                <div
                  className="h-full bg-[#006A63] transition-all duration-300"
                  style={{
                    width: `${Math.max(12, slipProgress?.progress || 25)}%`,
                  }}
                />
              </div>
            )}

            {!isScanningSlip && slipPreviewUrl && (
              <div className="mt-2.5 pt-2.5 border-t border-[#006A63]/15 flex items-start gap-2.5">
                <img
                  src={slipPreviewUrl}
                  alt="ตัวอย่างสลิปจ่ายเงิน"
                  className="w-12 h-14 object-cover rounded-md border border-slate-200 bg-white shrink-0"
                />
                <div className="min-w-0 flex-1 text-[11px] font-heading space-y-0.5">
                  {slipResult ? (
                    <>
                      <div className="flex items-center gap-1 text-[#004D48] font-semibold">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#006A63] shrink-0" />
                        <span>
                          อ่านสลิปแล้ว ({slipResult.engineUsed === 'ocr' ? 'OCR ในเครื่อง' : 'ระบบ AI'})
                        </span>
                      </div>
                      <div className="text-slate-600 truncate">
                        {slipResult.bankOrWallet || 'สลิปโอนเงิน'}
                        {slipResult.recipientName ? ` · ถึง ${slipResult.recipientName}` : ''}
                      </div>
                      {slipResult.dateText && (
                        <div className="text-slate-500 truncate">
                          วันที่ในสลิป: {slipResult.dateText} (ลงเดือน {singleTargetMonth})
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="text-slate-600">อัปโหลดรูปสลิปแล้ว</div>
                  )}
                </div>
              </div>
            )}

            {slipError && (
              <div className="mt-2 text-[11px] font-heading font-medium text-amber-800">
                {slipError}
              </div>
            )}
          </div>

          <div className="relative">
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="add-expense-name"
                className="block text-xs font-heading font-medium text-slate-600"
              >
                ชื่อรายการค่าใช้จ่าย *
              </label>
              {nameCatalog.length > 0 && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setIsNameDropdownOpen((open) => !open);
                  }}
                  className="text-[11px] font-heading font-medium text-[#006A63] hover:underline py-0.5"
                >
                  {shouldShowNameDropdown
                    ? 'ซ่อนรายการแนะนำ'
                    : `เลือกจากที่เคยพิมพ์ (${nameCatalog.length})`}
                </button>
              )}
            </div>
            <input
              id="add-expense-name"
              type="text"
              required
              autoComplete="off"
              value={name}
              onFocus={() => setIsNameDropdownOpen(true)}
              onBlur={() => setIsNameDropdownOpen(false)}
              onChange={(e) => {
                handleNameChange(e.target.value);
                setIsNameDropdownOpen(true);
              }}
              placeholder="พิมพ์หรือเลือกชื่อรายการ เช่น ค่าอาหารกลางวัน, ค่าน้ำมัน, ค่าเน็ต"
              className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm focus:outline-none focus:border-[#006A63]"
            />

            {shouldShowNameDropdown && (
              <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-30 max-h-56 overflow-y-auto divide-y divide-slate-100">
                <div className="px-3 py-1.5 bg-slate-50 text-[11px] font-heading font-semibold text-slate-500">
                  {name.trim()
                    ? 'แนะนำจากรายการที่เคยพิมพ์ (กดเพื่อใช้)'
                    : 'รายการค่าใช้จ่ายที่เคยบันทึก (กดเพื่อกรอกอัตโนมัติ)'}
                </div>
                {autocompleteSuggestions.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectSuggestion(item);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-[#E6F3F2] transition"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-heading font-medium text-slate-900 truncate">
                        {item.name}
                      </div>
                      <div className="text-[11px] font-heading text-slate-500 truncate">
                        {item.category}
                        {item.note ? ` · ${item.note}` : ''}
                      </div>
                    </div>
                    {item.latestAmount > 0 && (
                      <span className="text-xs font-num font-semibold text-[#006A63] shrink-0">
                        ฿{fmt(item.latestAmount)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {similarMatches.length > 0 && (
              <div className="mt-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-heading font-semibold text-amber-900">
                  <Sparkles className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>พบชื่อรายการที่คล้ายกัน (แนะนำให้ใช้ชื่อเดียวกันหรือแก้ชื่อเดิม)</span>
                </div>
                {similarMatches.map((sim) => (
                  <div
                    key={sim.name}
                    className="bg-white/90 border border-amber-200/80 rounded-md p-2 flex flex-col gap-1.5"
                  >
                    <div className="text-xs font-heading text-slate-700">
                      เคยบันทึกชื่อ:{' '}
                      <strong className="text-slate-900">{sim.name}</strong>
                      <span className="text-slate-500"> · {sim.category}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleSelectSuggestion(sim)}
                        className="px-2.5 py-1 rounded bg-[#006A63] hover:bg-[#004D48] text-white text-[11px] font-heading font-semibold transition"
                      >
                        ใช้ชื่อเดียวกัน (&quot;{sim.name}&quot;)
                      </button>
                      {onRenameExistingExpense && sim.ids.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextClean = name.trim();
                            if (!nextClean) return;
                            onRenameExistingExpense(sim.ids, nextClean);
                            setRenamedNotice(
                              `เปลี่ยนชื่อรายการเดิม "${sim.name}" เป็น "${nextClean}" แล้ว`
                            );
                          }}
                          className="px-2.5 py-1 rounded border border-amber-300 bg-white hover:bg-amber-100/70 text-amber-900 text-[11px] font-heading font-semibold transition"
                        >
                          แก้ชื่อเดิมเป็น &quot;{name.trim()}&quot;
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {renamedNotice && (
              <div className="mt-1.5 text-[11px] font-heading font-medium text-[#006A63]">
                ✓ {renamedNotice}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="add-expense-amount"
                className="block text-xs font-heading font-medium text-slate-600 mb-1"
              >
                {recurring && recurringMode === 'split'
                  ? 'ยอดรวมทั้งหมดที่ผ่อน (บาท) *'
                  : 'จำนวนเงิน (บาท) *'}
              </label>
              <input
                id="add-expense-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0.00"
                className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-num focus:outline-none focus:border-[#006A63]"
              />
            </div>
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="add-expense-date"
                  className="block text-xs font-heading font-medium text-slate-600"
                >
                  วันที่
                </label>
                {expenseDate !== getTodayIsoDate() && (
                  <button
                    type="button"
                    onClick={() => {
                      const today = getTodayIsoDate();
                      setExpenseDate(today);
                      if (!recurring) {
                        const todayMon = getThaiMonthLabelFromIsoDate(today);
                        if (todayMon) setSingleTargetMonth(todayMon);
                      }
                    }}
                    className="text-[11px] font-heading font-medium text-[#006A63] hover:underline"
                  >
                    ใช้วันนี้
                  </button>
                )}
              </div>
              <input
                id="add-expense-date"
                type="date"
                value={expenseDate}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  setExpenseDate(nextDate);
                  if (!recurring && isValidIsoDate(nextDate)) {
                    const inferredMonth = getThaiMonthLabelFromIsoDate(nextDate);
                    if (inferredMonth) {
                      setSingleTargetMonth(inferredMonth);
                    }
                  }
                }}
                className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-num bg-white focus:outline-none focus:border-[#006A63]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="add-expense-note"
              className="block text-xs font-heading font-medium text-slate-600 mb-1"
            >
              วันครบกำหนด / หมายเหตุ
            </label>
            <input
              id="add-expense-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="เช่น จ่ายสิ้นเดือน หรือรายละเอียดเพิ่มเติม"
              className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm focus:outline-none focus:border-[#006A63]"
            />
          </div>

          <div>
            <label className="block text-xs font-heading font-medium text-slate-600 mb-1">
              หมวดหมู่ตามสูตร 40-30-20-10
            </label>
            <select
              value={category}
              onChange={(e) => {
                const nextCat = e.target.value as BudgetCategory;
                setCategory(nextCat);
                setCategoryManual(true);
                if (nextCat === 'ค่าใช้จ่ายจำเป็น (40%)' && !subCategoryManual) {
                  setSubCategory(detectEssentialSubcategory(name));
                }
              }}
              className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-heading bg-white focus:outline-none focus:border-[#006A63]"
            >
              {EXPENSE_CATEGORY_OPTIONS.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          {category === 'ค่าใช้จ่ายจำเป็น (40%)' && (
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="add-expense-subcategory"
                  className="block text-xs font-heading font-medium text-slate-600"
                >
                  หมวดย่อยในค่าใช้จ่ายจำเป็น
                </label>
                {name.trim() && !subCategoryManual && (
                  <span className="text-[11px] font-heading text-[#006A63]">
                    กรองจากชื่อรายการอัตโนมัติ
                  </span>
                )}
              </div>
              <select
                id="add-expense-subcategory"
                value={subCategory}
                onChange={(e) => {
                  setSubCategory(e.target.value as EssentialSubcategory);
                  setSubCategoryManual(true);
                }}
                className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-heading bg-white focus:outline-none focus:border-[#006A63]"
              >
                {ESSENTIAL_SUBCATEGORIES.map((sc) => (
                  <option key={sc.key} value={sc.key}>
                    {sc.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isFuel && (
            <div className="p-3 rounded-lg bg-[#E6F3F2]/75 border border-[#006A63]/25 space-y-1.5">
              <label className="flex items-center gap-2 text-xs sm:text-sm font-heading font-semibold text-[#004D48] cursor-pointer">
                <input
                  type="checkbox"
                  checked={chargeToBlueCard}
                  onChange={(e) => setChargeToBlueCard(e.target.checked)}
                  className="w-4 h-4 accent-[#006A63] rounded"
                />
                <span>ตัดยอดค่าน้ำมันเข้า &quot;{blueCardResolution.blueCardItem?.name || 'บัตรบรูการ์ด'}&quot; อัตโนมัติ</span>
              </label>

              {chargeToBlueCard ? (
                <div className="pl-6 space-y-1 text-xs text-slate-700 font-heading">
                  {blueCardResolution.isDeferredToNextMonth ? (
                    <p className="text-amber-800 font-medium">
                      {blueCardResolution.blueCardItem?.name || 'บัตรบรูการ์ด'} เดือน{' '}
                      {recurring ? effectiveStartMonth : activeMonth} ขึ้นสถานะจ่ายแล้ว ✓ →{' '}
                      <span className="font-semibold">
                        นำยอดไปคิดในเดือนถัดไป ({blueCardResolution.targetMonth})
                      </span>
                    </p>
                  ) : (
                    <p className="text-[#006A63]">
                      {blueCardResolution.blueCardItem?.name || 'บัตรบรูการ์ด'} เดือน{' '}
                      {blueCardResolution.targetMonth} ยังไม่ชำระ → ตัดยอดรวมในเดือน{' '}
                      <span className="font-semibold">{blueCardResolution.targetMonth}</span>
                    </p>
                  )}
                  {effectiveMonthlyAmount > 0 && (
                    <p className="text-slate-600">
                      ยอด {blueCardResolution.blueCardItem?.name || 'บัตรบรูการ์ด'} เดือน{' '}
                      {blueCardResolution.targetMonth}:{' '}
                      <span className="font-num">
                        ฿{fmt(Number(blueCardResolution.blueCardItem?.amounts?.[blueCardResolution.targetMonth]) || 0)}
                      </span>{' '}
                      →{' '}
                      <span className="font-num font-bold text-[#004D48]">
                        ฿{fmt(
                          (Number(blueCardResolution.blueCardItem?.amounts?.[blueCardResolution.targetMonth]) || 0) +
                            effectiveMonthlyAmount
                        )}
                      </span>
                    </p>
                  )}
                </div>
              ) : (
                <p className="pl-6 text-[11px] text-slate-500 font-heading">
                  จะบันทึกเป็นรายการค่าน้ำมันแยกต่างหาก (ไม่รวมในยอดบัตรบรูการ์ด)
                </p>
              )}
            </div>
          )}

          <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={recurring}
              onChange={(e) => {
                const checked = e.target.checked;
                setRecurring(checked);
                if (checked) {
                  setRecurringMode('split');
                  setRecurringStartMonth(activeMonth);
                  const defaultN = parsedDuration >= 1 ? parsedDuration : 3;
                  setDurationMonths(String(defaultN));
                  syncEndMonthForDuration(activeMonth, defaultN);
                } else {
                  setRecurringEndMonth('');
                  setDurationMonths('');
                  setRecurringStartMonth(activeMonth);
                  setRecurringMode('split');
                }
              }}
              className="w-4 h-4 accent-[#006A63] rounded"
            />
            <span>ผ่อนรายเดือน / ทำซ้ำทุกเดือน</span>
          </label>

          {recurring && (
            <div className="ml-0 sm:ml-6 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
              {/* 0% Installment Split (Default) vs Fixed Monthly */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() => handleModeSwitch('split')}
                  className={`px-2 py-2 sm:py-1.5 text-xs font-heading font-medium rounded-md transition ${
                    recurringMode === 'split'
                      ? 'bg-white text-[#006A63] shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ผ่อน 0% (หารตามเดือน)
                </button>
                <button
                  type="button"
                  onClick={() => handleModeSwitch('fixed')}
                  className={`px-2 py-2 sm:py-1.5 text-xs font-heading font-medium rounded-md transition ${
                    recurringMode === 'fixed'
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  จ่ายเท่ากันทุกเดือน
                </button>
              </div>

              <div>
                <label
                  htmlFor="add-expense-start-month"
                  className="block text-xs font-heading font-medium text-slate-600 mb-1"
                >
                  เริ่มผ่อน / เริ่มจ่ายเดือนไหน
                </label>
                <select
                  id="add-expense-start-month"
                  value={effectiveStartMonth}
                  onChange={(e) => handleStartMonthChange(e.target.value)}
                  className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-2.5 py-1.5 text-base sm:text-sm font-heading bg-white focus:outline-none focus:border-[#006A63]"
                >
                  {startMonthOptions.map((opt) => (
                    <option key={opt.month} value={opt.month}>
                      {opt.month}
                      {opt.month === activeMonth ? ' (เดือนที่เลือกอยู่)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 sm:gap-2">
                <div className="sm:col-span-5">
                  <label
                    htmlFor="add-expense-duration"
                    className="block text-xs font-heading font-medium text-slate-600 mb-1"
                  >
                    ระยะเวลา (เดือน)
                  </label>
                  <input
                    id="add-expense-duration"
                    type="number"
                    inputMode="numeric"
                    min={recurringMode === 'split' ? 1 : 0}
                    max={120}
                    required={recurringMode === 'split'}
                    value={durationMonths}
                    onChange={(e) => handleDurationChange(e.target.value)}
                    placeholder={recurringMode === 'split' ? 'เช่น 3, 10' : 'ไม่จำกัด'}
                    className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-2.5 py-1.5 text-base sm:text-sm font-num bg-white focus:outline-none focus:border-[#006A63]"
                  />
                </div>

                <div className="sm:col-span-7">
                  <label
                    htmlFor="add-expense-end-month"
                    className="block text-xs font-heading font-medium text-slate-600 mb-1"
                  >
                    สิ้นสุดเดือนไหน
                  </label>
                  <select
                    id="add-expense-end-month"
                    value={recurringEndMonth}
                    onChange={(e) => handleEndMonthSelect(e.target.value)}
                    className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-2.5 py-1.5 text-base sm:text-sm font-heading bg-white focus:outline-none focus:border-[#006A63]"
                  >
                    {recurringMode === 'fixed' && (
                      <option value="">ไม่กำหนดสิ้นสุด</option>
                    )}
                    {futureOptions.map((opt) => (
                      <option key={opt.month} value={opt.month}>
                        {opt.month} ({opt.countFromActive} เดือน)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {numAmt > 0 && (
                <div className="pt-1.5 border-t border-slate-200/80 text-xs text-slate-600">
                  {recurringMode === 'split' ? (
                    <span className="font-heading text-[#006A63] font-semibold">
                      ผ่อน 0% นาน <span className="font-num">{effectiveMonths}</span> เดือน
                      ({effectiveStartMonth} – {recurringEndMonth || futureOptions[effectiveMonths - 1]?.month})
                      · ตกเดือนละ{' '}
                      <span className="font-num">฿{fmt(effectiveMonthlyAmount)}</span> (จากยอดรวม{' '}
                      <span className="font-num">฿{fmt(numAmt)}</span>)
                    </span>
                  ) : parsedDuration > 0 ? (
                    <span className="font-heading">
                      จ่ายเดือนละ <span className="font-num font-semibold">฿{fmt(numAmt)}</span>{' '}
                      นาน <span className="font-num">{parsedDuration}</span> เดือน ({effectiveStartMonth} –{' '}
                      {recurringEndMonth || futureOptions[parsedDuration - 1]?.month}) · รวม{' '}
                      <span className="font-num font-semibold">
                        ฿{fmt(numAmt * parsedDuration)}
                      </span>
                    </span>
                  ) : (
                    <span className="font-heading">
                      บันทึกเดือนละ <span className="font-num font-semibold">฿{fmt(numAmt)}</span>{' '}
                      ตั้งแต่ {effectiveStartMonth} เป็นต้นไป
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {!recurring && (slipResult || singleTargetMonth !== activeMonth) && (
            <div>
              <label
                htmlFor="add-expense-single-month"
                className="block text-xs font-heading font-medium text-slate-600 mb-1"
              >
                {slipResult
                  ? 'บันทึกลงเดือน (ตรวจพบจากวันที่สลิป)'
                  : 'บันทึกลงเดือน (ตามวันที่ที่เลือก)'}
              </label>
              <select
                id="add-expense-single-month"
                value={singleTargetMonth}
                onChange={(e) => setSingleTargetMonth(e.target.value)}
                className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-heading bg-white focus:outline-none focus:border-[#006A63]"
              >
                {Array.from(
                  new Set([
                    ...startMonthOptions.map((o) => o.month),
                    singleTargetMonth,
                  ].filter(Boolean))
                ).map((mon) => (
                  <option key={mon} value={mon}>
                    {mon}
                    {mon === activeMonth ? ' (เดือนที่กำลังดู)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          {!shouldChargeBlueCard && (
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={paid}
                onChange={(e) => setPaid(e.target.checked)}
                className="w-4 h-4 accent-[#006A63] rounded"
              />
              <span>ทำเครื่องหมายว่าชำระเงินแล้วทันที</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none px-4 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading text-slate-600 hover:bg-slate-100"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="flex-1 sm:flex-none px-5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading font-semibold bg-[#006A63] hover:bg-[#004D48] text-white"
            >
              บันทึกรายจ่าย
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface AddIncomeModalProps {
  isOpen: boolean;
  activeMonth?: string;
  rolloverInfo?: {
    amount: number;
    sourceMonth: string | null;
    sourceType: 'manual' | 'calculated' | 'none';
  };
  onClose: () => void;
  onSubmit: (data: {
    name: string;
    amount: number;
    type: 'extra' | 'side' | 'salary' | 'salary29';
  }) => void;
}

export const AddIncomeModal: React.FC<AddIncomeModalProps> = ({
  isOpen,
  activeMonth,
  rolloverInfo,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [type, setType] = useState<'extra' | 'side' | 'salary' | 'salary29'>('extra');

  useEffect(() => {
    if (isOpen) {
      setName('');
      setAmount('');
      setType('extra');
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isNameRequired = type === 'extra';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numAmt = Number(amount) || 0;
    if (numAmt <= 0) return;
    if (isNameRequired && !name.trim()) return;
    const fallbackName =
      type === 'salary'
        ? 'เงินเดือนรอบวันที่ 14'
        : type === 'salary29'
        ? 'เงินเดือนรอบวันที่ 29'
        : 'รายได้เสริม';
    onSubmit({ name: name.trim() || fallbackName, amount: numAmt, type });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white rounded-t-2xl sm:rounded-xl max-w-md w-full p-4 sm:p-6 border border-slate-200 shadow-lg max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-3.5 sm:mb-4 gap-2">
          <h3 className="text-base sm:text-lg font-heading font-bold text-slate-900">
            เพิ่มรายการรายรับ{activeMonth ? ` · ${activeMonth}` : ''}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-2 sm:p-1 rounded-md shrink-0"
            aria-label="ปิด"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {rolloverInfo && rolloverInfo.amount > 0 && rolloverInfo.sourceMonth && (
          <div className="mb-3.5 px-3 py-2.5 rounded-lg bg-[#E6F3F2] border border-[#006A63]/20 text-xs font-heading text-[#004D48] space-y-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">
                ยอดยกมาจาก {rolloverInfo.sourceMonth}
              </span>
              <span className="font-num font-bold text-[#006A63]">
                +฿{fmt(rolloverInfo.amount)}
              </span>
            </div>
            <div className="text-[11px] text-[#004D48]/80">
              อ้างอิงจาก
              {rolloverInfo.sourceType === 'manual'
                ? 'ยอดเงินเหลือใช้จริงที่ระบุเอง'
                : 'ยอดคำนวณรับ−จ่าย'}
              ของเดือนก่อนหน้า (รวมเข้ายอดพร้อมใช้ให้อัตโนมัติแล้ว)
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-heading font-medium text-slate-600 mb-1">
              รูปแบบการบันทึก
            </label>
            <select
              value={type}
              onChange={(e) =>
                setType(
                  e.target.value as 'extra' | 'side' | 'salary' | 'salary29'
                )
              }
              className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-heading bg-white focus:outline-none focus:border-[#006A63]"
            >
              <option value="extra">เพิ่มเป็นรายการรายรับพิเศษในเดือนนี้</option>
              <option value="salary">อัปเดตยอด "เงินเดือนรอบวันที่ 14" ของเดือนนี้</option>
              <option value="salary29">อัปเดตยอด "เงินเดือนรอบวันที่ 29" ของเดือนนี้</option>
              <option value="side">บวกเพิ่มเข้าช่อง "รายได้เสริม" ของเดือนนี้</option>
            </select>
          </div>

          {isNameRequired && (
            <div>
              <label className="block text-xs font-heading font-medium text-slate-600 mb-1">
                ชื่อรายการรายรับ *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="เช่น โบนัส, ขายของออนไลน์, ค่าล่วงเวลา"
                className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm focus:outline-none focus:border-[#006A63]"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-heading font-medium text-slate-600 mb-1">
              จำนวนเงิน (บาท) *
            </label>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="0.00"
              className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-num focus:outline-none focus:border-[#006A63]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none px-4 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading text-slate-600 hover:bg-slate-100"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="flex-1 sm:flex-none px-5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              บันทึกรายรับ
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface AddMonthModalProps {
  isOpen: boolean;
  suggestedName: string;
  existingMonths: string[];
  onClose: () => void;
  onSubmit: (newMonth: string, copyPrev: boolean) => void;
}

export const AddMonthModal: React.FC<AddMonthModalProps> = ({
  isOpen,
  suggestedName,
  existingMonths,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState(suggestedName);
  const [copyPrev, setCopyPrev] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName(suggestedName);
      setCopyPrev(true);
      setError(null);
    }
  }, [isOpen, suggestedName]);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    if (existingMonths.includes(trimmed)) {
      setError(`มีเดือน "${trimmed}" อยู่ในระบบแล้ว`);
      return;
    }
    onSubmit(trimmed, copyPrev);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white rounded-t-2xl sm:rounded-xl max-w-md w-full p-4 sm:p-6 border border-slate-200 shadow-lg max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-3.5 sm:mb-4 gap-2">
          <h3 className="text-base sm:text-lg font-heading font-bold text-slate-900">
            เพิ่มเดือนใหม่
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-2 sm:p-1 rounded-md shrink-0"
            aria-label="ปิด"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {error && (
            <div className="p-2.5 rounded-lg bg-orange-50 border border-orange-200 text-xs text-orange-800">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-heading font-medium text-slate-600 mb-1">
              ชื่อเดือน (เช่น พ.ค. 70) *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="พ.ค. 70"
              className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-heading focus:outline-none focus:border-[#006A63]"
            />
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <label className="flex items-start gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={copyPrev}
                onChange={(e) => setCopyPrev(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-[#006A63] rounded shrink-0"
              />
              <span>
                <strong className="font-heading block text-slate-800">
                  คัดลอกยอดเงินเดือน รายการหักประจำ และบิลประจำจากเดือนล่าสุด
                </strong>
                <span className="text-xs text-slate-500">
                  ระบบจะยกยอดเงินเดือน ประกันสังคม กองทุนสำรองเลี้ยงชีพ และค่าใช้จ่ายประจำมาให้โดยอัตโนมัติ (สถานะชำระจะเริ่มเป็นยังไม่จ่าย)
                </span>
              </span>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none px-4 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading text-slate-600 hover:bg-slate-100"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="flex-1 sm:flex-none px-5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading font-semibold bg-[#006A63] hover:bg-[#004D48] text-white"
            >
              สร้างเดือนใหม่
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface EditExpenseModalProps {
  isOpen: boolean;
  months: string[];
  activeMonth: string;
  expenses: ExpenseItem[];
  expense: {
    id: number;
    name: string;
    amount: number;
    note: string;
    category: BudgetCategory;
    subCategory?: EssentialSubcategory;
    isPaid: boolean;
    recurringEndMonth?: string;
    sourceMonth?: string;
    isCarryOver?: boolean;
    expenseDate?: string;
  } | null;
  onClose: () => void;
  onRenameExistingExpense?: (expenseIds: number[], newName: string) => void;
  onSubmit: (data: {
    id: number;
    name: string;
    amount: number;
    note: string;
    category: BudgetCategory;
    subCategory?: EssentialSubcategory;
    paid: boolean;
    applyFutureMonths: boolean;
    recurringStartMonth: string;
    recurringEndMonth: string;
    recurringMonths: number;
    transferToBlueCard?: boolean;
    targetMonth?: string;
    expenseDate?: string;
  }) => void;
}

export const EditExpenseModal: React.FC<EditExpenseModalProps> = ({
  isOpen,
  months,
  activeMonth,
  expenses,
  expense,
  onClose,
  onRenameExistingExpense,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState('');
  const [note, setNote] = useState('');
  const [category, setCategory] = useState<BudgetCategory>('ค่าใช้จ่ายจำเป็น (40%)');
  const [subCategory, setSubCategory] = useState<EssentialSubcategory>('จำเป็นอื่นๆ');
  const [subCategoryManual, setSubCategoryManual] = useState(false);
  const [paid, setPaid] = useState(false);
  const [applyFutureMonths, setApplyFutureMonths] = useState(false);
  const [recurringMode, setRecurringMode] = useState<'split' | 'fixed'>('split');
  const [recurringStartMonth, setRecurringStartMonth] = useState(activeMonth);
  const [durationMonths, setDurationMonths] = useState('');
  const [recurringEndMonth, setRecurringEndMonth] = useState('');
  const [transferToBlueCard, setTransferToBlueCard] = useState(true);
  const [isNameDropdownOpen, setIsNameDropdownOpen] = useState(false);
  const [renamedNotice, setRenamedNotice] = useState('');

  const editNameCatalog = useMemo(
    () => buildExpenseNameCatalog(expenses, activeMonth),
    [expenses, activeMonth]
  );

  const editAutocompleteSuggestions = useMemo(
    () =>
      getAutocompleteExpenseSuggestions(
        name,
        editNameCatalog,
        expense ? [expense.id] : [],
        6
      ),
    [name, editNameCatalog, expense]
  );

  const editSimilarMatches = useMemo(
    () =>
      findSimilarExistingExpenses(
        name,
        editNameCatalog,
        expense ? [expense.id] : [],
        2
      ),
    [name, editNameCatalog, expense]
  );

  const shouldShowEditDropdown =
    isNameDropdownOpen &&
    editAutocompleteSuggestions.length > 0 &&
    !(
      editAutocompleteSuggestions.length === 1 &&
      editAutocompleteSuggestions[0].name.trim() === name.trim()
    );

  const parsedDuration = Math.max(0, parseInt(durationMonths, 10) || 0);

  const startMonthOptions = useMemo(
    () => buildFutureMonthSequence(months, months[0] || activeMonth, 24),
    [months, activeMonth]
  );

  const effectiveStartMonth = recurringStartMonth || activeMonth;

  const futureOptions = useMemo(
    () =>
      buildFutureMonthSequence(
        months,
        effectiveStartMonth,
        Math.max(36, parsedDuration + 6)
      ),
    [months, effectiveStartMonth, parsedDuration]
  );

  const isFuel = useMemo(
    () => isFuelExpenseInput(name, category, subCategory),
    [name, category, subCategory]
  );
  const shouldTransferBlueCard = isFuel && transferToBlueCard;

  const blueCardResolution = useMemo(
    () =>
      resolveBlueCardTargetMonth(
        expenses,
        months,
        applyFutureMonths ? effectiveStartMonth : activeMonth
      ),
    [expenses, months, applyFutureMonths, effectiveStartMonth, activeMonth]
  );

  useEffect(() => {
    if (isOpen && expense) {
      setName(expense.name);
      setAmount(String(expense.amount));
      setExpenseDate(expense.expenseDate || '');
      setNote(expense.note === '-' ? '' : expense.note);
      const normalizedCat: BudgetCategory =
        expense.category === 'สร้างความมั่งคั่ง (30%)'
          ? 'เงินออม + ลงทุน (20%)'
          : expense.category === 'ความต้องการส่วนตัว (20%)' ||
            expense.category === 'บริจาค / การกุศล (10%)'
          ? 'เงินใช้ส่วนตัว (10%)'
          : expense.category;
      setCategory(normalizedCat);
      setSubCategory(
        resolveEssentialSubcategory({
          name: expense.name,
          category: normalizedCat,
          subCategory: expense.subCategory,
        }) || detectEssentialSubcategory(expense.name)
      );
      setSubCategoryManual(!!expense.subCategory);
      setPaid(expense.isPaid);
      setApplyFutureMonths(false);
      setRecurringMode('split');
      setRecurringStartMonth(activeMonth);
      setTransferToBlueCard(true);
      setIsNameDropdownOpen(false);
      setRenamedNotice('');
      const endM = expense.recurringEndMonth || '';
      setRecurringEndMonth(endM);
      if (endM) {
        const seq = buildFutureMonthSequence(months, activeMonth, 36);
        const found = seq.find((o) => o.month === endM);
        setDurationMonths(found ? String(found.countFromActive) : '');
      } else {
        setDurationMonths('');
      }
    }
  }, [isOpen, expense, months, activeMonth]);

  if (!isOpen || !expense) return null;

  const numAmt = Number(amount);
  const validAmt = !isNaN(numAmt) && numAmt >= 0 ? numAmt : 0;
  const effectiveMonths =
    applyFutureMonths && recurringMode === 'split'
      ? Math.max(1, parsedDuration || 3)
      : parsedDuration;
  const effectiveMonthlyAmount =
    applyFutureMonths && recurringMode === 'split'
      ? Math.round((validAmt / effectiveMonths) * 100) / 100
      : validAmt;

  const syncEndMonthForDuration = (startM: string, monthsCount: number) => {
    const seq = buildFutureMonthSequence(
      months,
      startM,
      Math.max(36, monthsCount + 6)
    );
    const target = seq[monthsCount - 1];
    if (target) setRecurringEndMonth(target.month);
  };

  const handleStartMonthChange = (nextStart: string) => {
    setRecurringStartMonth(nextStart);
    if (parsedDuration >= 1) {
      syncEndMonthForDuration(nextStart, parsedDuration);
    } else if (recurringMode === 'split') {
      setDurationMonths('3');
      syncEndMonthForDuration(nextStart, 3);
    }
  };

  const handleDurationChange = (raw: string) => {
    setDurationMonths(raw);
    const n = parseInt(raw, 10);
    if (!isNaN(n) && n >= 1) {
      syncEndMonthForDuration(effectiveStartMonth, n);
    } else if (raw.trim() === '' && recurringMode === 'fixed') {
      setRecurringEndMonth('');
    }
  };

  const handleEndMonthSelect = (endMonth: string) => {
    setRecurringEndMonth(endMonth);
    if (!endMonth) {
      setDurationMonths('');
      return;
    }
    const found = futureOptions.find((o) => o.month === endMonth);
    if (found) {
      setDurationMonths(String(found.countFromActive));
    }
  };

  const handleModeSwitch = (mode: 'split' | 'fixed') => {
    setRecurringMode(mode);
    if (mode === 'split' && (!parsedDuration || parsedDuration < 1)) {
      const defaultN = Math.min(3, futureOptions.length);
      setDurationMonths(String(defaultN));
      if (futureOptions[defaultN - 1]) {
        setRecurringEndMonth(futureOptions[defaultN - 1].month);
      }
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || isNaN(numAmt) || numAmt < 0) return;

    const finalEndMonth =
      applyFutureMonths && recurringMode === 'split'
        ? recurringEndMonth ||
          futureOptions[effectiveMonths - 1]?.month ||
          effectiveStartMonth
        : applyFutureMonths
        ? recurringEndMonth
        : '';

    recordExpenseNameHistory({
      name: name.trim(),
      category,
      subCategory:
        category === 'ค่าใช้จ่ายจำเป็น (40%)' ? subCategory : undefined,
      note: note.trim(),
      amount: effectiveMonthlyAmount,
    });

    onSubmit({
      id: expense.id,
      name: name.trim(),
      amount: effectiveMonthlyAmount,
      note: note.trim() || '-',
      category,
      subCategory:
        category === 'ค่าใช้จ่ายจำเป็น (40%)' ? subCategory : undefined,
      paid: shouldTransferBlueCard ? false : paid,
      applyFutureMonths: expense.isCarryOver ? false : applyFutureMonths,
      recurringStartMonth: effectiveStartMonth,
      recurringEndMonth: finalEndMonth,
      recurringMonths:
        !expense.isCarryOver && applyFutureMonths ? effectiveMonths : 1,
      transferToBlueCard: shouldTransferBlueCard,
      targetMonth: expense.sourceMonth || activeMonth,
      expenseDate: isValidIsoDate(expenseDate) ? expenseDate : undefined,
    });
    onClose();
  };

  const handleSelectEditSuggestion = (item: ExpenseNameSuggestion) => {
    setName(item.name);
    setRenamedNotice('');
    if (!subCategoryManual) {
      setSubCategory(item.subCategory || detectEssentialSubcategory(item.name));
    }
    setIsNameDropdownOpen(false);
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white rounded-t-2xl sm:rounded-xl max-w-md w-full p-4 sm:p-6 border border-slate-200 shadow-lg max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-3.5 sm:mb-4 gap-2">
          <h3 className="text-base sm:text-lg font-heading font-bold text-slate-900">
            แก้ไขรายการค่าใช้จ่าย · {expense.isCarryOver && expense.sourceMonth ? `ค้างจาก ${expense.sourceMonth}` : activeMonth}
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-2 sm:p-1 rounded-md shrink-0"
            aria-label="ปิด"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {expense.isCarryOver && expense.sourceMonth && (
          <div className="mb-3.5 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs font-heading text-amber-800">
            รายการค้างจ่ายยกยอดมาจากเดือน <strong>{expense.sourceMonth}</strong> (การแก้ไขจะอัปเดตยอดค้างจ่ายของเดือนนั้น)
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="relative">
            <div className="flex items-center justify-between gap-2 mb-1">
              <label
                htmlFor="edit-expense-name"
                className="block text-xs font-heading font-medium text-slate-600"
              >
                ชื่อรายการค่าใช้จ่าย *
              </label>
              {editNameCatalog.length > 0 && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setIsNameDropdownOpen((open) => !open);
                  }}
                  className="text-[11px] font-heading font-medium text-[#006A63] hover:underline py-0.5"
                >
                  {shouldShowEditDropdown
                    ? 'ซ่อนรายการแนะนำ'
                    : 'เลือกจากที่เคยพิมพ์'}
                </button>
              )}
            </div>
            <input
              id="edit-expense-name"
              type="text"
              required
              autoComplete="off"
              value={name}
              onFocus={() => setIsNameDropdownOpen(true)}
              onBlur={() => setIsNameDropdownOpen(false)}
              onChange={(e) => {
                const nextName = e.target.value;
                setName(nextName);
                setRenamedNotice('');
                setIsNameDropdownOpen(true);
                if (!subCategoryManual) {
                  setSubCategory(detectEssentialSubcategory(nextName));
                }
              }}
              className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm focus:outline-none focus:border-[#006A63]"
            />

            {shouldShowEditDropdown && (
              <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-30 max-h-52 overflow-y-auto divide-y divide-slate-100">
                <div className="px-3 py-1.5 bg-slate-50 text-[11px] font-heading font-semibold text-slate-500">
                  แนะนำจากรายการที่เคยพิมพ์ (กดเพื่อใช้ชื่อเดียวกัน)
                </div>
                {editAutocompleteSuggestions.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectEditSuggestion(item);
                    }}
                    className="w-full px-3 py-2 text-left flex items-center justify-between gap-2 hover:bg-[#E6F3F2] transition"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-heading font-medium text-slate-900 truncate">
                        {item.name}
                      </div>
                      <div className="text-[11px] font-heading text-slate-500 truncate">
                        {item.category}
                      </div>
                    </div>
                    {item.latestAmount > 0 && (
                      <span className="text-xs font-num font-semibold text-[#006A63] shrink-0">
                        ฿{fmt(item.latestAmount)}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}

            {editSimilarMatches.length > 0 && (
              <div className="mt-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-heading font-semibold text-amber-900">
                  <Sparkles className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>พบชื่อรายการอื่นที่คล้ายกัน (แนะนำให้ใช้ชื่อเดียวกัน)</span>
                </div>
                {editSimilarMatches.map((sim) => (
                  <div
                    key={sim.name}
                    className="bg-white/90 border border-amber-200/80 rounded-md p-2 flex flex-col gap-1.5"
                  >
                    <div className="text-xs font-heading text-slate-700">
                      รายการอื่นที่มีอยู่:{' '}
                      <strong className="text-slate-900">{sim.name}</strong>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleSelectEditSuggestion(sim)}
                        className="px-2.5 py-1 rounded bg-[#006A63] hover:bg-[#004D48] text-white text-[11px] font-heading font-semibold transition"
                      >
                        เปลี่ยนรายการนี้เป็น &quot;{sim.name}&quot;
                      </button>
                      {onRenameExistingExpense && sim.ids.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const nextClean = name.trim();
                            if (!nextClean) return;
                            onRenameExistingExpense(sim.ids, nextClean);
                            setRenamedNotice(
                              `เปลี่ยนชื่อ "${sim.name}" เป็น "${nextClean}" แล้ว`
                            );
                          }}
                          className="px-2.5 py-1 rounded border border-amber-300 bg-white hover:bg-amber-100/70 text-amber-900 text-[11px] font-heading font-semibold transition"
                        >
                          แก้ &quot;{sim.name}&quot; เป็นชื่อนี้ด้วย
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {renamedNotice && (
              <div className="mt-1.5 text-[11px] font-heading font-medium text-[#006A63]">
                ✓ {renamedNotice}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="edit-expense-amount"
                className="block text-xs font-heading font-medium text-slate-600 mb-1"
              >
                {applyFutureMonths && recurringMode === 'split'
                  ? 'ยอดรวมทั้งหมดที่ผ่อน (บาท) *'
                  : 'จำนวนเงิน (บาท) *'}
              </label>
              <input
                id="edit-expense-amount"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-num focus:outline-none focus:border-[#006A63]"
              />
            </div>
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor="edit-expense-date"
                  className="block text-xs font-heading font-medium text-slate-600"
                >
                  วันที่
                </label>
                <div className="flex items-center gap-2">
                  {expenseDate !== getTodayIsoDate() && (
                    <button
                      type="button"
                      onClick={() => setExpenseDate(getTodayIsoDate())}
                      className="text-[11px] font-heading font-medium text-[#006A63] hover:underline"
                    >
                      ใช้วันนี้
                    </button>
                  )}
                  {expenseDate && (
                    <button
                      type="button"
                      onClick={() => setExpenseDate('')}
                      className="text-[11px] font-heading text-slate-400 hover:text-rose-600"
                    >
                      ล้าง
                    </button>
                  )}
                </div>
              </div>
              <input
                id="edit-expense-date"
                type="date"
                value={expenseDate}
                onChange={(e) => setExpenseDate(e.target.value)}
                className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-num bg-white focus:outline-none focus:border-[#006A63]"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-expense-note"
              className="block text-xs font-heading font-medium text-slate-600 mb-1"
            >
              วันครบกำหนด / หมายเหตุ
            </label>
            <input
              id="edit-expense-note"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="เช่น วันที่ 25"
              className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm focus:outline-none focus:border-[#006A63]"
            />
          </div>

          <div>
            <label className="block text-xs font-heading font-medium text-slate-600 mb-1">
              หมวดหมู่ตามสูตร 40-30-20-10
            </label>
            <select
              value={category}
              onChange={(e) => {
                const nextCat = e.target.value as BudgetCategory;
                setCategory(nextCat);
                if (nextCat === 'ค่าใช้จ่ายจำเป็น (40%)' && !subCategoryManual) {
                  setSubCategory(detectEssentialSubcategory(name));
                }
              }}
              className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-heading bg-white focus:outline-none focus:border-[#006A63]"
            >
              {EXPENSE_CATEGORY_OPTIONS.map((c) => (
                <option key={c.name} value={c.name}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          {category === 'ค่าใช้จ่ายจำเป็น (40%)' && (
            <div>
              <label
                htmlFor="edit-expense-subcategory"
                className="block text-xs font-heading font-medium text-slate-600 mb-1"
              >
                หมวดย่อยในค่าใช้จ่ายจำเป็น
              </label>
              <select
                id="edit-expense-subcategory"
                value={subCategory}
                onChange={(e) => {
                  setSubCategory(e.target.value as EssentialSubcategory);
                  setSubCategoryManual(true);
                }}
                className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-heading bg-white focus:outline-none focus:border-[#006A63]"
              >
                {ESSENTIAL_SUBCATEGORIES.map((sc) => (
                  <option key={sc.key} value={sc.key}>
                    {sc.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isFuel && (
            <div className="p-3 rounded-lg bg-[#E6F3F2]/75 border border-[#006A63]/25 space-y-1.5">
              <label className="flex items-center gap-2 text-xs sm:text-sm font-heading font-semibold text-[#004D48] cursor-pointer">
                <input
                  type="checkbox"
                  checked={transferToBlueCard}
                  onChange={(e) => setTransferToBlueCard(e.target.checked)}
                  className="w-4 h-4 accent-[#006A63] rounded"
                />
                <span>ตัดยอดค่าน้ำมันนี้เข้า &quot;{blueCardResolution.blueCardItem?.name || 'บัตรบรูการ์ด'}&quot;</span>
              </label>

              {transferToBlueCard && (
                <div className="pl-6 space-y-1 text-xs text-slate-700 font-heading">
                  {blueCardResolution.isDeferredToNextMonth ? (
                    <p className="text-amber-800 font-medium">
                      {blueCardResolution.blueCardItem?.name || 'บัตรบรูการ์ด'} เดือน{' '}
                      {applyFutureMonths ? effectiveStartMonth : activeMonth} ขึ้นสถานะจ่ายแล้ว ✓ →{' '}
                      <span className="font-semibold">
                        นำยอดไปคิดในเดือนถัดไป ({blueCardResolution.targetMonth})
                      </span>
                    </p>
                  ) : (
                    <p className="text-[#006A63]">
                      {blueCardResolution.blueCardItem?.name || 'บัตรบรูการ์ด'} เดือน{' '}
                      {blueCardResolution.targetMonth} ยังไม่ชำระ → ตัดยอดรวมในเดือน{' '}
                      <span className="font-semibold">{blueCardResolution.targetMonth}</span>
                    </p>
                  )}
                  {effectiveMonthlyAmount > 0 && (
                    <p className="text-slate-600">
                      ยอด {blueCardResolution.blueCardItem?.name || 'บัตรบรูการ์ด'} เดือน{' '}
                      {blueCardResolution.targetMonth}:{' '}
                      <span className="font-num">
                        ฿{fmt(Number(blueCardResolution.blueCardItem?.amounts?.[blueCardResolution.targetMonth]) || 0)}
                      </span>{' '}
                      →{' '}
                      <span className="font-num font-bold text-[#004D48]">
                        ฿{fmt(
                          (Number(blueCardResolution.blueCardItem?.amounts?.[blueCardResolution.targetMonth]) || 0) +
                            effectiveMonthlyAmount
                        )}
                      </span>
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {!expense.isCarryOver && (
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer pt-1">
              <input
                type="checkbox"
                checked={applyFutureMonths}
                onChange={(e) => {
                  const checked = e.target.checked;
                  setApplyFutureMonths(checked);
                  if (checked) {
                    setRecurringMode('split');
                    const startM = recurringStartMonth || activeMonth;
                    setRecurringStartMonth(startM);
                    const defaultN = parsedDuration >= 1 ? parsedDuration : 3;
                    setDurationMonths(String(defaultN));
                    syncEndMonthForDuration(startM, defaultN);
                  } else {
                    setRecurringMode('split');
                  }
                }}
                className="w-4 h-4 accent-[#006A63] rounded"
              />
              <span>ผ่อนรายเดือน / ทำซ้ำทุกเดือน</span>
            </label>
          )}

          {!expense.isCarryOver && applyFutureMonths && (
            <div className="ml-0 sm:ml-6 p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-2.5">
              {/* 0% Installment Split (Default) vs Fixed Monthly */}
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-lg">
                <button
                  type="button"
                  onClick={() => handleModeSwitch('split')}
                  className={`px-2 py-2 sm:py-1.5 text-xs font-heading font-medium rounded-md transition ${
                    recurringMode === 'split'
                      ? 'bg-white text-[#006A63] shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ผ่อน 0% (หารตามเดือน)
                </button>
                <button
                  type="button"
                  onClick={() => handleModeSwitch('fixed')}
                  className={`px-2 py-2 sm:py-1.5 text-xs font-heading font-medium rounded-md transition ${
                    recurringMode === 'fixed'
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  จ่ายเท่ากันทุกเดือน
                </button>
              </div>

              <div>
                <label
                  htmlFor="edit-expense-start-month"
                  className="block text-xs font-heading font-medium text-slate-600 mb-1"
                >
                  เริ่มผ่อน / เริ่มจ่ายเดือนไหน
                </label>
                <select
                  id="edit-expense-start-month"
                  value={effectiveStartMonth}
                  onChange={(e) => handleStartMonthChange(e.target.value)}
                  className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-2.5 py-1.5 text-base sm:text-sm font-heading bg-white focus:outline-none focus:border-[#006A63]"
                >
                  {startMonthOptions.map((opt) => (
                    <option key={opt.month} value={opt.month}>
                      {opt.month}
                      {opt.month === activeMonth ? ' (เดือนที่เลือกอยู่)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 sm:gap-2">
                <div className="sm:col-span-5">
                  <label
                    htmlFor="edit-expense-duration"
                    className="block text-xs font-heading font-medium text-slate-600 mb-1"
                  >
                    ระยะเวลา (เดือน)
                  </label>
                  <input
                    id="edit-expense-duration"
                    type="number"
                    inputMode="numeric"
                    min={recurringMode === 'split' ? 1 : 0}
                    max={120}
                    required={recurringMode === 'split'}
                    value={durationMonths}
                    onChange={(e) => handleDurationChange(e.target.value)}
                    placeholder={recurringMode === 'split' ? 'เช่น 3, 10' : 'ไม่จำกัด'}
                    className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-2.5 py-1.5 text-base sm:text-sm font-num bg-white focus:outline-none focus:border-[#006A63]"
                  />
                </div>

                <div className="sm:col-span-7">
                  <label
                    htmlFor="edit-expense-end-month"
                    className="block text-xs font-heading font-medium text-slate-600 mb-1"
                  >
                    สิ้นสุดเดือนไหน
                  </label>
                  <select
                    id="edit-expense-end-month"
                    value={recurringEndMonth}
                    onChange={(e) => handleEndMonthSelect(e.target.value)}
                    className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-2.5 py-1.5 text-base sm:text-sm font-heading bg-white focus:outline-none focus:border-[#006A63]"
                  >
                    {recurringMode === 'fixed' && (
                      <option value="">ไม่กำหนดสิ้นสุด</option>
                    )}
                    {futureOptions.map((opt) => (
                      <option key={opt.month} value={opt.month}>
                        {opt.month} ({opt.countFromActive} เดือน)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {validAmt > 0 && (
                <div className="pt-1.5 border-t border-slate-200/80 text-xs text-slate-600">
                  {recurringMode === 'split' ? (
                    <span className="font-heading text-[#006A63] font-semibold">
                      ผ่อน 0% นาน <span className="font-num">{effectiveMonths}</span> เดือน
                      ({effectiveStartMonth} – {recurringEndMonth || futureOptions[effectiveMonths - 1]?.month})
                      · ตกเดือนละ{' '}
                      <span className="font-num">฿{fmt(effectiveMonthlyAmount)}</span> (จากยอดรวม{' '}
                      <span className="font-num">฿{fmt(validAmt)}</span>)
                    </span>
                  ) : parsedDuration > 0 ? (
                    <span className="font-heading">
                      จ่ายเดือนละ <span className="font-num font-semibold">฿{fmt(validAmt)}</span>{' '}
                      นาน <span className="font-num">{parsedDuration}</span> เดือน ({effectiveStartMonth} –{' '}
                      {recurringEndMonth || futureOptions[parsedDuration - 1]?.month}) · รวม{' '}
                      <span className="font-num font-semibold">
                        ฿{fmt(validAmt * parsedDuration)}
                      </span>
                    </span>
                  ) : (
                    <span className="font-heading">
                      ปรับยอดเป็น <span className="font-num font-semibold">฿{fmt(validAmt)}</span>{' '}
                      ตั้งแต่ {effectiveStartMonth} เป็นต้นไป
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {!shouldTransferBlueCard && (
            <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={paid}
                onChange={(e) => setPaid(e.target.checked)}
                className="w-4 h-4 accent-[#006A63] rounded"
              />
              <span>ชำระเงินแล้ว</span>
            </label>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none px-4 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading text-slate-600 hover:bg-slate-100"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="flex-1 sm:flex-none px-5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading font-semibold bg-[#006A63] hover:bg-[#004D48] text-white"
            >
              บันทึกการแก้ไข
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

interface EditExtraIncomeModalProps {
  isOpen: boolean;
  extraIncome: { index: number; name: string; amount: number } | null;
  onClose: () => void;
  onSubmit: (index: number, name: string, amount: number) => void;
}

export const EditExtraIncomeModal: React.FC<EditExtraIncomeModalProps> = ({
  isOpen,
  extraIncome,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');

  useEffect(() => {
    if (isOpen && extraIncome) {
      setName(extraIncome.name);
      setAmount(String(extraIncome.amount));
    }
  }, [isOpen, extraIncome]);

  if (!isOpen || !extraIncome) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const numAmt = Number(amount);
    if (!name.trim() || isNaN(numAmt) || numAmt < 0) return;
    onSubmit(extraIncome.index, name.trim(), numAmt);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 bg-slate-900/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 p-2.5 sm:p-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="bg-white rounded-t-2xl sm:rounded-xl max-w-md w-full p-4 sm:p-6 border border-slate-200 shadow-lg max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-3.5 sm:mb-4 gap-2">
          <h3 className="text-base sm:text-lg font-heading font-bold text-slate-900">
            แก้ไขรายการรายรับพิเศษ
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-2 sm:p-1 rounded-md shrink-0"
            aria-label="ปิด"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div>
            <label className="block text-xs font-heading font-medium text-slate-600 mb-1">
              ชื่อรายการรายรับ *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm focus:outline-none focus:border-[#006A63]"
            />
          </div>

          <div>
            <label className="block text-xs font-heading font-medium text-slate-600 mb-1">
              จำนวนเงิน (บาท) *
            </label>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full min-h-[42px] sm:min-h-0 border border-slate-300 rounded-lg px-3 py-2 text-base sm:text-sm font-num focus:outline-none focus:border-[#006A63]"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 sm:flex-none px-4 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading text-slate-600 hover:bg-slate-100"
            >
              ยกเลิก
            </button>
            <button
              type="submit"
              className="flex-1 sm:flex-none px-5 py-2.5 sm:py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading font-semibold bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              บันทึกการแก้ไข
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

