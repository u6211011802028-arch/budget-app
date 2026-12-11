export type BudgetCategory =
  | 'ค่าใช้จ่ายจำเป็น (40%)'
  | 'สร้างความมั่งคั่ง (30%)'
  | 'ความต้องการส่วนตัว (20%)'
  | 'บริจาค / การกุศล (10%)'
  | 'ภาระผ่อนหนี้ (30%)'
  | 'เงินออม + ลงทุน (20%)'
  | 'เงินใช้ส่วนตัว (10%)';

export interface ExtraIncomeItem {
  name: string;
  amount: number;
}

export interface MonthIncome {
  salary: number;
  salary29?: number;
  side: number;
  extras: ExtraIncomeItem[];
  socialSecurity?: number;
  providentFund?: number;
  manualActualRemaining?: number | null;
  salary14Received?: boolean | null;
  salary29Received?: boolean | null;
}

export type EssentialSubcategory =
  | 'ค่าอาหาร / น้ำ / ขนม'
  | 'ค่าน้ำมัน'
  | 'จำเป็นอื่นๆ';

export interface ExpenseItem {
  id: number;
  name: string;
  note: string;
  category: BudgetCategory;
  subCategory?: EssentialSubcategory;
  amounts: Record<string, number>;
  paid: Record<string, boolean>;
  dates?: Record<string, string>;
  recurringEndMonth?: string;
  settledInMonth?: Record<string, string>;
}

export type ActiveTab = 'dashboard' | 'transactions' | 'cards' | 'projection';

export interface TargetPercentages {
  essential: number;
  debt: number;
  savings: number;
  personal: number;
}

export type DefaultCreditCardId =
  | 'bluecard'
  | 'kbank1'
  | 'kbank2'
  | 'ktc'
  | 'central1'
  | 'central2';

export type CreditCardId = DefaultCreditCardId | (string & {});

export type CreditCardBalanceMode = 'schedule' | 'custom';

export interface CreditCardInstallment {
  id: string;
  itemName: string;
  totalPrice: number;
  totalMonths: number;
  monthlyAmount: number;
  paidMonths: number;
  startMonth?: string;
  isZeroInterest: boolean;
  deductFromLimit?: boolean;
  syncedToSchedule?: boolean;
  paidScheduleMonths?: string[];
}

export interface CreditCardConfig {
  id: CreditCardId;
  name: string;
  issuerLabel: string;
  creditLimit: number;
  balanceMode: CreditCardBalanceMode;
  customBalance: number;
  accentColor: string;
  installments?: CreditCardInstallment[];
  isCustom?: boolean;
  linkedExpenseId?: number | null;
  linkedExpenseName?: string;
  minimumPayment?: number;
  interestRate?: number;
  isMinimumPayMode?: boolean;
}

export type CardAllocationStrategy = 'avalanche' | 'snowball' | 'balanced';

export type CardAllocationBudgetMode = 'auto_cashflow' | 'extra' | 'total';

export interface CardAllocationNonCardExpenseSummary {
  id: number;
  name: string;
  category: BudgetCategory;
  amount: number;
  isPaid: boolean;
  isCarryOver?: boolean;
}

export interface CardAllocationCashflowContext {
  month: string;
  totalAvailableIncome: number;
  nonCardExpensesTotal: number;
  nonCardPaidTotal: number;
  nonCardUnpaidTotal: number;
  nonCardCount: number;
  alreadyPaidCardTotalExcluded: number;
  reserveBuffer: number;
  rawAffordableAfterOtherExpenses: number;
  affordableCardBudget: number;
  affordableExtraAboveMin: number;
  projectedNetAfterPlan: number;
  canCoverAllMinimums: boolean;
  isPlanOverAffordableBudget: boolean;
  excessOverAffordableBudget: number;
  topNonCardExpenses: CardAllocationNonCardExpenseSummary[];
}

export interface CardAllocationItem {
  cardId: CreditCardId;
  cardName: string;
  issuerLabel: string;
  accentColor: string;
  usedAmount: number;
  creditLimit: number;
  utilizationPct: number;
  isActiveMonthPaid: boolean;
  isEligibleForAllocation: boolean;
  minimumAmount: number;
  isConfiguredMinimum: boolean;
  interestRatePct: number;
  isPayingMinimum: boolean;
  currentPayment: number;
  recommendedTotal: number;
  recommendedExtraAboveMin: number;
  deltaFromCurrent: number;
  benchmarkExtraAboveMin: number;
  benchmarkTotal: number;
  minOnlyMonths: number;
  minOnlyInterest: number;
  minOnlyNeverEnds: boolean;
  recommendedMonths: number;
  recommendedInterest: number;
  recommendedNeverEnds: boolean;
  benchmarkMonths: number;
  benchmarkInterest: number;
  monthsSaved: number;
  interestSaved: number;
  benchmarkMonthsSaved: number;
  benchmarkInterestSaved: number;
  priorityOrder: number;
  reasonText: string;
  warningText: string | null;
}

export interface CardAllocationPlan {
  strategy: CardAllocationStrategy;
  budgetInput: number;
  totalMinimumRequired: number;
  totalCurrentPayment: number;
  totalAllocated: number;
  budgetGapOrSurplus: number;
  minimumPayingCount: number;
  totalExtraAboveMin: number;
  totalInterestSaved: number;
  maxMonthsSaved: number;
  hasShortfall: boolean;
  cashflowContext: CardAllocationCashflowContext;
  items: CardAllocationItem[];
}

export interface BudgetState {
  months: string[];
  activeMonth: string;
  activeTab: ActiveTab;
  incomes: Record<string, MonthIncome>;
  expenses: ExpenseItem[];
  targetPercentages?: TargetPercentages;
  creditCards?: CreditCardConfig[];
}

export interface MonthExpenseView extends ExpenseItem {
  amount: number;
  isPaid: boolean;
  expenseDate?: string;
  sourceMonth?: string;
  isCarryOver?: boolean;
  carryOverKey?: string;
}

export interface DebtPriorityItem {
  id: string;
  rank: number;
  name: string;
  sourceType: 'credit-card' | 'expense-debt';
  monthlyPayment: number;
  remainingBalance: number;
  remainingMonths: number | null;
  estimatedEndMonth: string | null;
  hasOpenEnd?: boolean;
  utilizationPct?: number;
  isOverLimit?: boolean;
  type: string;
  urgency: string;
  urgencyLevel: 'critical' | 'high' | 'medium' | 'normal' | 'positive';
  strategy: string;
  isActiveMonthPaid?: boolean;
  annualInterestRate?: number;
}

export interface RecoveryRoadmapStep {
  step: string;
  title: string;
  desc: string;
  highlight: boolean;
}

export interface MonthCashflowInfo {
  month: string;
  newIncomeTotal: number;
  rolloverFromPrevMonth: number;
  rolloverSourceMonth: string | null;
  rolloverSourceType: 'manual' | 'calculated' | 'none';
  totalWithRollover: number;
  regularExpenseTotal: number;
  carryOverExpenseTotal: number;
  totalExpense: number;
  calculatedNet: number;
  manualActualRemaining: number | null;
  effectiveRemaining: number;
}

export interface ProjectionMonthRow {
  month: string;
  isExisting: boolean;
  isFutureSimulated: boolean;
  categoryTotals: Record<BudgetCategory, number>;
  regularExpenseTotal: number;
  carryOverExpenseTotal: number;
  totalExpense: number;
  newIncomeTotal: number;
  deductionsTotal: number;
  rolloverFromPrevMonth: number;
  rolloverSourceMonth: string | null;
  rolloverSourceType: 'manual' | 'calculated' | 'none';
  totalAvailableIncome: number;
  calculatedNet: number;
  manualActualRemaining: number | null;
  effectiveRemaining: number;
  cumulativeNetSurplus: number;
  remainingTotalDebt: number;
  freedMonthlyCashflow: number;
  endingDebtsHere: { name: string; freedMonthly: number }[];
}

export interface DebtSimulationItemOverride {
  included?: boolean;
  customBalance?: number | null;
  extraMonthly?: number;
  pinnedFirst?: boolean;
}

export interface DebtSimulationPerItemResult {
  id: string;
  name: string;
  rank: number;
  sourceType: 'credit-card' | 'expense-debt';
  hasOpenEnd: boolean;
  included: boolean;
  portfolioBalance: number;
  effectiveBalance: number;
  monthlyPayment: number;
  annualInterestRate: number;
  extraMonthly: number;
  pinnedFirst: boolean;
  baselinePayoffMonths: number | null;
  baselinePayoffMonth: string | null;
  simulatedPayoffMonths: number | null;
  simulatedPayoffMonth: string | null;
  monthsSaved: number;
  baselineTotalInterest: number;
  simulatedTotalInterest: number;
  interestSaved: number;
}

export interface DebtSimulationResult {
  baselinePayoffMonths: number | null;
  simulatedPayoffMonths: number | null;
  monthsSaved: number;
  baselineDebtFreeMonth: string | null;
  simulatedDebtFreeMonth: string | null;
  baselineTotalInterest: number;
  simulatedTotalInterest: number;
  totalInterestSaved: number;
  nextPayoffShift: {
    name: string;
    baselineMonth: string | null;
    simulatedMonth: string | null;
    monthsEarlier: number;
  } | null;
  totalFiniteDebt: number;
  totalAllPortfolioDebt: number;
  includedCount: number;
  totalPortfolioCount: number;
  totalMonthlyDebtPayment: number;
  simulatedExtraBudget: number;
  horizonCashGain: number;
  itemResults: DebtSimulationPerItemResult[];
  monthlyComparison: {
    month: string;
    baselineRemainingDebt: number;
    simulatedRemainingDebt: number;
    baselineCumulativeCash: number;
    simulatedCumulativeCash: number;
  }[];
}

export interface SheetTabInfo {
  sheetId: number;
  title: string;
}

export interface SheetConnection {
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  sheets: SheetTabInfo[];
  selectedSheetTitle: string;
  detectedFormat: 'matrix' | 'transactions';
  lastSyncedAt: string | null;
  autoRefreshSec: number; // 0 = manual, 15, 30, 60
  autoSave?: boolean;
}
