import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  Plus,
  Receipt,
  RotateCcw,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { BudgetState, TargetPercentages } from '../types/budget';
import {
  BUDGET_CATEGORIES,
  DEFAULT_TARGET_PERCENTAGES,
  ESSENTIAL_SUBCATEGORIES,
  computeAllCreditCardMetrics,
  computeDynamicRecoveryRoadmap,
  computeMonthlyCashflowChain,
  computeNextPaydayPlan,
  extractBlueCardFuelAmountForMonth,
  fmt,
  fmtCompact,
  formatThaiShortDate,
  getMonthExpenses,
  getMonthIncome,
  isBlueCardExpenseName,
  resolveEssentialSubcategory,
  resolveTargetPercentages,
} from '../data/defaultBudget';
import { ActualRemainingPlanner } from './ActualRemainingPlanner';

interface DashboardViewProps {
  state: BudgetState;
  onTogglePaid: (expenseId: number, sourceMonth?: string) => void;
  onOpenIncomeModal: () => void;
  onOpenExpenseModal?: () => void;
  onOpenSlipModal?: () => void;
  onSwitchToTransactions: () => void;
  onSwitchToCards?: () => void;
  onUpdateTargetPercentages: (next: TargetPercentages) => void;
  onUpdateManualActualRemaining: (amount: number | null) => void;
  onSelectMonth?: (month: string) => void;
}

type ProportionStatusLevel = 'on-target' | 'warning' | 'off-target';

export const DashboardView: React.FC<DashboardViewProps> = ({
  state,
  onTogglePaid,
  onOpenIncomeModal,
  onOpenExpenseModal,
  onOpenSlipModal,
  onSwitchToTransactions,
  onSwitchToCards,
  onUpdateTargetPercentages,
  onUpdateManualActualRemaining,
  onSelectMonth,
}) => {
  const [proportionBasis, setProportionBasis] = useState<'income' | 'expense'>('income');
  const [isEditingPct, setIsEditingPct] = useState(false);
  const [donutMode, setDonutMode] = useState<'nested' | 'main'>('nested');
  const [analyticsTab, setAnalyticsTab] = useState<'overview' | 'budget' | 'cards'>('overview');
  const [showPaydayPlanner, setShowPaydayPlanner] = useState(false);
  const [showDeepAnalytics, setShowDeepAnalytics] = useState(false);
  const [isCompactViewport, setIsCompactViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 639px)');
    const handleChange = () => setIsCompactViewport(mq.matches);
    handleChange();
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const targets = useMemo(
    () => resolveTargetPercentages(state.targetPercentages),
    [state.targetPercentages]
  );

  const [draftPct, setDraftPct] = useState<Record<keyof TargetPercentages, string>>({
    essential: String(targets.essential),
    debt: String(targets.debt),
    savings: String(targets.savings),
    personal: String(targets.personal),
  });

  useEffect(() => {
    setDraftPct({
      essential: String(targets.essential),
      debt: String(targets.debt),
      savings: String(targets.savings),
      personal: String(targets.personal),
    });
  }, [targets]);

  const targetSum =
    Math.round(
      (targets.essential + targets.debt + targets.savings + targets.personal) * 10
    ) / 10;
  const formulaLabel = `${targets.essential}-${targets.debt}-${targets.savings}-${targets.personal}`;
  const isDefaultFormula =
    targets.essential === DEFAULT_TARGET_PERCENTAGES.essential &&
    targets.debt === DEFAULT_TARGET_PERCENTAGES.debt &&
    targets.savings === DEFAULT_TARGET_PERCENTAGES.savings &&
    targets.personal === DEFAULT_TARGET_PERCENTAGES.personal;

  const handleDraftPctChange = (key: keyof TargetPercentages, raw: string) => {
    setDraftPct((prev) => ({ ...prev, [key]: raw }));
    if (raw.trim() === '') return;
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 100) {
      onUpdateTargetPercentages({
        ...targets,
        [key]: Math.round(parsed * 10) / 10,
      });
    }
  };

  const handleDraftPctBlur = (key: keyof TargetPercentages) => {
    const raw = draftPct[key].trim();
    const parsed = Number(raw);
    if (raw === '' || !Number.isFinite(parsed)) {
      setDraftPct((prev) => ({ ...prev, [key]: String(targets[key]) }));
      return;
    }
    const clamped = Math.min(100, Math.max(0, Math.round(parsed * 10) / 10));
    onUpdateTargetPercentages({ ...targets, [key]: clamped });
    setDraftPct((prev) => ({ ...prev, [key]: String(clamped) }));
  };

  const handleResetPercentages = () => {
    onUpdateTargetPercentages({ ...DEFAULT_TARGET_PERCENTAGES });
  };

  const m = state.activeMonth;
  const incData = useMemo(() => getMonthIncome(state, m), [state, m]);
  const exps = useMemo(
    () => getMonthExpenses(state, m, { includeCarryOver: true }),
    [state, m]
  );

  const carryOverExps = useMemo(
    () => exps.filter((e) => e.isCarryOver),
    [exps]
  );
  const carryOverTotal = useMemo(
    () => carryOverExps.reduce((sum, e) => sum + e.amount, 0),
    [carryOverExps]
  );

  const totalExpense = useMemo(
    () => exps.reduce((sum, e) => sum + e.amount, 0),
    [exps]
  );
  const paidExps = useMemo(() => exps.filter((e) => e.isPaid), [exps]);
  const paidTotal = useMemo(
    () => paidExps.reduce((sum, e) => sum + e.amount, 0),
    [paidExps]
  );
  const unpaidExps = useMemo(() => exps.filter((e) => !e.isPaid), [exps]);
  const unpaidTotal = useMemo(
    () => unpaidExps.reduce((sum, e) => sum + e.amount, 0),
    [unpaidExps]
  );

  const net = incData.total - totalExpense;
  const cashInHandNow = incData.receivedTotal - paidTotal;
  const effectiveRemaining =
    incData.manualActualRemaining !== null
      ? incData.manualActualRemaining
      : net;
  const expPct = incData.total > 0 ? (totalExpense / incData.total) * 100 : 0;

  const paydayPlan = useMemo(() => computeNextPaydayPlan(new Date(), 'auto'), []);
  const dailyPlannerBase =
    incData.manualActualRemaining !== null
      ? incData.manualActualRemaining
      : incData.pendingSalaryTotal > 0
      ? cashInHandNow
      : net;
  const quickDailyAllowance = dailyPlannerBase / paydayPlan.daysUntilPayday;

  const blueCardFuelInMonth = useMemo(() => {
    const bc = exps.find((e) => isBlueCardExpenseName(e.name));
    if (!bc) return 0;
    return extractBlueCardFuelAmountForMonth(bc.note, m);
  }, [exps, m]);

  const cardOverview = useMemo(() => {
    const metrics = computeAllCreditCardMetrics(state);
    const sharedMetrics = metrics.filter((c) => c.isSharedLimit);
    const individualMetrics = metrics.filter((c) => !c.isSharedLimit);

    const sharedLimit = sharedMetrics[0]?.creditLimit || 0;
    const sharedUsed = sharedMetrics[0]?.sharedUsedTotal || 0;
    const sharedAvailable =
      sharedLimit > 0 ? Math.round((sharedLimit - sharedUsed) * 100) / 100 : 0;
    const sharedPct = sharedLimit > 0 ? (sharedUsed / sharedLimit) * 100 : 0;

    const configuredCount = metrics.filter((c) => c.creditLimit > 0).length;
    const totalLimit =
      sharedLimit + individualMetrics.reduce((s, c) => s + c.creditLimit, 0);
    const totalUsed = metrics.reduce((s, c) => s + c.usedAmount, 0);
    const totalAvailable =
      (sharedLimit > 0 ? sharedAvailable : 0) +
      individualMetrics
        .filter((c) => c.creditLimit > 0)
        .reduce((s, c) => s + c.availableLimit, 0);

    const activeInstallmentsCount = metrics.reduce(
      (s, c) => s + c.activeInstallmentsCount,
      0
    );
    const installmentsMonthlyTotal = metrics.reduce(
      (s, c) => s + c.installmentsMonthlyTotal,
      0
    );
    const monthDueTotal = metrics.reduce((s, c) => s + c.activeMonthPayment, 0);
    const alertCards = metrics.filter(
      (c) =>
        c.creditLimit > 0 && (c.utilizationPct >= 75 || c.availableLimit < 0)
    );

    return {
      metrics,
      configuredCount,
      totalLimit,
      totalUsed,
      totalAvailable,
      sharedLimit,
      sharedUsed,
      sharedAvailable,
      sharedPct,
      activeInstallmentsCount,
      installmentsMonthlyTotal,
      monthDueTotal,
      alertCards,
    };
  }, [state]);

  // ค่าใช้จ่ายจำเป็น (40%) · ภาระผ่อนหนี้ (30%) · เงินออม + ลงทุน (20%) · เงินใช้ส่วนตัว (10%)
  const proportionAudit = useMemo(() => {
    const baseAmount =
      proportionBasis === 'income'
        ? incData.total > 0
          ? incData.total
          : totalExpense
        : totalExpense;

    const sumCats = (names: string[]) =>
      exps
        .filter((e) => names.includes(e.category))
        .reduce((s, e) => s + e.amount, 0);

    const essentialAmt = sumCats(['ค่าใช้จ่ายจำเป็น (40%)']);
    const debtAmt = sumCats(['ภาระผ่อนหนี้ (30%)']);
    const savingsAmt = sumCats(['เงินออม + ลงทุน (20%)', 'สร้างความมั่งคั่ง (30%)']);
    const personalAmt = sumCats([
      'เงินใช้ส่วนตัว (10%)',
      'ความต้องการส่วนตัว (20%)',
      'บริจาค / การกุศล (10%)',
    ]);

    const makeItem = (
      key: keyof TargetPercentages,
      name: string,
      subtitle: string,
      targetPct: number,
      actualAmt: number,
      mode: 'max-cap' | 'min-goal'
    ) => {
      const targetRatio = targetPct / 100;
      const targetAmt = baseAmount * targetRatio;
      const actualPct = baseAmount > 0 ? (actualAmt / baseAmount) * 100 : 0;

      let status: ProportionStatusLevel;
      let statusLabel: string;

      if (mode === 'max-cap') {
        if (targetPct === 0) {
          if (actualAmt === 0) {
            status = 'on-target';
            statusLabel = 'ตรงตามสัดส่วน (0%)';
          } else {
            status = 'off-target';
            statusLabel = 'เกินเพดาน 0%';
          }
        } else if (actualPct <= targetPct) {
          status = 'on-target';
          statusLabel = `ตรงตามสัดส่วน (≤ ${targetPct}%)`;
        } else if (actualPct <= targetPct + 6) {
          status = 'warning';
          statusLabel = 'เกินสัดส่วนเล็กน้อย';
        } else {
          status = 'off-target';
          statusLabel = `เกินสัดส่วน ${targetPct}%`;
        }
      } else {
        if (targetPct === 0) {
          status = 'on-target';
          statusLabel = 'ตามเป้าหมาย (0%)';
        } else if (actualPct >= targetPct) {
          status = 'on-target';
          statusLabel = `ถึงเป้าหมาย (≥ ${targetPct}%)`;
        } else if (actualPct >= targetPct * 0.5) {
          status = 'warning';
          statusLabel = `ใกล้เป้าหมาย ${targetPct}%`;
        } else {
          status = 'off-target';
          statusLabel =
            actualAmt === 0
              ? `ยังไม่มีรายการ (เป้า ${targetPct}%)`
              : `ต่ำกว่าเกณฑ์ ${targetPct}%`;
        }
      }

      const diff = mode === 'max-cap' ? targetAmt - actualAmt : actualAmt - targetAmt;

      return {
        key,
        name,
        title: `${name} (${targetPct}%)`,
        subtitle,
        targetPct,
        targetAmt,
        actualAmt,
        actualPct,
        mode,
        status,
        statusLabel,
        diff,
      };
    };

    const items = [
      makeItem(
        'essential',
        'ค่าใช้จ่ายจำเป็น',
        'ค่าใช้จ่ายจำเป็นในชีวิตประจำวัน',
        targets.essential,
        essentialAmt,
        'max-cap'
      ),
      makeItem(
        'debt',
        'ภาระผ่อนหนี้',
        blueCardFuelInMonth > 0
          ? `ผ่อนชำระหนี้และบัตร (รวมค่าน้ำมันบัตรบรูการ์ด ฿${fmtCompact(blueCardFuelInMonth)})`
          : 'ผ่อนชำระหนี้สินและบัตรเครดิต',
        targets.debt,
        debtAmt,
        'max-cap'
      ),
      makeItem(
        'savings',
        'เงินออม + ลงทุน',
        'เงินออม กองทุน และสร้างความมั่งคั่ง',
        targets.savings,
        savingsAmt,
        'min-goal'
      ),
      makeItem(
        'personal',
        'เงินใช้ส่วนตัว',
        'ไลฟ์สไตล์ ของใช้ และความสุขส่วนตัว',
        targets.personal,
        personalAmt,
        'max-cap'
      ),
    ];

    const matchedCount = items.filter((i) => i.status === 'on-target').length;

    return {
      baseAmount,
      items,
      matchedCount,
    };
  }, [exps, incData.total, totalExpense, proportionBasis, targets, blueCardFuelInMonth]);

  // Dynamic Recovery Roadmap built from live cards & debts
  const dynamicRoadmap = useMemo(
    () => computeDynamicRecoveryRoadmap(state),
    [state]
  );

  // Monthly Trend Data for Real-time ComposedChart
  const monthlyTrendData = useMemo(() => {
    const chain = computeMonthlyCashflowChain(state);
    return state.months.map((mon) => {
      const row = chain[mon];
      const inc = row ? row.totalWithRollover : 0;
      const exp = row ? row.totalExpense : 0;
      const effectiveNet = row ? row.effectiveRemaining : inc - exp;
      return {
        month: mon,
        รายรับ: Number(inc.toFixed(2)),
        รายจ่าย: Number(exp.toFixed(2)),
        กระแสเงินสดสุทธิ: Number(effectiveNet.toFixed(2)),
      };
    });
  }, [state]);

  // Monthly Net Summary & Previous-Month Comparison
  const monthlyNetComparison = useMemo(() => {
    const activeIdx = monthlyTrendData.findIndex((d) => d.month === m);
    const curr =
      activeIdx >= 0
        ? monthlyTrendData[activeIdx]
        : {
            month: m,
            รายรับ: incData.total,
            รายจ่าย: totalExpense,
            กระแสเงินสดสุทธิ: effectiveRemaining,
          };
    const prev = activeIdx > 0 ? monthlyTrendData[activeIdx - 1] : null;
    const netDiff = prev ? curr.กระแสเงินสดสุทธิ - prev.กระแสเงินสดสุทธิ : null;
    const incomeDiff = prev ? curr.รายรับ - prev.รายรับ : null;
    const expenseDiff = prev ? curr.รายจ่าย - prev.รายจ่าย : null;
    const netDiffPct =
      prev && Math.abs(prev.กระแสเงินสดสุทธิ) > 0
        ? ((curr.กระแสเงินสดสุทธิ - prev.กระแสเงินสดสุทธิ) /
            Math.abs(prev.กระแสเงินสดสุทธิ)) *
          100
        : null;

    const monthsWithDelta = monthlyTrendData.map((row, idx) => {
      const prevRow = idx > 0 ? monthlyTrendData[idx - 1] : null;
      const momDiff = prevRow
        ? row.กระแสเงินสดสุทธิ - prevRow.กระแสเงินสดสุทธิ
        : null;
      return {
        ...row,
        momDiff,
        isCurrent: row.month === m,
        isPrevious: prev ? row.month === prev.month : false,
      };
    });

    return {
      curr,
      prev,
      netDiff,
      incomeDiff,
      expenseDiff,
      netDiffPct,
      monthsWithDelta,
    };
  }, [monthlyTrendData, m, incData.total, totalExpense, effectiveRemaining]);

  // Dynamic Breakdown Data (synced with custom target percentages)
  const categoryBreakdown = useMemo(() => {
    return BUDGET_CATEGORIES.map((cat) => {
      const customPctNum = targets[cat.key];
      const customTargetRatio = customPctNum / 100;
      const actual = exps
        .filter((e) => {
          if (e.category === cat.name) return true;
          if (
            cat.name === 'เงินออม + ลงทุน (20%)' &&
            e.category === 'สร้างความมั่งคั่ง (30%)'
          ) {
            return true;
          }
          if (
            cat.name === 'เงินใช้ส่วนตัว (10%)' &&
            (e.category === 'ความต้องการส่วนตัว (20%)' ||
              e.category === 'บริจาค / การกุศล (10%)')
          ) {
            return true;
          }
          return false;
        })
        .reduce((s, e) => s + e.amount, 0);
      const targetAmt = incData.total * customTargetRatio;
      const actualPct = incData.total > 0 ? (actual / incData.total) * 100 : 0;
      const diff = cat.isSavings ? actual - targetAmt : targetAmt - actual;
      const isGood = cat.isSavings ? actual >= targetAmt : actual <= targetAmt;
      return {
        ...cat,
        name: `${cat.displayLabel} (${customPctNum}%)`,
        shortName: `${cat.shortPrefix} (${customPctNum}%)`,
        targetPct: customTargetRatio,
        actual: Number(actual.toFixed(2)),
        targetAmt: Number(targetAmt.toFixed(2)),
        actualPct,
        diff,
        isGood,
      };
    });
  }, [exps, incData.total, targets]);

  const essentialSubBreakdown = useMemo(() => {
    const essentialExps = exps.filter((e) => e.category === 'ค่าใช้จ่ายจำเป็น (40%)');
    const essentialTotal = essentialExps.reduce((s, e) => s + e.amount, 0);
    const items = ESSENTIAL_SUBCATEGORIES.map((sc) => {
      const amount = essentialExps
        .filter((e) => resolveEssentialSubcategory(e) === sc.key)
        .reduce((s, e) => s + e.amount, 0);
      return {
        ...sc,
        amount: Number(amount.toFixed(2)),
        shareOfEssential: essentialTotal > 0 ? (amount / essentialTotal) * 100 : 0,
        shareOfTotal: totalExpense > 0 ? (amount / totalExpense) * 100 : 0,
        shareOfIncome: incData.total > 0 ? (amount / incData.total) * 100 : 0,
      };
    });
    return { essentialTotal, items };
  }, [exps, totalExpense, incData.total]);

  const innerPieData = useMemo(() => {
    return categoryBreakdown
      .filter((c) => c.actual > 0)
      .map((c) => ({
        key: c.key,
        name: c.shortName,
        fullName: c.name,
        value: c.actual,
        color: c.color,
        sharePct: totalExpense > 0 ? (c.actual / totalExpense) * 100 : 0,
        isSubcategory: false,
        essentialSharePct: 0,
      }));
  }, [categoryBreakdown, totalExpense]);

  const outerEssentialPieData = useMemo(() => {
    return essentialSubBreakdown.items
      .filter((s) => s.amount > 0)
      .map((s) => ({
        key: s.key,
        name: s.shortLabel,
        fullName: `ค่าใช้จ่ายจำเป็น · ${s.key}`,
        value: s.amount,
        color: s.color,
        sharePct: s.shareOfTotal,
        isSubcategory: true,
        essentialSharePct: s.shareOfEssential,
      }));
  }, [essentialSubBreakdown]);

  const essentialArcEndAngle = useMemo(() => {
    if (totalExpense <= 0 || essentialSubBreakdown.essentialTotal <= 0) return 90;
    const sweep = (essentialSubBreakdown.essentialTotal / totalExpense) * 360;
    return 90 - Math.min(360, sweep);
  }, [totalExpense, essentialSubBreakdown.essentialTotal]);

  const targetVsActualData = useMemo(() => {
    const foodAmt =
      essentialSubBreakdown.items.find((s) => s.key === 'ค่าอาหาร / น้ำ / ขนม')?.amount || 0;
    const fuelAmt =
      essentialSubBreakdown.items.find((s) => s.key === 'ค่าน้ำมัน')?.amount || 0;
    const otherEssAmt =
      essentialSubBreakdown.items.find((s) => s.key === 'จำเป็นอื่นๆ')?.amount || 0;

    return categoryBreakdown.map((c) => {
      if (c.key === 'essential') {
        return {
          name: c.shortName,
          categoryKey: c.key,
          งบเป้าหมาย: c.targetAmt,
          'ค่าอาหาร / น้ำ / ขนม': foodAmt,
          ค่าน้ำมัน: fuelAmt,
          จำเป็นอื่นๆ: otherEssAmt,
          ใช้จริงหมวดอื่น: 0,
          รวมใช้จริง: c.actual,
        };
      }
      return {
        name: c.shortName,
        categoryKey: c.key,
        งบเป้าหมาย: c.targetAmt,
        'ค่าอาหาร / น้ำ / ขนม': 0,
        ค่าน้ำมัน: 0,
        จำเป็นอื่นๆ: 0,
        ใช้จริงหมวดอื่น: c.actual,
        รวมใช้จริง: c.actual,
      };
    });
  }, [categoryBreakdown, essentialSubBreakdown]);

  const statusStyles = {
    'on-target': {
      bar: 'bg-emerald-600',
      tint: 'bg-emerald-50/70',
      text: 'text-emerald-700',
      dot: 'bg-emerald-600',
      Icon: CheckCircle2,
    },
    warning: {
      bar: 'bg-amber-500',
      tint: 'bg-amber-50/70',
      text: 'text-amber-700',
      dot: 'bg-amber-500',
      Icon: AlertTriangle,
    },
    'off-target': {
      bar: 'bg-rose-600',
      tint: 'bg-rose-50/70',
      text: 'text-rose-700',
      dot: 'bg-rose-600',
      Icon: AlertCircle,
    },
  };

  return (
    <section className="space-y-4 sm:space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5 sm:gap-4">
        {/* Total Income */}
        <div className="bg-white rounded-xl p-3.5 sm:p-5 border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] sm:text-xs font-heading font-medium text-slate-500 truncate">
              {incData.pendingSalaryTotal > 0
                ? `รายรับเข้าแล้ว · ${m}`
                : incData.deductionsTotal > 0
                ? `รายรับสุทธิ · ${m}`
                : `รายรับรวม · ${m}`}
            </span>
            <button
              type="button"
              onClick={onOpenIncomeModal}
              className="text-[11px] sm:text-xs text-[#006A63] hover:underline font-heading font-medium whitespace-nowrap shrink-0"
            >
              + แก้ไข
            </button>
          </div>
          <div className="text-lg sm:text-2xl xl:text-3xl font-num font-bold text-slate-900 mt-1.5 sm:mt-2">
            ฿{fmt(incData.pendingSalaryTotal > 0 ? incData.receivedTotal : incData.total)}
          </div>
          <div
            className="text-[11px] sm:text-xs text-slate-500 mt-1.5 sm:mt-2 line-clamp-2 sm:truncate"
            title={`เข้าแล้วตอนนี้: ฿${fmtCompact(incData.receivedTotal)} · รอเงินเดือนเข้า: ฿${fmtCompact(incData.pendingSalaryTotal)} · แผนทั้งเดือน: ฿${fmtCompact(incData.total)}${incData.rolloverFromPrevMonth > 0 ? ` (รวมยกมาจาก ${incData.rolloverSourceMonth}: +฿${fmtCompact(incData.rolloverFromPrevMonth)})` : ''} · รอบ 14: ฿${fmtCompact(incData.salaryNet14)} · รอบ 29: ฿${fmtCompact(incData.salaryNet29)}`}
          >
            {incData.pendingSalaryTotal > 0 ? (
              <span>
                <span className="text-amber-700 font-medium">
                  รอเข้า 14/29 อีก ฿{fmtCompact(incData.pendingSalaryTotal)}
                </span>
                {' · '}
                ทั้งเดือน ฿{fmtCompact(incData.total)}
              </span>
            ) : incData.rolloverFromPrevMonth > 0 && incData.rolloverSourceMonth ? (
              <span className="text-[#006A63] font-medium">
                รับใหม่ ฿{fmtCompact(incData.newIncomeTotal)} + ยกมาจาก {incData.rolloverSourceMonth} ฿{fmtCompact(incData.rolloverFromPrevMonth)}
              </span>
            ) : incData.salary29 > 0 ? (
              `14 สุทธิ: ฿${fmtCompact(incData.salaryNet14)} · 29 สุทธิ: ฿${fmtCompact(incData.salaryNet29)}`
            ) : incData.effectiveProvidentFund > 0 ? (
              `รอบ 14 สุทธิ ฿${fmtCompact(incData.salaryNet14)}${incData.socialSecurity > 0 ? ' · รอเงินรอบ 29 เข้าก่อนหัก ปกส.' : ` (หัก PVD -฿${fmtCompact(incData.effectiveProvidentFund)})`}`
            ) : incData.socialSecurity > 0 ? (
              `เงินเดือน ฿${fmtCompact(incData.salary)} · รอเงินรอบ 29 เข้าก่อนหัก ปกส.`
            ) : (
              `เงินเดือน ฿${fmtCompact(incData.salary)} · เสริม/อื่นๆ ฿${fmtCompact(incData.side + incData.extrasTotal)}`
            )}
          </div>
        </div>

        {/* Total Expense */}
        <div className="bg-white rounded-xl p-3.5 sm:p-5 border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] sm:text-xs font-heading font-medium text-slate-500 truncate">
              รายจ่ายรวม · {m}
            </span>
            <span
              className={`inline-flex items-center gap-0.5 text-[11px] sm:text-xs font-heading font-semibold shrink-0 ${
                expPct > 100 ? 'text-orange-700' : 'text-[#0F766E]'
              }`}
            >
              {expPct > 100 ? (
                <AlertTriangle className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              ) : (
                <CheckCircle2 className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
              )}
              {expPct.toFixed(0)}%
            </span>
          </div>
          <div className="text-lg sm:text-2xl xl:text-3xl font-num font-bold text-slate-900 mt-1.5 sm:mt-2">
            ฿{fmt(totalExpense)}
          </div>
          <div className="text-[11px] sm:text-xs text-slate-500 mt-1.5 sm:mt-2 line-clamp-2">
            {carryOverTotal > 0 ? (
              <span className="text-amber-700 font-medium">
                รวมค้างจ่ายยกมา ฿{fmt(carryOverTotal)} ({carryOverExps.length} รายการ)
              </span>
            ) : (
              <span>สัดส่วนเทียบรายรับเดือนนี้</span>
            )}
          </div>
        </div>

        {/* Actual Monthly Remaining Cash */}
        {(() => {
          const isPendingDisplay =
            incData.pendingSalaryTotal > 0 && incData.manualActualRemaining === null;
          const cardValue = isPendingDisplay ? cashInHandNow : effectiveRemaining;
          return (
            <div
              className={`rounded-xl p-3.5 sm:p-5 border flex flex-col justify-between ${
                cardValue < 0
                  ? 'bg-orange-50/50 border-orange-300'
                  : 'bg-[#E6F3F2]/55 border-[#006A63]/35'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span
                  className={`text-[11px] sm:text-xs font-heading font-semibold truncate ${
                    cardValue < 0 ? 'text-orange-800' : 'text-[#006A63]'
                  }`}
                >
                  {isPendingDisplay ? `ในมือตอนนี้ · ${m}` : `เหลือใช้จริง · ${m}`}
                </span>
                <span
                  className={`inline-flex items-center gap-0.5 text-[11px] sm:text-xs font-heading font-semibold shrink-0 ${
                    cardValue < 0 ? 'text-orange-700' : 'text-[#0F766E]'
                  }`}
                >
                  {cardValue < 0 ? (
                    <>
                      <TrendingDown className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      <span>ติดลบ</span>
                    </>
                  ) : (
                    <>
                      <TrendingUp className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                      <span>เหลือ</span>
                    </>
                  )}
                </span>
              </div>
              <div
                className={`text-lg sm:text-2xl xl:text-3xl font-num font-bold mt-1.5 sm:mt-2 ${
                  cardValue < 0 ? 'text-orange-700' : 'text-[#0F766E]'
                }`}
              >
                {cardValue < 0 ? '-฿' : cardValue > 0 ? '+฿' : '฿'}
                {fmt(Math.abs(cardValue))}
              </div>
              <div className="text-[11px] sm:text-xs font-num text-slate-500 mt-1.5 sm:mt-2 line-clamp-2">
                {incData.manualActualRemaining !== null
                  ? `ระบุยอดเอง · ในระบบจบเดือน ฿${fmt(net)}`
                  : isPendingDisplay
                  ? `คาดการณ์จบเดือน (รวมรอบที่รอ): ${net < 0 ? '-฿' : '+฿'}${fmt(Math.abs(net))}`
                  : `ในมือตอนนี้: ${cashInHandNow < 0 ? '-฿' : '฿'}${fmt(Math.abs(cashInHandNow))}`}
              </div>
            </div>
          );
        })()}

        {/* Payment Checklist Status */}
        <div className="bg-white rounded-xl p-3.5 sm:p-5 border border-slate-200 flex flex-col justify-between">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] sm:text-xs font-heading font-medium text-slate-500 truncate">
              สถานะชำระบิล
            </span>
            <button
              type="button"
              onClick={onSwitchToTransactions}
              className="inline-flex items-center gap-0.5 text-[11px] sm:text-xs text-[#006A63] hover:underline font-heading font-medium whitespace-nowrap shrink-0"
            >
              <span>ดูทั้งหมด</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="text-lg sm:text-2xl xl:text-3xl font-num font-bold text-[#006A63] mt-1.5 sm:mt-2">
            {paidExps.length} / {exps.length}
          </div>
          <div className="text-[11px] sm:text-xs text-slate-500 mt-1.5 sm:mt-2 truncate">
            รอชำระอีก ฿{fmt(unpaidTotal)}
          </div>
        </div>
      </div>

      {/* Compact Daily Allowance & Optional Payday Calculator Bar */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="px-4 py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <Wallet className="w-4 h-4 text-[#006A63] shrink-0" />
            <div className="text-xs sm:text-sm font-heading text-slate-700 leading-snug">
              <span>ใช้ได้เฉลี่ย</span>{' '}
              <strong
                className={`font-num text-sm sm:text-base font-bold ${
                  quickDailyAllowance < 0 ? 'text-orange-700' : 'text-[#006A63]'
                }`}
              >
                {quickDailyAllowance < 0 ? '-฿' : '฿'}
                {fmt(Math.abs(quickDailyAllowance))}/วัน
              </strong>{' '}
              <span className="text-slate-500 font-num">
                · อีก {paydayPlan.daysUntilPayday} วันถึงรอบ {paydayPlan.targetDateLabel}
              </span>
              {incData.manualActualRemaining !== null && (
                <span className="text-[#006A63] font-medium"> · ระบุยอดในมือเองแล้ว</span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowPaydayPlanner((v) => !v)}
            className="inline-flex items-center justify-center sm:justify-end gap-1.5 px-3 py-1.5 min-h-[36px] sm:min-h-0 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-heading font-semibold text-slate-700 whitespace-nowrap transition shrink-0"
          >
            <span>{showPaydayPlanner ? 'ซ่อนตัวคำนวณ' : 'ระบุเงินในมือ / คำนวณรายวัน'}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform ${
                showPaydayPlanner ? 'rotate-180' : ''
              }`}
            />
          </button>
        </div>

        {showPaydayPlanner && (
          <div className="border-t border-slate-100 p-3 sm:p-4 bg-slate-50/40">
            <ActualRemainingPlanner
              month={m}
              calculatedNet={net}
              calculatedCashInHand={cashInHandNow}
              pendingSalaryTotal={incData.pendingSalaryTotal}
              unpaidTotal={unpaidTotal}
              manualActualRemaining={incData.manualActualRemaining}
              rolloverFromPrevMonth={incData.rolloverFromPrevMonth}
              rolloverSourceMonth={incData.rolloverSourceMonth}
              onUpdateManualActualRemaining={onUpdateManualActualRemaining}
            />
          </div>
        )}
      </div>

      {/* Focus Row: Unpaid Bills Checklist (first on mobile) + Concise Budget Proportions */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-start">
        {/* Unpaid Bills Quick Checklist (Primary Daily Task) */}
        <div className="lg:col-span-6 bg-white rounded-xl p-4 sm:p-5 border border-slate-200">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-base font-heading font-bold text-slate-900">
                บิลที่รอชำระ · {m}
              </h2>
              <p className="text-xs text-slate-500">
                {unpaidExps.length > 0
                  ? `ค้างจ่าย ${unpaidExps.length} รายการ (รวม ฿${fmt(unpaidTotal)}) · ติ๊กเพื่อบันทึกจ่ายแล้ว`
                  : 'ชำระครบทุกรายการในเดือนนี้แล้ว'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {onOpenSlipModal && (
                <button
                  type="button"
                  onClick={onOpenSlipModal}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] sm:min-h-0 rounded-lg border border-[#006A63]/35 bg-[#E6F3F2] hover:bg-[#d5ecea] text-[#004D48] text-xs font-heading font-semibold whitespace-nowrap transition"
                >
                  <Receipt className="w-3.5 h-3.5 shrink-0" />
                  <span>สแกนสลิป</span>
                </button>
              )}
              {onOpenExpenseModal && (
                <button
                  type="button"
                  onClick={onOpenExpenseModal}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] sm:min-h-0 rounded-lg bg-[#006A63] hover:bg-[#004D48] text-white text-xs font-heading font-semibold whitespace-nowrap transition"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>จดรายจ่าย</span>
                </button>
              )}
            </div>
          </div>

          {unpaidExps.length === 0 ? (
            <div className="text-center py-8 text-sm text-[#0F766E] bg-[#CCFBF1]/40 rounded-lg font-heading">
              ชำระครบทุกรายการในเดือนนี้แล้ว
            </div>
          ) : (
            <div className="divide-y divide-slate-100 max-h-[340px] overflow-y-auto pr-1">
              {unpaidExps.map((item) => (
                <label
                  key={item.carryOverKey || `${item.id}::${item.sourceMonth || m}`}
                  className={`flex items-center justify-between py-2.5 min-h-[44px] px-2 hover:bg-slate-50 rounded-lg cursor-pointer transition gap-3 ${
                    item.isCarryOver ? 'bg-amber-50/45' : ''
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={false}
                      onChange={() => onTogglePaid(item.id, item.sourceMonth)}
                      className="w-5 h-5 sm:w-4 sm:h-4 accent-[#006A63] rounded cursor-pointer shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-sm font-medium text-slate-800 truncate">
                          {item.name}
                        </span>
                        {item.isCarryOver && item.sourceMonth && (
                          <span className="text-[11px] font-heading font-semibold text-amber-800 whitespace-nowrap">
                            · ค้างจาก {item.sourceMonth}
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 truncate">
                        {item.expenseDate
                          ? `${formatThaiShortDate(item.expenseDate)} · `
                          : ''}
                        {item.note !== '-' ? `${item.note} · ` : ''}
                        {item.category}
                      </div>
                    </div>
                  </div>
                  <span className="font-num font-semibold text-sm text-slate-900 shrink-0">
                    ฿{fmt(item.amount)}
                  </span>
                </label>
              ))}
            </div>
          )}

          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between">
            <span className="text-xs text-slate-500 font-heading">
              จ่ายแล้ว {paidExps.length} จาก {exps.length} รายการ
            </span>
            <button
              type="button"
              onClick={onSwitchToTransactions}
              className="inline-flex items-center gap-1 text-xs font-heading font-semibold text-[#006A63] hover:underline whitespace-nowrap py-1"
            >
              <span>จัดการทั้งหมด</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Proportion Audit Strip (Compact) */}
        <div className="lg:col-span-6 bg-white rounded-xl p-4 sm:p-5 border border-slate-200 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-heading font-bold text-slate-900">
                สัดส่วน {formulaLabel} · {m}
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                ตรงเกณฑ์ {proportionAudit.matchedCount}/4 หมวด · เทียบ{proportionBasis === 'income' ? 'แผนรายรับ' : 'รายจ่าย'} ฿
                {fmtCompact(proportionAudit.baseAmount)}
              </p>
            </div>

            <div className="flex items-center gap-1.5">
              <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setProportionBasis('income')}
                  className={`px-2 py-1 text-[11px] font-heading font-medium rounded-md whitespace-nowrap transition ${
                    proportionBasis === 'income'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  รายรับ
                </button>
                <button
                  type="button"
                  onClick={() => setProportionBasis('expense')}
                  className={`px-2 py-1 text-[11px] font-heading font-medium rounded-md whitespace-nowrap transition ${
                    proportionBasis === 'expense'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  รายจ่าย
                </button>
              </div>

              <button
                type="button"
                onClick={() => setIsEditingPct((prev) => !prev)}
                className={`inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-[11px] font-heading font-semibold rounded-lg border whitespace-nowrap transition ${
                  isEditingPct
                    ? 'bg-[#006A63] text-white border-[#006A63]'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>{isEditingPct ? 'ซ่อน %' : 'ปรับ %'}</span>
              </button>
            </div>
          </div>

          {/* Inline Target Percentage Customizer */}
          {isEditingPct && (
            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span
                  className={`inline-flex items-center gap-1 text-xs font-num font-semibold ${
                    targetSum === 100 ? 'text-[#0F766E]' : 'text-amber-700'
                  }`}
                >
                  {targetSum === 100 ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  )}
                  <span>
                    รวม {targetSum}%{targetSum !== 100 ? ' (ควรรวม 100%)' : ''}
                  </span>
                </span>

                {!isDefaultFormula && (
                  <button
                    type="button"
                    onClick={handleResetPercentages}
                    className="inline-flex items-center gap-1 text-xs font-heading font-medium text-[#006A63] hover:underline whitespace-nowrap"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>รีเซ็ต 40-30-20-10</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {proportionAudit.items.map((item) => (
                  <label
                    key={item.key}
                    className="block bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 focus-within:border-[#006A63] transition"
                  >
                    <span className="block text-[11px] font-heading font-semibold text-slate-700 mb-1 truncate">
                      {item.title}
                    </span>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        inputMode="decimal"
                        min="0"
                        max="100"
                        step="1"
                        value={draftPct[item.key]}
                        onChange={(e) => handleDraftPctChange(item.key, e.target.value)}
                        onBlur={() => handleDraftPctBlur(item.key)}
                        className="w-full min-h-[38px] sm:min-h-0 bg-white border border-slate-300 rounded-md px-2 py-1 text-sm font-num font-bold text-slate-900 focus:outline-none focus:border-[#006A63]"
                      />
                      <span className="text-xs font-num font-semibold text-slate-500 shrink-0">
                        %
                      </span>
                    </div>
                  </label>
                ))}
              </div>
            </div>
          )}

          {/* Clean 4-Category Progress List */}
          <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
            {proportionAudit.items.map((item) => {
              const st = statusStyles[item.status];
              const fillWidth = Math.min(
                100,
                item.targetPct > 0
                  ? (item.actualPct / item.targetPct) * 100
                  : item.actualAmt > 0
                  ? 100
                  : 0
              );

              return (
                <div key={item.key} className="p-3 bg-white space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-heading font-semibold text-slate-900">
                      {item.title}
                    </span>
                    <div className="flex items-center gap-2 font-num shrink-0">
                      <span className="font-semibold text-slate-800">
                        ฿{fmtCompact(item.actualAmt)}
                      </span>
                      <span className={`font-bold ${st.text}`}>
                        {item.actualPct.toFixed(0)}% / {item.targetPct}%
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${st.bar} rounded-full transition-all duration-300`}
                      style={{ width: `${fillWidth}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Collapsible Deep Analytics (Hidden by default so daily overview stays clean) */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <button
          type="button"
          onClick={() => setShowDeepAnalytics((v) => !v)}
          className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 transition"
        >
          <div>
            <div className="text-sm sm:text-base font-heading font-bold text-slate-900">
              กราฟและรายงานวิเคราะห์เพิ่มเติม
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              เปรียบเทียบรายเดือน · เจาะลึก {formulaLabel} &amp; แผนฟื้นฟู · ภาพรวมบัตรเครดิต
            </div>
          </div>
          <span className="inline-flex items-center gap-1 text-xs font-heading font-semibold text-[#006A63] whitespace-nowrap shrink-0">
            <span>{showDeepAnalytics ? 'ซ่อนรายงาน' : 'เปิดดูรายงาน'}</span>
            <ChevronDown
              className={`w-4 h-4 transition-transform ${
                showDeepAnalytics ? 'rotate-180' : ''
              }`}
            />
          </span>
        </button>

        {showDeepAnalytics && (
          <div className="p-4 sm:p-5 border-t border-slate-200 bg-slate-50/40 space-y-4">
            <div className="flex sm:inline-flex items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl w-full sm:w-auto overflow-x-auto">
              <button
                type="button"
                onClick={() => setAnalyticsTab('overview')}
                className={`px-3.5 py-2 sm:py-1.5 text-xs font-heading font-semibold rounded-lg whitespace-nowrap transition ${
                  analyticsTab === 'overview'
                    ? 'bg-[#006A63] text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                เปรียบเทียบรายเดือน &amp; กราฟ
              </button>
              <button
                type="button"
                onClick={() => setAnalyticsTab('budget')}
                className={`px-3.5 py-2 sm:py-1.5 text-xs font-heading font-semibold rounded-lg whitespace-nowrap transition ${
                  analyticsTab === 'budget'
                    ? 'bg-[#006A63] text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                เจาะลึก {formulaLabel} &amp; แผนฟื้นฟู
              </button>
              <button
                type="button"
                onClick={() => setAnalyticsTab('cards')}
                className={`px-3.5 py-2 sm:py-1.5 text-xs font-heading font-semibold rounded-lg whitespace-nowrap transition ${
                  analyticsTab === 'cards'
                    ? 'bg-[#006A63] text-white'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                ภาพรวมบัตรเครดิต ({cardOverview.metrics.length} ใบ)
              </button>
            </div>

        {/* Analytics Tab 1: Monthly Net Comparison & Trend Chart */}
        {analyticsTab === 'overview' && (
          <div className="space-y-4 sm:space-y-6">
            <div className="bg-white rounded-xl p-4 sm:p-6 border border-slate-200 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h3 className="text-base font-heading font-bold text-slate-900">
                    สรุปเงินเหลือใช้จริงรายเดือนและเปรียบเทียบเดือนก่อนหน้า
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {monthlyNetComparison.prev
                      ? `เปรียบเทียบเงินเหลือใช้จริง (รายรับรวมหักค่าใช้จ่าย) เดือน ${monthlyNetComparison.curr.month} กับ ${monthlyNetComparison.prev.month}`
                      : `เงินเหลือใช้จริง (รายรับรวมหักค่าใช้จ่าย) เดือน ${monthlyNetComparison.curr.month} และภาพรวมทุกเดือนในแผน`}
                  </p>
                </div>
                {monthlyNetComparison.prev && monthlyNetComparison.netDiff !== null && (
                  <div
                    className={`inline-flex items-center gap-1.5 text-xs font-heading font-semibold self-start sm:self-auto ${
                      monthlyNetComparison.netDiff > 0
                        ? 'text-[#0F766E]'
                        : monthlyNetComparison.netDiff < 0
                        ? 'text-orange-700'
                        : 'text-slate-600'
                    }`}
                  >
                    {monthlyNetComparison.netDiff > 0 ? (
                      <TrendingUp className="w-4 h-4 shrink-0" />
                    ) : monthlyNetComparison.netDiff < 0 ? (
                      <TrendingDown className="w-4 h-4 shrink-0" />
                    ) : null}
                    <span>
                      {monthlyNetComparison.netDiff > 0
                        ? `เดือนนี้เหลือใช้จริงเพิ่มขึ้น +฿${fmt(monthlyNetComparison.netDiff)}`
                        : monthlyNetComparison.netDiff < 0
                        ? `เดือนนี้เหลือใช้จริงลดลง -฿${fmt(Math.abs(monthlyNetComparison.netDiff))}`
                        : 'เงินเหลือใช้จริงเท่ากับเดือนก่อนหน้า'}
                    </span>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                <div className="p-4 bg-[#E6F3F2]/40">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-heading font-semibold text-[#006A63]">
                      เงินเหลือใช้จริง · {monthlyNetComparison.curr.month}
                    </span>
                    <span className="text-[11px] font-heading text-slate-500">
                      รายรับ − รายจ่าย
                    </span>
                  </div>
                  <div
                    className={`text-2xl font-num font-bold mt-1.5 ${
                      monthlyNetComparison.curr.กระแสเงินสดสุทธิ < 0
                        ? 'text-orange-700'
                        : 'text-[#006A63]'
                    }`}
                  >
                    {monthlyNetComparison.curr.กระแสเงินสดสุทธิ < 0 ? '-฿' : '+฿'}
                    {fmt(Math.abs(monthlyNetComparison.curr.กระแสเงินสดสุทธิ))}
                  </div>
                  <div className="mt-2 pt-2 border-t border-slate-200/70 flex items-center justify-between text-xs font-num text-slate-600 gap-2">
                    <span>รับ ฿{fmtCompact(monthlyNetComparison.curr.รายรับ)}</span>
                    <span>จ่าย ฿{fmtCompact(monthlyNetComparison.curr.รายจ่าย)}</span>
                  </div>
                  <div className="mt-1 text-[11px] font-num text-slate-500">
                    คงเหลือในมือ (หักที่จ่ายแล้ว): {cashInHandNow < 0 ? '-฿' : '฿'}
                    {fmt(Math.abs(cashInHandNow))}
                  </div>
                </div>

                <div className="p-4 bg-slate-50/70">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-heading font-semibold text-slate-700">
                      เดือนก่อนหน้า · {monthlyNetComparison.prev?.month || 'ไม่มีข้อมูล'}
                    </span>
                    {monthlyNetComparison.prev && onSelectMonth && (
                      <button
                        type="button"
                        onClick={() => onSelectMonth(monthlyNetComparison.prev!.month)}
                        className="text-[11px] font-heading text-[#006A63] hover:underline whitespace-nowrap"
                      >
                        เปิดดูเดือนนี้
                      </button>
                    )}
                  </div>
                  {monthlyNetComparison.prev ? (
                    <>
                      <div
                        className={`text-2xl font-num font-bold mt-1.5 ${
                          monthlyNetComparison.prev.กระแสเงินสดสุทธิ < 0
                            ? 'text-orange-700'
                            : 'text-slate-900'
                        }`}
                      >
                        {monthlyNetComparison.prev.กระแสเงินสดสุทธิ < 0 ? '-฿' : '+฿'}
                        {fmt(Math.abs(monthlyNetComparison.prev.กระแสเงินสดสุทธิ))}
                      </div>
                      <div className="mt-2 pt-2 border-t border-slate-200/70 flex items-center justify-between text-xs font-num text-slate-600 gap-2">
                        <span>รับ ฿{fmtCompact(monthlyNetComparison.prev.รายรับ)}</span>
                        <span>จ่าย ฿{fmtCompact(monthlyNetComparison.prev.รายจ่าย)}</span>
                      </div>
                    </>
                  ) : (
                    <div className="mt-2 text-xs text-slate-500 leading-relaxed">
                      เดือนนี้เป็นเดือนแรกในแผนการเงิน ลองเลือกเดือนถัดไปเพื่อดูการเปรียบเทียบกับเดือนก่อนหน้า
                    </div>
                  )}
                </div>

                <div className="p-4 bg-white">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-heading font-semibold text-slate-700">
                      ส่วนต่างเทียบเดือนก่อนหน้า
                    </span>
                    {monthlyNetComparison.netDiffPct !== null && (
                      <span
                        className={`text-xs font-num font-semibold ${
                          monthlyNetComparison.netDiff !== null &&
                          monthlyNetComparison.netDiff >= 0
                            ? 'text-[#0F766E]'
                            : 'text-orange-700'
                        }`}
                      >
                        {monthlyNetComparison.netDiffPct >= 0 ? '+' : ''}
                        {monthlyNetComparison.netDiffPct.toFixed(1)}%
                      </span>
                    )}
                  </div>
                  {monthlyNetComparison.prev && monthlyNetComparison.netDiff !== null ? (
                    <>
                      <div
                        className={`text-2xl font-num font-bold mt-1.5 ${
                          monthlyNetComparison.netDiff < 0
                            ? 'text-orange-700'
                            : monthlyNetComparison.netDiff > 0
                            ? 'text-[#0F766E]'
                            : 'text-slate-700'
                        }`}
                      >
                        {monthlyNetComparison.netDiff > 0
                          ? '+฿'
                          : monthlyNetComparison.netDiff < 0
                          ? '-฿'
                          : '฿'}
                        {fmt(Math.abs(monthlyNetComparison.netDiff))}
                      </div>
                      <div className="mt-2 pt-2 border-t border-slate-200/70 flex items-center justify-between text-xs font-num text-slate-600 gap-2">
                        <span>
                          รับ{' '}
                          {(monthlyNetComparison.incomeDiff || 0) >= 0 ? '+฿' : '-฿'}
                          {fmtCompact(Math.abs(monthlyNetComparison.incomeDiff || 0))}
                        </span>
                        <span>
                          จ่าย{' '}
                          {(monthlyNetComparison.expenseDiff || 0) >= 0 ? '+฿' : '-฿'}
                          {fmtCompact(Math.abs(monthlyNetComparison.expenseDiff || 0))}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="mt-2 text-xs text-slate-400">
                      ยังไม่มีฐานข้อมูลเดือนก่อนหน้าสำหรับคำนวณส่วนต่าง
                    </div>
                  )}
                </div>
              </div>

              {/* All Months Net Breakdown Strip */}
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-heading font-semibold text-slate-700">
                    สรุปยอดสุทธิของแต่ละเดือน (คลิกเดือนเพื่อสลับดู)
                  </span>
                  <span className="font-num text-slate-500">
                    ทั้งหมด {monthlyNetComparison.monthsWithDelta.length} เดือน
                  </span>
                </div>
                <div className="overflow-x-auto border border-slate-200 rounded-lg">
                  <div className="flex divide-x divide-slate-200 min-w-max">
                    {monthlyNetComparison.monthsWithDelta.map((row) => (
                      <button
                        key={row.month}
                        type="button"
                        onClick={() => onSelectMonth?.(row.month)}
                        className={`min-w-[148px] flex-1 p-3 text-left transition ${
                          row.isCurrent
                            ? 'bg-[#E6F3F2]/75'
                            : row.isPrevious
                            ? 'bg-slate-50/90 hover:bg-slate-100/80'
                            : 'bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`text-xs font-heading font-semibold ${
                              row.isCurrent ? 'text-[#006A63]' : 'text-slate-800'
                            }`}
                          >
                            {row.month}
                          </span>
                          {row.isCurrent ? (
                            <span className="text-[10px] font-heading font-semibold text-[#006A63]">
                              ปัจจุบัน
                            </span>
                          ) : row.isPrevious ? (
                            <span className="text-[10px] font-heading font-medium text-slate-500">
                              ก่อนหน้า
                            </span>
                          ) : null}
                        </div>
                        <div
                          className={`text-base font-num font-bold mt-1 ${
                            row.กระแสเงินสดสุทธิ < 0 ? 'text-orange-700' : 'text-slate-900'
                          }`}
                        >
                          {row.กระแสเงินสดสุทธิ < 0 ? '-฿' : '+฿'}
                          {fmtCompact(Math.abs(row.กระแสเงินสดสุทธิ))}
                        </div>
                        <div className="text-[11px] font-num text-slate-500 mt-1">
                          รับ {fmtCompact(row.รายรับ)} · จ่าย {fmtCompact(row.รายจ่าย)}
                        </div>
                        {row.momDiff !== null && (
                          <div
                            className={`text-[11px] font-num mt-0.5 ${
                              row.momDiff > 0
                                ? 'text-[#0F766E]'
                                : row.momDiff < 0
                                ? 'text-orange-700'
                                : 'text-slate-400'
                            }`}
                          >
                            {row.momDiff > 0
                              ? `▲ +฿${fmtCompact(row.momDiff)}`
                              : row.momDiff < 0
                              ? `▼ -฿${fmtCompact(Math.abs(row.momDiff))}`
                              : '• เท่าเดิม'}
                          </div>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Monthly Income vs Expense & Net Cashflow Chart */}
            <div className="bg-white rounded-xl p-4 sm:p-6 border border-slate-200">
              <div className="mb-3 sm:mb-4">
                <h3 className="text-base font-heading font-bold text-slate-900">
                  กราฟแนวโน้มรายรับ-รายจ่าย และกระแสเงินสดสุทธิ
                </h3>
                <p className="text-xs text-slate-500">
                  อัปเดตอัตโนมัติแบบเรียลไทม์ตามรายการรับ-จ่ายที่คุณบันทึก
                </p>
              </div>
              <div className="h-56 sm:h-72 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={monthlyTrendData}
                    margin={{
                      top: 10,
                      right: isCompactViewport ? 6 : 12,
                      left: isCompactViewport ? -12 : 0,
                      bottom: 0,
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="month"
                      interval={
                        isCompactViewport && monthlyTrendData.length > 7
                          ? 'preserveStartEnd'
                          : 0
                      }
                      tick={{
                        fontSize: isCompactViewport ? 10 : 12,
                        fill: '#475569',
                        fontFamily: 'Prompt',
                      }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => `฿${(Number(v) / 1000).toFixed(0)}k`}
                      tick={{
                        fontSize: isCompactViewport ? 10 : 11,
                        fill: '#64748B',
                        fontFamily: 'JetBrains Mono',
                      }}
                      axisLine={false}
                      tickLine={false}
                      width={isCompactViewport ? 44 : 56}
                    />
                    <Tooltip
                      formatter={(value: any, name: any) => [
                        `฿${fmt(Number(value) || 0)}`,
                        String(name),
                      ]}
                      contentStyle={{
                        borderRadius: '10px',
                        border: '1px solid #E2E8F0',
                        boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
                        fontFamily: 'Sarabun, sans-serif',
                        fontSize: '13px',
                      }}
                    />
                    <Legend
                      wrapperStyle={{
                        fontSize: isCompactViewport ? '11px' : '12px',
                        fontFamily: 'Prompt, sans-serif',
                      }}
                    />
                    <ReferenceLine y={0} stroke="#94A3B8" strokeDasharray="4 4" />
                    <Bar
                      dataKey="รายรับ"
                      fill="#006A63"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={isCompactViewport ? 22 : 32}
                    />
                    <Bar
                      dataKey="รายจ่าย"
                      fill="#F59E0B"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={isCompactViewport ? 22 : 32}
                    />
                    <Line
                      type="monotone"
                      dataKey="กระแสเงินสดสุทธิ"
                      stroke="#0F172A"
                      strokeWidth={2.5}
                      dot={{ r: isCompactViewport ? 3 : 4, fill: '#0F172A', strokeWidth: 2, stroke: '#fff' }}
                      activeDot={{ r: 6 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}

        {/* Analytics Tab 2: 40-30-20-10 Deep Dive & Recovery Plan */}
        {analyticsTab === 'budget' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
            {/* Left: Target vs Actual Bar Chart + Breakdown Table */}
            <div className="lg:col-span-7 bg-white rounded-xl p-4 sm:p-6 border border-slate-200 space-y-4 sm:space-y-5">
              <div>
                <h3 className="text-base font-heading font-bold text-slate-900">
                  สัดส่วนงบประมาณจริง vs สูตร {formulaLabel}
                </h3>
                <p className="text-xs text-slate-500">
                  เปรียบเทียบยอดใช้จ่ายจริงกับเพดานงบประมาณที่กำหนดจากรายได้เดือน {m}
                </p>
              </div>

              <div className="h-52 sm:h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={targetVsActualData}
                    margin={{
                      top: 8,
                      right: isCompactViewport ? 4 : 8,
                      left: isCompactViewport ? -12 : 0,
                      bottom: 0,
                    }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="name"
                      tick={{
                        fontSize: isCompactViewport ? 10 : 11,
                        fill: '#475569',
                        fontFamily: 'Prompt',
                      }}
                      axisLine={{ stroke: '#CBD5E1' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => `฿${(Number(v) / 1000).toFixed(0)}k`}
                      tick={{
                        fontSize: isCompactViewport ? 10 : 11,
                        fill: '#64748B',
                        fontFamily: 'JetBrains Mono',
                      }}
                      axisLine={false}
                      tickLine={false}
                      width={isCompactViewport ? 44 : 52}
                    />
                    <Tooltip
                      content={({ active, payload, label }: any) => {
                        if (!active || !payload?.length) return null;
                        const row = payload[0]?.payload;
                        const nonZeroItems = payload.filter(
                          (item: any) =>
                            item.dataKey === 'งบเป้าหมาย' || Number(item.value) > 0
                        );
                        return (
                          <div className="bg-white border border-slate-200 rounded-lg px-3 py-2 shadow-md text-xs space-y-1">
                            <div className="font-heading font-semibold text-slate-800">
                              {label}
                            </div>
                            {nonZeroItems.map((entry: any) => (
                              <div
                                key={entry.dataKey}
                                className="flex items-center justify-between gap-4"
                              >
                                <span className="flex items-center gap-1.5 text-slate-600">
                                  <span
                                    className="w-2 h-2 rounded-xs shrink-0"
                                    style={{ backgroundColor: entry.color }}
                                  />
                                  {entry.dataKey === 'ใช้จริงหมวดอื่น'
                                    ? 'ใช้จริง'
                                    : entry.name}
                                </span>
                                <span className="font-num font-semibold text-slate-900">
                                  ฿{fmt(Number(entry.value) || 0)}
                                </span>
                              </div>
                            ))}
                            {row?.categoryKey === 'essential' && (
                              <div className="pt-1 border-t border-slate-100 flex items-center justify-between gap-4 font-semibold text-[#006A63]">
                                <span>รวมใช้จริง</span>
                                <span className="font-num">
                                  ฿{fmt(Number(row.รวมใช้จริง) || 0)}
                                </span>
                              </div>
                            )}
                          </div>
                        );
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '11px', fontFamily: 'Prompt' }} />
                    <Bar
                      dataKey="งบเป้าหมาย"
                      fill="#CBD5E1"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                    <Bar
                      dataKey="ค่าอาหาร / น้ำ / ขนม"
                      stackId="actual"
                      fill="#059669"
                      maxBarSize={28}
                    />
                    <Bar
                      dataKey="ค่าน้ำมัน"
                      stackId="actual"
                      fill="#0891B2"
                      maxBarSize={28}
                    />
                    <Bar
                      dataKey="จำเป็นอื่นๆ"
                      stackId="actual"
                      fill="#64748B"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                    <Bar
                      dataKey="ใช้จริงหมวดอื่น"
                      name="ใช้จริง (หมวดอื่น)"
                      stackId="actual"
                      fill="#006A63"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>

              {/* Mobile Category Breakdown List */}
              <div className="md:hidden pt-2 border-t border-slate-100 divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
                {categoryBreakdown.map((cat) => (
                  <div key={cat.name} className="p-3.5 bg-white space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-heading font-semibold text-slate-900">
                          {cat.name}
                        </div>
                        {cat.key === 'debt' && blueCardFuelInMonth > 0 && (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            รวมค่าน้ำมันเข้าบัตรบรูการ์ด ฿{fmtCompact(blueCardFuelInMonth)}
                          </div>
                        )}
                      </div>
                      <span className="shrink-0">
                        {cat.isGood ? (
                          <span className="inline-flex items-center gap-1 text-xs font-heading font-medium text-[#0F766E]">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>ตามเกณฑ์</span>
                          </span>
                        ) : cat.isSavings ? (
                          <span className="inline-flex items-center gap-1 text-xs font-heading font-medium text-amber-700">
                            <Clock className="w-3.5 h-3.5" />
                            <span>ต่ำกว่าเป้า</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-heading font-medium text-orange-700">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            <span>เกินงบ</span>
                          </span>
                        )}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <span className="block text-[11px] font-heading text-slate-500">
                          เป้าหมาย
                        </span>
                        <span className="font-num font-medium text-slate-700">
                          ฿{fmt(cat.targetAmt)}
                        </span>
                      </div>
                      <div>
                        <span className="block text-[11px] font-heading text-slate-500">
                          ใช้จริง
                        </span>
                        <span className="font-num font-semibold text-slate-900">
                          ฿{fmt(cat.actual)}
                        </span>
                      </div>
                      <div className="text-right">
                        <span className="block text-[11px] font-heading text-slate-500">
                          ส่วนต่าง
                        </span>
                        <span
                          className={`font-num font-semibold ${
                            cat.diff >= 0 ? 'text-[#0F766E]' : 'text-orange-700'
                          }`}
                        >
                          {cat.diff >= 0 ? '+' : '-'}฿{fmt(Math.abs(cat.diff))}
                        </span>
                      </div>
                    </div>

                    {cat.key === 'essential' && (
                      <div className="pt-2 border-t border-slate-100 space-y-1">
                        {essentialSubBreakdown.items.map((sub) => (
                          <div
                            key={sub.key}
                            className="flex items-center justify-between gap-2 text-[11px]"
                          >
                            <span className="inline-flex items-center gap-1.5 text-slate-600">
                              <span
                                className="w-2 h-2 rounded-xs shrink-0"
                                style={{ backgroundColor: sub.color }}
                              />
                              <span>{sub.key}</span>
                            </span>
                            <span className="font-num text-slate-700">
                              ฿{fmt(sub.amount)}{' '}
                              <span className="text-slate-400">
                                ({sub.shareOfEssential.toFixed(0)}%)
                              </span>
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop Category Breakdown Table */}
              <div className="hidden md:block pt-2 border-t border-slate-100 overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="text-xs font-heading text-slate-500 border-b border-slate-200">
                      <th className="py-2 pr-2">หมวดหมู่</th>
                      <th className="py-2 px-2 text-right">งบเป้าหมาย</th>
                      <th className="py-2 px-2 text-right">ใช้จริง</th>
                      <th className="py-2 px-2 text-right">ส่วนต่าง</th>
                      <th className="py-2 pl-2 text-right">สถานะ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {categoryBreakdown.map((cat) => (
                      <React.Fragment key={cat.name}>
                        <tr className="hover:bg-slate-50/70">
                          <td className="py-2.5 pr-2 font-medium text-slate-800">
                            <span>{cat.name}</span>
                            {cat.key === 'debt' && blueCardFuelInMonth > 0 && (
                              <div className="text-[11px] font-normal text-slate-500 mt-0.5">
                                รวมค่าน้ำมันเข้าบัตรบรูการ์ด ฿{fmtCompact(blueCardFuelInMonth)}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 px-2 text-right font-num text-slate-600">
                            ฿{fmt(cat.targetAmt)}
                          </td>
                          <td className="py-2.5 px-2 text-right font-num font-semibold text-slate-900">
                            ฿{fmt(cat.actual)}
                          </td>
                          <td
                            className={`py-2.5 px-2 text-right font-num ${
                              cat.diff >= 0 ? 'text-[#0F766E]' : 'text-orange-700'
                            }`}
                          >
                            {cat.diff >= 0 ? '+' : '-'}฿{fmt(Math.abs(cat.diff))}
                          </td>
                          <td className="py-2.5 pl-2 text-right whitespace-nowrap">
                            {cat.isGood ? (
                              <span className="inline-flex items-center gap-1 text-xs font-heading font-medium text-[#0F766E]">
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>ตามเกณฑ์</span>
                              </span>
                            ) : cat.isSavings ? (
                              <span className="inline-flex items-center gap-1 text-xs font-heading font-medium text-amber-700">
                                <Clock className="w-3.5 h-3.5" />
                                <span>ต่ำกว่าเป้า</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-heading font-medium text-orange-700">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                <span>เกินงบ</span>
                              </span>
                            )}
                          </td>
                        </tr>
                        {cat.key === 'essential' &&
                          essentialSubBreakdown.items.map((sub) => (
                            <tr key={sub.key} className="bg-slate-50/50 text-xs">
                              <td className="py-1.5 pr-2 pl-5 text-slate-600">
                                <span className="inline-flex items-center gap-1.5">
                                  <span
                                    className="w-2 h-2 rounded-xs shrink-0"
                                    style={{ backgroundColor: sub.color }}
                                  />
                                  <span>{sub.key}</span>
                                </span>
                              </td>
                              <td className="py-1.5 px-2 text-right font-num text-slate-400">
                                —
                              </td>
                              <td className="py-1.5 px-2 text-right font-num text-slate-700">
                                ฿{fmt(sub.amount)}
                              </td>
                              <td className="py-1.5 px-2 text-right font-num text-slate-500">
                                {sub.shareOfEssential.toFixed(0)}% ในหมวด
                              </td>
                              <td className="py-1.5 pl-2 text-right text-slate-400">
                                {sub.shareOfIncome.toFixed(1)}% รายรับ
                              </td>
                            </tr>
                          ))}
                      </React.Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Right: Donut Chart + 4-Step Recovery Roadmap */}
            <div className="lg:col-span-5 space-y-6">
              <div className="bg-white rounded-xl p-5 sm:p-6 border border-slate-200 flex flex-col">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-heading font-bold text-slate-900">
                      สัดส่วนค่าใช้จ่ายรายหมวดหมู่ · {m}
                    </h3>
                    <p className="text-xs text-slate-500">
                      วงใน 4 หมวดหลัก · วงนอกแยกย่อยค่าใช้จ่ายจำเป็น
                    </p>
                  </div>
                  <div className="inline-flex items-center gap-1 p-0.5 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setDonutMode('nested')}
                      className={`px-2.5 py-1 text-[11px] font-heading font-medium rounded-md whitespace-nowrap transition ${
                        donutMode === 'nested'
                          ? 'bg-white text-[#006A63] shadow-xs font-semibold'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      ซ้อนหมวดย่อย
                    </button>
                    <button
                      type="button"
                      onClick={() => setDonutMode('main')}
                      className={`px-2.5 py-1 text-[11px] font-heading font-medium rounded-md whitespace-nowrap transition ${
                        donutMode === 'main'
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      4 หมวดหลัก
                    </button>
                  </div>
                </div>

                {innerPieData.length === 0 ? (
                  <div className="flex items-center justify-center py-12 text-sm text-slate-400">
                    ยังไม่มีรายการรายจ่ายในเดือน {m}
                  </div>
                ) : (
                  <div className="mt-2">
                    <div className="h-52 w-full relative">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={innerPieData}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            startAngle={90}
                            endAngle={-270}
                            innerRadius={donutMode === 'nested' ? 44 : 52}
                            outerRadius={donutMode === 'nested' ? 63 : 76}
                            paddingAngle={0}
                            stroke="#ffffff"
                            strokeWidth={2}
                          >
                            {innerPieData.map((entry, idx) => (
                              <Cell key={idx} fill={entry.color} />
                            ))}
                          </Pie>
                          {donutMode === 'nested' && outerEssentialPieData.length > 0 && (
                            <Pie
                              data={outerEssentialPieData}
                              dataKey="value"
                              nameKey="name"
                              cx="50%"
                              cy="50%"
                              startAngle={90}
                              endAngle={essentialArcEndAngle}
                              innerRadius={67}
                              outerRadius={84}
                              paddingAngle={0}
                              stroke="#ffffff"
                              strokeWidth={2}
                            >
                              {outerEssentialPieData.map((entry, idx) => (
                                <Cell key={`sub-${idx}`} fill={entry.color} />
                              ))}
                            </Pie>
                          )}
                          <Tooltip
                            formatter={(value: any, _name: any, props: any) => {
                              const p = props?.payload;
                              const subText = p?.isSubcategory
                                ? ` · ${p.essentialSharePct?.toFixed(1) || 0}% ของหมวดจำเป็น`
                                : '';
                              return [
                                `฿${fmt(Number(value) || 0)} (${p?.sharePct?.toFixed(1) || 0}% ของรายจ่าย${subText})`,
                                p?.fullName || '',
                              ];
                            }}
                            contentStyle={{
                              borderRadius: '10px',
                              border: '1px solid #E2E8F0',
                              fontSize: '12px',
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                        <span className="text-[11px] font-heading text-slate-400">
                          รายจ่ายรวม
                        </span>
                        <span className="text-sm font-num font-bold text-slate-900">
                          ฿{fmtCompact(totalExpense)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-white rounded-xl p-5 sm:p-6 border border-slate-200">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <h3 className="text-base font-heading font-bold text-slate-900">
                    แผนฟื้นฟูสภาพคล่องอัตโนมัติ (จากข้อมูลจริง)
                  </h3>
                  <span className="text-[11px] font-heading font-medium text-[#006A63]">
                    อัปเดตเรียลไทม์
                  </span>
                </div>
                <div className="divide-y divide-slate-100">
                  {dynamicRoadmap.map((step) => (
                    <div key={step.step} className="py-3 first:pt-1 last:pb-1">
                      <div
                        className={`text-sm font-heading font-semibold ${
                          step.highlight ? 'text-[#006A63]' : 'text-slate-800'
                        }`}
                      >
                        {step.step}. {step.title}
                      </div>
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {step.desc}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Analytics Tab 3: Credit Cards Portfolio Overview */}
        {analyticsTab === 'cards' && (
          <div className="bg-white rounded-xl p-4 sm:p-6 border border-slate-200 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-[#006A63] shrink-0" />
                  <h3 className="text-base font-heading font-bold text-slate-900">
                    ภาพรวมบัตรเครดิตและวงเงินคงเหลือ ({cardOverview.metrics.length} ใบ)
                  </h3>
                </div>
                <p className="text-xs text-slate-500 mt-0.5">
                  เชื่อมโยงยอดใช้จริง ผ่อน 0% คงค้าง และวงเงินร่วมบัตร 1–3 · ประจำเดือน {m}
                </p>
              </div>
              {onSwitchToCards && (
                <button
                  type="button"
                  onClick={onSwitchToCards}
                  className="inline-flex items-center gap-1.5 text-xs font-heading font-semibold text-[#006A63] hover:underline self-start sm:self-auto whitespace-nowrap shrink-0 py-1"
                >
                  <span>จัดการบัตรเครดิตทั้งหมด</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-lg overflow-hidden divide-x divide-slate-200 [&>*:nth-child(n+3)]:border-t lg:[&>*:nth-child(n+3)]:border-t-0">
              <div className="p-3.5 sm:p-4 bg-slate-50/60">
                <div className="text-[11px] font-heading font-medium text-slate-500">
                  วงเงินรวม ({cardOverview.metrics.length} บัตร)
                </div>
                <div className="text-lg sm:text-xl font-num font-bold text-slate-900 mt-1">
                  {cardOverview.totalLimit > 0
                    ? `฿${fmt(cardOverview.totalLimit)}`
                    : 'ยังไม่ตั้งวงเงิน'}
                </div>
                <div className="text-[11px] font-num text-slate-500 mt-1">
                  ตั้งวงเงินแล้ว {cardOverview.configuredCount} / {cardOverview.metrics.length} ใบ
                </div>
              </div>

              <div className="p-3.5 sm:p-4 bg-white">
                <div className="text-[11px] font-heading font-medium text-slate-500">
                  ยอดใช้รวมทั้งหมด
                </div>
                <div className="text-lg sm:text-xl font-num font-bold text-slate-900 mt-1">
                  ฿{fmt(cardOverview.totalUsed)}
                </div>
                <div className="text-[11px] font-num text-slate-500 mt-1">
                  บิลรอบเดือน {m}: ฿{fmtCompact(cardOverview.monthDueTotal)}
                </div>
              </div>

              <div className="p-3.5 sm:p-4 bg-[#E6F3F2]/40">
                <div className="text-[11px] font-heading font-medium text-[#006A63]">
                  คงเหลือใช้ได้รวม
                </div>
                <div
                  className={`text-lg sm:text-xl font-num font-bold mt-1 ${
                    cardOverview.totalAvailable < 0
                      ? 'text-rose-700'
                      : 'text-[#006A63]'
                  }`}
                >
                  {cardOverview.totalLimit > 0
                    ? `${cardOverview.totalAvailable < 0 ? '-฿' : '฿'}${fmt(
                        Math.abs(cardOverview.totalAvailable)
                      )}`
                    : '—'}
                </div>
                <div className="text-[11px] font-num text-slate-600 mt-1">
                  {cardOverview.sharedLimit > 0
                    ? `วงเงินร่วม 1–3 เหลือ ฿${fmtCompact(cardOverview.sharedAvailable)}`
                    : 'บัตร 1–3 ใช้วงเงินร่วมกัน'}
                </div>
              </div>

              <div className="p-3.5 sm:p-4 bg-white">
                <div className="text-[11px] font-heading font-medium text-slate-500">
                  ผ่อน 0% ต่อเดือน
                </div>
                <div className="text-lg sm:text-xl font-num font-bold text-slate-900 mt-1">
                  ฿{fmt(cardOverview.installmentsMonthlyTotal)}
                </div>
                <div className="text-[11px] font-num text-slate-500 mt-1">
                  {cardOverview.activeInstallmentsCount > 0
                    ? `${cardOverview.activeInstallmentsCount} รายการที่กำลังผ่อน`
                    : 'ยังไม่มีรายการผ่อน 0%'}
                </div>
              </div>
            </div>

            {(cardOverview.sharedPct >= 75 || cardOverview.alertCards.length > 0) && (
              <div
                className={`px-3.5 py-2.5 rounded-lg border text-xs flex flex-wrap items-center justify-between gap-2 ${
                  cardOverview.sharedAvailable < 0 ||
                  cardOverview.alertCards.some((c) => c.availableLimit < 0)
                    ? 'bg-rose-50/80 border-rose-200 text-rose-800'
                    : 'bg-amber-50/80 border-amber-200 text-amber-800'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span className="font-heading">
                    {cardOverview.sharedPct >= 75
                      ? `วงเงินร่วมบัตร 1–3 ใช้ไปแล้ว ${cardOverview.sharedPct.toFixed(0)}% (เหลือ ฿${fmtCompact(
                          cardOverview.sharedAvailable
                        )})`
                      : `มี ${cardOverview.alertCards.length} บัตรที่ใช้วงเงินตั้งแต่ 75% ขึ้นไป`}
                  </span>
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {cardOverview.metrics.map((cm) => {
                const hasLimit = cm.creditLimit > 0;
                const isOver = hasLimit && cm.availableLimit < 0;
                const isHigh = hasLimit && !isOver && cm.utilizationPct >= 75;
                const fillPct = hasLimit ? Math.min(100, Math.max(0, cm.utilizationPct)) : 0;

                return (
                  <div
                    key={cm.card.id}
                    className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/40 flex flex-col justify-between gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-heading font-semibold text-slate-800 truncate">
                        {cm.card.name}
                      </span>
                      {cm.isSharedLimit && (
                        <span className="text-[10px] font-heading text-slate-400 shrink-0">
                          ร่วม 1–3
                        </span>
                      )}
                    </div>

                    <div>
                      <div className="flex items-baseline justify-between gap-1 text-[11px] font-num">
                        <span className="font-semibold text-slate-900">
                          ใช้ ฿{fmtCompact(cm.usedAmount)}
                        </span>
                        <span
                          className={
                            isOver
                              ? 'text-rose-700 font-semibold'
                              : isHigh
                              ? 'text-amber-700 font-semibold'
                              : 'text-slate-500'
                          }
                        >
                          {hasLimit ? `${cm.utilizationPct.toFixed(0)}%` : '—'}
                        </span>
                      </div>
                      <div className="w-full h-1.5 bg-slate-200/80 rounded-full overflow-hidden mt-1">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            isOver
                              ? 'bg-rose-600'
                              : isHigh
                              ? 'bg-amber-500'
                              : 'bg-[#006A63]'
                          }`}
                          style={{ width: `${fillPct}%` }}
                        />
                      </div>
                    </div>

                    <div className="text-[10px] font-num text-slate-500 truncate">
                      {hasLimit
                        ? isOver
                          ? `เกิน ฿${fmtCompact(Math.abs(cm.availableLimit))}`
                          : `เหลือ ฿${fmtCompact(cm.availableLimit)}`
                        : cm.activeMonthPayment > 0
                        ? `เดือนนี้ ฿${fmtCompact(cm.activeMonthPayment)}`
                        : 'ยังไม่ตั้งวงเงิน'}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
          </div>
        )}
      </div>
    </section>
  );
};
