import React, { useMemo, useState } from 'react';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  CalendarClock,
  CheckCircle2,
  Flame,
  Pin,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  TrendingDown,
} from 'lucide-react';
import { BudgetState, DebtSimulationItemOverride } from '../types/budget';
import {
  BUDGET_CATEGORIES,
  computeDynamicDebtPortfolio,
  computeProjectionForecast,
  fmt,
  fmtCompact,
  simulateDebtPayoffWhatIf,
} from '../data/defaultBudget';

interface ProjectionViewProps {
  state: BudgetState;
  onOpenAddMonthModal: () => void;
}

const EXTRA_PAYOFF_PRESETS = [0, 500, 1000, 2000, 3000];
const EXPENSE_CUT_PRESETS = [0, 500, 1000, 1500];

export const ProjectionView: React.FC<ProjectionViewProps> = ({
  state,
  onOpenAddMonthModal,
}) => {
  const [horizonMode, setHorizonMode] = useState<'recorded' | '6m' | '12m'>('6m');
  const [extraMonthlyPayoff, setExtraMonthlyPayoff] = useState<number>(1000);
  const [expenseReduction, setExpenseReduction] = useState<number>(0);
  const [simStrategy, setSimStrategy] = useState<
    'snowball' | 'highest-payment' | 'priority-order'
  >('snowball');
  const [itemOverrides, setItemOverrides] = useState<
    Record<string, DebtSimulationItemOverride>
  >({});
  const [simChartMode, setSimChartMode] = useState<'debt' | 'cash'>('debt');

  const forecast = useMemo(
    () => computeProjectionForecast(state, horizonMode),
    [state, horizonMode]
  );

  const debts = useMemo(() => computeDynamicDebtPortfolio(state), [state]);

  const simulation = useMemo(
    () =>
      simulateDebtPayoffWhatIf(state, {
        extraMonthlyPayoff,
        expenseReduction,
        strategy: simStrategy,
        horizonMonths: 12,
        itemOverrides,
      }),
    [state, extraMonthlyPayoff, expenseReduction, simStrategy, itemOverrides]
  );

  const itemResultMap = useMemo(
    () => new Map(simulation.itemResults.map((item) => [item.id, item])),
    [simulation.itemResults]
  );

  const hasCustomOverrides = useMemo(
    () =>
      Object.values(itemOverrides).some(
        (ov) =>
          ov.included === false ||
          (typeof ov.customBalance === 'number' && ov.customBalance >= 0) ||
          (ov.extraMonthly || 0) > 0 ||
          Boolean(ov.pinnedFirst)
      ),
    [itemOverrides]
  );

  const toggleItemIncluded = (id: string) => {
    setItemOverrides((prev) => {
      const curr = prev[id] || {};
      const nextIncluded = curr.included === false;
      return {
        ...prev,
        [id]: {
          ...curr,
          included: nextIncluded,
          pinnedFirst: nextIncluded ? curr.pinnedFirst : false,
        },
      };
    });
  };

  const setItemCustomBalance = (id: string, raw: string) => {
    setItemOverrides((prev) => {
      const curr = prev[id] || {};
      const trimmed = raw.trim();
      if (trimmed === '') {
        const next = { ...curr };
        delete next.customBalance;
        return { ...prev, [id]: next };
      }
      const val = Math.max(0, Number(trimmed) || 0);
      return {
        ...prev,
        [id]: {
          ...curr,
          customBalance: val,
        },
      };
    });
  };

  const setItemExtraMonthly = (id: string, val: number) => {
    setItemOverrides((prev) => {
      const curr = prev[id] || {};
      return {
        ...prev,
        [id]: {
          ...curr,
          included: true,
          extraMonthly: Math.max(0, val),
        },
      };
    });
  };

  const toggleItemPinnedFirst = (id: string) => {
    setItemOverrides((prev) => {
      const curr = prev[id] || {};
      const nextPinned = !curr.pinnedFirst;
      return {
        ...prev,
        [id]: {
          ...curr,
          included: nextPinned ? true : curr.included,
          pinnedFirst: nextPinned,
        },
      };
    });
  };

  const selectAllItems = () => {
    setItemOverrides((prev) => {
      const next: Record<string, DebtSimulationItemOverride> = { ...prev };
      debts.forEach((d) => {
        next[d.id] = { ...(next[d.id] || {}), included: true };
      });
      return next;
    });
  };

  const selectFiniteOnly = () => {
    setItemOverrides((prev) => {
      const next: Record<string, DebtSimulationItemOverride> = { ...prev };
      debts.forEach((d) => {
        next[d.id] = {
          ...(next[d.id] || {}),
          included: !d.hasOpenEnd,
          pinnedFirst: d.hasOpenEnd ? false : next[d.id]?.pinnedFirst,
        };
      });
      return next;
    });
  };

  const resetSimulationOverrides = () => {
    setItemOverrides({});
    setExtraMonthlyPayoff(1000);
    setExpenseReduction(0);
    setSimStrategy('snowball');
  };

  const hasAnyRollover = forecast.rows.some((r) => r.rolloverFromPrevMonth > 0);
  const hasAnyDeductions = forecast.totalDeductions > 0;
  const hasAnyCarryOver = forecast.rows.some((r) => r.carryOverExpenseTotal > 0);
  const lastRow = forecast.rows[forecast.rows.length - 1];
  const avgRegularExpense =
    forecast.rows.length > 0
      ? forecast.totalRegularExpense / forecast.rows.length
      : 0;

  const totalDebtMonthlyPayment = debts.reduce(
    (sum, d) => sum + d.monthlyPayment,
    0
  );
  const totalDebtBalance = debts.reduce(
    (sum, d) => sum + d.remainingBalance,
    0
  );

  const chartData = useMemo(
    () =>
      forecast.rows.map((r) => ({
        month: r.month,
        netCashflow: r.effectiveRemaining,
        regularExpense: r.regularExpenseTotal,
        remainingDebt: r.remainingTotalDebt,
        isSimulated: r.isFutureSimulated,
      })),
    [forecast.rows]
  );

  const urgencyBadgeClass = (level: string) => {
    switch (level) {
      case 'critical':
        return 'text-orange-700 font-semibold';
      case 'high':
        return 'text-orange-700 font-semibold';
      case 'medium':
        return 'text-amber-700 font-medium';
      case 'positive':
        return 'text-[#0F766E] font-medium';
      default:
        return 'text-slate-600';
    }
  };

  return (
    <section className="space-y-6">
      {/* Section 1: Forecast Summary & Multi-Month Table */}
      <div className="bg-white rounded-xl p-5 sm:p-6 border border-slate-200 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h2 className="text-base sm:text-lg font-heading font-bold text-slate-900">
              คาดการณ์กระแสเงินสดและหนี้คงเหลือล่วงหน้า
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              ยกยอดเงินบวกจากเดือนก่อนอัตโนมัติ (ยึดยอดระบุเองก่อน) พร้อมตัดงวดผ่อนที่ครบกำหนดตามตารางบัตรจริง
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex items-center p-1 rounded-lg bg-slate-100 border border-slate-200"
              role="group"
              aria-label="ช่วงเวลาคาดการณ์"
            >
              {(
                [
                  { id: 'recorded', label: 'เดือนในแผน' },
                  { id: '6m', label: 'คาดการณ์ +6 เดือน' },
                  { id: '12m', label: 'คาดการณ์ +12 เดือน' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setHorizonMode(opt.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-heading font-medium whitespace-nowrap transition ${
                    horizonMode === opt.id
                      ? 'bg-white text-[#006A63] font-semibold border border-slate-200'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onOpenAddMonthModal}
              className="inline-flex items-center gap-1 bg-[#006A63] hover:bg-[#004D48] text-white font-heading text-xs sm:text-sm font-medium px-3.5 py-2 rounded-lg transition whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>เพิ่มเดือนใหม่</span>
            </button>
          </div>
        </div>

        {/* 4-cell KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-heading text-slate-500">
              เงินเหลือใช้ปลายงวดพยากรณ์
            </div>
            <div
              className={`mt-1 text-lg sm:text-xl font-num font-bold ${
                forecast.endingBalance < 0 ? 'text-orange-700' : 'text-[#0F766E]'
              }`}
            >
              {forecast.endingBalance < 0 ? '-฿' : '+฿'}
              {fmtCompact(Math.abs(forecast.endingBalance))}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 font-heading">
              ณ เดือน {lastRow?.month || state.activeMonth}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-heading text-slate-500">
              เดือนปลดภาระมากที่สุด
            </div>
            <div className="mt-1 text-lg sm:text-xl font-num font-bold text-[#006A63]">
              {forecast.peakCashflowReliefMonth
                ? `+฿${fmtCompact(forecast.peakCashflowReliefMonth.freedMonthly)}/ด.`
                : 'คงที่ตามแผน'}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 font-heading">
              {forecast.peakCashflowReliefMonth
                ? `เริ่มเบาภาระใน ${forecast.peakCashflowReliefMonth.month}`
                : 'ยังไม่พบงวดที่สิ้นสุดในช่วงนี้'}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-heading text-slate-500">
              หนี้มีกำหนดคงเหลือปลายงวด
            </div>
            <div className="mt-1 text-lg sm:text-xl font-num font-bold text-slate-900">
              ฿{fmtCompact(forecast.endingRemainingDebt)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 font-heading">
              จากทั้งหมดที่มีกำหนด ฿{fmtCompact(simulation.totalFiniteDebt)}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3.5">
            <div className="text-[11px] font-heading text-slate-500">
              ค่าใช้จ่ายประจำเฉลี่ย/เดือน
            </div>
            <div className="mt-1 text-lg sm:text-xl font-num font-bold text-slate-900">
              ฿{fmtCompact(avgRegularExpense)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500 font-heading">
              เฉลี่ย {forecast.rows.length} เดือนในตาราง
            </div>
          </div>
        </div>

        {/* Cashflow & Debt Trajectory Chart */}
        {chartData.length > 0 && (
          <div className="rounded-lg border border-slate-200 p-4 bg-white">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 mb-3">
              <h3 className="text-xs sm:text-sm font-heading font-semibold text-slate-800">
                กราฟแนวโน้มเงินเหลือใช้สุทธิ vs ภาระหนี้มีกำหนดคงเหลือ
              </h3>
              <span className="text-[11px] text-slate-500">
                แกนซ้าย: เงินเหลือ/รายจ่ายประจำ · แกนขวา: ยอดหนี้คงเหลือรวม
              </span>
            </div>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={chartData}
                  margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                  <XAxis
                    dataKey="month"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    tickLine={false}
                  />
                  <YAxis
                    yAxisId="cash"
                    tick={{ fontSize: 11, fill: '#475569' }}
                    tickFormatter={(v) => `฿${fmtCompact(Number(v))}`}
                    width={68}
                  />
                  <YAxis
                    yAxisId="debt"
                    orientation="right"
                    tick={{ fontSize: 11, fill: '#D97706' }}
                    tickFormatter={(v) => `฿${fmtCompact(Number(v))}`}
                    width={68}
                  />
                  <Tooltip
                    formatter={(
                      value: unknown,
                      name: string | number | undefined
                    ) => [`฿${fmt(Number(value) || 0)}`, String(name ?? '')]}
                    contentStyle={{
                      borderRadius: '8px',
                      borderColor: '#E2E8F0',
                      fontSize: '12px',
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <ReferenceLine yAxisId="cash" y={0} stroke="#94A3B8" />
                  <Bar
                    yAxisId="cash"
                    dataKey="netCashflow"
                    name="เงินเหลือใช้จริง"
                    radius={[4, 4, 0, 0]}
                    maxBarSize={32}
                  >
                    {chartData.map((entry, idx) => (
                      <Cell
                        key={`cell-${entry.month}-${idx}`}
                        fill={
                          entry.netCashflow < 0
                            ? '#EA580C'
                            : entry.isSimulated
                            ? '#14B8A6'
                            : '#0F766E'
                        }
                      />
                    ))}
                  </Bar>
                  <Line
                    yAxisId="cash"
                    type="monotone"
                    dataKey="regularExpense"
                    name="รายจ่ายประจำเดือน"
                    stroke="#64748B"
                    strokeWidth={2}
                    strokeDasharray="4 4"
                    dot={{ r: 2.5 }}
                  />
                  <Line
                    yAxisId="debt"
                    type="monotone"
                    dataKey="remainingDebt"
                    name="หนี้มีกำหนดคงเหลือ"
                    stroke="#D97706"
                    strokeWidth={2.5}
                    dot={{ r: 3 }}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Forecast Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead>
              <tr className="bg-[#006A63] text-white text-xs font-heading">
                <th className="py-3 px-3 rounded-tl-lg whitespace-nowrap">
                  หมวดหมู่ / สรุปยอด
                </th>
                {forecast.rows.map((r) => {
                  const isActive = r.month === state.activeMonth;
                  return (
                    <th
                      key={r.month}
                      className={`py-2.5 px-3 text-right whitespace-nowrap ${
                        isActive
                          ? 'bg-[#004D48]'
                          : r.isFutureSimulated
                          ? 'bg-[#005953]/90'
                          : ''
                      }`}
                    >
                      <div>{r.month}</div>
                      {isActive ? (
                        <div className="text-[10px] font-normal text-amber-200">
                          เดือนปัจจุบัน
                        </div>
                      ) : r.isFutureSimulated ? (
                        <div className="text-[10px] font-normal text-teal-100">
                          คาดการณ์
                        </div>
                      ) : null}
                    </th>
                  );
                })}
                <th className="py-3 px-3 rounded-tr-lg text-right whitespace-nowrap bg-slate-900">
                  รวมทั้งหมด
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {hasAnyRollover && (
                <tr className="bg-[#E6F3F2]/50">
                  <td className="py-2.5 px-3 font-heading font-medium text-[#006A63] whitespace-nowrap">
                    ยอดยกมาจากเดือนก่อน (+)
                  </td>
                  {forecast.rows.map((r) => (
                    <td
                      key={r.month}
                      className="py-2.5 px-3 text-right font-num text-[#006A63]"
                    >
                      {r.rolloverFromPrevMonth > 0 ? (
                        <div>
                          +฿{fmt(r.rolloverFromPrevMonth)}
                          <div className="text-[10px] text-slate-500 font-heading">
                            {r.rolloverSourceType === 'manual'
                              ? 'จากยอดระบุเอง'
                              : 'จากคำนวณ'}
                          </div>
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                  ))}
                  <td className="py-2.5 px-3 text-right text-xs text-slate-400 font-heading whitespace-nowrap">
                    ทบยอดรายเดือน
                  </td>
                </tr>
              )}

              <tr>
                <td className="py-2.5 px-3 font-heading font-semibold text-[#006A63] whitespace-nowrap">
                  {hasAnyDeductions
                    ? 'รายรับใหม่สุทธิ (หลังหัก)'
                    : 'รายรับใหม่ประจำเดือน'}
                </td>
                {forecast.rows.map((r) => (
                  <td
                    key={r.month}
                    className="py-2.5 px-3 text-right font-num font-semibold text-[#006A63]"
                  >
                    ฿{fmt(r.newIncomeTotal)}
                  </td>
                ))}
                <td className="py-2.5 px-3 text-right font-num font-bold text-[#006A63]">
                  ฿{fmt(forecast.totalNewIncome)}
                </td>
              </tr>

              {hasAnyDeductions && (
                <tr>
                  <td className="py-2 px-3 font-heading text-xs text-rose-700 whitespace-nowrap">
                    หักประกันสังคม + กองทุนสำรองฯ
                  </td>
                  {forecast.rows.map((r) => (
                    <td
                      key={r.month}
                      className="py-2 px-3 text-right font-num text-xs text-rose-700"
                    >
                      {r.deductionsTotal > 0
                        ? `-฿${fmt(r.deductionsTotal)}`
                        : '฿0.00'}
                    </td>
                  ))}
                  <td className="py-2 px-3 text-right font-num text-xs font-semibold text-rose-700">
                    -฿{fmt(forecast.totalDeductions)}
                  </td>
                </tr>
              )}

              {hasAnyRollover && (
                <tr className="bg-slate-50/70">
                  <td className="py-2.5 px-3 font-heading font-semibold text-slate-800 whitespace-nowrap">
                    รายรับพร้อมใช้รวม (รวมยอดยกมา)
                  </td>
                  {forecast.rows.map((r) => (
                    <td
                      key={r.month}
                      className="py-2.5 px-3 text-right font-num font-semibold text-slate-800"
                    >
                      ฿{fmt(r.totalAvailableIncome)}
                    </td>
                  ))}
                  <td className="py-2.5 px-3 text-right text-xs text-slate-400 font-heading whitespace-nowrap">
                    ดูรายเดือน
                  </td>
                </tr>
              )}

              {BUDGET_CATEGORIES.map((cat) => {
                const rowTotal = forecast.rows.reduce(
                  (sum, r) => sum + (r.categoryTotals[cat.name] || 0),
                  0
                );
                return (
                  <tr key={cat.name} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3 font-medium text-slate-800 whitespace-nowrap">
                      {cat.name}
                    </td>
                    {forecast.rows.map((r) => (
                      <td
                        key={r.month}
                        className="py-2.5 px-3 text-right font-num text-slate-700"
                      >
                        ฿{fmt(r.categoryTotals[cat.name] || 0)}
                      </td>
                    ))}
                    <td className="py-2.5 px-3 text-right font-num font-semibold text-slate-900">
                      ฿{fmt(rowTotal)}
                    </td>
                  </tr>
                );
              })}

              <tr className="bg-slate-100/80 font-semibold">
                <td className="py-2.5 px-3 font-heading text-slate-900 whitespace-nowrap">
                  รวมรายจ่ายประจำเดือน
                </td>
                {forecast.rows.map((r) => (
                  <td
                    key={r.month}
                    className="py-2.5 px-3 text-right font-num font-bold text-slate-900"
                  >
                    <div>฿{fmt(r.regularExpenseTotal)}</div>
                    {r.freedMonthlyCashflow > 0 && (
                      <div className="text-[10px] font-heading font-medium text-[#0F766E]">
                        ลดลง -฿{fmtCompact(r.freedMonthlyCashflow)}
                      </div>
                    )}
                  </td>
                ))}
                <td className="py-2.5 px-3 text-right font-num font-bold text-slate-900">
                  ฿{fmt(forecast.totalRegularExpense)}
                </td>
              </tr>

              {hasAnyCarryOver && (
                <tr className="bg-amber-50/50">
                  <td className="py-2 px-3 font-heading text-xs text-amber-800 whitespace-nowrap">
                    บวก ค้างจ่ายยกมาจากเดือนก่อน
                  </td>
                  {forecast.rows.map((r) => (
                    <td
                      key={r.month}
                      className="py-2 px-3 text-right font-num text-xs text-amber-800"
                    >
                      {r.carryOverExpenseTotal > 0
                        ? `฿${fmt(r.carryOverExpenseTotal)}`
                        : '—'}
                    </td>
                  ))}
                  <td className="py-2 px-3 text-right text-[11px] text-slate-400 font-heading whitespace-nowrap">
                    นับรวมตามเดือนเดิม
                  </td>
                </tr>
              )}

              <tr className="border-t-2 border-slate-200">
                <td className="py-3 px-3 font-heading font-bold text-slate-900 whitespace-nowrap">
                  เงินเหลือใช้จริง (รับ − จ่าย / ระบุเอง)
                </td>
                {forecast.rows.map((r) => {
                  const isManual = r.manualActualRemaining !== null;
                  const net = r.effectiveRemaining;
                  const cls =
                    net < 0
                      ? 'text-orange-700 bg-orange-50/70'
                      : 'text-[#0F766E] bg-emerald-50/70';
                  return (
                    <td
                      key={r.month}
                      className={`py-2.5 px-3 text-right font-num font-bold ${cls}`}
                    >
                      <div>
                        {net < 0 ? '-฿' : '+฿'}
                        {fmt(Math.abs(net))}
                      </div>
                      {isManual && (
                        <div className="text-[10px] font-heading font-medium text-slate-500 mt-0.5">
                          ระบุเอง
                        </div>
                      )}
                    </td>
                  );
                })}
                <td
                  className={`py-3 px-3 text-right font-num font-bold ${
                    forecast.totalNetNewMinusRegular < 0
                      ? 'text-orange-700'
                      : 'text-[#0F766E]'
                  }`}
                >
                  <div>
                    {forecast.totalNetNewMinusRegular < 0 ? '-฿' : '+฿'}
                    {fmt(Math.abs(forecast.totalNetNewMinusRegular))}
                  </div>
                  <div className="text-[10px] font-heading font-normal text-slate-500">
                    รับใหม่ − จ่ายประจำ
                  </div>
                </td>
              </tr>

              <tr>
                <td className="py-2.5 px-3 font-heading text-xs text-slate-600 whitespace-nowrap">
                  เงินสดสะสมสุทธิตามแผน (Cumulative)
                </td>
                {forecast.rows.map((r) => (
                  <td
                    key={r.month}
                    className={`py-2.5 px-3 text-right font-num text-xs font-semibold ${
                      r.cumulativeNetSurplus < 0
                        ? 'text-orange-700'
                        : 'text-slate-700'
                    }`}
                  >
                    {r.cumulativeNetSurplus < 0 ? '-฿' : '+฿'}
                    {fmt(Math.abs(r.cumulativeNetSurplus))}
                  </td>
                ))}
                <td
                  className={`py-2.5 px-3 text-right font-num text-xs font-bold ${
                    (lastRow?.cumulativeNetSurplus || 0) < 0
                      ? 'text-orange-700'
                      : 'text-[#0F766E]'
                  }`}
                >
                  {(lastRow?.cumulativeNetSurplus || 0) < 0 ? '-฿' : '+฿'}
                  {fmt(Math.abs(lastRow?.cumulativeNetSurplus || 0))}
                </td>
              </tr>

              <tr className="bg-slate-50/70">
                <td className="py-2.5 px-3 font-heading text-xs text-slate-700 whitespace-nowrap">
                  หนี้มีกำหนดคงเหลือปลายเดือน
                </td>
                {forecast.rows.map((r) => (
                  <td
                    key={r.month}
                    className="py-2.5 px-3 text-right font-num text-xs font-semibold text-slate-800"
                  >
                    <div>฿{fmtCompact(r.remainingTotalDebt)}</div>
                    {r.endingDebtsHere.length > 0 && (
                      <div
                        className="text-[10px] font-heading text-[#0F766E] truncate max-w-[110px] ml-auto"
                        title={`ปิดครบ: ${r.endingDebtsHere
                          .map((d) => d.name)
                          .join(', ')}`}
                      >
                        ปิด {r.endingDebtsHere[0].name}
                      </div>
                    )}
                  </td>
                ))}
                <td className="py-2.5 px-3 text-right font-num text-xs font-bold text-slate-900">
                  ฿{fmtCompact(forecast.endingRemainingDebt)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 2: What-If Debt & Cashflow Simulator */}
      <div className="bg-white rounded-xl p-5 sm:p-6 border border-slate-200 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 className="text-base sm:text-lg font-heading font-bold text-slate-900 flex items-center gap-2">
              <SlidersHorizontal className="w-4 h-4 text-[#006A63]" />
              <span>จำลองสถานการณ์ปลดหนี้เร็วขึ้น (What-If Simulator)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              จำลองได้ครบทุกรายการในตารางลำดับปลดหนี้ ทั้งปรับยอดหนี้จริง โปะเพิ่มเฉพาะตัว และปักหมุดปิดก่อนแบบ Snowball Compounding
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs font-heading">
            <span className="px-2.5 py-1 rounded-md bg-[#E6F3F2] text-[#006A63] font-semibold whitespace-nowrap">
              จำลอง {simulation.includedCount}/{simulation.totalPortfolioCount} รายการ
            </span>
            <span className="text-slate-500 whitespace-nowrap">
              กราฟเทียบ 12 เดือน
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Controls Column */}
          <div className="lg:col-span-5 space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div>
              <label
                htmlFor="sim-extra-payoff"
                className="block text-xs font-heading font-semibold text-slate-700 mb-1.5"
              >
                งบโปะหนี้เพิ่มรวมต่อเดือน (บาท)
              </label>
              <input
                id="sim-extra-payoff"
                type="number"
                min={0}
                step={100}
                value={extraMonthlyPayoff}
                onChange={(e) =>
                  setExtraMonthlyPayoff(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-num font-semibold text-slate-900 focus:outline-none focus:border-[#006A63]"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {EXTRA_PAYOFF_PRESETS.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setExtraMonthlyPayoff(val)}
                    className={`px-2.5 py-1 rounded-md text-xs font-num font-medium transition ${
                      extraMonthlyPayoff === val
                        ? 'bg-[#006A63] text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    +฿{fmtCompact(val)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="sim-expense-cut"
                className="block text-xs font-heading font-semibold text-slate-700 mb-1.5"
              >
                ลดรายจ่ายผันแปรเพื่อสมทบเพิ่ม (บาท/เดือน)
              </label>
              <input
                id="sim-expense-cut"
                type="number"
                min={0}
                step={100}
                value={expenseReduction}
                onChange={(e) =>
                  setExpenseReduction(Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-num font-semibold text-slate-900 focus:outline-none focus:border-[#006A63]"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {EXPENSE_CUT_PRESETS.map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setExpenseReduction(val)}
                    className={`px-2.5 py-1 rounded-md text-xs font-num font-medium transition ${
                      expenseReduction === val
                        ? 'bg-[#006A63] text-white'
                        : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {val === 0 ? 'ไม่ลด' : `-฿${fmtCompact(val)}`}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-heading font-semibold text-slate-700 mb-1.5">
                กลยุทธ์ลำดับการโปะหนี้
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setSimStrategy('snowball')}
                  className={`p-2.5 rounded-lg border text-left transition ${
                    simStrategy === 'snowball'
                      ? 'border-[#006A63] bg-[#E6F3F2] text-[#004D48]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-heading font-bold">
                    ยอดน้อยสุดก่อน
                  </div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    Snowball ปิดไว
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSimStrategy('highest-payment')}
                  className={`p-2.5 rounded-lg border text-left transition ${
                    simStrategy === 'highest-payment'
                      ? 'border-[#006A63] bg-[#E6F3F2] text-[#004D48]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-heading font-bold">
                    ค่างวดสูงก่อน
                  </div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    คืนเงินสดไวสุด
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSimStrategy('priority-order')}
                  className={`p-2.5 rounded-lg border text-left transition ${
                    simStrategy === 'priority-order'
                      ? 'border-[#006A63] bg-[#E6F3F2] text-[#004D48]'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-heading font-bold">
                    ตามตารางปลดหนี้
                  </div>
                  <div className="text-[11px] opacity-80 mt-0.5">
                    ยึดอันดับ 1→N
                  </div>
                </button>
              </div>
            </div>

            <div className="rounded-lg bg-white border border-slate-200 p-3 flex items-center justify-between gap-2">
              <span className="text-xs font-heading text-slate-600">
                พลังเร่งปลดหนี้รวมต่อเดือน
              </span>
              <span className="text-sm font-num font-bold text-[#006A63]">
                +฿{fmt(simulation.simulatedExtraBudget)}/เดือน
              </span>
            </div>
          </div>

          {/* Impact KPIs & Chart Column */}
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-lg border border-slate-200 p-3.5 bg-white">
                <div className="text-[11px] font-heading text-slate-500 flex items-center gap-1">
                  <CalendarClock className="w-3.5 h-3.5 text-[#006A63]" />
                  <span>ปลดหนี้ที่เลือกจำลองครบ</span>
                </div>
                {simulation.includedCount === 0 ? (
                  <div className="mt-1 text-sm font-heading font-semibold text-amber-700">
                    กรุณาเลือกอย่างน้อย 1 รายการ
                  </div>
                ) : simulation.totalFiniteDebt <= 0 ? (
                  <div className="mt-1 text-base font-heading font-bold text-[#0F766E]">
                    ไม่มีหนี้คงค้างในแผนจำลอง
                  </div>
                ) : (
                  <>
                    <div className="mt-1 text-base sm:text-lg font-num font-bold text-[#006A63]">
                      {simulation.simulatedPayoffMonths !== null
                        ? `${simulation.simulatedPayoffMonths} เดือน (${simulation.simulatedDebtFreeMonth})`
                        : 'มากกว่า 120 เดือน'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 font-heading">
                      แผนเดิม:{' '}
                      {simulation.baselinePayoffMonths !== null
                        ? `${simulation.baselinePayoffMonths} เดือน`
                        : '> 120 เดือน'}
                      {simulation.monthsSaved > 0 && (
                        <span className="ml-1.5 text-[#0F766E] font-semibold">
                          (เร็วขึ้น {simulation.monthsSaved} เดือน)
                        </span>
                      )}
                    </div>
                  </>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 p-3.5 bg-white">
                <div className="text-[11px] font-heading text-slate-500 flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                  <span>หนี้ก้อนแรกที่ปิดไวขึ้น</span>
                </div>
                {simulation.nextPayoffShift ? (
                  <>
                    <div className="mt-1 text-sm font-heading font-bold text-slate-900 truncate">
                      {simulation.nextPayoffShift.name}
                    </div>
                    <div className="mt-0.5 text-[11px] text-[#0F766E] font-heading font-semibold">
                      จบใน {simulation.nextPayoffShift.simulatedMonth} (เร็วขึ้น{' '}
                      {simulation.nextPayoffShift.monthsEarlier} ด.)
                    </div>
                  </>
                ) : (
                  <>
                    <div className="mt-1 text-sm font-heading font-semibold text-slate-700">
                      {simulation.simulatedExtraBudget > 0
                        ? 'ทยอยลดยอดต้นเร็วขึ้น'
                        : 'เพิ่มงบโปะเพื่อดูผล'}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      ยอดหนี้จำลองรวม ฿{fmtCompact(simulation.totalFiniteDebt)}
                    </div>
                  </>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 p-3.5 bg-white">
                <div className="text-[11px] font-heading text-slate-500 flex items-center gap-1">
                  <TrendingDown className="w-3.5 h-3.5 text-[#0F766E]" />
                  <span>กระแสเงินสดดีขึ้น (12 ด.)</span>
                </div>
                <div className="mt-1 text-base sm:text-lg font-num font-bold text-[#0F766E]">
                  +฿{fmtCompact(Math.max(0, simulation.horizonCashGain))}
                </div>
                <div className="mt-0.5 text-[11px] text-slate-500 font-heading">
                  จากงวดที่หมดไวขึ้นและรายจ่ายที่ลด
                </div>
              </div>
            </div>

            <div className="rounded-lg border border-slate-200 p-4 bg-white">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <span className="text-xs sm:text-sm font-heading font-semibold text-slate-800">
                  เปรียบเทียบแผนเดิม vs แผนจำลอง
                </span>
                <div className="inline-flex p-0.5 rounded-md bg-slate-100 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setSimChartMode('debt')}
                    className={`px-2.5 py-1 rounded text-[11px] font-heading font-medium transition ${
                      simChartMode === 'debt'
                        ? 'bg-white text-[#006A63] font-semibold'
                        : 'text-slate-600'
                    }`}
                  >
                    กราฟหนี้คงเหลือ
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimChartMode('cash')}
                    className={`px-2.5 py-1 rounded text-[11px] font-heading font-medium transition ${
                      simChartMode === 'cash'
                        ? 'bg-white text-[#006A63] font-semibold'
                        : 'text-slate-600'
                    }`}
                  >
                    กราฟเงินสดสะสม
                  </button>
                </div>
              </div>

              <div className="h-56 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={simulation.monthlyComparison}
                    margin={{ top: 6, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                    <XAxis
                      dataKey="month"
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fontSize: 11, fill: '#475569' }}
                      tickFormatter={(v) => `฿${fmtCompact(Number(v))}`}
                      width={68}
                    />
                    <Tooltip
                      formatter={(
                        value: unknown,
                        name: string | number | undefined
                      ) => [`฿${fmt(Number(value) || 0)}`, String(name ?? '')]}
                      contentStyle={{
                        borderRadius: '8px',
                        borderColor: '#E2E8F0',
                        fontSize: '12px',
                      }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    {simChartMode === 'debt' ? (
                      <>
                        <Line
                          type="monotone"
                          dataKey="baselineRemainingDebt"
                          name="หนี้คงเหลือ (แผนเดิม)"
                          stroke="#94A3B8"
                          strokeWidth={2}
                          strokeDasharray="5 5"
                          dot={{ r: 2.5 }}
                        />
                        <Line
                          type="monotone"
                          dataKey="simulatedRemainingDebt"
                          name="หนี้คงเหลือ (แผนจำลอง)"
                          stroke="#006A63"
                          strokeWidth={2.5}
                          dot={{ r: 3 }}
                        />
                      </>
                    ) : (
                      <>
                        <Line
                          type="monotone"
                          dataKey="baselineCumulativeCash"
                          name="เงินสดสะสม (แผนเดิม)"
                          stroke="#94A3B8"
                          strokeWidth={2}
                          strokeDasharray="5 5"
                          dot={{ r: 2.5 }}
                        />
                        <Line
                          type="monotone"
                          dataKey="simulatedCumulativeCash"
                          name="เงินสดสะสม (แผนจำลอง)"
                          stroke="#0F766E"
                          strokeWidth={2.5}
                          dot={{ r: 3 }}
                        />
                      </>
                    )}
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>

        {/* Full-Width Per-Item Interactive Simulator Controls */}
        {simulation.itemResults.length > 0 && (
          <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-4 space-y-3">
            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-2">
              <div>
                <h3 className="text-xs sm:text-sm font-heading font-bold text-slate-900">
                  รายการหนี้ในแผนจำลอง — ครบทุกรายการจากตารางลำดับปลดหนี้ ({simulation.includedCount}/{simulation.totalPortfolioCount} รายการ)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  เลือกหรือตัดรายการ แก้ยอดหนี้คงเหลือจำลอง (เช่น ใส่ยอดปิดบัญชีจริงของหนี้ต่อเนื่อง) โปะเพิ่มรายตัว หรือปักหมุดปิดก่อน (#1)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={selectAllItems}
                  className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-heading font-medium text-slate-700 transition"
                >
                  เลือกครบทุกรายการ
                </button>
                <button
                  type="button"
                  onClick={selectFiniteOnly}
                  className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-100 text-[11px] font-heading font-medium text-slate-700 transition"
                >
                  เฉพาะที่มีกำหนดปิด
                </button>
                <button
                  type="button"
                  onClick={resetSimulationOverrides}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-[11px] font-heading font-medium transition ${
                    hasCustomOverrides
                      ? 'border-[#006A63]/40 bg-[#E6F3F2] text-[#006A63] hover:bg-[#d5ecea]'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>รีเซ็ตค่าจำลอง</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 text-[11px] font-heading border-b border-slate-200">
                    <th className="py-2.5 px-2.5 text-center whitespace-nowrap">
                      ร่วมจำลอง
                    </th>
                    <th className="py-2.5 px-3 whitespace-nowrap">
                      # / รายการหนี้
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      ยอดหนี้จำลอง (บาท)
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      ค่างวด/ด.
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      โปะเพิ่มเฉพาะตัว (บาท/ด.)
                    </th>
                    <th className="py-2.5 px-2.5 text-center whitespace-nowrap">
                      โฟกัสก่อน
                    </th>
                    <th className="py-2.5 px-3 text-right whitespace-nowrap">
                      ผลเดิม → ผลจำลอง
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {simulation.itemResults.map((item) => {
                    const ov = itemOverrides[item.id];
                    const hasCustomBal =
                      typeof ov?.customBalance === 'number' &&
                      Number.isFinite(ov.customBalance);
                    const balInputVal = hasCustomBal
                      ? String(ov?.customBalance ?? '')
                      : String(item.portfolioBalance);

                    return (
                      <tr
                        key={item.id}
                        className={`transition ${
                          item.included
                            ? item.pinnedFirst
                              ? 'bg-[#E6F3F2]/35'
                              : 'hover:bg-slate-50/70'
                            : 'bg-slate-50/80 opacity-60'
                        }`}
                      >
                        <td className="py-2.5 px-2.5 text-center">
                          <input
                            type="checkbox"
                            checked={item.included}
                            onChange={() => toggleItemIncluded(item.id)}
                            aria-label={`เลือกจำลอง ${item.name}`}
                            className="w-4 h-4 rounded border-slate-300 text-[#006A63] focus:ring-[#006A63] cursor-pointer"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-num text-xs font-bold text-slate-400">
                              #{item.rank}
                            </span>
                            <span className="font-heading font-semibold text-slate-900">
                              {item.name}
                            </span>
                            <span
                              className={`text-[10px] font-heading px-1.5 py-0.5 rounded border ${
                                item.sourceType === 'credit-card'
                                  ? 'bg-[#E6F3F2] border-[#006A63]/20 text-[#006A63]'
                                  : 'bg-slate-100 border-slate-200 text-slate-600'
                              }`}
                            >
                              {item.sourceType === 'credit-card'
                                ? 'บัตรเครดิต'
                                : 'ผ่อนหนี้'}
                            </span>
                            {item.hasOpenEnd && (
                              <span className="text-[10px] font-heading px-1.5 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-800">
                                ต่อเนื่อง · แก้ยอดจำลองได้
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex flex-col items-end gap-0.5">
                            <input
                              type="number"
                              min={0}
                              step={500}
                              value={balInputVal}
                              onChange={(e) =>
                                setItemCustomBalance(item.id, e.target.value)
                              }
                              aria-label={`ยอดหนี้จำลอง ${item.name}`}
                              className={`w-28 rounded-md border px-2 py-1 text-right text-xs font-num font-semibold focus:outline-none focus:border-[#006A63] ${
                                hasCustomBal
                                  ? 'border-[#006A63] bg-[#E6F3F2]/40 text-[#004D48]'
                                  : 'border-slate-200 bg-white text-slate-800'
                              }`}
                            />
                            <div className="flex items-center gap-1.5 text-[10px] font-heading">
                              {hasCustomBal ? (
                                <>
                                  <span className="text-[#006A63] font-medium">
                                    กำหนดเอง
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setItemCustomBalance(item.id, '')
                                    }
                                    className="text-slate-500 underline hover:text-slate-800"
                                  >
                                    ใช้ยอดตาราง
                                  </button>
                                </>
                              ) : (
                                <span className="text-slate-400">จากตาราง</span>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-num font-semibold text-slate-800 whitespace-nowrap">
                          ฿{fmt(item.monthlyPayment)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <input
                            type="number"
                            min={0}
                            step={100}
                            value={item.extraMonthly}
                            disabled={!item.included}
                            onChange={(e) =>
                              setItemExtraMonthly(
                                item.id,
                                Number(e.target.value) || 0
                              )
                            }
                            aria-label={`โปะเพิ่มเฉพาะ ${item.name}`}
                            className="w-24 rounded-md border border-slate-200 bg-white px-2 py-1 text-right text-xs font-num font-semibold text-[#006A63] focus:outline-none focus:border-[#006A63] disabled:bg-slate-100 disabled:text-slate-400"
                          />
                        </td>
                        <td className="py-2.5 px-2.5 text-center">
                          <button
                            type="button"
                            onClick={() => toggleItemPinnedFirst(item.id)}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-heading font-semibold transition whitespace-nowrap ${
                              item.pinnedFirst
                                ? 'border-[#006A63] bg-[#006A63] text-white'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                            }`}
                          >
                            <Pin className="w-3 h-3" />
                            <span>{item.pinnedFirst ? 'ปักหมุด #1' : 'ทั่วไป'}</span>
                          </button>
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          {!item.included ? (
                            <span className="text-[11px] font-heading text-slate-400">
                              ไม่ได้นำเข้าจำลอง
                            </span>
                          ) : (
                            <div className="space-y-0.5">
                              <div className="text-xs font-heading font-semibold text-slate-800">
                                <span className="text-slate-400 font-normal">
                                  {item.baselinePayoffMonth || '> 120 ด.'}
                                </span>{' '}
                                →{' '}
                                <span className="text-[#006A63]">
                                  {item.simulatedPayoffMonth
                                    ? `${item.simulatedPayoffMonth} (${item.simulatedPayoffMonths} ด.)`
                                    : '> 120 ด.'}
                                </span>
                              </div>
                              {item.monthsSaved > 0 ? (
                                <span className="inline-block text-[10px] font-heading font-semibold px-1.5 py-0.5 rounded bg-emerald-50 text-[#0F766E] border border-emerald-200">
                                  เร็วขึ้น {item.monthsSaved} เดือน
                                </span>
                              ) : (
                                <span className="text-[10px] font-heading text-slate-400">
                                  ปิดตามแผนปกติ
                                </span>
                              )}
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Section 3: Live Dynamic Debt Priority Table */}
      <div className="bg-white rounded-xl p-5 sm:p-6 border border-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
          <div>
            <h2 className="text-base sm:text-lg font-heading font-bold text-slate-900 flex items-center gap-2">
              <Flame className="w-4 h-4 text-orange-600" />
              <span>ลำดับความสำคัญในการปลดหนี้ (ดึงจากบัตรและภาระผ่อนจริง)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              เรียงลำดับอัตโนมัติตามจุดเสี่ยงวงเงิน งวดที่ใกล้หมด และยอดปิดจบไว พร้อมเชื่อมตรงกับผลจำลอง What-If ทุกรายการ
            </p>
          </div>
          {debts.length > 0 && (
            <div className="flex flex-wrap items-center gap-3 text-xs font-heading text-slate-600">
              <span>
                หนี้คงค้างรวม:{' '}
                <strong className="font-num text-slate-900">
                  ฿{fmt(totalDebtBalance)}
                </strong>
              </span>
              <span>
                จ่ายต่อเดือน:{' '}
                <strong className="font-num text-[#006A63]">
                  ฿{fmt(totalDebtMonthlyPayment)}
                </strong>
              </span>
            </div>
          )}
        </div>

        {debts.length === 0 ? (
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-6 text-center space-y-1.5">
            <CheckCircle2 className="w-7 h-7 text-[#0F766E] mx-auto" />
            <div className="text-sm font-heading font-bold text-[#0F766E]">
              ไม่พบภาระหนี้หรือยอดผ่อนคงค้างในแผนปัจจุบัน
            </div>
            <p className="text-xs text-slate-600">
              กระแสเงินสดคงเหลือของคุณพร้อมสำหรับจัดสรรเข้าหมวดออมและลงทุนได้เต็มที่
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-slate-800 text-white text-xs font-heading">
                  <th className="py-2.5 px-3 rounded-tl-lg text-center">อันดับ</th>
                  <th className="py-2.5 px-3">รายการหนี้ / บัตร</th>
                  <th className="py-2.5 px-3 text-right">ยอดค้างคงเหลือ</th>
                  <th className="py-2.5 px-3 text-right">ค่างวด/เดือน</th>
                  <th className="py-2.5 px-3">เหลืออีก / คาดการณ์หมด</th>
                  <th className="py-2.5 px-3">ผลจำลอง What-If</th>
                  <th className="py-2.5 px-3">ระดับความเร่งด่วน</th>
                  <th className="py-2.5 px-3 rounded-tr-lg">กลยุทธ์แนะนำ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {debts.map((d) => {
                  const simItem = itemResultMap.get(d.id);
                  return (
                    <tr
                      key={d.id}
                      className={`hover:bg-slate-50 ${
                        simItem?.pinnedFirst ? 'bg-[#E6F3F2]/30' : ''
                      }`}
                    >
                      <td className="py-2.5 px-3 text-center font-num font-bold text-slate-700">
                        {d.rank}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium text-slate-900">
                            {d.name}
                          </span>
                          <span
                            className={`text-[10px] font-heading px-1.5 py-0.5 rounded border ${
                              d.sourceType === 'credit-card'
                                ? 'bg-[#E6F3F2] border-[#006A63]/20 text-[#006A63]'
                                : 'bg-slate-100 border-slate-200 text-slate-600'
                            }`}
                          >
                            {d.sourceType === 'credit-card'
                              ? 'บัตรเครดิต'
                              : 'ผ่อนหนี้'}
                          </span>
                          {d.isOverLimit && (
                            <span className="text-[10px] font-heading font-semibold px-1.5 py-0.5 rounded bg-orange-50 border border-orange-200 text-orange-700">
                              เกินวงเงิน
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {d.type}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-num font-semibold text-slate-900">
                        <div>฿{fmt(d.remainingBalance)}</div>
                        {typeof d.utilizationPct === 'number' &&
                          d.utilizationPct > 0 && (
                            <div className="text-[10px] text-slate-500 font-heading">
                              ใช้วงเงิน {d.utilizationPct.toFixed(0)}%
                            </div>
                          )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-num font-semibold text-slate-900">
                        ฿{fmt(d.monthlyPayment)}
                      </td>
                      <td className="py-2.5 px-3 text-xs font-heading text-slate-700 whitespace-nowrap">
                        {d.hasOpenEnd ? (
                          <span className="text-slate-500">
                            ต่อเนื่อง (ไม่กำหนดสิ้นสุด)
                          </span>
                        ) : d.remainingMonths !== null && d.remainingMonths > 0 ? (
                          <span>
                            อีก{' '}
                            <strong className="font-num text-slate-900">
                              {d.remainingMonths}
                            </strong>{' '}
                            เดือน
                            {d.estimatedEndMonth && (
                              <span className="text-[#006A63] font-semibold">
                                {' '}
                                ({d.estimatedEndMonth})
                              </span>
                            )}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-xs font-heading whitespace-nowrap">
                        {!simItem ? (
                          <span className="text-slate-400">—</span>
                        ) : !simItem.included ? (
                          <div className="space-y-1">
                            <div className="text-[11px] text-slate-400">
                              ไม่ได้เลือกจำลอง
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleItemIncluded(d.id)}
                              className="px-2 py-0.5 rounded border border-slate-200 bg-white hover:bg-slate-100 text-[10px] font-heading font-semibold text-slate-700"
                            >
                              นำเข้าจำลอง
                            </button>
                          </div>
                        ) : (
                          <div className="space-y-1">
                            <div className="text-xs font-semibold text-[#006A63]">
                              จบ {simItem.simulatedPayoffMonth || '> 120 ด.'}
                              {simItem.monthsSaved > 0 && (
                                <span className="ml-1 text-[#0F766E]">
                                  (-{simItem.monthsSaved} ด.)
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleItemPinnedFirst(d.id)}
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[10px] font-heading font-semibold transition ${
                                simItem.pinnedFirst
                                  ? 'border-[#006A63] bg-[#006A63] text-white'
                                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                              }`}
                            >
                              <Pin className="w-2.5 h-2.5" />
                              <span>
                                {simItem.pinnedFirst
                                  ? 'กำลังโฟกัส #1'
                                  : 'โปะตัวนี้ก่อน'}
                              </span>
                            </button>
                          </div>
                        )}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-xs font-heading whitespace-nowrap ${urgencyBadgeClass(
                          d.urgencyLevel
                        )}`}
                      >
                        {d.urgency}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">
                        {d.strategy}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
};
