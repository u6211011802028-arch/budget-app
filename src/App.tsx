import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Calendar,
  ChevronDown,
  CreditCard,
  FileSpreadsheet,
  LayoutDashboard,
  ListChecks,
  LogOut,
  MoreVertical,
  Plus,
  RefreshCw,
  RotateCcw,
  TrendingUp,
  UploadCloud,
} from 'lucide-react';
import {
  ActiveTab,
  BudgetCategory,
  BudgetState,
  CreditCardConfig,
  CreditCardId,
  EssentialSubcategory,
  MonthExpenseView,
  SheetConnection,
  TargetPercentages,
} from './types/budget';
import {
  DEFAULT_BUDGET_STATE,
  STORAGE_KEY,
  appendBlueCardFuelNote,
  buildFutureMonthSequence,
  buildIsoDateForMonth,
  computeAllCreditCardMetrics,
  ensureUpToCurrentCalendarMonth,
  findLinkedCreditCardExpense,
  findMatchingCreditCardId,
  fmt,
  fmtCompact,
  getCurrentThaiMonthLabel,
  getMonthExpenses,
  getMonthIncome,
  isBlueCardExpenseName,
  isFuelExpenseInput,
  isValidIsoDate,
  resolveBlueCardTargetMonth,
  resolveCreditCards,
  sanitizeInstallments,
  suggestNextThaiMonth,
} from './data/defaultBudget';
import {
  clearCachedToken,
  getAccessToken,
  getCurrentAuthUser,
  getStoredUserProfile,
  googleSignIn,
  initAuth,
  isIOSStandaloneMode,
  logout,
  refreshAccessTokenSilently,
  subscribeTokenStorageSync,
} from './services/googleAuth';
import {
  AuthExpiredError,
  createBudgetTemplateSpreadsheet,
  fetchSheetValues,
  fetchSpreadsheetMeta,
  findLatestBudgetSpreadsheet,
  openGooglePicker,
  parseGoogleSheetsToBudget,
  tagSpreadsheetAsBudgetApp,
  writeBudgetStateToTabs,
} from './services/googleSheets';
import { GoogleSignInButton } from './components/GoogleSignInButton';
import { GoogleSheetsModal } from './components/GoogleSheetsModal';
import { ConfirmModal } from './components/ConfirmModal';
import { DashboardView } from './components/DashboardView';
import { TransactionsView } from './components/TransactionsView';
import { CreditCardsView, NewLinkedCardExpenseRequest } from './components/CreditCardsView';
import { ProjectionView } from './components/ProjectionView';
import {
  AddExpenseModal,
  AddIncomeModal,
  AddMonthModal,
  EditExpenseModal,
  EditExtraIncomeModal,
} from './components/BudgetModals';

const SHEET_PREF_KEY = 'thai_budget_sheet_pref_v1';
const DIRTY_FLAG_KEY = 'thai_budget_dirty_v1';
const AUTO_MONTH_OVERRIDE_KEY = 'thai_budget_auto_month_override_v1';

interface AutoMonthNotice {
  currentMonth: string;
  previousMonth: string;
  createdMonths: string[];
}

function getAutoMonthOverride(): string | null {
  try {
    return sessionStorage.getItem(AUTO_MONTH_OVERRIDE_KEY);
  } catch {
    return null;
  }
}

function setAutoMonthOverride(calendarMonth: string | null) {
  try {
    if (calendarMonth) {
      sessionStorage.setItem(AUTO_MONTH_OVERRIDE_KEY, calendarMonth);
    } else {
      sessionStorage.removeItem(AUTO_MONTH_OVERRIDE_KEY);
    }
  } catch {
    // ignore
  }
}

function hasDirtyLocalEdits(): boolean {
  try {
    return localStorage.getItem(DIRTY_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

function setDirtyLocalEdits(dirty: boolean) {
  try {
    if (dirty) {
      localStorage.setItem(DIRTY_FLAG_KEY, '1');
    } else {
      localStorage.removeItem(DIRTY_FLAG_KEY);
    }
  } catch {
    // ignore
  }
}

interface SavedSheetPref {
  spreadsheetId: string;
  spreadsheetTitle?: string;
  spreadsheetUrl?: string;
  selectedSheetTitle: string;
  autoRefreshSec: number;
  autoSave?: boolean;
  lastSyncedAt?: string | null;
}

function formatSyncTimestamp(): string {
  return new Date().toLocaleString('th-TH', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function loadBudgetState(): BudgetState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (
        parsed &&
        Array.isArray(parsed.months) &&
        Array.isArray(parsed.expenses)
      ) {
        return parsed;
      }
    }
  } catch {
    // ignore invalid localStorage
  }
  return JSON.parse(JSON.stringify(DEFAULT_BUDGET_STATE));
}

function initializeBudgetWithAutoMonth(): {
  initialState: BudgetState;
  initialNotice: AutoMonthNotice | null;
} {
  const base = loadBudgetState();
  const currentCal = getCurrentThaiMonthLabel();
  const sessionOverride = getAutoMonthOverride();
  const synced = ensureUpToCurrentCalendarMonth(base);

  if (sessionOverride === currentCal) {
    return {
      initialState:
        synced.createdMonths.length > 0
          ? { ...synced.state, activeMonth: base.activeMonth }
          : base,
      initialNotice: null,
    };
  }

  return {
    initialState: synced.state,
    initialNotice: synced.didAutoAdvance
      ? {
          currentMonth: synced.currentCalendarMonth,
          previousMonth: synced.previousActiveMonth,
          createdMonths: synced.createdMonths,
        }
      : null,
  };
}

function loadSheetPref(): SavedSheetPref | null {
  try {
    const raw = localStorage.getItem(SHEET_PREF_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed.spreadsheetId === 'string') {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function ensureFutureMonthsInState(
  months: string[],
  incomes: BudgetState['incomes'],
  expenses: BudgetState['expenses'],
  activeMonth: string,
  requiredMonths: string[]
): {
  months: string[];
  incomes: BudgetState['incomes'];
  expenses: BudgetState['expenses'];
} {
  const nextMonths = [...months];
  const nextIncomes = { ...incomes };
  const nextExpenses = expenses.map((exp) => ({
    ...exp,
    amounts: { ...exp.amounts },
    paid: { ...exp.paid },
    ...(exp.dates ? { dates: { ...exp.dates } } : {}),
    ...(exp.settledInMonth ? { settledInMonth: { ...exp.settledInMonth } } : {}),
  }));

  requiredMonths.forEach((targetMon) => {
    if (!targetMon || nextMonths.includes(targetMon)) return;
    const seq = buildFutureMonthSequence(
      nextMonths,
      nextMonths[nextMonths.length - 1] || activeMonth,
      Math.max(24, requiredMonths.length + 12)
    );
    const targetPos = seq.findIndex((item) => item.month === targetMon);
    const toCreate =
      targetPos >= 0
        ? seq.slice(1, targetPos + 1).map((item) => item.month)
        : [targetMon];

    toCreate.forEach((newMon) => {
      if (nextMonths.includes(newMon)) return;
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
        const endedAtPrev =
          !!exp.recurringEndMonth && exp.recurringEndMonth === lastMon;
        const nextAmt = hasPre
          ? Number(exp.amounts[newMon]) || 0
          : endedAtPrev
          ? 0
          : Number(exp.amounts[lastMon]) || 0;
        exp.amounts[newMon] = nextAmt;
        exp.paid[newMon] = hasPre ? Boolean(exp.paid?.[newMon]) : false;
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
    });
  });

  return {
    months: nextMonths,
    incomes: nextIncomes,
    expenses: nextExpenses,
  };
}

function getBlueCardLimitWarningText(nextState: BudgetState): string {
  const bcMetric = computeAllCreditCardMetrics(nextState).find(
    (cm) => cm.card.id === 'bluecard'
  );
  if (!bcMetric || bcMetric.creditLimit <= 0) return '';
  if (bcMetric.availableLimit < 0) {
    return ` · แจ้งเตือน: วงเงินร่วมบัตร 1–3 เกินวงเงินแล้ว ฿${fmt(
      Math.abs(bcMetric.availableLimit)
    )} (ใช้รวม ฿${fmtCompact(bcMetric.sharedUsedTotal)} / ฿${fmtCompact(
      bcMetric.creditLimit
    )})`;
  }
  if (bcMetric.utilizationPct >= 85) {
    return ` · แจ้งเตือน: วงเงินร่วมบัตร 1–3 ใกล้เต็ม (${bcMetric.utilizationPct.toFixed(
      1
    )}%, คงเหลือ ฿${fmt(bcMetric.availableLimit)})`;
  }
  return '';
}

function syncManualActualRemainingWithNetChange(
  prev: BudgetState,
  next: BudgetState
): BudgetState {
  let updatedIncomes: BudgetState['incomes'] | null = null;

  next.months.forEach((mon) => {
    const prevIncRaw = prev.incomes[mon];
    const nextIncRaw = next.incomes[mon];
    if (!prevIncRaw || !nextIncRaw) return;
    if (
      typeof nextIncRaw.manualActualRemaining !== 'number' ||
      !Number.isFinite(nextIncRaw.manualActualRemaining)
    ) {
      return;
    }

    const prevNet =
      getMonthIncome(prev, mon).total -
      getMonthExpenses(prev, mon, { includeCarryOver: true }).reduce(
        (sum, e) => sum + e.amount,
        0
      );
    const nextNet =
      getMonthIncome(next, mon).total -
      getMonthExpenses(next, mon, { includeCarryOver: true }).reduce(
        (sum, e) => sum + e.amount,
        0
      );

    const delta = Math.round((nextNet - prevNet) * 100) / 100;
    if (Math.abs(delta) < 0.005) return;

    if (!updatedIncomes) {
      updatedIncomes = { ...next.incomes };
    }
    updatedIncomes[mon] = {
      ...nextIncRaw,
      manualActualRemaining:
        Math.round((nextIncRaw.manualActualRemaining + delta) * 100) / 100,
    };
  });

  return updatedIncomes ? { ...next, incomes: updatedIncomes } : next;
}

type ConfirmAction =
  | { type: 'reset' }
  | { type: 'delete-expense'; id: number; name: string; sourceMonth?: string }
  | { type: 'create-sheet' }
  | { type: 'push-to-sheet' }
  | null;

export default function App() {
  const initialBootRef = useRef<{
    initialState: BudgetState;
    initialNotice: AutoMonthNotice | null;
  } | null>(null);
  if (!initialBootRef.current) {
    initialBootRef.current = initializeBudgetWithAutoMonth();
  }
  const [state, setState] = useState<BudgetState>(
    () => initialBootRef.current!.initialState
  );
  const [autoMonthNotice, setAutoMonthNotice] = useState<AutoMonthNotice | null>(
    () => initialBootRef.current!.initialNotice
  );

  // Google Auth State (persisted via browserLocalPersistence + localStorage token cache)
  const [user, setUser] = useState<User | null>(() => getCurrentAuthUser());
  const [needsAuth, setNeedsAuth] = useState<boolean>(() => !getAccessToken());
  const [isRestoringAuth, setIsRestoringAuth] = useState<boolean>(
    () =>
      !getAccessToken() &&
      Boolean(getCurrentAuthUser() || getStoredUserProfile())
  );
  const [isLoggingIn, setIsLoggingIn] = useState<boolean>(false);
  const [hasPendingSync, setHasPendingSync] = useState<boolean>(() =>
    hasDirtyLocalEdits()
  );

  // Google Sheets Connection State
  const [savedSheetPref, setSavedSheetPref] = useState<SavedSheetPref | null>(
    loadSheetPref
  );
  const [sheetConn, setSheetConn] = useState<SheetConnection | null>(null);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [isAutoSaving, setIsAutoSaving] = useState<boolean>(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncBannerMsg, setSyncBannerMsg] = useState<string | null>(null);
  const [showIosStandaloneHint, setShowIosStandaloneHint] = useState<boolean>(() =>
    isIOSStandaloneMode()
  );

  // Modals
  const [isSheetsModalOpen, setIsSheetsModalOpen] = useState(false);
  const [isExpenseModalOpen, setIsExpenseModalOpen] = useState(false);
  const [isExpenseSlipFocus, setIsExpenseSlipFocus] = useState(false);
  const [isIncomeModalOpen, setIsIncomeModalOpen] = useState(false);
  const [isAddMonthModalOpen, setIsAddMonthModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<MonthExpenseView | null>(null);
  const [editingExtraIncome, setEditingExtraIncome] = useState<{
    index: number;
    name: string;
    amount: number;
  } | null>(null);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!isToolsMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (
        toolsMenuRef.current &&
        !toolsMenuRef.current.contains(e.target as Node)
      ) {
        setIsToolsMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsToolsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isToolsMenuOpen]);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction>(null);
  const [isConfirmLoading, setIsConfirmLoading] = useState(false);

  const stateRef = useRef(state);
  stateRef.current = state;
  const sheetConnRef = useRef(sheetConn);
  sheetConnRef.current = sheetConn;
  const needsAuthRef = useRef(needsAuth);
  needsAuthRef.current = needsAuth;
  const isLoggingInRef = useRef(isLoggingIn);
  isLoggingInRef.current = isLoggingIn;
  const isSyncingRef = useRef(isSyncing);
  isSyncingRef.current = isSyncing;
  const isConfirmLoadingRef = useRef(isConfirmLoading);
  isConfirmLoadingRef.current = isConfirmLoading;
  const isAutoSavingRef = useRef(false);
  const isInitialMountRef = useRef(true);

  const syncPayloadKey = useMemo(
    () =>
      JSON.stringify({
        months: state.months,
        incomes: state.incomes,
        expenses: state.expenses,
        targetPercentages: state.targetPercentages,
        creditCards: state.creditCards,
      }),
    [
      state.months,
      state.incomes,
      state.expenses,
      state.targetPercentages,
      state.creditCards,
    ]
  );
  const syncPayloadKeyRef = useRef(syncPayloadKey);
  syncPayloadKeyRef.current = syncPayloadKey;
  const lastSyncedSnapshotRef = useRef<string | null>(null);
  const autoSaveTimerRef = useRef<number | null>(null);

  // Save budget state locally & mark dirty if edited after mount/sync
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota errors
    }
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      return;
    }
    if (
      (lastSyncedSnapshotRef.current !== null &&
        lastSyncedSnapshotRef.current !== syncPayloadKey) ||
      (lastSyncedSnapshotRef.current === null && Boolean(loadSheetPref()))
    ) {
      setDirtyLocalEdits(true);
      setHasPendingSync(true);
    }
  }, [state, syncPayloadKey]);

  // Save sheet connection preference (ID, title & tab name only, never tokens)
  useEffect(() => {
    try {
      if (sheetConn) {
        const pref: SavedSheetPref = {
          spreadsheetId: sheetConn.spreadsheetId,
          spreadsheetTitle: sheetConn.spreadsheetTitle,
          spreadsheetUrl: sheetConn.spreadsheetUrl,
          selectedSheetTitle: sheetConn.selectedSheetTitle,
          autoRefreshSec: sheetConn.autoRefreshSec,
          autoSave: sheetConn.autoSave ?? true,
          lastSyncedAt: sheetConn.lastSyncedAt ?? null,
        };
        localStorage.setItem(SHEET_PREF_KEY, JSON.stringify(pref));
        setSavedSheetPref(pref);
      }
    } catch {
      // ignore
    }
  }, [sheetConn]);

  const performAutoSaveNow = useCallback(async () => {
    const activeConn = sheetConnRef.current;
    if (!activeConn || !(activeConn.autoSave ?? true) || needsAuthRef.current) {
      return;
    }
    if (
      isAutoSavingRef.current ||
      isSyncingRef.current ||
      isConfirmLoadingRef.current
    ) {
      return;
    }
    if (
      lastSyncedSnapshotRef.current === syncPayloadKeyRef.current &&
      !hasDirtyLocalEdits()
    ) {
      return;
    }

    let token = getAccessToken();
    if (!token) {
      token = await refreshAccessTokenSilently();
    }
    if (!token) {
      setNeedsAuth(true);
      return;
    }

    const writeLatestState = async (authToken: string) => {
      const snapshotToSave = syncPayloadKeyRef.current;
      const latestState = stateRef.current;
      const updatedSheets = await writeBudgetStateToTabs(
        authToken,
        activeConn.spreadsheetId,
        activeConn.selectedSheetTitle,
        latestState,
        true,
        activeConn.sheets.map((s) => s.title)
      );

      // Guard against file-switch race while request was in flight
      if (sheetConnRef.current?.spreadsheetId !== activeConn.spreadsheetId) {
        return;
      }

      const stillDirty = syncPayloadKeyRef.current !== snapshotToSave;
      lastSyncedSnapshotRef.current = snapshotToSave;
      setDirtyLocalEdits(stillDirty);
      setHasPendingSync(stillDirty);
      const nowTime = formatSyncTimestamp();
      setSheetConn((prev) =>
        prev && prev.spreadsheetId === activeConn.spreadsheetId
          ? {
              ...prev,
              sheets: updatedSheets || prev.sheets,
              lastSyncedAt: nowTime,
            }
          : prev
      );
    };

    isAutoSavingRef.current = true;
    setIsAutoSaving(true);
    setSyncError(null);

    try {
      await writeLatestState(token);
    } catch (err: any) {
      if (err instanceof AuthExpiredError) {
        clearCachedToken();
        const renewed = await refreshAccessTokenSilently();
        if (renewed) {
          try {
            await writeLatestState(renewed);
            return;
          } catch {
            setNeedsAuth(true);
            return;
          }
        }
        setNeedsAuth(true);
      } else {
        setSyncError(
          err?.message || 'บันทึกข้อมูลอัตโนมัติเข้า Google Sheets ไม่สำเร็จ'
        );
      }
    } finally {
      isAutoSavingRef.current = false;
      setIsAutoSaving(false);
      const currConn = sheetConnRef.current;
      if (
        currConn &&
        (currConn.autoSave ?? true) &&
        !needsAuthRef.current &&
        !isSyncingRef.current &&
        !isConfirmLoadingRef.current &&
        (lastSyncedSnapshotRef.current !== syncPayloadKeyRef.current ||
          hasDirtyLocalEdits()) &&
        autoSaveTimerRef.current === null
      ) {
        autoSaveTimerRef.current = window.setTimeout(() => {
          autoSaveTimerRef.current = null;
          void performAutoSaveNow();
        }, 1200);
      }
    }
  }, []);

  const connectToSpreadsheet = useCallback(
    async (
      spreadsheetId: string,
      preferredTab?: string,
      options?: {
        autoRefreshOverride?: number;
        pullFromSheet?: boolean;
        isNewFile?: boolean;
      }
    ) => {
      // Cancel any pending debounced auto-save for a previous file before connecting
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }

      let token = getAccessToken();
      if (!token) {
        token = await refreshAccessTokenSilently();
      }
      if (!token) {
        setNeedsAuth(true);
        return;
      }

      setIsSyncing(true);
      setSyncError(null);

      const performConnect = async (activeToken: string) => {
        const meta = await fetchSpreadsheetMeta(activeToken, spreadsheetId);
        if (!meta.sheets.length) {
          throw new Error('ไม่พบแผ่นงาน (Sheet Tab) ในไฟล์สเปรดชีตนี้');
        }
        reconnectAttemptedIdRef.current = meta.spreadsheetId;
        void tagSpreadsheetAsBudgetApp(activeToken, meta.spreadsheetId);

        const existingPref = loadSheetPref();
        const previousId =
          sheetConnRef.current?.spreadsheetId || existingPref?.spreadsheetId;
        const isNewFile =
          options?.isNewFile ??
          (Boolean(previousId) && previousId !== meta.spreadsheetId);

        const helperTabs = new Set([
          'รายรับประจำเดือน',
          'สถานะชำระ',
          'บัตรเครดิต',
          'ตั้งค่าระบบ',
        ]);

        let targetTab =
          preferredTab && meta.sheets.some((s) => s.title === preferredTab)
            ? preferredTab
            : meta.sheets.some((s) => s.title === 'รายจ่าย-40-30-20-10')
            ? 'รายจ่าย-40-30-20-10'
            : meta.sheets.find(
                (s) =>
                  !helperTabs.has(s.title) &&
                  /รายจ่าย|expense|transaction|งบ|budget|บัญชี/i.test(s.title)
              )?.title ||
              meta.sheets.find((s) => !helperTabs.has(s.title))?.title ||
              meta.sheets[0].title;

        const autoSaveEnabledDefault =
          !isNewFile && existingPref?.spreadsheetId === meta.spreadsheetId
            ? existingPref.autoSave ?? true
            : true;

        let autoSaveEnabled = autoSaveEnabledDefault;
        let nextSnapshot = syncPayloadKeyRef.current;
        let syncedAtValue: string | null = null;
        let shouldPromptInitialPush = false;
        let bannerText = autoSaveEnabled
          ? `เชื่อมต่อไฟล์ "${meta.title}" แล้ว — ระบบจะบันทึกข้อมูลเข้า Google Sheet อัตโนมัติเมื่อมีการแก้ไข`
          : `เชื่อมต่อไฟล์ "${meta.title}" แล้ว — กด "บันทึกข้อมูลเข้า Google Sheet" เมื่อต้องการอัปเดตไฟล์`;

        if (options?.pullFromSheet) {
          const sheetTitles = meta.sheets.map((s) => s.title);
          let primaryRows = await fetchSheetValues(
            activeToken,
            meta.spreadsheetId,
            targetTab
          );

          // When linking a new spreadsheet without a preferred tab, probe other non-helper tabs if the first candidate is empty
          if (!preferredTab && primaryRows.length < 2 && meta.sheets.length > 1) {
            const candidates = meta.sheets
              .map((s) => s.title)
              .filter((t) => t !== targetTab && !helperTabs.has(t))
              .slice(0, 4);
            for (const candTitle of candidates) {
              const candRows = await fetchSheetValues(
                activeToken,
                meta.spreadsheetId,
                candTitle
              ).catch(() => []);
              if (candRows.length >= 2) {
                targetTab = candTitle;
                primaryRows = candRows;
                break;
              }
            }
          }

          if (primaryRows.length >= 2) {
            const hasIncomeTab =
              targetTab !== 'รายรับประจำเดือน' &&
              sheetTitles.includes('รายรับประจำเดือน');
            const hasPaidTab =
              targetTab !== 'สถานะชำระ' && sheetTitles.includes('สถานะชำระ');
            const hasCreditCardTab =
              targetTab !== 'บัตรเครดิต' && sheetTitles.includes('บัตรเครดิต');
            const hasSettingsTab =
              targetTab !== 'ตั้งค่าระบบ' && sheetTitles.includes('ตั้งค่าระบบ');

            const [incomeRows, paidRows, creditCardRows, settingsRows] =
              await Promise.all([
                hasIncomeTab
                  ? fetchSheetValues(
                      activeToken,
                      meta.spreadsheetId,
                      'รายรับประจำเดือน'
                    ).catch(() => null)
                  : Promise.resolve(null),
                hasPaidTab
                  ? fetchSheetValues(
                      activeToken,
                      meta.spreadsheetId,
                      'สถานะชำระ'
                    ).catch(() => null)
                  : Promise.resolve(null),
                hasCreditCardTab
                  ? fetchSheetValues(
                      activeToken,
                      meta.spreadsheetId,
                      'บัตรเครดิต'
                    ).catch(() => null)
                  : Promise.resolve(null),
                hasSettingsTab
                  ? fetchSheetValues(
                      activeToken,
                      meta.spreadsheetId,
                      'ตั้งค่าระบบ'
                    ).catch(() => null)
                  : Promise.resolve(null),
              ]);

            try {
              const parsed = parseGoogleSheetsToBudget(
                primaryRows,
                incomeRows,
                paidRows,
                stateRef.current,
                creditCardRows,
                settingsRows,
                { replaceMissingWithDefaults: isNewFile }
              );
              const currentCal = getCurrentThaiMonthLabel();
              const calSynced = ensureUpToCurrentCalendarMonth(parsed.state);
              const respectOverride = getAutoMonthOverride() === currentCal;
              const finalPulledState = respectOverride
                ? { ...calSynced.state, activeMonth: parsed.state.activeMonth }
                : calSynced.state;
              if (!respectOverride && calSynced.didAutoAdvance) {
                setAutoMonthNotice({
                  currentMonth: calSynced.currentCalendarMonth,
                  previousMonth: calSynced.previousActiveMonth,
                  createdMonths: calSynced.createdMonths,
                });
              }
              nextSnapshot = JSON.stringify({
                months: finalPulledState.months,
                incomes: finalPulledState.incomes,
                expenses: finalPulledState.expenses,
                targetPercentages: finalPulledState.targetPercentages,
                creditCards: finalPulledState.creditCards,
              });
              lastSyncedSnapshotRef.current = nextSnapshot;
              setDirtyLocalEdits(false);
              setHasPendingSync(false);
              setState(finalPulledState);
              syncedAtValue = formatSyncTimestamp();
              bannerText = isNewFile
                ? `เชื่อมต่อไฟล์ใหม่ "${meta.title}" และอัปเดตข้อมูลตาม Google Sheet (${parsed.rowCount} รายการ, ${finalPulledState.months.length} เดือน) แล้ว${
                    autoSaveEnabled ? ' · เปิดบันทึกอัตโนมัติเมื่อแก้ไข' : ''
                  }`
                : `อัปเดตข้อมูลจากไฟล์ "${meta.title}" (${parsed.rowCount} รายการ) แล้ว${
                    autoSaveEnabled ? ' · เปิดบันทึกอัตโนมัติเมื่อแก้ไข' : ''
                  }`;
            } catch (parseErr: any) {
              if (isNewFile) {
                autoSaveEnabled = false;
              }
              setSyncError(
                parseErr?.message ||
                  'รูปแบบข้อมูลในแผ่นงานยังไม่ตรงกับเทมเพลต จึงยังคงใช้ข้อมูลเดิมในแอปและปิดบันทึกอัตโนมัติไว้ชั่วคราวเพื่อความปลอดภัย'
              );
            }
          } else {
            lastSyncedSnapshotRef.current = nextSnapshot;
            setDirtyLocalEdits(false);
            setHasPendingSync(false);
            if (isNewFile) {
              shouldPromptInitialPush = true;
              bannerText = `เชื่อมต่อไฟล์ใหม่ "${meta.title}" แล้ว (แผ่นงานยังว่างอยู่ กรุณายืนยันเพื่อบันทึกข้อมูลจากแอปขึ้นไฟล์)`;
            } else {
              bannerText = `เชื่อมต่อไฟล์ "${meta.title}" แล้ว (แผ่นงานยังว่างอยู่ กด "บันทึกข้อมูลเข้า Google Sheet" เพื่อส่งข้อมูลจากแอปขึ้นไฟล์ได้ทันที)`;
            }
          }
        } else if (hasDirtyLocalEdits()) {
          lastSyncedSnapshotRef.current = null;
          setHasPendingSync(true);
          bannerText = autoSaveEnabled
            ? `เชื่อมต่อไฟล์ "${meta.title}" แล้ว · กำลังอัปเดตข้อมูลที่แก้ไขค้างไว้เข้า Google Sheet...`
            : `เชื่อมต่อไฟล์ "${meta.title}" แล้ว (มีข้อมูลที่แก้ไขค้างไว้ · กด "บันทึกข้อมูลเข้า Google Sheet" เพื่ออัปเดตไฟล์)`;
        } else {
          lastSyncedSnapshotRef.current = nextSnapshot;
          setHasPendingSync(false);
        }

        setSheetConn((prev) => ({
          spreadsheetId: meta.spreadsheetId,
          spreadsheetTitle: meta.title,
          spreadsheetUrl: meta.spreadsheetUrl,
          sheets: meta.sheets,
          selectedSheetTitle: targetTab,
          detectedFormat: 'matrix',
          lastSyncedAt:
            syncedAtValue ??
            (prev?.spreadsheetId === meta.spreadsheetId ? prev.lastSyncedAt : null) ??
            (existingPref?.spreadsheetId === meta.spreadsheetId
              ? existingPref.lastSyncedAt ?? null
              : null),
          autoRefreshSec:
            options?.autoRefreshOverride !== undefined
              ? options.autoRefreshOverride
              : prev?.autoRefreshSec ?? 0,
          autoSave: isNewFile
            ? autoSaveEnabled
            : prev?.spreadsheetId === meta.spreadsheetId
            ? prev.autoSave ?? autoSaveEnabled
            : autoSaveEnabled,
        }));

        setSyncBannerMsg(bannerText);
        if (shouldPromptInitialPush) {
          setConfirmAction({ type: 'push-to-sheet' });
        }
      };

      try {
        await performConnect(token);
      } catch (err: any) {
        if (err instanceof AuthExpiredError) {
          clearCachedToken();
          const renewed = await refreshAccessTokenSilently();
          if (renewed) {
            try {
              await performConnect(renewed);
              return;
            } catch (retryErr: any) {
              if (retryErr instanceof AuthExpiredError) {
                clearCachedToken();
                setNeedsAuth(true);
                setSyncError(retryErr.message);
              } else {
                setSyncError(
                  retryErr?.message ||
                    'เกิดข้อผิดพลาดในการเชื่อมต่อ Google Sheets'
                );
              }
              return;
            }
          }
          setNeedsAuth(true);
          setSyncError(err.message);
        } else {
          setSyncError(
            err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ Google Sheets'
          );
        }
      } finally {
        setIsSyncing(false);
      }
    },
    []
  );

  const hasAutoReconnectedRef = useRef(false);
  const reconnectAttemptedIdRef = useRef<string | null>(null);

  // Initialize Firebase Auth state listener
  useEffect(() => {
    const unsubscribe = initAuth(
      async (authedUser, token) => {
        setIsRestoringAuth(false);
        setUser(authedUser);
        setNeedsAuth(false);
        setSyncError(null);

        if (!hasAutoReconnectedRef.current) {
          hasAutoReconnectedRef.current = true;
          const savedPref = loadSheetPref();
          if (savedPref?.spreadsheetId) {
            reconnectAttemptedIdRef.current = savedPref.spreadsheetId;
            await connectToSpreadsheet(
              savedPref.spreadsheetId,
              savedPref.selectedSheetTitle,
              {
                autoRefreshOverride: savedPref.autoRefreshSec,
                pullFromSheet: !hasDirtyLocalEdits(),
                isNewFile: false,
              }
            );
          } else {
            const discovered = await findLatestBudgetSpreadsheet(token);
            if (discovered?.id) {
              reconnectAttemptedIdRef.current = discovered.id;
              await connectToSpreadsheet(discovered.id, undefined, {
                pullFromSheet: !hasDirtyLocalEdits(),
                isNewFile: false,
              });
            }
          }
        }
      },
      (existingUser) => {
        setIsRestoringAuth(false);
        setUser(existingUser);
        setNeedsAuth(true);
        hasAutoReconnectedRef.current = false;
        reconnectAttemptedIdRef.current = null;
      }
    );
    return () => unsubscribe();
  }, [connectToSpreadsheet]);

  // Fallback auto-reconnect if auth is valid and a saved sheet is bound but not yet connected
  useEffect(() => {
    if (
      needsAuth ||
      sheetConn ||
      !savedSheetPref?.spreadsheetId ||
      isSyncing ||
      isLoggingIn
    ) {
      return;
    }
    if (reconnectAttemptedIdRef.current === savedSheetPref.spreadsheetId) {
      return;
    }
    reconnectAttemptedIdRef.current = savedSheetPref.spreadsheetId;
    void connectToSpreadsheet(
      savedSheetPref.spreadsheetId,
      savedSheetPref.selectedSheetTitle,
      {
        autoRefreshOverride: savedSheetPref.autoRefreshSec,
        pullFromSheet: !hasDirtyLocalEdits(),
        isNewFile: false,
      }
    );
  }, [
    needsAuth,
    sheetConn,
    savedSheetPref,
    isSyncing,
    isLoggingIn,
    connectToSpreadsheet,
  ]);

  // Keep auth status synchronized across focus/wake and other tabs without triggering popups
  const syncTokenStatusFromCache = useCallback(() => {
    if (isLoggingInRef.current) return;
    const activeToken = getAccessToken();
    if (activeToken) {
      if (needsAuthRef.current) {
        setNeedsAuth(false);
        setIsRestoringAuth(false);
        setSyncError(null);
      }
    } else if (!needsAuthRef.current && !isSyncingRef.current && !isAutoSavingRef.current) {
      setNeedsAuth(true);
    }
  }, []);

  const checkCalendarMonthAdvance = useCallback(() => {
    const currentCal = getCurrentThaiMonthLabel();
    if (getAutoMonthOverride() === currentCal) return;
    const curState = stateRef.current;
    if (
      curState.activeMonth === currentCal &&
      curState.months.includes(currentCal)
    ) {
      return;
    }
    const synced = ensureUpToCurrentCalendarMonth(curState);
    if (synced.didAutoAdvance || synced.createdMonths.length > 0) {
      setState(synced.state);
      if (synced.didAutoAdvance) {
        setAutoMonthNotice({
          currentMonth: synced.currentCalendarMonth,
          previousMonth: synced.previousActiveMonth,
          createdMonths: synced.createdMonths,
        });
      }
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        syncTokenStatusFromCache();
        checkCalendarMonthAdvance();
      }
    }, 45 * 1000);

    const handleWake = () => {
      if (document.visibilityState === 'visible') {
        syncTokenStatusFromCache();
        checkCalendarMonthAdvance();
      }
    };

    const unsubscribeStorage = subscribeTokenStorageSync(() => {
      syncTokenStatusFromCache();
    });

    document.addEventListener('visibilitychange', handleWake);
    window.addEventListener('focus', handleWake);
    window.addEventListener('online', syncTokenStatusFromCache);

    return () => {
      window.clearInterval(timer);
      unsubscribeStorage();
      document.removeEventListener('visibilitychange', handleWake);
      window.removeEventListener('focus', handleWake);
      window.removeEventListener('online', syncTokenStatusFromCache);
    };
  }, [syncTokenStatusFromCache, checkCalendarMonthAdvance]);

  // Automatic debounced save to Google Sheets when data changes
  const connectedSpreadsheetId = sheetConn?.spreadsheetId;
  const connectedSheetTab = sheetConn?.selectedSheetTitle;
  const connectedAutoSave = sheetConn?.autoSave ?? true;

  useEffect(() => {
    if (!connectedSpreadsheetId || !connectedAutoSave || needsAuth) return;
    if (isSyncing || isConfirmLoading) return;
    if (lastSyncedSnapshotRef.current === syncPayloadKey && !hasDirtyLocalEdits()) {
      return;
    }

    if (autoSaveTimerRef.current) {
      window.clearTimeout(autoSaveTimerRef.current);
    }

    const delayMs = hasDirtyLocalEdits() ? 450 : 2000;
    autoSaveTimerRef.current = window.setTimeout(() => {
      autoSaveTimerRef.current = null;
      void performAutoSaveNow();
    }, delayMs);

    return () => {
      if (autoSaveTimerRef.current) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [
    syncPayloadKey,
    connectedSpreadsheetId,
    connectedSheetTab,
    connectedAutoSave,
    needsAuth,
    isSyncing,
    isConfirmLoading,
    performAutoSaveNow,
  ]);

  // Flush pending auto-save immediately if the user switches tabs or leaves the page
  useEffect(() => {
    const flushIfPending = () => {
      if (
        document.visibilityState === 'hidden' &&
        autoSaveTimerRef.current !== null
      ) {
        window.clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
        void performAutoSaveNow();
      }
    };
    document.addEventListener('visibilitychange', flushIfPending);
    return () => {
      document.removeEventListener('visibilitychange', flushIfPending);
    };
  }, [performAutoSaveNow]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setSyncError(null);
    try {
      const result = await googleSignIn();
      setIsRestoringAuth(false);
      setUser(result.user);
      setNeedsAuth(false);

      // Reconnect saved Google Sheet preference automatically (or discover existing sheet on new device)
      const savedPref = loadSheetPref();
      if (savedPref?.spreadsheetId) {
        hasAutoReconnectedRef.current = true;
        reconnectAttemptedIdRef.current = savedPref.spreadsheetId;
        await connectToSpreadsheet(
          savedPref.spreadsheetId,
          savedPref.selectedSheetTitle,
          {
            autoRefreshOverride: savedPref.autoRefreshSec,
            pullFromSheet: !hasDirtyLocalEdits(),
            isNewFile: false,
          }
        );
      } else {
        const discovered = await findLatestBudgetSpreadsheet(result.accessToken);
        if (discovered?.id) {
          hasAutoReconnectedRef.current = true;
          reconnectAttemptedIdRef.current = discovered.id;
          await connectToSpreadsheet(discovered.id, undefined, {
            pullFromSheet: !hasDirtyLocalEdits(),
            isNewFile: false,
          });
        }
      }
    } catch (err: any) {
      setSyncError(err?.message || 'เข้าสู่ระบบ Google ไม่สำเร็จ');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    setIsRestoringAuth(false);
    setUser(null);
    setNeedsAuth(true);
    hasAutoReconnectedRef.current = false;
    reconnectAttemptedIdRef.current = null;
    setSyncBannerMsg(null);
  };

  const handlePickFromDrive = async () => {
    let token = getAccessToken();
    if (!token) {
      token = await refreshAccessTokenSilently();
    }
    if (!token) {
      setNeedsAuth(true);
      return;
    }
    openGooglePicker(
      token,
      async (file) => {
        setIsSheetsModalOpen(false);
        await connectToSpreadsheet(file.id, undefined, {
          pullFromSheet: true,
          isNewFile: true,
        });
      },
      (msg) => {
        setSyncError(msg);
      }
    );
  };

  const handleConnectById = async (spreadsheetId: string) => {
    await connectToSpreadsheet(spreadsheetId, undefined, {
      pullFromSheet: true,
      isNewFile: true,
    });
    setIsSheetsModalOpen(false);
  };

  const handleDisconnectSheet = () => {
    setSheetConn(null);
    setSavedSheetPref(null);
    hasAutoReconnectedRef.current = false;
    reconnectAttemptedIdRef.current = null;
    localStorage.removeItem(SHEET_PREF_KEY);
    setSyncBannerMsg(null);
    setSyncError(null);
    setIsSheetsModalOpen(false);
  };

  // Budget Mutation Handlers
  const handleMonthChange = (month: string) => {
    const currentCal = getCurrentThaiMonthLabel();
    if (month === currentCal) {
      setAutoMonthOverride(null);
    } else {
      setAutoMonthOverride(currentCal);
    }
    setAutoMonthNotice(null);
    setState((prev) => ({ ...prev, activeMonth: month }));
  };

  const handleRevertAutoMonth = () => {
    if (!autoMonthNotice) return;
    const currentCal = getCurrentThaiMonthLabel();
    setAutoMonthOverride(currentCal);
    const targetPrev = autoMonthNotice.previousMonth;
    setAutoMonthNotice(null);
    setState((prev) => ({
      ...prev,
      activeMonth: prev.months.includes(targetPrev)
        ? targetPrev
        : prev.activeMonth,
    }));
  };

  const handleTabChange = (tab: ActiveTab) => {
    setState((prev) => ({ ...prev, activeTab: tab }));
  };

  const handleUpdateTargetPercentages = (targetPercentages: TargetPercentages) => {
    setState((prev) => ({ ...prev, targetPercentages }));
  };

  const setBudgetWithManualSync = useCallback(
    (updater: (prev: BudgetState) => BudgetState) => {
      setState((prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        return syncManualActualRemainingWithNetChange(prev, next);
      });
    },
    []
  );

  const handleUpdateCreditCards = (
    creditCards: CreditCardConfig[],
    monthlyPaymentUpdates?: {
      cardId: CreditCardId;
      month: string;
      amount: number;
      paid?: boolean;
    }[],
    installmentScheduleAdditions?: {
      cardId: CreditCardId;
      startMonth: string;
      remainingMonths: number;
      monthlyAmount: number;
      itemName: string;
    }[],
    newLinkedExpenseRequests?: NewLinkedCardExpenseRequest[]
  ) => {
    setBudgetWithManualSync((prev) => {
      let resolvedCards = resolveCreditCards(creditCards);
      const hasMonthly =
        Array.isArray(monthlyPaymentUpdates) && monthlyPaymentUpdates.length > 0;
      const hasInstallmentAdds =
        Array.isArray(installmentScheduleAdditions) &&
        installmentScheduleAdditions.length > 0;
      const hasNewLinked =
        Array.isArray(newLinkedExpenseRequests) &&
        newLinkedExpenseRequests.length > 0;

      if (!hasMonthly && !hasInstallmentAdds && !hasNewLinked) {
        return { ...prev, creditCards: resolvedCards };
      }

      const nextExpenses = prev.expenses.map((exp) => ({
        ...exp,
        amounts: { ...exp.amounts },
        paid: { ...exp.paid },
      }));

      if (hasNewLinked && newLinkedExpenseRequests) {
        newLinkedExpenseRequests.forEach((req) => {
          const cardIdx = resolvedCards.findIndex((c) => c.id === req.cardId);
          if (cardIdx < 0) return;
          const card = resolvedCards[cardIdx];
          const cleanName = req.name.trim() || card.name;
          const cleanNote = req.note.trim() || '-';
          const cleanAmt =
            Math.round(Math.max(0, Number(req.amount) || 0) * 100) / 100;
          const targetMonth = req.month || prev.activeMonth;
          const nextId =
            nextExpenses.reduce((max, item) => Math.max(max, item.id), 0) + 1;
          const amounts: Record<string, number> = {};
          prev.months.forEach((mon) => {
            amounts[mon] = mon === targetMonth ? cleanAmt : 0;
          });
          amounts[targetMonth] = cleanAmt;
          nextExpenses.push({
            id: nextId,
            name: cleanName,
            note: cleanNote,
            category: req.category,
            amounts,
            paid: req.paid ? { [targetMonth]: true } : {},
          });
          resolvedCards = resolvedCards.map((c, idx) =>
            idx === cardIdx
              ? {
                  ...c,
                  linkedExpenseId: nextId,
                  linkedExpenseName: cleanName,
                }
              : c
          );
        });
      }

      const allTargetMonths: string[] = [];

      if (hasMonthly && monthlyPaymentUpdates) {
        monthlyPaymentUpdates.forEach((upd) => {
          const cardIdx = resolvedCards.findIndex((c) => c.id === upd.cardId);
          if (cardIdx < 0) return;
          const card = resolvedCards[cardIdx];
          const cleanAmt =
            Math.round(Math.max(0, Number(upd.amount) || 0) * 100) / 100;
          const linked = findLinkedCreditCardExpense(card, nextExpenses);
          if (upd.month) {
            allTargetMonths.push(upd.month);
          }

          if (linked) {
            linked.amounts[upd.month] = cleanAmt;
            if (typeof upd.paid === 'boolean') {
              linked.paid[upd.month] = upd.paid;
            }
          } else if (cleanAmt > 0 || upd.paid) {
            const nextId =
              nextExpenses.reduce((max, item) => Math.max(max, item.id), 0) + 1;
            const amounts: Record<string, number> = {};
            prev.months.forEach((mon) => {
              amounts[mon] = mon === upd.month ? cleanAmt : 0;
            });
            amounts[upd.month] = cleanAmt;
            nextExpenses.push({
              id: nextId,
              name: card.name,
              note: '-',
              category: 'ภาระผ่อนหนี้ (30%)',
              amounts,
              paid: { [upd.month]: Boolean(upd.paid) },
            });
            resolvedCards = resolvedCards.map((c, idx) =>
              idx === cardIdx
                ? {
                    ...c,
                    linkedExpenseId: nextId,
                    linkedExpenseName: card.name,
                  }
                : c
            );
          }
        });
      }

      if (hasInstallmentAdds && installmentScheduleAdditions) {
        installmentScheduleAdditions.forEach((add) => {
          const cardIdx = resolvedCards.findIndex((c) => c.id === add.cardId);
          if (cardIdx < 0) return;
          const card = resolvedCards[cardIdx];
          if (add.remainingMonths <= 0 || add.monthlyAmount === 0) return;

          const seq = buildFutureMonthSequence(
            prev.months,
            add.startMonth || prev.activeMonth,
            add.remainingMonths + 6
          ).slice(0, add.remainingMonths);

          let linked = findLinkedCreditCardExpense(card, nextExpenses);
          if (!linked) {
            if (add.monthlyAmount < 0) return;
            const nextId =
              nextExpenses.reduce((max, item) => Math.max(max, item.id), 0) + 1;
            const amounts: Record<string, number> = {};
            prev.months.forEach((mon) => {
              amounts[mon] = 0;
            });
            nextExpenses.push({
              id: nextId,
              name: card.name,
              note: `ผ่อน0%: ${add.itemName}`,
              category: 'ภาระผ่อนหนี้ (30%)',
              amounts,
              paid: {},
            });
            linked = nextExpenses[nextExpenses.length - 1];
            resolvedCards = resolvedCards.map((c, idx) =>
              idx === cardIdx
                ? {
                    ...c,
                    linkedExpenseId: nextId,
                    linkedExpenseName: card.name,
                  }
                : c
            );
          } else if (add.monthlyAmount > 0 && (!linked.note || linked.note === '-')) {
            linked.note = `ผ่อน0%: ${add.itemName}`;
          }

          seq.forEach((entry) => {
            if (add.monthlyAmount < 0 && linked!.paid?.[entry.month]) return;
            const prevAmt = Number(linked!.amounts[entry.month]) || 0;
            linked!.amounts[entry.month] = Math.max(
              0,
              Math.round((prevAmt + add.monthlyAmount) * 100) / 100
            );
            if (add.monthlyAmount > 0) {
              allTargetMonths.push(entry.month);
            }
          });
        });
      }

      const missingTargetMonths = allTargetMonths.filter(
        (mon) => mon && !prev.months.includes(mon)
      );
      if (missingTargetMonths.length > 0) {
        const expanded = ensureFutureMonthsInState(
          prev.months,
          prev.incomes,
          nextExpenses,
          prev.activeMonth,
          missingTargetMonths
        );
        return {
          ...prev,
          months: expanded.months,
          incomes: expanded.incomes,
          creditCards: resolvedCards,
          expenses: expanded.expenses,
        };
      }

      return {
        ...prev,
        creditCards: resolvedCards,
        expenses: nextExpenses,
      };
    });
  };

  const handleTransferFuelToBlueCard = (
    expenseId: number,
    sourceMonth?: string
  ) => {
    const activeM = state.activeMonth;
    const srcM = sourceMonth || activeM;
    const targetExp = state.expenses.find((e) => e.id === expenseId);
    if (!targetExp) return;
    const fuelAmt = Number(targetExp.amounts?.[srcM]) || 0;
    if (fuelAmt <= 0) return;

    const preview = resolveBlueCardTargetMonth(
      state.expenses,
      state.months,
      activeM
    );
    const bcName = preview.blueCardItem?.name || 'บัตรบรูการ์ด';
    const prevBcAmt =
      Number(preview.blueCardItem?.amounts?.[preview.targetMonth]) || 0;

    const previewClean = state.expenses
      .map((item) =>
        item.id !== expenseId
          ? item
          : { ...item, amounts: { ...item.amounts, [srcM]: 0 } }
      )
      .filter((item) =>
        Object.values(item.amounts || {}).some((v) => (Number(v) || 0) > 0)
      );
    const limitWarning = getBlueCardLimitWarningText(
      applyBlueCardFuelRouting(state, [activeM], fuelAmt, previewClean)
    );

    setBudgetWithManualSync((prev) => {
      const curActiveM = prev.activeMonth;
      const curSrcM = sourceMonth || curActiveM;
      const exp = prev.expenses.find((e) => e.id === expenseId);
      if (!exp) return prev;
      const amt = Number(exp.amounts?.[curSrcM]) || 0;
      if (amt <= 0) return prev;

      const cleanedExpenses = prev.expenses
        .map((item) => {
          if (item.id !== expenseId) return item;
          const nextSettled = item.settledInMonth
            ? { ...item.settledInMonth }
            : undefined;
          if (nextSettled) delete nextSettled[curSrcM];
          return {
            ...item,
            amounts: { ...item.amounts, [curSrcM]: 0 },
            settledInMonth:
              nextSettled && Object.keys(nextSettled).length > 0
                ? nextSettled
                : undefined,
          };
        })
        .filter((item) =>
          Object.values(item.amounts || {}).some((v) => (Number(v) || 0) > 0)
        );

      return applyBlueCardFuelRouting(
        prev,
        [curActiveM],
        amt,
        cleanedExpenses
      );
    });

    setSyncBannerMsg(
      (preview.isDeferredToNextMonth
        ? `ตัดยอดค่าน้ำมัน ฿${fmt(fuelAmt)} เข้า "${bcName}" เดือน ${preview.targetMonth} แล้ว (เนื่องจากเดือน ${activeM} ชำระแล้ว) · ยอดรวม ฿${fmt(prevBcAmt + fuelAmt)}`
        : `ตัดยอดค่าน้ำมัน ฿${fmt(fuelAmt)} เข้า "${bcName}" เดือน ${preview.targetMonth} แล้ว · ยอดรวม ฿${fmt(prevBcAmt + fuelAmt)}`) +
        limitWarning
    );
  };

  const handleTogglePaid = (expenseId: number, sourceMonth?: string) => {
    const m = sourceMonth || state.activeMonth;
    const targetExp = state.expenses.find((e) => e.id === expenseId);
    const wasPaid = !!(targetExp?.paid?.[m]);
    const fuelAmt = Number(targetExp?.amounts?.[m]) || 0;
    if (
      targetExp &&
      !wasPaid &&
      fuelAmt > 0 &&
      isFuelExpenseInput(
        targetExp.name,
        targetExp.category,
        targetExp.subCategory
      )
    ) {
      handleTransferFuelToBlueCard(expenseId, m);
      return;
    }

    setState((prev) => {
      const activeM = prev.activeMonth;
      const targetM = sourceMonth || activeM;
      const exp = prev.expenses.find((e) => e.id === expenseId);
      const prevPaid = !!(exp?.paid?.[targetM]);
      const nextPaid = !prevPaid;
      const amt = Number(exp?.amounts?.[targetM]) || 0;

      const resolvedCards = resolveCreditCards(prev.creditCards);
      const matchedCardId = exp
        ? findMatchingCreditCardId(resolvedCards, exp.name, exp.id)
        : null;

      const nextCards =
        exp && matchedCardId && amt > 0
          ? resolvedCards.map((card) => {
              if (card.id !== matchedCardId) return card;

              const currentInsts = sanitizeInstallments(card.installments);
              const syncedInsts = currentInsts.map((inst) => {
                if (!inst.syncedToSchedule) return inst;
                const paidMonthsList = inst.paidScheduleMonths || [];
                const instWindow = buildFutureMonthSequence(
                  prev.months,
                  inst.startMonth || targetM,
                  inst.totalMonths + 4
                )
                  .slice(0, inst.totalMonths)
                  .map((entry) => entry.month);
                const isActiveInMonth =
                  !inst.startMonth || instWindow.includes(targetM);

                if (nextPaid) {
                  if (
                    isActiveInMonth &&
                    !paidMonthsList.includes(targetM) &&
                    inst.paidMonths < inst.totalMonths
                  ) {
                    return {
                      ...inst,
                      paidMonths: Math.min(inst.totalMonths, inst.paidMonths + 1),
                      paidScheduleMonths: [...paidMonthsList, targetM],
                    };
                  }
                } else if (paidMonthsList.includes(targetM)) {
                  return {
                    ...inst,
                    paidMonths: Math.max(0, inst.paidMonths - 1),
                    paidScheduleMonths: paidMonthsList.filter(
                      (mon) => mon !== targetM
                    ),
                  };
                }
                return inst;
              });

              let nextCustomBalance = card.customBalance;
              if (card.balanceMode === 'custom') {
                const syncedInstMonthly = currentInsts
                  .filter(
                    (i) =>
                      i.paidMonths < i.totalMonths &&
                      i.deductFromLimit !== false &&
                      i.syncedToSchedule
                  )
                  .reduce((sum, i) => sum + i.monthlyAmount, 0);
                const generalAmt = Math.max(
                  0,
                  Math.round((amt - syncedInstMonthly) * 100) / 100
                );
                if (generalAmt > 0) {
                  const delta = nextPaid ? -generalAmt : generalAmt;
                  nextCustomBalance =
                    Math.round(Math.max(0, card.customBalance + delta) * 100) /
                    100;
                }
              }

              return {
                ...card,
                customBalance: nextCustomBalance,
                installments: syncedInsts,
              };
            })
          : prev.creditCards;

      return {
        ...prev,
        creditCards: nextCards,
        expenses: prev.expenses.map((item) => {
          if (item.id !== expenseId) return item;
          const nextSettled = { ...(item.settledInMonth || {}) };
          if (sourceMonth && sourceMonth !== activeM) {
            if (nextPaid) {
              nextSettled[sourceMonth] = activeM;
            } else {
              delete nextSettled[sourceMonth];
            }
          } else if (!nextPaid && nextSettled[targetM]) {
            delete nextSettled[targetM];
          }
          return {
            ...item,
            paid: { ...item.paid, [targetM]: nextPaid },
            settledInMonth:
              Object.keys(nextSettled).length > 0 ? nextSettled : undefined,
          };
        }),
      };
    });
  };

  const handleUpdateBaseIncome = (
    salary: number,
    salary29: number,
    side: number
  ) => {
    setBudgetWithManualSync((prev) => {
      const m = prev.activeMonth;
      const existing = prev.incomes[m] || {
        salary: 0,
        salary29: 0,
        side: 0,
        extras: [],
        socialSecurity: 0,
        providentFund: 0,
      };
      return {
        ...prev,
        incomes: {
          ...prev.incomes,
          [m]: { ...existing, salary, salary29, side },
        },
      };
    });
  };

  const handleTogglePayrollReceived = (
    round: '14' | '29',
    received: boolean | null
  ) => {
    setState((prev) => {
      const m = prev.activeMonth;
      const existing = prev.incomes[m] || {
        salary: 0,
        salary29: 0,
        side: 0,
        extras: [],
        socialSecurity: 0,
        providentFund: 0,
      };
      const nextEntry = { ...existing };
      if (round === '14') {
        if (received === null) {
          delete nextEntry.salary14Received;
        } else {
          nextEntry.salary14Received = received;
        }
      } else {
        if (received === null) {
          delete nextEntry.salary29Received;
        } else {
          nextEntry.salary29Received = received;
        }
      }
      return {
        ...prev,
        incomes: {
          ...prev.incomes,
          [m]: nextEntry,
        },
      };
    });
  };

  const handleUpdateManualActualRemaining = (amount: number | null) => {
    setState((prev) => {
      const m = prev.activeMonth;
      const existing = prev.incomes[m] || {
        salary: 0,
        salary29: 0,
        side: 0,
        extras: [],
        socialSecurity: 0,
        providentFund: 0,
      };
      const cleanVal =
        typeof amount === 'number' && Number.isFinite(amount)
          ? Math.round(amount * 100) / 100
          : null;
      return {
        ...prev,
        incomes: {
          ...prev.incomes,
          [m]: { ...existing, manualActualRemaining: cleanVal },
        },
      };
    });
  };

  const handleUpdatePayrollDeductions = (
    socialSecurity: number,
    providentFund: number,
    applyFutureMonths: boolean
  ) => {
    const cleanSso = Math.max(0, Number(socialSecurity) || 0);
    const cleanPvd = Math.max(0, Number(providentFund) || 0);
    setBudgetWithManualSync((prev) => {
      const m = prev.activeMonth;
      const startIdx = prev.months.indexOf(m);
      const nextIncomes = { ...prev.incomes };
      const targetMonths =
        applyFutureMonths && startIdx >= 0
          ? prev.months.slice(startIdx)
          : [m];

      targetMonths.forEach((mon) => {
        const existing = nextIncomes[mon] || {
          salary: 0,
          salary29: 0,
          side: 0,
          extras: [],
          socialSecurity: 0,
          providentFund: 0,
        };
        nextIncomes[mon] = {
          ...existing,
          socialSecurity: cleanSso,
          providentFund: cleanPvd,
        };
      });

      return {
        ...prev,
        incomes: nextIncomes,
      };
    });
  };

  const handleDeleteExtraIncome = (index: number) => {
    setBudgetWithManualSync((prev) => {
      const m = prev.activeMonth;
      const existing = prev.incomes[m];
      if (!existing) return prev;
      const nextExtras = [...existing.extras];
      nextExtras.splice(index, 1);
      return {
        ...prev,
        incomes: {
          ...prev.incomes,
          [m]: { ...existing, extras: nextExtras },
        },
      };
    });
  };

  const applyBlueCardFuelRouting = (
    prev: BudgetState,
    baseMonthsToCharge: string[],
    amountPerMonth: number,
    baseExpenses: BudgetState['expenses']
  ): BudgetState => {
    const nextMonths = [...prev.months];
    const nextIncomes = { ...prev.incomes };
    const nextExpenses = baseExpenses.map((exp) => ({
      ...exp,
      amounts: { ...exp.amounts },
      paid: { ...exp.paid },
    }));

    let bcIdx = nextExpenses.findIndex((exp) =>
      isBlueCardExpenseName(exp.name)
    );
    if (bcIdx < 0) {
      const nextId =
        nextExpenses.reduce((max, item) => Math.max(max, item.id), 0) + 1;
      const amounts: Record<string, number> = {};
      nextMonths.forEach((mon) => {
        amounts[mon] = 0;
      });
      nextExpenses.push({
        id: nextId,
        name: 'บัตรบรูการ์ด',
        note: 'วันที่ 10-25',
        category: 'ภาระผ่อนหนี้ (30%)',
        amounts,
        paid: {},
      });
      bcIdx = nextExpenses.length - 1;
    }

    const ensureMonthExists = (targetMon: string) => {
      if (nextMonths.includes(targetMon)) return;
      const seq = buildFutureMonthSequence(
        nextMonths,
        nextMonths[nextMonths.length - 1] || prev.activeMonth,
        12
      );
      const targetPos = seq.findIndex((item) => item.month === targetMon);
      const toCreate =
        targetPos >= 0
          ? seq.slice(1, targetPos + 1).map((item) => item.month)
          : [targetMon];

      toCreate.forEach((newMon) => {
        if (nextMonths.includes(newMon)) return;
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
          const hasPre = Object.prototype.hasOwnProperty.call(
            exp.amounts,
            newMon
          );
          const endedAtPrev =
            !!exp.recurringEndMonth && exp.recurringEndMonth === lastMon;
          const nextAmt = hasPre
            ? Number(exp.amounts[newMon]) || 0
            : endedAtPrev
            ? 0
            : Number(exp.amounts[lastMon]) || 0;
          exp.amounts[newMon] = nextAmt;
          exp.paid[newMon] = hasPre ? Boolean(exp.paid?.[newMon]) : false;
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
      });
    };

    let totalFuelAdded = 0;
    baseMonthsToCharge.forEach((baseMon) => {
      const { targetMonth } = resolveBlueCardTargetMonth(
        nextExpenses,
        nextMonths,
        baseMon
      );
      ensureMonthExists(targetMonth);
      const bc = nextExpenses[bcIdx];
      const prevAmt = Number(bc.amounts[targetMonth]) || 0;
      bc.amounts[targetMonth] =
        Math.round((prevAmt + amountPerMonth) * 100) / 100;
      bc.note = appendBlueCardFuelNote(bc.note, targetMonth, amountPerMonth);
      totalFuelAdded += amountPerMonth;
    });

    const nextCreditCards = resolveCreditCards(prev.creditCards).map((card) =>
      card.id === 'bluecard' && card.balanceMode === 'custom' && totalFuelAdded > 0
        ? {
            ...card,
            customBalance:
              Math.round((card.customBalance + totalFuelAdded) * 100) / 100,
          }
        : card
    );

    return {
      ...prev,
      months: nextMonths,
      incomes: nextIncomes,
      expenses: nextExpenses,
      creditCards: nextCreditCards,
    };
  };

  const handleEditExpense = (data: {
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
  }) => {
    if (data.transferToBlueCard) {
      const baseMon = data.applyFutureMonths
        ? data.recurringStartMonth || state.activeMonth
        : state.activeMonth;
      const srcMonth = data.targetMonth || state.activeMonth;
      const preview = resolveBlueCardTargetMonth(
        state.expenses,
        state.months,
        baseMon
      );
      const bcName = preview.blueCardItem?.name || 'บัตรบรูการ์ด';
      const prevBcAmt = Number(preview.blueCardItem?.amounts?.[preview.targetMonth]) || 0;

      const previewSeq = buildFutureMonthSequence(
        state.months,
        data.applyFutureMonths
          ? data.recurringStartMonth || state.activeMonth
          : srcMonth,
        Math.max(36, (data.recurringMonths || 12) + 6)
      );
      const previewEndIdx = data.recurringEndMonth
        ? previewSeq.findIndex((item) => item.month === data.recurringEndMonth)
        : -1;
      const previewMonths = data.applyFutureMonths
        ? previewEndIdx >= 0
          ? previewSeq.slice(0, previewEndIdx + 1).map((i) => i.month)
          : previewSeq.filter((i) => i.isExisting).map((i) => i.month)
        : [srcMonth];
      const previewClean = state.expenses
        .map((exp) => {
          if (exp.id !== data.id) return exp;
          const nextAmounts = { ...exp.amounts };
          previewMonths.forEach((mon) => {
            nextAmounts[mon] = 0;
          });
          return { ...exp, amounts: nextAmounts };
        })
        .filter((exp) =>
          Object.values(exp.amounts || {}).some((v) => (Number(v) || 0) > 0)
        );
      const limitWarning = getBlueCardLimitWarningText(
        applyBlueCardFuelRouting(
          state,
          data.applyFutureMonths ? previewMonths : [state.activeMonth],
          data.amount,
          previewClean
        )
      );

      setBudgetWithManualSync((prev) => {
        const activeM = prev.activeMonth;
        const curSrcM = data.targetMonth || activeM;
        const startMonth = data.recurringStartMonth || activeM;
        const futureSeq = buildFutureMonthSequence(
          prev.months,
          startMonth,
          Math.max(36, (data.recurringMonths || 12) + 6)
        );
        const endIdxInSeq = data.recurringEndMonth
          ? futureSeq.findIndex((item) => item.month === data.recurringEndMonth)
          : -1;

        const monthsToZero = data.applyFutureMonths
          ? endIdxInSeq >= 0
            ? futureSeq.slice(0, endIdxInSeq + 1).map((i) => i.month)
            : futureSeq
                .filter((i) => i.isExisting)
                .map((i) => i.month)
          : [curSrcM];
        const targetChargeMonths = data.applyFutureMonths
          ? monthsToZero
          : [activeM];

        const cleanedExpenses = prev.expenses
          .map((exp) => {
            if (exp.id !== data.id) return exp;
            const nextAmounts = { ...exp.amounts };
            monthsToZero.forEach((mon) => {
              nextAmounts[mon] = 0;
            });
            return { ...exp, amounts: nextAmounts };
          })
          .filter((exp) =>
            Object.values(exp.amounts || {}).some((v) => (Number(v) || 0) > 0)
          );

        return applyBlueCardFuelRouting(
          prev,
          targetChargeMonths,
          data.amount,
          cleanedExpenses
        );
      });

      setSyncBannerMsg(
        (preview.isDeferredToNextMonth
          ? `ตัดยอดค่าน้ำมัน ฿${fmt(data.amount)} เข้า "${bcName}" เดือน ${preview.targetMonth} แล้ว (เนื่องจากเดือน ${baseMon} ชำระแล้ว) · ยอดรวม ฿${fmt(prevBcAmt + data.amount)}`
          : `ตัดยอดค่าน้ำมัน ฿${fmt(data.amount)} เข้า "${bcName}" เดือน ${preview.targetMonth} แล้ว · ยอดรวม ฿${fmt(prevBcAmt + data.amount)}`) +
          limitWarning
      );
      return;
    }

    setBudgetWithManualSync((prev) => {
      const m = prev.activeMonth;
      const editMon = data.targetMonth || m;
      const startMonth = data.recurringStartMonth || editMon;
      const activeIdx = prev.months.indexOf(editMon);
      const startIdxInPrev = prev.months.indexOf(startMonth);
      const rangeStartIdx =
        activeIdx >= 0 && startIdxInPrev >= 0
          ? Math.min(activeIdx, startIdxInPrev)
          : activeIdx >= 0
          ? activeIdx
          : 0;

      const futureSeq = buildFutureMonthSequence(
        prev.months,
        startMonth,
        Math.max(36, (data.recurringMonths || 12) + 6)
      );
      const endIdxInSeq = data.recurringEndMonth
        ? futureSeq.findIndex((item) => item.month === data.recurringEndMonth)
        : -1;

      const updatedExpenses = prev.expenses.map((exp) => {
        if (exp.id !== data.id) return exp;
        const nextAmounts = { ...exp.amounts };
        if (data.applyFutureMonths) {
          prev.months.forEach((mon, idx) => {
            if (idx >= rangeStartIdx) {
              const seqIdx = futureSeq.findIndex((item) => item.month === mon);
              if (seqIdx < 0) {
                nextAmounts[mon] = 0;
              } else if (!data.recurringEndMonth) {
                nextAmounts[mon] = data.amount;
              } else {
                nextAmounts[mon] =
                  endIdxInSeq >= 0 && seqIdx <= endIdxInSeq ? data.amount : 0;
              }
            }
          });
          if (data.recurringEndMonth && endIdxInSeq >= 0) {
            futureSeq.forEach((item, idx) => {
              if (!item.isExisting) {
                nextAmounts[item.month] = idx <= endIdxInSeq ? data.amount : 0;
              }
            });
          }
        } else {
          nextAmounts[editMon] = data.amount;
        }
        const nextSettled = { ...(exp.settledInMonth || {}) };
        if (data.targetMonth && data.targetMonth !== m) {
          if (data.paid) {
            nextSettled[editMon] = m;
          } else {
            delete nextSettled[editMon];
          }
        } else if (!data.paid && nextSettled[editMon]) {
          delete nextSettled[editMon];
        }
        const nextDates = { ...(exp.dates || {}) };
        const cleanDate =
          data.expenseDate && isValidIsoDate(data.expenseDate)
            ? data.expenseDate
            : undefined;
        if (data.applyFutureMonths) {
          const dayFromDate = cleanDate ? Number(cleanDate.slice(8, 10)) : NaN;
          prev.months.forEach((mon, idx) => {
            if (idx >= rangeStartIdx && (nextAmounts[mon] || 0) > 0) {
              if (mon === editMon) {
                if (cleanDate) nextDates[mon] = cleanDate;
                else delete nextDates[mon];
              } else if (cleanDate && Number.isFinite(dayFromDate)) {
                nextDates[mon] =
                  buildIsoDateForMonth(mon, dayFromDate) || cleanDate;
              }
            }
          });
          if (data.recurringEndMonth && endIdxInSeq >= 0) {
            futureSeq.forEach((item, idx) => {
              if (
                !item.isExisting &&
                idx <= endIdxInSeq &&
                cleanDate &&
                Number.isFinite(dayFromDate)
              ) {
                nextDates[item.month] =
                  buildIsoDateForMonth(item.month, dayFromDate) || cleanDate;
              }
            });
          }
        } else if (cleanDate) {
          nextDates[editMon] = cleanDate;
        } else {
          delete nextDates[editMon];
        }
        return {
          ...exp,
          name: data.name,
          note: data.note,
          category: data.category,
          subCategory:
            data.category === 'ค่าใช้จ่ายจำเป็น (40%)'
              ? data.subCategory
              : undefined,
          amounts: nextAmounts,
          paid: { ...exp.paid, [editMon]: data.paid },
          dates: Object.keys(nextDates).length > 0 ? nextDates : undefined,
          settledInMonth:
            Object.keys(nextSettled).length > 0 ? nextSettled : undefined,
          recurringEndMonth: data.applyFutureMonths
            ? data.recurringEndMonth || undefined
            : exp.recurringEndMonth,
        };
      });

      if (data.applyFutureMonths && data.recurringEndMonth && endIdxInSeq >= 0) {
        const required = futureSeq.slice(0, endIdxInSeq + 1).map((i) => i.month);
        const expanded = ensureFutureMonthsInState(
          prev.months,
          prev.incomes,
          updatedExpenses,
          prev.activeMonth,
          required
        );
        return {
          ...prev,
          months: expanded.months,
          incomes: expanded.incomes,
          expenses: expanded.expenses,
        };
      }

      return {
        ...prev,
        expenses: updatedExpenses,
      };
    });
  };

  const handleQuickUpdateExpenseAmount = (
    expenseId: number,
    amount: number,
    sourceMonth?: string
  ) => {
    const cleanAmt = Math.max(0, Math.round((Number(amount) || 0) * 100) / 100);
    setBudgetWithManualSync((prev) => {
      const m = sourceMonth || prev.activeMonth;
      const updatedExpenses = prev.expenses.map((exp) =>
        exp.id === expenseId
          ? {
              ...exp,
              amounts: {
                ...exp.amounts,
                [m]: cleanAmt,
              },
            }
          : exp
      );
      return {
        ...prev,
        expenses: updatedExpenses,
      };
    });
  };

  const handleQuickUpdateExpenseDate = (
    expenseId: number,
    nextDate: string | null,
    sourceMonth?: string
  ) => {
    const cleanDate =
      nextDate && isValidIsoDate(nextDate) ? nextDate : null;
    setBudgetWithManualSync((prev) => {
      const m = sourceMonth || prev.activeMonth;
      const updatedExpenses = prev.expenses.map((exp) => {
        if (exp.id !== expenseId) return exp;
        const nextDates = { ...(exp.dates || {}) };
        if (cleanDate) {
          nextDates[m] = cleanDate;
        } else {
          delete nextDates[m];
        }
        return {
          ...exp,
          dates: Object.keys(nextDates).length > 0 ? nextDates : undefined,
        };
      });
      return {
        ...prev,
        expenses: updatedExpenses,
      };
    });
  };

  const handleRenameExpenses = (expenseIds: number[], newName: string) => {
    const cleanName = newName.normalize('NFC').trim();
    if (!cleanName || !Array.isArray(expenseIds) || expenseIds.length === 0) {
      return;
    }
    const idSet = new Set(expenseIds);
    setBudgetWithManualSync((prev) => {
      const updatedExpenses = prev.expenses.map((exp) =>
        idSet.has(exp.id) ? { ...exp, name: cleanName } : exp
      );
      const resolvedCards = resolveCreditCards(prev.creditCards);
      const nextCards = resolvedCards.map((card) =>
        typeof card.linkedExpenseId === 'number' &&
        idSet.has(card.linkedExpenseId)
          ? { ...card, linkedExpenseName: cleanName }
          : card
      );
      return {
        ...prev,
        creditCards: nextCards,
        expenses: updatedExpenses,
      };
    });
    setSyncBannerMsg(`เปลี่ยนชื่อรายการเป็น "${cleanName}" เรียบร้อยแล้ว`);
  };

  const handleEditExtraIncome = (index: number, name: string, amount: number) => {
    setBudgetWithManualSync((prev) => {
      const m = prev.activeMonth;
      const existing = prev.incomes[m];
      if (!existing) return prev;
      const nextExtras = [...existing.extras];
      if (!nextExtras[index]) return prev;
      nextExtras[index] = { name, amount };
      return {
        ...prev,
        incomes: {
          ...prev.incomes,
          [m]: { ...existing, extras: nextExtras },
        },
      };
    });
  };

  const handleAddExpense = (data: {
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
  }) => {
    if (data.chargeToBlueCard) {
      const baseMon = data.recurring
        ? data.recurringStartMonth || state.activeMonth
        : data.targetMonth || state.activeMonth;
      const preview = resolveBlueCardTargetMonth(
        state.expenses,
        state.months,
        baseMon
      );
      const bcName = preview.blueCardItem?.name || 'บัตรบรูการ์ด';
      const prevBcAmt = Number(preview.blueCardItem?.amounts?.[preview.targetMonth]) || 0;

      const previewSeq = buildFutureMonthSequence(
        state.months,
        baseMon,
        Math.max(36, (data.recurringMonths || 12) + 6)
      );
      const previewEndIdx = data.recurringEndMonth
        ? previewSeq.findIndex((item) => item.month === data.recurringEndMonth)
        : -1;
      const previewMonths = data.recurring
        ? previewEndIdx >= 0
          ? previewSeq.slice(0, previewEndIdx + 1).map((i) => i.month)
          : previewSeq.filter((i) => i.isExisting).map((i) => i.month)
        : [baseMon];
      const limitWarning = getBlueCardLimitWarningText(
        applyBlueCardFuelRouting(state, previewMonths, data.amount, state.expenses)
      );

      setBudgetWithManualSync((prev) => {
        const startMonth = data.recurring
          ? data.recurringStartMonth || prev.activeMonth
          : data.targetMonth || prev.activeMonth;
        const futureSeq = buildFutureMonthSequence(
          prev.months,
          startMonth,
          Math.max(36, (data.recurringMonths || 12) + 6)
        );
        const endIdxInSeq = data.recurringEndMonth
          ? futureSeq.findIndex((item) => item.month === data.recurringEndMonth)
          : -1;

        const targetChargeMonths = data.recurring
          ? endIdxInSeq >= 0
            ? futureSeq.slice(0, endIdxInSeq + 1).map((i) => i.month)
            : futureSeq
                .filter((i) => i.isExisting)
                .map((i) => i.month)
          : [startMonth];

        return applyBlueCardFuelRouting(
          prev,
          targetChargeMonths,
          data.amount,
          prev.expenses
        );
      });

      setSyncBannerMsg(
        (preview.isDeferredToNextMonth
          ? `ตัดยอดค่าน้ำมัน ฿${fmt(data.amount)} เข้า "${bcName}" เดือน ${preview.targetMonth} แล้ว (เนื่องจากเดือน ${baseMon} ชำระแล้ว) · ยอดรวม ฿${fmt(prevBcAmt + data.amount)}`
          : `ตัดยอดค่าน้ำมัน ฿${fmt(data.amount)} เข้า "${bcName}" เดือน ${preview.targetMonth} แล้ว · ยอดรวม ฿${fmt(prevBcAmt + data.amount)}`) +
          limitWarning
      );
      return;
    }

    setBudgetWithManualSync((prev) => {
      const singleTargetMon = data.targetMonth || prev.activeMonth;
      const startMonth = data.recurring
        ? data.recurringStartMonth || prev.activeMonth
        : singleTargetMon;
      const futureSeq = buildFutureMonthSequence(
        prev.months,
        startMonth,
        Math.max(36, (data.recurringMonths || 12) + 6)
      );
      const endIdxInSeq = data.recurringEndMonth
        ? futureSeq.findIndex((item) => item.month === data.recurringEndMonth)
        : -1;

      const amounts: Record<string, number> = {};
      prev.months.forEach((mon) => {
        if (!data.recurring) {
          amounts[mon] = mon === singleTargetMon ? data.amount : 0;
          return;
        }
        const seqIdx = futureSeq.findIndex((item) => item.month === mon);
        if (seqIdx < 0) {
          amounts[mon] = 0;
        } else if (!data.recurringEndMonth) {
          amounts[mon] = data.amount;
        } else {
          amounts[mon] =
            endIdxInSeq >= 0 && seqIdx <= endIdxInSeq ? data.amount : 0;
        }
      });

      if (!data.recurring) {
        amounts[singleTargetMon] = data.amount;
      } else if (data.recurringEndMonth && endIdxInSeq >= 0) {
        futureSeq.forEach((item, idx) => {
          if (!item.isExisting) {
            amounts[item.month] = idx <= endIdxInSeq ? data.amount : 0;
          }
        });
      }

      const nextId =
        prev.expenses.reduce((max, item) => Math.max(max, item.id), 0) + 1;

      const cleanDate =
        data.expenseDate && isValidIsoDate(data.expenseDate)
          ? data.expenseDate
          : undefined;
      const datesMap: Record<string, string> = {};
      if (cleanDate) {
        if (!data.recurring) {
          datesMap[singleTargetMon] = cleanDate;
        } else {
          const dayNum = Number(cleanDate.slice(8, 10));
          Object.entries(amounts).forEach(([mon, amt]) => {
            if ((Number(amt) || 0) > 0) {
              datesMap[mon] =
                mon === startMonth
                  ? cleanDate
                  : (Number.isFinite(dayNum) &&
                      buildIsoDateForMonth(mon, dayNum)) ||
                    cleanDate;
            }
          });
        }
      }

      const nextExpenses = [
        ...prev.expenses,
        {
          id: nextId,
          name: data.name,
          note: data.note,
          category: data.category,
          subCategory:
            data.category === 'ค่าใช้จ่ายจำเป็น (40%)'
              ? data.subCategory
              : undefined,
          amounts,
          paid: { [startMonth]: data.paid },
          ...(Object.keys(datesMap).length > 0 ? { dates: datesMap } : {}),
          recurringEndMonth:
            data.recurring && data.recurringEndMonth
              ? data.recurringEndMonth
              : undefined,
        },
      ];

      if (!data.recurring && !prev.months.includes(singleTargetMon)) {
        const expanded = ensureFutureMonthsInState(
          prev.months,
          prev.incomes,
          nextExpenses,
          prev.activeMonth,
          [singleTargetMon]
        );
        return {
          ...prev,
          months: expanded.months,
          incomes: expanded.incomes,
          expenses: expanded.expenses,
        };
      }

      if (data.recurring && data.recurringEndMonth && endIdxInSeq >= 0) {
        const required = futureSeq.slice(0, endIdxInSeq + 1).map((i) => i.month);
        const expanded = ensureFutureMonthsInState(
          prev.months,
          prev.incomes,
          nextExpenses,
          prev.activeMonth,
          required
        );
        return {
          ...prev,
          months: expanded.months,
          incomes: expanded.incomes,
          expenses: expanded.expenses,
        };
      }

      return {
        ...prev,
        expenses: nextExpenses,
      };
    });
  };

  const handleAddIncome = (data: {
    name: string;
    amount: number;
    type: 'extra' | 'side' | 'salary' | 'salary29';
  }) => {
    setBudgetWithManualSync((prev) => {
      const m = prev.activeMonth;
      const existing = prev.incomes[m] || {
        salary: 0,
        salary29: 0,
        side: 0,
        extras: [],
      };
      const updated = { ...existing, extras: [...(existing.extras || [])] };

      if (data.type === 'salary') {
        updated.salary = data.amount;
      } else if (data.type === 'salary29') {
        updated.salary29 = data.amount;
      } else if (data.type === 'side') {
        updated.side = (Number(updated.side) || 0) + data.amount;
      } else {
        updated.extras.push({ name: data.name, amount: data.amount });
      }

      return {
        ...prev,
        incomes: { ...prev.incomes, [m]: updated },
      };
    });
  };

  const handleAddMonth = (newMonth: string, copyPrev: boolean) => {
    setState((prev) => {
      const prevMonth = prev.months[prev.months.length - 1];
      const prevInc = prev.incomes[prevMonth] || {
        salary: 21000,
        salary29: 0,
        side: 0,
        extras: [],
        socialSecurity: 0,
        providentFund: 0,
      };

      const nextExpenses = prev.expenses.map((exp) => {
        const hasPreScheduled = Object.prototype.hasOwnProperty.call(
          exp.amounts,
          newMonth
        );
        const endedAtPrev =
          !!exp.recurringEndMonth && exp.recurringEndMonth === prevMonth;
        const nextAmt = hasPreScheduled
          ? Number(exp.amounts[newMonth]) || 0
          : endedAtPrev
          ? 0
          : copyPrev
          ? Number(exp.amounts[prevMonth]) || 0
          : 0;

        return {
          ...exp,
          amounts: {
            ...exp.amounts,
            [newMonth]: nextAmt,
          },
          paid: {
            ...exp.paid,
            [newMonth]: hasPreScheduled ? Boolean(exp.paid?.[newMonth]) : false,
          },
        };
      });

      return {
        ...prev,
        months: [...prev.months, newMonth],
        activeMonth: newMonth,
        incomes: {
          ...prev.incomes,
          [newMonth]: {
            salary: copyPrev ? Number(prevInc.salary) || 0 : 0,
            salary29: copyPrev ? Number(prevInc.salary29) || 0 : 0,
            side: 0,
            extras: [],
            socialSecurity: copyPrev ? Number(prevInc.socialSecurity) || 0 : 0,
            providentFund: copyPrev ? Number(prevInc.providentFund) || 0 : 0,
          },
        },
        expenses: nextExpenses,
      };
    });
  };

  // Confirmation Execution
  const executeConfirmedAction = async () => {
    if (!confirmAction) return;

    if (confirmAction.type === 'reset') {
      setState(JSON.parse(JSON.stringify(DEFAULT_BUDGET_STATE)));
      setConfirmAction(null);
      return;
    }

    if (confirmAction.type === 'delete-expense') {
      const { id, sourceMonth } = confirmAction;
      setBudgetWithManualSync((prev) => {
        const m = sourceMonth || prev.activeMonth;
        const target = prev.expenses.find((exp) => exp.id === id);
        const nextExpenses = prev.expenses
          .map((exp) => {
            if (exp.id !== id) return exp;
            const nextSettled = exp.settledInMonth
              ? { ...exp.settledInMonth }
              : undefined;
            if (nextSettled) delete nextSettled[m];
            return {
              ...exp,
              amounts: { ...exp.amounts, [m]: 0 },
              settledInMonth:
                nextSettled && Object.keys(nextSettled).length > 0
                  ? nextSettled
                  : undefined,
            };
          })
          .filter((exp) =>
            Object.values(exp.amounts || {}).some((v) => (Number(v) || 0) > 0)
          );

        const stillExists = nextExpenses.some((exp) => exp.id === id);
        let nextCreditCards = prev.creditCards;
        if (!stillExists && target) {
          const resolvedCards = resolveCreditCards(prev.creditCards);
          const matchedCardId = findMatchingCreditCardId(
            resolvedCards,
            target.name,
            target.id
          );
          if (matchedCardId) {
            nextCreditCards = resolvedCards.map((card) =>
              card.id === matchedCardId
                ? {
                    ...card,
                    linkedExpenseId:
                      card.linkedExpenseId === id
                        ? undefined
                        : card.linkedExpenseId,
                    linkedExpenseName:
                      card.linkedExpenseId === id
                        ? undefined
                        : card.linkedExpenseName,
                    installments: sanitizeInstallments(card.installments).map(
                      (inst) => ({ ...inst, syncedToSchedule: false })
                    ),
                  }
                : card
            );
          }
        }

        return {
          ...prev,
          creditCards: nextCreditCards,
          expenses: nextExpenses,
        };
      });
      setConfirmAction(null);
      return;
    }

    if (confirmAction.type === 'create-sheet') {
      let token = getAccessToken();
      if (!token) {
        token = await refreshAccessTokenSilently();
      }
      if (!token) {
        setNeedsAuth(true);
        setConfirmAction(null);
        return;
      }
      setIsConfirmLoading(true);
      setSyncError(null);
      const executeCreate = async (activeToken: string) => {
        const meta = await createBudgetTemplateSpreadsheet(activeToken, state);
        reconnectAttemptedIdRef.current = meta.spreadsheetId;
        void tagSpreadsheetAsBudgetApp(activeToken, meta.spreadsheetId);
        const nowTime = formatSyncTimestamp();
        lastSyncedSnapshotRef.current = syncPayloadKeyRef.current;
        setDirtyLocalEdits(false);
        setHasPendingSync(false);
        setSheetConn({
          spreadsheetId: meta.spreadsheetId,
          spreadsheetTitle: meta.title,
          spreadsheetUrl: meta.spreadsheetUrl,
          sheets: meta.sheets,
          selectedSheetTitle: meta.sheets[0]?.title || 'รายจ่าย-40-30-20-10',
          detectedFormat: 'matrix',
          lastSyncedAt: nowTime,
          autoRefreshSec: 0,
          autoSave: true,
        });
        setSyncBannerMsg(
          `สร้าง Google Sheet "${meta.title}" และบันทึกข้อมูลเข้าไฟล์เรียบร้อยแล้ว (เปิดบันทึกอัตโนมัติไว้ให้)`
        );
        setIsSheetsModalOpen(false);
        setConfirmAction(null);
      };
      try {
        await executeCreate(token);
      } catch (err: any) {
        if (err instanceof AuthExpiredError) {
          clearCachedToken();
          const renewed = await refreshAccessTokenSilently();
          if (renewed) {
            try {
              await executeCreate(renewed);
              return;
            } catch (retryErr: any) {
              if (retryErr instanceof AuthExpiredError) {
                clearCachedToken();
                setNeedsAuth(true);
              }
              setSyncError(
                retryErr?.message || 'สร้างไฟล์ Google Sheets ไม่สำเร็จ'
              );
              setConfirmAction(null);
              return;
            }
          }
          setNeedsAuth(true);
        }
        setSyncError(err?.message || 'สร้างไฟล์ Google Sheets ไม่สำเร็จ');
        setConfirmAction(null);
      } finally {
        setIsConfirmLoading(false);
      }
      return;
    }

    if (confirmAction.type === 'push-to-sheet') {
      if (!sheetConn) {
        setConfirmAction(null);
        return;
      }
      let token = getAccessToken();
      if (!token) {
        token = await refreshAccessTokenSilently();
      }
      if (!token) {
        setNeedsAuth(true);
        setConfirmAction(null);
        return;
      }
      setIsConfirmLoading(true);
      setSyncError(null);
      const executePush = async (activeToken: string) => {
        const updatedSheets = await writeBudgetStateToTabs(
          activeToken,
          sheetConn.spreadsheetId,
          sheetConn.selectedSheetTitle,
          state,
          true,
          sheetConn.sheets.map((s) => s.title)
        );

        lastSyncedSnapshotRef.current = syncPayloadKeyRef.current;
        setDirtyLocalEdits(false);
        setHasPendingSync(false);
        const nowTime = formatSyncTimestamp();
        setSheetConn((prev) =>
          prev
            ? {
                ...prev,
                sheets: updatedSheets || prev.sheets,
                lastSyncedAt: nowTime,
              }
            : prev
        );
        setSyncBannerMsg(
          `บันทึกข้อมูลเข้า Google Sheet "${sheetConn.spreadsheetTitle}" (${sheetConn.selectedSheetTitle}) เรียบร้อยแล้ว`
        );
        setConfirmAction(null);
      };
      try {
        await executePush(token);
      } catch (err: any) {
        if (err instanceof AuthExpiredError) {
          clearCachedToken();
          const renewed = await refreshAccessTokenSilently();
          if (renewed) {
            try {
              await executePush(renewed);
              return;
            } catch (retryErr: any) {
              if (retryErr instanceof AuthExpiredError) {
                clearCachedToken();
                setNeedsAuth(true);
              }
              setSyncError(
                retryErr?.message || 'บันทึกข้อมูลเข้า Google Sheets ไม่สำเร็จ'
              );
              setConfirmAction(null);
              return;
            }
          }
          setNeedsAuth(true);
        }
        setSyncError(err?.message || 'บันทึกข้อมูลเข้า Google Sheets ไม่สำเร็จ');
        setConfirmAction(null);
      } finally {
        setIsConfirmLoading(false);
      }
    }
  };

  const confirmDialogProps = (() => {
    if (!confirmAction) return null;
    if (confirmAction.type === 'reset') {
      return {
        title: 'คืนค่าข้อมูลเริ่มต้น',
        message:
          'ต้องการคืนค่าข้อมูลรายรับ-รายจ่ายทั้งหมดในแดชบอร์ดกลับไปเป็นค่าตั้งต้นใช่หรือไม่?',
        confirmLabel: 'คืนค่าเริ่มต้น',
        variant: 'danger' as const,
      };
    }
    if (confirmAction.type === 'delete-expense') {
      const targetMon = confirmAction.sourceMonth || state.activeMonth;
      const isCarry =
        confirmAction.sourceMonth &&
        confirmAction.sourceMonth !== state.activeMonth;
      return {
        title: isCarry ? 'ลบรายการค้างจ่าย' : 'ลบรายการค่าใช้จ่าย',
        message: isCarry
          ? `ต้องการลบรายการค้างจ่าย "${confirmAction.name}" (จากเดือน ${targetMon}) ใช่หรือไม่?`
          : `ต้องการลบรายการ "${confirmAction.name}" ออกจากเดือน ${targetMon} ใช่หรือไม่?`,
        confirmLabel: 'ลบรายการ',
        variant: 'danger' as const,
      };
    }
    if (confirmAction.type === 'create-sheet') {
      return {
        title: 'สร้าง Google Sheet ใหม่และบันทึกข้อมูล',
        message:
          'ระบบจะสร้างสเปรดชีตใหม่ชื่อ "แผนการเงิน 40-30-20-10 (ซิงก์อัตโนมัติ)" ใน Google Drive ของคุณ พร้อมบันทึกข้อมูลทั้งหมดจากแอปลงในแผ่นงาน',
        details: [
          'แผ่นงาน 1: รายจ่าย-40-30-20-10',
          'แผ่นงาน 2: รายรับประจำเดือน (เงินเดือน 2 รอบ, ปกส., กองทุนสำรองฯ)',
          'แผ่นงาน 3: สถานะชำระ',
          'แผ่นงาน 4: บัตรเครดิตและรายการผ่อน 0%',
          'แผ่นงาน 5: ตั้งค่าระบบ (สูตรเป้าหมายและเดือนสิ้นสุดผ่อน)',
        ],
        confirmLabel: 'ยืนยันสร้างและบันทึกเข้า Sheet',
        variant: 'primary' as const,
      };
    }
    return {
      title: 'ยืนยันการบันทึกข้อมูลเข้า Google Sheets',
      message: `ระบบจะบันทึกข้อมูลรายรับ-รายจ่ายล่าสุดทั้งหมดจากแอปลงในสเปรดชีต "${sheetConn?.spreadsheetTitle}"`,
      details: [
        `แท็บรายจ่ายหลัก: ${sheetConn?.selectedSheetTitle}`,
        'แท็บข้อมูลประกอบ: รายรับประจำเดือน, สถานะชำระ, บัตรเครดิต, ตั้งค่าระบบ',
        `จำนวนข้อมูล: ${state.expenses.length} รายการ (${state.months.length} เดือน)`,
      ],
      confirmLabel: 'ยืนยันบันทึกเข้า Google Sheet',
      variant: 'primary' as const,
    };
  })();

  return (
    <div className="min-h-screen flex flex-col bg-[#F4F7F6] text-slate-800">
      {/* Top Bar: 3-zone single-row contract */}
      <header className="bg-[#006A63] text-white border-b border-[#004D48] sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-12 sm:h-14 flex items-center justify-between gap-2 sm:gap-8">
          {/* Zone 1: Single-line Brand Title with App Icon */}
          <div className="flex items-center gap-2 shrink-0">
            <img
              src="./icon.svg"
              alt="โลโก้แอปวางแผนการเงิน"
              referrerPolicy="no-referrer"
              className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg ring-1 ring-white/25 shadow-xs shrink-0"
            />
            <span className="text-base sm:text-lg font-heading font-bold tracking-tight whitespace-nowrap">
              วางแผนการเงิน
            </span>
          </div>

          {/* Zone 2: Concise Navigation Tabs (Desktop/Tablet) */}
          <nav className="hidden sm:flex items-center gap-5 overflow-x-auto h-full">
            <button
              type="button"
              onClick={() => handleTabChange('dashboard')}
              className={`h-full px-1 text-sm font-heading font-medium border-b-2 whitespace-nowrap shrink-0 transition ${
                state.activeTab === 'dashboard'
                  ? 'border-amber-300 text-white'
                  : 'border-transparent text-teal-100 hover:text-white'
              }`}
            >
              ภาพรวม
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('transactions')}
              className={`h-full px-1 text-sm font-heading font-medium border-b-2 whitespace-nowrap shrink-0 transition ${
                state.activeTab === 'transactions'
                  ? 'border-amber-300 text-white'
                  : 'border-transparent text-teal-100 hover:text-white'
              }`}
            >
              รายรับ-รายจ่าย
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('cards')}
              className={`h-full px-1 text-sm font-heading font-medium border-b-2 whitespace-nowrap shrink-0 transition ${
                state.activeTab === 'cards'
                  ? 'border-amber-300 text-white'
                  : 'border-transparent text-teal-100 hover:text-white'
              }`}
            >
              บัตรเครดิต
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('projection')}
              className={`h-full px-1 text-sm font-heading font-medium border-b-2 whitespace-nowrap shrink-0 transition ${
                state.activeTab === 'projection'
                  ? 'border-amber-300 text-white'
                  : 'border-transparent text-teal-100 hover:text-white'
              }`}
            >
              วางแผนหนี้
            </button>
          </nav>

          {/* Zone 3: 1 Primary Google Auth / Sheets Action */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0 min-w-0">
            {isRestoringAuth ? (
              <div className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-white/15 text-xs font-heading font-medium text-teal-50 whitespace-nowrap">
                <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                <span className="hidden sm:inline">กำลังเชื่อมต่ออัตโนมัติ...</span>
                <span className="sm:hidden">กำลังเชื่อมต่อ...</span>
              </div>
            ) : needsAuth ? (
              user || getStoredUserProfile() ? (
                <div className="flex items-center gap-1.5 sm:gap-2">
                  <span className="hidden md:inline text-xs text-teal-100 whitespace-nowrap max-w-[160px] truncate">
                    {user?.displayName ||
                      user?.email ||
                      getStoredUserProfile()?.displayName ||
                      getStoredUserProfile()?.email}
                  </span>
                  <button
                    type="button"
                    onClick={handleLogin}
                    disabled={isLoggingIn}
                    title="ต่ออายุการเชื่อมต่อ Google Sheet ใน 1 คลิก"
                    className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[36px] sm:min-h-0 rounded-lg bg-amber-300 hover:bg-amber-200 text-slate-950 text-xs font-heading font-semibold whitespace-nowrap shrink-0 transition disabled:opacity-50"
                  >
                    <RefreshCw
                      className={`w-3.5 h-3.5 ${isLoggingIn ? 'animate-spin' : ''}`}
                    />
                    <span>
                      {isLoggingIn ? 'กำลังต่ออายุ...' : 'ซิงก์ต่อ (1 คลิก)'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    title="ออกจากระบบ Google"
                    className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] sm:min-w-0 sm:min-h-0 p-1.5 rounded-lg bg-white/15 hover:bg-white/25 text-white shrink-0 transition"
                    aria-label="ออกจากระบบ"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <GoogleSignInButton
                  onClick={handleLogin}
                  disabled={isLoggingIn}
                  label={isLoggingIn ? 'กำลังเข้าสู่ระบบ...' : 'Sign in with Google'}
                />
              )
            ) : (
              <div className="flex items-center gap-2 sm:gap-2.5">
                <span className="hidden md:inline text-xs text-teal-100 whitespace-nowrap max-w-[160px] truncate">
                  {user?.displayName ||
                    user?.email ||
                    getStoredUserProfile()?.displayName ||
                    getStoredUserProfile()?.email}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  title="ออกจากระบบ Google"
                  className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[36px] sm:min-h-0 rounded-lg bg-white/15 hover:bg-white/25 text-xs font-heading font-medium text-white whitespace-nowrap shrink-0 transition"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>ออกจากระบบ</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Streamlined Workspace Toolbar (Month + Quick Add + Unified Sync Popover) */}
      <div className="bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 flex flex-col sm:flex-row sm:flex-wrap sm:items-center sm:justify-between gap-2 sm:gap-2.5">
          {/* Left: Month & Quick Add Controls */}
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 w-full sm:w-auto">
            <div className="flex items-center justify-between sm:justify-start gap-2 bg-slate-100 border border-slate-200 rounded-lg px-3 py-1.5 min-h-[40px] sm:min-h-0">
              <div className="inline-flex items-center gap-2">
                <Calendar className="w-4 h-4 text-[#006A63] shrink-0" />
                <span className="text-xs font-heading text-slate-600">เดือน:</span>
              </div>
              <select
                value={state.activeMonth}
                onChange={(e) => handleMonthChange(e.target.value)}
                className="bg-transparent text-slate-900 font-heading font-semibold text-base sm:text-sm focus:outline-none cursor-pointer"
              >
                {state.months.map((mon) => (
                  <option key={mon} value={mon}>
                    {mon}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-3 sm:flex sm:items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setIsAddMonthModalOpen(true)}
                className="inline-flex items-center justify-center gap-1 px-2 sm:px-2.5 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-heading font-medium text-slate-700 whitespace-nowrap transition"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>เพิ่มเดือน</span>
              </button>

              <button
                type="button"
                onClick={() => setIsIncomeModalOpen(true)}
                className="inline-flex items-center justify-center gap-1 px-2 sm:px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-heading font-semibold whitespace-nowrap transition"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>รายรับ</span>
              </button>

              <button
                type="button"
                onClick={() => setIsExpenseModalOpen(true)}
                className="inline-flex items-center justify-center gap-1 px-2 sm:px-3 py-2 sm:py-1.5 min-h-[40px] sm:min-h-0 rounded-lg bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-heading font-semibold whitespace-nowrap transition"
              >
                <Plus className="w-3.5 h-3.5 shrink-0" />
                <span>รายจ่าย</span>
              </button>
            </div>
          </div>

          {/* Right: Unified Google Sheets Sync & Tools Popover */}
          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 relative w-full sm:w-auto" ref={toolsMenuRef}>
            {isRestoringAuth ? (
              <div className="inline-flex items-center gap-2 px-3 py-1.5 min-h-[40px] sm:min-h-0 w-full sm:w-auto rounded-lg border border-slate-200 bg-slate-50 text-xs font-heading text-slate-700">
                <RefreshCw className="w-3.5 h-3.5 text-[#006A63] animate-spin shrink-0" />
                <span className="truncate">
                  {savedSheetPref?.spreadsheetTitle
                    ? `กำลังเชื่อม ${savedSheetPref.spreadsheetTitle}...`
                    : 'กำลังเชื่อมต่อ Google Sheet...'}
                </span>
              </div>
            ) : needsAuth ? (
              <div className="flex items-center justify-between sm:justify-end gap-2 text-xs text-slate-600 w-full sm:w-auto">
                {savedSheetPref && (
                  <span className="inline-flex items-center gap-1.5 text-slate-700 font-heading min-w-0">
                    <FileSpreadsheet className="w-3.5 h-3.5 text-[#006A63] shrink-0" />
                    <span className="max-w-[120px] sm:max-w-[160px] truncate">
                      {savedSheetPref.spreadsheetTitle || 'Google Sheets'}
                    </span>
                    {savedSheetPref.lastSyncedAt && (
                      <span className="hidden md:inline text-slate-500 font-sans whitespace-nowrap">
                        · บันทึกล่าสุด {savedSheetPref.lastSyncedAt}
                      </span>
                    )}
                    {hasPendingSync && (
                      <span className="text-[11px] font-heading font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded px-1.5 py-0.5 whitespace-nowrap shrink-0">
                        รอซิงก์
                      </span>
                    )}
                  </span>
                )}
                <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                  <GoogleSignInButton
                    onClick={handleLogin}
                    disabled={isLoggingIn}
                    label={
                      isLoggingIn
                        ? 'กำลังเชื่อมต่อ...'
                        : savedSheetPref
                        ? 'เชื่อมต่อ Sheet ต่อ'
                        : 'เชื่อมต่อ Google'
                    }
                  />
                  <button
                    type="button"
                    onClick={() => setIsToolsMenuOpen((o) => !o)}
                    aria-label="เมนูเพิ่มเติม"
                    className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ) : !sheetConn ? (
              <div className="flex items-center justify-between sm:justify-end gap-2 w-full sm:w-auto">
                {savedSheetPref ? (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        reconnectAttemptedIdRef.current = savedSheetPref.spreadsheetId;
                        void connectToSpreadsheet(
                          savedSheetPref.spreadsheetId,
                          savedSheetPref.selectedSheetTitle,
                          {
                            autoRefreshOverride: savedSheetPref.autoRefreshSec,
                            pullFromSheet: !hasDirtyLocalEdits(),
                            isNewFile: false,
                          }
                        );
                      }}
                      disabled={isSyncing}
                      className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[40px] sm:min-h-0 rounded-lg bg-[#006A63] hover:bg-[#004D48] text-white text-xs font-heading font-semibold whitespace-nowrap transition disabled:opacity-50 min-w-0"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 shrink-0 ${isSyncing ? 'animate-spin' : ''}`}
                      />
                      <span className="truncate">
                        {isSyncing
                          ? 'กำลังเชื่อมต่อ...'
                          : `เชื่อมต่อ ${savedSheetPref.spreadsheetTitle || 'Sheet'}`}
                      </span>
                    </button>
                    {savedSheetPref.lastSyncedAt && (
                      <span className="hidden md:inline text-xs text-slate-500 whitespace-nowrap">
                        บันทึกล่าสุด {savedSheetPref.lastSyncedAt}
                      </span>
                    )}
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={() => setIsSheetsModalOpen(true)}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-3.5 py-1.5 min-h-[40px] sm:min-h-0 rounded-lg bg-[#006A63] hover:bg-[#004D48] text-white text-xs font-heading font-semibold whitespace-nowrap transition"
                  >
                    <FileSpreadsheet className="w-4 h-4 shrink-0" />
                    <span>เลือก / สร้าง Google Sheet</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setIsToolsMenuOpen((o) => !o)}
                  aria-label="เมนูจัดการไฟล์และข้อมูล"
                  className="min-w-[40px] min-h-[40px] sm:min-w-0 sm:min-h-0 inline-flex items-center justify-center p-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-600 transition shrink-0"
                >
                  <MoreVertical className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsToolsMenuOpen((o) => !o)}
                className="w-full sm:w-auto inline-flex items-center justify-between sm:justify-start gap-2 px-3 py-1.5 min-h-[40px] sm:min-h-0 rounded-lg border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-heading text-slate-800 whitespace-nowrap transition"
                title={`จัดการไฟล์ ${sheetConn.spreadsheetTitle} และซิงก์ข้อมูล`}
              >
                <span className="inline-flex items-center gap-2 min-w-0">
                  {isAutoSaving || isSyncing ? (
                    <RefreshCw className="w-3.5 h-3.5 text-[#006A63] animate-spin shrink-0" />
                  ) : (
                    <FileSpreadsheet className="w-3.5 h-3.5 text-[#006A63] shrink-0" />
                  )}
                  <span className="font-semibold truncate max-w-[190px]">
                    {sheetConn.spreadsheetTitle}
                  </span>
                </span>
                <span className="inline-flex items-center gap-1.5 shrink-0">
                  <span className="text-slate-500 font-sans">
                    <span className="hidden sm:inline">· </span>
                    {isAutoSaving
                      ? 'กำลังบันทึก...'
                      : isSyncing
                      ? 'กำลังซิงก์...'
                      : sheetConn.lastSyncedAt
                      ? `ล่าสุด ${sheetConn.lastSyncedAt}`
                      : sheetConn.autoSave ?? true
                      ? 'บันทึกอัตโนมัติ'
                      : 'ซิงก์พร้อมใช้'}
                  </span>
                  <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                </span>
              </button>
            )}

            {/* Dropdown Popover Menu */}
            {isToolsMenuOpen && (
              <div className="absolute right-0 top-full mt-2 w-[calc(100vw-1.5rem)] max-w-[18rem] sm:w-72 bg-white rounded-xl border border-slate-200 shadow-lg p-2 z-40 space-y-1">
                {sheetConn && (
                  <>
                    <div className="px-2.5 py-2 border-b border-slate-100 mb-1">
                      <div className="text-xs font-heading font-bold text-slate-900 truncate">
                        {sheetConn.spreadsheetTitle}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 flex items-center justify-between gap-2">
                        <span className="truncate">แท็บ: {sheetConn.selectedSheetTitle}</span>
                        {sheetConn.lastSyncedAt && (
                          <span className="whitespace-nowrap">
                            ล่าสุด {sheetConn.lastSyncedAt}
                          </span>
                        )}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        setConfirmAction({ type: 'push-to-sheet' });
                      }}
                      disabled={isSyncing || isAutoSaving}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2.5 sm:py-2 rounded-lg text-left text-xs font-heading font-medium text-slate-800 hover:bg-[#E6F3F2] hover:text-[#006A63] transition disabled:opacity-50"
                    >
                      <UploadCloud className="w-4 h-4 text-[#006A63] shrink-0" />
                      <span>บันทึกข้อมูลเข้า Google Sheet</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setIsToolsMenuOpen(false);
                        void connectToSpreadsheet(
                          sheetConn.spreadsheetId,
                          sheetConn.selectedSheetTitle,
                          { pullFromSheet: true }
                        );
                      }}
                      disabled={isSyncing || isAutoSaving}
                      className="w-full flex items-center gap-2.5 px-2.5 py-2.5 sm:py-2 rounded-lg text-left text-xs font-heading font-medium text-slate-800 hover:bg-slate-100 transition disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`w-4 h-4 text-slate-600 shrink-0 ${
                          isSyncing ? 'animate-spin' : ''
                        }`}
                      />
                      <span>ดึงข้อมูลล่าสุดจาก Sheet</span>
                    </button>

                    <label className="w-full flex items-center justify-between gap-2 px-2.5 py-2.5 sm:py-2 rounded-lg text-xs font-heading text-slate-700 hover:bg-slate-50 cursor-pointer">
                      <span>บันทึกอัตโนมัติเมื่อแก้ไข</span>
                      <input
                        type="checkbox"
                        checked={sheetConn.autoSave ?? true}
                        onChange={(e) => {
                          const enabled = e.target.checked;
                          setSheetConn((prev) =>
                            prev ? { ...prev, autoSave: enabled } : prev
                          );
                        }}
                        className="w-4 h-4 sm:w-3.5 sm:h-3.5 accent-[#006A63] rounded"
                      />
                    </label>
                  </>
                )}

                {!needsAuth && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsToolsMenuOpen(false);
                      setIsSheetsModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-2.5 py-2.5 sm:py-2 rounded-lg text-left text-xs font-heading font-medium text-slate-800 hover:bg-slate-100 transition"
                  >
                    <FileSpreadsheet className="w-4 h-4 text-[#006A63] shrink-0" />
                    <span>
                      {sheetConn || savedSheetPref
                        ? 'เปลี่ยนไฟล์ / แท็บ Google Sheet'
                        : 'เลือก / สร้าง Google Sheet'}
                    </span>
                  </button>
                )}

                <div className="border-t border-slate-100 my-1" />

                <button
                  type="button"
                  onClick={() => {
                    setIsToolsMenuOpen(false);
                    setConfirmAction({ type: 'reset' });
                  }}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2.5 sm:py-2 rounded-lg text-left text-xs font-heading font-medium text-rose-700 hover:bg-rose-50 transition"
                >
                  <RotateCcw className="w-4 h-4 shrink-0" />
                  <span>คืนค่าข้อมูลเริ่มต้น (รีเซ็ต)</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Auto-Month Calendar Transition Banner */}
      {autoMonthNotice && (
        <div className="max-w-7xl w-full mx-auto px-3 sm:px-6 pt-3 sm:pt-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3 px-3.5 sm:px-4 py-2.5 rounded-lg bg-[#E6F3F2] border border-[#006A63]/25 text-xs sm:text-sm text-[#004D48]">
            <div className="flex items-start sm:items-center gap-2">
              <Calendar className="w-4 h-4 text-[#006A63] shrink-0 mt-0.5 sm:mt-0" />
              <span>
                ขึ้นเดือนใหม่ตามปฏิทินจริงแล้ว · ระบบเปลี่ยนเป็น{' '}
                <strong className="font-heading font-bold">
                  {autoMonthNotice.currentMonth}
                </strong>{' '}
                {autoMonthNotice.createdMonths.length > 0
                  ? `(สร้างเดือน ${autoMonthNotice.createdMonths.join(', ')} ให้อัตโนมัติ)`
                  : 'ให้อัตโนมัติ'}
              </span>
            </div>
            <div className="flex items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={handleRevertAutoMonth}
                className="px-3 py-1.5 sm:py-1 rounded-md bg-white border border-[#006A63]/30 hover:bg-teal-50 text-xs font-heading font-semibold text-[#006A63] transition"
              >
                ย้อนกลับไป {autoMonthNotice.previousMonth}
              </button>
              <button
                type="button"
                onClick={() => setAutoMonthNotice(null)}
                className="px-2 py-1 text-xs font-heading font-semibold hover:underline"
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sync Feedback / Error Strip */}
      {(syncError || syncBannerMsg || (showIosStandaloneHint && needsAuth)) && (
        <div className="max-w-7xl w-full mx-auto px-3 sm:px-6 pt-3 sm:pt-4 space-y-2">
          {showIosStandaloneHint && needsAuth && !syncError && (
            <div className="flex items-start justify-between gap-3 px-3.5 sm:px-4 py-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900">
              <span>
                ไอคอนหน้าจอโฮมนี้เปิดในโหมดเต็มจอรุ่นเก่าของ iPhone ซึ่ง iOS ไม่แชร์การล็อกอินจาก Safari · แนะนำให้กดปุ่มแชร์ → &quot;เปิดใน Safari&quot; แล้ว &quot;เพิ่มไปยังหน้าจอโฮม&quot; ใหม่อีก 1 ครั้ง ระบบจะจำการล็อกอินต่อเนื่องให้อัตโนมัติครับ
              </span>
              <button
                type="button"
                onClick={() => setShowIosStandaloneHint(false)}
                className="px-2 py-1 text-xs font-heading font-semibold hover:underline shrink-0"
              >
                ปิด
              </button>
            </div>
          )}
          {syncError ? (
            <div className="flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 rounded-lg bg-orange-50 border border-orange-200 text-xs sm:text-sm text-orange-800">
              <span>{syncError}</span>
              <button
                type="button"
                onClick={() => setSyncError(null)}
                className="px-2 py-1 text-xs font-heading font-semibold hover:underline shrink-0"
              >
                ปิด
              </button>
            </div>
          ) : syncBannerMsg ? (
            <div className="flex items-center justify-between gap-3 px-3.5 sm:px-4 py-2.5 rounded-lg bg-[#E6F3F2] border border-[#006A63]/20 text-xs sm:text-sm text-[#004D48]">
              <span>{syncBannerMsg}</span>
              <button
                type="button"
                onClick={() => setSyncBannerMsg(null)}
                className="px-2 py-1 text-xs font-heading font-semibold hover:underline shrink-0"
              >
                ปิด
              </button>
            </div>
          ) : null}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 pb-24 sm:pb-6">
        {state.activeTab === 'dashboard' && (
          <DashboardView
            state={state}
            onTogglePaid={handleTogglePaid}
            onOpenIncomeModal={() => setIsIncomeModalOpen(true)}
            onOpenExpenseModal={() => {
              setIsExpenseSlipFocus(false);
              setIsExpenseModalOpen(true);
            }}
            onOpenSlipModal={() => {
              setIsExpenseSlipFocus(true);
              setIsExpenseModalOpen(true);
            }}
            onSwitchToTransactions={() => handleTabChange('transactions')}
            onSwitchToCards={() => handleTabChange('cards')}
            onUpdateTargetPercentages={handleUpdateTargetPercentages}
            onUpdateManualActualRemaining={handleUpdateManualActualRemaining}
            onSelectMonth={handleMonthChange}
          />
        )}

        {state.activeTab === 'transactions' && (
          <TransactionsView
            state={state}
            onUpdateBaseIncome={handleUpdateBaseIncome}
            onTogglePayrollReceived={handleTogglePayrollReceived}
            onUpdatePayrollDeductions={handleUpdatePayrollDeductions}
            onUpdateManualActualRemaining={handleUpdateManualActualRemaining}
            onEditExtraIncome={(index, item) =>
              setEditingExtraIncome({ index, name: item.name, amount: item.amount })
            }
            onDeleteExtraIncome={handleDeleteExtraIncome}
            onTogglePaid={handleTogglePaid}
            onQuickUpdateExpenseAmount={handleQuickUpdateExpenseAmount}
            onQuickUpdateExpenseDate={handleQuickUpdateExpenseDate}
            onEditExpense={(item) => setEditingExpense(item)}
            onRenameExpenses={handleRenameExpenses}
            onRequestDeleteExpense={(id, name, sourceMonth) =>
              setConfirmAction({ type: 'delete-expense', id, name, sourceMonth })
            }
            onTransferFuelToBlueCard={handleTransferFuelToBlueCard}
            onOpenIncomeModal={() => setIsIncomeModalOpen(true)}
            onOpenExpenseModal={() => {
              setIsExpenseSlipFocus(false);
              setIsExpenseModalOpen(true);
            }}
            onOpenSlipModal={() => {
              setIsExpenseSlipFocus(true);
              setIsExpenseModalOpen(true);
            }}
          />
        )}

        {state.activeTab === 'cards' && (
          <CreditCardsView
            state={state}
            onUpdateCreditCards={handleUpdateCreditCards}
            onTogglePaid={handleTogglePaid}
            onEditLinkedExpense={(item) => setEditingExpense(item)}
            onSwitchToTransactions={() => handleTabChange('transactions')}
          />
        )}

        {state.activeTab === 'projection' && (
          <ProjectionView
            state={state}
            onOpenAddMonthModal={() => setIsAddMonthModalOpen(true)}
          />
        )}
      </main>

      {/* Modals */}
      <GoogleSheetsModal
        isOpen={isSheetsModalOpen}
        onClose={() => setIsSheetsModalOpen(false)}
        connection={sheetConn}
        isLoading={isSyncing}
        errorMsg={syncError}
        onPickFromDrive={handlePickFromDrive}
        onConnectById={handleConnectById}
        onSelectTab={async (tabTitle) => {
          if (sheetConn) {
            await connectToSpreadsheet(sheetConn.spreadsheetId, tabTitle, {
              pullFromSheet: true,
            });
          }
        }}
        onPullFromSheet={async () => {
          if (sheetConn) {
            await connectToSpreadsheet(
              sheetConn.spreadsheetId,
              sheetConn.selectedSheetTitle,
              { pullFromSheet: true }
            );
            setIsSheetsModalOpen(false);
          }
        }}
        onRequestCreateTemplate={() => setConfirmAction({ type: 'create-sheet' })}
        onToggleAutoSave={(enabled) => {
          setSheetConn((prev) => (prev ? { ...prev, autoSave: enabled } : prev));
        }}
        onDisconnect={handleDisconnectSheet}
      />

      <AddExpenseModal
        isOpen={isExpenseModalOpen}
        initialSlipMode={isExpenseSlipFocus}
        months={state.months}
        activeMonth={state.activeMonth}
        expenses={state.expenses}
        onClose={() => {
          setIsExpenseModalOpen(false);
          setIsExpenseSlipFocus(false);
        }}
        onRenameExistingExpense={handleRenameExpenses}
        onSubmit={handleAddExpense}
      />

      <AddIncomeModal
        isOpen={isIncomeModalOpen}
        activeMonth={state.activeMonth}
        rolloverInfo={(() => {
          const info = getMonthIncome(state, state.activeMonth);
          return {
            amount: info.rolloverFromPrevMonth,
            sourceMonth: info.rolloverSourceMonth,
            sourceType: info.rolloverSourceType,
          };
        })()}
        onClose={() => setIsIncomeModalOpen(false)}
        onSubmit={handleAddIncome}
      />

      <AddMonthModal
        isOpen={isAddMonthModalOpen}
        suggestedName={suggestNextThaiMonth(state.months)}
        existingMonths={state.months}
        onClose={() => setIsAddMonthModalOpen(false)}
        onSubmit={handleAddMonth}
      />

      <EditExpenseModal
        isOpen={!!editingExpense}
        months={state.months}
        activeMonth={state.activeMonth}
        expenses={state.expenses}
        expense={editingExpense}
        onClose={() => setEditingExpense(null)}
        onRenameExistingExpense={handleRenameExpenses}
        onSubmit={handleEditExpense}
      />

      <EditExtraIncomeModal
        isOpen={!!editingExtraIncome}
        extraIncome={editingExtraIncome}
        onClose={() => setEditingExtraIncome(null)}
        onSubmit={handleEditExtraIncome}
      />

      <ConfirmModal
        isOpen={!!confirmAction && !!confirmDialogProps}
        title={confirmDialogProps?.title || ''}
        message={confirmDialogProps?.message || ''}
        details={confirmDialogProps?.details}
        confirmLabel={confirmDialogProps?.confirmLabel}
        variant={confirmDialogProps?.variant}
        isLoading={isConfirmLoading}
        onConfirm={executeConfirmedAction}
        onCancel={() => {
          if (!isConfirmLoading) setConfirmAction(null);
        }}
      />

      {/* Mobile Bottom Navigation Bar */}
      <nav
        aria-label="เมนูหลักมือถือ"
        className="sm:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 backdrop-blur border-t border-slate-200 px-1 pt-1 pb-[max(0.375rem,env(safe-area-inset-bottom))] flex items-center justify-around gap-0.5"
      >
        <button
          type="button"
          onClick={() => handleTabChange('dashboard')}
          className={`flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 px-1.5 py-1 rounded-lg text-[11px] font-heading whitespace-nowrap transition ${
            state.activeTab === 'dashboard'
              ? 'text-[#006A63] font-semibold'
              : 'text-slate-500'
          }`}
        >
          <LayoutDashboard className="w-4 h-4 shrink-0" />
          <span>ภาพรวม</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('transactions')}
          className={`flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 px-1.5 py-1 rounded-lg text-[11px] font-heading whitespace-nowrap transition ${
            state.activeTab === 'transactions'
              ? 'text-[#006A63] font-semibold'
              : 'text-slate-500'
          }`}
        >
          <ListChecks className="w-4 h-4 shrink-0" />
          <span>รับ-จ่าย</span>
        </button>

        <button
          type="button"
          onClick={() => setIsExpenseModalOpen(true)}
          className="inline-flex items-center justify-center gap-1 min-h-[42px] px-3.5 py-2 mx-0.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 text-xs font-heading font-bold whitespace-nowrap shadow-xs transition shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>จ่าย</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('cards')}
          className={`flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 px-1.5 py-1 rounded-lg text-[11px] font-heading whitespace-nowrap transition ${
            state.activeTab === 'cards'
              ? 'text-[#006A63] font-semibold'
              : 'text-slate-500'
          }`}
        >
          <CreditCard className="w-4 h-4 shrink-0" />
          <span>บัตร</span>
        </button>

        <button
          type="button"
          onClick={() => handleTabChange('projection')}
          className={`flex-1 min-h-[44px] flex flex-col items-center justify-center gap-0.5 px-1.5 py-1 rounded-lg text-[11px] font-heading whitespace-nowrap transition ${
            state.activeTab === 'projection'
              ? 'text-[#006A63] font-semibold'
              : 'text-slate-500'
          }`}
        >
          <TrendingUp className="w-4 h-4 shrink-0" />
          <span>วางแผนหนี้</span>
        </button>
      </nav>
    </div>
  );
}
