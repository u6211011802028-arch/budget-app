import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  ChevronDown,
  Pencil,
  Plus,
  Receipt,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { BudgetState, ExtraIncomeItem, MonthExpenseView } from '../types/budget';
import {
  ESSENTIAL_SUBCATEGORIES,
  EXPENSE_CATEGORY_OPTIONS,
  computeNextPaydayPlan,
  findSimilarExpensePairs,
  fmt,
  fmtCompact,
  formatThaiShortDate,
  getMonthExpenses,
  getMonthIncome,
  getTodayIsoDate,
  isFuelExpenseInput,
  isValidIsoDate,
  resolveEssentialSubcategory,
} from '../data/defaultBudget';
import { ActualRemainingPlanner } from './ActualRemainingPlanner';

interface InlineAmountInputProps {
  value: number;
  isPaid: boolean;
  onCommit: (nextAmount: number) => void;
}

const InlineAmountInput: React.FC<InlineAmountInputProps> = ({
  value,
  isPaid,
  onCommit,
}) => {
  const [draft, setDraft] = useState<string>(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commit = () => {
    const trimmed = draft.trim();
    if (trimmed === '') {
      setDraft(String(value));
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) {
      setDraft(String(value));
      return;
    }
    const clean = Math.round(parsed * 100) / 100;
    setDraft(String(clean));
    if (clean !== value) {
      onCommit(clean);
    }
  };

  return (
    <div className="inline-flex items-center justify-end gap-1">
      <span className="text-xs font-num text-slate-400">฿</span>
      <input
        type="number"
        inputMode="decimal"
        step="0.01"
        min="0"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            (e.currentTarget as HTMLInputElement).blur();
          } else if (e.key === 'Escape') {
            setDraft(String(value));
            (e.currentTarget as HTMLInputElement).blur();
          }
        }}
        aria-label="แก้ไขจำนวนเงิน"
        className={`w-24 sm:w-28 min-h-[38px] md:min-h-0 text-right font-num font-semibold text-base md:text-sm px-2 py-1 rounded-md border border-slate-200 md:border-transparent hover:border-slate-300 focus:border-[#006A63] focus:bg-white bg-slate-50/70 md:bg-transparent focus:outline-none transition ${
          isPaid ? 'text-[#0F766E]' : 'text-slate-900'
        }`}
      />
    </div>
  );
};

interface InlineDateBadgeProps {
  value?: string;
  onCommit?: (nextDate: string | null) => void;
}

const InlineDateBadge: React.FC<InlineDateBadgeProps> = ({ value, onCommit }) => {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState<string>(value || '');

  useEffect(() => {
    setDraft(value || '');
  }, [value]);

  const commitValue = (nextRaw: string) => {
    setIsEditing(false);
    if (!onCommit) return;
    const trimmed = nextRaw.trim();
    if (!trimmed) {
      if (value) onCommit(null);
      return;
    }
    if (isValidIsoDate(trimmed)) {
      if (trimmed !== (value || '')) {
        onCommit(trimmed);
      }
    } else {
      setDraft(value || '');
    }
  };

  if (isEditing && onCommit) {
    return (
      <div className="inline-flex items-center gap-1">
        <input
          type="date"
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => commitValue(draft)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              (e.currentTarget as HTMLInputElement).blur();
            } else if (e.key === 'Escape') {
              setDraft(value || '');
              setIsEditing(false);
            }
          }}
          aria-label="แก้ไขวันที่รายจ่าย"
          className="min-h-[34px] md:min-h-0 px-2 py-0.5 text-xs font-num border border-[#006A63] rounded-md bg-white focus:outline-none"
        />
        {draft && (
          <button
            type="button"
            onMouseDown={(e) => {
              e.preventDefault();
              setDraft('');
              commitValue('');
            }}
            className="p-1 text-slate-400 hover:text-rose-600"
            title="ล้างวันที่"
            aria-label="ล้างวันที่"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    );
  }

  const formatted = value ? formatThaiShortDate(value) : '';
  if (!onCommit) {
    return formatted ? (
      <span className="inline-flex items-center gap-1 text-xs font-num text-slate-600">
        <Calendar className="w-3 h-3 text-slate-400 shrink-0" />
        <span>{formatted}</span>
      </span>
    ) : null;
  }

  return (
    <button
      type="button"
      onClick={() => {
        setDraft(value || getTodayIsoDate());
        setIsEditing(true);
      }}
      className={`inline-flex items-center gap-1 rounded transition ${
        formatted
          ? 'text-xs font-num font-medium text-[#006A63] hover:underline'
          : 'text-[11px] font-heading text-slate-400 hover:text-[#006A63] hover:underline'
      }`}
      title={formatted ? 'คลิกเพื่อเปลี่ยนวันที่' : 'คลิกเพื่อระบุวันที่'}
    >
      <Calendar className="w-3 h-3 shrink-0 opacity-75" />
      <span>{formatted || 'ระบุวันที่'}</span>
    </button>
  );
};

interface TransactionsViewProps {
  state: BudgetState;
  onUpdateBaseIncome: (salary: number, salary29: number, side: number) => void;
  onTogglePayrollReceived?: (round: '14' | '29', received: boolean | null) => void;
  onUpdatePayrollDeductions: (
    socialSecurity: number,
    providentFund: number,
    applyFutureMonths: boolean
  ) => void;
  onUpdateManualActualRemaining: (amount: number | null) => void;
  onEditExtraIncome: (index: number, item: ExtraIncomeItem) => void;
  onDeleteExtraIncome: (index: number) => void;
  onTogglePaid: (expenseId: number, sourceMonth?: string) => void;
  onQuickUpdateExpenseAmount: (
    expenseId: number,
    amount: number,
    sourceMonth?: string
  ) => void;
  onQuickUpdateExpenseDate?: (
    expenseId: number,
    nextDate: string | null,
    sourceMonth?: string
  ) => void;
  onEditExpense: (item: MonthExpenseView) => void;
  onRenameExpenses: (expenseIds: number[], newName: string) => void;
  onRequestDeleteExpense: (
    expenseId: number,
    name: string,
    sourceMonth?: string
  ) => void;
  onTransferFuelToBlueCard: (expenseId: number, sourceMonth?: string) => void;
  onOpenIncomeModal: () => void;
  onOpenExpenseModal: () => void;
  onOpenSlipModal?: () => void;
}

export const TransactionsView: React.FC<TransactionsViewProps> = ({
  state,
  onUpdateBaseIncome,
  onTogglePayrollReceived,
  onUpdatePayrollDeductions,
  onUpdateManualActualRemaining,
  onEditExtraIncome,
  onDeleteExtraIncome,
  onTogglePaid,
  onQuickUpdateExpenseAmount,
  onQuickUpdateExpenseDate,
  onEditExpense,
  onRenameExpenses,
  onRequestDeleteExpense,
  onTransferFuelToBlueCard,
  onOpenIncomeModal,
  onOpenExpenseModal,
  onOpenSlipModal,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'UNPAID' | 'PAID'>('ALL');
  const [applyDeductionsMonthly, setApplyDeductionsMonthly] = useState(true);
  const [dismissedPairs, setDismissedPairs] = useState<string[]>([]);
  const [showIncomeEditor, setShowIncomeEditor] = useState(false);
  const [showDailyPlanner, setShowDailyPlanner] = useState(false);

  const visibleSimilarPairs = useMemo(() => {
    return findSimilarExpensePairs(state.expenses, 3).filter((pair) => {
      const key = `${pair.primary.id}::${pair.secondary.id}`;
      return !dismissedPairs.includes(key);
    });
  }, [state.expenses, dismissedPairs]);

  const m = state.activeMonth;
  const incData = useMemo(() => getMonthIncome(state, m), [state, m]);
  const exps = useMemo(
    () => getMonthExpenses(state, m, { includeCarryOver: true }),
    [state, m]
  );

  const carryOverExps = exps.filter((e) => e.isCarryOver);
  const carryOverTotal = carryOverExps.reduce((s, e) => s + e.amount, 0);
  const totalExpense = exps.reduce((s, e) => s + e.amount, 0);
  const paidExpsCount = exps.filter((e) => e.isPaid).length;
  const unpaidExpsCount = exps.length - paidExpsCount;
  const paidTotal = exps.filter((e) => e.isPaid).reduce((s, e) => s + e.amount, 0);
  const unpaidTotal = exps.filter((e) => !e.isPaid).reduce((s, e) => s + e.amount, 0);
  const netRemaining = incData.total - totalExpense;
  const cashInHandNow = incData.receivedTotal - paidTotal;
  const effectiveRemaining =
    incData.manualActualRemaining !== null
      ? incData.manualActualRemaining
      : netRemaining;

  const paydayPlan = useMemo(() => computeNextPaydayPlan(new Date(), 'auto'), []);
  const dailyBudgetBase =
    incData.manualActualRemaining !== null
      ? incData.manualActualRemaining
      : incData.pendingSalaryTotal > 0
      ? cashInHandNow
      : netRemaining;
  const quickDailyAllowance = dailyBudgetBase / paydayPlan.daysUntilPayday;

  const filteredExps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return exps.filter((item) => {
      if (
        q &&
        !item.name.toLowerCase().includes(q) &&
        !item.note.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (categoryFilter !== 'ALL') {
        if (categoryFilter.startsWith('SUB:')) {
          const targetSub = categoryFilter.slice(4);
          if (resolveEssentialSubcategory(item) !== targetSub) return false;
        } else if (item.category !== categoryFilter) {
          return false;
        }
      }
      if (statusFilter === 'PAID' && !item.isPaid) return false;
      if (statusFilter === 'UNPAID' && item.isPaid) return false;
      return true;
    });
  }, [exps, searchQuery, categoryFilter, statusFilter]);

  return (
    <section className="space-y-4 sm:space-y-5">
      {/* Compact 4-Metric Hairline Strip */}
      <div className="bg-white rounded-xl border border-slate-200 p-3.5 sm:p-5">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-5 divide-y lg:divide-y-0 lg:divide-x divide-slate-100">
          <div className="pt-1 lg:pt-0">
            <div className="text-[11px] sm:text-xs font-heading text-slate-500">
              {incData.pendingSalaryTotal > 0
                ? `รายรับเข้าแล้ว · ${m}`
                : `รายรับพร้อมใช้ · ${m}`}
            </div>
            <div className="text-lg sm:text-2xl font-num font-bold text-slate-900 mt-0.5 tabular-nums">
              ฿{fmt(incData.pendingSalaryTotal > 0 ? incData.receivedTotal : incData.total)}
            </div>
            <div className="text-[11px] font-heading text-slate-500 mt-0.5 truncate">
              {incData.pendingSalaryTotal > 0 ? (
                <span className="text-amber-700 font-medium">
                  รอเข้า 14/29 อีก ฿{fmtCompact(incData.pendingSalaryTotal)}
                </span>
              ) : incData.rolloverFromPrevMonth > 0 && incData.rolloverSourceMonth ? (
                <span className="text-[#006A63]">
                  ยกมาจาก {incData.rolloverSourceMonth} +฿{fmtCompact(incData.rolloverFromPrevMonth)}
                </span>
              ) : (
                `ทั้งเดือน ฿${fmtCompact(incData.total)}`
              )}
            </div>
          </div>

          <div className="pt-1 lg:pt-0 lg:pl-5">
            <div className="text-[11px] sm:text-xs font-heading text-slate-500">
              จ่ายแล้ว / รอชำระ
            </div>
            <div className="text-lg sm:text-2xl font-num font-bold text-slate-900 mt-0.5 tabular-nums">
              ฿{fmt(totalExpense)}
            </div>
            <div className="text-[11px] font-num text-slate-500 mt-0.5 truncate">
              จ่ายแล้ว ฿{fmtCompact(paidTotal)} · รอ ฿{fmtCompact(unpaidTotal)}
              {carryOverTotal > 0 ? ` · ค้างยกมา ฿${fmtCompact(carryOverTotal)}` : ''}
            </div>
          </div>

          <div className="pt-3 lg:pt-0 lg:pl-5">
            <div className="text-[11px] sm:text-xs font-heading text-slate-500">
              คงเหลือในมือตอนนี้
            </div>
            <div
              className={`text-lg sm:text-2xl font-num font-bold mt-0.5 tabular-nums ${
                cashInHandNow < 0 ? 'text-orange-700' : 'text-[#006A63]'
              }`}
            >
              {cashInHandNow < 0 ? '-฿' : '฿'}
              {fmt(Math.abs(cashInHandNow))}
            </div>
            <div className="text-[11px] font-heading text-slate-500 mt-0.5 truncate">
              ชำระแล้ว {paidExpsCount}/{exps.length} บิล
            </div>
          </div>

          <div className="pt-3 lg:pt-0 lg:pl-5">
            <div className="text-[11px] sm:text-xs font-heading text-slate-500">
              {incData.manualActualRemaining !== null
                ? 'เงินเหลือที่ระบุเอง'
                : incData.pendingSalaryTotal > 0
                ? `คาดการณ์จบเดือน ${m}`
                : `เงินเหลือสุทธิ ${m}`}
            </div>
            <div
              className={`text-lg sm:text-2xl font-num font-bold mt-0.5 tabular-nums ${
                effectiveRemaining < 0 ? 'text-orange-700' : 'text-[#0F766E]'
              }`}
            >
              {effectiveRemaining < 0 ? '-฿' : '+฿'}
              {fmt(Math.abs(effectiveRemaining))}
            </div>
            <div className="text-[11px] font-heading text-slate-500 mt-0.5 truncate">
              ใช้ได้ ~฿{fmt(Math.round(quickDailyAllowance))}/วัน ({paydayPlan.daysUntilPayday} วัน)
            </div>
          </div>
        </div>

        {/* Slim Collapsible Toolbar for Income, Payday 14/29 & Daily Budget */}
        <div className="mt-3.5 pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-heading text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-800">
              <Wallet className="w-3.5 h-3.5 text-[#006A63] shrink-0" />
              <span>เงินเดือน 14/29:</span>
            </span>
            <span className="font-num">
              รอบ 14:{' '}
              <strong className={incData.payrollStatus.isSalary14Received ? 'text-[#006A63]' : 'text-amber-700'}>
                ฿{fmtCompact(incData.salaryNet14 || incData.salary)} ({incData.payrollStatus.isSalary14Received ? 'เข้าแล้ว' : `รอวันที่ ${incData.payrollStatus.payday14Day}`})
              </strong>
            </span>
            <span aria-hidden="true" className="text-slate-300">·</span>
            <span className="font-num">
              รอบ 29:{' '}
              <strong className={incData.payrollStatus.isSalary29Received ? 'text-[#006A63]' : 'text-amber-700'}>
                ฿{fmtCompact(incData.salaryNet29 || incData.salary29)} ({incData.payrollStatus.isSalary29Received ? 'เข้าแล้ว' : `รอวันที่ ${incData.payrollStatus.payday29Day}`})
              </strong>
            </span>
            {incData.extras.length > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span className="text-emerald-700 font-num">
                  รายรับพิเศษ +{incData.extras.length} รายการ
                </span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {incData.payrollStatus.monthRelation === 'current' &&
              onTogglePayrollReceived &&
              incData.salary > 0 &&
              !incData.payrollStatus.isSalary14Received && (
                <button
                  type="button"
                  onClick={() => onTogglePayrollReceived('14', true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-heading font-semibold whitespace-nowrap transition"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>รับรอบ 14 เข้าแล้ว</span>
                </button>
              )}
            {incData.payrollStatus.monthRelation === 'current' &&
              onTogglePayrollReceived &&
              incData.salary29 > 0 &&
              !incData.payrollStatus.isSalary29Received && (
                <button
                  type="button"
                  onClick={() => onTogglePayrollReceived('29', true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-heading font-semibold whitespace-nowrap transition"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                  <span>รับรอบ 29 เข้าแล้ว</span>
                </button>
              )}

            <button
              type="button"
              onClick={() => setShowIncomeEditor((v) => !v)}
              aria-expanded={showIncomeEditor}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-heading font-semibold whitespace-nowrap transition ${
                showIncomeEditor
                  ? 'border-[#006A63] bg-[#E6F3F2] text-[#006A63]'
                  : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>แก้เงินเดือน / รายรับ</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${showIncomeEditor ? 'rotate-180' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={() => setShowDailyPlanner((v) => !v)}
              aria-expanded={showDailyPlanner}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-heading font-semibold whitespace-nowrap transition ${
                showDailyPlanner
                  ? 'border-[#006A63] bg-[#E6F3F2] text-[#006A63]'
                  : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
              }`}
            >
              <span>คำนวณรายวัน / ยอดจริง</span>
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform ${showDailyPlanner ? 'rotate-180' : ''}`}
              />
            </button>

            <button
              type="button"
              onClick={onOpenIncomeModal}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-heading font-semibold whitespace-nowrap transition"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>เพิ่มรายรับ</span>
            </button>
          </div>
        </div>
      </div>

      {/* Collapsible Daily Payday Planner */}
      {showDailyPlanner && (
        <ActualRemainingPlanner
          month={m}
          calculatedNet={netRemaining}
          calculatedCashInHand={cashInHandNow}
          pendingSalaryTotal={incData.pendingSalaryTotal}
          unpaidTotal={unpaidTotal}
          manualActualRemaining={incData.manualActualRemaining}
          rolloverFromPrevMonth={incData.rolloverFromPrevMonth}
          rolloverSourceMonth={incData.rolloverSourceMonth}
          onUpdateManualActualRemaining={onUpdateManualActualRemaining}
        />
      )}

      {/* Collapsible Income & Deductions Editor */}
      {showIncomeEditor && (
        <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
            <div>
              <h2 className="text-base font-heading font-bold text-slate-900">
                ตั้งค่ารายรับและรายการหักประจำ · {m}
              </h2>
              <p className="text-xs text-slate-500">
                แก้เงินเดือนรอบ 14 / 29, OT, ประกันสังคม และกองทุนสำรองเลี้ยงชีพได้ทันที
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenIncomeModal}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-heading text-xs sm:text-sm font-medium px-3.5 py-2 rounded-lg transition self-start sm:self-auto whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>เพิ่มรายการรายรับ</span>
            </button>
          </div>

          {incData.rolloverFromPrevMonth > 0 && incData.rolloverSourceMonth && (
            <div className="mb-4 px-3.5 py-2.5 rounded-lg bg-[#E6F3F2] border border-[#006A63]/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 text-xs">
              <div className="font-heading text-[#004D48]">
                <span className="font-semibold">
                  ยอดยกมาจากเดือนก่อน ({incData.rolloverSourceMonth}):
                </span>{' '}
                อ้างอิงจาก
                {incData.rolloverSourceType === 'manual'
                  ? 'ยอดเงินเหลือใช้จริงที่ระบุเอง'
                  : 'ยอดคำนวณรับ−จ่าย'}
                ของเดือนก่อนหน้า
              </div>
              <div className="font-num font-bold text-sm text-[#006A63] whitespace-nowrap">
                +฿{fmt(incData.rolloverFromPrevMonth)}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="input-salary"
                  className="block text-xs font-heading text-slate-500"
                >
                  เงินเดือนรอบวันที่ 14 (บาท)
                </label>
                {incData.salary > 0 && (
                  <span
                    className={`text-[10px] font-heading font-semibold px-1.5 py-0.5 rounded ${
                      incData.payrollStatus.isSalary14Received
                        ? 'bg-[#E6F3F2] text-[#006A63]'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {incData.payrollStatus.isSalary14Received
                      ? 'เข้าแล้ว'
                      : `รอเข้าวันที่ ${incData.payrollStatus.payday14Day}`}
                  </span>
                )}
              </div>
              <input
                id="input-salary"
                type="number"
                inputMode="decimal"
                step="0.01"
                value={incData.salary}
                onChange={(e) =>
                  onUpdateBaseIncome(
                    Number(e.target.value) || 0,
                    incData.salary29,
                    incData.side
                  )
                }
                className="w-full min-h-[42px] sm:min-h-0 bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-base sm:text-sm font-num font-semibold text-slate-900 focus:outline-none focus:border-[#006A63]"
              />
              {incData.providentFund > 0 && (
                <div className="mt-1.5 flex items-center justify-between text-[11px] font-num">
                  {incData.salary > 0 ? (
                    <>
                      <span className="text-slate-500 font-heading">
                        หลังหัก PVD (-฿{fmt(incData.effectiveProvidentFund)})
                      </span>
                      <span className="font-semibold text-[#006A63]">
                        สุทธิ ฿{fmt(incData.salaryNet14)}
                      </span>
                    </>
                  ) : (
                    <span className="text-amber-700 font-heading">
                      รอเงินเดือนรอบ 14 เข้าก่อนหัก (ตั้งไว้ ฿{fmt(incData.providentFund)})
                    </span>
                  )}
                </div>
              )}
              {incData.salary > 0 &&
                incData.payrollStatus.monthRelation === 'current' &&
                onTogglePayrollReceived && (
                  <div className="mt-2 pt-2 border-t border-slate-200/80 flex items-center justify-between gap-2 text-[11px] font-heading">
                    <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={incData.payrollStatus.isSalary14Received}
                        onChange={(e) =>
                          onTogglePayrollReceived('14', e.target.checked)
                        }
                        className="w-3.5 h-3.5 accent-[#006A63] rounded"
                      />
                      <span>รับเงินรอบ 14 เข้าบัญชีแล้ว</span>
                    </label>
                    {incData.payrollStatus.isSalary14Overridden && (
                      <button
                        type="button"
                        onClick={() => onTogglePayrollReceived('14', null)}
                        className="text-[10px] text-[#006A63] hover:underline whitespace-nowrap"
                      >
                        ตามวันที่
                      </button>
                    )}
                  </div>
                )}
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="input-salary-29"
                  className="block text-xs font-heading text-slate-500"
                >
                  เงินเดือนรอบวันที่ 29 (บาท)
                </label>
                {incData.salary29 > 0 && (
                  <span
                    className={`text-[10px] font-heading font-semibold px-1.5 py-0.5 rounded ${
                      incData.payrollStatus.isSalary29Received
                        ? 'bg-[#E6F3F2] text-[#006A63]'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {incData.payrollStatus.isSalary29Received
                      ? 'เข้าแล้ว'
                      : `รอเข้าวันที่ ${incData.payrollStatus.payday29Day}`}
                  </span>
                )}
              </div>
              <input
                id="input-salary-29"
                type="number"
                inputMode="decimal"
                step="0.01"
                value={incData.salary29}
                onChange={(e) =>
                  onUpdateBaseIncome(
                    incData.salary,
                    Number(e.target.value) || 0,
                    incData.side
                  )
                }
                className="w-full min-h-[42px] sm:min-h-0 bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-base sm:text-sm font-num font-semibold text-slate-900 focus:outline-none focus:border-[#006A63]"
              />
              {incData.socialSecurity > 0 && (
                <div className="mt-1.5 flex items-center justify-between text-[11px] font-num">
                  {incData.salary29 > 0 ? (
                    <>
                      <span className="text-slate-500 font-heading">
                        หลังหัก ปกส. (-฿{fmt(incData.effectiveSocialSecurity)})
                      </span>
                      <span className="font-semibold text-[#006A63]">
                        สุทธิ ฿{fmt(incData.salaryNet29)}
                      </span>
                    </>
                  ) : (
                    <span className="text-amber-700 font-heading">
                      รอเงินเดือนรอบ 29 เข้าก่อนหัก (ตั้งไว้ ฿{fmt(incData.socialSecurity)})
                    </span>
                  )}
                </div>
              )}
              {incData.salary29 > 0 &&
                incData.payrollStatus.monthRelation === 'current' &&
                onTogglePayrollReceived && (
                  <div className="mt-2 pt-2 border-t border-slate-200/80 flex items-center justify-between gap-2 text-[11px] font-heading">
                    <label className="inline-flex items-center gap-1.5 text-slate-600 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={incData.payrollStatus.isSalary29Received}
                        onChange={(e) =>
                          onTogglePayrollReceived('29', e.target.checked)
                        }
                        className="w-3.5 h-3.5 accent-[#006A63] rounded"
                      />
                      <span>รับเงินรอบ 29 เข้าบัญชีแล้ว</span>
                    </label>
                    {incData.payrollStatus.isSalary29Overridden && (
                      <button
                        type="button"
                        onClick={() => onTogglePayrollReceived('29', null)}
                        className="text-[10px] text-[#006A63] hover:underline whitespace-nowrap"
                      >
                        ตามวันที่
                      </button>
                    )}
                  </div>
                )}
            </div>

            <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200">
              <label
                htmlFor="input-side-income"
                className="block text-xs font-heading text-slate-500 mb-1.5"
              >
                รายได้เสริม / OT (บาท)
              </label>
              <input
                id="input-side-income"
                type="number"
                inputMode="decimal"
                step="0.01"
                value={incData.side}
                onChange={(e) =>
                  onUpdateBaseIncome(
                    incData.salary,
                    incData.salary29,
                    Number(e.target.value) || 0
                  )
                }
                className="w-full min-h-[42px] sm:min-h-0 bg-white border border-slate-300 rounded-lg px-3 py-1.5 text-base sm:text-sm font-num font-semibold text-slate-900 focus:outline-none focus:border-[#006A63]"
              />
            </div>
          </div>

          {/* Payroll Recurring Deductions + Net Summary */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mt-3 sm:mt-4">
            <div className="p-3.5 rounded-lg bg-rose-50/50 border border-rose-200/80">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="input-social-security"
                  className="block text-xs font-heading font-medium text-rose-800"
                >
                  หักประกันสังคม (บาท)
                </label>
                <span className="text-[11px] font-heading text-rose-600/90">
                  หักจากรอบวันที่ 29
                </span>
              </div>
              <input
                id="input-social-security"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={incData.socialSecurity}
                onChange={(e) =>
                  onUpdatePayrollDeductions(
                    Math.max(0, Number(e.target.value) || 0),
                    incData.providentFund,
                    applyDeductionsMonthly
                  )
                }
                className="w-full min-h-[42px] sm:min-h-0 bg-white border border-rose-200 rounded-lg px-3 py-1.5 text-base sm:text-sm font-num font-semibold text-slate-900 focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="p-3.5 rounded-lg bg-rose-50/50 border border-rose-200/80">
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <label
                  htmlFor="input-provident-fund"
                  className="block text-xs font-heading font-medium text-rose-800"
                >
                  หักกองทุนสำรองเลี้ยงชีพ (บาท)
                </label>
                <span className="text-[11px] font-heading text-rose-600/90">
                  หักจากรอบวันที่ 14
                </span>
              </div>
              <input
                id="input-provident-fund"
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0"
                value={incData.providentFund}
                onChange={(e) =>
                  onUpdatePayrollDeductions(
                    incData.socialSecurity,
                    Math.max(0, Number(e.target.value) || 0),
                    applyDeductionsMonthly
                  )
                }
                className="w-full min-h-[42px] sm:min-h-0 bg-white border border-rose-200 rounded-lg px-3 py-1.5 text-base sm:text-sm font-num font-semibold text-slate-900 focus:outline-none focus:border-rose-500"
              />
            </div>

            <div className="p-3.5 rounded-lg bg-[#E6F3F2] border border-[#006A63]/20 flex flex-col justify-center">
              <span className="text-xs font-heading text-[#006A63]">
                {incData.pendingSalaryTotal > 0
                  ? 'รายรับที่เข้าแล้วตอนนี้'
                  : incData.rolloverFromPrevMonth > 0
                  ? 'รายรับพร้อมใช้รวมยอดยกมา'
                  : incData.deductionsTotal > 0
                  ? 'รายรับสุทธิหลังหักเดือนนี้'
                  : 'รวมรายรับทั้งหมดเดือนนี้'}
              </span>
              <span className="text-2xl font-num font-bold text-[#006A63] mt-0.5">
                ฿{fmt(incData.pendingSalaryTotal > 0 ? incData.receivedTotal : incData.total)}
              </span>
              {incData.pendingSalaryTotal > 0 ? (
                <span className="text-[11px] font-num text-[#004D48]/85 mt-0.5 leading-snug">
                  รอเข้า +฿{fmt(incData.pendingSalaryTotal)}
                  {' · '}แผนทั้งเดือน ฿{fmt(incData.total)}
                </span>
              ) : (
                (incData.rolloverFromPrevMonth > 0 || incData.deductionsTotal > 0 || incData.salary29 > 0) && (
                  <span className="text-[11px] font-num text-[#004D48]/85 mt-0.5">
                    {incData.rolloverFromPrevMonth > 0
                      ? `รับใหม่สุทธิ ฿${fmt(incData.newIncomeTotal)} + ยกมา ฿${fmt(incData.rolloverFromPrevMonth)}`
                      : incData.salary29 > 0
                      ? `รอบ 14 สุทธิ ฿${fmt(incData.salaryNet14)} · รอบ 29 สุทธิ ฿${fmt(incData.salaryNet29)}`
                      : incData.socialSecurity > 0
                      ? `รอบ 14 สุทธิ ฿${fmt(incData.salaryNet14)} · รอเงินรอบ 29 เข้าก่อนหัก ปกส.`
                      : `รอบ 14 สุทธิ ฿${fmt(incData.salaryNet14)}`}
                  </span>
                )
              )}
            </div>
          </div>

          <label className="inline-flex items-start sm:items-center gap-2.5 text-xs font-heading text-slate-600 cursor-pointer mt-3 min-h-[36px]">
            <input
              type="checkbox"
              checked={applyDeductionsMonthly}
              onChange={(e) => {
                const checked = e.target.checked;
                setApplyDeductionsMonthly(checked);
                if (checked) {
                  onUpdatePayrollDeductions(
                    incData.socialSecurity,
                    incData.providentFund,
                    true
                  );
                }
              }}
              className="mt-0.5 sm:mt-0 w-4 h-4 accent-[#006A63] rounded shrink-0"
            />
            <span>
              หักกองทุนสำรองเลี้ยงชีพ (รอบ 14) และประกันสังคม (รอบ 29) ประจำทุกเดือน (ตั้งแต่ {m} เป็นต้นไป)
            </span>
          </label>

          {incData.extras.length > 0 && (
            <div className="mt-4 pt-4 border-t border-slate-100">
              <div className="text-xs font-heading font-semibold text-slate-500 mb-2">
                รายการรายรับเพิ่มเติมในเดือนนี้
              </div>
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
                {incData.extras.map((ex, idx) => (
                  <div
                    key={`${ex.name}-${idx}`}
                    className="flex flex-wrap sm:flex-nowrap items-center justify-between px-3.5 py-2.5 bg-white text-sm gap-2"
                  >
                    <span className="text-slate-700 font-medium min-w-0 truncate">{ex.name}</span>
                    <div className="flex items-center gap-2 sm:gap-3 ml-auto shrink-0">
                      <span className="font-num font-semibold text-emerald-700">
                        +฿{fmt(ex.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onEditExtraIncome(idx, ex)}
                        className="text-xs text-[#006A63] hover:underline px-2 py-1 rounded-md hover:bg-[#E6F3F2]"
                      >
                        แก้ไข
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteExtraIncome(idx)}
                        className="text-xs text-rose-600 hover:underline px-2 py-1 rounded-md hover:bg-rose-50"
                      >
                        ลบ
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Expense Checklist — Priority #1 right at the top */}
      <div className="bg-white rounded-xl p-4 sm:p-6 border border-slate-200">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 mb-4">
          <div>
            <h2 className="text-base sm:text-lg font-heading font-bold text-slate-900">
              เช็กลิสต์ค่าใช้จ่าย · {m}
            </h2>
            <p className="text-xs text-slate-500">
              ติ๊กช่องชำระแล้วเพื่อหักยอดทันที หรือแตะที่ตัวเลขเพื่อแก้ไขยอดเงิน
            </p>
          </div>

          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full lg:w-auto">
            <div className="inline-flex items-center p-1 rounded-lg bg-slate-100 border border-slate-200 w-full sm:w-auto">
              {(
                [
                  { id: 'ALL', label: `ทั้งหมด (${exps.length})` },
                  { id: 'UNPAID', label: `รอชำระ (${unpaidExpsCount})` },
                  { id: 'PAID', label: `จ่ายแล้ว (${paidExpsCount})` },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStatusFilter(st.id)}
                  className={`flex-1 sm:flex-initial px-2.5 py-1.5 sm:py-1 rounded-md text-xs font-heading font-semibold whitespace-nowrap transition ${
                    statusFilter === st.id
                      ? 'bg-white text-[#006A63] border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
              <div className="relative w-full sm:w-44">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="ค้นหารายการ..."
                  className="w-full min-h-[40px] sm:min-h-0 border border-slate-300 rounded-lg pl-9 pr-3 py-1.5 text-base sm:text-sm focus:outline-none focus:border-[#006A63]"
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="w-full sm:w-auto min-h-[40px] sm:min-h-0 border border-slate-300 rounded-lg px-2.5 sm:px-3 py-1.5 text-base sm:text-sm font-heading bg-white focus:outline-none focus:border-[#006A63]"
              >
                <option value="ALL">ทุกหมวดหมู่</option>
                {EXPENSE_CATEGORY_OPTIONS.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.label}
                  </option>
                ))}
                {ESSENTIAL_SUBCATEGORIES.map((sc) => (
                  <option key={sc.key} value={`SUB:${sc.key}`}>
                    ↳ จำเป็น: {sc.shortLabel}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
              {onOpenSlipModal && (
                <button
                  type="button"
                  onClick={onOpenSlipModal}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 border border-[#006A63]/40 bg-[#E6F3F2] hover:bg-[#d5ecea] text-[#004D48] font-heading text-sm font-semibold px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg transition whitespace-nowrap"
                >
                  <Receipt className="w-4 h-4 shrink-0" />
                  <span>อัพรูปสลิป</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenExpenseModal}
                className="w-full sm:w-auto inline-flex items-center justify-center gap-1 bg-[#006A63] hover:bg-[#004D48] text-white font-heading text-sm font-medium px-3.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg transition whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>เพิ่มรายจ่าย</span>
              </button>
            </div>
          </div>
        </div>

        {/* Similar Expense Name Suggestion Strip */}
        {visibleSimilarPairs.length > 0 && (
          <div className="mb-4 p-3 rounded-lg bg-amber-50/80 border border-amber-200 space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-heading font-semibold text-amber-900">
              <Sparkles className="w-3.5 h-3.5 text-amber-700 shrink-0" />
              <span>พบรายการที่มีชื่อคล้ายกัน (แนะนำให้ใช้ชื่อเดียวกันเพื่อรวมประวัติง่ายขึ้น)</span>
            </div>
            <div className="space-y-1.5">
              {visibleSimilarPairs.map((pair) => {
                const key = `${pair.primary.id}::${pair.secondary.id}`;
                const secondaryView = exps.find((e) => e.id === pair.secondary.id);
                return (
                  <div
                    key={key}
                    className="bg-white border border-amber-200/80 rounded-md px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                  >
                    <div className="font-heading text-slate-700">
                      <strong className="text-slate-900">{pair.primary.name}</strong>{' '}
                      คล้ายกับ{' '}
                      <strong className="text-slate-900">{pair.secondary.name}</strong>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          onRenameExpenses([pair.secondary.id], pair.primary.name)
                        }
                        className="px-2.5 py-1.5 sm:py-1 rounded bg-[#006A63] hover:bg-[#004D48] text-white font-heading font-semibold transition whitespace-nowrap"
                      >
                        ใช้ชื่อ &quot;{pair.primary.name}&quot; ทั้งคู่
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onRenameExpenses([pair.primary.id], pair.secondary.name)
                        }
                        className="px-2.5 py-1.5 sm:py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-heading font-medium transition whitespace-nowrap"
                      >
                        ใช้ชื่อ &quot;{pair.secondary.name}&quot;
                      </button>
                      {secondaryView && (
                        <button
                          type="button"
                          onClick={() => onEditExpense(secondaryView)}
                          className="px-2.5 py-1.5 sm:py-1 rounded text-[#006A63] hover:underline font-heading font-medium whitespace-nowrap"
                        >
                          แก้ไขเอง
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setDismissedPairs((prev) => [...prev, key])
                        }
                        className="p-1.5 text-slate-400 hover:text-slate-600"
                        aria-label="ซ่อนคำแนะนำนี้"
                        title="ซ่อนคำแนะนำนี้"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Concise Filtered Status Line */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 mb-3 px-1">
          <span>
            แสดง {filteredExps.length} จาก {exps.length} รายการ · แตะที่ตัวเลขเพื่อแก้ยอดเงินได้ทันที
          </span>
          <span className="font-num font-semibold text-slate-700">
            รวมที่แสดง: ฿{fmt(filteredExps.reduce((s, e) => s + e.amount, 0))}
          </span>
        </div>

        {/* Mobile Touch Expense List (replaces horizontal wide table on phones) */}
        <div className="md:hidden divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
          {filteredExps.length === 0 ? (
            <div className="py-10 text-center text-sm text-slate-400">
              ไม่พบรายการที่ตรงกับเงื่อนไข
            </div>
          ) : (
            filteredExps.map((item) => {
              const isFuel = isFuelExpenseInput(
                item.name,
                item.category,
                item.subCategory
              );
              const subCat = resolveEssentialSubcategory(item);
              return (
                <div
                  key={item.carryOverKey || `${item.id}::${item.sourceMonth || m}`}
                  className={`p-3.5 transition ${
                    item.isPaid
                      ? 'bg-emerald-50/40'
                      : item.isCarryOver
                      ? 'bg-amber-50/40'
                      : 'bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <label className="inline-flex items-center justify-center w-9 h-9 -ml-1.5 -mt-1 rounded-lg cursor-pointer shrink-0 hover:bg-slate-100/80">
                        <input
                          type="checkbox"
                          checked={item.isPaid}
                          onChange={() => onTogglePaid(item.id, item.sourceMonth)}
                          className="w-5 h-5 accent-[#006A63] rounded cursor-pointer"
                          aria-label={`ทำเครื่องหมาย ${item.name} ว่าชำระแล้ว`}
                        />
                      </label>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`text-sm font-heading font-semibold break-words ${
                              item.isPaid ? 'line-through text-slate-400' : 'text-slate-900'
                            }`}
                          >
                            {item.name}
                          </span>
                          {item.isCarryOver && item.sourceMonth && (
                            <span
                              className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-heading font-semibold whitespace-nowrap ${
                                item.isPaid
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-amber-100 text-amber-800'
                              }`}
                            >
                              {item.isPaid
                                ? `ค้างจ่าย ${item.sourceMonth} · จ่ายแล้ว`
                                : `ค้างจ่ายจาก ${item.sourceMonth}`}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-heading text-slate-500 mt-0.5 leading-snug">
                          {item.category}
                          {subCat ? ` · ${subCat}` : ''}
                          {item.note && item.note !== '-' ? ` · ${item.note}` : ''}
                        </div>
                        <div className="mt-1">
                          <InlineDateBadge
                            value={item.expenseDate}
                            onCommit={
                              onQuickUpdateExpenseDate
                                ? (nextDate) =>
                                    onQuickUpdateExpenseDate(
                                      item.id,
                                      nextDate,
                                      item.sourceMonth
                                    )
                                : undefined
                            }
                          />
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0">
                      <InlineAmountInput
                        value={item.amount}
                        isPaid={item.isPaid}
                        onCommit={(nextAmt) =>
                          onQuickUpdateExpenseAmount(
                            item.id,
                            nextAmt,
                            item.sourceMonth
                          )
                        }
                      />
                    </div>
                  </div>

                  <div className="mt-2.5 pt-2 border-t border-slate-100/90 flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onTogglePaid(item.id, item.sourceMonth)}
                      className={`text-xs font-heading font-medium px-2.5 py-1.5 rounded-md transition ${
                        item.isPaid
                          ? 'text-[#0F766E] bg-emerald-100/60'
                          : 'text-slate-600 bg-slate-100'
                      }`}
                    >
                      {item.isPaid ? '✓ ชำระแล้ว' : 'ยังไม่ชำระ'}
                    </button>

                    <div className="flex items-center gap-1.5 ml-auto">
                      {isFuel && (
                        <button
                          type="button"
                          onClick={() =>
                            onTransferFuelToBlueCard(item.id, item.sourceMonth)
                          }
                          className="inline-flex items-center text-xs font-heading font-semibold text-[#006A63] bg-[#E6F3F2] hover:bg-[#d3ebe9] px-2.5 py-1.5 rounded-md whitespace-nowrap transition"
                        >
                          ตัดเข้าบรูการ์ด
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onEditExpense(item)}
                        className="inline-flex items-center gap-1 text-xs font-heading font-medium text-slate-600 hover:text-[#006A63] bg-slate-50 border border-slate-200 px-2.5 py-1.5 rounded-md transition"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>แก้ไข</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onRequestDeleteExpense(
                            item.id,
                            item.name,
                            item.sourceMonth
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs font-heading font-medium text-rose-600 bg-rose-50/60 border border-rose-200/70 px-2.5 py-1.5 rounded-md transition"
                        aria-label={`ลบ ${item.name}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Expense Table */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-[#006A63] text-white text-xs font-heading">
                <th className="py-3 px-3 rounded-tl-lg w-16 text-center">จ่ายแล้ว</th>
                <th className="py-3 px-3">รายการค่าใช้จ่าย</th>
                <th className="py-3 px-3">หมวดหมู่ (40-30-20-10)</th>
                <th className="py-3 px-3">วันที่ / หมายเหตุ</th>
                <th className="py-3 px-3 text-right">จำนวนเงิน (บาท)</th>
                <th className="py-3 px-3 rounded-tr-lg text-center w-24">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {filteredExps.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    ไม่พบรายการที่ตรงกับเงื่อนไข
                  </td>
                </tr>
              ) : (
                filteredExps.map((item) => (
                  <tr
                    key={item.carryOverKey || `${item.id}::${item.sourceMonth || m}`}
                    className={`transition ${
                      item.isPaid
                        ? 'bg-emerald-50/40'
                        : item.isCarryOver
                        ? 'bg-amber-50/40 hover:bg-amber-50/70'
                        : 'hover:bg-slate-50'
                    }`}
                  >
                    <td className="py-2.5 px-3 text-center">
                      <input
                        type="checkbox"
                        checked={item.isPaid}
                        onChange={() => onTogglePaid(item.id, item.sourceMonth)}
                        className="w-4 h-4 accent-[#006A63] rounded cursor-pointer"
                        aria-label={`ทำเครื่องหมาย ${item.name} ว่าชำระแล้ว`}
                      />
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`font-medium ${
                            item.isPaid ? 'line-through text-slate-400' : 'text-slate-900'
                          }`}
                        >
                          {item.name}
                        </span>
                        {item.isCarryOver && item.sourceMonth && (
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-heading font-semibold whitespace-nowrap ${
                              item.isPaid
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {item.isPaid
                              ? `ค้างจ่ายจาก ${item.sourceMonth} · ชำระแล้ว`
                              : `ค้างจ่ายจาก ${item.sourceMonth}`}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-xs text-slate-600 font-heading">
                      <span>{item.category}</span>
                      {resolveEssentialSubcategory(item) && (
                        <span className="text-slate-400">
                          {' '}
                          · {resolveEssentialSubcategory(item)}
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 text-xs">
                      <div className="flex flex-col items-start gap-0.5">
                        <InlineDateBadge
                          value={item.expenseDate}
                          onCommit={
                            onQuickUpdateExpenseDate
                              ? (nextDate) =>
                                  onQuickUpdateExpenseDate(
                                    item.id,
                                    nextDate,
                                    item.sourceMonth
                                  )
                              : undefined
                          }
                        />
                        {item.note && item.note !== '-' && (
                          <span className="text-slate-500">{item.note}</span>
                        )}
                      </div>
                    </td>
                    <td className="py-2 px-3 text-right">
                      <InlineAmountInput
                        value={item.amount}
                        isPaid={item.isPaid}
                        onCommit={(nextAmt) =>
                          onQuickUpdateExpenseAmount(
                            item.id,
                            nextAmt,
                            item.sourceMonth
                          )
                        }
                      />
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      <div className="inline-flex items-center justify-center gap-1">
                        {isFuelExpenseInput(item.name, item.category, item.subCategory) && (
                          <button
                            type="button"
                            onClick={() =>
                              onTransferFuelToBlueCard(item.id, item.sourceMonth)
                            }
                            className="inline-flex items-center text-[11px] font-heading font-semibold text-[#006A63] hover:text-[#004D48] bg-[#E6F3F2] hover:bg-[#d3ebe9] px-2 py-1 rounded-md whitespace-nowrap transition"
                            title="ตัดยอดค่าน้ำมันนี้เข้าบัตรบรูการ์ด (หากบัตรบรูการ์ดเดือนนี้จ่ายแล้วจะยกไปเดือนถัดไป)"
                          >
                            ตัดเข้าบรูการ์ด
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onEditExpense(item)}
                          className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-[#006A63] px-2 py-1 rounded-md hover:bg-[#E6F3F2] transition"
                          aria-label={`แก้ไข ${item.name}`}
                          title="แก้ไขรายการ"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onRequestDeleteExpense(
                              item.id,
                              item.name,
                              item.sourceMonth
                            )
                          }
                          className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-600 px-2 py-1 rounded-md hover:bg-rose-50 transition"
                          aria-label={`ลบ ${item.name}`}
                          title="ลบรายการ"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
