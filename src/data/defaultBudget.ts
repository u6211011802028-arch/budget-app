import {
  BudgetCategory,
  BudgetState,
  CreditCardConfig,
  CreditCardId,
  CreditCardInstallment,
  DebtPriorityItem,
  EssentialSubcategory,
  ExpenseItem,
  MonthExpenseView,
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

export const DEBT_PRIORITIES: DebtPriorityItem[] = [
  {
    rank: 1,
    name: 'กู้ชอปปี้600',
    monthlyPayment: 600,
    type: 'ดอกเบี้ยสูงรายวัน',
    urgency: 'เร่งด่วนอันดับ 1',
    urgencyLevel: 'critical',
    strategy: 'ปิดยอดเต็มจำนวนทันทีเพื่อตัดวงจรดอกเบี้ยสะสม',
  },
  {
    rank: 2,
    name: 'บัตรกสิกร1',
    monthlyPayment: 100,
    type: 'บัตรเครดิต',
    urgency: 'เร่งด่วนอันดับ 2',
    urgencyLevel: 'critical',
    strategy: 'ยอดคงค้างน้อย ปิดจบได้ทันที ลดจำนวนบัญชีหนี้',
  },
  {
    rank: 3,
    name: 'บัตรเซ็นทรัล2',
    monthlyPayment: 300,
    type: 'บัตรเครดิต',
    urgency: 'เร่งด่วนอันดับ 3',
    urgencyLevel: 'medium',
    strategy: 'ปิดยอดในรอบบิลถัดไป สร้างความสำเร็จตามวิธี Snowball',
  },
  {
    rank: 4,
    name: 'บัตรบรูการ์ด',
    monthlyPayment: 600,
    type: 'สินเชื่อ/บัตรกดเงินสด',
    urgency: 'ปานกลาง',
    urgencyLevel: 'medium',
    strategy: 'เร่งปิดยอดเพื่อลดค่าธรรมเนียมและดอกเบี้ย',
  },
  {
    rank: 5,
    name: 'บัตรเซ็นทรัล1',
    monthlyPayment: 1666.67,
    type: 'บัตรเครดิตผ่อนสินค้า',
    urgency: 'เฝ้าระวังปกติ',
    urgencyLevel: 'normal',
    strategy: 'ผ่อนชำระตรงเวลา หมดงวดใน ธ.ค. 69 คืนสภาพคล่อง 1,666.67 บาท',
  },
  {
    rank: 6,
    name: 'บัตรKTC',
    monthlyPayment: 2400,
    type: 'บัตรเครดิต',
    urgency: 'เฝ้าระวังปกติ',
    urgencyLevel: 'normal',
    strategy: 'ชำระตรงเวลาเพื่อรักษาประวัติเครดิตบูโรที่ดี',
  },
  {
    rank: 7,
    name: 'บัตรกสิกร2',
    monthlyPayment: 3100,
    type: 'บัตรเครดิต',
    urgency: 'สำคัญสูง',
    urgencyLevel: 'high',
    strategy: 'ยอดคงค้าง 3,100 บาท งดรูดเพิ่มเด็ดขาด และเร่งตัดเงินต้น',
  },
  {
    rank: 8,
    name: 'ชอปปี้ (SPayLater)',
    monthlyPayment: 5000,
    type: 'สินเชื่อผ่อนชำระ',
    urgency: 'ทยอยลดลง',
    urgencyLevel: 'positive',
    strategy: 'ยอดผ่อนลดลงทุกเดือนจนหมดใน เม.ย. 70',
  },
  {
    rank: 9,
    name: 'ผ่อนรถ',
    monthlyPayment: 5196,
    type: 'สินเชื่อเช่าซื้อ',
    urgency: 'ภาระคงที่',
    urgencyLevel: 'normal',
    strategy: 'จ่ายตรงกำหนดทุกวันที่ 10-25',
  },
];

export const RECOVERY_ROADMAP = [
  {
    step: '01',
    title: 'ปิดหนี้ก้อนเล็กทันที (Snowball Method)',
    desc: 'ปิดกู้ชอปปี้ (600), บัตรกสิกร1 (100), เซ็นทรัล2 (300) → เพิ่มสภาพคล่อง +1,000 บาท/เดือน',
    highlight: true,
  },
  {
    step: '02',
    title: 'สิ้นสุดงวดผ่อนบัตรเซ็นทรัล1 (ธ.ค. 69)',
    desc: 'ค่างวดผ่อนสินค้า 1,666.67 บาท หมดลงหลัง ธ.ค. 69 → คืนสภาพคล่อง +1,666.67 บาท/เดือน',
    highlight: false,
  },
  {
    step: '03',
    title: 'ค่างวดชอปปี้ (SPayLater) ลดลงจนหมดใน เม.ย. 70',
    desc: 'ยอดผ่อนทยอยลดจาก 5,000 จนเป็น 0 ใน เม.ย. 70 → กระแสเงินสดพลิกบวก +3,845 บาท',
    highlight: false,
  },
  {
    step: '04',
    title: 'รักษาวินัยค่าใช้จ่ายจำเป็น & ส่วนตัว',
    desc: 'คุมค่าใช้จ่ายจำเป็นให้คงที่ ~4,664 บาท และงดสร้างหนี้ใหม่ต่อเนื่อง',
    highlight: false,
  },
];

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

export function getMonthIncome(state: BudgetState, month: string) {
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
  const salaryNet14 = salary - effectiveProvidentFund;
  const salaryNet29 = salary29 - effectiveSocialSecurity;
  const salaryNetTotal = salaryNet14 + salaryNet29;
  const manualActualRemaining =
    typeof inc.manualActualRemaining === 'number' &&
    Number.isFinite(inc.manualActualRemaining)
      ? inc.manualActualRemaining
      : null;
  return {
    salary,
    salary29,
    salaryTotal,
    salaryNet14,
    salaryNet29,
    salaryNetTotal,
    side,
    extras,
    extrasTotal,
    grossTotal,
    socialSecurity,
    providentFund,
    effectiveSocialSecurity,
    effectiveProvidentFund,
    deductionsTotal,
    total: grossTotal - deductionsTotal,
    manualActualRemaining,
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
  for (let prevIdx = 0; prevIdx < targetIdx; prevIdx++) {
    const prevMon = state.months[prevIdx];
    state.expenses.forEach((exp) => {
      const prevAmt = Number(exp.amounts?.[prevMon]) || 0;
      if (prevAmt <= 0) return;
      const isPaidInPrev = !!(exp.paid && exp.paid[prevMon]);
      const settledTarget = exp.settledInMonth?.[prevMon];

      if (!isPaidInPrev) {
        carryOvers.push({
          ...exp,
          amount: prevAmt,
          isPaid: false,
          sourceMonth: prevMon,
          isCarryOver: true,
          carryOverKey: `${exp.id}::${prevMon}`,
        });
      } else if (settledTarget === month) {
        carryOvers.push({
          ...exp,
          amount: prevAmt,
          isPaid: true,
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
    if (installmentsMaxRemainingMonths > (remainingMonths || 0)) {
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



