import {
  BudgetCategory,
  BudgetState,
  CreditCardBalanceMode,
  CreditCardConfig,
  CreditCardInstallment,
  EssentialSubcategory,
  ExpenseItem,
  ExtraIncomeItem,
  MonthIncome,
  SheetTabInfo,
  TargetPercentages,
} from '../types/budget';
import {
  BUDGET_CATEGORIES,
  DEFAULT_TARGET_PERCENTAGES,
  computeMonthlyCashflowChain,
  getMonthIncome,
  isValidIsoDate,
  parseFlexibleDateToIso,
  resolveCreditCards,
  resolveEssentialSubcategory,
  resolveTargetPercentages,
  sanitizeInstallments,
} from '../data/defaultBudget';

export class AuthExpiredError extends Error {
  constructor(message = 'สิทธิ์การใช้งาน Google หมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}

export interface SpreadsheetMetadata {
  spreadsheetId: string;
  title: string;
  spreadsheetUrl: string;
  sheets: SheetTabInfo[];
}

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const match = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (match && match[1]) return match[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

async function googleFetch(url: string, accessToken: string, options?: RequestInit) {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
  });

  if (res.status === 401) {
    throw new AuthExpiredError();
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const errMsg = data?.error?.message || `Google API Error (${res.status})`;
    throw new Error(errMsg);
  }
  return data;
}

export async function fetchSpreadsheetMeta(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMetadata> {
  const data = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
    accessToken
  );

  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'สเปรดชีตไม่มีชื่อ',
    spreadsheetUrl:
      data.spreadsheetUrl ||
      `https://docs.google.com/spreadsheets/d/${data.spreadsheetId}/edit`,
    sheets: (data.sheets || []).map((s: any) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
    })),
  };
}

export async function fetchSheetValues(
  accessToken: string,
  spreadsheetId: string,
  sheetTitle: string
): Promise<string[][]> {
  const safeRange = `'${sheetTitle.replace(/'/g, "''")}'!A1:ZZ2000`;
  const data = await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values/${encodeURIComponent(safeRange)}?valueRenderOption=FORMATTED_VALUE`,
    accessToken
  );
  return Array.isArray(data.values) ? data.values : [];
}

export async function tagSpreadsheetAsBudgetApp(
  accessToken: string,
  spreadsheetId: string
): Promise<void> {
  try {
    await googleFetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        spreadsheetId
      )}?fields=id`,
      accessToken,
      {
        method: 'PATCH',
        body: JSON.stringify({
          appProperties: { thaiBudgetApp: '1' },
        }),
      }
    );
  } catch {
    // Non-fatal: Drive file may be read-only or metadata-only
  }
}

export async function findLatestBudgetSpreadsheet(
  accessToken: string
): Promise<{ id: string; name: string } | null> {
  try {
    // 1. Prefer spreadsheets explicitly tagged by this app (even if user renamed the file)
    const qTagged = encodeURIComponent(
      "mimeType='application/vnd.google-apps.spreadsheet' and appProperties has { key='thaiBudgetApp' and value='1' } and trashed=false"
    );
    const taggedData = await googleFetch(
      `https://www.googleapis.com/drive/v3/files?q=${qTagged}&orderBy=modifiedTime desc&pageSize=1&fields=files(id,name)`,
      accessToken
    ).catch(() => null);
    const taggedFirst = Array.isArray(taggedData?.files)
      ? taggedData.files[0]
      : null;
    if (taggedFirst?.id) {
      return { id: taggedFirst.id, name: taggedFirst.name || 'แผนการเงิน' };
    }

    // 2. Fallback to spreadsheets containing 'แผนการเงิน'
    const qNamed = encodeURIComponent(
      "mimeType='application/vnd.google-apps.spreadsheet' and name contains 'แผนการเงิน' and trashed=false"
    );
    const namedData = await googleFetch(
      `https://www.googleapis.com/drive/v3/files?q=${qNamed}&orderBy=modifiedTime desc&pageSize=1&fields=files(id,name)`,
      accessToken
    ).catch(() => null);
    const namedFirst = Array.isArray(namedData?.files)
      ? namedData.files[0]
      : null;
    if (namedFirst?.id) {
      return { id: namedFirst.id, name: namedFirst.name || 'แผนการเงิน' };
    }

    // 3. Fallback to most recently modified spreadsheets that match our template tab structure
    const qAny = encodeURIComponent(
      "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false"
    );
    const recentData = await googleFetch(
      `https://www.googleapis.com/drive/v3/files?q=${qAny}&orderBy=modifiedTime desc&pageSize=5&fields=files(id,name)`,
      accessToken
    ).catch(() => null);
    const recentFiles: { id: string; name: string }[] = Array.isArray(
      recentData?.files
    )
      ? recentData.files
      : [];
    for (const f of recentFiles) {
      if (!f?.id) continue;
      const meta = await fetchSpreadsheetMeta(accessToken, f.id).catch(
        () => null
      );
      if (!meta) continue;
      const titles = new Set(meta.sheets.map((s) => s.title));
      if (
        titles.has('รายจ่าย-40-30-20-10') ||
        titles.has('รายรับประจำเดือน') ||
        titles.has('ตั้งค่าระบบ')
      ) {
        return { id: f.id, name: f.name || meta.title };
      }
    }

    return null;
  } catch {
    return null;
  }
}

const THAI_SHORT_MONTHS = [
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

const THAI_FULL_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];

const ENG_SHORT_MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];

function toThaiShortYear(year: number): number {
  if (year >= 2400) return year % 100; // BE 2569 -> 69
  if (year >= 1900) return (year + 543) % 100; // AD 2026 -> 69
  return year;
}

export function normalizeMonthLabel(raw: string): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;

  // Already Thai short month + 2-digit year e.g. "พ.ย. 69" or "พ.ย.69"
  for (let i = 0; i < THAI_SHORT_MONTHS.length; i++) {
    const m = THAI_SHORT_MONTHS[i];
    const mNoDot = m.replace(/\./g, '');
    const regex = new RegExp(`^(${m.replace(/\./g, '\\.')}|${mNoDot})\\s*(\\d{2,4})?$`, 'i');
    const match = s.match(regex);
    if (match) {
      const yr = match[2] ? toThaiShortYear(parseInt(match[2], 10)) : toThaiShortYear(new Date().getFullYear());
      return `${m} ${yr}`;
    }
  }

  // Full Thai month name e.g. "พฤศจิกายน 2569"
  for (let i = 0; i < THAI_FULL_MONTHS.length; i++) {
    if (s.includes(THAI_FULL_MONTHS[i])) {
      const yrMatch = s.match(/(\d{2,4})/);
      const yr = yrMatch ? toThaiShortYear(parseInt(yrMatch[1], 10)) : toThaiShortYear(new Date().getFullYear());
      return `${THAI_SHORT_MONTHS[i]} ${yr}`;
    }
  }

  // Date like DD/MM/YYYY or DD-MM-YYYY
  const dmy = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (dmy) {
    const monthIdx = parseInt(dmy[2], 10) - 1;
    let yr = parseInt(dmy[3], 10);
    if (yr < 100) yr += 2000;
    if (monthIdx >= 0 && monthIdx < 12) {
      return `${THAI_SHORT_MONTHS[monthIdx]} ${toThaiShortYear(yr)}`;
    }
  }

  // ISO YYYY-MM-DD or YYYY-MM
  const ymd = s.match(/^(\d{4})[/-](\d{1,2})(?:[/-](\d{1,2}))?$/);
  if (ymd) {
    const yr = parseInt(ymd[1], 10);
    const monthIdx = parseInt(ymd[2], 10) - 1;
    if (monthIdx >= 0 && monthIdx < 12) {
      return `${THAI_SHORT_MONTHS[monthIdx]} ${toThaiShortYear(yr)}`;
    }
  }

  // English month e.g. "Nov 2026"
  const lower = s.toLowerCase();
  for (let i = 0; i < ENG_SHORT_MONTHS.length; i++) {
    if (lower.includes(ENG_SHORT_MONTHS[i])) {
      const yrMatch = s.match(/(\d{2,4})/);
      const yr = yrMatch ? toThaiShortYear(parseInt(yrMatch[1], 10)) : toThaiShortYear(new Date().getFullYear());
      return `${THAI_SHORT_MONTHS[i]} ${yr}`;
    }
  }

  return null;
}

function parseNumericCell(raw: string | number | undefined): number {
  if (typeof raw === 'number') return isNaN(raw) ? 0 : raw;
  const cleaned = String(raw || '')
    .replace(/[฿,\sบาท]/gi, '')
    .trim();
  if (!cleaned || cleaned === '-') return 0;
  const num = parseFloat(cleaned);
  return isNaN(num) ? 0 : num;
}

function mapCategory(rawCategory: string, itemName = ''): BudgetCategory {
  const combined = `${rawCategory} ${itemName}`.toLowerCase();
  if (
    combined.includes('หนี้') ||
    combined.includes('ผ่อน') ||
    combined.includes('บัตร') ||
    combined.includes('กู้') ||
    combined.includes('debt') ||
    combined.includes('loan') ||
    combined.includes('ชอปปี้')
  ) {
    return 'ภาระผ่อนหนี้ (30%)';
  }
  if (
    combined.includes('ออม') ||
    combined.includes('ลงทุน') ||
    combined.includes('สร้างความมั่งคั่ง') ||
    combined.includes('มั่งคั่ง') ||
    combined.includes('กองทุน') ||
    combined.includes('หุ้น') ||
    combined.includes('saving') ||
    combined.includes('invest') ||
    combined.includes('wealth')
  ) {
    return 'เงินออม + ลงทุน (20%)';
  }
  if (
    combined.includes('ส่วนตัว') ||
    combined.includes('ความต้องการส่วนตัว') ||
    combined.includes('บริจาค') ||
    combined.includes('การกุศล') ||
    combined.includes('ทำบุญ') ||
    combined.includes('ไลฟ์สไตล์') ||
    combined.includes('want') ||
    combined.includes('บันเทิง') ||
    combined.includes('ของขวัญ') ||
    combined.includes('ท่องเที่ยว') ||
    combined.includes('เน็ตฟิต') ||
    combined.includes('personal')
  ) {
    return 'เงินใช้ส่วนตัว (10%)';
  }
  if (
    combined.includes('40%') ||
    combined.includes('จำเป็น') ||
    combined.includes('essential') ||
    combined.includes('need') ||
    combined.includes('ค่าน้ำ') ||
    combined.includes('ค่าไฟ') ||
    combined.includes('เน็ต') ||
    combined.includes('ค่าเช่า') ||
    combined.includes('อาหาร') ||
    combined.includes('ซ่อม')
  ) {
    return 'ค่าใช้จ่ายจำเป็น (40%)';
  }
  return BUDGET_CATEGORIES[0].name;
}

function isTruthyPaid(val: string | undefined): boolean {
  const s = String(val || '').trim().toLowerCase();
  return (
    s === 'true' ||
    s === 'yes' ||
    s === '1' ||
    s === 'paid' ||
    s.includes('ชำระแล้ว') ||
    s.includes('จ่ายแล้ว') ||
    s === '✓' ||
    s === '✅'
  );
}

export interface ParsedSheetResult {
  state: BudgetState;
  detectedFormat: 'matrix' | 'transactions';
  rowCount: number;
}

function parseCreditCardsTabRows(
  creditCardTabRows: string[][] | null | undefined,
  previousState: BudgetState,
  replaceMissingWithDefaults = false
): CreditCardConfig[] {
  const base = resolveCreditCards(
    replaceMissingWithDefaults ? undefined : previousState.creditCards
  );
  if (!creditCardTabRows || creditCardTabRows.length < 2) return base;
  const rows = creditCardTabRows.slice(1);
  const matchedRowIndices = new Set<number>();

  const parsed = base.map((card) => {
    const matchIdx = rows.findIndex((r) => {
      const idCell = String(r[0] || '').trim();
      const nameCell = String(r[1] || '').trim();
      return idCell === card.id || nameCell === card.name;
    });
    if (matchIdx === -1) return card;
    matchedRowIndices.add(matchIdx);
    const match = rows[matchIdx];
    const nameCell = String(match[1] || '').trim();
    const limit = Math.max(0, parseNumericCell(match[2]));
    const modeRaw = String(match[3] || '').trim().toLowerCase();
    const balanceMode: CreditCardBalanceMode =
      modeRaw === 'custom' || modeRaw.includes('กำหนดเอง')
        ? 'custom'
        : 'schedule';
    const customBalance = Math.max(0, parseNumericCell(match[4]));
    let installments: CreditCardInstallment[] = card.installments || [];
    const rawJson = String(match[6] || '').trim();
    if (rawJson.startsWith('[')) {
      try {
        installments = sanitizeInstallments(JSON.parse(rawJson));
      } catch {
        // Keep previous installments if JSON column is malformed
      }
    }
    let metaExtra: {
      issuerLabel?: string;
      accentColor?: string;
      linkedExpenseId?: number | null;
      linkedExpenseName?: string;
      minimumPayment?: number;
      interestRate?: number;
      isMinimumPayMode?: boolean;
    } = {};
    const rawMetaJson = String(match[7] || '').trim();
    if (rawMetaJson.startsWith('{')) {
      try {
        metaExtra = JSON.parse(rawMetaJson) || {};
      } catch {
        // ignore malformed metadata JSON
      }
    }
    const hasMetaLink =
      metaExtra.linkedExpenseId === null ||
      typeof metaExtra.linkedExpenseId === 'number';
    const hasMinPay =
      typeof metaExtra.minimumPayment === 'number' &&
      Number.isFinite(metaExtra.minimumPayment) &&
      metaExtra.minimumPayment >= 0;
    const hasInterest =
      typeof metaExtra.interestRate === 'number' &&
      Number.isFinite(metaExtra.interestRate) &&
      metaExtra.interestRate >= 0;
    const hasMinMode = typeof metaExtra.isMinimumPayMode === 'boolean';
    return {
      ...card,
      name: card.isCustom && nameCell ? nameCell : card.name,
      issuerLabel:
        card.isCustom &&
        typeof metaExtra.issuerLabel === 'string' &&
        metaExtra.issuerLabel.trim()
          ? metaExtra.issuerLabel.trim()
          : card.issuerLabel,
      accentColor:
        typeof metaExtra.accentColor === 'string' && metaExtra.accentColor.trim()
          ? metaExtra.accentColor.trim()
          : card.accentColor,
      creditLimit: limit,
      balanceMode,
      customBalance,
      installments,
      ...(hasMetaLink ? { linkedExpenseId: metaExtra.linkedExpenseId } : {}),
      ...(typeof metaExtra.linkedExpenseName === 'string' &&
      metaExtra.linkedExpenseName.trim()
        ? { linkedExpenseName: metaExtra.linkedExpenseName.trim() }
        : {}),
      ...(hasMinPay ? { minimumPayment: metaExtra.minimumPayment } : {}),
      ...(hasInterest ? { interestRate: metaExtra.interestRate } : {}),
      ...(hasMinMode ? { isMinimumPayMode: metaExtra.isMinimumPayMode } : {}),
    };
  });

  rows.forEach((match, idx) => {
    if (matchedRowIndices.has(idx)) return;
    const idCell = String(match[0] || '').trim();
    const nameCell = String(match[1] || '').trim();
    if (!nameCell) return;

    const limit = Math.max(0, parseNumericCell(match[2]));
    const modeRaw = String(match[3] || '').trim().toLowerCase();
    const balanceMode: CreditCardBalanceMode =
      modeRaw === 'custom' || modeRaw.includes('กำหนดเอง')
        ? 'custom'
        : 'schedule';
    const customBalance = Math.max(0, parseNumericCell(match[4]));
    let installments: CreditCardInstallment[] = [];
    const rawJson = String(match[6] || '').trim();
    if (rawJson.startsWith('[')) {
      try {
        installments = sanitizeInstallments(JSON.parse(rawJson));
      } catch {
        // ignore malformed JSON
      }
    }
    let metaExtra: {
      issuerLabel?: string;
      accentColor?: string;
      isCustom?: boolean;
      linkedExpenseId?: number | null;
      linkedExpenseName?: string;
      minimumPayment?: number;
      interestRate?: number;
      isMinimumPayMode?: boolean;
    } = {};
    const rawMetaJson = String(match[7] || '').trim();
    if (rawMetaJson.startsWith('{')) {
      try {
        metaExtra = JSON.parse(rawMetaJson) || {};
      } catch {
        // ignore malformed JSON
      }
    }
    const hasMetaLink =
      metaExtra.linkedExpenseId === null ||
      typeof metaExtra.linkedExpenseId === 'number';
    const hasMinPay =
      typeof metaExtra.minimumPayment === 'number' &&
      Number.isFinite(metaExtra.minimumPayment) &&
      metaExtra.minimumPayment >= 0;
    const hasInterest =
      typeof metaExtra.interestRate === 'number' &&
      Number.isFinite(metaExtra.interestRate) &&
      metaExtra.interestRate >= 0;
    const hasMinMode = typeof metaExtra.isMinimumPayMode === 'boolean';

    parsed.push({
      id: idCell || `custom_sheet_${idx + 1}`,
      name: nameCell,
      issuerLabel:
        typeof metaExtra.issuerLabel === 'string' && metaExtra.issuerLabel.trim()
          ? metaExtra.issuerLabel.trim()
          : 'บัตรเครดิตเพิ่มเติม',
      creditLimit: limit,
      balanceMode,
      customBalance,
      accentColor:
        typeof metaExtra.accentColor === 'string' && metaExtra.accentColor.trim()
          ? metaExtra.accentColor.trim()
          : '#0F766E',
      installments,
      isCustom: true,
      ...(hasMetaLink ? { linkedExpenseId: metaExtra.linkedExpenseId } : {}),
      ...(typeof metaExtra.linkedExpenseName === 'string' &&
      metaExtra.linkedExpenseName.trim()
        ? { linkedExpenseName: metaExtra.linkedExpenseName.trim() }
        : {}),
      ...(hasMinPay ? { minimumPayment: metaExtra.minimumPayment } : {}),
      ...(hasInterest ? { interestRate: metaExtra.interestRate } : {}),
      ...(hasMinMode ? { isMinimumPayMode: metaExtra.isMinimumPayMode } : {}),
    });
  });

  return resolveCreditCards(parsed);
}

interface ParsedSettingsTab {
  targetPercentages: TargetPercentages;
  activeMonth?: string;
  recurringEndMonths: Record<string, string>;
  settledCarryovers: Record<string, Record<string, string>>;
  expenseDates: Record<string, Record<string, string>>;
  payrollReceiptOverrides: Record<
    string,
    { salary14Received?: boolean | null; salary29Received?: boolean | null }
  >;
}

function parseSettingsTabRows(
  settingsTabRows: string[][] | null | undefined,
  previousState: BudgetState,
  replaceMissingWithDefaults = false
): ParsedSettingsTab {
  const baseTargets = resolveTargetPercentages(
    replaceMissingWithDefaults
      ? DEFAULT_TARGET_PERCENTAGES
      : previousState.targetPercentages
  );
  const recurringEndMonths: Record<string, string> = {};
  const settledCarryovers: Record<string, Record<string, string>> = {};
  const expenseDates: Record<string, Record<string, string>> = {};
  const payrollReceiptOverrides: Record<
    string,
    { salary14Received?: boolean | null; salary29Received?: boolean | null }
  > = {};
  if (!replaceMissingWithDefaults) {
    previousState.expenses.forEach((exp) => {
      if (exp.recurringEndMonth) {
        recurringEndMonths[exp.name] = exp.recurringEndMonth;
      }
      if (exp.settledInMonth && Object.keys(exp.settledInMonth).length > 0) {
        settledCarryovers[`${exp.name}::${exp.category}`] = exp.settledInMonth;
      }
      if (exp.dates && Object.keys(exp.dates).length > 0) {
        expenseDates[`${exp.name}::${exp.category}`] = { ...exp.dates };
      }
    });
    Object.entries(previousState.incomes || {}).forEach(([mon, inc]) => {
      if (
        typeof inc?.salary14Received === 'boolean' ||
        typeof inc?.salary29Received === 'boolean'
      ) {
        payrollReceiptOverrides[mon] = {
          ...(typeof inc.salary14Received === 'boolean'
            ? { salary14Received: inc.salary14Received }
            : {}),
          ...(typeof inc.salary29Received === 'boolean'
            ? { salary29Received: inc.salary29Received }
            : {}),
        };
      }
    });
  }

  if (!settingsTabRows || settingsTabRows.length < 2) {
    return {
      targetPercentages: baseTargets,
      recurringEndMonths,
      settledCarryovers,
      expenseDates,
      payrollReceiptOverrides,
    };
  }

  const map = new Map<string, string>();
  settingsTabRows.slice(1).forEach((row) => {
    const key = String(row[0] || '').trim();
    if (key) {
      map.set(key, String(row[2] ?? '').trim());
    }
  });

  const pickPct = (key: string, fallback: number) => {
    if (!map.has(key)) return fallback;
    const raw = map.get(key) || '';
    if (!raw) return fallback;
    const n = parseNumericCell(raw);
    return Number.isFinite(n) && n >= 0 && n <= 100
      ? Math.round(n * 10) / 10
      : fallback;
  };

  const targetPercentages: TargetPercentages = resolveTargetPercentages({
    essential: pickPct('target_essential', baseTargets.essential),
    debt: pickPct('target_debt', baseTargets.debt),
    savings: pickPct('target_savings', baseTargets.savings),
    personal: pickPct('target_personal', baseTargets.personal),
  });

  let activeMonth: string | undefined;
  const rawActive = map.get('active_month');
  if (rawActive) {
    activeMonth = normalizeMonthLabel(rawActive) || rawActive;
  }

  const rawEndMap = map.get('recurring_end_months');
  if (rawEndMap && rawEndMap.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawEndMap);
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([k, v]) => {
          if (typeof v === 'string' && v.trim()) {
            recurringEndMonths[k] = v.trim();
          }
        });
      }
    } catch {
      // Keep previous recurringEndMonths if malformed
    }
  }

  const rawSettledMap = map.get('settled_carryovers');
  if (rawSettledMap && rawSettledMap.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawSettledMap);
      if (parsed && typeof parsed === 'object') {
        Object.entries(parsed).forEach(([k, v]) => {
          if (v && typeof v === 'object' && !Array.isArray(v)) {
            const cleanMap: Record<string, string> = {};
            Object.entries(v as Record<string, unknown>).forEach(([src, dst]) => {
              if (typeof dst === 'string' && dst.trim()) {
                cleanMap[src] = dst.trim();
              }
            });
            if (Object.keys(cleanMap).length > 0) {
              settledCarryovers[k] = cleanMap;
            }
          }
        });
      }
    } catch {
      // Keep previous settledCarryovers if malformed
    }
  }

  const rawPayrollOverrides = map.get('payroll_receipt_overrides');
  if (rawPayrollOverrides && rawPayrollOverrides.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawPayrollOverrides);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        Object.entries(parsed).forEach(([mon, val]) => {
          const normMon = normalizeMonthLabel(mon) || mon;
          if (val && typeof val === 'object' && !Array.isArray(val)) {
            const v = val as Record<string, unknown>;
            const entry: {
              salary14Received?: boolean | null;
              salary29Received?: boolean | null;
            } = {};
            if (typeof v.salary14Received === 'boolean') {
              entry.salary14Received = v.salary14Received;
            }
            if (typeof v.salary29Received === 'boolean') {
              entry.salary29Received = v.salary29Received;
            }
            if (Object.keys(entry).length > 0) {
              payrollReceiptOverrides[normMon] = entry;
            }
          }
        });
      }
    } catch {
      // Keep previous payrollReceiptOverrides if malformed
    }
  }

  const rawExpenseDates = map.get('expense_dates');
  if (rawExpenseDates && rawExpenseDates.startsWith('{')) {
    try {
      const parsed = JSON.parse(rawExpenseDates);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        Object.entries(parsed).forEach(([k, v]) => {
          if (v && typeof v === 'object' && !Array.isArray(v)) {
            const cleanDates: Record<string, string> = {};
            Object.entries(v as Record<string, unknown>).forEach(([mon, iso]) => {
              if (typeof iso === 'string' && isValidIsoDate(iso.trim())) {
                cleanDates[mon] = iso.trim();
              }
            });
            if (Object.keys(cleanDates).length > 0) {
              expenseDates[k] = cleanDates;
            }
          }
        });
      }
    } catch {
      // Keep previous expenseDates if malformed
    }
  }

  return {
    targetPercentages,
    activeMonth,
    recurringEndMonths,
    settledCarryovers,
    expenseDates,
    payrollReceiptOverrides,
  };
}

function mergeIncomeTabRows(
  incomes: Record<string, MonthIncome>,
  incomeTabRows: string[][] | null
) {
  if (!incomeTabRows || incomeTabRows.length < 2) return;
  const incHeader = incomeTabRows[0].map((h) => String(h || '').trim().toLowerCase());
  const mCol = incHeader.findIndex((h) => h.includes('เดือน') || h.includes('month'));
  const sal29Col = incHeader.findIndex(
    (h) => (h.includes('เงินเดือน') || h.includes('salary')) && h.includes('29')
  );
  const salCol = incHeader.findIndex(
    (h) => (h.includes('เงินเดือน') || h.includes('salary')) && !h.includes('29')
  );
  const sideCol = incHeader.findIndex((h) => h.includes('เสริม') || h.includes('side') || h.includes('ot'));
  const extraJsonCol = incHeader.findIndex(
    (h) => (h.includes('พิเศษ') || h.includes('extra')) && h.includes('json')
  );
  const extraCol = incHeader.findIndex(
    (h) => (h.includes('พิเศษ') || h.includes('extra')) && !h.includes('json')
  );
  const ssoCol = incHeader.findIndex(
    (h) => h.includes('ประกันสังคม') || h.includes('sso') || h.includes('social')
  );
  const pvdCol = incHeader.findIndex(
    (h) =>
      h.includes('สำรองเลี้ยงชีพ') ||
      h.includes('กองทุน') ||
      h.includes('pvd') ||
      h.includes('provident')
  );
  const manualRemainingCol = incHeader.findIndex(
    (h) =>
      (h.includes('เหลือใช้จริง') || h.includes('manual')) &&
      (h.includes('ระบุเอง') || h.includes('กำหนดเอง') || h.includes('manual'))
  );

  incomeTabRows.slice(1).forEach((row) => {
    const mLabel = normalizeMonthLabel(row[mCol >= 0 ? mCol : 0] || '');
    if (!mLabel) return;
    if (!incomes[mLabel]) {
      incomes[mLabel] = {
        salary: 0,
        salary29: 0,
        side: 0,
        extras: [],
        socialSecurity: 0,
        providentFund: 0,
      };
    }
    if (salCol >= 0) incomes[mLabel].salary = parseNumericCell(row[salCol]);
    if (sal29Col >= 0) incomes[mLabel].salary29 = parseNumericCell(row[sal29Col]);
    if (sideCol >= 0) incomes[mLabel].side = parseNumericCell(row[sideCol]);
    if (ssoCol >= 0) incomes[mLabel].socialSecurity = Math.max(0, parseNumericCell(row[ssoCol]));
    if (pvdCol >= 0) incomes[mLabel].providentFund = Math.max(0, parseNumericCell(row[pvdCol]));
    if (manualRemainingCol >= 0) {
      const rawManual = String(row[manualRemainingCol] ?? '').trim();
      if (rawManual === '' || rawManual === '-') {
        incomes[mLabel].manualActualRemaining = null;
      } else {
        const cleaned = rawManual.replace(/[,฿\s]/g, '');
        const parsedManual = Number(cleaned);
        incomes[mLabel].manualActualRemaining = Number.isFinite(parsedManual)
          ? parsedManual
          : null;
      }
    }

    let parsedExtrasFromJson = false;
    if (extraJsonCol >= 0) {
      const rawExtrasJson = String(row[extraJsonCol] || '').trim();
      if (rawExtrasJson.startsWith('[')) {
        try {
          const parsed = JSON.parse(rawExtrasJson);
          if (Array.isArray(parsed)) {
            incomes[mLabel].extras = parsed
              .filter(
                (item: any) =>
                  item &&
                  typeof item.name === 'string' &&
                  Number(item.amount) > 0
              )
              .map(
                (item: any): ExtraIncomeItem => ({
                  name: String(item.name).trim(),
                  amount: Math.max(0, Number(item.amount) || 0),
                })
              );
            parsedExtrasFromJson = true;
          }
        } catch {
          // fall back to numeric extraCol
        }
      }
    }

    if (!parsedExtrasFromJson && extraCol >= 0) {
      const extraAmt = parseNumericCell(row[extraCol]);
      if (extraAmt > 0) {
        incomes[mLabel].extras = [{ name: 'รายรับพิเศษ (จาก Sheet)', amount: extraAmt }];
      }
    }
  });
}

export function parseGoogleSheetsToBudget(
  primaryRows: string[][],
  incomeTabRows: string[][] | null,
  paidTabRows: string[][] | null,
  previousState: BudgetState,
  creditCardTabRows?: string[][] | null,
  settingsTabRows?: string[][] | null,
  options?: { replaceMissingWithDefaults?: boolean }
): ParsedSheetResult {
  if (!primaryRows || primaryRows.length < 2) {
    throw new Error('ไม่พบข้อมูลในแผ่นงานที่เลือก (ต้องมีแถวหัวตารางอย่างน้อย 1 แถวและข้อมูล 1 แถว)');
  }

  const replaceMissingWithDefaults = !!options?.replaceMissingWithDefaults;

  // Find header row (first non-empty row with >= 2 columns)
  let headerRowIdx = primaryRows.findIndex(
    (r) => r.filter((c) => String(c || '').trim() !== '').length >= 2
  );
  if (headerRowIdx === -1) headerRowIdx = 0;

  const headers = primaryRows[headerRowIdx].map((h) => String(h || '').trim());
  const dataRows = primaryRows.slice(headerRowIdx + 1).filter((r) =>
    r.some((c) => String(c || '').trim() !== '')
  );

  // Detect Format A (Matrix: month columns) vs Format B (Transactions log)
  const monthColumns: { colIdx: number; label: string }[] = [];
  headers.forEach((h, idx) => {
    const normalized = normalizeMonthLabel(h);
    if (normalized) {
      monthColumns.push({ colIdx: idx, label: normalized });
    }
  });
  const lowerHeaders = headers.map((h) => h.toLowerCase());
  const hasExplicitAmountCol = lowerHeaders.some((h) =>
    ['จำนวนเงิน', 'ยอดเงิน', 'ราคา', 'amount', 'price', 'total', 'บาท'].some(
      (k) => h.includes(k)
    )
  );
  const isMatrixFormat =
    monthColumns.length >= 2 ||
    (monthColumns.length === 1 && !hasExplicitAmountCol);

  const resolvedCards = parseCreditCardsTabRows(
    creditCardTabRows,
    previousState,
    replaceMissingWithDefaults
  );
  const parsedSettings = parseSettingsTabRows(
    settingsTabRows,
    previousState,
    replaceMissingWithDefaults
  );

  const res = isMatrixFormat
    ? parseMatrixFormat(
        headers,
        dataRows,
        monthColumns,
        incomeTabRows,
        paidTabRows,
        previousState,
        replaceMissingWithDefaults
      )
    : parseTransactionLogFormat(
        headers,
        dataRows,
        incomeTabRows,
        paidTabRows,
        previousState
      );

  res.state.creditCards = resolvedCards;
  res.state.targetPercentages = parsedSettings.targetPercentages;
  if (
    parsedSettings.activeMonth &&
    res.state.months.includes(parsedSettings.activeMonth)
  ) {
    res.state.activeMonth = parsedSettings.activeMonth;
  }
  res.state.expenses = res.state.expenses.map((exp) => {
    const endMon = parsedSettings.recurringEndMonths[exp.name];
    const settled =
      parsedSettings.settledCarryovers[`${exp.name}::${exp.category}`] ||
      parsedSettings.settledCarryovers[exp.name];
    const savedDates =
      parsedSettings.expenseDates[`${exp.name}::${exp.category}`] ||
      parsedSettings.expenseDates[exp.name];
    const mergedDates =
      savedDates || exp.dates
        ? { ...(exp.dates || {}), ...(savedDates || {}) }
        : undefined;
    return {
      ...exp,
      ...(endMon && !exp.recurringEndMonth ? { recurringEndMonth: endMon } : {}),
      ...(settled ? { settledInMonth: settled } : {}),
      ...(mergedDates && Object.keys(mergedDates).length > 0
        ? { dates: mergedDates }
        : {}),
    };
  });
  Object.entries(parsedSettings.payrollReceiptOverrides).forEach(([mon, ov]) => {
    if (res.state.incomes[mon]) {
      res.state.incomes[mon] = {
        ...res.state.incomes[mon],
        ...ov,
      };
    }
  });
  return res;
}

function parseMatrixFormat(
  headers: string[],
  dataRows: string[][],
  monthColumns: { colIdx: number; label: string }[],
  incomeTabRows: string[][] | null,
  paidTabRows: string[][] | null,
  previousState: BudgetState,
  replaceMissingWithDefaults = false
): ParsedSheetResult {
  const lowerHeaders = headers.map((h) => h.toLowerCase());
  const nameCol = lowerHeaders.findIndex((h) =>
    ['รายการ', 'ชื่อรายการ', 'item', 'name', 'description'].some((k) => h.includes(k))
  );
  const noteCol = lowerHeaders.findIndex((h) =>
    ['หมายเหตุ', 'ครบกำหนด', 'note', 'due'].some((k) => h.includes(k))
  );
  const catCol = lowerHeaders.findIndex((h) =>
    ['หมวดหมู่', 'category', 'กลุ่ม'].some((k) => h.includes(k)) ||
    (h.includes('หมวด') && !h.includes('ย่อย'))
  );
  const subCatCol = lowerHeaders.findIndex((h) =>
    h.includes('หมวดย่อย') || h.includes('subcategory')
  );
  const typeCol = lowerHeaders.findIndex((h) =>
    ['ประเภท', 'type'].some((k) => h.includes(k))
  );
  const paidCol = lowerHeaders.findIndex((h) =>
    ['สถานะ', 'จ่ายแล้ว', 'ชำระ', 'paid', 'status'].some((k) => h.includes(k))
  );

  const resolvedNameCol = nameCol >= 0 ? nameCol : 0;
  const months = monthColumns.map((mc) => mc.label);
  const hasIncomeTab = !!(incomeTabRows && incomeTabRows.length >= 2);

  const incomes: Record<string, MonthIncome> = {};
  months.forEach((m) => {
    incomes[m] = {
      salary: hasIncomeTab ? 0 : 21000,
      salary29: 0,
      side: 0,
      extras: [],
      socialSecurity: 0,
      providentFund: 0,
    };
  });

  // Parse optional income tab
  mergeIncomeTabRows(incomes, incomeTabRows);

  // Parse optional paid status lookup from paidTabRows (key: `${name}::${month}`)
  const paidMap: Record<string, Record<string, boolean>> = {};
  if (paidTabRows && paidTabRows.length >= 2) {
    const pHeaders = paidTabRows[0].map((h) => String(h || '').trim());
    const pMonths: { colIdx: number; label: string }[] = [];
    pHeaders.forEach((h, idx) => {
      const norm = normalizeMonthLabel(h);
      if (norm) pMonths.push({ colIdx: idx, label: norm });
    });
    paidTabRows.slice(1).forEach((row) => {
      const itemName = String(row[0] || '').trim();
      if (!itemName) return;
      if (!paidMap[itemName]) paidMap[itemName] = {};
      pMonths.forEach((pm) => {
        paidMap[itemName][pm.label] = isTruthyPaid(row[pm.colIdx]);
      });
    });
  }

  const expenses: ExpenseItem[] = [];
  let nextId = 1;
  let sawIncomeRowInMainSheet = false;

  dataRows.forEach((row) => {
    const itemName = String(row[resolvedNameCol] || '').trim();
    if (!itemName) return;
    const lowerName = itemName.toLowerCase();
    // Skip summary rows
    if (
      lowerName.startsWith('รวม') ||
      lowerName.startsWith('กระแสเงินสด') ||
      lowerName === 'total'
    ) {
      return;
    }

    const rowType = typeCol >= 0 ? String(row[typeCol] || '').toLowerCase() : '';
    const isIncomeRow =
      rowType.includes('รายรับ') ||
      rowType.includes('income') ||
      lowerName.includes('เงินเดือน') ||
      lowerName.includes('รายได้เสริม') ||
      lowerName.includes('โบนัส');

    if (isIncomeRow) {
      if (!sawIncomeRowInMainSheet && !(incomeTabRows && incomeTabRows.length >= 2)) {
        // Reset default 21000 only if income rows exist directly in main sheet
        months.forEach((m) => {
          incomes[m] = {
            salary: 0,
            salary29: 0,
            side: 0,
            extras: [],
            socialSecurity: 0,
            providentFund: 0,
          };
        });
        sawIncomeRowInMainSheet = true;
      }
      monthColumns.forEach((mc) => {
        const amt = parseNumericCell(row[mc.colIdx]);
        if (lowerName.includes('เงินเดือน') || lowerName.includes('salary')) {
          if (lowerName.includes('29')) {
            incomes[mc.label].salary29 = (incomes[mc.label].salary29 || 0) + amt;
          } else {
            incomes[mc.label].salary += amt;
          }
        } else if (lowerName.includes('เสริม') || lowerName.includes('ot')) {
          incomes[mc.label].side += amt;
        } else if (amt > 0) {
          incomes[mc.label].extras.push({ name: itemName, amount: amt });
        }
      });
      return;
    }

    const note = noteCol >= 0 ? String(row[noteCol] || '-').trim() || '-' : '-';
    const rawCat = catCol >= 0 ? String(row[catCol] || '').trim() : '';
    const rawSub = subCatCol >= 0 ? String(row[subCatCol] || '').trim() : '';
    const category = mapCategory(rawCat, itemName);
    const parsedSub: EssentialSubcategory | undefined =
      category === 'ค่าใช้จ่ายจำเป็น (40%)'
        ? rawSub === 'ค่าอาหาร / น้ำ / ขนม' || rawSub === 'ค่าน้ำมัน' || rawSub === 'จำเป็นอื่นๆ'
          ? rawSub
          : resolveEssentialSubcategory({ name: itemName, category }) || undefined
        : undefined;

    const amounts: Record<string, number> = {};
    const paid: Record<string, boolean> = {};

    const prevMatch = replaceMissingWithDefaults
      ? undefined
      : previousState.expenses.find((e) => e.name === itemName);
    const singlePaidCell = paidCol >= 0 ? isTruthyPaid(row[paidCol]) : false;

    monthColumns.forEach((mc) => {
      amounts[mc.label] = parseNumericCell(row[mc.colIdx]);
      if (paidMap[itemName] && typeof paidMap[itemName][mc.label] === 'boolean') {
        paid[mc.label] = paidMap[itemName][mc.label];
      } else if (paidCol >= 0) {
        paid[mc.label] = singlePaidCell;
      } else if (prevMatch?.paid && typeof prevMatch.paid[mc.label] === 'boolean') {
        paid[mc.label] = prevMatch.paid[mc.label];
      } else {
        paid[mc.label] = false;
      }
    });

    expenses.push({
      id: nextId++,
      name: itemName,
      note,
      category,
      subCategory: parsedSub,
      amounts,
      paid,
    });
  });

  const activeMonth = months.includes(previousState.activeMonth)
    ? previousState.activeMonth
    : months[0] || previousState.activeMonth;

  return {
    state: {
      months,
      activeMonth,
      activeTab: previousState.activeTab,
      incomes,
      expenses,
      targetPercentages: previousState.targetPercentages,
    },
    detectedFormat: 'matrix',
    rowCount: dataRows.length,
  };
}

function parseTransactionLogFormat(
  headers: string[],
  dataRows: string[][],
  incomeTabRows: string[][] | null,
  paidTabRows: string[][] | null,
  previousState: BudgetState
): ParsedSheetResult {
  const lower = headers.map((h) => h.toLowerCase());
  const dateCol = lower.findIndex((h) =>
    ['วันที่', 'เดือน', 'date', 'month'].some((k) => h.includes(k))
  );
  const nameCol = lower.findIndex((h) =>
    ['รายการ', 'รายละเอียด', 'ชื่อ', 'item', 'description', 'title', 'name'].some((k) =>
      h.includes(k)
    )
  );
  const typeCol = lower.findIndex((h) =>
    ['ประเภท', 'type', 'ชนิด'].some((k) => h.includes(k))
  );
  const catCol = lower.findIndex((h) =>
    ['หมวด', 'category', 'กลุ่ม'].some((k) => h.includes(k))
  );
  const amountCol = lower.findIndex((h) =>
    ['จำนวนเงิน', 'ยอดเงิน', 'ราคา', 'amount', 'price', 'total', 'บาท'].some((k) =>
      h.includes(k)
    )
  );
  const statusCol = lower.findIndex((h) =>
    ['สถานะ', 'ชำระ', 'จ่ายแล้ว', 'status', 'paid'].some((k) => h.includes(k))
  );
  const noteCol = lower.findIndex((h) =>
    ['หมายเหตุ', 'note', 'remark', 'ครบกำหนด'].some((k) => h.includes(k))
  );

  if (amountCol === -1 && nameCol === -1) {
    throw new Error(
      'รูปแบบตารางไม่ตรงกับข้อมูลรายรับ-รายจ่าย (ต้องมีคอลัมน์ "รายการ" และ "จำนวนเงิน" หรือคอลัมน์รายเดือน)'
    );
  }

  const paidMap: Record<string, Record<string, boolean>> = {};
  if (paidTabRows && paidTabRows.length >= 2) {
    const pHeaders = paidTabRows[0].map((h) => String(h || '').trim());
    const pMonths: { colIdx: number; label: string }[] = [];
    pHeaders.forEach((h, idx) => {
      const norm = normalizeMonthLabel(h);
      if (norm) pMonths.push({ colIdx: idx, label: norm });
    });
    paidTabRows.slice(1).forEach((row) => {
      const itemName = String(row[0] || '').trim();
      if (!itemName) return;
      if (!paidMap[itemName]) paidMap[itemName] = {};
      pMonths.forEach((pm) => {
        paidMap[itemName][pm.label] = isTruthyPaid(row[pm.colIdx]);
      });
    });
  }

  const resolvedNameCol = nameCol >= 0 ? nameCol : 0;
  const resolvedAmountCol = amountCol >= 0 ? amountCol : headers.length - 1;
  const fallbackMonth =
    normalizeMonthLabel(new Date().toISOString().slice(0, 7)) || 'พ.ย. 69';

  const monthsSet = new Set<string>();
  const incomes: Record<string, MonthIncome> = {};
  const expenseMap = new Map<string, ExpenseItem>();
  let nextId = 1;

  dataRows.forEach((row) => {
    const rawName = String(row[resolvedNameCol] || '').trim();
    const amount = parseNumericCell(row[resolvedAmountCol]);
    if (!rawName || amount === 0) return;

    const rawDateOrMonth = dateCol >= 0 ? String(row[dateCol] || '').trim() : '';
    const monthLabel = normalizeMonthLabel(rawDateOrMonth) || fallbackMonth;
    monthsSet.add(monthLabel);

    if (!incomes[monthLabel]) {
      incomes[monthLabel] = {
        salary: 0,
        salary29: 0,
        side: 0,
        extras: [],
        socialSecurity: 0,
        providentFund: 0,
      };
    }

    const rawType = typeCol >= 0 ? String(row[typeCol] || '').toLowerCase() : '';
    const rawCat = catCol >= 0 ? String(row[catCol] || '').trim() : '';
    const isIncome =
      rawType.includes('รายรับ') ||
      rawType.includes('รับ') ||
      rawType.includes('income') ||
      rawCat.toLowerCase().includes('รายรับ') ||
      rawName.includes('เงินเดือน') ||
      rawName.includes('โบนัส');

    if (isIncome && !rawType.includes('รายจ่าย') && !rawType.includes('จ่าย')) {
      const lowerName = rawName.toLowerCase();
      if (lowerName.includes('เงินเดือน') || lowerName.includes('salary')) {
        if (lowerName.includes('29')) {
          incomes[monthLabel].salary29 =
            (incomes[monthLabel].salary29 || 0) + Math.abs(amount);
        } else {
          incomes[monthLabel].salary += Math.abs(amount);
        }
      } else if (lowerName.includes('เสริม') || lowerName.includes('ot')) {
        incomes[monthLabel].side += Math.abs(amount);
      } else {
        incomes[monthLabel].extras.push({ name: rawName, amount: Math.abs(amount) });
      }
      return;
    }

    const note =
      noteCol >= 0
        ? String(row[noteCol] || '-').trim() || '-'
        : rawDateOrMonth || '-';
    const category = mapCategory(rawCat, rawName);
    const isPaid =
      paidMap[rawName] && typeof paidMap[rawName][monthLabel] === 'boolean'
        ? paidMap[rawName][monthLabel]
        : statusCol >= 0
        ? isTruthyPaid(row[statusCol])
        : false;

    const parsedRowIsoDate = rawDateOrMonth
      ? parseFlexibleDateToIso(rawDateOrMonth, monthLabel)
      : null;

    const mapKey = `${rawName}::${category}`;
    const existing = expenseMap.get(mapKey);
    if (existing) {
      existing.amounts[monthLabel] =
        (existing.amounts[monthLabel] || 0) + Math.abs(amount);
      existing.paid[monthLabel] = existing.paid[monthLabel] || isPaid;
      if (parsedRowIsoDate) {
        existing.dates = {
          ...(existing.dates || {}),
          [monthLabel]: parsedRowIsoDate,
        };
      }
    } else {
      expenseMap.set(mapKey, {
        id: nextId++,
        name: rawName,
        note,
        category,
        amounts: { [monthLabel]: Math.abs(amount) },
        paid: { [monthLabel]: isPaid },
        ...(parsedRowIsoDate ? { dates: { [monthLabel]: parsedRowIsoDate } } : {}),
      });
    }
  });

  mergeIncomeTabRows(incomes, incomeTabRows);

  const months = Array.from(monthsSet);
  if (months.length === 0) months.push(fallbackMonth);

  const expenses = Array.from(expenseMap.values()).map((exp) => {
    const fullAmounts: Record<string, number> = {};
    const fullPaid: Record<string, boolean> = {};
    months.forEach((m) => {
      fullAmounts[m] = exp.amounts[m] || 0;
      fullPaid[m] = !!exp.paid[m];
    });
    return { ...exp, amounts: fullAmounts, paid: fullPaid };
  });

  months.forEach((m) => {
    if (!incomes[m]) {
      incomes[m] = {
        salary: 0,
        salary29: 0,
        side: 0,
        extras: [],
        socialSecurity: 0,
        providentFund: 0,
      };
    }
  });

  const activeMonth = months.includes(previousState.activeMonth)
    ? previousState.activeMonth
    : months[months.length - 1];

  return {
    state: {
      months,
      activeMonth,
      activeTab: previousState.activeTab,
      incomes,
      expenses,
      targetPercentages: previousState.targetPercentages,
    },
    detectedFormat: 'transactions',
    rowCount: dataRows.length,
  };
}

export async function createBudgetTemplateSpreadsheet(
  accessToken: string,
  state: BudgetState
): Promise<SpreadsheetMetadata> {
  const created = await googleFetch(
    'https://sheets.googleapis.com/v4/spreadsheets',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        properties: {
          title: 'แผนการเงิน 40-30-20-10 (ซิงก์อัตโนมัติ)',
          locale: 'th_TH',
        },
        sheets: [
          { properties: { title: 'รายจ่าย-40-30-20-10' } },
          { properties: { title: 'รายรับประจำเดือน' } },
          { properties: { title: 'สถานะชำระ' } },
          { properties: { title: 'บัตรเครดิต' } },
          { properties: { title: 'ตั้งค่าระบบ' } },
        ],
      }),
    }
  );

  const meta: SpreadsheetMetadata = {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || 'แผนการเงิน 40-30-20-10',
    spreadsheetUrl: created.spreadsheetUrl,
    sheets: (created.sheets || []).map((s: any) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
    })),
  };

  await writeBudgetStateToTabs(accessToken, meta.spreadsheetId, 'รายจ่าย-40-30-20-10', state, true);
  return meta;
}

export async function writeBudgetStateToTabs(
  accessToken: string,
  spreadsheetId: string,
  primarySheetTitle: string,
  state: BudgetState,
  includeHelperTabs: boolean,
  existingSheetTitles?: string[]
): Promise<SheetTabInfo[] | null> {
  let updatedSheets: SheetTabInfo[] | null = null;

  if (includeHelperTabs && Array.isArray(existingSheetTitles)) {
    const missingTabs = [
      'รายรับประจำเดือน',
      'สถานะชำระ',
      'บัตรเครดิต',
      'ตั้งค่าระบบ',
    ].filter(
      (title) => title !== primarySheetTitle && !existingSheetTitles.includes(title)
    );
    if (missingTabs.length > 0) {
      await googleFetch(
        `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
          spreadsheetId
        )}:batchUpdate`,
        accessToken,
        {
          method: 'POST',
          body: JSON.stringify({
            requests: missingTabs.map((title) => ({
              addSheet: { properties: { title } },
            })),
          }),
        }
      );
      const refreshedMeta = await fetchSpreadsheetMeta(accessToken, spreadsheetId);
      updatedSheets = refreshedMeta.sheets;
    }
  }

  const expenseHeaders = ['รายการ', 'หมายเหตุ', 'หมวดหมู่', 'หมวดย่อย', ...state.months];
  const expenseRows = state.expenses.map((exp) => [
    exp.name,
    exp.note || '-',
    exp.category,
    resolveEssentialSubcategory(exp) || '-',
    ...state.months.map((m) => Number(exp.amounts[m]) || 0),
  ]);

  const safePrimaryRange = `'${primarySheetTitle.replace(/'/g, "''")}'!A1`;
  const dataBatch: { range: string; values: (string | number | boolean)[][] }[] = [
    {
      range: safePrimaryRange,
      values: [expenseHeaders, ...expenseRows],
    },
  ];

  const rangesToClear: string[] = [
    `'${primarySheetTitle.replace(/'/g, "''")}'!A1:ZZ2000`,
  ];

  if (includeHelperTabs) {
    const cashflowChain = computeMonthlyCashflowChain(state);
    const incomeHeaders = [
      'เดือน',
      'เงินเดือนรอบวันที่ 14',
      'หักกองทุนสำรองเลี้ยงชีพ (รอบ 14)',
      'รับสุทธิรอบวันที่ 14',
      'เงินเดือนรอบวันที่ 29',
      'หักประกันสังคม (รอบ 29)',
      'รับสุทธิรอบวันที่ 29',
      'รายได้เสริม',
      'รายรับพิเศษ',
      'ยอดยกมาจากเดือนก่อน',
      'รายรับสุทธิรวม (พร้อมใช้)',
      'รายจ่ายรวมเดือนนี้',
      'เงินเหลือใช้จริง (คำนวณรับ-จ่าย)',
      'เงินเหลือใช้จริง (ระบุเอง)',
      'คงเหลือในมือ (หักที่จ่ายแล้ว)',
      'รายละเอียดรายรับพิเศษ (JSON)',
    ];
    const incomeRows = state.months.map((m) => {
      const inc = state.incomes[m] || {
        salary: 0,
        salary29: 0,
        side: 0,
        extras: [],
        socialSecurity: 0,
        providentFund: 0,
      };
      const sal14 = Number(inc.salary) || 0;
      const sal29 = Number(inc.salary29) || 0;
      const side = Number(inc.side) || 0;
      const extraSum = (inc.extras || []).reduce((s, e) => s + (Number(e.amount) || 0), 0);
      const sso = Math.max(0, Number(inc.socialSecurity) || 0);
      const pvd = Math.max(0, Number(inc.providentFund) || 0);
      const effectivePvd = sal14 > 0 ? Math.min(sal14, pvd) : 0;
      const effectiveSso = sal29 > 0 ? Math.min(sal29, sso) : 0;
      const net14 = sal14 - effectivePvd;
      const net29 = sal29 - effectiveSso;
      const chainInfo = cashflowChain[m];
      const rolloverAmt = chainInfo ? chainInfo.rolloverFromPrevMonth : 0;
      const netInc = chainInfo
        ? chainInfo.totalWithRollover
        : net14 + net29 + side + extraSum;
      const monthExpTotal = chainInfo
        ? chainInfo.totalExpense
        : state.expenses.reduce(
            (sum, exp) => sum + (Number(exp.amounts?.[m]) || 0),
            0
          );
      const monthPaidTotal = state.expenses.reduce(
        (sum, exp) => sum + (exp.paid?.[m] ? Number(exp.amounts?.[m]) || 0 : 0),
        0
      );
      const monthIncomeInfo = getMonthIncome(state, m);
      const actualRemaining = chainInfo
        ? chainInfo.calculatedNet
        : Math.round((netInc - monthExpTotal) * 100) / 100;
      const manualRemainingCell =
        typeof inc.manualActualRemaining === 'number' &&
        Number.isFinite(inc.manualActualRemaining)
          ? Math.round(inc.manualActualRemaining * 100) / 100
          : '';
      const cashInHand =
        Math.round((monthIncomeInfo.receivedTotal - monthPaidTotal) * 100) / 100;
      return [
        m,
        sal14,
        pvd,
        net14,
        sal29,
        sso,
        net29,
        side,
        extraSum,
        rolloverAmt,
        netInc,
        Math.round(monthExpTotal * 100) / 100,
        actualRemaining,
        manualRemainingCell,
        cashInHand,
        JSON.stringify(inc.extras || []),
      ];
    });

    const paidHeaders = ['รายการ', ...state.months];
    const paidRows = state.expenses.map((exp) => [
      exp.name,
      ...state.months.map((m) => (exp.paid?.[m] ? 'ชำระแล้ว' : 'รอชำระ')),
    ]);

    if (primarySheetTitle !== 'รายรับประจำเดือน') {
      rangesToClear.push(`'รายรับประจำเดือน'!A1:Z2000`);
      dataBatch.push({
        range: `'รายรับประจำเดือน'!A1`,
        values: [incomeHeaders, ...incomeRows],
      });
    }

    if (primarySheetTitle !== 'สถานะชำระ') {
      rangesToClear.push(`'สถานะชำระ'!A1:ZZ2000`);
      dataBatch.push({
        range: `'สถานะชำระ'!A1`,
        values: [paidHeaders, ...paidRows],
      });
    }

    if (primarySheetTitle !== 'บัตรเครดิต') {
      const cardHeaders = [
        'รหัสบัตร',
        'ชื่อบัตร (เชื่อมรายการจ่าย)',
        'วงเงินที่ตั้งไว้',
        'โหมดคำนวณยอดใช้',
        'ยอดใช้คงเหลือ (กำหนดเอง)',
        'รายการผ่อน 0% (สรุป)',
        'ข้อมูลผ่อน 0% (JSON)',
        'ข้อมูลบัตรเพิ่มเติม (JSON)',
      ];
      const cardRows = resolveCreditCards(state.creditCards).map((c) => {
        const insts = sanitizeInstallments(c.installments);
        const summaryText =
          insts.length > 0
            ? insts
                .map(
                  (i) =>
                    `${i.itemName} (${i.isZeroInterest ? '0% ' : ''}${i.paidMonths}/${i.totalMonths} ด. ฿${i.monthlyAmount}/ด.)`
                )
                .join(' | ')
            : '-';
        return [
          c.id,
          c.name,
          Number(c.creditLimit) || 0,
          c.balanceMode === 'custom' ? 'กำหนดเอง' : 'ตามตารางจ่าย',
          Number(c.customBalance) || 0,
          summaryText,
          JSON.stringify(insts),
          JSON.stringify({
            issuerLabel: c.issuerLabel,
            accentColor: c.accentColor,
            isCustom: Boolean(c.isCustom),
            ...(c.linkedExpenseId !== undefined
              ? { linkedExpenseId: c.linkedExpenseId }
              : {}),
            ...(c.linkedExpenseName
              ? { linkedExpenseName: c.linkedExpenseName }
              : {}),
            ...(typeof c.minimumPayment === 'number'
              ? { minimumPayment: c.minimumPayment }
              : {}),
            ...(typeof c.interestRate === 'number'
              ? { interestRate: c.interestRate }
              : {}),
            ...(typeof c.isMinimumPayMode === 'boolean'
              ? { isMinimumPayMode: c.isMinimumPayMode }
              : {}),
          }),
        ];
      });
      rangesToClear.push(`'บัตรเครดิต'!A1:H200`);
      dataBatch.push({
        range: `'บัตรเครดิต'!A1`,
        values: [cardHeaders, ...cardRows],
      });
    }

    if (primarySheetTitle !== 'ตั้งค่าระบบ') {
      const targets = resolveTargetPercentages(
        state.targetPercentages || DEFAULT_TARGET_PERCENTAGES
      );
      const recurringEndMap: Record<string, string> = {};
      const settledCarryoversMap: Record<string, Record<string, string>> = {};
      const expenseDatesMap: Record<string, Record<string, string>> = {};
      state.expenses.forEach((exp) => {
        if (exp.recurringEndMonth) {
          recurringEndMap[exp.name] = exp.recurringEndMonth;
        }
        if (exp.settledInMonth && Object.keys(exp.settledInMonth).length > 0) {
          settledCarryoversMap[`${exp.name}::${exp.category}`] = exp.settledInMonth;
        }
        if (exp.dates) {
          const validDates: Record<string, string> = {};
          Object.entries(exp.dates).forEach(([mon, d]) => {
            if (typeof d === 'string' && isValidIsoDate(d)) {
              validDates[mon] = d;
            }
          });
          if (Object.keys(validDates).length > 0) {
            expenseDatesMap[`${exp.name}::${exp.category}`] = validDates;
          }
        }
      });
      const payrollOverridesMap: Record<
        string,
        { salary14Received?: boolean; salary29Received?: boolean }
      > = {};
      Object.entries(state.incomes || {}).forEach(([mon, inc]) => {
        const entry: { salary14Received?: boolean; salary29Received?: boolean } = {};
        if (typeof inc?.salary14Received === 'boolean') {
          entry.salary14Received = inc.salary14Received;
        }
        if (typeof inc?.salary29Received === 'boolean') {
          entry.salary29Received = inc.salary29Received;
        }
        if (Object.keys(entry).length > 0) {
          payrollOverridesMap[mon] = entry;
        }
      });
      const settingsHeaders = ['รหัสตั้งค่า', 'รายละเอียด', 'ค่าที่ตั้ง'];
      const settingsRows: (string | number)[][] = [
        ['target_essential', 'สัดส่วนเป้าหมาย: ค่าใช้จ่ายจำเป็น (%)', targets.essential],
        ['target_debt', 'สัดส่วนเป้าหมาย: ภาระผ่อนหนี้ (%)', targets.debt],
        ['target_savings', 'สัดส่วนเป้าหมาย: เงินออม + ลงทุน (%)', targets.savings],
        ['target_personal', 'สัดส่วนเป้าหมาย: เงินใช้ส่วนตัว (%)', targets.personal],
        ['active_month', 'เดือนที่เปิดใช้งานล่าสุด', state.activeMonth],
        [
          'recurring_end_months',
          'เดือนสิ้นสุดการทำซ้ำรายรายการ (JSON)',
          JSON.stringify(recurringEndMap),
        ],
        [
          'settled_carryovers',
          'ประวัติชำระรายการค้างจ่ายข้ามเดือน (JSON)',
          JSON.stringify(settledCarryoversMap),
        ],
        [
          'expense_dates',
          'วันที่บันทึกรายจ่ายแต่ละเดือน (JSON)',
          JSON.stringify(expenseDatesMap),
        ],
        [
          'payroll_receipt_overrides',
          'สถานะรับเงินเดือนรอบ 14 / 29 ที่ระบุเอง (JSON)',
          JSON.stringify(payrollOverridesMap),
        ],
      ];
      rangesToClear.push(`'ตั้งค่าระบบ'!A1:D50`);
      dataBatch.push({
        range: `'ตั้งค่าระบบ'!A1`,
        values: [settingsHeaders, ...settingsRows],
      });
    }
  }

  // Clear target ranges first so deleted items/months don't leave trailing ghost rows
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ ranges: rangesToClear }),
    }
  );

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: dataBatch,
      }),
    }
  );

  return updatedSheets;
}

declare global {
  interface Window {
    gapi?: any;
    google?: any;
  }
}

export function openGooglePicker(
  accessToken: string,
  onPicked: (file: { id: string; name: string }) => void,
  onError: (message: string) => void
): void {
  if (!window.gapi) {
    onError('กำลังโหลด Google Drive Picker กรุณารอสักครู่แล้วลองใหม่ หรือวางลิงก์ Google Sheets ด้านล่าง');
    return;
  }

  window.gapi.load('picker', {
    callback: () => {
      try {
        const pickerOrigin =
          window.location.ancestorOrigins &&
          window.location.ancestorOrigins.length > 0
            ? window.location.ancestorOrigins[window.location.ancestorOrigins.length - 1]
            : window.location.origin;

        const docsView = new window.google.picker.DocsView(
          window.google.picker.ViewId.SPREADSHEETS
        ).setIncludeFolders(true);

        const picker = new window.google.picker.PickerBuilder()
          .addView(docsView)
          .setOAuthToken(accessToken)
          .setOrigin(pickerOrigin)
          .setCallback((data: any) => {
            if (data.action === window.google.picker.Action.PICKED && data.docs?.[0]) {
              const file = data.docs[0];
              onPicked({ id: file.id, name: file.name });
            }
          })
          .build();

        picker.setVisible(true);
      } catch (err: any) {
        onError(err?.message || 'ไม่สามารถเปิด Google Picker ได้ กรุณาวางลิงก์ Google Sheets แทน');
      }
    },
    onerror: () => {
      onError('โหลด Google Picker ไม่สำเร็จ กรุณาวางลิงก์ Google Sheets ด้านล่าง');
    },
  });
}
