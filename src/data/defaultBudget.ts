import {
  BudgetCategory,
  BudgetState,
  CardAllocationBudgetMode,
  CardAllocationCashflowContext,
  CardAllocationItem,
  CardAllocationNonCardExpenseSummary,
  CardAllocationPlan,
  CardAllocationStrategy,
  CreditCardConfig,
  CreditCardId,
  CreditCardInstallment,
  DebtPriorityItem,
  DebtSimulationItemOverride,
  DebtSimulationPerItemResult,
  DebtSimulationResult,
  EssentialSubcategory,
  ExpenseItem,
  MonthCashflowInfo,
  MonthExpenseView,
  MonthIncome,
  ProjectionMonthRow,
  RecoveryRoadmapStep,
  TargetPercentages,
} from '../types/budget';

export const STORAGE_KEY = 'thai_budget_40_30_20_10_v3';

export const DEFAULT_TARGET_PERCENTAGES: TargetPercentages = {
  essential: 40,
  debt: 30,
  savings: 20,
  personal: 10,
};

export function resolveTargetPercentages(
  tp?: Partial<TargetPercentages> | null
): TargetPercentages {
  const pick = (val: unknown, fallback: number) => {
    const n = Number(val);
    return typeof val === 'number' && Number.isFinite(n) && n >= 0 && n <= 100
      ? Math.round(n * 10) / 10
      : fallback;
  };
  return {
    essential: pick(tp?.essential, DEFAULT_TARGET_PERCENTAGES.essential),
    debt: pick(tp?.debt, DEFAULT_TARGET_PERCENTAGES.debt),
    savings: pick(tp?.savings, DEFAULT_TARGET_PERCENTAGES.savings),
    personal: pick(tp?.personal, DEFAULT_TARGET_PERCENTAGES.personal),
  };
}

export const BUDGET_CATEGORIES: {
  key: keyof TargetPercentages;
  name: BudgetCategory;
  displayLabel: string;
  shortPrefix: string;
  shortName: string;
  targetPct: number;
  isSavings: boolean;
  color: string;
}[] = [
  {
    key: 'essential',
    name: 'ค่าใช้จ่ายจำเป็น (40%)',
    displayLabel: 'ค่าใช้จ่ายจำเป็น',
    shortPrefix: 'จำเป็น',
    shortName: 'จำเป็น (40%)',
    targetPct: 0.4,
    isSavings: false,
    color: '#006A63',
  },
  {
    key: 'debt',
    name: 'ภาระผ่อนหนี้ (30%)',
    displayLabel: 'ภาระผ่อนหนี้',
    shortPrefix: 'ผ่อนหนี้',
    shortName: 'ผ่อนหนี้ (30%)',
    targetPct: 0.3,
    isSavings: false,
    color: '#EA580C',
  },
  {
    key: 'savings',
    name: 'เงินออม + ลงทุน (20%)',
    displayLabel: 'เงินออม + ลงทุน',
    shortPrefix: 'ออม+ลงทุน',
    shortName: 'ออม+ลงทุน (20%)',
    targetPct: 0.2,
    isSavings: true,
    color: '#0284C7',
  },
  {
    key: 'personal',
    name: 'เงินใช้ส่วนตัว (10%)',
    displayLabel: 'เงินใช้ส่วนตัว',
    shortPrefix: 'ส่วนตัว',
    shortName: 'ส่วนตัว (10%)',
    targetPct: 0.1,
    isSavings: false,
    color: '#D97706',
  },
];

export const EXPENSE_CATEGORY_OPTIONS: {
  name: BudgetCategory;
  label: string;
}[] = [
  { name: 'ค่าใช้จ่ายจำเป็น (40%)', label: 'ค่าใช้จ่ายจำเป็น (40%)' },
  { name: 'ภาระผ่อนหนี้ (30%)', label: 'ภาระผ่อนหนี้ (30%)' },
  { name: 'เงินออม + ลงทุน (20%)', label: 'เงินออม + ลงทุน (20%)' },
  { name: 'เงินใช้ส่วนตัว (10%)', label: 'เงินใช้ส่วนตัว (10%)' },
];

export const ESSENTIAL_SUBCATEGORIES: {
  key: EssentialSubcategory;
  label: string;
  shortLabel: string;
  color: string;
}[] = [
  {
    key: 'ค่าอาหาร / น้ำ / ขนม',
    label: 'ค่าอาหาร / น้ำ / ขนม',
    shortLabel: 'อาหาร/น้ำ/ขนม',
    color: '#059669',
  },
  {
    key: 'ค่าน้ำมัน',
    label: 'ค่าน้ำมัน',
    shortLabel: 'ค่าน้ำมัน',
    color: '#0891B2',
  },
  {
    key: 'จำเป็นอื่นๆ',
    label: 'จำเป็นอื่นๆ (น้ำ/ไฟ/เน็ต ฯลฯ)',
    shortLabel: 'จำเป็นอื่นๆ',
    color: '#64748B',
  },
];

export function detectEssentialSubcategory(itemName: string): EssentialSubcategory {
  const n = String(itemName || '').normalize('NFC').trim().toLowerCase();
  if (!n) return 'จำเป็นอื่นๆ';

  // Utility water bills / plumbing repairs stay in จำเป็นอื่นๆ
  const isUtilityWater =
    n.includes('ค่าน้ำบ้าน') ||
    n.includes('ค่าน้ำประปา') ||
    n.includes('น้ำประปา') ||
    n.includes('ก๊อกน้ำ') ||
    n.includes('ท่อน้ำ') ||
    n.includes('ประปา') ||
    n.includes('ปั๊มน้ำ') ||
    n.includes('แทงค์น้ำ') ||
    (n.startsWith('ค่าน้ำ') &&
      !n.includes('น้ำมัน') &&
      !n.includes('นำ้มัน') &&
      !n.includes('น้ำดื่ม') &&
      !n.includes('น้ำปั่น') &&
      !n.includes('น้ำอัดลม') &&
      !n.includes('น้ำหวาน'));

  if (isUtilityWater) {
    return 'จำเป็นอื่นๆ';
  }

  // Cooking oils belong to food/groceries rather than fuel
  const isCookingOil =
    n.includes('น้ำมันพืช') ||
    n.includes('น้ำมันปาล์ม') ||
    n.includes('น้ำมันถั่ว') ||
    n.includes('น้ำมันรำข้าว') ||
    n.includes('น้ำมันหอย') ||
    n.includes('น้ำมันงา') ||
    n.includes('น้ำมันมะกอก') ||
    n.includes('น้ำมันหมู');

  if (isCookingOil) {
    return 'ค่าอาหาร / น้ำ / ขนม';
  }

  const fuelKeywords = [
    'น้ำมัน',
    'นำ้มัน',
    'ดีเซล',
    'เบนซิน',
    'แก๊สโซฮอล์',
    'gasohol',
    'fuel',
    'petrol',
    'gasoline',
    'ปตท',
    'ptt',
    'บางจาก',
    'bangchak',
    'caltex',
    'esso',
    'shell',
    'ปั๊ม',
  ];
  if (fuelKeywords.some((kw) => n.includes(kw))) {
    return 'ค่าน้ำมัน';
  }

  const foodKeywords = [
    'อาหาร',
    'ข้าว',
    'กับข้าว',
    'กิน',
    'มื้อ',
    'ก๋วยเตี๋ยว',
    'บะหมี่',
    'ราเมง',
    'ส้มตำ',
    'ชาบู',
    'หมูกระทะ',
    'บุฟเฟ่ต์',
    'สุกี้',
    'พิซซ่า',
    'เบอร์เกอร์',
    'ไก่ทอด',
    'กาแฟ',
    'คาเฟ่',
    'ชาไทย',
    'ชาเขียว',
    'ชานม',
    'ชาไข่มุก',
    'ชาเย็น',
    'ชามะนาว',
    'น้ำชา',
    'โกโก้',
    'มัทฉะ',
    'น้ำดื่ม',
    'น้ำเปล่า',
    'น้ำแข็ง',
    'น้ำหวาน',
    'น้ำอัดลม',
    'น้ำผลไม้',
    'น้ำปั่น',
    'น้ำเย็น',
    'น้ำขวด',
    'น้ำแร่',
    'ซื้อน้ำ',
    'เครื่องดื่ม',
    'นม',
    'ขนม',
    'เบเกอรี่',
    'ขนมปัง',
    'เค้ก',
    'ไอติม',
    'ไอศกรีม',
    'ของหวาน',
    'ของว่าง',
    'ผลไม้',
    'มาม่า',
    'เซเว่น',
    '7-11',
    '7-eleven',
    'grabfood',
    'lineman',
    'foodpanda',
    'shopeefood',
    'food',
    'drink',
    'snack',
    'coffee',
    'cafe',
    'tea',
    'lunch',
    'dinner',
    'breakfast',
    'meal',
    'market',
    'ตลาด',
    'ของกิน',
    'ซุปเปอร์',
  ];
  if (
    n === 'น้ำ' ||
    n === 'ชา' ||
    /(\s|^)น้ำ(\s|$|\d)/.test(n) ||
    foodKeywords.some((kw) => n.includes(kw))
  ) {
    return 'ค่าอาหาร / น้ำ / ขนม';
  }

  return 'จำเป็นอื่นๆ';
}

export function resolveEssentialSubcategory(
  item: Pick<ExpenseItem, 'name' | 'category' | 'subCategory'>
): EssentialSubcategory | null {
  if (item.category !== 'ค่าใช้จ่ายจำเป็น (40%)') return null;
  if (item.subCategory) return item.subCategory;
  return detectEssentialSubcategory(item.name);
}

export function isBlueCardExpenseName(name: string): boolean {
  const n = String(name || '')
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '');
  if (!n) return false;
  return (
    n.includes('บรูการ์ด') ||
    n.includes('บลูการ์ด') ||
    n.includes('บูลการ์ด') ||
    n.includes('บูการ์ด') ||
    n.includes('บรูกาด') ||
    n.includes('บลูกาด') ||
    n.includes('bluecard') ||
    n.includes('pttblue')
  );
}

export function isFuelExpenseInput(
  name: string,
  category: BudgetCategory,
  subCategory?: EssentialSubcategory
): boolean {
  if (isBlueCardExpenseName(name)) return false;
  if (category === 'ค่าใช้จ่ายจำเป็น (40%)' && subCategory === 'ค่าน้ำมัน') {
    return true;
  }
  return detectEssentialSubcategory(name) === 'ค่าน้ำมัน';
}

export function appendBlueCardFuelNote(
  existingNote: string,
  targetMonth: string,
  addedAmount: number
): string {
  const cleanAdded = Math.round(addedAmount * 100) / 100;
  const base = String(existingNote || '').trim();
  const baseClean = !base || base === '-' ? '' : base;
  const escapedMonth = targetMonth.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const monthTagRegex = new RegExp(
    `น้ำมัน\\s+${escapedMonth}:\\s*฿([\\d,]+(?:\\.\\d+)?)`
  );
  const match = baseClean.match(monthTagRegex);
  const formatVal = (v: number) =>
    v % 1 === 0
      ? v.toLocaleString('th-TH', { maximumFractionDigits: 0 })
      : v.toLocaleString('th-TH', {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        });

  if (match) {
    const prevVal = parseFloat(match[1].replace(/,/g, '')) || 0;
    const nextVal = Math.round((prevVal + cleanAdded) * 100) / 100;
    return baseClean.replace(
      monthTagRegex,
      `น้ำมัน ${targetMonth}: ฿${formatVal(nextVal)}`
    );
  }
  const tag = `น้ำมัน ${targetMonth}: ฿${formatVal(cleanAdded)}`;
  return baseClean ? `${baseClean} · ${tag}` : tag;
}

export function extractBlueCardFuelAmountForMonth(
  note: string,
  targetMonth: string
): number {
  const base = String(note || '').trim();
  if (!base || !targetMonth) return 0;
  const escapedMonth = targetMonth.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const monthTagRegex = new RegExp(
    `น้ำมัน\\s+${escapedMonth}:\\s*฿([\\d,]+(?:\\.\\d+)?)`
  );
  const match = base.match(monthTagRegex);
  if (!match) return 0;
  const parsed = parseFloat(match[1].replace(/,/g, ''));
  return Number.isFinite(parsed) && parsed > 0
    ? Math.round(parsed * 100) / 100
    : 0;
}

export function resolveBlueCardTargetMonth(
  expenses: ExpenseItem[],
  months: string[],
  baseMonth: string
): {
  blueCardItem: ExpenseItem | null;
  targetMonth: string;
  isDeferredToNextMonth: boolean;
  currentMonthPaid: boolean;
} {
  const blueCardItem =
    expenses.find((exp) => isBlueCardExpenseName(exp.name)) || null;
  const currentMonthPaid = !!(blueCardItem?.paid?.[baseMonth]);
  if (!currentMonthPaid) {
    return {
      blueCardItem,
      targetMonth: baseMonth,
      isDeferredToNextMonth: false,
      currentMonthPaid: false,
    };
  }

  const seq = buildFutureMonthSequence(months, baseMonth, 12);
  const nextUnpaid = seq
    .slice(1)
    .find((item) => !(blueCardItem?.paid?.[item.month]));

  const targetMonth = nextUnpaid?.month || seq[1]?.month || baseMonth;
  return {
    blueCardItem,
    targetMonth,
    isDeferredToNextMonth: targetMonth !== baseMonth,
    currentMonthPaid: true,
  };
}

export const DEFAULT_CREDIT_CARDS: CreditCardConfig[] = [
  {
    id: 'bluecard',
    name: 'บัตรบรูการ์ด',
    issuerLabel: 'PTT Blue Credit Card',
    creditLimit: 0,
    balanceMode: 'schedule',
    customBalance: 0,
    accentColor: '#0B4F8A',
  },
  {
    id: 'kbank1',
    name: 'บัตรกสิกร1',
    issuerLabel: 'KBank Credit Card #1',
    creditLimit: 0,
    balanceMode: 'schedule',
    customBalance: 0,
    accentColor: '#007A3E',
  },
  {
    id: 'kbank2',
    name: 'บัตรกสิกร2',
    issuerLabel: 'KBank Credit Card #2',
    creditLimit: 0,
    balanceMode: 'schedule',
    customBalance: 0,
    accentColor: '#065F46',
  },
  {
    id: 'ktc',
    name: 'บัตรKTC',
    issuerLabel: 'KTC Credit Card',
    creditLimit: 0,
    balanceMode: 'schedule',
    customBalance: 0,
    accentColor: '#9E1B32',
  },
  {
    id: 'central1',
    name: 'บัตรเซ็นทรัล1',
    issuerLabel: 'Central The 1 #1',
    creditLimit: 0,
    balanceMode: 'schedule',
    customBalance: 0,
    accentColor: '#27272A',
  },
  {
    id: 'central2',
    name: 'บัตรเซ็นทรัล2',
    issuerLabel: 'Central The 1 #2',
    creditLimit: 0,
    balanceMode: 'schedule',
    customBalance: 0,
    accentColor: '#3F3F46',
  },
];

export const SHARED_LIMIT_CARD_IDS: CreditCardId[] = [
  'bluecard',
  'kbank1',
  'kbank2',
];

export function isSharedLimitCard(id: CreditCardId): boolean {
  return SHARED_LIMIT_CARD_IDS.includes(id);
}

export function applySharedCardLimit(
  cards: CreditCardConfig[],
  editedCardId: CreditCardId,
  newLimit: number
): CreditCardConfig[] {
  const cleanLimit = Math.max(0, Number(newLimit) || 0);
  const isShared = isSharedLimitCard(editedCardId);
  return cards.map((c) => {
    if (isShared ? isSharedLimitCard(c.id) : c.id === editedCardId) {
      return { ...c, creditLimit: cleanLimit };
    }
    return c;
  });
}

export function sanitizeInstallments(
  items?: Partial<CreditCardInstallment>[] | null
): CreditCardInstallment[] {
  if (!Array.isArray(items)) return [];
  return items
    .filter((item) => item && String(item.itemName || '').trim() !== '')
    .map((item, idx) => {
      const totalMonths = Math.max(1, Math.round(Number(item.totalMonths) || 1));
      const paidMonths = Math.min(
        totalMonths,
        Math.max(0, Math.round(Number(item.paidMonths) || 0))
      );
      const rawTotal = Math.max(0, Number(item.totalPrice) || 0);
      const rawMonthly = Math.max(0, Number(item.monthlyAmount) || 0);
      const monthlyAmount =
        rawMonthly > 0
          ? Math.round(rawMonthly * 100) / 100
          : rawTotal > 0
          ? Math.round((rawTotal / totalMonths) * 100) / 100
          : 0;
      const totalPrice =
        rawTotal > 0
          ? Math.round(rawTotal * 100) / 100
          : Math.round(monthlyAmount * totalMonths * 100) / 100;
      const paidScheduleMonths = Array.isArray(item.paidScheduleMonths)
        ? Array.from(
            new Set(
              item.paidScheduleMonths
                .map((m) => String(m || '').trim())
                .filter(Boolean)
            )
          )
        : undefined;
      return {
        id:
          typeof item.id === 'string' && item.id.trim()
            ? item.id.trim()
            : `inst_${idx + 1}_${Date.now()}`,
        itemName: String(item.itemName || '').trim(),
        totalPrice,
        totalMonths,
        monthlyAmount,
        paidMonths,
        startMonth:
          typeof item.startMonth === 'string' && item.startMonth.trim()
            ? item.startMonth.trim()
            : undefined,
        isZeroInterest: item.isZeroInterest !== false,
        deductFromLimit: item.deductFromLimit !== false,
        syncedToSchedule: Boolean(item.syncedToSchedule),
        ...(paidScheduleMonths && paidScheduleMonths.length > 0
          ? { paidScheduleMonths }
          : {}),
      };
    });
}

export const CARD_ACCENT_COLORS: { label: string; color: string }[] = [
  { label: 'เขียวมรกต', color: '#0F766E' },
  { label: 'น้ำเงินรอยัล', color: '#1D4ED8' },
  { label: 'ม่วงเข้ม', color: '#6D28D9' },
  { label: 'แดงไวน์', color: '#9E1B32' },
  { label: 'ทองแดง', color: '#B45309' },
  { label: 'ฟ้าน้ำทะเล', color: '#0369A1' },
  { label: 'เทาเข้ม', color: '#334155' },
  { label: 'คราม', color: '#4338CA' },
];

const DEFAULT_CARD_ID_SET = new Set<string>(
  DEFAULT_CREDIT_CARDS.map((c) => c.id)
);

export function resolveCreditCards(
  cards?: Partial<CreditCardConfig>[] | null
): CreditCardConfig[] {
  const list = Array.isArray(cards) ? cards : [];
  const mappedDefaults: CreditCardConfig[] = DEFAULT_CREDIT_CARDS.map((def) => {
    const found = list.find(
      (c) => c && (c.id === def.id || c.name === def.name)
    );
    const hasExplicitLink =
      found &&
      (found.linkedExpenseId === null ||
        typeof found.linkedExpenseId === 'number');
    const hasMinPay =
      typeof found?.minimumPayment === 'number' &&
      Number.isFinite(found.minimumPayment) &&
      found.minimumPayment >= 0;
    const hasInterest =
      typeof found?.interestRate === 'number' &&
      Number.isFinite(found.interestRate) &&
      found.interestRate >= 0;
    const hasMinMode = typeof found?.isMinimumPayMode === 'boolean';
    return {
      ...def,
      creditLimit: Math.max(0, Number(found?.creditLimit) || 0),
      balanceMode:
        found?.balanceMode === 'custom' ? 'custom' : def.balanceMode,
      customBalance: Math.max(0, Number(found?.customBalance) || 0),
      accentColor:
        typeof found?.accentColor === 'string' && found.accentColor
          ? found.accentColor
          : def.accentColor,
      installments: sanitizeInstallments(found?.installments),
      ...(hasExplicitLink ? { linkedExpenseId: found?.linkedExpenseId } : {}),
      ...(typeof found?.linkedExpenseName === 'string' &&
      found.linkedExpenseName.trim()
        ? { linkedExpenseName: found.linkedExpenseName.trim() }
        : {}),
      ...(hasMinPay ? { minimumPayment: round2(found!.minimumPayment!) } : {}),
      ...(hasInterest ? { interestRate: round2(found!.interestRate!) } : {}),
      ...(hasMinMode ? { isMinimumPayMode: found!.isMinimumPayMode } : {}),
    };
  });

  const seenIds = new Set<string>(mappedDefaults.map((c) => c.id));
  const customCards: CreditCardConfig[] = [];

  list.forEach((raw, idx) => {
    if (!raw) return;
    const rawId = typeof raw.id === 'string' ? raw.id.trim() : '';
    const rawName = typeof raw.name === 'string' ? raw.name.trim() : '';
    if (!rawName) return;
    if (rawId && (DEFAULT_CARD_ID_SET.has(rawId) || seenIds.has(rawId))) {
      return;
    }
    if (mappedDefaults.some((d) => d.name === rawName)) {
      return;
    }
    const id = rawId || `custom_card_${idx + 1}`;
    seenIds.add(id);
    const hasExplicitLink =
      raw.linkedExpenseId === null || typeof raw.linkedExpenseId === 'number';
    const hasMinPay =
      typeof raw.minimumPayment === 'number' &&
      Number.isFinite(raw.minimumPayment) &&
      raw.minimumPayment >= 0;
    const hasInterest =
      typeof raw.interestRate === 'number' &&
      Number.isFinite(raw.interestRate) &&
      raw.interestRate >= 0;
    const hasMinMode = typeof raw.isMinimumPayMode === 'boolean';
    customCards.push({
      id,
      name: rawName,
      issuerLabel:
        typeof raw.issuerLabel === 'string' && raw.issuerLabel.trim()
          ? raw.issuerLabel.trim()
          : 'บัตรเครดิตเพิ่มเติม',
      creditLimit: Math.max(0, Number(raw.creditLimit) || 0),
      balanceMode: raw.balanceMode === 'custom' ? 'custom' : 'schedule',
      customBalance: Math.max(0, Number(raw.customBalance) || 0),
      accentColor:
        typeof raw.accentColor === 'string' && raw.accentColor
          ? raw.accentColor
          : CARD_ACCENT_COLORS[customCards.length % CARD_ACCENT_COLORS.length]
              .color,
      installments: sanitizeInstallments(raw.installments),
      isCustom: true,
      ...(hasExplicitLink ? { linkedExpenseId: raw.linkedExpenseId } : {}),
      ...(typeof raw.linkedExpenseName === 'string' &&
      raw.linkedExpenseName.trim()
        ? { linkedExpenseName: raw.linkedExpenseName.trim() }
        : {}),
      ...(hasMinPay ? { minimumPayment: round2(raw.minimumPayment!) } : {}),
      ...(hasInterest ? { interestRate: round2(raw.interestRate!) } : {}),
      ...(hasMinMode ? { isMinimumPayMode: raw.isMinimumPayMode } : {}),
    });
  });

  const combined = [...mappedDefaults, ...customCards];

  // Cards 1, 2, 3 share the exact same credit limit pool
  const sharedLimits = combined
    .filter((c) => isSharedLimitCard(c.id))
    .map((c) => c.creditLimit);
  const unifiedSharedLimit = sharedLimits.reduce((max, v) => Math.max(max, v), 0);

  return combined.map((c) =>
    isSharedLimitCard(c.id) ? { ...c, creditLimit: unifiedSharedLimit } : c
  );
}

export const DEFAULT_BUDGET_STATE: BudgetState = {
  months: ['พ.ย. 69', 'ธ.ค. 69', 'ม.ค. 70', 'ก.พ. 70', 'มี.ค. 70', 'เม.ย. 70'],
  activeMonth: 'พ.ย. 69',
  activeTab: 'dashboard',
  targetPercentages: { ...DEFAULT_TARGET_PERCENTAGES },
  creditCards: DEFAULT_CREDIT_CARDS.map((c) => ({ ...c })),
  incomes: {
    'พ.ย. 69': { salary: 21000, salary29: 0, side: 0, extras: [], socialSecurity: 0, providentFund: 0 },
    'ธ.ค. 69': { salary: 21000, salary29: 0, side: 0, extras: [], socialSecurity: 0, providentFund: 0 },
    'ม.ค. 70': { salary: 21000, salary29: 0, side: 0, extras: [], socialSecurity: 0, providentFund: 0 },
    'ก.พ. 70': { salary: 21000, salary29: 0, side: 0, extras: [], socialSecurity: 0, providentFund: 0 },
    'มี.ค. 70': { salary: 21000, salary29: 0, side: 0, extras: [], socialSecurity: 0, providentFund: 0 },
    'เม.ย. 70': { salary: 21000, salary29: 0, side: 0, extras: [], socialSecurity: 0, providentFund: 0 },
  },
  expenses: [
    {
      id: 1,
      name: 'กู้ชอปปี้600',
      note: 'วันที่ 29',
      category: 'ภาระผ่อนหนี้ (30%)',
      amounts: { 'พ.ย. 69': 600, 'ธ.ค. 69': 600, 'ม.ค. 70': 0, 'ก.พ. 70': 0, 'มี.ค. 70': 0, 'เม.ย. 70': 0 },
      paid: { 'พ.ย. 69': false },
    },
    {
      id: 2,
      name: 'เน็ตบ้าน',
      note: '-',
      category: 'ค่าใช้จ่ายจำเป็น (40%)',
      amounts: { 'พ.ย. 69': 631.3, 'ธ.ค. 69': 631.3, 'ม.ค. 70': 631.3, 'ก.พ. 70': 631.3, 'มี.ค. 70': 631.3, 'เม.ย. 70': 631.3 },
      paid: { 'พ.ย. 69': false },
    },
    {
      id: 3,
      name: 'เน็ตมือถือ',
      note: '-',
      category: 'ค่าใช้จ่ายจำเป็น (40%)',
      amounts: { 'พ.ย. 69': 533.93, 'ธ.ค. 69': 533.93, 'ม.ค. 70': 533.93, 'ก.พ. 70': 533.93, 'มี.ค. 70': 533.93, 'เม.ย. 70': 533.93 },
      paid: { 'พ.ย. 69': false },
    },
    {
      id: 4,
      name: 'เน็ตฟิต',
      note: 'วันที่ 17',
      category: 'เงินใช้ส่วนตัว (10%)',
      amounts: { 'พ.ย. 69': 105, 'ธ.ค. 69': 105, 'ม.ค. 70': 105, 'ก.พ. 70': 105, 'มี.ค. 70': 105, 'เม.ย. 70': 105 },
      paid: { 'พ.ย. 69': false },
    },
    {
      id: 5,
      name: 'บัตรเซ็นทรัล1',
      note: 'วันที่ 15-4',
      category: 'ภาระผ่อนหนี้ (30%)',
      amounts: { 'พ.ย. 69': 1666.67, 'ธ.ค. 69': 1666.67, 'ม.ค. 70': 0, 'ก.พ. 70': 0, 'มี.ค. 70': 0, 'เม.ย. 70': 0 },
      paid: { 'พ.ย. 69': false },
    },
    {
      id: 6,
      name: 'ชอปปี้',
      note: 'วันที่ 29',
      category: 'ภาระผ่อนหนี้ (30%)',
      amounts: { 'พ.ย. 69': 5000, 'ธ.ค. 69': 4078.38, 'ม.ค. 70': 3442.42, 'ก.พ. 70': 2959.88, 'มี.ค. 70': 1067.75, 'เม.ย. 70': 0 },
      paid: { 'พ.ย. 69': false },
    },
    {
      id: 7,
      name: 'บัตรเซ็นทรัล2',
      note: 'วันที่ 18-8',
      category: 'ภาระผ่อนหนี้ (30%)',
      amounts: { 'พ.ย. 69': 300, 'ธ.ค. 69': 300, 'ม.ค. 70': 300, 'ก.พ. 70': 300, 'มี.ค. 70': 300, 'เม.ย. 70': 300 },
      paid: { 'พ.ย. 69': false },
    },
    {
      id: 8,
      name: 'ค่าน้ำบ้านนนทบุรี',
      note: '-',
      category: 'ค่าใช้จ่ายจำเป็น (40%)',
      amounts: { 'พ.ย. 69': 36, 'ธ.ค. 69': 91, 'ม.ค. 70': 91, 'ก.พ. 70': 91, 'มี.ค. 70': 91, 'เม.ย. 70': 91 },
      paid: { 'พ.ย. 69': false },
    },
    {
      id: 9,
      name: 'ค่าน้ำบ้านตลิ่งชัน',
      note: 'วันที่ 16-25',
      category: 'ค่าใช้จ่ายจำเป็น (40%)',
      amounts: { 'พ.ย. 69': 588, 'ธ.ค. 69': 588, 'ม.ค. 70': 588, 'ก.พ. 70': 588, 'มี.ค. 70': 588, 'เม.ย. 70': 588 },
      paid: { 'พ.ย. 69': true },
    },
    {
      id: 10,
      name: 'ผ่อนรถ',
      note: 'วันที่ 10-25',
      category: 'ภาระผ่อนหนี้ (30%)',
      amounts: { 'พ.ย. 69': 5196, 'ธ.ค. 69': 5196, 'ม.ค. 70': 5196, 'ก.พ. 70': 5196, 'มี.ค. 70': 5196, 'เม.ย. 70': 5196 },
      paid: { 'พ.ย. 69': true },
    },
    {
      id: 11,
      name: 'Google ไดฟ์',
      note: '-',
      category: 'เงินใช้ส่วนตัว (10%)',
      amounts: { 'พ.ย. 69': 189, 'ธ.ค. 69': 189, 'ม.ค. 70': 189, 'ก.พ. 70': 189, 'มี.ค. 70': 189, 'เม.ย. 70': 189 },
      paid: { 'พ.ย. 69': true },
    },
    {
      id: 12,
      name: 'ค่าไฟนนทบุรี',
      note: 'วันที่ 23',
      category: 'ค่าใช้จ่ายจำเป็น (40%)',
      amounts: { 'พ.ย. 69': 361.33, 'ธ.ค. 69': 361.33, 'ม.ค. 70': 361.33, 'ก.พ. 70': 361.33, 'มี.ค. 70': 361.33, 'เม.ย. 70': 361.33 },
      paid: { 'พ.ย. 69': true },
    },
    {
      id: 13,
      name: 'ค่าไฟตลิ่งชัน',
      note: 'จ่าย 14',
      category: 'ค่าใช้จ่ายจำเป็น (40%)',
      amounts: { 'พ.ย. 69': 2459, 'ธ.ค. 69': 2459, 'ม.ค. 70': 2459, 'ก.พ. 70': 2459, 'มี.ค. 70': 2459, 'เม.ย. 70': 2459 },
      paid: { 'พ.ย. 69': true },
    },
    {
      id: 14,
      name: 'บัตรกสิกร1',
      note: 'วันที่ 10-25',
      category: 'ภาระผ่อนหนี้ (30%)',
      amounts: { 'พ.ย. 69': 100, 'ธ.ค. 69': 100, 'ม.ค. 70': 100, 'ก.พ. 70': 100, 'มี.ค. 70': 100, 'เม.ย. 70': 100 },
      paid: { 'พ.ย. 69': true },
    },
    {
      id: 15,
      name: 'บัตรKTC',
      note: 'วันที่ 4-16',
      category: 'ภาระผ่อนหนี้ (30%)',
      amounts: { 'พ.ย. 69': 2400, 'ธ.ค. 69': 2400, 'ม.ค. 70': 2400, 'ก.พ. 70': 2400, 'มี.ค. 70': 2400, 'เม.ย. 70': 2400 },
      paid: { 'พ.ย. 69': true },
    },
    {
      id: 16,
      name: 'บัตรบรูการ์ด',
      note: 'วันที่ 10-25',
      category: 'ภาระผ่อนหนี้ (30%)',
      amounts: { 'พ.ย. 69': 600, 'ธ.ค. 69': 600, 'ม.ค. 70': 600, 'ก.พ. 70': 600, 'มี.ค. 70': 600, 'เม.ย. 70': 600 },
      paid: { 'พ.ย. 69': true },
    },
    {
      id: 17,
      name: 'บัตรกสิกร2',
      note: 'วันที่ 10-25',
      category: 'ภาระผ่อนหนี้ (30%)',
      amounts: { 'พ.ย. 69': 3100, 'ธ.ค. 69': 3100, 'ม.ค. 70': 3100, 'ก.พ. 70': 3100, 'มี.ค. 70': 3100, 'เม.ย. 70': 3100 },
      paid: { 'พ.ย. 69': true },
    },
    {
      id: 18,
      name: 'ออม',
      note: 'วันที่ 5',
      category: 'เงินออม + ลงทุน (20%)',
      amounts: { 'พ.ย. 69': 500, 'ธ.ค. 69': 500, 'ม.ค. 70': 500, 'ก.พ. 70': 500, 'มี.ค. 70': 500, 'เม.ย. 70': 500 },
      paid: { 'พ.ย. 69': true },
    },
    {
      id: 19,
      name: 'ค่าซ่อมแซมก๊อกน้ำและท่อประปา',
      note: '19/11/2026 (ซ่อมท่อน้ำรั่ว)',
      category: 'ค่าใช้จ่ายจำเป็น (40%)',
      amounts: { 'พ.ย. 69': 350, 'ธ.ค. 69': 0, 'ม.ค. 70': 0, 'ก.พ. 70': 0, 'มี.ค. 70': 0, 'เม.ย. 70': 0 },
      paid: { 'พ.ย. 69': true },
    },
    {
      id: 20,
      name: 'ค่าของขวัญวันเกิดเพื่อนร่วมงาน',
      note: '2/12/2026 (ของขวัญ+แชร์เค้ก)',
      category: 'เงินใช้ส่วนตัว (10%)',
      amounts: { 'พ.ย. 69': 200, 'ธ.ค. 69': 0, 'ม.ค. 70': 0, 'ก.พ. 70': 0, 'มี.ค. 70': 0, 'เม.ย. 70': 0 },
      paid: { 'พ.ย. 69': false },
    },
  ],
};

const round2 = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

export const THAI_MONTHS_SHORT = [
  'ม.ค.',
  'ก.พ.',
  'มี.ค.',
  'เม.ย.',
  'พ.ค.',
  'มิ.ย.',
  'ก.ค.',
  'ส.ค.',
  'ก.ย.',
  'ต.ค.',
  'พ.ย.',
  'ธ.ค.',
];

export function getCurrentThaiMonthLabel(now: Date = new Date()): string {
  const mIdx = now.getMonth();
  const beShort = String((now.getFullYear() + 543) % 100).padStart(2, '0');
  return `${THAI_MONTHS_SHORT[mIdx]} ${beShort}`;
}

export function parseThaiMonthIndex(label: string): number | null {
  const parts = String(label || '').trim().split(/\s+/);
  if (parts.length !== 2) return null;
  const mIdx = THAI_MONTHS_SHORT.indexOf(parts[0]);
  const rawYr = parseInt(parts[1], 10);
  if (mIdx === -1 || isNaN(rawYr)) return null;
  const beYear = rawYr >= 2400 ? rawYr : rawYr < 100 ? 2500 + rawYr : rawYr + 543;
  return beYear * 12 + mIdx;
}

export function formatThaiMonthFromIndex(idx: number): string {
  const mIdx = ((idx % 12) + 12) % 12;
  const beYear = Math.floor(idx / 12);
  const shortYr = String(beYear % 100).padStart(2, '0');
  return `${THAI_MONTHS_SHORT[mIdx]} ${shortYr}`;
}

export function getTodayIsoDate(now: Date = new Date()): string {
  const yr = now.getFullYear();
  const mon = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${yr}-${mon}-${day}`;
}

export function isValidIsoDate(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val.trim());
  if (!m) return false;
  const yr = Number(m[1]);
  const mon = Number(m[2]);
  const day = Number(m[3]);
  if (mon < 1 || mon > 12 || day < 1 || day > 31) return false;
  const dt = new Date(yr, mon - 1, day);
  return dt.getFullYear() === yr && dt.getMonth() === mon - 1 && dt.getDate() === day;
}

export function getThaiMonthLabelFromIsoDate(isoDate: string): string | null {
  if (!isValidIsoDate(isoDate)) return null;
  const [yrStr, monStr] = isoDate.trim().split('-');
  const yr = Number(yrStr);
  const mIdx = Number(monStr) - 1;
  const beShort = String((yr + 543) % 100).padStart(2, '0');
  return `${THAI_MONTHS_SHORT[mIdx]} ${beShort}`;
}

export function buildIsoDateForMonth(monthLabel: string, dayOfMonth: number): string | null {
  const idx = parseThaiMonthIndex(monthLabel);
  if (idx === null) return null;
  const mIdx = ((idx % 12) + 12) % 12;
  const beYear = Math.floor(idx / 12);
  const adYear = beYear - 543;
  const maxDay = new Date(adYear, mIdx + 1, 0).getDate();
  const safeDay = Math.min(maxDay, Math.max(1, Math.round(dayOfMonth) || 1));
  return `${adYear}-${String(mIdx + 1).padStart(2, '0')}-${String(safeDay).padStart(2, '0')}`;
}

export function formatThaiShortDate(isoDate?: string | null): string {
  if (!isValidIsoDate(isoDate)) return '';
  const [yrStr, monStr, dayStr] = isoDate.trim().split('-');
  const yr = Number(yrStr);
  const mIdx = Number(monStr) - 1;
  const day = Number(dayStr);
  const beShort = String((yr + 543) % 100).padStart(2, '0');
  return `${day} ${THAI_MONTHS_SHORT[mIdx]} ${beShort}`;
}

export function parseFlexibleDateToIso(raw: string, fallbackMonth?: string): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;

  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s);
  if (isoMatch) {
    let yr = Number(isoMatch[1]);
    if (yr >= 2400) yr -= 543;
    const candidate = `${yr}-${String(Number(isoMatch[2])).padStart(2, '0')}-${String(Number(isoMatch[3])).padStart(2, '0')}`;
    if (isValidIsoDate(candidate)) return candidate;
  }

  const slashMatch = /(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/.exec(s);
  if (slashMatch) {
    const day = Number(slashMatch[1]);
    const mon = Number(slashMatch[2]);
    let yr = Number(slashMatch[3]);
    if (yr >= 2400) yr -= 543;
    else if (yr < 100) yr = yr >= 50 ? 2500 + yr - 543 : 2000 + yr;
    const candidate = `${yr}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    if (isValidIsoDate(candidate)) return candidate;
  }

  const thaiFull = [
    'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
    'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม',
  ];
  const thaiShortNoDot = THAI_MONTHS_SHORT.map((m) => m.replace(/\./g, ''));
  const engShort = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

  const textDateMatch = /(\d{1,2})\s+([ก-ฮA-Za-z.]+)(?:\s+(\d{2,4}))?/i.exec(s);
  if (textDateMatch) {
    const day = Number(textDateMatch[1]);
    const tok = textDateMatch[2].toLowerCase().trim();
    let mIdx = THAI_MONTHS_SHORT.findIndex((m) => m.toLowerCase() === tok);
    if (mIdx < 0) mIdx = thaiShortNoDot.findIndex((m) => m === tok.replace(/\./g, ''));
    if (mIdx < 0) mIdx = thaiFull.findIndex((m) => m === tok);
    if (mIdx < 0) mIdx = engShort.findIndex((m) => tok.startsWith(m));
    if (mIdx >= 0) {
      let adYr: number;
      if (textDateMatch[3]) {
        const rawYr = Number(textDateMatch[3]);
        if (rawYr >= 2400) adYr = rawYr - 543;
        else if (rawYr >= 1900) adYr = rawYr;
        else adYr = rawYr >= 50 ? 2500 + rawYr - 543 : 2000 + rawYr;
      } else if (fallbackMonth) {
        const fbIdx = parseThaiMonthIndex(fallbackMonth);
        adYr = fbIdx !== null ? Math.floor(fbIdx / 12) - 543 : new Date().getFullYear();
      } else {
        adYr = new Date().getFullYear();
      }
      const candidate = `${adYr}-${String(mIdx + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      if (isValidIsoDate(candidate)) return candidate;
    }
  }

  return null;
}

export interface AutoMonthSyncResult {
  state: BudgetState;
  didAutoAdvance: boolean;
  previousActiveMonth: string;
  currentCalendarMonth: string;
  createdMonths: string[];
}

export function ensureUpToCurrentCalendarMonth(
  state: BudgetState,
  now: Date = new Date()
): AutoMonthSyncResult {
  const currentCalendarMonth = getCurrentThaiMonthLabel(now);
  const currIdx = parseThaiMonthIndex(currentCalendarMonth);
  const prevActive = state.activeMonth;
  if (currIdx === null || !Array.isArray(state.months) || state.months.length === 0) {
    return {
      state,
      didAutoAdvance: false,
      previousActiveMonth: prevActive,
      currentCalendarMonth,
      createdMonths: [],
    };
  }

  let nextMonths = [...state.months];
  let nextIncomes = { ...state.incomes };
  let nextExpenses = state.expenses.map((exp) => ({
    ...exp,
    amounts: { ...exp.amounts },
    paid: { ...exp.paid },
    ...(exp.dates ? { dates: { ...exp.dates } } : {}),
  }));
  const createdMonths: string[] = [];

  const parsedEntries = nextMonths
    .map((mon) => ({ mon, idx: parseThaiMonthIndex(mon) }))
    .filter((entry): entry is { mon: string; idx: number } => entry.idx !== null);
  const maxMonthIdx = parsedEntries.reduce((max, e) => Math.max(max, e.idx), -1);

  if (!nextMonths.includes(currentCalendarMonth) && maxMonthIdx >= 0 && currIdx > maxMonthIdx) {
    for (let idx = maxMonthIdx + 1; idx <= currIdx; idx++) {
      const newMon = formatThaiMonthFromIndex(idx);
      if (nextMonths.includes(newMon)) continue;
      const lastMon = nextMonths[nextMonths.length - 1];
      const prevInc = nextIncomes[lastMon] || {
        salary: 21000,
        salary29: 0,
        side: 0,
        extras: [],
        socialSecurity: 0,
        providentFund: 0,
      };

      nextExpenses.forEach((exp) => {
        const hasPre = Object.prototype.hasOwnProperty.call(exp.amounts, newMon);
        const endIdx = exp.recurringEndMonth
          ? parseThaiMonthIndex(exp.recurringEndMonth)
          : null;
        const endedBefore = endIdx !== null && idx > endIdx;
        const endedAtPrev =
          !!exp.recurringEndMonth && exp.recurringEndMonth === lastMon;

        const nextAmt = hasPre
          ? Number(exp.amounts[newMon]) || 0
          : endedBefore || endedAtPrev
          ? 0
          : Number(exp.amounts[lastMon]) || 0;
        exp.amounts[newMon] = nextAmt;
        if (typeof exp.paid[newMon] !== 'boolean') {
          exp.paid[newMon] = false;
        }
      });

      nextMonths.push(newMon);
      nextIncomes[newMon] = {
        salary: Number(prevInc.salary) || 0,
        salary29: Number(prevInc.salary29) || 0,
        side: 0,
        extras: [],
        socialSecurity: Number(prevInc.socialSecurity) || 0,
        providentFund: Number(prevInc.providentFund) || 0,
      };
      createdMonths.push(newMon);
    }
  }

  const activeIdx = parseThaiMonthIndex(prevActive);
  const shouldSwitchActive =
    nextMonths.includes(currentCalendarMonth) &&
    prevActive !== currentCalendarMonth &&
    (activeIdx === null || activeIdx < currIdx);

  if (!shouldSwitchActive && createdMonths.length === 0) {
    return {
      state,
      didAutoAdvance: false,
      previousActiveMonth: prevActive,
      currentCalendarMonth,
      createdMonths: [],
    };
  }

  return {
    state: {
      ...state,
      months: nextMonths,
      activeMonth: shouldSwitchActive ? currentCalendarMonth : prevActive,
      incomes: nextIncomes,
      expenses: nextExpenses,
    },
    didAutoAdvance: shouldSwitchActive,
    previousActiveMonth: prevActive,
    currentCalendarMonth,
    createdMonths,
  };
}

export function fmt(num: number): string {
  const val = Number(num) || 0;
  return val.toLocaleString('th-TH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function fmtCompact(num: number): string {
  const val = Number(num) || 0;
  return val.toLocaleString('th-TH', {
    maximumFractionDigits: 0,
  });
}

export interface PayrollReceiptStatus {
  monthRelation: 'past' | 'current' | 'future' | 'unknown';
  payday14Day: number;
  payday29Day: number;
  isSalary14DueByDate: boolean;
  isSalary29DueByDate: boolean;
  isSalary14Received: boolean;
  isSalary29Received: boolean;
  isSalary14Overridden: boolean;
  isSalary29Overridden: boolean;
}

export function getPayrollReceiptStatus(
  month: string,
  inc?: Partial<MonthIncome> | null,
  now: Date = new Date()
): PayrollReceiptStatus {
  const monOrd = parseThaiMonthIndex(month);
  const calOrd = parseThaiMonthIndex(getCurrentThaiMonthLabel(now));
  const payday14Day = 14;
  let payday29Day = 29;
  let monthRelation: PayrollReceiptStatus['monthRelation'] = 'unknown';
  let isSalary14DueByDate = true;
  let isSalary29DueByDate = true;

  if (monOrd !== null && calOrd !== null) {
    const beYear = Math.floor(monOrd / 12);
    const mIdx = ((monOrd % 12) + 12) % 12;
    const adYear = beYear - 543;
    const lastDayOfMonth = new Date(adYear, mIdx + 1, 0).getDate();
    payday29Day = Math.min(29, lastDayOfMonth);

    if (monOrd < calOrd) {
      monthRelation = 'past';
      isSalary14DueByDate = true;
      isSalary29DueByDate = true;
    } else if (monOrd > calOrd) {
      monthRelation = 'future';
      isSalary14DueByDate = false;
      isSalary29DueByDate = false;
    } else {
      monthRelation = 'current';
      const todayDate = now.getDate();
      isSalary14DueByDate = todayDate >= payday14Day;
      isSalary29DueByDate = todayDate >= payday29Day;
    }
  }

  const hasOverride14 = typeof inc?.salary14Received === 'boolean';
  const hasOverride29 = typeof inc?.salary29Received === 'boolean';
  const isSalary14Received = hasOverride14
    ? Boolean(inc?.salary14Received)
    : isSalary14DueByDate;
  const isSalary29Received = hasOverride29
    ? Boolean(inc?.salary29Received)
    : isSalary29DueByDate;

  return {
    monthRelation,
    payday14Day,
    payday29Day,
    isSalary14DueByDate,
    isSalary29DueByDate,
    isSalary14Received,
    isSalary29Received,
    isSalary14Overridden: hasOverride14,
    isSalary29Overridden: hasOverride29,
  };
}

export function getBaseMonthIncome(
  state: BudgetState,
  month: string,
  now: Date = new Date()
) {
  const inc = state.incomes[month] || {
    salary: 0,
    salary29: 0,
    side: 0,
    extras: [],
    socialSecurity: 0,
    providentFund: 0,
  };
  const extras = Array.isArray(inc.extras) ? inc.extras : [];
  const extrasTotal = extras.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
  const salary = Number(inc.salary) || 0;
  const salary29 = Number(inc.salary29) || 0;
  const salaryTotal = salary + salary29;
  const side = Number(inc.side) || 0;
  const grossTotal = salaryTotal + side + extrasTotal;
  const socialSecurity = Math.max(0, Number(inc.socialSecurity) || 0);
  const providentFund = Math.max(0, Number(inc.providentFund) || 0);
  const effectiveProvidentFund = salary > 0 ? Math.min(salary, providentFund) : 0;
  const effectiveSocialSecurity = salary29 > 0 ? Math.min(salary29, socialSecurity) : 0;
  const deductionsTotal = effectiveSocialSecurity + effectiveProvidentFund;
  const salaryNet14 = round2(salary - effectiveProvidentFund);
  const salaryNet29 = round2(salary29 - effectiveSocialSecurity);
  const salaryNetTotal = round2(salaryNet14 + salaryNet29);
  const payrollStatus = getPayrollReceiptStatus(month, inc, now);
  const receivedSalary14 = payrollStatus.isSalary14Received ? salaryNet14 : 0;
  const receivedSalary29 = payrollStatus.isSalary29Received ? salaryNet29 : 0;
  const pendingSalary14 = payrollStatus.isSalary14Received ? 0 : salaryNet14;
  const pendingSalary29 = payrollStatus.isSalary29Received ? 0 : salaryNet29;
  const pendingSalaryTotal = round2(pendingSalary14 + pendingSalary29);
  const receivedNewIncomeTotal = round2(
    receivedSalary14 + receivedSalary29 + side + extrasTotal
  );
  const manualActualRemaining =
    typeof inc.manualActualRemaining === 'number' &&
    Number.isFinite(inc.manualActualRemaining)
      ? inc.manualActualRemaining
      : null;
  const total = round2(grossTotal - deductionsTotal);
  return {
    salary,
    salary29,
    salaryTotal,
    salaryNet14,
    salaryNet29,
    salaryNetTotal,
    payrollStatus,
    receivedSalary14,
    receivedSalary29,
    pendingSalary14,
    pendingSalary29,
    pendingSalaryTotal,
    receivedNewIncomeTotal,
    side,
    extras,
    extrasTotal,
    grossTotal,
    socialSecurity,
    providentFund,
    effectiveSocialSecurity,
    effectiveProvidentFund,
    deductionsTotal,
    newIncomeTotal: total,
    total,
    manualActualRemaining,
  };
}

export function computeMonthlyCashflowChain(
  state: BudgetState
): Record<string, MonthCashflowInfo> {
  const map: Record<string, MonthCashflowInfo> = {};
  let prevEffective = 0;
  let prevSourceType: 'manual' | 'calculated' | 'none' = 'none';
  let prevMonth: string | null = null;

  const activeOrd = parseThaiMonthIndex(state.activeMonth);
  const calOrd = parseThaiMonthIndex(getCurrentThaiMonthLabel());
  const cutoffOrd =
    activeOrd !== null && calOrd !== null
      ? Math.min(activeOrd, calOrd)
      : activeOrd ?? calOrd;
  const activeIdx = Math.max(0, state.months.indexOf(state.activeMonth));

  state.months.forEach((mon, idx) => {
    const base = getBaseMonthIncome(state, mon);
    const rollover = idx > 0 && prevEffective > 0 ? round2(prevEffective) : 0;
    const rolloverSourceType =
      idx > 0 && rollover > 0 ? prevSourceType : 'none';
    const rolloverSourceMonth = idx > 0 && rollover > 0 ? prevMonth : null;

    const monOrd = parseThaiMonthIndex(mon);
    const isElapsedOrActive =
      monOrd !== null && cutoffOrd !== null
        ? monOrd <= cutoffOrd
        : idx <= activeIdx;

    const exps = getMonthExpenses(state, mon, {
      includeCarryOver: isElapsedOrActive,
    });
    const regularExpenseTotal = round2(
      exps.filter((e) => !e.isCarryOver).reduce((s, e) => s + e.amount, 0)
    );
    const carryOverExpenseTotal = round2(
      exps.filter((e) => e.isCarryOver).reduce((s, e) => s + e.amount, 0)
    );
    const totalExpense = round2(regularExpenseTotal + carryOverExpenseTotal);
    const totalWithRollover = round2(base.newIncomeTotal + rollover);
    const calculatedNet = round2(totalWithRollover - totalExpense);
    const effectiveRemaining =
      base.manualActualRemaining !== null
        ? round2(base.manualActualRemaining)
        : calculatedNet;

    map[mon] = {
      month: mon,
      newIncomeTotal: base.newIncomeTotal,
      rolloverFromPrevMonth: rollover,
      rolloverSourceMonth,
      rolloverSourceType,
      totalWithRollover,
      regularExpenseTotal,
      carryOverExpenseTotal,
      totalExpense,
      calculatedNet,
      manualActualRemaining: base.manualActualRemaining,
      effectiveRemaining,
    };

    prevEffective = effectiveRemaining;
    prevSourceType =
      base.manualActualRemaining !== null ? 'manual' : 'calculated';
    prevMonth = mon;
  });

  return map;
}

export function getMonthIncome(
  state: BudgetState,
  month: string,
  now: Date = new Date()
) {
  const base = getBaseMonthIncome(state, month, now);
  const chain = computeMonthlyCashflowChain(state);
  const info = chain[month];
  const rolloverFromPrevMonth = info ? info.rolloverFromPrevMonth : 0;
  const rolloverSourceMonth = info ? info.rolloverSourceMonth : null;
  const rolloverSourceType = info ? info.rolloverSourceType : ('none' as const);
  return {
    ...base,
    rolloverFromPrevMonth,
    rolloverSourceMonth,
    rolloverSourceType,
    receivedTotal: round2(base.receivedNewIncomeTotal + rolloverFromPrevMonth),
    total: round2(base.newIncomeTotal + rolloverFromPrevMonth),
  };
}

export interface NextPaydayPlan {
  daysUntilPayday: number;
  targetDay: 14 | 29;
  targetDateLabel: string;
  todayLabel: string;
}

export function computeNextPaydayPlan(
  now: Date = new Date(),
  targetCycle: 'auto' | '14' | '29' = 'auto'
): NextPaydayPlan {
  const thaiMonths = [
    'ม.ค.',
    'ก.พ.',
    'มี.ค.',
    'เม.ย.',
    'พ.ค.',
    'มิ.ย.',
    'ก.ค.',
    'ส.ค.',
    'ก.ย.',
    'ต.ค.',
    'พ.ย.',
    'ธ.ค.',
  ];
  const y = now.getFullYear();
  const m = now.getMonth();
  const d = now.getDate();
  const todayMidnight = new Date(y, m, d);

  let targetYear = y;
  let targetMonth = m;
  let targetDay: 14 | 29 = 14;

  if (targetCycle === '14') {
    targetDay = 14;
    if (d >= 14) {
      targetMonth += 1;
    }
  } else if (targetCycle === '29') {
    targetDay = 29;
    if (d >= 29) {
      targetMonth += 1;
    }
  } else {
    if (d < 14) {
      targetDay = 14;
    } else if (d < 29) {
      targetDay = 29;
    } else {
      targetDay = 14;
      targetMonth += 1;
    }
  }

  const normalizedMonthDate = new Date(targetYear, targetMonth, 1);
  const actualYear = normalizedMonthDate.getFullYear();
  const actualMonth = normalizedMonthDate.getMonth();
  const lastDayOfTargetMonth = new Date(actualYear, actualMonth + 1, 0).getDate();
  const actualPaydayDateNum = Math.min(targetDay, lastDayOfTargetMonth);
  const targetMidnight = new Date(actualYear, actualMonth, actualPaydayDateNum);

  const diffDays = Math.max(
    1,
    Math.round((targetMidnight.getTime() - todayMidnight.getTime()) / 86400000)
  );

  const todayBeShort = String((y + 543) % 100).padStart(2, '0');
  const targetBeShort = String((actualYear + 543) % 100).padStart(2, '0');

  return {
    daysUntilPayday: diffDays,
    targetDay,
    targetDateLabel: `${actualPaydayDateNum} ${thaiMonths[actualMonth]} ${targetBeShort}`,
    todayLabel: `${d} ${thaiMonths[m]} ${todayBeShort}`,
  };
}

export function getMonthExpenses(
  state: BudgetState,
  month: string,
  options?: { includeCarryOver?: boolean }
): MonthExpenseView[] {
  const regular: MonthExpenseView[] = state.expenses
    .map((exp) => ({
      ...exp,
      amount: Number(exp.amounts?.[month]) || 0,
      isPaid: !!(exp.paid && exp.paid[month]),
      expenseDate:
        exp.dates && isValidIsoDate(exp.dates[month]) ? exp.dates[month] : undefined,
      sourceMonth: month,
      isCarryOver: false,
      carryOverKey: `${exp.id}::${month}`,
    }))
    .filter((exp) => exp.amount > 0);

  if (!options?.includeCarryOver) {
    return regular;
  }

  const targetIdx = state.months.indexOf(month);
  if (targetIdx <= 0) {
    return regular;
  }

  const carryOvers: MonthExpenseView[] = [];
  const immediatePrevIdx = targetIdx - 1;
  for (let prevIdx = 0; prevIdx < targetIdx; prevIdx++) {
    const prevMon = state.months[prevIdx];
    state.expenses.forEach((exp) => {
      const prevAmt = Number(exp.amounts?.[prevMon]) || 0;
      if (prevAmt <= 0) return;
      const isPaidInPrev = !!(exp.paid && exp.paid[prevMon]);
      const settledTarget = exp.settledInMonth?.[prevMon];
      const prevDate =
        exp.dates && isValidIsoDate(exp.dates[prevMon])
          ? exp.dates[prevMon]
          : undefined;

      if (!isPaidInPrev) {
        if (prevIdx === immediatePrevIdx) {
          carryOvers.push({
            ...exp,
            amount: prevAmt,
            isPaid: false,
            expenseDate: prevDate,
            sourceMonth: prevMon,
            isCarryOver: true,
            carryOverKey: `${exp.id}::${prevMon}`,
          });
        }
      } else if (settledTarget === month) {
        carryOvers.push({
          ...exp,
          amount: prevAmt,
          isPaid: true,
          expenseDate: prevDate,
          sourceMonth: prevMon,
          isCarryOver: true,
          carryOverKey: `${exp.id}::${prevMon}`,
        });
      }
    });
  }

  return [...carryOvers, ...regular];
}

export function suggestNextThaiMonth(months: string[]): string {
  const thaiMonths = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  const last = months[months.length - 1] || 'เม.ย. 70';
  const parts = last.trim().split(/\s+/);
  if (parts.length === 2) {
    const idx = thaiMonths.indexOf(parts[0]);
    const yr = parseInt(parts[1], 10);
    if (idx !== -1 && !isNaN(yr)) {
      if (idx === 11) return `${thaiMonths[0]} ${yr + 1}`;
      return `${thaiMonths[idx + 1]} ${yr}`;
    }
  }
  return '';
}

export function buildFutureMonthSequence(
  months: string[],
  startMonth: string,
  extraFutureCount = 12
): { month: string; isExisting: boolean; countFromActive: number }[] {
  const existingSet = new Set(months);
  const workingMonths = [...months];
  const minTotal = Math.max(workingMonths.length + extraFutureCount, extraFutureCount + 24);
  for (let i = 0; i < minTotal; i++) {
    const next = suggestNextThaiMonth(workingMonths);
    if (!next || workingMonths.includes(next)) break;
    workingMonths.push(next);
  }

  let startIdx = workingMonths.indexOf(startMonth);
  if (startIdx < 0) startIdx = 0;

  const sliced = workingMonths.slice(startIdx);
  // Ensure at least extraFutureCount months from startMonth when possible
  while (sliced.length < extraFutureCount) {
    const next = suggestNextThaiMonth(workingMonths);
    if (!next || workingMonths.includes(next)) break;
    workingMonths.push(next);
    sliced.push(next);
  }

  return sliced.map((mon, idx) => ({
    month: mon,
    isExisting: existingSet.has(mon),
    countFromActive: idx + 1,
  }));
}

export function findLinkedCreditCardExpense(
  card: Pick<
    CreditCardConfig,
    'id' | 'name' | 'linkedExpenseId' | 'linkedExpenseName'
  >,
  expenses: ExpenseItem[]
): ExpenseItem | null {
  if (card.linkedExpenseId === null) {
    return null;
  }
  const normalize = (s: string) =>
    String(s || '').normalize('NFC').trim().toLowerCase().replace(/\s+/g, '');

  if (typeof card.linkedExpenseId === 'number') {
    const byId = expenses.find((e) => e.id === card.linkedExpenseId);
    if (byId) return byId;
  }

  if (card.linkedExpenseName) {
    const linkedNorm = normalize(card.linkedExpenseName);
    if (linkedNorm) {
      const byLinkedName = expenses.find(
        (e) => normalize(e.name) === linkedNorm
      );
      if (byLinkedName) return byLinkedName;
    }
  }

  if (card.id === 'bluecard' || isBlueCardExpenseName(card.name)) {
    const bc = expenses.find((e) => isBlueCardExpenseName(e.name));
    if (bc) return bc;
  }
  const targetNorm = normalize(card.name);
  return (
    expenses.find((e) => normalize(e.name) === targetNorm) ||
    expenses.find((e) => normalize(e.name).includes(targetNorm)) ||
    null
  );
}

export function findMatchingCreditCardId(
  cards: CreditCardConfig[],
  expenseName: string,
  expenseId?: number
): CreditCardId | null {
  if (typeof expenseId === 'number') {
    const byId = cards.find((c) => c.linkedExpenseId === expenseId);
    if (byId) return byId.id;
  }
  const normalize = (s: string) =>
    String(s || '').normalize('NFC').trim().toLowerCase().replace(/\s+/g, '');
  const expNorm = normalize(expenseName);
  if (!expNorm) return null;

  const byLinkedName = cards.find(
    (c) =>
      c.linkedExpenseId !== null &&
      c.linkedExpenseName &&
      normalize(c.linkedExpenseName) === expNorm
  );
  if (byLinkedName) return byLinkedName.id;

  if (isBlueCardExpenseName(expenseName)) {
    const bc = cards.find((c) => c.id === 'bluecard');
    if (!bc || bc.linkedExpenseId !== null) return 'bluecard';
  }
  const exact = cards.find(
    (c) => c.linkedExpenseId !== null && normalize(c.name) === expNorm
  );
  if (exact) return exact.id;
  const partial = cards.find(
    (c) => c.linkedExpenseId !== null && expNorm.includes(normalize(c.name))
  );
  return partial ? partial.id : null;
}

export interface ComputedInstallmentView extends CreditCardInstallment {
  remainingMonths: number;
  remainingBalance: number;
  estimatedEndMonth: string | null;
}

export interface ComputedCreditCardMetrics {
  card: CreditCardConfig;
  linkedExpense: ExpenseItem | null;
  activeMonthPayment: number;
  referenceMonthlyPayment: number;
  isActiveMonthPaid: boolean;
  creditLimit: number;
  generalUsedAmount: number;
  installmentsDeductedTotal: number;
  usedAmount: number;
  isSharedLimit: boolean;
  sharedUsedTotal: number;
  otherSharedUsedAmount: number;
  availableLimit: number;
  utilizationPct: number;
  ownUtilizationPct: number;
  paidToDateAmount: number;
  remainingMonths: number | null;
  estimatedEndMonth: string | null;
  hasInfiniteOrOpenEnd: boolean;
  installments: ComputedInstallmentView[];
  activeInstallmentsCount: number;
  installmentsMonthlyTotal: number;
  installmentsRemainingTotal: number;
  installmentsMaxRemainingMonths: number;
}

function computeSingleCardBaseMetrics(
  card: CreditCardConfig,
  state: BudgetState
): ComputedCreditCardMetrics {
  const linkedExpense = findLinkedCreditCardExpense(card, state.expenses);
  const m = state.activeMonth;
  const activeMonthPayment = linkedExpense
    ? Number(linkedExpense.amounts?.[m]) || 0
    : 0;
  const isActiveMonthPaid = !!(linkedExpense?.paid?.[m]);

  const extendedSeq = buildFutureMonthSequence(
    state.months,
    state.months[0] || m,
    36
  );

  // Build ordered list of months that exist in state.months or have non-zero entries in linkedExpense.amounts
  const orderedMonths: string[] = [];
  const seen = new Set<string>();
  extendedSeq.forEach((item) => {
    const hasAmt =
      linkedExpense &&
      Object.prototype.hasOwnProperty.call(linkedExpense.amounts || {}, item.month);
    if (item.isExisting || hasAmt) {
      orderedMonths.push(item.month);
      seen.add(item.month);
    }
  });
  if (linkedExpense) {
    Object.keys(linkedExpense.amounts || {}).forEach((k) => {
      if (!seen.has(k)) orderedMonths.push(k);
    });
  }

  let latestNonZeroAmount = 0;
  let paidToDateAmount = 0;
  const unpaidScheduled: { month: string; amount: number }[] = [];

  if (linkedExpense) {
    orderedMonths.forEach((mon) => {
      const amt = Number(linkedExpense.amounts?.[mon]) || 0;
      if (amt > 0) {
        latestNonZeroAmount = amt;
        if (linkedExpense.paid?.[mon]) {
          paidToDateAmount += amt;
        } else {
          unpaidScheduled.push({ month: mon, amount: amt });
        }
      }
    });
  }

  // Compute installment breakdown views first so they factor into usedAmount & payoff forecast
  const rawInstallments = sanitizeInstallments(card.installments);
  const installments: ComputedInstallmentView[] = rawInstallments.map((inst) => {
    const remMonths = Math.max(0, inst.totalMonths - inst.paidMonths);
    const remBal =
      remMonths === 0
        ? 0
        : inst.totalPrice > 0
        ? Math.max(
            0,
            Math.round((inst.totalPrice - inst.monthlyAmount * inst.paidMonths) * 100) /
              100
          )
        : Math.round(inst.monthlyAmount * remMonths * 100) / 100;

    let instEndMonth: string | null = null;
    if (remMonths > 0) {
      const baseMon = inst.startMonth || m;
      const seqFromStart = buildFutureMonthSequence(
        state.months,
        baseMon,
        remMonths + 6
      );
      instEndMonth = seqFromStart[remMonths - 1]?.month || null;
    }
    return {
      ...inst,
      remainingMonths: remMonths,
      remainingBalance: remBal,
      estimatedEndMonth: instEndMonth,
    };
  });

  const activeInsts = installments.filter((i) => i.remainingMonths > 0);
  const installmentsMonthlyTotal =
    Math.round(
      activeInsts.reduce((sum, i) => sum + i.monthlyAmount, 0) * 100
    ) / 100;
  const installmentsRemainingTotal =
    Math.round(
      activeInsts.reduce((sum, i) => sum + i.remainingBalance, 0) * 100
    ) / 100;
  const installmentsMaxRemainingMonths = activeInsts.reduce(
    (max, i) => Math.max(max, i.remainingMonths),
    0
  );
  const installmentsDeductedTotal =
    Math.round(
      activeInsts
        .filter((i) => i.deductFromLimit !== false)
        .reduce((sum, i) => sum + i.remainingBalance, 0) * 100
    ) / 100;
  const nonSyncedInstallmentsRemaining =
    Math.round(
      activeInsts
        .filter((i) => i.deductFromLimit !== false && !i.syncedToSchedule)
        .reduce((sum, i) => sum + i.remainingBalance, 0) * 100
    ) / 100;
  const syncedInstallmentsRemaining = Math.max(
    0,
    Math.round(
      (installmentsDeductedTotal - nonSyncedInstallmentsRemaining) * 100
    ) / 100
  );

  const referenceMonthlyPayment =
    activeMonthPayment > 0
      ? activeMonthPayment
      : latestNonZeroAmount > 0
      ? latestNonZeroAmount
      : installmentsMonthlyTotal;

  const creditLimit = Math.max(0, Number(card.creditLimit) || 0);
  const scheduleUsed =
    Math.round(
      unpaidScheduled.reduce((sum, item) => sum + item.amount, 0) * 100
    ) / 100;
  const generalUsedAmount =
    card.balanceMode === 'custom'
      ? Math.max(0, Number(card.customBalance) || 0)
      : Math.max(
          0,
          Math.round((scheduleUsed - syncedInstallmentsRemaining) * 100) / 100
        );
  const usedAmount =
    card.balanceMode === 'custom'
      ? Math.round((generalUsedAmount + installmentsDeductedTotal) * 100) / 100
      : Math.round((scheduleUsed + nonSyncedInstallmentsRemaining) * 100) / 100;

  const availableLimit =
    creditLimit > 0 ? Math.round((creditLimit - usedAmount) * 100) / 100 : 0;
  const utilizationPct = creditLimit > 0 ? (usedAmount / creditLimit) * 100 : 0;

  let remainingMonths: number | null = null;
  let estimatedEndMonth: string | null = null;
  let hasInfiniteOrOpenEnd = false;

  if (usedAmount <= 0) {
    remainingMonths = 0;
    estimatedEndMonth = null;
  } else if (card.balanceMode === 'schedule') {
    remainingMonths = unpaidScheduled.length;
    estimatedEndMonth =
      unpaidScheduled.length > 0
        ? unpaidScheduled[unpaidScheduled.length - 1].month
        : null;
    // Detect if the last month of state.months still has an ongoing recurring balance with no recurringEndMonth
    const lastExistingMonth = state.months[state.months.length - 1];
    const lastExistingAmt = linkedExpense
      ? Number(linkedExpense.amounts?.[lastExistingMonth]) || 0
      : 0;
    if (
      linkedExpense &&
      !linkedExpense.recurringEndMonth &&
      lastExistingAmt > 0 &&
      estimatedEndMonth === lastExistingMonth
    ) {
      hasInfiniteOrOpenEnd = true;
    }
    if (installmentsMaxRemainingMonths > (remainingMonths || 0)) {
      const longestInst = activeInsts.reduce<ComputedInstallmentView | null>(
        (best, cur) =>
          !best || cur.remainingMonths > best.remainingMonths ? cur : best,
        null
      );
      if (longestInst) {
        remainingMonths = longestInst.remainingMonths;
        estimatedEndMonth = longestInst.estimatedEndMonth;
        hasInfiniteOrOpenEnd = false;
      }
    }
  } else {
    if (referenceMonthlyPayment > 0) {
      const hasConfiguredApr =
        typeof card.interestRate === 'number' &&
        Number.isFinite(card.interestRate) &&
        card.interestRate >= 0;
      const onlyZeroInst =
        activeInsts.length > 0 &&
        generalUsedAmount <= 0 &&
        installments
          .filter((i) => i.remainingMonths > 0)
          .every((i) => i.isZeroInterest);
      const effApr = hasConfiguredApr
        ? Number(card.interestRate)
        : onlyZeroInst
        ? 0
        : 16;

      if (effApr > 0) {
        const revSim = simulateRevolvingPayoff(
          usedAmount,
          referenceMonthlyPayment,
          effApr
        );
        if (revSim.neverEnds) {
          remainingMonths = null;
          estimatedEndMonth = null;
          hasInfiniteOrOpenEnd = true;
        } else {
          remainingMonths = revSim.months;
          const activeSeq = buildFutureMonthSequence(
            state.months,
            m,
            remainingMonths + 6
          );
          const startIdx = isActiveMonthPaid ? 1 : 0;
          const endEntry = activeSeq[startIdx + remainingMonths - 1];
          estimatedEndMonth = endEntry?.month || null;
        }
      } else {
        remainingMonths = Math.ceil(usedAmount / referenceMonthlyPayment);
        const activeSeq = buildFutureMonthSequence(
          state.months,
          m,
          remainingMonths + 6
        );
        const startIdx = isActiveMonthPaid ? 1 : 0;
        const endEntry = activeSeq[startIdx + remainingMonths - 1];
        estimatedEndMonth = endEntry?.month || null;
      }
    }
    if (
      !hasInfiniteOrOpenEnd &&
      installmentsMaxRemainingMonths > (remainingMonths || 0)
    ) {
      const longestInst = activeInsts.reduce<ComputedInstallmentView | null>(
        (best, cur) =>
          !best || cur.remainingMonths > best.remainingMonths ? cur : best,
        null
      );
      if (longestInst) {
        remainingMonths = longestInst.remainingMonths;
        estimatedEndMonth = longestInst.estimatedEndMonth;
      }
    }
  }

  return {
    card,
    linkedExpense,
    activeMonthPayment,
    referenceMonthlyPayment,
    isActiveMonthPaid,
    creditLimit,
    generalUsedAmount,
    installmentsDeductedTotal,
    usedAmount,
    isSharedLimit: isSharedLimitCard(card.id),
    sharedUsedTotal: usedAmount,
    otherSharedUsedAmount: 0,
    availableLimit,
    utilizationPct,
    ownUtilizationPct: utilizationPct,
    paidToDateAmount: Math.round(paidToDateAmount * 100) / 100,
    remainingMonths,
    estimatedEndMonth,
    hasInfiniteOrOpenEnd,
    installments,
    activeInstallmentsCount: activeInsts.length,
    installmentsMonthlyTotal,
    installmentsRemainingTotal,
    installmentsMaxRemainingMonths,
  };
}

export function computeAllCreditCardMetrics(
  state: BudgetState
): ComputedCreditCardMetrics[] {
  const cards = resolveCreditCards(state.creditCards);
  const baseList = cards.map((card) => computeSingleCardBaseMetrics(card, state));

  const sharedUsedSum =
    Math.round(
      baseList
        .filter((m) => m.isSharedLimit)
        .reduce((sum, m) => sum + m.usedAmount, 0) * 100
    ) / 100;

  return baseList.map((m) => {
    if (!m.isSharedLimit) return m;
    const otherUsed =
      Math.round(Math.max(0, sharedUsedSum - m.usedAmount) * 100) / 100;
    const availableLimit =
      m.creditLimit > 0
        ? Math.round((m.creditLimit - sharedUsedSum) * 100) / 100
        : 0;
    const utilizationPct =
      m.creditLimit > 0 ? (sharedUsedSum / m.creditLimit) * 100 : 0;
    const ownUtilizationPct =
      m.creditLimit > 0 ? (m.usedAmount / m.creditLimit) * 100 : 0;
    return {
      ...m,
      sharedUsedTotal: sharedUsedSum,
      otherSharedUsedAmount: otherUsed,
      availableLimit,
      utilizationPct,
      ownUtilizationPct,
    };
  });
}

export function computeCreditCardMetrics(
  card: CreditCardConfig,
  state: BudgetState
): ComputedCreditCardMetrics {
  const all = computeAllCreditCardMetrics(state);
  return (
    all.find((m) => m.card.id === card.id) ||
    computeSingleCardBaseMetrics(card, state)
  );
}

const EXPENSE_NAME_HISTORY_KEY = 'thai_budget_expense_name_history_v1';

export interface ExpenseNameSuggestion {
  name: string;
  category: BudgetCategory;
  subCategory?: EssentialSubcategory;
  note: string;
  latestAmount: number;
  ids: number[];
  usageCount: number;
  fromExisting: boolean;
}

interface StoredExpenseNameHistoryEntry {
  name: string;
  category: BudgetCategory;
  subCategory?: EssentialSubcategory;
  note?: string;
  amount?: number;
  updatedAt: number;
}

function normalizeExpenseText(s: string): string {
  return String(s || '')
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function compactExpenseText(s: string): string {
  return normalizeExpenseText(s).replace(/[\s\-_/().,·:]+/g, '');
}

function stripThaiToneMarks(s: string): string {
  return s.replace(/[\u0E47-\u0E4E]/g, '');
}

function levenshteinDistance(a: string, b: string): number {
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;
  const dp: number[] = Array.from({ length: lb + 1 }, (_, j) => j);
  for (let i = 1; i <= la; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= lb; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[lb];
}

function levenshteinSimilarity(a: string, b: string): number {
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1;
  return 1 - levenshteinDistance(a, b) / maxLen;
}

function bigramDiceSimilarity(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) {
    return a === b ? 1 : 0;
  }
  const mapA = new Map<string, number>();
  for (let i = 0; i < a.length - 1; i++) {
    const bg = a.slice(i, i + 2);
    mapA.set(bg, (mapA.get(bg) || 0) + 1);
  }
  let hits = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    const cnt = mapA.get(bg) || 0;
    if (cnt > 0) {
      hits++;
      mapA.set(bg, cnt - 1);
    }
  }
  return (2 * hits) / (a.length - 1 + (b.length - 1));
}

export function evaluateExpenseNameSimilarity(aRaw: string, bRaw: string): {
  score: number;
  isExactTrimmed: boolean;
  isStrongDuplicate: boolean;
  isPrefixOrContains: boolean;
} {
  const trimA = String(aRaw || '').normalize('NFC').trim();
  const trimB = String(bRaw || '').normalize('NFC').trim();
  if (!trimA || !trimB) {
    return {
      score: 0,
      isExactTrimmed: false,
      isStrongDuplicate: false,
      isPrefixOrContains: false,
    };
  }
  if (trimA === trimB) {
    return {
      score: 1,
      isExactTrimmed: true,
      isStrongDuplicate: true,
      isPrefixOrContains: true,
    };
  }

  const normA = normalizeExpenseText(trimA);
  const normB = normalizeExpenseText(trimB);
  if (normA === normB) {
    return {
      score: 0.98,
      isExactTrimmed: false,
      isStrongDuplicate: true,
      isPrefixOrContains: true,
    };
  }

  const compA = compactExpenseText(trimA);
  const compB = compactExpenseText(trimB);
  if (compA && compA === compB) {
    return {
      score: 0.96,
      isExactTrimmed: false,
      isStrongDuplicate: true,
      isPrefixOrContains: true,
    };
  }

  const toneA = stripThaiToneMarks(compA);
  const toneB = stripThaiToneMarks(compB);
  if (toneA && toneA === toneB) {
    return {
      score: 0.94,
      isExactTrimmed: false,
      isStrongDuplicate: true,
      isPrefixOrContains: true,
    };
  }

  const isPrefix =
    compA.startsWith(compB) ||
    compB.startsWith(compA) ||
    toneA.startsWith(toneB) ||
    toneB.startsWith(toneA);
  const isContains =
    compA.includes(compB) ||
    compB.includes(compA) ||
    toneA.includes(toneB) ||
    toneB.includes(toneA);

  const levSim = Math.max(
    levenshteinSimilarity(compA, compB),
    levenshteinSimilarity(toneA, toneB)
  );
  const diceSim = Math.max(
    bigramDiceSimilarity(compA, compB),
    bigramDiceSimilarity(toneA, toneB)
  );

  const numsA = compA.match(/\d+/g) || [];
  const numsB = compB.match(/\d+/g) || [];
  const hasDifferingNumbers =
    (numsA.length > 0 || numsB.length > 0) &&
    numsA.join('|') !== numsB.join('|');

  const minLen = Math.min(toneA.length, toneB.length);
  const isStrongDuplicate =
    !hasDifferingNumbers &&
    (levSim >= 0.74 ||
      (minLen >= 4 && diceSim >= 0.78 && levSim >= 0.65));

  let score = Math.max(levSim * 0.55 + diceSim * 0.45, levSim);
  if (isPrefix && minLen >= 2) {
    score = Math.max(score, 0.86);
  } else if (isContains && minLen >= 2) {
    score = Math.max(score, 0.78);
  }

  return {
    score: Math.min(0.99, Math.round(score * 1000) / 1000),
    isExactTrimmed: false,
    isStrongDuplicate,
    isPrefixOrContains: isPrefix || isContains,
  };
}

export function getStoredExpenseNameHistory(): StoredExpenseNameHistoryEntry[] {
  try {
    const raw = localStorage.getItem(EXPENSE_NAME_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item) =>
        item &&
        typeof item.name === 'string' &&
        item.name.trim().length > 0 &&
        typeof item.category === 'string'
    );
  } catch {
    return [];
  }
}

export function recordExpenseNameHistory(entry: {
  name: string;
  category: BudgetCategory;
  subCategory?: EssentialSubcategory;
  note?: string;
  amount?: number;
}) {
  const cleanName = String(entry.name || '').normalize('NFC').trim();
  if (!cleanName) return;
  try {
    const prev = getStoredExpenseNameHistory();
    const normTarget = normalizeExpenseText(cleanName);
    const filtered = prev.filter(
      (item) => normalizeExpenseText(item.name) !== normTarget
    );
    const next: StoredExpenseNameHistoryEntry[] = [
      {
        name: cleanName,
        category: entry.category,
        subCategory: entry.subCategory,
        note: entry.note && entry.note !== '-' ? entry.note : undefined,
        amount:
          typeof entry.amount === 'number' && Number.isFinite(entry.amount)
            ? entry.amount
            : undefined,
        updatedAt: Date.now(),
      },
      ...filtered,
    ].slice(0, 60);
    localStorage.setItem(EXPENSE_NAME_HISTORY_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export function buildExpenseNameCatalog(
  expenses: ExpenseItem[],
  activeMonth?: string
): ExpenseNameSuggestion[] {
  const map = new Map<string, ExpenseNameSuggestion>();

  expenses.forEach((exp) => {
    const cleanName = String(exp.name || '').normalize('NFC').trim();
    if (!cleanName) return;
    const key = normalizeExpenseText(cleanName);
    const nonZeroVals = Object.values(exp.amounts || {})
      .map((v) => Number(v) || 0)
      .filter((v) => v > 0);
    const activeAmt = activeMonth ? Number(exp.amounts?.[activeMonth]) || 0 : 0;
    const latestAmount =
      activeAmt > 0
        ? activeAmt
        : nonZeroVals.length > 0
        ? nonZeroVals[nonZeroVals.length - 1]
        : 0;
    const count = Math.max(1, nonZeroVals.length);

    const existing = map.get(key);
    if (!existing) {
      map.set(key, {
        name: cleanName,
        category: exp.category,
        subCategory: exp.subCategory,
        note: exp.note && exp.note !== '-' ? exp.note : '',
        latestAmount,
        ids: [exp.id],
        usageCount: count,
        fromExisting: true,
      });
    } else {
      existing.ids.push(exp.id);
      existing.usageCount += count;
      if (activeAmt > 0 || existing.latestAmount <= 0) {
        existing.latestAmount = latestAmount;
      }
      if (!existing.note && exp.note && exp.note !== '-') {
        existing.note = exp.note;
      }
    }
  });

  const history = getStoredExpenseNameHistory();
  history.forEach((h) => {
    const cleanName = String(h.name || '').normalize('NFC').trim();
    if (!cleanName) return;
    const key = normalizeExpenseText(cleanName);
    if (!map.has(key)) {
      map.set(key, {
        name: cleanName,
        category: h.category,
        subCategory: h.subCategory,
        note: h.note || '',
        latestAmount: Number(h.amount) || 0,
        ids: [],
        usageCount: 1,
        fromExisting: false,
      });
    }
  });

  return Array.from(map.values()).sort((a, b) => {
    if (a.fromExisting !== b.fromExisting) return a.fromExisting ? -1 : 1;
    if (b.usageCount !== a.usageCount) return b.usageCount - a.usageCount;
    return a.name.localeCompare(b.name, 'th');
  });
}

export function getAutocompleteExpenseSuggestions(
  query: string,
  catalog: ExpenseNameSuggestion[],
  excludeIds: number[] = [],
  limit = 7
): ExpenseNameSuggestion[] {
  const q = String(query || '').normalize('NFC').trim();
  const excludedSet = new Set(excludeIds);
  const filteredCatalog = catalog.filter(
    (item) =>
      item.ids.length === 0 || item.ids.some((id) => !excludedSet.has(id))
  );

  if (!q) {
    return filteredCatalog.slice(0, limit);
  }

  const normQ = normalizeExpenseText(q);
  const toneQ = stripThaiToneMarks(compactExpenseText(q));

  return filteredCatalog
    .map((item) => {
      const sim = evaluateExpenseNameSimilarity(q, item.name);
      const normCand = normalizeExpenseText(item.name);
      const toneCand = stripThaiToneMarks(compactExpenseText(item.name));
      const startsWith =
        normCand.startsWith(normQ) || (toneQ.length > 0 && toneCand.startsWith(toneQ));
      const includes =
        normCand.includes(normQ) || (toneQ.length > 0 && toneCand.includes(toneQ));
      const rankScore = sim.isExactTrimmed
        ? 2.0
        : startsWith
        ? 1.5 + sim.score * 0.2
        : includes
        ? 1.2 + sim.score * 0.2
        : sim.score;
      return { item, sim, startsWith, includes, rankScore };
    })
    .filter(
      ({ sim, startsWith, includes }) =>
        startsWith || includes || sim.score >= 0.45
    )
    .sort((a, b) => {
      if (b.rankScore !== a.rankScore) return b.rankScore - a.rankScore;
      return b.item.usageCount - a.item.usageCount;
    })
    .slice(0, limit)
    .map((entry) => entry.item);
}

export function findSimilarExistingExpenses(
  query: string,
  catalog: ExpenseNameSuggestion[],
  excludeIds: number[] = [],
  limit = 2
): (ExpenseNameSuggestion & { similarityScore: number })[] {
  const q = String(query || '').normalize('NFC').trim();
  if (q.length < 2) return [];
  const excludedSet = new Set(excludeIds);

  return catalog
    .filter(
      (item) =>
        item.fromExisting &&
        item.ids.some((id) => !excludedSet.has(id)) &&
        item.name.trim() !== q
    )
    .map((item) => ({
      item,
      sim: evaluateExpenseNameSimilarity(q, item.name),
    }))
    .filter(({ sim }) => !sim.isExactTrimmed && sim.isStrongDuplicate)
    .sort((a, b) => b.sim.score - a.sim.score)
    .slice(0, limit)
    .map(({ item, sim }) => ({
      ...item,
      similarityScore: sim.score,
    }));
}

export interface SimilarExpensePair {
  primary: ExpenseItem;
  secondary: ExpenseItem;
  score: number;
}

export function findSimilarExpensePairs(
  expenses: ExpenseItem[],
  limit = 4
): SimilarExpensePair[] {
  const pairs: SimilarExpensePair[] = [];
  const seenKeys = new Set<string>();

  for (let i = 0; i < expenses.length; i++) {
    for (let j = i + 1; j < expenses.length; j++) {
      const a = expenses[i];
      const b = expenses[j];
      const nameA = String(a.name || '').normalize('NFC').trim();
      const nameB = String(b.name || '').normalize('NFC').trim();
      if (!nameA || !nameB || nameA === nameB) continue;

      const sim = evaluateExpenseNameSimilarity(nameA, nameB);
      if (!sim.isStrongDuplicate || sim.score < 0.76) continue;

      const pairKey = [normalizeExpenseText(nameA), normalizeExpenseText(nameB)]
        .sort()
        .join('||');
      if (seenKeys.has(pairKey)) continue;
      seenKeys.add(pairKey);

      const countA = Object.values(a.amounts || {}).filter(
        (v) => (Number(v) || 0) > 0
      ).length;
      const countB = Object.values(b.amounts || {}).filter(
        (v) => (Number(v) || 0) > 0
      ).length;
      const primary = countA >= countB ? a : b;
      const secondary = countA >= countB ? b : a;
      pairs.push({ primary, secondary, score: sim.score });
    }
  }

  return pairs.sort((a, b) => b.score - a.score).slice(0, limit);
}

export function computeDynamicDebtPortfolio(
  state: BudgetState
): DebtPriorityItem[] {
  const cardMetrics = computeAllCreditCardMetrics(state);
  const cards = resolveCreditCards(state.creditCards);
  const linkedExpenseIds = new Set<number>();

  cardMetrics.forEach((cm) => {
    if (cm.linkedExpense) {
      linkedExpenseIds.add(cm.linkedExpense.id);
    }
  });
  state.expenses.forEach((exp) => {
    const matched = findMatchingCreditCardId(cards, exp.name, exp.id);
    if (matched) linkedExpenseIds.add(exp.id);
  });

  type RawDebtEntry = Omit<DebtPriorityItem, 'rank'> & { score: number };
  const entries: RawDebtEntry[] = [];

  // 1. All credit cards with balance or active monthly obligation
  cardMetrics.forEach((cm) => {
    const monthly = round2(cm.referenceMonthlyPayment);
    const bal = round2(cm.usedAmount);
    if (bal <= 0 && monthly <= 0) return;

    const isZeroInst = cm.activeInstallmentsCount > 0 && cm.generalUsedAmount <= 0;
    const isOver = cm.creditLimit > 0 && cm.availableLimit < 0;
    const isHighUtil = cm.creditLimit > 0 && cm.utilizationPct >= 75;
    const cardType = isZeroInst
      ? `บัตรเครดิตผ่อน 0% (${cm.activeInstallmentsCount} รายการ)`
      : cm.activeInstallmentsCount > 0
      ? `บัตรเครดิต + ผ่อน 0% (${cm.activeInstallmentsCount})`
      : cm.card.isCustom
      ? cm.card.issuerLabel || 'บัตรเครดิต / สินเชื่อ'
      : 'บัตรเครดิต';

    let urgency = 'ภาระปกติ';
    let urgencyLevel: DebtPriorityItem['urgencyLevel'] = 'normal';
    let score = 50;
    let strategy = '';

    if (isOver) {
      urgency = 'เกินวงเงิน · เร่งด่วนมาก';
      urgencyLevel = 'critical';
      score = 5;
      strategy = `เกินวงเงิน ฿${fmt(Math.abs(cm.availableLimit))} งดรูดเพิ่มและเร่งลดต้นทันที`;
    } else if (!cm.hasInfiniteOrOpenEnd && bal > 0 && bal <= 1500) {
      urgency = 'ปิดจบได้ทันที (Snowball)';
      urgencyLevel = 'critical';
      score = 10 + bal / 1000;
      strategy = `ยอดค้างเพียง ฿${fmt(bal)} ปิดจบได้ทันที เพื่อลดจำนวนบัญชีหนี้และปลดสภาพคล่อง +฿${fmtCompact(monthly || bal)}/ด.`;
    } else if (isHighUtil) {
      urgency = `ใช้วงเงินสูง ${cm.utilizationPct.toFixed(0)}%`;
      urgencyLevel = 'high';
      score = 20 + bal / 10000;
      strategy = `ใช้วงเงิน ${cm.utilizationPct.toFixed(1)}% ควรเร่งตัดยอดลงต่ำกว่า 50% เพื่อลดดอกเบี้ยและคืนวงเงิน`;
    } else if (
      !cm.hasInfiniteOrOpenEnd &&
      cm.remainingMonths !== null &&
      cm.remainingMonths > 0 &&
      cm.remainingMonths <= 6
    ) {
      urgency = `ใกล้หมด (${cm.remainingMonths} งวด)`;
      urgencyLevel = 'positive';
      score = 30 + cm.remainingMonths;
      strategy = cm.estimatedEndMonth
        ? `ชำระตรงเวลา หมดงวดใน ${cm.estimatedEndMonth} (อีก ${cm.remainingMonths} ด.) → คืนสภาพคล่อง +฿${fmt(monthly)}/ด.`
        : `เหลืออีก ${cm.remainingMonths} เดือนจะปิดยอดได้ครบ`;
    } else if (!cm.hasInfiniteOrOpenEnd && bal > 0) {
      urgency = 'มีกำหนดปิดจบชัดเจน';
      urgencyLevel = 'medium';
      score = 45 + (cm.remainingMonths || 12);
      strategy = cm.estimatedEndMonth
        ? `ยอดคงเหลือ ฿${fmt(bal)} · ครบกำหนด ${cm.estimatedEndMonth} (${cm.remainingMonths} ด.)`
        : `ยอดคงเหลือ ฿${fmt(bal)} ทยอยตัดต้นให้สม่ำเสมอ`;
    } else {
      urgency = cm.isSharedLimit ? 'วงเงินร่วม 1–3 · หมุนเวียน' : 'ภาระต่อเนื่อง';
      urgencyLevel = 'normal';
      score = 65 + (monthly > 0 ? Math.min(20, 1000 / monthly) : 10);
      strategy = `ชำระรอบเดือนละ ฿${fmt(monthly)} งดก่อหนี้เพิ่มและหากมีเงินเหลือแนะนำโปะตัดต้น`;
    }

    const effApr =
      cm.card.balanceMode === 'custom' ||
      cm.card.isMinimumPayMode ||
      (typeof cm.card.interestRate === 'number' && cm.card.interestRate > 0)
        ? estimateCardDefaultInterestRate(cm)
        : 0;
    const cardActiveMonthSettled =
      cm.isActiveMonthPaid ||
      (cm.linkedExpense ? cm.activeMonthPayment <= 0 : false);

    entries.push({
      id: `card:${cm.card.id}`,
      name: cm.card.name,
      sourceType: 'credit-card',
      monthlyPayment: monthly,
      remainingBalance: bal,
      remainingMonths: cm.hasInfiniteOrOpenEnd ? null : cm.remainingMonths,
      estimatedEndMonth: cm.hasInfiniteOrOpenEnd ? null : cm.estimatedEndMonth,
      hasOpenEnd: cm.hasInfiniteOrOpenEnd,
      utilizationPct: cm.creditLimit > 0 ? cm.utilizationPct : undefined,
      isOverLimit: isOver,
      type: cardType,
      urgency,
      urgencyLevel,
      strategy,
      isActiveMonthPaid: cardActiveMonthSettled,
      annualInterestRate: effApr,
      score,
    });
  });

  // 2. Non-card debt expenses (ภาระผ่อนหนี้ 30% not linked to any card)
  const activeMon = state.activeMonth;
  const activeIdxInMonths = state.months.indexOf(activeMon);
  const startScanIdx = activeIdxInMonths >= 0 ? activeIdxInMonths : 0;

  state.expenses.forEach((exp) => {
    if (exp.category !== 'ภาระผ่อนหนี้ (30%)') return;
    if (linkedExpenseIds.has(exp.id)) return;

    const seq = buildFutureMonthSequence(
      state.months,
      state.months[0] || activeMon,
      36
    );
    const orderedKeys: string[] = [];
    const seen = new Set<string>();
    seq.forEach((entry) => {
      if (
        entry.isExisting ||
        Object.prototype.hasOwnProperty.call(exp.amounts || {}, entry.month)
      ) {
        orderedKeys.push(entry.month);
        seen.add(entry.month);
      }
    });
    Object.keys(exp.amounts || {}).forEach((k) => {
      if (!seen.has(k)) orderedKeys.push(k);
    });

    const activePos = orderedKeys.indexOf(activeMon);
    const scanKeys =
      activePos >= 0
        ? orderedKeys.slice(activePos)
        : orderedKeys.slice(startScanIdx);

    const unpaidFuture: { month: string; amount: number }[] = [];
    let latestAmt = Number(exp.amounts?.[activeMon]) || 0;
    scanKeys.forEach((mon) => {
      const amt = Number(exp.amounts?.[mon]) || 0;
      if (amt > 0) {
        if (latestAmt <= 0) latestAmt = amt;
        if (!exp.paid?.[mon]) {
          unpaidFuture.push({ month: mon, amount: amt });
        }
      }
    });

    // Also include unpaid carry-over prior to activeMonth
    const unpaidPrior = orderedKeys
      .slice(0, activePos >= 0 ? activePos : 0)
      .reduce((sum, mon) => {
        const amt = Number(exp.amounts?.[mon]) || 0;
        return amt > 0 && !exp.paid?.[mon] ? sum + amt : sum;
      }, 0);

    const currentMonthly = Number(exp.amounts?.[activeMon]) || latestAmt;
    if (currentMonthly <= 0 && unpaidFuture.length === 0 && unpaidPrior <= 0) {
      return;
    }

    const lastExistingMonth = state.months[state.months.length - 1];
    const lastExistingAmt = Number(exp.amounts?.[lastExistingMonth]) || 0;
    const isOpenEnd =
      !exp.recurringEndMonth &&
      lastExistingAmt > 0 &&
      unpaidFuture.some((u) => u.month === lastExistingMonth);

    const remainingBalance = round2(
      unpaidPrior + unpaidFuture.reduce((s, u) => s + u.amount, 0)
    );
    const remainingMonths = isOpenEnd ? null : unpaidFuture.length;
    const estimatedEndMonth =
      !isOpenEnd && unpaidFuture.length > 0
        ? unpaidFuture[unpaidFuture.length - 1].month
        : null;

    const lowerName = exp.name.toLowerCase();
    const isHighInterestHint =
      lowerName.includes('กู้') ||
      lowerName.includes('ดอก') ||
      lowerName.includes('สินเชื่อ');
    const isAutoLoanHint =
      lowerName.includes('รถ') || lowerName.includes('บ้าน') || lowerName.includes('คอนโด');

    const debtType = isAutoLoanHint
      ? 'สินเชื่อเช่าซื้อ / ผ่อนชำระ'
      : isHighInterestHint
      ? 'สินเชื่อ / เงินกู้ดอกเบี้ยสูง'
      : 'ภาระผ่อนหนี้';

    let urgency = 'ภาระปกติ';
    let urgencyLevel: DebtPriorityItem['urgencyLevel'] = 'normal';
    let score = 55;
    let strategy = '';

    if (isHighInterestHint && remainingBalance > 0 && remainingBalance <= 3000) {
      urgency = 'เร่งด่วน · ปิดจบไว';
      urgencyLevel = 'critical';
      score = 6;
      strategy = `ยอดรวมเหลือ ฿${fmt(remainingBalance)} แนะนำปิดจบเพื่อตัดดอกเบี้ยและคืนสภาพคล่อง +฿${fmtCompact(currentMonthly)}/ด.`;
    } else if (!isOpenEnd && remainingBalance > 0 && remainingBalance <= 2000) {
      urgency = 'ปิดจบได้ทันที (Snowball)';
      urgencyLevel = 'critical';
      score = 12 + remainingBalance / 1000;
      strategy = `ยอดคงเหลือ ฿${fmt(remainingBalance)} (${remainingMonths} งวด) ปิดจบไวเพื่อเพิ่มเงินเหลือใช้รายเดือน`;
    } else if (!isOpenEnd && remainingMonths !== null && remainingMonths <= 6) {
      const amountsVary =
        unpaidFuture.length > 1 &&
        unpaidFuture.some((u) => Math.abs(u.amount - unpaidFuture[0].amount) > 5);
      urgency = amountsVary ? 'ทยอยลดลงอัตโนมัติ' : `ใกล้หมด (${remainingMonths} งวด)`;
      urgencyLevel = 'positive';
      score = 32 + remainingMonths;
      strategy = estimatedEndMonth
        ? `ยอดค้างรวม ฿${fmt(remainingBalance)} · หมดภาระใน ${estimatedEndMonth} (คืนสภาพคล่อง +฿${fmtCompact(currentMonthly)}/ด.)`
        : `ยอดค้างรวม ฿${fmt(remainingBalance)} (อีก ${remainingMonths} งวด)`;
    } else if (!isOpenEnd && remainingBalance > 0) {
      urgency = 'มีกำหนดสิ้นสุดชัดเจน';
      urgencyLevel = 'medium';
      score = 48 + (remainingMonths || 12);
      strategy = estimatedEndMonth
        ? `ยอดค้างรวม ฿${fmt(remainingBalance)} · สิ้นสุด ${estimatedEndMonth} (${remainingMonths} งวด)`
        : `ยอดค้างรวม ฿${fmt(remainingBalance)}`;
    } else {
      urgency = 'ภาระคงที่ต่อเนื่อง';
      urgencyLevel = 'normal';
      score = 72;
      strategy = `จ่ายตรงกำหนด ฿${fmt(currentMonthly)}/เดือน${
        exp.note && exp.note !== '-' ? ` (${exp.note})` : ''
      }`;
    }

    const activeMonAmt = Number(exp.amounts?.[activeMon]) || 0;
    const expActiveMonthSettled =
      activeMonAmt > 0 ? Boolean(exp.paid?.[activeMon]) : true;

    entries.push({
      id: `exp:${exp.id}`,
      name: exp.name,
      sourceType: 'expense-debt',
      monthlyPayment: round2(currentMonthly),
      remainingBalance,
      remainingMonths,
      estimatedEndMonth,
      hasOpenEnd: isOpenEnd,
      type: debtType,
      urgency,
      urgencyLevel,
      strategy,
      isActiveMonthPaid: expActiveMonthSettled,
      annualInterestRate: 0,
      score,
    });
  });

  return entries
    .sort((a, b) => {
      if (a.score !== b.score) return a.score - b.score;
      return a.remainingBalance - b.remainingBalance;
    })
    .map(({ score: _score, ...rest }, idx) => ({
      ...rest,
      rank: idx + 1,
    }));
}

export function computeDynamicRecoveryRoadmap(
  state: BudgetState
): RecoveryRoadmapStep[] {
  const debts = computeDynamicDebtPortfolio(state);
  const steps: RecoveryRoadmapStep[] = [];
  const activeMonth = state.activeMonth;
  const targets = resolveTargetPercentages(state.targetPercentages);

  // Step 01: Quick-win small debts (Snowball) or Over-limit urgent actions
  const urgentOrSmall = debts
    .filter(
      (d) =>
        d.isOverLimit ||
        (d.remainingBalance > 0 && d.remainingBalance <= 3500 && d.monthlyPayment > 0)
    )
    .slice(0, 3);

  if (urgentOrSmall.length > 0) {
    const namesSummary = urgentOrSmall
      .map((d) => `${d.name} (฿${fmtCompact(d.remainingBalance)})`)
      .join(', ');
    const unlockedMonthly = urgentOrSmall.reduce(
      (s, d) => s + d.monthlyPayment,
      0
    );
    steps.push({
      step: '01',
      title: 'ปิดหนี้ก้อนเล็ก / จุดวิกฤตก่อน (Snowball)',
      desc: `โฟกัสปิด ${namesSummary} → ปลดล็อกกระแสเงินสดคืนทันที ~+฿${fmtCompact(unlockedMonthly)}/เดือน`,
      highlight: true,
    });
  } else if (debts.length > 0) {
    const first = debts[0];
    steps.push({
      step: '01',
      title: `โฟกัสจัดการ "${first.name}" เป็นลำดับแรก`,
      desc: first.strategy,
      highlight: true,
    });
  } else {
    steps.push({
      step: '01',
      title: 'ปลอดภาระหนี้ในรอบปัจจุบัน',
      desc: 'ไม่พบภาระหนี้หรือยอดผ่อนค้างชำระ สามารถนำกระแสเงินสดไปเพิ่มเงินออมและลงทุนได้เต็มที่',
      highlight: true,
    });
  }

  // Step 02 & 03: Nearest upcoming finite debt payoff milestones
  const finiteMilestones = debts
    .filter(
      (d) =>
        !d.hasOpenEnd &&
        d.remainingMonths !== null &&
        d.remainingMonths > 0 &&
        d.estimatedEndMonth
    )
    .sort((a, b) => (a.remainingMonths || 99) - (b.remainingMonths || 99));

  const seenTitles = new Set<string>(urgentOrSmall.map((u) => u.id));
  const pickedMilestones = finiteMilestones
    .filter((d) => !seenTitles.has(d.id) || (d.remainingMonths || 0) >= 2)
    .slice(0, 2);

  pickedMilestones.forEach((mItem, idx) => {
    steps.push({
      step: String(steps.length + 1).padStart(2, '0'),
      title: `สิ้นสุดงวด "${mItem.name}" (${mItem.estimatedEndMonth})`,
      desc:
        idx === 0
          ? `เหลืออีก ${mItem.remainingMonths} เดือน (คงเหลือ ฿${fmtCompact(mItem.remainingBalance)}) → คืนสภาพคล่อง +฿${fmt(mItem.monthlyPayment)}/เดือน`
          : `ผ่อนอีก ${mItem.remainingMonths} เดือนจนหมดใน ${mItem.estimatedEndMonth} → เพิ่มกระแสเงินสดอีก +฿${fmt(mItem.monthlyPayment)}/เดือน`,
      highlight: false,
    });
  });

  if (steps.length < 3 && debts.length > 1) {
    const ongoing = debts.find((d) => d.hasOpenEnd) || debts[1];
    if (ongoing) {
      steps.push({
        step: String(steps.length + 1).padStart(2, '0'),
        title: `ควบคุมยอด "${ongoing.name}"`,
        desc: ongoing.strategy,
        highlight: false,
      });
    }
  }

  // Final step: Discipline on essential & savings based on real active-month numbers
  const activeExps = getMonthExpenses(state, activeMonth, {
    includeCarryOver: true,
  });
  const activeInc = getMonthIncome(state, activeMonth);
  const essentialActual = activeExps
    .filter((e) => e.category === 'ค่าใช้จ่ายจำเป็น (40%)')
    .reduce((s, e) => s + e.amount, 0);
  const targetEssential = round2(activeInc.newIncomeTotal * (targets.essential / 100));
  const targetSavings = round2(activeInc.newIncomeTotal * (targets.savings / 100));

  steps.push({
    step: String(steps.length + 1).padStart(2, '0'),
    title: `รักษาวินัยงบจำเป็น ≤ ${targets.essential}% และออม ≥ ${targets.savings}%`,
    desc:
      activeInc.newIncomeTotal > 0
        ? `เดือน ${activeMonth} ใช้จำเป็นไป ฿${fmtCompact(essentialActual)} (เป้าไม่เกิน ฿${fmtCompact(targetEssential)}) และตั้งเป้าออมอย่างน้อย ฿${fmtCompact(targetSavings)}/เดือน`
        : 'ติดตามรายการใช้จ่ายประจำวันให้ตรงตามงบและงดสร้างหนี้ใหม่ต่อเนื่อง',
    highlight: false,
  });

  return steps;
}

export function computeProjectionForecast(
  state: BudgetState,
  horizonMode: 'recorded' | '6m' | '12m' = '6m'
): {
  rows: ProjectionMonthRow[];
  totalNewIncome: number;
  totalDeductions: number;
  totalRegularExpense: number;
  totalNetNewMinusRegular: number;
  endingBalance: number;
  endingRemainingDebt: number;
  peakCashflowReliefMonth: { month: string; freedMonthly: number } | null;
} {
  const activeMon = state.activeMonth;
  const activeIdx = Math.max(0, state.months.indexOf(activeMon));
  const extraBeyondActive = horizonMode === '12m' ? 12 : horizonMode === '6m' ? 6 : 0;

  let targetMonths = [...state.months];
  if (extraBeyondActive > 0) {
    const seqFromActive = buildFutureMonthSequence(
      state.months,
      activeMon,
      extraBeyondActive + 2
    );
    const needed = seqFromActive.slice(0, extraBeyondActive + 1).map((e) => e.month);
    needed.forEach((mon) => {
      if (!targetMonths.includes(mon)) {
        targetMonths.push(mon);
      }
    });
  }

  const lastExistingMonth = state.months[state.months.length - 1] || activeMon;
  const lastBaseInc = getBaseMonthIncome(state, lastExistingMonth);
  const existingSet = new Set(state.months);
  const cards = resolveCreditCards(state.creditCards);
  const cardMetrics = computeAllCreditCardMetrics(state);

  // Build map of expenseId -> ending month (or installment reductions)
  const linkedCardByExpId = new Map<number, ComputedCreditCardMetrics>();
  cardMetrics.forEach((cm) => {
    if (cm.linkedExpense) {
      linkedCardByExpId.set(cm.linkedExpense.id, cm);
    }
  });
  state.expenses.forEach((exp) => {
    if (!linkedCardByExpId.has(exp.id)) {
      const mId = findMatchingCreditCardId(cards, exp.name, exp.id);
      if (mId) {
        const cm = cardMetrics.find((c) => c.card.id === mId);
        if (cm) linkedCardByExpId.set(exp.id, cm);
      }
    }
  });

  // Track initial debt balances for remaining-debt projection across months
  const dynamicDebts = computeDynamicDebtPortfolio(state);
  const debtStates = dynamicDebts.map((d) => ({
    id: d.id,
    name: d.name,
    balance: d.remainingBalance,
    monthlyPayment: d.monthlyPayment,
    hasOpenEnd: Boolean(d.hasOpenEnd),
    skipActiveMonthDeduction: Boolean(d.isActiveMonthPaid),
  }));

  const rows: ProjectionMonthRow[] = [];
  let prevEffective = 0;
  let prevSourceType: 'manual' | 'calculated' | 'none' = 'none';
  let prevMonth: string | null = null;
  let cumulativeNetSurplus = 0;
  let prevRegularTotalForRelief: number | null = null;

  const activeOrd = parseThaiMonthIndex(activeMon);
  const calOrd = parseThaiMonthIndex(getCurrentThaiMonthLabel());
  const cutoffOrd =
    activeOrd !== null && calOrd !== null
      ? Math.min(activeOrd, calOrd)
      : activeOrd ?? calOrd;

  targetMonths.forEach((mon, idx) => {
    const isExisting = existingSet.has(mon);
    const monOrdinal = parseThaiMonthIndex(mon);
    const rollover = idx > 0 && prevEffective > 0 ? round2(prevEffective) : 0;
    const rolloverSourceType = idx > 0 && rollover > 0 ? prevSourceType : 'none';
    const rolloverSourceMonth = idx > 0 && rollover > 0 ? prevMonth : null;

    // Income
    let newIncomeTotal = 0;
    let deductionsTotal = 0;
    let manualActualRemaining: number | null = null;

    if (isExisting) {
      const base = getBaseMonthIncome(state, mon);
      newIncomeTotal = base.newIncomeTotal;
      deductionsTotal = base.deductionsTotal;
      manualActualRemaining = base.manualActualRemaining;
    } else {
      newIncomeTotal = round2(
        lastBaseInc.salaryNetTotal
      );
      deductionsTotal = lastBaseInc.deductionsTotal;
    }

    // Expenses by category
    const categoryTotals: Record<BudgetCategory, number> = {
      'ค่าใช้จ่ายจำเป็น (40%)': 0,
      'ภาระผ่อนหนี้ (30%)': 0,
      'เงินออม + ลงทุน (20%)': 0,
      'เงินใช้ส่วนตัว (10%)': 0,
      'สร้างความมั่งคั่ง (30%)': 0,
      'ความต้องการส่วนตัว (20%)': 0,
      'บริจาค / การกุศล (10%)': 0,
    };

    let regularExpenseTotal = 0;
    let carryOverExpenseTotal = 0;
    const endingDebtsHere: { name: string; freedMonthly: number }[] = [];

    if (isExisting) {
      const isElapsedOrActive =
        monOrdinal !== null && cutoffOrd !== null
          ? monOrdinal <= cutoffOrd
          : idx <= activeIdx;
      const expsWithCarry = getMonthExpenses(state, mon, {
        includeCarryOver: isElapsedOrActive,
      });
      expsWithCarry.forEach((e) => {
        if (e.isCarryOver) {
          carryOverExpenseTotal += e.amount;
        } else {
          regularExpenseTotal += e.amount;
          categoryTotals[e.category] = (categoryTotals[e.category] || 0) + e.amount;
        }
      });
    } else {
      const stepsAfterLast =
        monOrdinal !== null && parseThaiMonthIndex(lastExistingMonth) !== null
          ? monOrdinal - (parseThaiMonthIndex(lastExistingMonth) as number)
          : idx - (state.months.length - 1);
      const stepsAfterActive =
        monOrdinal !== null && parseThaiMonthIndex(activeMon) !== null
          ? monOrdinal - (parseThaiMonthIndex(activeMon) as number)
          : idx - activeIdx;

      state.expenses.forEach((exp) => {
        const hasPre = Object.prototype.hasOwnProperty.call(exp.amounts || {}, mon);
        let amt = 0;
        if (hasPre) {
          amt = Number(exp.amounts[mon]) || 0;
        } else {
          const endIdx = exp.recurringEndMonth
            ? parseThaiMonthIndex(exp.recurringEndMonth)
            : null;
          const isEnded =
            endIdx !== null && monOrdinal !== null && monOrdinal > endIdx;
          if (isEnded) {
            amt = 0;
          } else {
            const baseAmt = Number(exp.amounts?.[lastExistingMonth]) || 0;
            const linkedCard = linkedCardByExpId.get(exp.id);
            if (linkedCard) {
              // Drop off finished card installments dynamically
              const expiredInstReduction = linkedCard.installments
                .filter(
                  (inst) =>
                    inst.remainingMonths > 0 &&
                    stepsAfterActive > inst.remainingMonths
                )
                .reduce((s, inst) => s + inst.monthlyAmount, 0);

              if (
                !linkedCard.hasInfiniteOrOpenEnd &&
                linkedCard.remainingMonths !== null &&
                stepsAfterActive > linkedCard.remainingMonths
              ) {
                amt = 0;
              } else {
                amt = Math.max(0, round2(baseAmt - expiredInstReduction));
              }
            } else {
              amt = baseAmt;
            }
          }

          // Track exact month an expense ended if > 0 in previous step
          if (amt === 0 && stepsAfterLast >= 1) {
            const prevMonInSeq = targetMonths[idx - 1];
            const prevAmt = Number(exp.amounts?.[prevMonInSeq]) || 0;
            if (prevAmt > 0 && exp.category === 'ภาระผ่อนหนี้ (30%)') {
              endingDebtsHere.push({ name: exp.name, freedMonthly: round2(prevAmt) });
            }
          }
        }

        if (amt > 0) {
          regularExpenseTotal += amt;
          categoryTotals[exp.category] = (categoryTotals[exp.category] || 0) + amt;
        }
      });
    }

    // Check debt payoffs for this month (starting from activeIdx onward)
    // Skip activeIdx deduction if that debt's activeMonth payment was already marked paid
    if (idx >= activeIdx) {
      debtStates.forEach((d) => {
        if (d.hasOpenEnd || d.balance <= 0) return;
        if (idx === activeIdx && d.skipActiveMonthDeduction) return;
        const pay = Math.min(d.balance, Math.max(0, d.monthlyPayment));
        if (pay > 0) {
          const prevBal = d.balance;
          d.balance = round2(Math.max(0, d.balance - pay));
          if (prevBal > 0 && d.balance === 0) {
            if (!endingDebtsHere.some((item) => item.name === d.name)) {
              endingDebtsHere.push({
                name: d.name,
                freedMonthly: round2(d.monthlyPayment),
              });
            }
          }
        }
      });
    }

    const remainingTotalDebt = round2(
      debtStates.reduce((s, d) => s + (d.hasOpenEnd ? 0 : d.balance), 0)
    );

    regularExpenseTotal = round2(regularExpenseTotal);
    carryOverExpenseTotal = round2(carryOverExpenseTotal);
    const totalExpense = round2(regularExpenseTotal + carryOverExpenseTotal);
    const totalAvailableIncome = round2(newIncomeTotal + rollover);
    const calculatedNet = round2(totalAvailableIncome - totalExpense);
    const effectiveRemaining =
      manualActualRemaining !== null ? round2(manualActualRemaining) : calculatedNet;

    cumulativeNetSurplus = round2(
      cumulativeNetSurplus + (newIncomeTotal - regularExpenseTotal)
    );

    const freedFromEnding = endingDebtsHere.reduce((s, x) => s + x.freedMonthly, 0);
    const deltaDrop =
      prevRegularTotalForRelief !== null && regularExpenseTotal < prevRegularTotalForRelief
        ? round2(prevRegularTotalForRelief - regularExpenseTotal)
        : 0;
    const freedMonthlyCashflow = round2(Math.max(freedFromEnding, deltaDrop));

    rows.push({
      month: mon,
      isExisting,
      isFutureSimulated: !isExisting,
      categoryTotals,
      regularExpenseTotal,
      carryOverExpenseTotal,
      totalExpense,
      newIncomeTotal,
      deductionsTotal,
      rolloverFromPrevMonth: rollover,
      rolloverSourceMonth,
      rolloverSourceType,
      totalAvailableIncome,
      calculatedNet,
      manualActualRemaining,
      effectiveRemaining,
      cumulativeNetSurplus,
      remainingTotalDebt,
      freedMonthlyCashflow,
      endingDebtsHere,
    });

    prevEffective = effectiveRemaining;
    prevSourceType = manualActualRemaining !== null ? 'manual' : 'calculated';
    prevMonth = mon;
    prevRegularTotalForRelief = regularExpenseTotal;
  });

  const totalNewIncome = round2(rows.reduce((s, r) => s + r.newIncomeTotal, 0));
  const totalDeductions = round2(rows.reduce((s, r) => s + r.deductionsTotal, 0));
  const totalRegularExpense = round2(
    rows.reduce((s, r) => s + r.regularExpenseTotal, 0)
  );
  const totalNetNewMinusRegular = round2(totalNewIncome - totalRegularExpense);
  const lastRow = rows[rows.length - 1];
  const peakReliefRow = rows
    .filter((r) => r.freedMonthlyCashflow > 0)
    .sort((a, b) => b.freedMonthlyCashflow - a.freedMonthlyCashflow)[0];

  return {
    rows,
    totalNewIncome,
    totalDeductions,
    totalRegularExpense,
    totalNetNewMinusRegular,
    endingBalance: lastRow ? lastRow.effectiveRemaining : 0,
    endingRemainingDebt: lastRow ? lastRow.remainingTotalDebt : 0,
    peakCashflowReliefMonth: peakReliefRow
      ? {
          month: peakReliefRow.month,
          freedMonthly: peakReliefRow.freedMonthlyCashflow,
        }
      : null,
  };
}

export function simulateDebtPayoffWhatIf(
  state: BudgetState,
  params: {
    extraMonthlyPayoff: number;
    expenseReduction: number;
    strategy: 'snowball' | 'avalanche' | 'highest-payment' | 'priority-order';
    horizonMonths?: number;
    itemOverrides?: Record<string, DebtSimulationItemOverride>;
  }
): DebtSimulationResult {
  const allPortfolioDebts = computeDynamicDebtPortfolio(state);
  const overrides = params.itemOverrides || {};

  const preparedItems = allPortfolioDebts
    .map((d) => {
      const ov = overrides[d.id];
      const included = ov?.included !== false;
      const portfolioBalance =
        d.remainingBalance > 0
          ? round2(d.remainingBalance)
          : round2(d.monthlyPayment);
      const effectiveBalance =
        typeof ov?.customBalance === 'number' &&
        Number.isFinite(ov.customBalance) &&
        ov.customBalance >= 0
          ? round2(ov.customBalance)
          : portfolioBalance;
      const monthlyPayment =
        d.monthlyPayment > 0
          ? round2(d.monthlyPayment)
          : round2(effectiveBalance);
      const annualInterestRate = Math.max(
        0,
        round2(Number(d.annualInterestRate) || 0)
      );
      const extraMonthly = Math.max(0, round2(Number(ov?.extraMonthly) || 0));
      const pinnedFirst = Boolean(ov?.pinnedFirst);
      return {
        debt: d,
        included,
        portfolioBalance,
        effectiveBalance,
        monthlyPayment,
        annualInterestRate,
        extraMonthly,
        pinnedFirst,
      };
    })
    .filter(
      (item) =>
        item.portfolioBalance > 0 ||
        item.effectiveBalance > 0 ||
        item.monthlyPayment > 0
    );

  const activeSimItems = preparedItems.filter(
    (item) =>
      item.included && item.effectiveBalance > 0 && item.monthlyPayment > 0
  );

  const totalAllPortfolioDebt = round2(
    preparedItems.reduce((s, item) => s + item.effectiveBalance, 0)
  );
  const totalFiniteDebt = round2(
    activeSimItems.reduce((s, item) => s + item.effectiveBalance, 0)
  );
  const totalMonthlyDebtPayment = round2(
    activeSimItems.reduce((s, item) => s + item.monthlyPayment, 0)
  );
  const totalItemExtras = round2(
    activeSimItems.reduce((s, item) => s + item.extraMonthly, 0)
  );

  const extraMonthly = Math.max(0, Number(params.extraMonthlyPayoff) || 0);
  const expenseCut = Math.max(0, Number(params.expenseReduction) || 0);
  const globalExtraBudget = round2(extraMonthly + expenseCut);
  const simulatedExtraBudget = round2(globalExtraBudget + totalItemExtras);
  const horizon = Math.max(12, params.horizonMonths || 12);
  const maxSimMonths = 120;

  const futureSeq = buildFutureMonthSequence(
    state.months,
    state.activeMonth,
    maxSimMonths + 2
  );

  type SimDebt = {
    id: string;
    name: string;
    rank: number;
    initialBalance: number;
    balance: number;
    monthlyPayment: number;
    annualInterestRate: number;
    extraMonthly: number;
    pinnedFirst: boolean;
    paidOffMonthIdx: number | null;
    totalInterest: number;
  };

  const sortOrder = (a: SimDebt, b: SimDebt) => {
    if (a.pinnedFirst !== b.pinnedFirst) {
      return a.pinnedFirst ? -1 : 1;
    }
    if (params.strategy === 'avalanche') {
      if (b.annualInterestRate !== a.annualInterestRate) {
        return b.annualInterestRate - a.annualInterestRate;
      }
      if (a.initialBalance !== b.initialBalance) {
        return a.initialBalance - b.initialBalance;
      }
      return a.rank - b.rank;
    }
    if (params.strategy === 'highest-payment') {
      if (b.monthlyPayment !== a.monthlyPayment) {
        return b.monthlyPayment - a.monthlyPayment;
      }
      return a.rank - b.rank;
    }
    if (params.strategy === 'priority-order') {
      return a.rank - b.rank;
    }
    if (a.initialBalance !== b.initialBalance) {
      return a.initialBalance - b.initialBalance;
    }
    return a.rank - b.rank;
  };

  const baseDebts: SimDebt[] = activeSimItems
    .map((item) => ({
      id: item.debt.id,
      name: item.debt.name,
      rank: item.debt.rank,
      initialBalance: item.effectiveBalance,
      balance: item.effectiveBalance,
      monthlyPayment: item.monthlyPayment,
      annualInterestRate: item.annualInterestRate,
      extraMonthly: 0,
      pinnedFirst: item.pinnedFirst,
      paidOffMonthIdx: null,
      totalInterest: 0,
    }))
    .sort(sortOrder);

  const simDebts: SimDebt[] = activeSimItems
    .map((item) => ({
      id: item.debt.id,
      name: item.debt.name,
      rank: item.debt.rank,
      initialBalance: item.effectiveBalance,
      balance: item.effectiveBalance,
      monthlyPayment: item.monthlyPayment,
      annualInterestRate: item.annualInterestRate,
      extraMonthly: item.extraMonthly,
      pinnedFirst: item.pinnedFirst,
      paidOffMonthIdx: null,
      totalInterest: 0,
    }))
    .sort(sortOrder);

  const activeCash = getMonthIncome(state, state.activeMonth);
  const activeExps = getMonthExpenses(state, state.activeMonth, {
    includeCarryOver: false,
  }).reduce((s, e) => s + e.amount, 0);
  const baseMonthlySurplus = round2(activeCash.newIncomeTotal - activeExps);

  let baselinePayoffMonths: number | null =
    activeSimItems.length === 0 ? 0 : null;
  let simulatedPayoffMonths: number | null =
    activeSimItems.length === 0 ? 0 : null;
  let baseCumCash = 0;
  let simCumCash = 0;
  let horizonCashGain = 0;
  const monthlyComparison: DebtSimulationResult['monthlyComparison'] = [];

  for (let mIdx = 0; mIdx < maxSimMonths; mIdx++) {
    const monLabel = futureSeq[mIdx]?.month || `+${mIdx + 1}ด.`;

    // Baseline month step (accrue monthly interest once on remaining balance, then pay regular monthlyPayment)
    let basePaidThisMonth = 0;
    baseDebts.forEach((d) => {
      if (d.balance <= 0) return;
      if (d.annualInterestRate > 0) {
        const interest = round2(d.balance * (d.annualInterestRate / 100 / 12));
        d.balance = round2(d.balance + interest);
        d.totalInterest = round2(d.totalInterest + interest);
      }
      const p = Math.min(d.balance, d.monthlyPayment);
      d.balance = round2(Math.max(0, d.balance - p));
      basePaidThisMonth += p;
      if (d.balance === 0 && d.paidOffMonthIdx === null) {
        d.paidOffMonthIdx = mIdx;
      }
    });
    const baseRem = round2(baseDebts.reduce((s, d) => s + d.balance, 0));
    if (baselinePayoffMonths === null && baseRem === 0) {
      baselinePayoffMonths = mIdx + 1;
    }

    // What-If Snowball/Avalanche month step:
    // 0) Accrue monthly interest once on active balances
    // 1) All active debts get their regular monthlyPayment
    // 2) Active debts with per-item extraMonthly get their targeted boost first (excess overflows into pool)
    // 3) Global extra budget + freed monthlyPayment + freed item extras from closed debts cascade in strategy order
    const closedBeforeStep = new Set(
      simDebts.filter((d) => d.balance <= 0).map((d) => d.id)
    );
    const closedMonthlyPool = simDebts
      .filter((d) => closedBeforeStep.has(d.id))
      .reduce((s, d) => s + d.monthlyPayment + d.extraMonthly, 0);
    let extraPool = round2(globalExtraBudget + closedMonthlyPool);
    let simPaidThisMonth = 0;

    simDebts.forEach((d) => {
      if (d.balance <= 0) return;
      if (d.annualInterestRate > 0) {
        const interest = round2(d.balance * (d.annualInterestRate / 100 / 12));
        d.balance = round2(d.balance + interest);
        d.totalInterest = round2(d.totalInterest + interest);
      }
      const p = Math.min(d.balance, d.monthlyPayment);
      d.balance = round2(Math.max(0, d.balance - p));
      simPaidThisMonth += p;
      if (d.balance === 0 && d.paidOffMonthIdx === null) {
        d.paidOffMonthIdx = mIdx;
      }
    });

    simDebts.forEach((d) => {
      if (d.extraMonthly <= 0) return;
      if (d.balance <= 0) {
        // Already paid off by minimum in THIS month; roll targeted extra into pool once
        if (!closedBeforeStep.has(d.id)) {
          extraPool = round2(extraPool + d.extraMonthly);
        }
        return;
      }
      const p = Math.min(d.balance, d.extraMonthly);
      d.balance = round2(Math.max(0, d.balance - p));
      simPaidThisMonth += p;
      const unused = round2(d.extraMonthly - p);
      if (unused > 0) {
        extraPool = round2(extraPool + unused);
      }
      if (d.balance === 0 && d.paidOffMonthIdx === null) {
        d.paidOffMonthIdx = mIdx;
      }
    });

    const targetOrder = [...simDebts]
      .filter((d) => d.balance > 0)
      .sort(sortOrder);
    for (const d of targetOrder) {
      if (extraPool <= 0) break;
      const extraPay = Math.min(d.balance, extraPool);
      d.balance = round2(Math.max(0, d.balance - extraPay));
      extraPool = round2(extraPool - extraPay);
      simPaidThisMonth += extraPay;
      if (d.balance === 0 && d.paidOffMonthIdx === null) {
        d.paidOffMonthIdx = mIdx;
      }
    }

    const simRem = round2(simDebts.reduce((s, d) => s + d.balance, 0));
    if (simulatedPayoffMonths === null && simRem === 0) {
      simulatedPayoffMonths = mIdx + 1;
    }

    const freedBaseDebtCash = Math.max(
      0,
      totalMonthlyDebtPayment - basePaidThisMonth
    );
    const freedSimDebtCash = Math.max(
      0,
      totalMonthlyDebtPayment - simPaidThisMonth
    );
    baseCumCash = round2(baseCumCash + baseMonthlySurplus + freedBaseDebtCash);
    simCumCash = round2(
      simCumCash + baseMonthlySurplus + expenseCut + freedSimDebtCash
    );

    if (mIdx < horizon) {
      monthlyComparison.push({
        month: monLabel,
        baselineRemainingDebt: baseRem,
        simulatedRemainingDebt: simRem,
        baselineCumulativeCash: baseCumCash,
        simulatedCumulativeCash: simCumCash,
      });
      horizonCashGain = round2(simCumCash - baseCumCash);
    }
  }

  const monthsSaved =
    baselinePayoffMonths !== null && simulatedPayoffMonths !== null
      ? Math.max(0, baselinePayoffMonths - simulatedPayoffMonths)
      : simulatedPayoffMonths !== null && baselinePayoffMonths === null
      ? Math.max(1, maxSimMonths - simulatedPayoffMonths)
      : 0;

  const baselineDebtFreeMonth =
    baselinePayoffMonths !== null && baselinePayoffMonths > 0
      ? futureSeq[baselinePayoffMonths - 1]?.month || null
      : null;
  const simulatedDebtFreeMonth =
    simulatedPayoffMonths !== null && simulatedPayoffMonths > 0
      ? futureSeq[simulatedPayoffMonths - 1]?.month || null
      : null;

  const baselineTotalInterest = round2(
    baseDebts.reduce((s, d) => s + d.totalInterest, 0)
  );
  const simulatedTotalInterest = round2(
    simDebts.reduce((s, d) => s + d.totalInterest, 0)
  );
  const totalInterestSaved = round2(
    Math.max(0, baselineTotalInterest - simulatedTotalInterest)
  );

  const itemResults: DebtSimulationPerItemResult[] = preparedItems.map((item) => {
    const bDebt = baseDebts.find((b) => b.id === item.debt.id);
    const sDebt = simDebts.find((s) => s.id === item.debt.id);
    const bIdx = bDebt?.paidOffMonthIdx ?? null;
    const sIdx = sDebt?.paidOffMonthIdx ?? null;
    const bMonths = bIdx !== null ? bIdx + 1 : null;
    const sMonths = sIdx !== null ? sIdx + 1 : null;
    const bLabel = bIdx !== null ? futureSeq[bIdx]?.month || null : null;
    const sLabel = sIdx !== null ? futureSeq[sIdx]?.month || null : null;
    const saved =
      sIdx !== null && bIdx !== null
        ? Math.max(0, bIdx - sIdx)
        : sIdx !== null && bIdx === null
        ? Math.max(1, maxSimMonths - sIdx)
        : 0;
    const bInt = round2(bDebt?.totalInterest || 0);
    const sInt = round2(sDebt?.totalInterest || 0);
    return {
      id: item.debt.id,
      name: item.debt.name,
      rank: item.debt.rank,
      sourceType: item.debt.sourceType,
      hasOpenEnd: Boolean(item.debt.hasOpenEnd),
      included: item.included,
      portfolioBalance: item.portfolioBalance,
      effectiveBalance: item.effectiveBalance,
      monthlyPayment: item.monthlyPayment,
      annualInterestRate: item.annualInterestRate,
      extraMonthly: item.extraMonthly,
      pinnedFirst: item.pinnedFirst,
      baselinePayoffMonths: bMonths,
      baselinePayoffMonth: bLabel,
      simulatedPayoffMonths: sMonths,
      simulatedPayoffMonth: sLabel,
      monthsSaved: saved,
      baselineTotalInterest: bInt,
      simulatedTotalInterest: sInt,
      interestSaved: round2(Math.max(0, bInt - sInt)),
    };
  });

  // Find earliest-accelerated debt under simulation
  let nextPayoffShift: DebtSimulationResult['nextPayoffShift'] = null;
  const acceleratedSorted = itemResults
    .filter((r) => r.included && r.monthsSaved > 0 && r.simulatedPayoffMonths !== null)
    .sort(
      (a, b) =>
        (a.simulatedPayoffMonths || 999) - (b.simulatedPayoffMonths || 999)
    );
  if (acceleratedSorted.length > 0) {
    const first = acceleratedSorted[0];
    nextPayoffShift = {
      name: first.name,
      baselineMonth: first.baselinePayoffMonth,
      simulatedMonth: first.simulatedPayoffMonth,
      monthsEarlier: first.monthsSaved,
    };
  }

  return {
    baselinePayoffMonths,
    simulatedPayoffMonths,
    monthsSaved,
    baselineDebtFreeMonth,
    simulatedDebtFreeMonth,
    baselineTotalInterest,
    simulatedTotalInterest,
    totalInterestSaved,
    nextPayoffShift,
    totalFiniteDebt,
    totalAllPortfolioDebt,
    includedCount: activeSimItems.length,
    totalPortfolioCount: preparedItems.length,
    totalMonthlyDebtPayment,
    simulatedExtraBudget,
    horizonCashGain,
    itemResults,
    monthlyComparison,
  };
}

export function estimateCardDefaultInterestRate(
  cm: ComputedCreditCardMetrics
): number {
  if (
    typeof cm.card.interestRate === 'number' &&
    Number.isFinite(cm.card.interestRate) &&
    cm.card.interestRate >= 0
  ) {
    return round2(cm.card.interestRate);
  }
  const hasOnlyZeroInst =
    cm.activeInstallmentsCount > 0 &&
    cm.generalUsedAmount <= 0 &&
    cm.installments
      .filter((i) => i.remainingMonths > 0)
      .every((i) => i.isZeroInterest);
  if (hasOnlyZeroInst) {
    return 0;
  }
  return 16;
}

export function estimateCardDefaultMinimum(
  cm: ComputedCreditCardMetrics
): { amount: number; isConfigured: boolean } {
  if (
    typeof cm.card.minimumPayment === 'number' &&
    Number.isFinite(cm.card.minimumPayment) &&
    cm.card.minimumPayment >= 0
  ) {
    return {
      amount: round2(cm.card.minimumPayment),
      isConfigured: true,
    };
  }
  if (cm.usedAmount <= 0) {
    return { amount: 0, isConfigured: false };
  }
  if (cm.generalUsedAmount <= 0 && cm.installmentsMonthlyTotal > 0) {
    return {
      amount: Math.min(cm.usedAmount, round2(cm.installmentsMonthlyTotal)),
      isConfigured: false,
    };
  }
  const estimated = round2(
    Math.max(500, cm.generalUsedAmount * 0.1 + cm.installmentsMonthlyTotal)
  );
  return {
    amount: Math.min(cm.usedAmount, estimated),
    isConfigured: false,
  };
}

export function simulateRevolvingPayoff(
  balance: number,
  monthlyPayment: number,
  annualRatePct: number
): {
  months: number;
  totalInterest: number;
  neverEnds: boolean;
  firstMonthInterest: number;
} {
  const b0 = Math.max(0, Number(balance) || 0);
  const pmt = Math.max(0, Number(monthlyPayment) || 0);
  const r = Math.max(0, Number(annualRatePct) || 0) / 100 / 12;
  const firstMonthInterest = round2(b0 * r);

  if (b0 <= 0) {
    return { months: 0, totalInterest: 0, neverEnds: false, firstMonthInterest: 0 };
  }
  if (pmt <= 0 || pmt <= b0 * r + 0.5) {
    return {
      months: 240,
      totalInterest: round2(b0 * r * 120),
      neverEnds: true,
      firstMonthInterest,
    };
  }

  let rem = b0;
  let months = 0;
  let totalInterest = 0;
  const MAX_MONTHS = 240;

  while (rem > 0.01 && months < MAX_MONTHS) {
    months += 1;
    const interest = rem * r;
    totalInterest += interest;
    const principalPlusInt = rem + interest;
    const actualPay = Math.min(principalPlusInt, pmt);
    rem = principalPlusInt - actualPay;
  }

  return {
    months,
    totalInterest: round2(totalInterest),
    neverEnds: rem > 1 || months >= MAX_MONTHS,
    firstMonthInterest,
  };
}

export function computeCardPaymentAllocationPlan(
  state: BudgetState,
  options: {
    budgetMode?: CardAllocationBudgetMode;
    totalBudget?: number;
    extraPool?: number;
    reserveBuffer?: number;
    strategy: CardAllocationStrategy;
    unpaidOnly?: boolean;
  }
): CardAllocationPlan {
  const m = state.activeMonth;
  const metrics = computeAllCreditCardMetrics(state);
  const unpaidOnly = options.unpaidOnly ?? false;
  const reserveBuffer = Math.max(0, round2(Number(options.reserveBuffer) || 0));

  // Build real cashflow & non-card expense reality for the active month
  const chain = computeMonthlyCashflowChain(state);
  const cashInfo = chain[m];
  const activeOrd = parseThaiMonthIndex(m);
  const calOrd = parseThaiMonthIndex(getCurrentThaiMonthLabel());
  const cutoffOrd =
    activeOrd !== null && calOrd !== null
      ? Math.min(activeOrd, calOrd)
      : activeOrd ?? calOrd;
  const includeCarryOver =
    activeOrd !== null && cutoffOrd !== null ? activeOrd <= cutoffOrd : true;
  const monthExpenses = getMonthExpenses(state, m, { includeCarryOver });

  const linkedCardExpIds = new Set<number>();
  metrics.forEach((cm) => {
    if (cm.linkedExpense) linkedCardExpIds.add(cm.linkedExpense.id);
  });

  const nonCardExpenses = monthExpenses.filter(
    (e) => e.isCarryOver || !linkedCardExpIds.has(e.id)
  );
  const nonCardExpensesTotal = round2(
    nonCardExpenses.reduce((s, e) => s + e.amount, 0)
  );
  const nonCardPaidTotal = round2(
    nonCardExpenses.filter((e) => e.isPaid).reduce((s, e) => s + e.amount, 0)
  );
  const nonCardUnpaidTotal = round2(
    Math.max(0, nonCardExpensesTotal - nonCardPaidTotal)
  );
  const topNonCardExpenses: CardAllocationNonCardExpenseSummary[] = [
    ...nonCardExpenses,
  ]
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 6)
    .map((e) => ({
      id: e.id,
      name: e.name,
      category: e.category,
      amount: e.amount,
      isPaid: e.isPaid,
      isCarryOver: e.isCarryOver,
    }));

  const seenPaidCardExpIds = new Set<number>();
  let alreadyPaidCardTotalExcluded = 0;
  if (unpaidOnly) {
    metrics.forEach((cm) => {
      if (cm.isActiveMonthPaid && cm.activeMonthPayment > 0) {
        if (cm.linkedExpense) {
          if (seenPaidCardExpIds.has(cm.linkedExpense.id)) return;
          seenPaidCardExpIds.add(cm.linkedExpense.id);
        }
        alreadyPaidCardTotalExcluded += cm.activeMonthPayment;
      }
    });
    alreadyPaidCardTotalExcluded = round2(alreadyPaidCardTotalExcluded);
  }

  const totalAvailableIncome = cashInfo
    ? cashInfo.totalWithRollover
    : getMonthIncome(state, m).total;
  const rawAffordableAfterOtherExpenses = round2(
    totalAvailableIncome - nonCardExpensesTotal - alreadyPaidCardTotalExcluded
  );
  const affordableCardBudget = round2(
    Math.max(0, rawAffordableAfterOtherExpenses - reserveBuffer)
  );

  const baseEntries = metrics.map((cm) => {
    const estMin = estimateCardDefaultMinimum(cm);
    const ratePct = estimateCardDefaultInterestRate(cm);
    const currentPayment = round2(Math.max(0, cm.activeMonthPayment));
    const hasDebtOrMin =
      cm.usedAmount > 0 || estMin.amount > 0 || currentPayment > 0;
    const isEligible = hasDebtOrMin && (!unpaidOnly || !cm.isActiveMonthPaid);

    // Minimum required this month (capped at remaining balance when balance is known)
    const minRequired =
      cm.usedAmount > 0
        ? Math.min(cm.usedAmount, estMin.amount)
        : estMin.amount;

    const autoDetectedMin =
      minRequired > 0 &&
      currentPayment > 0 &&
      currentPayment <= minRequired * 1.08 &&
      cm.usedAmount > minRequired * 1.2;

    const isPayingMinimum =
      typeof cm.card.isMinimumPayMode === 'boolean'
        ? cm.card.isMinimumPayMode
        : autoDetectedMin ||
          (minRequired > 0 && currentPayment === 0 && cm.usedAmount > 0);

    const maxPayableCap =
      cm.usedAmount > 0
        ? round2(cm.usedAmount)
        : Math.max(minRequired, currentPayment, 10000);

    return {
      cm,
      minimumAmount: round2(minRequired),
      isConfiguredMinimum: estMin.isConfigured,
      interestRatePct: ratePct,
      isPayingMinimum,
      currentPayment,
      isEligible,
      maxPayableCap,
    };
  });

  const eligibleEntries = baseEntries.filter((e) => e.isEligible);
  const totalMinimumRequired = round2(
    eligibleEntries.reduce((s, e) => s + e.minimumAmount, 0)
  );
  const totalCurrentPayment = round2(
    eligibleEntries.reduce((s, e) => s + e.currentPayment, 0)
  );
  const affordableExtraAboveMin = round2(
    Math.max(0, affordableCardBudget - totalMinimumRequired)
  );

  let budgetInput: number;
  if (
    typeof options.totalBudget === 'number' &&
    Number.isFinite(options.totalBudget) &&
    options.totalBudget >= 0
  ) {
    budgetInput = round2(options.totalBudget);
  } else if (options.budgetMode === 'extra') {
    const extraAdd = Math.max(0, Number(options.extraPool) || 0);
    budgetInput = round2(
      Math.max(totalCurrentPayment, totalMinimumRequired) + extraAdd
    );
  } else if (options.budgetMode === 'auto_cashflow') {
    budgetInput = affordableCardBudget;
  } else {
    budgetInput = Math.max(totalCurrentPayment, totalMinimumRequired);
  }

  const hasShortfall = budgetInput + 0.01 < totalMinimumRequired;
  const allocatedMap = new Map<string, number>();

  if (eligibleEntries.length > 0) {
    if (hasShortfall) {
      // Scale proportionally across required minimums when budget < sum of minimums
      let remaining = budgetInput;
      eligibleEntries.forEach((entry, idx) => {
        if (totalMinimumRequired <= 0) {
          allocatedMap.set(entry.cm.card.id, 0);
          return;
        }
        const share =
          idx === eligibleEntries.length - 1
            ? remaining
            : round2((entry.minimumAmount / totalMinimumRequired) * budgetInput);
        const clamped = Math.max(0, Math.min(remaining, share));
        allocatedMap.set(entry.cm.card.id, clamped);
        remaining = round2(Math.max(0, remaining - clamped));
      });
    } else {
      // Step 1: Cover every eligible card's minimum first
      eligibleEntries.forEach((entry) => {
        allocatedMap.set(entry.cm.card.id, entry.minimumAmount);
      });

      let extraPool = round2(Math.max(0, budgetInput - totalMinimumRequired));

      if (extraPool > 0) {
        // Build priority order for extra cash distribution
        const ranked = [...eligibleEntries].sort((a, b) => {
          if (options.strategy === 'avalanche') {
            if (b.interestRatePct !== a.interestRatePct) {
              return b.interestRatePct - a.interestRatePct;
            }
            if (a.isPayingMinimum !== b.isPayingMinimum) {
              return a.isPayingMinimum ? -1 : 1;
            }
            return b.cm.usedAmount - a.cm.usedAmount;
          }
          if (options.strategy === 'snowball') {
            const aBal = a.cm.usedAmount > 0 ? a.cm.usedAmount : a.minimumAmount;
            const bBal = b.cm.usedAmount > 0 ? b.cm.usedAmount : b.minimumAmount;
            if (aBal !== bBal) return aBal - bBal;
            return b.interestRatePct - a.interestRatePct;
          }
          if (a.isPayingMinimum !== b.isPayingMinimum) {
            return a.isPayingMinimum ? -1 : 1;
          }
          return b.interestRatePct - a.interestRatePct;
        });

        // Target cards with room to pay extra (skip 0% pure installment cards first unless only option)
        const revolvingCandidates = ranked.filter(
          (e) =>
            e.interestRatePct > 0 ||
            e.isPayingMinimum ||
            e.cm.generalUsedAmount > 0
        );
        const targetPool =
          revolvingCandidates.length > 0 ? revolvingCandidates : ranked;

        if (options.strategy === 'balanced') {
          const weights = targetPool.map((e) => {
            const room = Math.max(
              0,
              e.maxPayableCap - (allocatedMap.get(e.cm.card.id) || 0)
            );
            if (room <= 0) return 0;
            const minBonus = e.isPayingMinimum ? 1.5 : 0.7;
            const rateWeight = Math.max(1, e.interestRatePct / 10);
            return minBonus * rateWeight;
          });
          const weightSum = weights.reduce((s, w) => s + w, 0);
          if (weightSum > 0) {
            let left = extraPool;
            targetPool.forEach((e, i) => {
              const cur = allocatedMap.get(e.cm.card.id) || 0;
              const room = Math.max(0, e.maxPayableCap - cur);
              if (room <= 0 || weights[i] <= 0 || left <= 0) return;
              const rawShare =
                i === targetPool.length - 1
                  ? left
                  : Math.round(((weights[i] / weightSum) * extraPool) / 50) *
                    50;
              const give = Math.min(room, left, Math.max(0, rawShare));
              allocatedMap.set(e.cm.card.id, round2(cur + give));
              left = round2(left - give);
            });
            extraPool = left;
          }
        } else {
          // Avalanche / Snowball: allocate primary 65% to #1 priority card and spread remainder across other minimum-paying cards
          const minPayingPool = targetPool.filter((e) => e.isPayingMinimum);
          if (minPayingPool.length > 1 && extraPool >= 400) {
            const lead = targetPool[0];
            const leadCur = allocatedMap.get(lead.cm.card.id) || 0;
            const leadRoom = Math.max(0, lead.maxPayableCap - leadCur);
            const leadShare = Math.min(
              leadRoom,
              Math.round((extraPool * 0.65) / 50) * 50
            );
            allocatedMap.set(lead.cm.card.id, round2(leadCur + leadShare));
            extraPool = round2(extraPool - leadShare);

            const others = targetPool.slice(1).filter((e) => e.isPayingMinimum);
            if (others.length > 0 && extraPool > 0) {
              const eachBase =
                Math.floor(extraPool / others.length / 50) * 50;
              others.forEach((o) => {
                const cur = allocatedMap.get(o.cm.card.id) || 0;
                const room = Math.max(0, o.maxPayableCap - cur);
                const give = Math.min(room, extraPool, Math.max(0, eachBase));
                if (give > 0) {
                  allocatedMap.set(o.cm.card.id, round2(cur + give));
                  extraPool = round2(extraPool - give);
                }
              });
            }
          }
        }

        // Waterfall any remaining extraPool down priority list
        if (extraPool > 0) {
          for (const e of ranked) {
            if (extraPool <= 0) break;
            const cur = allocatedMap.get(e.cm.card.id) || 0;
            const room = Math.max(0, e.maxPayableCap - cur);
            if (room <= 0) continue;
            const give = Math.min(room, extraPool);
            allocatedMap.set(e.cm.card.id, round2(cur + give));
            extraPool = round2(extraPool - give);
          }
        }
      }
    }
  }

  // Priority ranking order lookup
  const priorityOrderedIds = [...eligibleEntries]
    .sort((a, b) => {
      if (options.strategy === 'snowball') {
        const aBal = a.cm.usedAmount > 0 ? a.cm.usedAmount : a.minimumAmount;
        const bBal = b.cm.usedAmount > 0 ? b.cm.usedAmount : b.minimumAmount;
        if (aBal !== bBal) return aBal - bBal;
      } else {
        if (b.interestRatePct !== a.interestRatePct) {
          return b.interestRatePct - a.interestRatePct;
        }
      }
      if (a.isPayingMinimum !== b.isPayingMinimum) {
        return a.isPayingMinimum ? -1 : 1;
      }
      return b.cm.usedAmount - a.cm.usedAmount;
    })
    .map((e) => e.cm.card.id);

  const items: CardAllocationItem[] = baseEntries.map((entry) => {
    const {
      cm,
      minimumAmount,
      isConfiguredMinimum,
      interestRatePct,
      isPayingMinimum,
      currentPayment,
      isEligible,
      maxPayableCap,
    } = entry;

    const recommendedTotal = isEligible
      ? round2(allocatedMap.get(cm.card.id) ?? minimumAmount)
      : currentPayment;
    const recommendedExtraAboveMin = isEligible
      ? round2(Math.max(0, recommendedTotal - minimumAmount))
      : 0;
    const deltaFromCurrent = round2(recommendedTotal - currentPayment);

    const simBalance = cm.usedAmount > 0 ? cm.usedAmount : 0;
    const minBaselineAmt = minimumAmount > 0 ? minimumAmount : currentPayment;
    const minSim = simulateRevolvingPayoff(
      simBalance,
      minBaselineAmt,
      interestRatePct
    );
    const recSim = simulateRevolvingPayoff(
      simBalance,
      recommendedTotal > 0 ? recommendedTotal : minBaselineAmt,
      interestRatePct
    );

    // Cashflow-aware benchmark extra above minimum: NEVER suggest adding more than actual post-expense capacity!
    let rawBenchmarkExtra = 0;
    if (simBalance > 0 && minimumAmount > 0 && affordableExtraAboveMin > 0) {
      const targetByRatio = Math.max(
        500,
        Math.round((minimumAmount * 0.5) / 100) * 100
      );
      const minInterestCover = Math.max(
        300,
        Math.ceil((minSim.firstMonthInterest * 1.5) / 100) * 100
      );
      const roomAboveMin = Math.max(0, maxPayableCap - minimumAmount);
      rawBenchmarkExtra = Math.min(
        roomAboveMin,
        affordableExtraAboveMin,
        Math.max(targetByRatio, minInterestCover)
      );
    }
    const benchmarkExtraAboveMin = round2(rawBenchmarkExtra);
    const benchmarkTotal = round2(minimumAmount + benchmarkExtraAboveMin);
    const benchSim = simulateRevolvingPayoff(
      simBalance,
      benchmarkTotal > 0 ? benchmarkTotal : minBaselineAmt,
      interestRatePct
    );

    const monthsSaved =
      simBalance > 0 && recommendedTotal > minBaselineAmt
        ? Math.max(0, minSim.months - recSim.months)
        : 0;
    const interestSaved =
      simBalance > 0 && recommendedTotal > minBaselineAmt
        ? round2(Math.max(0, minSim.totalInterest - recSim.totalInterest))
        : 0;

    const benchmarkMonthsSaved =
      simBalance > 0 && benchmarkTotal > minBaselineAmt
        ? Math.max(0, minSim.months - benchSim.months)
        : 0;
    const benchmarkInterestSaved =
      simBalance > 0 && benchmarkTotal > minBaselineAmt
        ? round2(Math.max(0, minSim.totalInterest - benchSim.totalInterest))
        : 0;

    const priorityIdx = priorityOrderedIds.indexOf(cm.card.id);
    const priorityOrder = priorityIdx >= 0 ? priorityIdx + 1 : 99;

    let warningText: string | null = null;
    if (isEligible && simBalance > 0 && minimumAmount > 0) {
      if (recommendedTotal + 0.01 < minimumAmount) {
        warningText = `งบหลังหักรายจ่ายอื่นจัดสรรได้ต่ำกว่าขั้นต่ำ (ขาดอีก ฿${fmtCompact(
          minimumAmount - recommendedTotal
        )})`;
      } else if (minSim.neverEnds) {
        warningText = `ยอดขั้นต่ำ ฿${fmtCompact(
          minimumAmount
        )} น้อยกว่าหรือเท่ากับดอกเบี้ย/ด. (฿${fmtCompact(
          minSim.firstMonthInterest
        )}) ทำให้ยอดต้นไม่ลด`;
      }
    }

    let reasonText = 'ชำระตามรอบบิลปกติ';
    if (!isEligible) {
      reasonText = cm.isActiveMonthPaid
        ? 'จ่ายครบแล้วในเดือนนี้'
        : 'ไม่มีหนี้ค้างชำระ';
    } else if (hasShortfall) {
      reasonText = `งบหลังกันรายจ่ายอื่นเหลือ ฿${fmtCompact(
        budgetInput
      )} ไม่พอจ่ายขั้นต่ำครบทุกใบ จึงแบ่งตามสัดส่วนขั้นต่ำ`;
    } else if (recommendedExtraAboveMin > 0) {
      if (priorityOrder === 1 && options.strategy === 'avalanche') {
        reasonText = `หลังหักรายจ่ายอื่นมีงบเหลือ + ดอกเบี้ยสูง (${interestRatePct}%/ปี) จึงเน้นโปะ +฿${fmtCompact(
          recommendedExtraAboveMin
        )}`;
      } else if (priorityOrder === 1 && options.strategy === 'snowball') {
        reasonText = `หลังหักรายจ่ายอื่นมีงบเหลือ + หนี้น้อยปิดไว จึงเน้นโปะ +฿${fmtCompact(
          recommendedExtraAboveMin
        )}`;
      } else {
        reasonText = `กันรายจ่ายอื่นและขั้นต่ำ ฿${fmtCompact(
          minimumAmount
        )} แล้ว เติมตัดต้นตามงบอีก +฿${fmtCompact(recommendedExtraAboveMin)}`;
      }
    } else if (isPayingMinimum) {
      if (affordableExtraAboveMin <= 0) {
        reasonText = `เดือนนี้หลังหักรายจ่ายอื่นไม่พอเติมเพิ่ม แนะนำจ่ายขั้นต่ำ ฿${fmtCompact(
          minimumAmount
        )} เพื่อไม่ให้รายจ่ายอื่นติดลบ`;
      } else if (benchmarkExtraAboveMin > 0) {
        reasonText = `จ่ายขั้นต่ำ ฿${fmtCompact(
          minimumAmount
        )} (หากโยกงบจากบัตรอื่นสามารถเติมได้ +฿${fmtCompact(
          benchmarkExtraAboveMin
        )})`;
      } else {
        reasonText = `กันยอดขั้นต่ำ ฿${fmtCompact(minimumAmount)} ตามกำลังจ่ายเดือนนี้`;
      }
    } else if (minimumAmount > 0) {
      reasonText = `กันยอดขั้นต่ำ ฿${fmtCompact(minimumAmount)} ไว้ครบแล้ว`;
    }

    return {
      cardId: cm.card.id,
      cardName: cm.card.name,
      issuerLabel: cm.card.issuerLabel,
      accentColor: cm.card.accentColor,
      usedAmount: cm.usedAmount,
      creditLimit: cm.creditLimit,
      utilizationPct: cm.utilizationPct,
      isActiveMonthPaid: cm.isActiveMonthPaid,
      isEligibleForAllocation: isEligible,
      minimumAmount,
      isConfiguredMinimum,
      interestRatePct,
      isPayingMinimum,
      currentPayment,
      recommendedTotal,
      recommendedExtraAboveMin,
      deltaFromCurrent,
      benchmarkExtraAboveMin,
      benchmarkTotal,
      minOnlyMonths: minSim.months,
      minOnlyInterest: minSim.totalInterest,
      minOnlyNeverEnds: minSim.neverEnds,
      recommendedMonths: recSim.months,
      recommendedInterest: recSim.totalInterest,
      recommendedNeverEnds: recSim.neverEnds,
      benchmarkMonths: benchSim.months,
      benchmarkInterest: benchSim.totalInterest,
      monthsSaved,
      interestSaved,
      benchmarkMonthsSaved,
      benchmarkInterestSaved,
      priorityOrder,
      reasonText,
      warningText,
    };
  });

  const totalAllocated = round2(
    items
      .filter((i) => i.isEligibleForAllocation)
      .reduce((s, i) => s + i.recommendedTotal, 0)
  );
  const totalExtraAboveMin = round2(
    items
      .filter((i) => i.isEligibleForAllocation)
      .reduce((s, i) => s + i.recommendedExtraAboveMin, 0)
  );
  const totalInterestSaved = round2(
    items.reduce((s, i) => s + i.interestSaved, 0)
  );
  const maxMonthsSaved = items.reduce(
    (max, i) => Math.max(max, i.monthsSaved),
    0
  );
  const minimumPayingCount = items.filter(
    (i) => i.isEligibleForAllocation && i.isPayingMinimum
  ).length;

  const projectedNetAfterPlan = round2(
    rawAffordableAfterOtherExpenses - totalAllocated
  );
  const isPlanOverAffordableBudget = totalAllocated > affordableCardBudget + 0.01;
  const excessOverAffordableBudget = round2(
    Math.max(0, totalAllocated - affordableCardBudget)
  );

  const cashflowContext: CardAllocationCashflowContext = {
    month: m,
    totalAvailableIncome,
    nonCardExpensesTotal,
    nonCardPaidTotal,
    nonCardUnpaidTotal,
    nonCardCount: nonCardExpenses.length,
    alreadyPaidCardTotalExcluded,
    reserveBuffer,
    rawAffordableAfterOtherExpenses,
    affordableCardBudget,
    affordableExtraAboveMin,
    projectedNetAfterPlan,
    canCoverAllMinimums:
      rawAffordableAfterOtherExpenses >= totalMinimumRequired - 0.01,
    isPlanOverAffordableBudget,
    excessOverAffordableBudget,
    topNonCardExpenses,
  };

  return {
    strategy: options.strategy,
    budgetInput,
    totalMinimumRequired,
    totalCurrentPayment,
    totalAllocated,
    budgetGapOrSurplus: round2(budgetInput - totalMinimumRequired),
    minimumPayingCount,
    totalExtraAboveMin,
    totalInterestSaved,
    maxMonthsSaved,
    hasShortfall,
    cashflowContext,
    items,
  };
}





