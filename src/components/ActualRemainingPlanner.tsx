import React, { useEffect, useState } from 'react';
import { CalendarClock, RotateCcw, Wallet } from 'lucide-react';
import { computeNextPaydayPlan, fmt } from '../data/defaultBudget';

interface ActualRemainingPlannerProps {
  month: string;
  calculatedNet: number;
  calculatedCashInHand: number;
  pendingSalaryTotal?: number;
  unpaidTotal: number;
  manualActualRemaining: number | null;
  rolloverFromPrevMonth?: number;
  rolloverSourceMonth?: string | null;
  onUpdateManualActualRemaining: (amount: number | null) => void;
}

export const ActualRemainingPlanner: React.FC<ActualRemainingPlannerProps> = ({
  month,
  calculatedNet,
  calculatedCashInHand,
  pendingSalaryTotal = 0,
  unpaidTotal,
  manualActualRemaining,
  rolloverFromPrevMonth = 0,
  rolloverSourceMonth = null,
  onUpdateManualActualRemaining,
}) => {
  const [targetCycle, setTargetCycle] = useState<'auto' | '14' | '29'>('auto');
  const [deductUnpaidBills, setDeductUnpaidBills] = useState(false);
  const [draftValue, setDraftValue] = useState<string>(
    manualActualRemaining !== null ? String(manualActualRemaining) : ''
  );

  useEffect(() => {
    setDraftValue(
      manualActualRemaining !== null ? String(manualActualRemaining) : ''
    );
  }, [manualActualRemaining, month]);

  const isManual = manualActualRemaining !== null;
  const hasPendingSalary = pendingSalaryTotal > 0;
  const autoBaseRemaining = hasPendingSalary ? calculatedCashInHand : calculatedNet;
  const activeBaseRemaining = isManual ? manualActualRemaining : autoBaseRemaining;
  const spendableBeforeCycle =
    isManual && deductUnpaidBills
      ? activeBaseRemaining - unpaidTotal
      : activeBaseRemaining;

  const paydayPlan = computeNextPaydayPlan(new Date(), targetCycle);
  const dailyAllowance = spendableBeforeCycle / paydayPlan.daysUntilPayday;
  const weeklyAllowance =
    paydayPlan.daysUntilPayday >= 7
      ? spendableBeforeCycle / (paydayPlan.daysUntilPayday / 7)
      : spendableBeforeCycle;
  const unrecordedDiff = isManual
    ? Math.round((calculatedCashInHand - manualActualRemaining) * 100) / 100
    : 0;

  const handleInputChange = (raw: string) => {
    setDraftValue(raw);
    const trimmed = raw.trim();
    if (trimmed === '') {
      onUpdateManualActualRemaining(null);
      return;
    }
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) {
      onUpdateManualActualRemaining(Math.round(parsed * 100) / 100);
    }
  };

  const handleInputBlur = () => {
    const trimmed = draftValue.trim();
    if (trimmed === '') {
      onUpdateManualActualRemaining(null);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setDraftValue(
        manualActualRemaining !== null ? String(manualActualRemaining) : ''
      );
      return;
    }
    const clean = Math.round(parsed * 100) / 100;
    setDraftValue(String(clean));
    onUpdateManualActualRemaining(clean);
  };

  return (
    <div className="bg-white rounded-xl p-4 sm:p-5 border border-slate-200">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-3.5 sm:pb-4 border-b border-slate-100">
        <div>
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#006A63] shrink-0" />
            <h2 className="text-sm sm:text-base font-heading font-bold text-slate-900">
              วางแผนเงินเหลือใช้จริง · {month} (ถึงเงินเดือนรอบ 14 / 29)
            </h2>
          </div>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
            ระบุยอดเงินที่เหลือใช้จริงในบัญชี/ในมือได้เอง (กรณีไม่ได้จดรายจ่ายครบทุกรายการ) เพื่อคำนวณงบใช้รายวันจนกว่าเงินเดือนรอบถัดไปจะออก
          </p>
        </div>

        <div className="grid grid-cols-3 sm:flex sm:flex-wrap items-center gap-1.5 shrink-0 w-full lg:w-auto">
          {(
            [
              { key: 'auto', label: 'รอบถัดไปอัตโนมัติ', mobileLabel: 'อัตโนมัติ' },
              { key: '14', label: 'ถึงรอบวันที่ 14', mobileLabel: 'ถึงวันที่ 14' },
              { key: '29', label: 'ถึงรอบวันที่ 29', mobileLabel: 'ถึงวันที่ 29' },
            ] as const
          ).map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => setTargetCycle(opt.key)}
              className={`px-2 sm:px-3 py-2 sm:py-1.5 min-h-[38px] sm:min-h-0 rounded-lg text-xs font-heading font-medium whitespace-nowrap text-center transition border ${
                targetCycle === opt.key
                  ? 'bg-[#006A63] text-white border-[#006A63]'
                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
              }`}
            >
              <span className="sm:hidden">{opt.mobileLabel}</span>
              <span className="hidden sm:inline">{opt.label}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 sm:gap-4 pt-3.5 sm:pt-4">
        {/* Input / Override Actual Remaining */}
        <div className="lg:col-span-5 p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor={`manual-remaining-${month}`}
              className="text-xs font-heading font-semibold text-slate-700"
            >
              จำนวนเงินที่เหลือใช้จริงในมือ / บัญชี (บาท)
            </label>
            {isManual && (
              <button
                type="button"
                onClick={() => {
                  setDraftValue('');
                  onUpdateManualActualRemaining(null);
                }}
                className="inline-flex items-center gap-1 text-[11px] font-heading font-medium text-[#006A63] hover:underline whitespace-nowrap py-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>ใช้ค่าคำนวณอัตโนมัติ</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <input
              id={`manual-remaining-${month}`}
              type="number"
              inputMode="decimal"
              step="0.01"
              value={draftValue}
              onChange={(e) => handleInputChange(e.target.value)}
              onBlur={handleInputBlur}
              placeholder={`คำนวณจากระบบ: ${autoBaseRemaining.toFixed(0)}`}
              className="w-full min-h-[44px] bg-white border border-slate-300 rounded-lg px-3.5 py-2 text-lg font-num font-bold text-slate-900 focus:outline-none focus:border-[#006A63]"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-num">
            {isManual ? (
              <>
                <span className="text-[#006A63] font-heading font-medium">
                  หัก/เพิ่มอัตโนมัติเมื่อจดรายรับ-จ่ายใหม่ · คาดการณ์จบเดือน ฿{fmt(calculatedNet)}
                </span>
                {Math.abs(unrecordedDiff) >= 1 && (
                  <span className="text-slate-500">
                    {unrecordedDiff > 0
                      ? `จ่ายนอกรายการ ~฿${fmt(unrecordedDiff)}`
                      : `เกินยอดในมือ +฿${fmt(Math.abs(unrecordedDiff))}`}
                  </span>
                )}
              </>
            ) : hasPendingSalary ? (
              <span className="text-slate-600 font-heading">
                คิดจากเงินที่เข้าแล้วในมือตอนนี้ (฿{fmt(calculatedCashInHand)}) · ยังไม่รวมเงินรอบ 14/29 ที่รอเข้า (จบเดือน ฿{fmt(calculatedNet)})
              </span>
            ) : (
              <span className="text-slate-500 font-heading">
                กำลังใช้ยอดคำนวณอัตโนมัติ (รับ − จ่ายทั้งหมด) · พิมพ์ตัวเลขเพื่อกำหนดยอดจริงได้ทันที
              </span>
            )}
          </div>
          {rolloverFromPrevMonth > 0 && rolloverSourceMonth && (
            <div className="text-[11px] font-heading text-[#006A63] bg-[#E6F3F2]/75 border border-[#006A63]/20 rounded-md px-2.5 py-1.5">
              รวมยอดยกมาจาก {rolloverSourceMonth} แล้ว{' '}
              <span className="font-num font-semibold">+฿{fmt(rolloverFromPrevMonth)}</span>
            </div>
          )}

          {isManual && unpaidTotal > 0 && (
            <label className="pt-2 border-t border-slate-200/80 flex items-center gap-2.5 min-h-[36px] text-xs font-heading text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={deductUnpaidBills}
                onChange={(e) => setDeductUnpaidBills(e.target.checked)}
                className="w-4 h-4 accent-[#006A63] rounded shrink-0"
              />
              <span>
                กันยอดบิลรอชำระเดือนนี้ (฿{fmt(unpaidTotal)}) ออกก่อนหารงบรายวัน
              </span>
            </label>
          )}
        </div>

        {/* Payday Countdown & Daily Budget Plan */}
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3">
          <div className="p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between">
            <div className="flex items-center gap-1.5 text-xs font-heading text-slate-500">
              <CalendarClock className="w-3.5 h-3.5 text-[#006A63]" />
              <span>นับถอยหลังเงินเดือนออก</span>
            </div>
            <div className="mt-2">
              <div className="text-xl sm:text-2xl font-num font-bold text-slate-900">
                {paydayPlan.daysUntilPayday} วัน
              </div>
              <div className="text-xs font-heading text-slate-600 mt-1">
                ถึงรอบวันที่ {paydayPlan.targetDateLabel}
              </div>
            </div>
            <div className="text-[11px] font-heading text-slate-400 mt-2">
              วันนี้ {paydayPlan.todayLabel}
            </div>
          </div>

          <div
            className={`p-3.5 sm:p-4 rounded-xl border flex flex-col justify-between ${
              dailyAllowance < 0
                ? 'bg-orange-50/80 border-orange-300'
                : 'bg-[#E6F3F2]/80 border-[#006A63]/35'
            }`}
          >
            <div
              className={`text-xs font-heading font-semibold ${
                dailyAllowance < 0 ? 'text-orange-800' : 'text-[#006A63]'
              }`}
            >
              งบใช้ได้เฉลี่ยต่อวัน
            </div>
            <div className="mt-2">
              <div
                className={`text-xl sm:text-2xl font-num font-bold ${
                  dailyAllowance < 0 ? 'text-orange-700' : 'text-[#006A63]'
                }`}
              >
                {dailyAllowance < 0 ? '-฿' : '฿'}
                {fmt(Math.abs(dailyAllowance))}
                <span className="text-xs font-heading font-medium"> / วัน</span>
              </div>
              <div className="text-xs font-num text-slate-600 mt-1">
                จากยอดใช้ได้จริง {spendableBeforeCycle < 0 ? '-฿' : '฿'}
                {fmt(Math.abs(spendableBeforeCycle))}
              </div>
            </div>
            <div className="text-[11px] font-heading text-slate-600 mt-2">
              {deductUnpaidBills && unpaidTotal > 0
                ? 'กันบิลรอชำระออกแล้ว'
                : 'หารด้วยจำนวนวันถึงรอบเงินเดือนออก'}
            </div>
          </div>

          <div className="p-3.5 sm:p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-col justify-between">
            <div className="text-xs font-heading text-slate-500">
              {paydayPlan.daysUntilPayday >= 7
                ? 'งบเฉลี่ยต่อสัปดาห์ (7 วัน)'
                : 'งบรวมช่วงที่เหลือถึงวันออก'}
            </div>
            <div className="mt-2">
              <div
                className={`text-xl sm:text-2xl font-num font-bold ${
                  weeklyAllowance < 0 ? 'text-orange-700' : 'text-slate-900'
                }`}
              >
                {weeklyAllowance < 0 ? '-฿' : '฿'}
                {fmt(Math.abs(weeklyAllowance))}
              </div>
              <div className="text-xs font-heading text-slate-600 mt-1">
                {dailyAllowance < 0
                  ? 'ติดลบ แนะนำชะลอรายจ่ายไม่จำเป็น'
                  : `ควบคุมไม่เกิน ฿${fmt(Math.max(0, dailyAllowance))}/วัน`}
              </div>
            </div>
            <div className="text-[11px] font-heading text-slate-400 mt-2">
              รอบเงินเดือนวันที่ 14 และ 29
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
