import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  Link2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  TrendingDown,
  Unlink,
  X,
} from 'lucide-react';
import {
  BillImportApplyPayload,
  CardBillImportModal,
} from './CardBillImportModal';
import {
  BudgetCategory,
  BudgetState,
  CardAllocationBudgetMode,
  CardAllocationStrategy,
  CreditCardBalanceMode,
  CreditCardConfig,
  CreditCardId,
  CreditCardInstallment,
  MonthExpenseView,
} from '../types/budget';
import {
  CARD_ACCENT_COLORS,
  ComputedCreditCardMetrics,
  ComputedInstallmentView,
  EXPENSE_CATEGORY_OPTIONS,
  applySharedCardLimit,
  buildFutureMonthSequence,
  computeAllCreditCardMetrics,
  computeCardPaymentAllocationPlan,
  estimateCardDefaultInterestRate,
  estimateCardDefaultMinimum,
  fmt,
  fmtCompact,
  isSharedLimitCard,
  resolveCreditCards,
} from '../data/defaultBudget';

export interface CreditCardMonthlyPaymentUpdate {
  cardId: CreditCardId;
  month: string;
  amount: number;
  paid?: boolean;
}

export interface InstallmentScheduleAddition {
  cardId: CreditCardId;
  startMonth: string;
  remainingMonths: number;
  monthlyAmount: number;
  itemName: string;
}

export interface NewLinkedCardExpenseRequest {
  cardId: CreditCardId;
  name: string;
  note: string;
  category: BudgetCategory;
  month: string;
  amount: number;
  paid: boolean;
}

interface CreditCardsViewProps {
  state: BudgetState;
  onUpdateCreditCards: (
    cards: CreditCardConfig[],
    monthlyPaymentUpdates?: CreditCardMonthlyPaymentUpdate[],
    installmentScheduleAdditions?: InstallmentScheduleAddition[],
    newLinkedExpenseRequests?: NewLinkedCardExpenseRequest[]
  ) => void;
  onTogglePaid: (expenseId: number) => void;
  onEditLinkedExpense: (item: MonthExpenseView) => void;
  onSwitchToTransactions: () => void;
}

interface CardInlineNumberInputProps {
  id: string;
  value: number;
  onCommit: (nextValue: number) => void;
  placeholder?: string;
  className?: string;
  ariaLabel: string;
}

const CardInlineNumberInput: React.FC<CardInlineNumberInputProps> = ({
  id,
  value,
  onCommit,
  placeholder = '0',
  className = '',
  ariaLabel,
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState(() => (value > 0 ? String(value) : ''));

  useEffect(() => {
    if (!isFocused) {
      setDraft(value > 0 ? String(value) : '');
    }
  }, [value, isFocused]);

  return (
    <input
      id={id}
      type="number"
      inputMode="decimal"
      min="0"
      step="0.01"
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={isFocused ? draft : value > 0 ? String(value) : ''}
      onFocus={() => {
        setIsFocused(true);
        setDraft(value > 0 ? String(value) : '');
      }}
      onBlur={() => {
        setIsFocused(false);
        const parsed = draft.trim() === '' ? 0 : Math.max(0, Number(draft) || 0);
        const rounded = Math.round(parsed * 100) / 100;
        if (rounded !== value) {
          onCommit(rounded);
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        setDraft(raw);
        if (raw.trim() === '') {
          onCommit(0);
          return;
        }
        const parsed = Number(raw);
        if (Number.isFinite(parsed) && parsed >= 0) {
          onCommit(Math.round(parsed * 100) / 100);
        }
      }}
      className={className}
    />
  );
};

export const CreditCardsView: React.FC<CreditCardsViewProps> = ({
  state,
  onUpdateCreditCards,
  onTogglePaid,
  onEditLinkedExpense,
  onSwitchToTransactions,
}) => {
  const m = state.activeMonth;
  const cards = useMemo(
    () => resolveCreditCards(state.creditCards),
    [state.creditCards]
  );

  const cardMetrics: ComputedCreditCardMetrics[] = useMemo(
    () => computeAllCreditCardMetrics(state),
    [state]
  );

  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(max-width: 639px)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(max-width: 639px)');
    const handleChange = (e: MediaQueryListEvent) =>
      setIsCompactViewport(e.matches);
    setIsCompactViewport(mq.matches);
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  const [editingCardId, setEditingCardId] = useState<CreditCardId | null>(null);
  const [draftCardName, setDraftCardName] = useState('');
  const [draftCardIssuer, setDraftCardIssuer] = useState('');
  const [draftCardColor, setDraftCardColor] = useState(CARD_ACCENT_COLORS[0].color);
  const [singleEditError, setSingleEditError] = useState('');
  const [confirmDeleteCustomCard, setConfirmDeleteCustomCard] = useState(false);
  const [draftLimit, setDraftLimit] = useState('');
  const [draftMode, setDraftMode] = useState<CreditCardBalanceMode>('schedule');
  const [draftCustomBalance, setDraftCustomBalance] = useState('');
  const [draftMonthPayment, setDraftMonthPayment] = useState('');
  const [draftMonthPaid, setDraftMonthPaid] = useState(false);
  const [draftMinimumPayment, setDraftMinimumPayment] = useState('');
  const [draftInterestRate, setDraftInterestRate] = useState('');
  const [draftIsMinimumPayMode, setDraftIsMinimumPayMode] = useState(false);

  // Add New Card Modal State
  const [isAddCardModalOpen, setIsAddCardModalOpen] = useState(false);
  const [newCardName, setNewCardName] = useState('');
  const [newCardIssuer, setNewCardIssuer] = useState('');
  const [newCardLimit, setNewCardLimit] = useState('');
  const [newCardUsed, setNewCardUsed] = useState('');
  const [newCardMonthPayment, setNewCardMonthPayment] = useState('');
  const [newCardMonthPaid, setNewCardMonthPaid] = useState(false);
  const [newCardColor, setNewCardColor] = useState(CARD_ACCENT_COLORS[0].color);
  const [addCardError, setAddCardError] = useState('');

  const [isBatchModalOpen, setIsBatchModalOpen] = useState(false);
  const [batchDrafts, setBatchDrafts] = useState<
    Record<
      CreditCardId,
      {
        creditLimit: string;
        balanceMode: CreditCardBalanceMode;
        customBalance: string;
        monthPayment: string;
        minimumPayment: string;
        interestRate: string;
        isMinimumPayMode: boolean;
      }
    >
  >({} as any);

  // Installment Add/Edit Modal State
  const [instModalCardId, setInstModalCardId] = useState<CreditCardId | null>(
    null
  );
  const [editingInstId, setEditingInstId] = useState<string | null>(null);
  const [instItemName, setInstItemName] = useState('');
  const [instIsZeroInterest, setInstIsZeroInterest] = useState(true);
  const [instCalcMode, setInstCalcMode] = useState<'total' | 'monthly'>('total');
  const [instTotalPrice, setInstTotalPrice] = useState('');
  const [instMonthlyInput, setInstMonthlyInput] = useState('');
  const [instTotalMonths, setInstTotalMonths] = useState('10');
  const [instPaidMonths, setInstPaidMonths] = useState('0');
  const [instStartMonth, setInstStartMonth] = useState(m);
  const [instSyncMode, setInstSyncMode] = useState<
    'add_both' | 'limit_only' | 'memo_only'
  >('add_both');
  const [instError, setInstError] = useState('');

  // Link Expense Modal State
  const [linkModalCardId, setLinkModalCardId] = useState<CreditCardId | null>(null);
  const [linkModalTab, setLinkModalTab] = useState<'existing' | 'new'>('existing');
  const [linkSearchQuery, setLinkSearchQuery] = useState('');
  const [selectedLinkExpenseId, setSelectedLinkExpenseId] = useState<number | null>(null);
  const [syncCardAmountOnLink, setSyncCardAmountOnLink] = useState(true);
  const [newLinkExpName, setNewLinkExpName] = useState('');
  const [newLinkExpCategory, setNewLinkExpCategory] =
    useState<BudgetCategory>('ภาระผ่อนหนี้ (30%)');
  const [newLinkExpNote, setNewLinkExpNote] = useState('');
  const [newLinkExpAmount, setNewLinkExpAmount] = useState('');
  const [newLinkExpPaid, setNewLinkExpPaid] = useState(false);
  const [linkModalError, setLinkModalError] = useState('');

  // Bill Image Import Modal State
  const [billImportCardId, setBillImportCardId] = useState<CreditCardId | null>(null);
  const [cardImportFeedback, setCardImportFeedback] = useState('');

  const editingMetric = useMemo(
    () => cardMetrics.find((cm) => cm.card.id === editingCardId) || null,
    [cardMetrics, editingCardId]
  );

  const instModalMetric = useMemo(
    () => cardMetrics.find((cm) => cm.card.id === instModalCardId) || null,
    [cardMetrics, instModalCardId]
  );

  const linkModalMetric = useMemo(
    () => cardMetrics.find((cm) => cm.card.id === linkModalCardId) || null,
    [cardMetrics, linkModalCardId]
  );

  const billImportMetric = useMemo(
    () => cardMetrics.find((cm) => cm.card.id === billImportCardId) || null,
    [cardMetrics, billImportCardId]
  );

  const expenseLinkedCardMap = useMemo(() => {
    const map = new Map<number, { cardId: CreditCardId; cardName: string }>();
    cardMetrics.forEach((cm) => {
      if (cm.linkedExpense && !map.has(cm.linkedExpense.id)) {
        map.set(cm.linkedExpense.id, {
          cardId: cm.card.id,
          cardName: cm.card.name,
        });
      }
    });
    return map;
  }, [cardMetrics]);

  const filteredLinkExpenses = useMemo(() => {
    const q = linkSearchQuery.trim().toLowerCase();
    const currentLinkedId = linkModalMetric?.linkedExpense?.id ?? null;
    const list = state.expenses.filter((exp) => {
      if (!q) return true;
      return (
        exp.name.toLowerCase().includes(q) ||
        (exp.note || '').toLowerCase().includes(q) ||
        exp.category.toLowerCase().includes(q)
      );
    });
    return [...list].sort((a, b) => {
      if (a.id === currentLinkedId) return -1;
      if (b.id === currentLinkedId) return 1;
      const aDebt = a.category === 'ภาระผ่อนหนี้ (30%)' ? 0 : 1;
      const bDebt = b.category === 'ภาระผ่อนหนี้ (30%)' ? 0 : 1;
      if (aDebt !== bDebt) return aDebt - bDebt;
      return a.name.localeCompare(b.name, 'th');
    });
  }, [state.expenses, linkSearchQuery, linkModalMetric]);

  const selectedLinkExpense = useMemo(
    () =>
      selectedLinkExpenseId !== null
        ? state.expenses.find((e) => e.id === selectedLinkExpenseId) || null
        : null,
    [state.expenses, selectedLinkExpenseId]
  );

  const startMonthOptions = useMemo(() => {
    const seq = buildFutureMonthSequence(
      state.months,
      state.months[0] || m,
      18
    );
    return seq.map((s) => s.month);
  }, [state.months, m]);

  const computedInstPreview = useMemo(() => {
    const months = Math.max(1, Math.round(Number(instTotalMonths) || 1));
    const paid = Math.min(months, Math.max(0, Math.round(Number(instPaidMonths) || 0)));
    const remMonths = Math.max(0, months - paid);
    let totalPrice = 0;
    let monthlyAmount = 0;
    if (instCalcMode === 'total') {
      totalPrice = Math.max(0, Number(instTotalPrice) || 0);
      monthlyAmount = Math.round((totalPrice / months) * 100) / 100;
    } else {
      monthlyAmount = Math.max(0, Number(instMonthlyInput) || 0);
      totalPrice = Math.round(monthlyAmount * months * 100) / 100;
    }
    const remainingBalance =
      remMonths === 0
        ? 0
        : Math.max(
            0,
            Math.round((totalPrice - monthlyAmount * paid) * 100) / 100
          );
    const seq = buildFutureMonthSequence(
      state.months,
      instStartMonth || m,
      remMonths + 4
    );
    const endMonth = remMonths > 0 ? seq[remMonths - 1]?.month || null : null;
    return {
      months,
      paid,
      remMonths,
      totalPrice,
      monthlyAmount,
      remainingBalance,
      endMonth,
    };
  }, [
    instTotalMonths,
    instPaidMonths,
    instCalcMode,
    instTotalPrice,
    instMonthlyInput,
    state.months,
    instStartMonth,
    m,
  ]);

  const openAddInstallment = (cm: ComputedCreditCardMetrics) => {
    setInstModalCardId(cm.card.id);
    setEditingInstId(null);
    setInstItemName('');
    setInstIsZeroInterest(true);
    setInstCalcMode('total');
    setInstTotalPrice('');
    setInstMonthlyInput('');
    setInstTotalMonths('10');
    setInstPaidMonths('0');
    setInstStartMonth(m);
    setInstSyncMode('add_both');
    setInstError('');
  };

  const openEditInstallment = (
    cm: ComputedCreditCardMetrics,
    inst: ComputedInstallmentView
  ) => {
    setInstModalCardId(cm.card.id);
    setEditingInstId(inst.id);
    setInstItemName(inst.itemName);
    setInstIsZeroInterest(inst.isZeroInterest);
    setInstCalcMode('total');
    setInstTotalPrice(inst.totalPrice > 0 ? String(inst.totalPrice) : '');
    setInstMonthlyInput(
      inst.monthlyAmount > 0 ? String(inst.monthlyAmount) : ''
    );
    setInstTotalMonths(String(inst.totalMonths));
    setInstPaidMonths(String(inst.paidMonths));
    setInstStartMonth(inst.startMonth || m);
    setInstSyncMode(
      inst.deductFromLimit === false
        ? 'memo_only'
        : inst.syncedToSchedule
        ? 'add_both'
        : 'limit_only'
    );
    setInstError('');
  };

  const handleSaveInstallment = (e: React.FormEvent) => {
    e.preventDefault();
    if (!instModalCardId) return;
    const cleanName = instItemName.trim();
    if (!cleanName) {
      setInstError('กรุณาระบุชื่อรายการที่ติดผ่อน');
      return;
    }
    if (
      computedInstPreview.monthlyAmount <= 0 ||
      computedInstPreview.totalPrice <= 0
    ) {
      setInstError('กรุณากรอกยอดเงินผ่อนให้มากกว่า 0 บาท');
      return;
    }

    const deductFromLimit = instSyncMode !== 'memo_only';
    const syncedToSchedule = instSyncMode === 'add_both';

    const newItem: CreditCardInstallment = {
      id:
        editingInstId ||
        `inst_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      itemName: cleanName,
      totalPrice: computedInstPreview.totalPrice,
      totalMonths: computedInstPreview.months,
      monthlyAmount: computedInstPreview.monthlyAmount,
      paidMonths: computedInstPreview.paid,
      startMonth: instStartMonth || m,
      isZeroInterest: instIsZeroInterest,
      deductFromLimit,
      syncedToSchedule,
    };

    const scheduleAdds: InstallmentScheduleAddition[] = [];
    const nextCards = cards.map((c) => {
      if (c.id !== instModalCardId) return c;
      const existing = Array.isArray(c.installments) ? c.installments : [];
      const prevItem = editingInstId
        ? existing.find((item) => item.id === editingInstId) || null
        : null;

      const nextInstallments = editingInstId
        ? existing.map((item) => (item.id === editingInstId ? newItem : item))
        : [...existing, newItem];

      if (prevItem?.syncedToSchedule) {
        const oldRemMonths = Math.max(
          0,
          prevItem.totalMonths - prevItem.paidMonths
        );
        if (oldRemMonths > 0 && prevItem.monthlyAmount > 0) {
          scheduleAdds.push({
            cardId: instModalCardId,
            startMonth: prevItem.startMonth || m,
            remainingMonths: oldRemMonths,
            monthlyAmount: -prevItem.monthlyAmount,
            itemName: prevItem.itemName,
          });
        }
      }

      if (
        syncedToSchedule &&
        computedInstPreview.remMonths > 0 &&
        computedInstPreview.monthlyAmount > 0
      ) {
        scheduleAdds.push({
          cardId: instModalCardId,
          startMonth: instStartMonth || m,
          remainingMonths: computedInstPreview.remMonths,
          monthlyAmount: computedInstPreview.monthlyAmount,
          itemName: cleanName,
        });
      }

      return {
        ...c,
        installments: nextInstallments,
      };
    });

    onUpdateCreditCards(nextCards, undefined, scheduleAdds);
    setInstModalCardId(null);
    setEditingInstId(null);
  };

  const handleIncrementInstallmentPaid = (
    cm: ComputedCreditCardMetrics,
    targetInst: ComputedInstallmentView
  ) => {
    const targetWindow = buildFutureMonthSequence(
      state.months,
      targetInst.startMonth || m,
      targetInst.totalMonths + 4
    )
      .slice(0, targetInst.totalMonths)
      .map((entry) => entry.month);
    const isTargetActiveInMonth =
      !targetInst.startMonth || targetWindow.includes(m);

    let updatedCardInstallments: CreditCardInstallment[] = [];

    const nextCards = cards.map((c) => {
      if (c.id !== cm.card.id) return c;
      const existing = Array.isArray(c.installments) ? c.installments : [];
      const nextInstallments = existing.map((item) => {
        if (item.id !== targetInst.id || item.paidMonths >= item.totalMonths) {
          return item;
        }
        const prevPaidList = Array.isArray(item.paidScheduleMonths)
          ? item.paidScheduleMonths
          : [];
        const nextPaidList =
          item.syncedToSchedule &&
          isTargetActiveInMonth &&
          !prevPaidList.includes(m)
            ? [...prevPaidList, m]
            : prevPaidList;

        return {
          ...item,
          paidMonths: Math.min(item.totalMonths, item.paidMonths + 1),
          paidScheduleMonths: nextPaidList,
        };
      });
      updatedCardInstallments = nextInstallments;
      return {
        ...c,
        installments: nextInstallments,
      };
    });

    const activeSyncedInMonth = updatedCardInstallments.filter((item) => {
      if (!item.syncedToSchedule) return false;
      if (!item.startMonth) return true;
      const win = buildFutureMonthSequence(
        state.months,
        item.startMonth,
        item.totalMonths + 4
      )
        .slice(0, item.totalMonths)
        .map((entry) => entry.month);
      return win.includes(m);
    });

    const allActiveSyncedSettled =
      activeSyncedInMonth.length > 0 &&
      activeSyncedInMonth.every(
        (item) =>
          (item.paidScheduleMonths || []).includes(m) ||
          item.paidMonths >= item.totalMonths
      );

    const monthlyUpdates: CreditCardMonthlyPaymentUpdate[] | undefined =
      allActiveSyncedSettled &&
      !cm.isActiveMonthPaid &&
      cm.activeMonthPayment > 0
        ? [
            {
              cardId: cm.card.id,
              month: m,
              amount: cm.activeMonthPayment,
              paid: true,
            },
          ]
        : undefined;

    onUpdateCreditCards(nextCards, monthlyUpdates);
  };

  const handleDeleteInstallment = (cardId: CreditCardId, instId: string) => {
    const scheduleAdds: InstallmentScheduleAddition[] = [];
    const nextCards = cards.map((c) => {
      if (c.id !== cardId) return c;
      const existing = Array.isArray(c.installments) ? c.installments : [];
      const target = existing.find((item) => item.id === instId);

      if (target?.syncedToSchedule) {
        const oldRemMonths = Math.max(
          0,
          target.totalMonths - target.paidMonths
        );
        if (oldRemMonths > 0 && target.monthlyAmount > 0) {
          scheduleAdds.push({
            cardId,
            startMonth: target.startMonth || m,
            remainingMonths: oldRemMonths,
            monthlyAmount: -target.monthlyAmount,
            itemName: target.itemName,
          });
        }
      }

      return {
        ...c,
        installments: existing.filter((item) => item.id !== instId),
      };
    });
    onUpdateCreditCards(nextCards, undefined, scheduleAdds);
  };

  const openAddCardModal = () => {
    setNewCardName('');
    setNewCardIssuer('');
    setNewCardLimit('');
    setNewCardUsed('');
    setNewCardMonthPayment('');
    setNewCardMonthPaid(false);
    setNewCardColor(
      CARD_ACCENT_COLORS[cards.length % CARD_ACCENT_COLORS.length].color
    );
    setAddCardError('');
    setIsAddCardModalOpen(true);
  };

  const handleCreateCard = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newCardName.trim();
    if (!cleanName) {
      setAddCardError('กรุณาระบุชื่อบัตรเครดิต');
      return;
    }
    const normalize = (s: string) =>
      s.normalize('NFC').trim().toLowerCase().replace(/\s+/g, '');
    if (cards.some((c) => normalize(c.name) === normalize(cleanName))) {
      setAddCardError(`มีบัตรชื่อ "${cleanName}" อยู่ในรายการแล้ว`);
      return;
    }

    const limitNum = Math.max(0, Number(newCardLimit) || 0);
    const usedNum = Math.max(0, Number(newCardUsed) || 0);
    const monthPayNum = Math.max(0, Number(newCardMonthPayment) || 0);
    const cardId: CreditCardId = `card_${Date.now()}_${Math.random()
      .toString(36)
      .slice(2, 6)}`;

    const newCard: CreditCardConfig = {
      id: cardId,
      name: cleanName,
      issuerLabel: newCardIssuer.trim() || 'บัตรเครดิตเพิ่มเติม',
      creditLimit: limitNum,
      balanceMode: usedNum > 0 ? 'custom' : 'schedule',
      customBalance: usedNum,
      accentColor: newCardColor || CARD_ACCENT_COLORS[0].color,
      installments: [],
      isCustom: true,
    };

    const nextCards = [...cards, newCard];
    const monthlyUpdates: CreditCardMonthlyPaymentUpdate[] | undefined =
      monthPayNum > 0 || newCardMonthPaid
        ? [
            {
              cardId,
              month: m,
              amount: monthPayNum,
              paid: newCardMonthPaid,
            },
          ]
        : undefined;

    onUpdateCreditCards(nextCards, monthlyUpdates);
    setIsAddCardModalOpen(false);
  };

  const openSingleEdit = (metric: ComputedCreditCardMetrics) => {
    setEditingCardId(metric.card.id);
    setDraftCardName(metric.card.name);
    setDraftCardIssuer(metric.card.issuerLabel);
    setDraftCardColor(metric.card.accentColor || CARD_ACCENT_COLORS[0].color);
    setSingleEditError('');
    setConfirmDeleteCustomCard(false);
    setDraftLimit(metric.card.creditLimit > 0 ? String(metric.card.creditLimit) : '');
    setDraftMode(metric.card.balanceMode);
    setDraftCustomBalance(
      metric.generalUsedAmount > 0 ? String(metric.generalUsedAmount) : ''
    );
    setDraftMonthPayment(
      metric.activeMonthPayment > 0 ? String(metric.activeMonthPayment) : ''
    );
    setDraftMonthPaid(metric.isActiveMonthPaid);
    const estMin = estimateCardDefaultMinimum(metric);
    setDraftMinimumPayment(
      metric.card.minimumPayment !== undefined
        ? String(metric.card.minimumPayment)
        : estMin.amount > 0
        ? String(estMin.amount)
        : ''
    );
    setDraftInterestRate(String(estimateCardDefaultInterestRate(metric)));
    const autoIsMin =
      estMin.amount > 0 &&
      metric.activeMonthPayment > 0 &&
      metric.activeMonthPayment <= estMin.amount * 1.08 &&
      metric.usedAmount > estMin.amount * 1.2;
    setDraftIsMinimumPayMode(
      typeof metric.card.isMinimumPayMode === 'boolean'
        ? metric.card.isMinimumPayMode
        : autoIsMin
    );
  };

  const handleSaveSingle = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCardId) return;
    const isCustomCard = Boolean(editingMetric?.card.isCustom);
    const cleanName = draftCardName.trim();
    if (isCustomCard) {
      if (!cleanName) {
        setSingleEditError('กรุณาระบุชื่อบัตร');
        return;
      }
      const normalize = (s: string) =>
        s.normalize('NFC').trim().toLowerCase().replace(/\s+/g, '');
      if (
        cards.some(
          (c) =>
            c.id !== editingCardId &&
            normalize(c.name) === normalize(cleanName)
        )
      ) {
        setSingleEditError(`มีบัตรชื่อ "${cleanName}" อยู่ในรายการแล้ว`);
        return;
      }
    }

    const nextLimit = Math.max(0, Number(draftLimit) || 0);
    const nextCustom = Math.max(0, Number(draftCustomBalance) || 0);
    const nextMonthPayment = Math.max(0, Number(draftMonthPayment) || 0);
    const parsedMinPay =
      draftMinimumPayment.trim() === ''
        ? undefined
        : Math.max(0, Number(draftMinimumPayment) || 0);
    const parsedInterest =
      draftInterestRate.trim() === ''
        ? undefined
        : Math.max(0, Number(draftInterestRate) || 0);

    const updatedBalances = cards.map((c) => {
      if (c.id !== editingCardId) return c;
      const nextCard: CreditCardConfig = {
        ...c,
        ...(isCustomCard
          ? {
              name: cleanName,
              issuerLabel: draftCardIssuer.trim() || 'บัตรเครดิตเพิ่มเติม',
              accentColor: draftCardColor || c.accentColor,
            }
          : {}),
        balanceMode: draftMode,
        customBalance: nextCustom,
        isMinimumPayMode: draftIsMinimumPayMode,
      };
      if (parsedMinPay !== undefined) {
        nextCard.minimumPayment = Math.round(parsedMinPay * 100) / 100;
      } else {
        delete nextCard.minimumPayment;
      }
      if (parsedInterest !== undefined) {
        nextCard.interestRate = Math.round(parsedInterest * 100) / 100;
      } else {
        delete nextCard.interestRate;
      }
      return nextCard;
    });
    const nextCards = applySharedCardLimit(updatedBalances, editingCardId, nextLimit);

    onUpdateCreditCards(nextCards, [
      {
        cardId: editingCardId,
        month: m,
        amount: nextMonthPayment,
        paid: draftMonthPaid,
      },
    ]);
    setEditingCardId(null);
  };

  const handleDeleteCustomCard = (cardId: CreditCardId) => {
    const nextCards = cards.filter((c) => c.id !== cardId);
    onUpdateCreditCards(nextCards);
    setEditingCardId(null);
    setConfirmDeleteCustomCard(false);
  };

  const openBatchModal = () => {
    const initial: Record<
      string,
      {
        creditLimit: string;
        balanceMode: CreditCardBalanceMode;
        customBalance: string;
        monthPayment: string;
        minimumPayment: string;
        interestRate: string;
        isMinimumPayMode: boolean;
      }
    > = {};
    cardMetrics.forEach((cm) => {
      const estMin = estimateCardDefaultMinimum(cm);
      const autoIsMin =
        estMin.amount > 0 &&
        cm.activeMonthPayment > 0 &&
        cm.activeMonthPayment <= estMin.amount * 1.08 &&
        cm.usedAmount > estMin.amount * 1.2;
      initial[cm.card.id] = {
        creditLimit: cm.card.creditLimit > 0 ? String(cm.card.creditLimit) : '',
        balanceMode: cm.card.balanceMode,
        customBalance:
          cm.generalUsedAmount > 0 ? String(cm.generalUsedAmount) : '',
        monthPayment:
          cm.activeMonthPayment > 0 ? String(cm.activeMonthPayment) : '',
        minimumPayment:
          cm.card.minimumPayment !== undefined
            ? String(cm.card.minimumPayment)
            : estMin.amount > 0
            ? String(estMin.amount)
            : '',
        interestRate: String(estimateCardDefaultInterestRate(cm)),
        isMinimumPayMode:
          typeof cm.card.isMinimumPayMode === 'boolean'
            ? cm.card.isMinimumPayMode
            : autoIsMin,
      };
    });
    setBatchDrafts(initial as any);
    setIsBatchModalOpen(true);
  };

  const handleBatchLimitChange = (cardId: CreditCardId, value: string) => {
    const isShared = isSharedLimitCard(cardId);
    setBatchDrafts((prev) => {
      const next = { ...prev };
      if (isShared) {
        (['bluecard', 'kbank1', 'kbank2'] as CreditCardId[]).forEach((sid) => {
          const cur = next[sid] || {
            creditLimit: '',
            balanceMode: 'schedule',
            customBalance: '',
            monthPayment: '',
            minimumPayment: '',
            interestRate: '16',
            isMinimumPayMode: false,
          };
          next[sid] = { ...cur, creditLimit: value };
        });
      } else {
        const cur = next[cardId];
        if (cur) {
          next[cardId] = { ...cur, creditLimit: value };
        }
      }
      return next;
    });
  };

  const handleSaveBatch = (e: React.FormEvent) => {
    e.preventDefault();
    const paymentUpdates: CreditCardMonthlyPaymentUpdate[] = [];
    let nextCards = cards.map((c) => {
      const d = batchDrafts[c.id];
      if (!d) return c;
      paymentUpdates.push({
        cardId: c.id,
        month: m,
        amount: Math.max(0, Number(d.monthPayment) || 0),
      });
      const parsedMin =
        d.minimumPayment.trim() === ''
          ? undefined
          : Math.round(Math.max(0, Number(d.minimumPayment) || 0) * 100) / 100;
      const parsedApr =
        d.interestRate.trim() === ''
          ? undefined
          : Math.round(Math.max(0, Number(d.interestRate) || 0) * 100) / 100;
      const updated: CreditCardConfig = {
        ...c,
        creditLimit: Math.max(0, Number(d.creditLimit) || 0),
        balanceMode: d.balanceMode,
        customBalance: Math.max(0, Number(d.customBalance) || 0),
        isMinimumPayMode: Boolean(d.isMinimumPayMode),
      };
      if (parsedMin !== undefined) {
        updated.minimumPayment = parsedMin;
      } else {
        delete updated.minimumPayment;
      }
      if (parsedApr !== undefined) {
        updated.interestRate = parsedApr;
      } else {
        delete updated.interestRate;
      }
      return updated;
    });

    const sharedDraftLimit = Math.max(
      0,
      Number(batchDrafts.bluecard?.creditLimit) || 0
    );
    nextCards = applySharedCardLimit(nextCards, 'bluecard', sharedDraftLimit);

    onUpdateCreditCards(nextCards, paymentUpdates);
    setIsBatchModalOpen(false);
  };

  const handleInlineUsedChange = (cardId: CreditCardId, nextUsed: number) => {
    const nextCards = cards.map((c) =>
      c.id === cardId
        ? {
            ...c,
            balanceMode: 'custom' as CreditCardBalanceMode,
            customBalance: Math.max(0, nextUsed),
          }
        : c
    );
    onUpdateCreditCards(nextCards);
  };

  const handleResetToScheduleMode = (cardId: CreditCardId) => {
    const nextCards = cards.map((c) =>
      c.id === cardId
        ? {
            ...c,
            balanceMode: 'schedule' as CreditCardBalanceMode,
          }
        : c
    );
    onUpdateCreditCards(nextCards);
  };

  const handleInlineMonthPaymentChange = (
    cardId: CreditCardId,
    nextPayment: number
  ) => {
    onUpdateCreditCards(cards, [
      {
        cardId,
        month: m,
        amount: Math.max(0, nextPayment),
      },
    ]);
  };

  const handleUpdateCardMinimumSettings = (
    cardId: CreditCardId,
    patch: {
      minimumPayment?: number;
      interestRate?: number;
      isMinimumPayMode?: boolean;
    }
  ) => {
    const nextCards = cards.map((c) => {
      if (c.id !== cardId) return c;
      const updated: CreditCardConfig = { ...c };
      if ('minimumPayment' in patch) {
        if (
          typeof patch.minimumPayment === 'number' &&
          Number.isFinite(patch.minimumPayment) &&
          patch.minimumPayment >= 0
        ) {
          updated.minimumPayment =
            Math.round(patch.minimumPayment * 100) / 100;
        } else {
          delete updated.minimumPayment;
        }
      }
      if ('interestRate' in patch) {
        if (
          typeof patch.interestRate === 'number' &&
          Number.isFinite(patch.interestRate) &&
          patch.interestRate >= 0
        ) {
          updated.interestRate = Math.round(patch.interestRate * 100) / 100;
        } else {
          delete updated.interestRate;
        }
      }
      if (typeof patch.isMinimumPayMode === 'boolean') {
        updated.isMinimumPayMode = patch.isMinimumPayMode;
      }
      return updated;
    });
    onUpdateCreditCards(nextCards);
  };

  const openLinkExpenseModal = (cm: ComputedCreditCardMetrics) => {
    setLinkModalCardId(cm.card.id);
    setLinkModalTab(state.expenses.length > 0 ? 'existing' : 'new');
    setLinkSearchQuery('');
    setSelectedLinkExpenseId(cm.linkedExpense ? cm.linkedExpense.id : null);
    setSyncCardAmountOnLink(true);
    setNewLinkExpName(cm.card.name);
    setNewLinkExpCategory('ภาระผ่อนหนี้ (30%)');
    setNewLinkExpNote('');
    setNewLinkExpAmount(
      cm.activeMonthPayment > 0 ? String(cm.activeMonthPayment) : ''
    );
    setNewLinkExpPaid(cm.isActiveMonthPaid);
    setLinkModalError('');
  };

  const handleConfirmLinkExisting = (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkModalMetric || selectedLinkExpenseId === null) {
      setLinkModalError('กรุณาเลือกรายการจ่ายที่ต้องการเชื่อมต่อ');
      return;
    }
    const targetExp = state.expenses.find(
      (exp) => exp.id === selectedLinkExpenseId
    );
    if (!targetExp) {
      setLinkModalError('ไม่พบรายการจ่ายที่เลือก');
      return;
    }

    const nextCards = cards.map((c) =>
      c.id === linkModalMetric.card.id
        ? {
            ...c,
            linkedExpenseId: targetExp.id,
            linkedExpenseName: targetExp.name,
          }
        : c
    );

    const existingExpAmt = Number(targetExp.amounts?.[m]) || 0;
    const monthlyUpdates: CreditCardMonthlyPaymentUpdate[] | undefined =
      syncCardAmountOnLink &&
      linkModalMetric.activeMonthPayment > 0 &&
      existingExpAmt <= 0
        ? [
            {
              cardId: linkModalMetric.card.id,
              month: m,
              amount: linkModalMetric.activeMonthPayment,
              paid: linkModalMetric.isActiveMonthPaid,
            },
          ]
        : undefined;

    onUpdateCreditCards(nextCards, monthlyUpdates);
    setLinkModalCardId(null);
  };

  const handleCreateAndLinkExpense = (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkModalMetric) return;
    const cleanName = newLinkExpName.trim();
    if (!cleanName) {
      setLinkModalError('กรุณาระบุชื่อรายการจ่ายในหน้ารายรับ-รายจ่าย');
      return;
    }
    const amt = Math.max(0, Number(newLinkExpAmount) || 0);
    onUpdateCreditCards(cards, undefined, undefined, [
      {
        cardId: linkModalMetric.card.id,
        name: cleanName,
        note: newLinkExpNote.trim() || '-',
        category: newLinkExpCategory,
        month: m,
        amount: amt,
        paid: newLinkExpPaid,
      },
    ]);
    setLinkModalCardId(null);
  };

  const handleUnlinkExpense = () => {
    if (!linkModalMetric) return;
    const nextCards = cards.map((c) =>
      c.id === linkModalMetric.card.id
        ? {
            ...c,
            linkedExpenseId: null,
            linkedExpenseName: undefined,
          }
        : c
    );
    onUpdateCreditCards(nextCards);
    setLinkModalCardId(null);
  };

  // Portfolio Aggregates (counting shared pool 1-3 ONCE)
  const summary = useMemo(() => {
    const sharedMetrics = cardMetrics.filter((c) => c.isSharedLimit);
    const individualMetrics = cardMetrics.filter((c) => !c.isSharedLimit);

    const sharedPoolLimit = sharedMetrics[0]?.creditLimit || 0;
    const sharedPoolUsed = sharedMetrics[0]?.sharedUsedTotal || 0;
    const sharedPoolAvailable =
      sharedPoolLimit > 0
        ? Math.round((sharedPoolLimit - sharedPoolUsed) * 100) / 100
        : 0;
    const sharedPoolPct =
      sharedPoolLimit > 0 ? (sharedPoolUsed / sharedPoolLimit) * 100 : 0;

    const configuredCount = cardMetrics.filter((c) => c.creditLimit > 0).length;
    const totalLimit =
      sharedPoolLimit +
      individualMetrics.reduce((s, c) => s + c.creditLimit, 0);
    const totalUsed = cardMetrics.reduce((s, c) => s + c.usedAmount, 0);
    const totalAvailable =
      (sharedPoolLimit > 0 ? sharedPoolAvailable : 0) +
      individualMetrics
        .filter((c) => c.creditLimit > 0)
        .reduce((s, c) => s + c.availableLimit, 0);

    const monthDueTotal = cardMetrics.reduce(
      (s, c) => s + c.activeMonthPayment,
      0
    );
    const monthPaidTotal = cardMetrics
      .filter((c) => c.isActiveMonthPaid)
      .reduce((s, c) => s + c.activeMonthPayment, 0);
    const monthUnpaidTotal = monthDueTotal - monthPaidTotal;
    const totalActiveInstallments = cardMetrics.reduce(
      (s, c) => s + c.activeInstallmentsCount,
      0
    );
    const totalInstallmentsMonthly = cardMetrics.reduce(
      (s, c) => s + c.installmentsMonthlyTotal,
      0
    );
    const longestCard = [...cardMetrics]
      .filter((c) => (c.remainingMonths ?? 0) > 0)
      .sort((a, b) => (b.remainingMonths ?? 0) - (a.remainingMonths ?? 0))[0];

    return {
      configuredCount,
      totalLimit,
      totalUsed,
      totalAvailable,
      monthDueTotal,
      monthPaidTotal,
      monthUnpaidTotal,
      totalActiveInstallments,
      totalInstallmentsMonthly,
      longestCard,
      sharedMetrics,
      sharedPoolLimit,
      sharedPoolUsed,
      sharedPoolAvailable,
      sharedPoolPct,
    };
  }, [cardMetrics]);

  // Chart data comparing own used + shared peer used vs remaining limit
  const chartData = useMemo(
    () =>
      cardMetrics.map((cm) => ({
        name: cm.card.name,
        ใช้ไปแล้วใบนี้: cm.usedAmount,
        บัตรร่วมใช้อยู่: cm.isSharedLimit ? cm.otherSharedUsedAmount : 0,
        วงเงินคงเหลือ: cm.creditLimit > 0 ? Math.max(0, cm.availableLimit) : 0,
      })),
    [cardMetrics]
  );

  // Sorted comparison table (longest payoff / highest debt first)
  const sortedForTable = useMemo(
    () =>
      [...cardMetrics].sort((a, b) => {
        const mDiff = (b.remainingMonths ?? -1) - (a.remainingMonths ?? -1);
        if (mDiff !== 0) return mDiff;
        return b.usedAmount - a.usedAmount;
      }),
    [cardMetrics]
  );

  const formatPayoffBadgeText = (cm: ComputedCreditCardMetrics) => {
    if (cm.usedAmount <= 0 && cm.installmentsMaxRemainingMonths <= 0) {
      return 'ปิดยอดแล้ว';
    }
    if (cm.remainingMonths !== null && cm.remainingMonths > 0) {
      return cm.hasInfiniteOrOpenEnd
        ? `อย่างน้อย ${cm.remainingMonths} เดือน`
        : `อีก ${cm.remainingMonths} เดือน`;
    }
    if (cm.installmentsMaxRemainingMonths > 0) {
      return `อีก ${cm.installmentsMaxRemainingMonths} เดือน`;
    }
    return 'รอระบุค่างวด';
  };

  const [cardSectionTab, setCardSectionTab] = useState<
    'cards' | 'allocator' | 'analytics'
  >('cards');

  // Minimum Payment & Smart Above-Minimum Allocator State
  const [allocStrategy, setAllocStrategy] =
    useState<CardAllocationStrategy>('avalanche');
  const [allocBudgetMode, setAllocBudgetMode] =
    useState<CardAllocationBudgetMode>('auto_cashflow');
  const [allocReserveInput, setAllocReserveInput] = useState<string>('0');
  const [allocExtraInput, setAllocExtraInput] = useState<string>('0');
  const [allocTotalBudgetInput, setAllocTotalBudgetInput] =
    useState<string>('');
  const [allocUnpaidOnly, setAllocUnpaidOnly] = useState<boolean>(false);
  const [showOtherExpensesList, setShowOtherExpensesList] =
    useState<boolean>(false);
  const [allocFeedback, setAllocFeedback] = useState<string>('');

  const reserveBufferAmount = Math.max(0, Number(allocReserveInput) || 0);

  const allocationPlan = useMemo(() => {
    const manualTotal =
      allocBudgetMode === 'total' && allocTotalBudgetInput.trim() !== ''
        ? Math.max(0, Number(allocTotalBudgetInput) || 0)
        : undefined;
    return computeCardPaymentAllocationPlan(state, {
      budgetMode: allocBudgetMode,
      totalBudget: manualTotal,
      extraPool:
        allocBudgetMode === 'extra'
          ? Math.max(0, Number(allocExtraInput) || 0)
          : 0,
      reserveBuffer: reserveBufferAmount,
      strategy: allocStrategy,
      unpaidOnly: allocUnpaidOnly,
    });
  }, [
    state,
    allocBudgetMode,
    allocTotalBudgetInput,
    allocExtraInput,
    reserveBufferAmount,
    allocStrategy,
    allocUnpaidOnly,
  ]);

  const cashflowCtx = allocationPlan.cashflowContext;

  const allocationItemByCardId = useMemo(() => {
    const map = new Map<CreditCardId, (typeof allocationPlan.items)[number]>();
    allocationPlan.items.forEach((item) => map.set(item.cardId, item));
    return map;
  }, [allocationPlan]);

  const sortedAllocatorItems = useMemo(
    () =>
      [...allocationPlan.items].sort((a, b) => {
        if (a.isEligibleForAllocation !== b.isEligibleForAllocation) {
          return a.isEligibleForAllocation ? -1 : 1;
        }
        if (a.priorityOrder !== b.priorityOrder) {
          return a.priorityOrder - b.priorityOrder;
        }
        return b.usedAmount - a.usedAmount;
      }),
    [allocationPlan]
  );

  const handleApplyCardRecommendation = (
    cardId: CreditCardId,
    targetAmount: number,
    cardName: string
  ) => {
    const rounded = Math.round(Math.max(0, targetAmount) * 100) / 100;
    onUpdateCreditCards(cards, [
      {
        cardId,
        month: m,
        amount: rounded,
      },
    ]);
    setAllocFeedback(
      `อัปเดตยอดจ่ายเดือน ${m} ของ ${cardName} เป็น ฿${fmt(rounded)} แล้ว`
    );
  };

  const handleApplyAllRecommendations = () => {
    const updates: CreditCardMonthlyPaymentUpdate[] = allocationPlan.items
      .filter(
        (item) =>
          item.isEligibleForAllocation &&
          Math.abs(item.recommendedTotal - item.currentPayment) >= 0.01
      )
      .map((item) => ({
        cardId: item.cardId,
        month: m,
        amount: item.recommendedTotal,
      }));

    if (updates.length === 0) {
      setAllocFeedback('ยอดจ่ายเดือนนี้ตรงกับแผนที่แนะนำครบทุกใบแล้ว');
      return;
    }

    onUpdateCreditCards(cards, updates);
    setAllocFeedback(
      `นำยอดแนะนำไปใช้ในเดือน ${m} แล้ว ${updates.length} บัตร (รวม ฿${fmt(
        allocationPlan.totalAllocated
      )})`
    );
  };

  const handleApplyBillImport = (payload: BillImportApplyPayload) => {
    const targetCard = cards.find((c) => c.id === payload.cardId);
    const nextCards = cards.map((card) => {
      if (card.id !== payload.cardId) return card;
      const next = { ...card };
      if (typeof payload.updateCustomBalance === 'number') {
        next.balanceMode = 'custom';
        next.customBalance = payload.updateCustomBalance;
      } else if (payload.switchToScheduleMode) {
        next.balanceMode = 'schedule';
      }
      if (typeof payload.updateMinimumPayment === 'number') {
        next.minimumPayment = payload.updateMinimumPayment;
      }
      return next;
    });

    onUpdateCreditCards(nextCards, payload.updates);
    setBillImportCardId(null);

    const unpaidSum = payload.updates
      .filter((u) => !u.paid)
      .reduce((s, u) => s + u.amount, 0);
    setCardImportFeedback(
      `บันทึกยอดบิลจากรูปเข้า "${targetCard?.name || 'บัตรเครดิต'}" แล้ว ${payload.updates.length} เดือน (ยอดรอจ่าย ฿${fmt(unpaidSum)})`
    );
  };

  return (
    <section className="space-y-4 sm:space-y-6">
      {/* Summary Header Card */}
      <div className="bg-white rounded-xl p-4 sm:p-6 border border-slate-200">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4 sm:mb-5">
          <div>
            <h1 className="text-lg sm:text-xl font-heading font-bold text-slate-900">
              บัตรเครดิตและระยะเวลาปลดหนี้ ({cards.length} บัตร)
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              เชื่อมโยงยอดจ่ายเดือน {m} · บันทึกรายการผ่อน 0% แยกแต่ละบัตร · บัตร 1–3 ใช้วงเงินร่วมกัน
            </p>
          </div>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={openAddCardModal}
              className="inline-flex items-center justify-center gap-1.5 bg-[#006A63] hover:bg-[#004D48] text-white font-heading text-xs sm:text-sm font-semibold px-3 sm:px-4 py-2 min-h-[42px] sm:min-h-0 rounded-lg transition whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>เพิ่มบัตรใหม่</span>
            </button>
            <button
              type="button"
              onClick={openBatchModal}
              className="inline-flex items-center justify-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 font-heading text-xs sm:text-sm font-semibold px-3 sm:px-3.5 py-2 min-h-[42px] sm:min-h-0 rounded-lg transition whitespace-nowrap shrink-0"
            >
              <SlidersHorizontal className="w-4 h-4 text-[#006A63]" />
              <span>ตั้งค่า ({cards.length} บัตร)</span>
            </button>
          </div>
        </div>

        {/* 4-Column Unboxed Hairline KPI Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 pt-3.5 sm:pt-4 border-t border-slate-100">
          <div>
            <div className="text-[11px] sm:text-xs font-heading text-slate-500">
              วงเงินรวมจริงทั้งหมด
            </div>
            <div className="text-lg sm:text-2xl font-num font-bold text-slate-900 mt-0.5">
              ฿{fmt(summary.totalLimit)}
            </div>
            <div className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
              ตั้งวงเงินแล้ว{' '}
              <span className="font-num font-semibold text-[#006A63]">
                {summary.configuredCount}/{cards.length}
              </span>{' '}
              บัตร (1–3 นับ 1 วงเงิน)
            </div>
          </div>

          <div>
            <div className="text-[11px] sm:text-xs font-heading text-slate-500">
              ยอดที่ใช้ไปรวม
            </div>
            <div className="text-lg sm:text-2xl font-num font-bold text-orange-700 mt-0.5">
              ฿{fmt(summary.totalUsed)}
            </div>
            <div className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
              {summary.totalLimit > 0
                ? `ใช้วงเงินรวม ${((summary.totalUsed / summary.totalLimit) * 100).toFixed(1)}%`
                : `รวมยอดใช้ไป / ค้างชำระทั้ง ${cards.length} บัตร`}
            </div>
          </div>

          <div>
            <div className="text-[11px] sm:text-xs font-heading text-slate-500">
              วงเงินคงเหลือใช้ได้รวม
            </div>
            <div
              className={`text-lg sm:text-2xl font-num font-bold mt-0.5 ${
                summary.totalAvailable < 0 ? 'text-rose-600' : 'text-[#006A63]'
              }`}
            >
              ฿{fmt(summary.totalAvailable)}
            </div>
            <div className="text-[11px] sm:text-xs text-slate-500 mt-0.5">
              {summary.totalActiveInstallments > 0
                ? `ติดผ่อนอยู่ ${summary.totalActiveInstallments} รายการ (฿${fmtCompact(summary.totalInstallmentsMonthly)}/ด.)`
                : summary.configuredCount > 0
                ? 'หักลบวงเงินร่วม 1–3 และบัตรอื่นๆ แล้ว'
                : 'กด "ตั้งค่า" เพื่อใส่วงเงินบัตร'}
            </div>
          </div>

          <div>
            <div className="text-[11px] sm:text-xs font-heading text-slate-500">
              ยอดที่จ่ายในเดือน {m}
            </div>
            <div className="text-lg sm:text-2xl font-num font-bold text-slate-900 mt-0.5">
              ฿{fmt(summary.monthDueTotal)}
            </div>
            <div className="text-[11px] sm:text-xs text-slate-500 mt-0.5 font-num">
              จ่ายแล้ว ฿{fmtCompact(summary.monthPaidTotal)} · รอจ่าย ฿
              {fmtCompact(summary.monthUnpaidTotal)}
            </div>
          </div>
        </div>

        {/* Shared Pool Summary Strip for Cards 1, 2, 3 */}
        <div className="mt-4 pt-3.5 border-t border-slate-100 flex flex-col md:flex-row md:items-center md:justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-700 font-heading font-medium">
            <Link2 className="w-3.5 h-3.5 text-[#006A63] shrink-0" />
            <span>
              วงเงินร่วม บัตร 1–3 (บัตรบรูการ์ด + บัตรกสิกร1 + บัตรกสิกร2):
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-num text-slate-700">
            <span>
              วงเงินร่วม:{' '}
              <strong className="text-slate-900">
                {summary.sharedPoolLimit > 0
                  ? `฿${fmt(summary.sharedPoolLimit)}`
                  : 'ยังไม่ตั้ง'}
              </strong>
            </span>
            <span>
              ใช้ไปรวม 3 บัตร:{' '}
              <strong className="text-orange-700">
                ฿{fmt(summary.sharedPoolUsed)}
              </strong>
            </span>
            <span>
              คงเหลือร่วม:{' '}
              <strong
                className={
                  summary.sharedPoolLimit <= 0
                    ? 'text-slate-400'
                    : summary.sharedPoolAvailable < 0
                    ? 'text-rose-600'
                    : 'text-[#006A63]'
                }
              >
                {summary.sharedPoolLimit > 0
                  ? `฿${fmt(summary.sharedPoolAvailable)}`
                  : '-'}
              </strong>
              {summary.sharedPoolLimit > 0 && (
                <span className="text-slate-500">
                  {' '}
                  ({summary.sharedPoolPct.toFixed(1)}%)
                </span>
              )}
            </span>
            {summary.sharedMetrics[0] && (
              <button
                type="button"
                onClick={() => openSingleEdit(summary.sharedMetrics[0])}
                className="font-heading font-semibold text-[#006A63] hover:underline py-1 inline-flex items-center"
              >
                แก้ไขวงเงินร่วม
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Clean Section Switcher for Credit Cards */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid grid-cols-3 sm:inline-flex w-full sm:w-auto items-center gap-1 p-1 bg-white border border-slate-200 rounded-xl">
          <button
            type="button"
            onClick={() => setCardSectionTab('cards')}
            className={`px-2 sm:px-3.5 py-2 sm:py-1.5 text-[11px] sm:text-xs font-heading font-semibold rounded-lg text-center transition ${
              cardSectionTab === 'cards'
                ? 'bg-[#006A63] text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <span className="sm:hidden">รายการบัตร ({cards.length})</span>
            <span className="hidden sm:inline">
              รายการบัตร {cards.length} ใบ &amp; ผ่อน 0%
            </span>
          </button>
          <button
            type="button"
            onClick={() => setCardSectionTab('allocator')}
            className={`px-2 sm:px-3.5 py-2 sm:py-1.5 text-[11px] sm:text-xs font-heading font-semibold rounded-lg text-center transition ${
              cardSectionTab === 'allocator'
                ? 'bg-[#006A63] text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <span className="sm:hidden">
              แบ่งจ่าย &amp; ขั้นต่ำ
              {allocationPlan.minimumPayingCount > 0
                ? ` (${allocationPlan.minimumPayingCount})`
                : ''}
            </span>
            <span className="hidden sm:inline">
              แบ่งเงินจ่าย &amp; แนะนำเหนือขั้นต่ำ
              {allocationPlan.minimumPayingCount > 0
                ? ` (${allocationPlan.minimumPayingCount} ขั้นต่ำ)`
                : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setCardSectionTab('analytics')}
            className={`px-2 sm:px-3.5 py-2 sm:py-1.5 text-[11px] sm:text-xs font-heading font-semibold rounded-lg text-center transition ${
              cardSectionTab === 'analytics'
                ? 'bg-[#006A63] text-white'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <span className="sm:hidden">เปรียบเทียบ &amp; หนี้</span>
            <span className="hidden sm:inline">
              เปรียบเทียบ &amp; ตารางปลดหนี้
            </span>
          </button>
        </div>
      </div>

      {cardImportFeedback && (
        <div className="rounded-lg bg-[#E6F3F2] border border-[#006A63]/25 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm font-heading text-[#004D48]">
          <div className="flex items-center gap-2 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-[#006A63] shrink-0" />
            <span>{cardImportFeedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setCardImportFeedback('')}
            className="text-xs font-semibold hover:underline shrink-0"
          >
            ปิด
          </button>
        </div>
      )}

      {/* Credit Cards Grid */}
      {cardSectionTab === 'cards' && (
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 sm:gap-5">
        {cardMetrics.map((cm, idx) => {
          const { card, linkedExpense } = cm;
          const isOverLimit =
            cm.creditLimit > 0 && cm.sharedUsedTotal > cm.creditLimit;
          const ownBarPct =
            cm.creditLimit > 0
              ? Math.min(100, Math.max(0, cm.ownUtilizationPct))
              : cm.usedAmount > 0
              ? 100
              : 0;
          const otherBarPct =
            cm.isSharedLimit && cm.creditLimit > 0
              ? Math.min(
                  Math.max(0, 100 - ownBarPct),
                  Math.max(0, (cm.otherSharedUsedAmount / cm.creditLimit) * 100)
                )
              : 0;

          const ownBarColor =
            cm.creditLimit <= 0
              ? 'bg-slate-300'
              : isOverLimit || cm.utilizationPct >= 90
              ? 'bg-rose-600'
              : cm.utilizationPct >= 70
              ? 'bg-amber-600'
              : 'bg-[#006A63]';

          return (
            <article
              key={card.id}
              className="bg-white rounded-xl border border-slate-200 overflow-hidden flex flex-col justify-between"
            >
              <div>
                {/* Card Visual Header */}
                <div
                  className="px-4 py-3.5 sm:px-5 sm:py-4 text-white"
                  style={{ backgroundColor: card.accentColor }}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-[11px] text-white/75 font-heading flex items-center gap-1.5">
                        <span>
                          {String(idx + 1).padStart(2, '0')} · {card.issuerLabel}
                        </span>
                        {cm.isSharedLimit && (
                          <span className="text-white/90 font-medium">
                            · วงเงินร่วม 1–3
                          </span>
                        )}
                        {card.isCustom && (
                          <span className="text-white/90 font-medium">
                            · เพิ่มเอง
                          </span>
                        )}
                      </div>
                      <h2 className="text-lg font-heading font-bold tracking-tight truncate mt-0.5">
                        {card.name}
                      </h2>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[11px] text-white/75 font-heading">
                        ระยะเวลาปลดหนี้
                      </div>
                      <div className="text-sm font-num font-bold whitespace-nowrap mt-0.5">
                        {formatPayoffBadgeText(cm)}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 pt-2 border-t border-white/15 flex items-center justify-between text-xs text-white/85 gap-2">
                    <button
                      type="button"
                      onClick={() => openLinkExpenseModal(cm)}
                      className="inline-flex items-center gap-1 min-w-0 text-left hover:text-white hover:underline transition"
                      title="คลิกเพื่อเลือกหรือเชื่อมต่อรายการจ่ายในหน้ารายรับ-รายจ่าย"
                    >
                      <Link2 className="w-3.5 h-3.5 shrink-0 opacity-90" />
                      <span className="truncate">
                        {linkedExpense
                          ? `เชื่อมกับ: ${linkedExpense.name} (${linkedExpense.note || '-'})`
                          : 'ยังไม่ได้เชื่อมรายการจ่าย (กดเพื่อเชื่อม)'}
                      </span>
                    </button>
                    {cm.paidToDateAmount > 0 && (
                      <span className="font-num whitespace-nowrap shrink-0 text-white/95">
                        จ่ายแล้วรวม ฿{fmtCompact(cm.paidToDateAmount)}
                      </span>
                    )}
                  </div>
                </div>

                {/* Card Figures */}
                <div className="p-4 sm:p-5 space-y-3.5 sm:space-y-4">
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <div className="text-[11px] font-heading text-slate-500">
                        {cm.isSharedLimit ? 'วงเงินร่วม (1-3)' : 'วงเงินที่ตั้งไว้'}
                      </div>
                      {cm.creditLimit > 0 ? (
                        <div className="text-sm font-num font-bold text-slate-900 mt-0.5">
                          ฿{fmtCompact(cm.creditLimit)}
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openSingleEdit(cm)}
                          className="text-xs font-heading font-semibold text-[#006A63] hover:underline mt-0.5 text-left"
                        >
                          + ตั้งวงเงิน
                        </button>
                      )}
                    </div>

                    <div>
                      <div className="text-[11px] font-heading text-slate-500">
                        ยอดที่ใช้ไป (ใบนี้)
                      </div>
                      <div className="text-sm font-num font-bold text-orange-700 mt-0.5">
                        ฿{fmt(cm.usedAmount)}
                      </div>
                      {cm.installmentsDeductedTotal > 0 && (
                        <div className="text-[10px] font-num text-slate-500 mt-0.5 leading-tight">
                          ทั่วไป ฿{fmtCompact(cm.generalUsedAmount)} + ผ่อน ฿
                          {fmtCompact(cm.installmentsDeductedTotal)}
                        </div>
                      )}
                    </div>

                    <div className="text-right">
                      <div className="text-[11px] font-heading text-slate-500">
                        {cm.isSharedLimit ? 'คงเหลือร่วม' : 'คงเหลือใช้ได้'}
                      </div>
                      <div
                        className={`text-sm font-num font-bold mt-0.5 ${
                          cm.creditLimit <= 0
                            ? 'text-slate-400'
                            : isOverLimit
                            ? 'text-rose-600'
                            : 'text-[#006A63]'
                        }`}
                      >
                        {cm.creditLimit > 0 ? `฿${fmt(cm.availableLimit)}` : '-'}
                      </div>
                    </div>
                  </div>

                  {/* Utilization Progress Bar */}
                  <div>
                    <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden flex">
                      <div
                        className={`h-full transition-all duration-300 ${ownBarColor}`}
                        style={{ width: `${ownBarPct}%` }}
                        title={`บัตรนี้ใช้ไป ฿${fmt(cm.usedAmount)}`}
                      />
                      {otherBarPct > 0 && (
                        <div
                          className="h-full bg-amber-400 transition-all duration-300"
                          style={{ width: `${otherBarPct}%` }}
                          title={`บัตรร่วมอื่นในกลุ่ม 1-3 ใช้ไป ฿${fmt(cm.otherSharedUsedAmount)}`}
                        />
                      )}
                    </div>
                    <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 gap-2">
                      <span className="font-num truncate">
                        {cm.creditLimit > 0
                          ? cm.isSharedLimit
                            ? `รวม 3 บัตร ฿${fmtCompact(cm.sharedUsedTotal)} (${cm.utilizationPct.toFixed(1)}%)${
                                isOverLimit ? ' เกินวงเงิน' : ''
                              }`
                            : `ใช้วงเงิน ${cm.utilizationPct.toFixed(1)}%${
                                isOverLimit ? ' (เกินวงเงิน)' : ''
                              }`
                          : 'ยังไม่ได้ตั้งวงเงินบัตร'}
                      </span>
                      {card.balanceMode === 'custom' ? (
                        <button
                          type="button"
                          onClick={() => handleResetToScheduleMode(card.id)}
                          className="inline-flex items-center gap-1 font-heading text-[#006A63] hover:underline whitespace-nowrap shrink-0"
                          title="เปลี่ยนกลับไปคำนวณอัตโนมัติจากตารางรายจ่าย"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>ใช้ยอดตามตาราง</span>
                        </button>
                      ) : (
                        <span className="font-heading whitespace-nowrap shrink-0">
                          รวมตามตารางจ่าย
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Direct Editable Fields: ยอดที่ใช้ไป & ยอดที่จ่ายในเดือนนั้น */}
                  <div className="pt-3 border-t border-slate-100 grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor={`card-used-${card.id}`}
                        className="block text-[11px] font-heading font-medium text-slate-600 mb-1"
                      >
                        {cm.installmentsDeductedTotal > 0
                          ? 'ยอดใช้จ่ายอื่น (ไม่รวมผ่อน)'
                          : 'ยอดที่ใช้ไป (บาท)'}
                      </label>
                      <CardInlineNumberInput
                        id={`card-used-${card.id}`}
                        ariaLabel={
                          cm.installmentsDeductedTotal > 0
                            ? `ยอดใช้จ่ายอื่นไม่รวมผ่อนของ${card.name}`
                            : `ยอดที่ใช้ไปของ${card.name}`
                        }
                        value={cm.generalUsedAmount}
                        onCommit={(val) => handleInlineUsedChange(card.id, val)}
                        className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num font-semibold text-orange-700 bg-white focus:outline-none focus:border-[#006A63]"
                      />
                      {cm.installmentsDeductedTotal > 0 && (
                        <div className="text-[10px] font-num text-slate-500 mt-1 leading-tight">
                          + ผ่อน ฿{fmtCompact(cm.installmentsDeductedTotal)} = รวม ฿
                          {fmtCompact(cm.usedAmount)}
                        </div>
                      )}
                    </div>

                    <div>
                      <label
                        htmlFor={`card-month-pay-${card.id}`}
                        className="block text-[11px] font-heading font-medium text-slate-600 mb-1"
                      >
                        ยอดที่จ่ายเดือน {m} (บาท)
                      </label>
                      <CardInlineNumberInput
                        id={`card-month-pay-${card.id}`}
                        ariaLabel={`ยอดที่จ่ายเดือน ${m} ของ${card.name}`}
                        value={cm.activeMonthPayment}
                        onCommit={(val) =>
                          handleInlineMonthPaymentChange(card.id, val)
                        }
                        className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num font-semibold text-slate-900 bg-white focus:outline-none focus:border-[#006A63]"
                      />
                    </div>
                  </div>

                  {/* Installments Tracker: บัตรนี้ติดผ่อนอะไรอยู่ / กี่เดือน / เดือนละเท่าไหร่ / ผ่อน 0% */}
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-heading font-semibold text-slate-800">
                        ติดผ่อนอะไรอยู่ ({cm.installments.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => openAddInstallment(cm)}
                        className="inline-flex items-center gap-1 text-xs font-heading font-semibold text-[#006A63] hover:text-[#004D48] hover:underline whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>เพิ่มรายการผ่อน 0%</span>
                      </button>
                    </div>

                    {cm.installments.length === 0 ? (
                      <div className="text-[11px] text-slate-400 font-heading">
                        ยังไม่มีรายการผ่อน 0% ที่ระบุไว้ในบัตรนี้
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {cm.installments.map((inst) => (
                          <div key={inst.id} className="py-2 first:pt-1 last:pb-0">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-heading font-semibold text-slate-900 truncate">
                                  {inst.itemName}{' '}
                                  <span className="text-[11px] font-medium text-[#006A63]">
                                    {inst.isZeroInterest ? '· ผ่อน 0%' : '· ผ่อนปกติ'}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 font-num mt-0.5">
                                  งวดที่ {inst.paidMonths}/{inst.totalMonths} ·{' '}
                                  {inst.remainingMonths === 0 ? (
                                    <span className="text-[#0F766E] font-heading font-medium">
                                      ผ่อนครบแล้ว
                                    </span>
                                  ) : (
                                    <>
                                      เหลือ{' '}
                                      <strong className="text-slate-700">
                                        {inst.remainingMonths}
                                      </strong>{' '}
                                      ด.
                                      {inst.estimatedEndMonth
                                        ? ` (หมด ${inst.estimatedEndMonth})`
                                        : ''}
                                      {' · '}ค้าง ฿{fmtCompact(inst.remainingBalance)}
                                    </>
                                  )}
                                </div>
                              </div>

                              <div className="text-right shrink-0">
                                <div className="text-xs font-num font-bold text-slate-900">
                                  ฿{fmt(inst.monthlyAmount)}/ด.
                                </div>
                                <div className="flex items-center justify-end gap-1 mt-1">
                                  {inst.remainingMonths > 0 && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handleIncrementInstallmentPaid(cm, inst)
                                      }
                                      className="text-[11px] font-heading font-semibold text-[#006A63] bg-[#E6F3F2]/70 sm:bg-transparent hover:underline px-2 py-1 rounded whitespace-nowrap"
                                      title="บันทึกว่าผ่อนเพิ่มแล้ว 1 งวด"
                                    >
                                      +1 งวด
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => openEditInstallment(cm, inst)}
                                    className="text-slate-400 hover:text-slate-700 p-1.5 rounded hover:bg-slate-100"
                                    aria-label={`แก้ไขรายการผ่อน ${inst.itemName}`}
                                  >
                                    <Pencil className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleDeleteInstallment(card.id, inst.id)
                                    }
                                    className="text-slate-400 hover:text-rose-600 p-1.5 rounded hover:bg-rose-50"
                                    aria-label={`ลบรายการผ่อน ${inst.itemName}`}
                                  >
                                    <Trash2 className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                        ))}
                        {cm.activeInstallmentsCount > 0 && (
                          <div className="pt-2 flex items-center justify-between text-[11px] font-num text-slate-600">
                            <span className="font-heading">รวมยอดผ่อน 0% คงเหลือ</span>
                            <span>
                              เดือนละ{' '}
                              <strong className="text-slate-900">
                                ฿{fmt(cm.installmentsMonthlyTotal)}
                              </strong>{' '}
                              · คงเหลือ{' '}
                              <strong className="text-orange-700">
                                ฿{fmt(cm.installmentsRemainingTotal)}
                              </strong>
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Payment Status & Payoff Forecast */}
                  <div className="pt-2.5 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-heading text-slate-600">
                        สถานะจ่ายเดือน {m}
                      </span>
                      {linkedExpense && cm.activeMonthPayment > 0 ? (
                        <button
                          type="button"
                          onClick={() => onTogglePaid(linkedExpense.id)}
                          className={`inline-flex items-center gap-1 text-xs font-heading font-medium px-2.5 py-1.5 sm:py-1 rounded-md transition whitespace-nowrap ${
                            cm.isActiveMonthPaid
                              ? 'bg-emerald-50 text-[#0F766E] hover:bg-emerald-100'
                              : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
                          }`}
                        >
                          {cm.isActiveMonthPaid ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>จ่ายแล้ว ฿{fmt(cm.activeMonthPayment)}</span>
                            </>
                          ) : (
                            <>
                              <Clock className="w-3.5 h-3.5" />
                              <span>รอจ่าย ฿{fmt(cm.activeMonthPayment)}</span>
                            </>
                          )}
                        </button>
                      ) : linkedExpense ? (
                        <span className="text-xs text-slate-400 font-heading">
                          ยังไม่มียอดจ่ายเดือนนี้
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => openLinkExpenseModal(cm)}
                          className="inline-flex items-center gap-1 text-xs font-heading font-medium text-[#006A63] hover:underline py-1"
                        >
                          <Link2 className="w-3.5 h-3.5" />
                          <span>เชื่อมรายการจ่ายเดือนนี้</span>
                        </button>
                      )}
                    </div>

                    <div className="text-xs text-slate-600 font-heading flex items-start justify-between gap-2">
                      <span>คาดการณ์ปิดหนี้</span>
                      <span className="text-right font-medium text-slate-800">
                        {cm.usedAmount <= 0 ? (
                          <span className="text-[#0F766E]">ไม่มีหนี้ค้าง</span>
                        ) : cm.hasInfiniteOrOpenEnd ? (
                          <span>
                            คงเหลือตามตาราง {cm.remainingMonths} เดือน (ยังไม่ได้ตั้งวันจบงวด)
                          </span>
                        ) : cm.remainingMonths !== null && cm.estimatedEndMonth ? (
                          <span>
                            อีก <span className="font-num font-bold">{cm.remainingMonths}</span> เดือน · หมดภายใน{' '}
                            <span className="text-[#006A63] font-semibold">
                              {cm.estimatedEndMonth}
                            </span>
                          </span>
                        ) : (
                          <span className="text-slate-400">
                            กรอกยอดที่จ่าย/เดือน เพื่อคำนวณ
                          </span>
                        )}
                      </span>
                    </div>

                    {(() => {
                      const allocInfo = allocationItemByCardId.get(card.id);
                      if (!allocInfo || allocInfo.minimumAmount <= 0) return null;
                      const cueExtra =
                        allocInfo.recommendedExtraAboveMin > 0
                          ? allocInfo.recommendedExtraAboveMin
                          : allocInfo.benchmarkExtraAboveMin;
                      const cueTotal =
                        allocInfo.recommendedExtraAboveMin > 0
                          ? allocInfo.recommendedTotal
                          : allocInfo.benchmarkTotal;
                      return (
                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                          <div className="min-w-0 font-heading text-slate-600">
                            <span>
                              ขั้นต่ำ{' '}
                              <strong className="font-num text-slate-900">
                                ฿{fmtCompact(allocInfo.minimumAmount)}
                              </strong>
                            </span>
                            {allocInfo.isPayingMinimum && (
                              <span className="text-amber-700 font-semibold">
                                {' '}
                                · จ่ายขั้นต่ำอยู่
                              </span>
                            )}
                            {cueExtra > 0 && (
                              <div className="text-[11px] font-heading text-[#006A63] font-medium truncate">
                                แนะนำจ่าย ฿{fmtCompact(cueTotal)} (+฿
                                {fmtCompact(cueExtra)} เหนือขั้นต่ำ)
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setCardSectionTab('allocator')}
                            className="shrink-0 text-[11px] font-heading font-semibold text-[#006A63] hover:underline whitespace-nowrap py-1"
                          >
                            จัดสรรเงิน
                          </button>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>

              {/* Card Footer Actions */}
              <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openSingleEdit(cm)}
                    className="inline-flex items-center gap-1 text-xs font-heading font-semibold text-[#006A63] hover:text-[#004D48] px-2.5 py-2 sm:py-1.5 rounded-md hover:bg-[#E6F3F2] transition whitespace-nowrap"
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    <span>
                      {card.isCustom
                        ? 'ตั้งค่าบัตร'
                        : 'ตั้งค่าบัตร'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setCardImportFeedback('');
                      setBillImportCardId(card.id);
                    }}
                    className="inline-flex items-center gap-1 text-xs font-heading font-semibold text-slate-700 bg-white border border-slate-200 hover:border-[#006A63] hover:text-[#006A63] px-2.5 py-2 sm:py-1.5 rounded-md transition whitespace-nowrap"
                    title="อัปโหลดรูปภาพบิลรายเดือนเพื่อบันทึกจำนวนเงินอัตโนมัติ"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#006A63]" />
                    <span>อัพรูปยอดบิล</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => openLinkExpenseModal(cm)}
                    className={`inline-flex items-center gap-1 text-xs font-heading font-semibold px-2.5 py-2 sm:py-1.5 rounded-md transition whitespace-nowrap ${
                      linkedExpense
                        ? 'text-slate-700 bg-white border border-slate-200 hover:border-[#006A63] hover:text-[#006A63]'
                        : 'bg-[#006A63] hover:bg-[#004D48] text-white'
                    }`}
                    title="เชื่อมต่อรายการจ่ายที่ต้องจ่ายในหน้ารายรับ-รายจ่าย"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>
                      {linkedExpense ? 'เปลี่ยนรายการเชื่อม' : 'เชื่อมรายการจ่าย'}
                    </span>
                  </button>

                  {linkedExpense && cm.activeMonthPayment > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        onEditLinkedExpense({
                          ...linkedExpense,
                          amount: cm.activeMonthPayment,
                          isPaid: cm.isActiveMonthPaid,
                        })
                      }
                      className="inline-flex items-center gap-1 text-xs font-heading text-slate-600 hover:text-slate-900 px-2.5 py-2 sm:py-1.5 rounded-md hover:bg-slate-200/70 transition whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>ตั้งค่างวดผ่อน</span>
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>
      )}

      {/* Smart Minimum Payment & Above-Minimum Payment Allocator */}
      {cardSectionTab === 'allocator' && (
        <div className="space-y-4 sm:space-y-5">
          {/* Allocator Controls & Portfolio KPI Strip */}
          <div className="bg-white rounded-xl p-4 sm:p-6 border border-slate-200 space-y-4 sm:space-y-5">
            <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-3">
              <div>
                <h2 className="text-base sm:text-lg font-heading font-bold text-slate-900">
                  ช่วยจัดสรรเงินจ่ายบัตรขั้นต่ำให้สมดุลกับรายจ่ายอื่น ({m})
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                  หักรายจ่ายจำเป็นและรายจ่ายอื่นที่ไม่ใช่บัตรเครดิตของเดือน {m} ก่อน เพื่อดูงบจ่ายบัตรที่เหลือจริง แล้วค่อยแนะนำยอดจ่ายเพิ่มเหนือขั้นต่ำอย่างสมเหตุสมผล
                </p>
              </div>
              <button
                type="button"
                onClick={handleApplyAllRecommendations}
                className="inline-flex items-center justify-center gap-1.5 bg-[#006A63] hover:bg-[#004D48] text-white font-heading text-xs sm:text-sm font-semibold px-4 py-2.5 min-h-[42px] sm:min-h-0 rounded-lg transition whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-4 h-4" />
                <span>นำยอดแนะนำทั้งหมดไปใช้ในเดือน {m}</span>
              </button>
            </div>

            {/* Reality Check: Income minus Non-Card Expenses & Reserve Buffer */}
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 sm:p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-heading font-bold text-slate-800">
                  1) กันเงินสำหรับรายจ่ายอื่นเดือน {m} ก่อนแบ่งจ่ายบัตร
                </div>
                {cashflowCtx.topNonCardExpenses.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowOtherExpensesList((prev) => !prev)}
                    className="text-xs font-heading font-semibold text-[#006A63] hover:underline"
                  >
                    {showOtherExpensesList
                      ? 'ซ่อนรายการรายจ่ายอื่น'
                      : `ดูรายการรายจ่ายอื่น (${cashflowCtx.nonCardCount} รายการ)`}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="bg-white rounded-lg border border-slate-200/80 p-2.5">
                  <div className="text-[11px] font-heading text-slate-500">
                    รายรับรวมเดือน {m}
                  </div>
                  <div className="text-sm sm:text-base font-num font-bold text-slate-900 mt-0.5">
                    ฿{fmt(cashflowCtx.totalAvailableIncome)}
                  </div>
                  <div className="text-[10px] font-heading text-slate-400 mt-0.5">
                    รวมยอดยกมาสุทธิแล้ว
                  </div>
                </div>

                <div className="bg-white rounded-lg border border-slate-200/80 p-2.5">
                  <div className="text-[11px] font-heading text-slate-500">
                    หัก รายจ่ายอื่น ({cashflowCtx.nonCardCount} รายการ)
                  </div>
                  <div className="text-sm sm:text-base font-num font-bold text-orange-700 mt-0.5">
                    -฿{fmt(cashflowCtx.nonCardExpensesTotal)}
                  </div>
                  <div className="text-[10px] font-num text-slate-500 mt-0.5">
                    จ่ายแล้ว ฿{fmtCompact(cashflowCtx.nonCardPaidTotal)} · รอจ่าย ฿
                    {fmtCompact(cashflowCtx.nonCardUnpaidTotal)}
                  </div>
                </div>

                <div className="bg-white rounded-lg border border-slate-200/80 p-2.5">
                  <label
                    htmlFor="alloc-reserve-buffer"
                    className="block text-[11px] font-heading text-slate-500 mb-1"
                  >
                    กันเงินสำรองติดกระเป๋า (บาท)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="alloc-reserve-buffer"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="100"
                      value={allocReserveInput}
                      onChange={(e) => setAllocReserveInput(e.target.value)}
                      placeholder="0"
                      className="w-24 border border-slate-300 rounded px-2 py-1 text-xs font-num font-semibold text-slate-900 bg-white focus:outline-none focus:border-[#006A63]"
                    />
                    <div className="flex flex-wrap gap-1">
                      {['0', '500', '1000'].map((buf) => (
                        <button
                          key={buf}
                          type="button"
                          onClick={() => setAllocReserveInput(buf)}
                          className={`px-1.5 py-0.5 rounded text-[10px] font-num border transition ${
                            allocReserveInput === buf
                              ? 'border-[#006A63] bg-[#E6F3F2] text-[#006A63] font-semibold'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {buf === '0' ? 'ไม่กันเพิ่ม' : fmtCompact(Number(buf))}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-lg border border-slate-200/80 p-2.5">
                  <div className="text-[11px] font-heading text-slate-500">
                    เพดานงบจ่ายบัตรที่เหลือจริง
                  </div>
                  <div
                    className={`text-sm sm:text-base font-num font-bold mt-0.5 ${
                      cashflowCtx.canCoverAllMinimums
                        ? 'text-[#006A63]'
                        : 'text-rose-600'
                    }`}
                  >
                    ฿{fmt(cashflowCtx.affordableCardBudget)}
                  </div>
                  <div className="text-[10px] font-num text-slate-500 mt-0.5">
                    {cashflowCtx.affordableExtraAboveMin > 0
                      ? `เหลือเติมเหนือขั้นต่ำ +฿${fmtCompact(
                          cashflowCtx.affordableExtraAboveMin
                        )}`
                      : cashflowCtx.canCoverAllMinimums
                      ? 'พอดีขั้นต่ำ ไม่มีส่วนเกินเติมเพิ่ม'
                      : `ไม่พอขั้นต่ำ ขาด ฿${fmtCompact(
                          Math.max(
                            0,
                            allocationPlan.totalMinimumRequired -
                              cashflowCtx.rawAffordableAfterOtherExpenses
                          )
                        )}`}
                  </div>
                </div>
              </div>

              {showOtherExpensesList && cashflowCtx.topNonCardExpenses.length > 0 && (
                <div className="bg-white rounded-lg border border-slate-200 p-3 space-y-1.5 text-xs">
                  <div className="font-heading font-semibold text-slate-700">
                    รายจ่ายอื่นสูงสุดที่กันงบไว้ให้ก่อนแบ่งจ่ายบัตร:
                  </div>
                  <div className="divide-y divide-slate-100">
                    {cashflowCtx.topNonCardExpenses.map((exp) => (
                      <div
                        key={`${exp.id}-${exp.name}`}
                        className="py-1.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 font-heading text-slate-700 truncate">
                          {exp.name}{' '}
                          <span className="text-[11px] text-slate-400">
                            · {exp.category}
                            {exp.isCarryOver ? ' · ค้างยกมา' : ''}
                          </span>
                        </div>
                        <div className="shrink-0 font-num font-semibold text-slate-900">
                          ฿{fmt(exp.amount)}{' '}
                          <span
                            className={`text-[10px] font-heading ${
                              exp.isPaid ? 'text-[#0F766E]' : 'text-amber-700'
                            }`}
                          >
                            ({exp.isPaid ? 'จ่ายแล้ว' : 'รอจ่าย'})
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Budget Input + Quick Presets + Strategy Switcher */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-1">
              <div className="lg:col-span-6 space-y-2.5">
                <div className="text-xs font-heading font-semibold text-slate-700">
                  2) โหมดงบประมาณจ่ายบัตรเดือน {m}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 p-1 bg-slate-100 rounded-lg gap-1">
                  <button
                    type="button"
                    onClick={() => setAllocBudgetMode('auto_cashflow')}
                    className={`px-2.5 py-2 sm:py-1.5 text-xs font-heading font-semibold rounded-md transition ${
                      allocBudgetMode === 'auto_cashflow'
                        ? 'bg-white text-[#006A63] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    สมดุลตามรายจ่ายจริง
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllocBudgetMode('extra')}
                    className={`px-2.5 py-2 sm:py-1.5 text-xs font-heading font-semibold rounded-md transition ${
                      allocBudgetMode === 'extra'
                        ? 'bg-white text-[#006A63] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ลองเพิ่มโปะเอง (+฿)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAllocBudgetMode('total');
                      if (allocTotalBudgetInput.trim() === '') {
                        setAllocTotalBudgetInput(
                          String(Math.round(allocationPlan.budgetInput))
                        );
                      }
                    }}
                    className={`px-2.5 py-2 sm:py-1.5 text-xs font-heading font-semibold rounded-md transition ${
                      allocBudgetMode === 'total'
                        ? 'bg-white text-[#006A63] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    กำหนดงบรวมเอง
                  </button>
                </div>

                {allocBudgetMode === 'auto_cashflow' ? (
                  <div className="p-3 rounded-lg border border-slate-200 bg-white text-xs space-y-1">
                    <div className="font-heading font-semibold text-slate-800 flex items-center justify-between gap-2">
                      <span>ใช้งบจ่ายบัตรตามเงินเหลือจริงหลังหักรายจ่ายอื่น</span>
                      <span className="font-num text-sm font-bold text-[#006A63]">
                        ฿{fmt(cashflowCtx.affordableCardBudget)}
                      </span>
                    </div>
                    <p className="text-[11px] font-heading text-slate-500">
                      {cashflowCtx.affordableExtraAboveMin > 0
                        ? `เพียงพอสำหรับขั้นต่ำทุกใบ (฿${fmtCompact(
                            allocationPlan.totalMinimumRequired
                          )}) และเหลือเติมเพิ่มเหนือขั้นต่ำอีก +฿${fmtCompact(
                            cashflowCtx.affordableExtraAboveMin
                          )} โดยเดือนนี้ไม่ติดลบ`
                        : cashflowCtx.canCoverAllMinimums
                        ? `พอดีจ่ายขั้นต่ำรวม (฿${fmtCompact(
                            allocationPlan.totalMinimumRequired
                          )}) จึงยังไม่แนะนำให้โปะเพิ่มเกินตัวในเดือนนี้`
                        : `รายจ่ายอื่นเดือนนี้สูง เหลือจ่ายบัตรได้ ฿${fmtCompact(
                            cashflowCtx.affordableCardBudget
                          )} (ควรปรับลดรายจ่ายอื่นหรือเพิ่มรายรับ ฿${fmtCompact(
                            Math.max(
                              0,
                              allocationPlan.totalMinimumRequired -
                                cashflowCtx.rawAffordableAfterOtherExpenses
                            )
                          )})`}
                    </p>
                  </div>
                ) : allocBudgetMode === 'extra' ? (
                  <div className="space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <div className="relative flex-1">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-num font-bold text-[#006A63]">
                          +฿
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="100"
                          aria-label="เงินเพิ่มสำหรับจ่ายมากกว่าขั้นต่ำ"
                          value={allocExtraInput}
                          onChange={(e) => setAllocExtraInput(e.target.value)}
                          placeholder="เช่น 500"
                          className="w-full border border-slate-300 rounded-lg pl-9 pr-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num font-bold text-[#006A63] focus:outline-none focus:border-[#006A63]"
                        />
                      </div>
                      <span className="text-xs font-num text-slate-500 whitespace-nowrap">
                        งบจัดสรรรวม ={' '}
                        <strong className="text-slate-900">
                          ฿{fmt(allocationPlan.budgetInput)}
                        </strong>
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {['0', '500', '1000', '2000'].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setAllocExtraInput(preset)}
                          className={`px-2.5 py-1.5 min-h-[34px] text-xs font-num font-semibold rounded-md border transition ${
                            allocExtraInput === preset
                              ? 'border-[#006A63] bg-[#E6F3F2] text-[#006A63]'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {preset === '0'
                            ? 'จ่ายแค่ขั้นต่ำ'
                            : `+฿${fmtCompact(Number(preset))}`}
                        </button>
                      ))}
                      {cashflowCtx.affordableExtraAboveMin > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setAllocExtraInput(
                              String(Math.round(cashflowCtx.affordableExtraAboveMin))
                            )
                          }
                          className="px-2.5 py-1.5 min-h-[34px] text-xs font-heading font-semibold rounded-md border border-[#006A63]/40 bg-[#E6F3F2]/70 text-[#006A63] hover:bg-[#E6F3F2] transition"
                        >
                          ตามเงินเหลือจริง (+฿
                          {fmtCompact(cashflowCtx.affordableExtraAboveMin)})
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                      <div className="relative flex-1">
                        <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-num font-bold text-slate-500">
                          ฿
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="100"
                          aria-label="งบประมาณรวมจ่ายบัตรเครดิตต่อเดือน"
                          value={allocTotalBudgetInput}
                          onChange={(e) =>
                            setAllocTotalBudgetInput(e.target.value)
                          }
                          placeholder={String(
                            Math.round(cashflowCtx.affordableCardBudget)
                          )}
                          className="w-full border border-slate-300 rounded-lg pl-8 pr-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num font-bold text-slate-900 focus:outline-none focus:border-[#006A63]"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setAllocTotalBudgetInput(
                            String(Math.round(cashflowCtx.affordableCardBudget))
                          )
                        }
                        className="px-3 py-2 min-h-[42px] sm:min-h-0 text-xs font-heading font-semibold rounded-lg border border-[#006A63]/30 bg-[#E6F3F2]/50 hover:bg-[#E6F3F2] text-[#006A63] whitespace-nowrap"
                      >
                        เท่าเงินเหลือจริง (฿
                        {fmtCompact(cashflowCtx.affordableCardBudget)})
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setAllocTotalBudgetInput(
                            String(Math.round(allocationPlan.totalMinimumRequired))
                          )
                        }
                        className="px-2.5 py-1.5 min-h-[34px] text-xs font-num font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                      >
                        พอดีขั้นต่ำ (฿
                        {fmtCompact(allocationPlan.totalMinimumRequired)})
                      </button>
                      {[500, 1000, 2000].map((addVal) => {
                        const targetTotal = Math.round(
                          allocationPlan.totalMinimumRequired + addVal
                        );
                        return (
                          <button
                            key={addVal}
                            type="button"
                            onClick={() =>
                              setAllocTotalBudgetInput(String(targetTotal))
                            }
                            className="px-2.5 py-1.5 min-h-[34px] text-xs font-num font-medium rounded-md border border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                          >
                            ขั้นต่ำ +฿{fmtCompact(addVal)} (฿
                            {fmtCompact(targetTotal)})
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="lg:col-span-6 space-y-2.5">
                <div className="text-xs font-heading font-semibold text-slate-700">
                  3) กลยุทธ์แบ่งเงินจ่ายเพิ่มเหนือขั้นต่ำ
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {[
                    {
                      id: 'avalanche' as const,
                      title: 'ลดดอกเบี้ยสูงสุด',
                      sub: 'เน้นบัตรดอกเบี้ย % สูงก่อน',
                    },
                    {
                      id: 'snowball' as const,
                      title: 'ปิดบัตรเล็กไว',
                      sub: 'เน้นบัตรยอดค้างน้อยปิดก่อน',
                    },
                    {
                      id: 'balanced' as const,
                      title: 'กระจายช่วยขั้นต่ำ',
                      sub: 'แบ่งโปะทุกใบที่จ่ายขั้นต่ำ',
                    },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAllocStrategy(opt.id)}
                      className={`p-2.5 rounded-lg border text-left transition ${
                        allocStrategy === opt.id
                          ? 'border-[#006A63] bg-[#E6F3F2]/70'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <div
                        className={`text-xs font-heading font-bold ${
                          allocStrategy === opt.id
                            ? 'text-[#006A63]'
                            : 'text-slate-900'
                        }`}
                      >
                        {opt.title}
                      </div>
                      <div className="text-[11px] font-heading text-slate-500 mt-0.5">
                        {opt.sub}
                      </div>
                    </button>
                  ))}
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-heading text-slate-600 cursor-pointer pt-0.5">
                  <input
                    type="checkbox"
                    checked={allocUnpaidOnly}
                    onChange={(e) => setAllocUnpaidOnly(e.target.checked)}
                    className="w-4 h-4 accent-[#006A63] rounded"
                  />
                  <span>คำนวณเฉพาะบัตรที่ยังไม่ได้กด &quot;จ่ายแล้ว&quot; ในเดือน {m}</span>
                </label>
              </div>
            </div>

            {/* 4-Column Unboxed Hairline KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 pt-3.5 border-t border-slate-100">
              <div>
                <div className="text-[11px] sm:text-xs font-heading text-slate-500">
                  ยอดขั้นต่ำรวมทุกบัตร
                </div>
                <div className="text-lg sm:text-2xl font-num font-bold text-slate-900 mt-0.5">
                  ฿{fmt(allocationPlan.totalMinimumRequired)}
                </div>
                <div className="text-[11px] sm:text-xs text-slate-500 mt-0.5 font-heading">
                  บัตรที่จ่ายขั้นต่ำอยู่{' '}
                  <strong className="font-num text-amber-700">
                    {allocationPlan.minimumPayingCount}
                  </strong>{' '}
                  ใบ
                </div>
              </div>

              <div>
                <div className="text-[11px] sm:text-xs font-heading text-slate-500">
                  แบ่งจ่ายบัตรทั้งหมดในแผน
                </div>
                <div
                  className={`text-lg sm:text-2xl font-num font-bold mt-0.5 ${
                    allocationPlan.hasShortfall ||
                    cashflowCtx.isPlanOverAffordableBudget
                      ? 'text-rose-600'
                      : 'text-[#006A63]'
                  }`}
                >
                  ฿{fmt(allocationPlan.totalAllocated)}
                </div>
                <div className="text-[11px] sm:text-xs font-num mt-0.5">
                  {allocationPlan.hasShortfall ? (
                    <span className="text-rose-600 font-semibold">
                      ต่ำกว่าขั้นต่ำรวม -฿
                      {fmt(Math.abs(allocationPlan.budgetGapOrSurplus))}
                    </span>
                  ) : (
                    <span className="text-[#0F766E] font-medium">
                      จ่ายเพิ่มเหนือขั้นต่ำ +฿
                      {fmt(allocationPlan.totalExtraAboveMin)}
                    </span>
                  )}
                </div>
              </div>

              <div>
                <div className="text-[11px] sm:text-xs font-heading text-slate-500">
                  คงเหลือสุทธิหลังรายจ่ายอื่น+บัตร
                </div>
                <div
                  className={`text-lg sm:text-2xl font-num font-bold mt-0.5 ${
                    cashflowCtx.projectedNetAfterPlan < 0
                      ? 'text-rose-600'
                      : 'text-[#0F766E]'
                  }`}
                >
                  ฿{fmt(cashflowCtx.projectedNetAfterPlan)}
                </div>
                <div className="text-[11px] sm:text-xs text-slate-500 mt-0.5 font-heading">
                  {cashflowCtx.projectedNetAfterPlan < 0
                    ? 'ติดลบ (เกินงบหลังหักรายจ่ายอื่น)'
                    : 'มีเงินเพียงพอสำหรับรายจ่ายอื่นทั้งหมด'}
                </div>
              </div>

              <div>
                <div className="text-[11px] sm:text-xs font-heading text-slate-500">
                  ประหยัดดอกเบี้ย / ปิดเร็วขึ้น
                </div>
                <div className="text-lg sm:text-2xl font-num font-bold text-[#0F766E] mt-0.5">
                  ฿{fmt(allocationPlan.totalInterestSaved)}
                </div>
                <div className="text-[11px] sm:text-xs text-slate-500 mt-0.5 font-num">
                  {allocationPlan.maxMonthsSaved > 0
                    ? `เร็วขึ้นสูงสุด ${allocationPlan.maxMonthsSaved} เดือน`
                    : 'เมื่อเติมยอดจ่ายเหนือขั้นต่ำ'}
                </div>
              </div>
            </div>

            {cashflowCtx.isPlanOverAffordableBudget && (
              <div className="p-3 rounded-lg border border-amber-200 bg-amber-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                <div className="flex items-start gap-2 text-amber-900 font-heading">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                  <span>
                    งบจ่ายบัตรในแผนนี้ (<strong className="font-num">฿{fmt(allocationPlan.totalAllocated)}</strong>) เกินเงินที่เหลือจริงหลังหักรายจ่ายอื่นและเงินสำรอง (<strong className="font-num">฿{fmt(cashflowCtx.affordableCardBudget)}</strong>) อยู่{' '}
                    <strong className="font-num">
                      ฿{fmt(cashflowCtx.excessOverAffordableBudget)}
                    </strong>{' '}
                    อาจกระทบรายจ่ายอื่นในเดือน {m}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setAllocBudgetMode('auto_cashflow')}
                  className="shrink-0 px-3 py-1.5 rounded-md bg-white border border-amber-300 text-amber-900 font-heading font-semibold hover:bg-amber-100 whitespace-nowrap"
                >
                  ปรับกลับมาใช้ยอดสมดุลจริง (฿
                  {fmtCompact(cashflowCtx.affordableCardBudget)})
                </button>
              </div>
            )}

            {allocationPlan.hasShortfall && (
              <div className="p-3 rounded-lg border border-rose-200 bg-rose-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs">
                <div className="flex items-start gap-2 text-rose-800 font-heading">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
                  <span>
                    หลังหักรายจ่ายอื่นเดือน {m} (฿{fmt(cashflowCtx.nonCardExpensesTotal)}) เหลืองบสำหรับจ่ายบัตร{' '}
                    <strong className="font-num">
                      ฿{fmt(allocationPlan.budgetInput)}
                    </strong>{' '}
                    ซึ่งยังไม่พอจ่ายขั้นต่ำรวม (฿
                    {fmt(allocationPlan.totalMinimumRequired)}) ขาดอีก{' '}
                    <strong className="font-num">
                      ฿{fmt(Math.abs(allocationPlan.budgetGapOrSurplus))}
                    </strong>{' '}
                    จึงเฉลี่ยยอดตามสัดส่วนขั้นต่ำและยัง ไม่แนะนำให้โปะเพิ่มเกินกำลังเดือนนี้
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAllocBudgetMode('total');
                    setAllocTotalBudgetInput(
                      String(Math.round(allocationPlan.totalMinimumRequired))
                    );
                  }}
                  className="shrink-0 px-3 py-1.5 rounded-md bg-white border border-rose-300 text-rose-700 font-heading font-semibold hover:bg-rose-100 whitespace-nowrap"
                >
                  จำลองจ่ายครบขั้นต่ำ (฿
                  {fmtCompact(allocationPlan.totalMinimumRequired)})
                </button>
              </div>
            )}

            {allocFeedback && (
              <div className="p-3 rounded-lg border border-emerald-200 bg-emerald-50 flex items-center justify-between gap-2 text-xs text-[#0F766E] font-heading">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{allocFeedback}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setAllocFeedback('')}
                  className="text-emerald-700 hover:text-emerald-950 p-1"
                  aria-label="ปิดข้อความแจ้งเตือน"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          {/* Mobile Card Layout (md:hidden) */}
          <div className="md:hidden space-y-3">
            {sortedAllocatorItems.map((item) => {
              const cardObj = cards.find((c) => c.id === item.cardId);
              const targetApplyAmt =
                item.recommendedExtraAboveMin > 0
                  ? item.recommendedTotal
                  : item.isPayingMinimum && item.benchmarkExtraAboveMin > 0
                  ? item.benchmarkTotal
                  : item.recommendedTotal;
              const isAlreadyExact =
                Math.abs(item.currentPayment - item.recommendedTotal) < 0.5;
              return (
                <div
                  key={item.cardId}
                  className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[11px] font-heading text-slate-500 flex items-center gap-1.5">
                        {item.isEligibleForAllocation && item.priorityOrder <= 12 && (
                          <span className="font-num font-bold text-[#006A63]">
                            อันดับ #{item.priorityOrder}
                          </span>
                        )}
                        <span>{item.issuerLabel}</span>
                        {item.isActiveMonthPaid && (
                          <span className="text-[#0F766E] font-semibold">
                            · จ่ายเดือนนี้แล้ว
                          </span>
                        )}
                      </div>
                      <div className="text-base font-heading font-bold text-slate-900 truncate">
                        {item.cardName}
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[11px] font-heading text-slate-500">
                        หนี้คงค้าง
                      </div>
                      <div className="text-sm font-num font-bold text-orange-700">
                        ฿{fmt(item.usedAmount)}
                      </div>
                    </div>
                  </div>

                  {/* Inline Minimum & Interest Settings */}
                  <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
                    <div>
                      <label
                        htmlFor={`alloc-mob-min-${item.cardId}`}
                        className="block text-[11px] font-heading text-slate-600 mb-1"
                      >
                        ขั้นต่ำต่อเดือน (บาท) ·{' '}
                        <span className="text-slate-400">
                          {item.isConfiguredMinimum ? 'กำหนดเอง' : 'ประมาณ'}
                        </span>
                      </label>
                      <CardInlineNumberInput
                        id={`alloc-mob-min-${item.cardId}`}
                        ariaLabel={`ยอดขั้นต่ำต่อเดือนของ${item.cardName}`}
                        value={
                          cardObj?.minimumPayment !== undefined
                            ? cardObj.minimumPayment
                            : item.minimumAmount
                        }
                        onCommit={(val) =>
                          handleUpdateCardMinimumSettings(item.cardId, {
                            minimumPayment: val,
                          })
                        }
                        className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 min-h-[42px] text-base font-num font-semibold text-slate-900 bg-white focus:outline-none focus:border-[#006A63]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor={`alloc-mob-apr-${item.cardId}`}
                        className="block text-[11px] font-heading text-slate-600 mb-1"
                      >
                        ดอกเบี้ย (% ต่อปี)
                      </label>
                      <CardInlineNumberInput
                        id={`alloc-mob-apr-${item.cardId}`}
                        ariaLabel={`อัตราดอกเบี้ยต่อปีของ${item.cardName}`}
                        value={item.interestRatePct}
                        onCommit={(val) =>
                          handleUpdateCardMinimumSettings(item.cardId, {
                            interestRate: val,
                          })
                        }
                        className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 min-h-[42px] text-base font-num font-semibold text-slate-900 bg-white focus:outline-none focus:border-[#006A63]"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-heading text-slate-700 cursor-pointer py-1">
                    <input
                      type="checkbox"
                      checked={item.isPayingMinimum}
                      onChange={(e) =>
                        handleUpdateCardMinimumSettings(item.cardId, {
                          isMinimumPayMode: e.target.checked,
                        })
                      }
                      className="w-4 h-4 accent-[#006A63] rounded"
                    />
                    <span>บัตรนี้กำลังจ่ายขั้นต่ำอยู่</span>
                  </label>

                  {/* Recommendation Box */}
                  <div className="p-3 rounded-lg border border-slate-200 bg-slate-50 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-xs font-heading text-slate-600">
                        ขั้นต่ำ ฿{fmtCompact(item.minimumAmount)} → แนะนำจ่าย
                      </span>
                      <span className="text-base font-num font-bold text-[#006A63]">
                        ฿{fmt(item.recommendedTotal)}
                      </span>
                    </div>

                    {item.recommendedExtraAboveMin > 0 ? (
                      <div className="text-xs font-heading font-semibold text-[#0F766E]">
                        มากกว่าขั้นต่ำ +฿{fmt(item.recommendedExtraAboveMin)}
                        {item.monthsSaved > 0 &&
                          ` · ปิดเร็วขึ้น ${item.monthsSaved} ด. (ประหยัดดอก ฿${fmtCompact(
                            item.interestSaved
                          )})`}
                      </div>
                    ) : item.isPayingMinimum && item.benchmarkExtraAboveMin > 0 ? (
                      <div className="text-xs font-heading text-amber-800">
                        แนะนำเติมมากกว่าขั้นต่ำอีก{' '}
                        <strong className="font-num">
                          +฿{fmt(item.benchmarkExtraAboveMin)}
                        </strong>{' '}
                        (เป็น{' '}
                        <strong className="font-num">
                          ฿{fmt(item.benchmarkTotal)}
                        </strong>
                        ){item.benchmarkMonthsSaved > 0
                          ? ` จะปิดไวขึ้น ${item.benchmarkMonthsSaved} ด. ประหยัดดอก ฿${fmtCompact(
                              item.benchmarkInterestSaved
                            )}`
                          : ''}
                      </div>
                    ) : (
                      <div className="text-xs font-heading text-slate-500">
                        {item.reasonText}
                      </div>
                    )}

                    {item.warningText && (
                      <div className="text-[11px] font-heading text-rose-600 pt-1 border-t border-slate-200/80">
                        {item.warningText}
                      </div>
                    )}
                  </div>

                  {item.isEligibleForAllocation && (
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-xs font-num text-slate-500">
                        ยอดเดือน {m} ปัจจุบัน: ฿{fmt(item.currentPayment)}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyCardRecommendation(
                            item.cardId,
                            targetApplyAmt,
                            item.cardName
                          )
                        }
                        className={`px-3.5 py-2 min-h-[40px] rounded-lg text-xs font-heading font-semibold transition whitespace-nowrap ${
                          isAlreadyExact && item.recommendedExtraAboveMin > 0
                            ? 'border border-emerald-200 bg-emerald-50 text-[#0F766E]'
                            : 'bg-[#006A63] hover:bg-[#004D48] text-white'
                        }`}
                      >
                        {isAlreadyExact && item.recommendedExtraAboveMin > 0
                          ? 'ตรงยอดแนะนำแล้ว'
                          : `ใช้ยอด ฿${fmtCompact(targetApplyAmt)}`}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Desktop High-Density Allocation Table (hidden md:block) */}
          <div className="hidden md:block bg-white rounded-xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-heading font-bold text-slate-900">
                  ตารางแนะนำการแบ่งเงินจ่าย &amp; เติมยอดเหนือขั้นต่ำรายบัตร
                </h3>
                <p className="text-xs text-slate-500">
                  แก้ไขยอดขั้นต่ำ (บาท) อัตราดอกเบี้ย (%) และติ๊กบัตรที่จ่ายขั้นต่ำได้โดยตรงในตาราง
                </p>
              </div>
              <div className="text-xs font-num text-slate-500">
                รวมยอดจ่ายเดิมเดือนนี้ ฿{fmt(allocationPlan.totalCurrentPayment)} →
                แนะนำรวม ฿{fmt(allocationPlan.totalAllocated)}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-heading text-slate-500 uppercase tracking-wide">
                    <th className="py-2.5 pl-5 pr-2 text-left">บัตร / หนี้คงค้าง</th>
                    <th className="py-2.5 px-2 text-left">ขั้นต่ำ/ด. (บาท)</th>
                    <th className="py-2.5 px-2 text-center">ดอกเบี้ย %</th>
                    <th className="py-2.5 px-2 text-center">จ่ายขั้นต่ำอยู่</th>
                    <th className="py-2.5 px-2 text-right">จ่ายปัจจุบัน ({m})</th>
                    <th className="py-2.5 px-2 text-right">แนะนำให้จ่าย</th>
                    <th className="py-2.5 px-2 text-left">ผลลัพธ์ &amp; ความคุ้มค่า</th>
                    <th className="py-2.5 pl-2 pr-5 text-right">ปรับใช้</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {sortedAllocatorItems.map((item) => {
                    const cardObj = cards.find((c) => c.id === item.cardId);
                    const targetApplyAmt =
                      item.recommendedExtraAboveMin > 0
                        ? item.recommendedTotal
                        : item.isPayingMinimum && item.benchmarkExtraAboveMin > 0
                        ? item.benchmarkTotal
                        : item.recommendedTotal;
                    const isAlreadyExact =
                      Math.abs(item.currentPayment - item.recommendedTotal) < 0.5;
                    return (
                      <tr
                        key={item.cardId}
                        className={`hover:bg-slate-50/60 transition ${
                          !item.isEligibleForAllocation ? 'opacity-65' : ''
                        }`}
                      >
                        <td className="py-3 pl-5 pr-2 align-top">
                          <div className="font-heading font-semibold text-slate-900 flex items-center gap-1.5">
                            {item.isEligibleForAllocation &&
                              item.priorityOrder <= 12 && (
                                <span className="font-num text-[11px] font-bold text-[#006A63]">
                                  #{item.priorityOrder}
                                </span>
                              )}
                            <span>{item.cardName}</span>
                          </div>
                          <div className="text-[11px] text-slate-500 font-num mt-0.5">
                            หนี้คงค้าง ฿{fmt(item.usedAmount)}
                            {item.isActiveMonthPaid ? ' · จ่ายเดือนนี้แล้ว' : ''}
                          </div>
                          {item.warningText && (
                            <div className="text-[11px] font-heading text-rose-600 mt-1 max-w-xs">
                              {item.warningText}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-2 align-top">
                          <div className="w-28">
                            <CardInlineNumberInput
                              id={`alloc-desk-min-${item.cardId}`}
                              ariaLabel={`ยอดขั้นต่ำต่อเดือนของ${item.cardName}`}
                              value={
                                cardObj?.minimumPayment !== undefined
                                  ? cardObj.minimumPayment
                                  : item.minimumAmount
                              }
                              onCommit={(val) =>
                                handleUpdateCardMinimumSettings(item.cardId, {
                                  minimumPayment: val,
                                })
                              }
                              className="w-full border border-slate-300 rounded-md px-2 py-1 text-xs font-num font-semibold text-slate-900 bg-white focus:outline-none focus:border-[#006A63]"
                            />
                            <div className="text-[10px] font-heading text-slate-400 mt-0.5">
                              {item.isConfiguredMinimum
                                ? 'กำหนดเอง'
                                : 'ประมาณอัตโนมัติ'}
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-2 align-top text-center">
                          <div className="w-20 mx-auto">
                            <CardInlineNumberInput
                              id={`alloc-desk-apr-${item.cardId}`}
                              ariaLabel={`อัตราดอกเบี้ยต่อปีของ${item.cardName}`}
                              value={item.interestRatePct}
                              onCommit={(val) =>
                                handleUpdateCardMinimumSettings(item.cardId, {
                                  interestRate: val,
                                })
                              }
                              className="w-full border border-slate-300 rounded-md px-2 py-1 text-xs font-num font-semibold text-center text-slate-900 bg-white focus:outline-none focus:border-[#006A63]"
                            />
                            <div className="text-[10px] font-heading text-slate-400 mt-0.5">
                              %/ปี
                            </div>
                          </div>
                        </td>

                        <td className="py-3 px-2 align-top text-center">
                          <label className="inline-flex flex-col items-center gap-1 cursor-pointer pt-1">
                            <input
                              type="checkbox"
                              checked={item.isPayingMinimum}
                              onChange={(e) =>
                                handleUpdateCardMinimumSettings(item.cardId, {
                                  isMinimumPayMode: e.target.checked,
                                })
                              }
                              aria-label={`${item.cardName} จ่ายขั้นต่ำอยู่`}
                              className="w-4 h-4 accent-[#006A63] rounded"
                            />
                            <span
                              className={`text-[10px] font-heading font-medium ${
                                item.isPayingMinimum
                                  ? 'text-amber-700'
                                  : 'text-slate-400'
                              }`}
                            >
                              {item.isPayingMinimum ? 'ขั้นต่ำอยู่' : 'ปกติ'}
                            </span>
                          </label>
                        </td>

                        <td className="py-3 px-2 align-top text-right font-num text-slate-700">
                          ฿{fmt(item.currentPayment)}
                        </td>

                        <td className="py-3 px-2 align-top text-right">
                          <div className="font-num font-bold text-sm text-[#006A63]">
                            ฿{fmt(item.recommendedTotal)}
                          </div>
                          {item.recommendedExtraAboveMin > 0 ? (
                            <div className="text-[11px] font-num font-semibold text-[#0F766E] mt-0.5">
                              +฿{fmt(item.recommendedExtraAboveMin)} เหนือขั้นต่ำ
                            </div>
                          ) : item.isPayingMinimum &&
                            item.benchmarkExtraAboveMin > 0 ? (
                            <div className="text-[11px] font-num font-semibold text-amber-700 mt-0.5">
                              ควรเติม +฿{fmtCompact(item.benchmarkExtraAboveMin)} (฿
                              {fmtCompact(item.benchmarkTotal)})
                            </div>
                          ) : (
                            <div className="text-[10px] font-num text-slate-400 mt-0.5">
                              เท่ากับขั้นต่ำ
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-2 align-top max-w-xs">
                          <div className="text-[11px] font-heading text-slate-700">
                            {item.reasonText}
                          </div>
                          {item.usedAmount > 0 && (
                            <div className="text-[11px] font-num text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                              <span>
                                แค่ขั้นต่ำ:{' '}
                                {item.minOnlyNeverEnds
                                  ? 'ต้นไม่ลด'
                                  : `${item.minOnlyMonths} ด.`}
                              </span>
                              {item.monthsSaved > 0 ? (
                                <span className="inline-flex items-center gap-0.5 text-[#0F766E] font-semibold">
                                  <TrendingDown className="w-3 h-3" />
                                  ปิดไวขึ้น {item.monthsSaved} ด. (ประหยัด ฿
                                  {fmtCompact(item.interestSaved)})
                                </span>
                              ) : item.isPayingMinimum &&
                                item.benchmarkMonthsSaved > 0 ? (
                                <span className="text-amber-700 font-medium">
                                  หากจ่าย ฿{fmtCompact(item.benchmarkTotal)} เร็วขึ้น{' '}
                                  {item.benchmarkMonthsSaved} ด.
                                </span>
                              ) : null}
                            </div>
                          )}
                        </td>

                        <td className="py-3 pl-2 pr-5 align-top text-right">
                          {item.isEligibleForAllocation ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleApplyCardRecommendation(
                                  item.cardId,
                                  targetApplyAmt,
                                  item.cardName
                                )
                              }
                              className={`px-3 py-1.5 rounded-md text-xs font-heading font-semibold transition whitespace-nowrap ${
                                isAlreadyExact &&
                                item.recommendedExtraAboveMin > 0
                                  ? 'border border-emerald-200 bg-emerald-50 text-[#0F766E]'
                                  : 'bg-[#006A63] hover:bg-[#004D48] text-white'
                              }`}
                            >
                              {isAlreadyExact &&
                              item.recommendedExtraAboveMin > 0
                                ? 'ใช้อยู่'
                                : `ใช้ ฿${fmtCompact(targetApplyAmt)}`}
                            </button>
                          ) : (
                            <span className="text-[11px] font-heading text-slate-400">
                              -
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Payoff Comparison Chart & Priority Table */}
      {cardSectionTab === 'analytics' && (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-6">
        <div className="lg:col-span-5 bg-white rounded-xl p-4 sm:p-6 border border-slate-200 flex flex-col">
          <div className="mb-3">
            <h3 className="text-base font-heading font-bold text-slate-900">
              เปรียบเทียบยอดใช้ไปและวงเงินคงเหลือ
            </h3>
            <p className="text-xs text-slate-500">
              บัตร 1–3 แสดงยอดใช้ร่วมกันเทียบกับวงเงินเดียวกันและวงเงินคงเหลือ
            </p>
          </div>
          <div
            className="w-full"
            style={{ height: `${Math.max(260, cards.length * (isCompactViewport ? 42 : 46))}px` }}
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                layout="vertical"
                margin={{
                  top: 8,
                  right: isCompactViewport ? 8 : 16,
                  left: isCompactViewport ? 0 : 8,
                  bottom: 8,
                }}
              >
                <CartesianGrid
                  strokeDasharray="3 3"
                  horizontal={false}
                  stroke="#e2e8f0"
                />
                <XAxis
                  type="number"
                  tick={{ fontSize: isCompactViewport ? 10 : 11, fill: '#64748b' }}
                  tickFormatter={(v) => `฿${fmtCompact(Number(v))}`}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={isCompactViewport ? 76 : 95}
                  tick={{ fontSize: isCompactViewport ? 10 : 12, fill: '#1e293b' }}
                />
                <Tooltip
                  formatter={(value: unknown) => `฿${fmt(Number(value) || 0)}`}
                />
                <Legend wrapperStyle={{ fontSize: isCompactViewport ? '11px' : '12px' }} />
                <Bar
                  dataKey="ใช้ไปแล้วใบนี้"
                  stackId="limit"
                  fill="#EA580C"
                  radius={[0, 0, 0, 0]}
                />
                <Bar
                  dataKey="บัตรร่วมใช้อยู่"
                  stackId="limit"
                  fill="#F59E0B"
                  radius={[0, 0, 0, 0]}
                />
                <Bar
                  dataKey="วงเงินคงเหลือ"
                  stackId="limit"
                  fill="#006A63"
                  radius={[0, 4, 4, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-7 bg-white rounded-xl p-4 sm:p-6 border border-slate-200">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 mb-4">
            <div>
              <h3 className="text-base font-heading font-bold text-slate-900">
                ตารางจัดลำดับระยะเวลาปลดหนี้บัตรเครดิต
              </h3>
              <p className="text-xs text-slate-500">
                เรียงตามบัตรที่ต้องผ่อนนานที่สุดและยอดคงค้างสูงสุดเพื่อวางแผนปิดยอด
              </p>
            </div>
            {summary.longestCard && (
              <div className="text-xs font-heading text-slate-600">
                นานสุด:{' '}
                <span className="font-semibold text-orange-700">
                  {summary.longestCard.card.name} (
                  {summary.longestCard.remainingMonths} เดือน)
                </span>
              </div>
            )}
          </div>

          {/* Mobile Debt Payoff Priority Cards */}
          <div className="md:hidden divide-y divide-slate-200 border border-slate-200 rounded-xl overflow-hidden">
            {sortedForTable.map((cm, rankIdx) => {
              const activeInsts = cm.installments.filter(
                (i) => i.remainingMonths > 0
              );
              return (
                <div key={cm.card.id} className="p-3.5 bg-white space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[10px] font-num font-bold text-slate-400">
                          #{rankIdx + 1}
                        </span>
                        <span className="text-sm font-heading font-bold text-slate-900 truncate">
                          {cm.card.name}
                        </span>
                      </div>
                      {cm.isSharedLimit && (
                        <div className="text-[10px] font-heading text-slate-400">
                          วงเงินร่วม 1–3
                        </div>
                      )}
                      {activeInsts.length > 0 && (
                        <div className="text-[11px] font-heading text-[#006A63] mt-0.5 truncate">
                          {activeInsts[0].isZeroInterest ? 'ผ่อน 0%: ' : 'ผ่อน: '}
                          {activeInsts[0].itemName}
                          {activeInsts.length > 1
                            ? ` (+${activeInsts.length - 1})`
                            : ''}{' '}
                          · ฿{fmtCompact(cm.installmentsMonthlyTotal)}/ด.
                        </div>
                      )}
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-xs font-num font-bold text-slate-900">
                        {cm.usedAmount <= 0
                          ? '0 เดือน'
                          : cm.remainingMonths !== null
                          ? `อีก ${cm.remainingMonths} ด.`
                          : '-'}
                      </div>
                      <div className="text-[10px] font-heading text-slate-500">
                        {cm.usedAmount <= 0
                          ? 'ปิดยอดแล้ว'
                          : cm.hasInfiniteOrOpenEnd
                          ? 'ยังไม่กำหนดจบ'
                          : cm.estimatedEndMonth
                          ? `หมด ${cm.estimatedEndMonth}`
                          : 'รอระบุค่างวด'}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 pt-2 border-t border-slate-100 text-[11px]">
                    <div>
                      <div className="text-slate-400 font-heading">วงเงิน</div>
                      <div className="font-num font-semibold text-slate-700 mt-0.5">
                        {cm.creditLimit > 0 ? `฿${fmtCompact(cm.creditLimit)}` : '-'}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-400 font-heading">ใช้ไป</div>
                      <div className="font-num font-semibold text-orange-700 mt-0.5">
                        ฿{fmt(cm.usedAmount)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-slate-400 font-heading">
                        {cm.isSharedLimit ? 'เหลือร่วม' : 'คงเหลือ'}
                      </div>
                      <div
                        className={`font-num font-semibold mt-0.5 ${
                          cm.creditLimit <= 0
                            ? 'text-slate-400'
                            : cm.availableLimit < 0
                            ? 'text-rose-600'
                            : 'text-[#006A63]'
                        }`}
                      >
                        {cm.creditLimit > 0 ? `฿${fmtCompact(cm.availableLimit)}` : '-'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1.5 border-t border-slate-100">
                    <span className="font-heading text-slate-500">
                      จ่ายเดือน {m}
                    </span>
                    <div className="flex items-center gap-2 font-num">
                      <span className="font-semibold text-slate-900">
                        ฿{fmt(cm.activeMonthPayment)}
                      </span>
                      {cm.activeMonthPayment > 0 && (
                        <span
                          className={`text-[11px] font-heading font-medium ${
                            cm.isActiveMonthPaid
                              ? 'text-[#0F766E]'
                              : 'text-amber-700'
                          }`}
                        >
                          ({cm.isActiveMonthPaid ? 'จ่ายแล้ว' : 'รอจ่าย'})
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="bg-[#006A63] text-white text-xs font-heading">
                  <th className="py-2.5 px-3 rounded-tl-lg">บัตร / ติดผ่อน</th>
                  <th className="py-2.5 px-3 text-right">วงเงิน</th>
                  <th className="py-2.5 px-3 text-right">ยอดที่ใช้ไป</th>
                  <th className="py-2.5 px-3 text-right">คงเหลือ</th>
                  <th className="py-2.5 px-3 text-right whitespace-nowrap">
                    จ่ายเดือน {m}
                  </th>
                  <th className="py-2.5 px-3 text-right">เหลือกี่เดือน</th>
                  <th className="py-2.5 px-3 rounded-tr-lg text-right">
                    คาดว่าหมด
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {sortedForTable.map((cm) => {
                  const activeInsts = cm.installments.filter(
                    (i) => i.remainingMonths > 0
                  );
                  return (
                    <tr key={cm.card.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3 font-medium text-slate-900">
                        <div className="whitespace-nowrap">{cm.card.name}</div>
                        {cm.isSharedLimit && (
                          <div className="text-[10px] font-heading text-slate-400">
                            วงเงินร่วม 1–3
                          </div>
                        )}
                        {activeInsts.length > 0 && (
                          <div className="text-[11px] font-heading text-[#006A63] mt-0.5">
                            {activeInsts[0].isZeroInterest ? 'ผ่อน 0%: ' : 'ผ่อน: '}
                            {activeInsts[0].itemName}
                            {activeInsts.length > 1
                              ? ` (+${activeInsts.length - 1})`
                              : ''}{' '}
                            · ฿{fmtCompact(cm.installmentsMonthlyTotal)}/ด.
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-num text-slate-600">
                        {cm.creditLimit > 0 ? (
                          <div>฿{fmtCompact(cm.creditLimit)}</div>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-num font-semibold text-orange-700">
                        ฿{fmt(cm.usedAmount)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-num font-semibold ${
                          cm.creditLimit <= 0
                            ? 'text-slate-400'
                            : cm.availableLimit < 0
                            ? 'text-rose-600'
                            : 'text-[#006A63]'
                        }`}
                      >
                        {cm.creditLimit > 0 ? (
                          <>
                            <div>฿{fmt(cm.availableLimit)}</div>
                            {cm.isSharedLimit && (
                              <div className="text-[10px] font-heading font-normal text-slate-400">
                                คงเหลือร่วม
                              </div>
                            )}
                          </>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-num text-slate-700">
                        <div>฿{fmt(cm.activeMonthPayment)}</div>
                        {cm.activeMonthPayment > 0 && (
                          <div
                            className={`text-[10px] font-heading ${
                              cm.isActiveMonthPaid
                                ? 'text-[#0F766E]'
                                : 'text-amber-700'
                            }`}
                          >
                            {cm.isActiveMonthPaid ? 'จ่ายแล้ว' : 'รอจ่าย'}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right font-num font-semibold text-slate-900 whitespace-nowrap">
                        {cm.usedAmount <= 0
                          ? '0 เดือน'
                          : cm.remainingMonths !== null
                          ? `${cm.remainingMonths} เดือน`
                          : '-'}
                      </td>
                      <td className="py-2.5 px-3 text-right font-heading text-xs text-slate-600 whitespace-nowrap">
                        {cm.usedAmount <= 0
                          ? 'ปิดยอดแล้ว'
                          : cm.hasInfiniteOrOpenEnd
                          ? 'ยังไม่กำหนดวันจบ'
                          : cm.estimatedEndMonth || '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      )}

      {/* Add / Edit 0% Installment Modal */}
      {instModalMetric && (
        <div
          className="fixed inset-0 bg-slate-900/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 p-2.5 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-t-2xl sm:rounded-xl max-w-md w-full p-4 sm:p-6 border border-slate-200 shadow-lg max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <h3 className="text-base sm:text-lg font-heading font-bold text-slate-900">
                  {editingInstId ? 'แก้ไขรายการผ่อน' : 'เพิ่มรายการผ่อน 0%'} ·{' '}
                  {instModalMetric.card.name}
                </h3>
                <p className="text-xs text-slate-500">
                  ระบุสินค้าหรือรายการที่ติดผ่อน พร้อมจำนวนงวดและยอดผ่อนต่อเดือน
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setInstModalCardId(null);
                  setEditingInstId(null);
                }}
                className="text-slate-400 hover:text-slate-600 p-2 sm:p-1 rounded-md shrink-0"
                aria-label="ปิด"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveInstallment} className="space-y-4">
              <div>
                <label
                  htmlFor="inst-item-name"
                  className="block text-xs font-heading font-medium text-slate-600 mb-1"
                >
                  ติดผ่อนอะไรอยู่
                </label>
                <input
                  id="inst-item-name"
                  type="text"
                  value={instItemName}
                  onChange={(e) => {
                    setInstItemName(e.target.value);
                    setInstError('');
                  }}
                  placeholder="เช่น iPhone 16, ยางรถยนต์, ประกันรถ"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm focus:outline-none focus:border-[#006A63]"
                  autoFocus
                />
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setInstIsZeroInterest(true)}
                  className={`px-2 py-2 sm:py-1.5 text-xs font-heading font-medium rounded-md transition ${
                    instIsZeroInterest
                      ? 'bg-white text-[#006A63] shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ผ่อน 0%
                </button>
                <button
                  type="button"
                  onClick={() => setInstIsZeroInterest(false)}
                  className={`px-2 py-2 sm:py-1.5 text-xs font-heading font-medium rounded-md transition ${
                    !instIsZeroInterest
                      ? 'bg-white text-slate-900 shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  ผ่อนมีดอกเบี้ย / ปกติ
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                <button
                  type="button"
                  onClick={() => setInstCalcMode('total')}
                  className={`px-2 py-2 sm:py-1.5 text-xs font-heading font-medium rounded-md transition ${
                    instCalcMode === 'total'
                      ? 'bg-white text-[#006A63] shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  กรอกยอดรวม (หารงวด)
                </button>
                <button
                  type="button"
                  onClick={() => setInstCalcMode('monthly')}
                  className={`px-2 py-2 sm:py-1.5 text-xs font-heading font-medium rounded-md transition ${
                    instCalcMode === 'monthly'
                      ? 'bg-white text-[#006A63] shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  กรอกค่างวดต่อเดือน
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {instCalcMode === 'total' ? (
                  <div>
                    <label
                      htmlFor="inst-total-price"
                      className="block text-xs font-heading font-medium text-slate-600 mb-1"
                    >
                      ยอดรวมทั้งหมด (บาท)
                    </label>
                    <input
                      id="inst-total-price"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={instTotalPrice}
                      onChange={(e) => {
                        setInstTotalPrice(e.target.value);
                        setInstError('');
                      }}
                      placeholder="เช่น 15000"
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num font-semibold focus:outline-none focus:border-[#006A63]"
                    />
                  </div>
                ) : (
                  <div>
                    <label
                      htmlFor="inst-monthly-amt"
                      className="block text-xs font-heading font-medium text-slate-600 mb-1"
                    >
                      ผ่อนเดือนละ (บาท)
                    </label>
                    <input
                      id="inst-monthly-amt"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={instMonthlyInput}
                      onChange={(e) => {
                        setInstMonthlyInput(e.target.value);
                        setInstError('');
                      }}
                      placeholder="เช่น 1500"
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num font-semibold focus:outline-none focus:border-[#006A63]"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="inst-total-months"
                    className="block text-xs font-heading font-medium text-slate-600 mb-1"
                  >
                    ผ่อนกี่เดือน (ทั้งหมด)
                  </label>
                  <input
                    id="inst-total-months"
                    type="number"
                    inputMode="numeric"
                    min="1"
                    max="120"
                    value={instTotalMonths}
                    onChange={(e) => setInstTotalMonths(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num font-semibold focus:outline-none focus:border-[#006A63]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs font-heading">
                <span className="text-slate-500">เลือกงวดด่วน:</span>
                {['3', '6', '10', '12'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setInstTotalMonths(preset)}
                    className={`px-2.5 py-1.5 min-h-[34px] rounded border font-num transition ${
                      instTotalMonths === preset
                        ? 'border-[#006A63] bg-[#E6F3F2] text-[#006A63] font-semibold'
                        : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {preset} ด.
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="inst-paid-months"
                    className="block text-xs font-heading font-medium text-slate-600 mb-1"
                  >
                    ผ่อนไปแล้ว (เดือน)
                  </label>
                  <input
                    id="inst-paid-months"
                    type="number"
                    inputMode="numeric"
                    min="0"
                    max={instTotalMonths}
                    value={instPaidMonths}
                    onChange={(e) => setInstPaidMonths(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num focus:outline-none focus:border-[#006A63]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="inst-start-month"
                    className="block text-xs font-heading font-medium text-slate-600 mb-1"
                  >
                    เริ่มงวดที่เหลือเดือน
                  </label>
                  <select
                    id="inst-start-month"
                    value={instStartMonth}
                    onChange={(e) => setInstStartMonth(e.target.value)}
                    className="w-full border border-slate-300 rounded-lg px-2.5 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-heading bg-white focus:outline-none focus:border-[#006A63]"
                  >
                    {startMonthOptions.map((mon) => (
                      <option key={mon} value={mon}>
                        {mon}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Live Calculation Preview */}
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                <div className="font-heading font-semibold text-slate-800">
                  {instIsZeroInterest ? 'ผ่อน 0%' : 'ผ่อนชำระ'} เดือนละ{' '}
                  <span className="font-num text-[#006A63]">
                    ฿{fmt(computedInstPreview.monthlyAmount)}
                  </span>{' '}
                  นาน{' '}
                  <span className="font-num">{computedInstPreview.months}</span>{' '}
                  เดือน · ยอดรวม{' '}
                  <span className="font-num">
                    ฿{fmt(computedInstPreview.totalPrice)}
                  </span>
                </div>
                <div className="text-slate-500 font-num">
                  {computedInstPreview.remMonths === 0
                    ? 'ผ่อนครบทั้งหมดแล้ว'
                    : `เหลืองวดที่ต้องจ่ายอีก ${computedInstPreview.remMonths} เดือน (฿${fmt(
                        computedInstPreview.remainingBalance
                      )})${
                        computedInstPreview.endMonth
                          ? ` · คาดว่าหมด ${computedInstPreview.endMonth}`
                          : ''
                      }`}
                </div>
                {instModalMetric.creditLimit > 0 &&
                  instSyncMode !== 'memo_only' &&
                  computedInstPreview.remainingBalance > 0 && (() => {
                    const existingEditingInst = editingInstId
                      ? instModalMetric.installments.find(
                          (i) => i.id === editingInstId
                        )
                      : null;
                    const prevDeducted =
                      existingEditingInst &&
                      existingEditingInst.deductFromLimit !== false
                        ? existingEditingInst.remainingBalance
                        : 0;
                    const projectedAvail =
                      Math.round(
                        (instModalMetric.availableLimit +
                          prevDeducted -
                          computedInstPreview.remainingBalance) *
                          100
                      ) / 100;
                    return (
                      <div className="pt-1 border-t border-slate-200/70 font-heading text-slate-700">
                        วงเงินคงเหลือหลังหักรายการนี้:{' '}
                        <span
                          className={`font-num font-bold ${
                            projectedAvail < 0
                              ? 'text-rose-600'
                              : 'text-[#006A63]'
                          }`}
                        >
                          ฿{fmt(projectedAvail)}
                        </span>
                      </div>
                    );
                  })()}
              </div>

              <div className="space-y-2 pt-1">
                <label className="flex items-start gap-2 text-xs font-heading text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="inst-sync-mode"
                    checked={instSyncMode === 'add_both'}
                    onChange={() => setInstSyncMode('add_both')}
                    className="mt-0.5 accent-[#006A63]"
                  />
                  <span>
                    <strong className="text-slate-900">
                      หักวงเงินบัตรและบวกค่างวดเข้าตารางจ่ายรายเดือน
                    </strong>{' '}
                    (ลดวงเงินคงเหลือทันที ฿
                    {fmtCompact(computedInstPreview.remainingBalance)} และเพิ่มค่างวดเดือนละ ฿
                    {fmtCompact(computedInstPreview.monthlyAmount)})
                  </span>
                </label>
                <label className="flex items-start gap-2 text-xs font-heading text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="inst-sync-mode"
                    checked={instSyncMode === 'limit_only'}
                    onChange={() => setInstSyncMode('limit_only')}
                    className="mt-0.5 accent-[#006A63]"
                  />
                  <span>
                    <strong className="text-slate-900">
                      หักวงเงินบัตรอย่างเดียว
                    </strong>{' '}
                    (ลดวงเงินคงเหลือทันที ฿
                    {fmtCompact(computedInstPreview.remainingBalance)} โดยไม่บวกเข้าตารางจ่ายรายเดือน)
                  </span>
                </label>
                <label className="flex items-start gap-2 text-xs font-heading text-slate-700 cursor-pointer">
                  <input
                    type="radio"
                    name="inst-sync-mode"
                    checked={instSyncMode === 'memo_only'}
                    onChange={() => setInstSyncMode('memo_only')}
                    className="mt-0.5 accent-[#006A63]"
                  />
                  <span>
                    บันทึกชื่อรายการอย่างเดียว (กรณียอดนี้รวมอยู่ใน &quot;ยอดที่ใช้ไป&quot; เดิมแล้ว)
                  </span>
                </label>
              </div>

              {instError && (
                <div className="text-xs font-heading text-rose-600">
                  {instError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setInstModalCardId(null);
                    setEditingInstId(null);
                  }}
                  className="flex-1 sm:flex-none px-4 py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading text-slate-600 hover:bg-slate-100"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="flex-1 sm:flex-none px-5 py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading font-semibold bg-[#006A63] hover:bg-[#004D48] text-white"
                >
                  {editingInstId ? 'บันทึกการแก้ไข' : 'เพิ่มรายการผ่อน'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Single Card Settings Modal */}
      {editingMetric && (
        <div
          className="fixed inset-0 bg-slate-900/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 p-2.5 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-t-2xl sm:rounded-xl max-w-md w-full p-4 sm:p-6 border border-slate-200 shadow-lg max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h3 className="text-base sm:text-lg font-heading font-bold text-slate-900">
                ตั้งค่าบัตร · {editingMetric.card.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingCardId(null)}
                className="text-slate-400 hover:text-slate-600 p-2 sm:p-1 rounded-md shrink-0"
                aria-label="ปิด"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveSingle} className="space-y-4">
              {editingMetric.card.isCustom && (
                <div className="space-y-3 pb-3 border-b border-slate-100">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="single-card-name"
                        className="block text-xs font-heading font-medium text-slate-600 mb-1"
                      >
                        ชื่อบัตรเครดิต
                      </label>
                      <input
                        id="single-card-name"
                        type="text"
                        value={draftCardName}
                        onChange={(e) => {
                          setDraftCardName(e.target.value);
                          setSingleEditError('');
                        }}
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-heading focus:outline-none focus:border-[#006A63]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="single-card-issuer"
                        className="block text-xs font-heading font-medium text-slate-600 mb-1"
                      >
                        ธนาคาร / ผู้ออกบัตร
                      </label>
                      <input
                        id="single-card-issuer"
                        type="text"
                        value={draftCardIssuer}
                        onChange={(e) => setDraftCardIssuer(e.target.value)}
                        placeholder="เช่น SCB, UOB, กรุงศรี"
                        className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-heading focus:outline-none focus:border-[#006A63]"
                      />
                    </div>
                  </div>
                  <div>
                    <div className="text-xs font-heading font-medium text-slate-600 mb-1.5">
                      สีหน้าบัตร
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {CARD_ACCENT_COLORS.map((swatch) => (
                        <button
                          key={swatch.color}
                          type="button"
                          onClick={() => setDraftCardColor(swatch.color)}
                          title={swatch.label}
                          aria-label={swatch.label}
                          className={`w-7 h-7 sm:w-6 sm:h-6 rounded-full transition ${
                            draftCardColor === swatch.color
                              ? 'ring-2 ring-offset-2 ring-slate-900 scale-110'
                              : 'opacity-80 hover:opacity-100'
                          }`}
                          style={{ backgroundColor: swatch.color }}
                        />
                      ))}
                    </div>
                  </div>
                </div>
              )}

              <div>
                <label
                  htmlFor="single-card-limit"
                  className="block text-xs font-heading font-medium text-slate-600 mb-1"
                >
                  {editingMetric.isSharedLimit
                    ? 'วงเงินร่วม บัตร 1–3 ที่ตั้งไว้ (บาท)'
                    : 'วงเงินบัตรที่ตั้งไว้ (บาท)'}
                </label>
                <input
                  id="single-card-limit"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={draftLimit}
                  onChange={(e) => setDraftLimit(e.target.value)}
                  placeholder="เช่น 30000"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num focus:outline-none focus:border-[#006A63]"
                />
                {editingMetric.isSharedLimit && (
                  <p className="text-[11px] text-[#006A63] mt-1 font-heading">
                    บัตรบรูการ์ด, บัตรกสิกร1 และบัตรกสิกร2 ใช้วงเงินเดียวกัน — แก้ไขที่นี่จะอัปเดตทั้ง 3 บัตรให้เท่ากัน
                  </p>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1 gap-2">
                  <label
                    htmlFor="single-card-used"
                    className="block text-xs font-heading font-medium text-slate-600"
                  >
                    {editingMetric.installmentsDeductedTotal > 0
                      ? 'ยอดใช้จ่ายอื่น / ไม่รวมรายการผ่อน (บาท)'
                      : 'ยอดที่ใช้ไป / หนี้คงค้างของใบนี้ (บาท)'}
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setDraftMode((prev) =>
                        prev === 'custom' ? 'schedule' : 'custom'
                      )
                    }
                    className="text-[11px] font-heading font-medium text-[#006A63] hover:underline whitespace-nowrap shrink-0"
                  >
                    {draftMode === 'custom'
                      ? 'สลับไปใช้ยอดตามตาราง'
                      : 'กำลังใช้ยอดตามตาราง'}
                  </button>
                </div>
                <input
                  id="single-card-used"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="0.01"
                  value={draftCustomBalance}
                  onChange={(e) => {
                    setDraftCustomBalance(e.target.value);
                    setDraftMode('custom');
                  }}
                  placeholder="เช่น 12000"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num font-semibold text-orange-700 focus:outline-none focus:border-[#006A63]"
                />
                {editingMetric.installmentsDeductedTotal > 0 && (
                  <p className="text-[11px] font-num text-[#006A63] mt-1 font-medium">
                    รวมยอดที่ใช้ไปทั้งหมด: ฿
                    {fmt(
                      (draftMode === 'custom'
                        ? Math.max(0, Number(draftCustomBalance) || 0)
                        : editingMetric.generalUsedAmount) +
                        editingMetric.installmentsDeductedTotal
                    )}{' '}
                    (ใช้จ่ายอื่น ฿
                    {fmtCompact(
                      draftMode === 'custom'
                        ? Math.max(0, Number(draftCustomBalance) || 0)
                        : editingMetric.generalUsedAmount
                    )}{' '}
                    + ติดผ่อน ฿{fmtCompact(editingMetric.installmentsDeductedTotal)})
                  </p>
                )}
                <p className="text-[11px] text-slate-500 mt-1 font-heading">
                  {draftMode === 'custom'
                    ? `โหมดกำหนดยอดเอง: ระบบจะบวกยอดที่ติดผ่อน 0% ให้อัตโนมัติ ไม่หักหายเมื่อแก้ไขยอดใช้จ่าย`
                    : `โหมดอัตโนมัติ: รวมยอดรอจ่ายทั้งหมดในตาราง (แก้ไขตัวเลขด้านบนเพื่อกำหนดเองได้ทันที)`}
                </p>
              </div>

              <div>
                <label
                  htmlFor="single-card-month-payment"
                  className="block text-xs font-heading font-medium text-slate-600 mb-1"
                >
                  ยอดที่จ่ายในเดือน {m} (บาท)
                </label>
                <div className="flex items-center gap-3">
                  <input
                    id="single-card-month-payment"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={draftMonthPayment}
                    onChange={(e) => setDraftMonthPayment(e.target.value)}
                    placeholder="เช่น 1500"
                    className="flex-1 border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num font-semibold text-slate-900 focus:outline-none focus:border-[#006A63]"
                  />
                  <label className="inline-flex items-center gap-2 text-xs font-heading text-slate-700 cursor-pointer whitespace-nowrap py-2">
                    <input
                      type="checkbox"
                      checked={draftMonthPaid}
                      onChange={(e) => setDraftMonthPaid(e.target.checked)}
                      className="w-4 h-4 accent-[#006A63] rounded"
                    />
                    <span>จ่ายแล้ว</span>
                  </label>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="single-card-min-pay"
                      className="block text-xs font-heading font-medium text-slate-600 mb-1"
                    >
                      ยอดขั้นต่ำต่อเดือน (บาท)
                    </label>
                    <input
                      id="single-card-min-pay"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={draftMinimumPayment}
                      onChange={(e) => setDraftMinimumPayment(e.target.value)}
                      placeholder="ประมาณ 10% ของยอดค้าง"
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num focus:outline-none focus:border-[#006A63]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="single-card-apr"
                      className="block text-xs font-heading font-medium text-slate-600 mb-1"
                    >
                      ดอกเบี้ย (% ต่อปี)
                    </label>
                    <input
                      id="single-card-apr"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      max="100"
                      step="0.1"
                      value={draftInterestRate}
                      onChange={(e) => setDraftInterestRate(e.target.value)}
                      placeholder="เช่น 16"
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num focus:outline-none focus:border-[#006A63]"
                    />
                  </div>
                </div>
                <label className="inline-flex items-center gap-2 text-xs font-heading text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draftIsMinimumPayMode}
                    onChange={(e) => setDraftIsMinimumPayMode(e.target.checked)}
                    className="w-4 h-4 accent-[#006A63] rounded"
                  />
                  <span>
                    บัตรนี้กำลังจ่ายขั้นต่ำอยู่ (แสดงคำแนะนำให้จ่ายมากกว่าขั้นต่ำ)
                  </span>
                </label>
              </div>

              {singleEditError && (
                <div className="text-xs font-heading text-rose-600">
                  {singleEditError}
                </div>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-3 border-t border-slate-100">
                <div>
                  {editingMetric.card.isCustom &&
                    (confirmDeleteCustomCard ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleDeleteCustomCard(editingMetric.card.id)
                          }
                          className="px-3 py-2 sm:py-1.5 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-xs font-heading font-semibold"
                        >
                          ยืนยันลบบัตร
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteCustomCard(false)}
                          className="px-2.5 py-2 sm:py-1.5 rounded-md text-xs font-heading text-slate-500 hover:bg-slate-100"
                        >
                          ไม่ลบ
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteCustomCard(true)}
                        className="inline-flex items-center gap-1 text-xs font-heading font-medium text-rose-600 hover:text-rose-700 hover:underline py-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>ลบบัตรนี้</span>
                      </button>
                    ))}
                </div>
                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={() => setEditingCardId(null)}
                    className="flex-1 sm:flex-none px-4 py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading text-slate-600 hover:bg-slate-100"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    className="flex-1 sm:flex-none px-5 py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading font-semibold bg-[#006A63] hover:bg-[#004D48] text-white"
                  >
                    บันทึกข้อมูลบัตร
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add New Credit Card Modal */}
      {isAddCardModalOpen && (
        <div
          className="fixed inset-0 bg-slate-900/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 p-2.5 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-t-2xl sm:rounded-xl max-w-md w-full p-4 sm:p-6 border border-slate-200 shadow-lg max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <h3 className="text-base sm:text-lg font-heading font-bold text-slate-900">
                  เพิ่มบัตรเครดิตใหม่
                </h3>
                <p className="text-xs text-slate-500">
                  เพิ่มบัตรเข้าพอร์ตเพื่อติดตามวงเงินคงเหลือ ยอดจ่ายรายเดือน และรายการผ่อน 0%
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddCardModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-2 sm:p-1 rounded-md shrink-0"
                aria-label="ปิด"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateCard} className="space-y-4">
              <div>
                <label
                  htmlFor="new-card-name"
                  className="block text-xs font-heading font-medium text-slate-600 mb-1"
                >
                  ชื่อบัตรเครดิต <span className="text-rose-600">*</span>
                </label>
                <input
                  id="new-card-name"
                  type="text"
                  value={newCardName}
                  onChange={(e) => {
                    setNewCardName(e.target.value);
                    setAddCardError('');
                  }}
                  placeholder="เช่น บัตร SCB Up2Me, บัตรกรุงศรี, บัตร UOB"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-heading focus:outline-none focus:border-[#006A63]"
                  autoFocus
                />
              </div>

              <div>
                <label
                  htmlFor="new-card-issuer"
                  className="block text-xs font-heading font-medium text-slate-600 mb-1"
                >
                  ธนาคาร / ผู้ออกบัตร (ไม่บังคับ)
                </label>
                <input
                  id="new-card-issuer"
                  type="text"
                  value={newCardIssuer}
                  onChange={(e) => setNewCardIssuer(e.target.value)}
                  placeholder="เช่น SCB, Krungsri, UOB, Bangkok Bank"
                  className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-heading focus:outline-none focus:border-[#006A63]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="new-card-limit"
                    className="block text-xs font-heading font-medium text-slate-600 mb-1"
                  >
                    วงเงินบัตร (บาท)
                  </label>
                  <input
                    id="new-card-limit"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={newCardLimit}
                    onChange={(e) => setNewCardLimit(e.target.value)}
                    placeholder="เช่น 30000"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num focus:outline-none focus:border-[#006A63]"
                  />
                </div>

                <div>
                  <label
                    htmlFor="new-card-used"
                    className="block text-xs font-heading font-medium text-slate-600 mb-1"
                  >
                    ยอดใช้ไปปัจจุบัน (บาท)
                  </label>
                  <input
                    id="new-card-used"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={newCardUsed}
                    onChange={(e) => setNewCardUsed(e.target.value)}
                    placeholder="เช่น 0"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num font-semibold text-orange-700 focus:outline-none focus:border-[#006A63]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="new-card-month-pay"
                  className="block text-xs font-heading font-medium text-slate-600 mb-1"
                >
                  ยอดที่จ่ายในเดือน {m} (บาท · เชื่อมตารางรายจ่ายให้อัตโนมัติ)
                </label>
                <div className="flex items-center gap-3">
                  <input
                    id="new-card-month-pay"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="0.01"
                    value={newCardMonthPayment}
                    onChange={(e) => setNewCardMonthPayment(e.target.value)}
                    placeholder="เช่น 0"
                    className="flex-1 border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num font-semibold text-slate-900 focus:outline-none focus:border-[#006A63]"
                  />
                  <label className="inline-flex items-center gap-2 text-xs font-heading text-slate-700 cursor-pointer whitespace-nowrap py-2">
                    <input
                      type="checkbox"
                      checked={newCardMonthPaid}
                      onChange={(e) => setNewCardMonthPaid(e.target.checked)}
                      className="w-4 h-4 accent-[#006A63] rounded"
                    />
                    <span>จ่ายแล้ว</span>
                  </label>
                </div>
              </div>

              <div>
                <div className="text-xs font-heading font-medium text-slate-600 mb-1.5">
                  สีหน้าบัตร
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  {CARD_ACCENT_COLORS.map((swatch) => (
                    <button
                      key={swatch.color}
                      type="button"
                      onClick={() => setNewCardColor(swatch.color)}
                      title={swatch.label}
                      aria-label={swatch.label}
                      className={`w-7 h-7 rounded-full transition ${
                        newCardColor === swatch.color
                          ? 'ring-2 ring-offset-2 ring-slate-900 scale-110'
                          : 'opacity-80 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: swatch.color }}
                    />
                  ))}
                </div>
              </div>

              {addCardError && (
                <div className="text-xs font-heading text-rose-600">
                  {addCardError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAddCardModalOpen(false)}
                  className="flex-1 sm:flex-none px-4 py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading text-slate-600 hover:bg-slate-100"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-5 py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading font-semibold bg-[#006A63] hover:bg-[#004D48] text-white"
                >
                  <Plus className="w-4 h-4" />
                  <span>เพิ่มบัตรเครดิต</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Batch Edit All Cards Modal */}
      {isBatchModalOpen && (
        <div
          className="fixed inset-0 bg-slate-900/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 p-2.5 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-t-2xl sm:rounded-xl max-w-3xl w-full p-4 sm:p-6 border border-slate-200 shadow-lg max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-2 mb-4">
              <div>
                <h3 className="text-base sm:text-lg font-heading font-bold text-slate-900">
                  ตั้งค่าวงเงิน ยอดที่ใช้ไป และยอดที่จ่ายเดือน {m} (ทั้ง {cards.length} บัตร)
                </h3>
                <p className="text-xs text-slate-500">
                  บัตร 1–3 (บัตรบรูการ์ด, บัตรกสิกร1, บัตรกสิกร2) ใช้วงเงินร่วมกัน กรอกใบใดใบหนึ่งจะอัปเดตทั้ง 3 ใบเท่ากัน
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsBatchModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-2 sm:p-1 rounded-md shrink-0"
                aria-label="ปิด"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveBatch} className="space-y-3">
              <div className="divide-y divide-slate-200 border border-slate-200 rounded-lg overflow-hidden">
                {cards.map((c, idx) => {
                  const d = batchDrafts[c.id] || {
                    creditLimit: '',
                    balanceMode: 'schedule',
                    customBalance: '',
                    monthPayment: '',
                    minimumPayment: '',
                    interestRate: '16',
                    isMinimumPayMode: false,
                  };
                  const isShared = isSharedLimitCard(c.id);
                  return (
                    <div
                      key={c.id}
                      className="p-3.5 bg-white grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
                    >
                      <div className="sm:col-span-3 flex items-center justify-between sm:block">
                        <div>
                          <div className="text-[11px] text-slate-400 font-heading">
                            บัตรที่ {idx + 1}
                            {isShared ? ' · วงเงินร่วม 1–3' : ''}
                          </div>
                          <div className="text-sm font-heading font-bold text-slate-900">
                            {c.name}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setBatchDrafts((prev) => ({
                              ...prev,
                              [c.id]: {
                                ...d,
                                balanceMode:
                                  d.balanceMode === 'custom'
                                    ? 'schedule'
                                    : 'custom',
                              },
                            }))
                          }
                          className="text-[11px] font-heading text-[#006A63] hover:underline sm:mt-0.5 py-1"
                        >
                          {d.balanceMode === 'custom'
                            ? 'โหมด: กรอกยอดใช้เอง'
                            : 'โหมด: ตามตารางจ่าย'}
                        </button>
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-heading text-slate-500 mb-1">
                          {isShared
                            ? 'วงเงินร่วม 1–3 (บาท)'
                            : 'วงเงินที่ตั้งไว้ (บาท)'}
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          value={d.creditLimit}
                          onChange={(e) =>
                            handleBatchLimitChange(c.id, e.target.value)
                          }
                          placeholder="0"
                          className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num focus:outline-none focus:border-[#006A63]"
                        />
                      </div>

                      <div className="sm:col-span-3">
                        {(() => {
                          const cm = cardMetrics.find((m) => m.card.id === c.id);
                          const instDeducted = cm?.installmentsDeductedTotal || 0;
                          return (
                            <>
                              <label className="block text-[11px] font-heading text-slate-500 mb-1">
                                {instDeducted > 0
                                  ? 'ยอดใช้จ่ายอื่น (ไม่รวมผ่อน)'
                                  : 'ยอดที่ใช้ไป (บาท)'}
                              </label>
                              <input
                                type="number"
                                inputMode="decimal"
                                min="0"
                                step="0.01"
                                value={d.customBalance}
                                onChange={(e) =>
                                  setBatchDrafts((prev) => ({
                                    ...prev,
                                    [c.id]: {
                                      ...d,
                                      balanceMode: 'custom',
                                      customBalance: e.target.value,
                                    },
                                  }))
                                }
                                placeholder="0"
                                className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num font-semibold text-orange-700 focus:outline-none focus:border-[#006A63]"
                              />
                              {instDeducted > 0 && (
                                <div className="text-[10px] font-num text-[#006A63] mt-0.5">
                                  + ผ่อน ฿{fmtCompact(instDeducted)} = รวม ฿
                                  {fmtCompact(
                                    (Math.max(0, Number(d.customBalance) || 0)) +
                                      instDeducted
                                  )}
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </div>

                      <div className="sm:col-span-3">
                        <label className="block text-[11px] font-heading text-slate-500 mb-1">
                          ยอดที่จ่ายเดือน {m} (บาท)
                        </label>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          value={d.monthPayment}
                          onChange={(e) =>
                            setBatchDrafts((prev) => ({
                              ...prev,
                              [c.id]: { ...d, monthPayment: e.target.value },
                            }))
                          }
                          placeholder="0"
                          className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num font-semibold text-slate-900 focus:outline-none focus:border-[#006A63]"
                        />
                      </div>

                      <div className="sm:col-span-12 pt-2 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-12 gap-3 items-center">
                        <div className="sm:col-span-4">
                          <label className="block text-[11px] font-heading text-slate-500 mb-1">
                            ยอดขั้นต่ำ/ด. (บาท)
                          </label>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.01"
                            value={d.minimumPayment}
                            onChange={(e) =>
                              setBatchDrafts((prev) => ({
                                ...prev,
                                [c.id]: { ...d, minimumPayment: e.target.value },
                              }))
                            }
                            placeholder="ประมาณ 10%"
                            className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num focus:outline-none focus:border-[#006A63]"
                          />
                        </div>
                        <div className="sm:col-span-3">
                          <label className="block text-[11px] font-heading text-slate-500 mb-1">
                            ดอกเบี้ย (%/ปี)
                          </label>
                          <input
                            type="number"
                            inputMode="decimal"
                            min="0"
                            step="0.1"
                            value={d.interestRate}
                            onChange={(e) =>
                              setBatchDrafts((prev) => ({
                                ...prev,
                                [c.id]: { ...d, interestRate: e.target.value },
                              }))
                            }
                            placeholder="16"
                            className="w-full border border-slate-300 rounded-lg px-2.5 py-1.5 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num focus:outline-none focus:border-[#006A63]"
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-5 flex items-center pt-1 sm:pt-4">
                          <label className="inline-flex items-center gap-2 text-xs font-heading text-slate-700 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={d.isMinimumPayMode}
                              onChange={(e) =>
                                setBatchDrafts((prev) => ({
                                  ...prev,
                                  [c.id]: {
                                    ...d,
                                    isMinimumPayMode: e.target.checked,
                                  },
                                }))
                              }
                              className="w-4 h-4 accent-[#006A63] rounded"
                            />
                            <span>จ่ายขั้นต่ำอยู่</span>
                          </label>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsBatchModalOpen(false)}
                  className="flex-1 sm:flex-none px-4 py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading text-slate-600 hover:bg-slate-100"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  className="flex-1 sm:flex-none px-5 py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading font-semibold bg-[#006A63] hover:bg-[#004D48] text-white"
                >
                  บันทึกทั้งหมด
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Connect Card to Transaction Expense Modal */}
      {linkModalMetric && (
        <div
          className="fixed inset-0 bg-slate-900/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center z-50 p-2.5 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white rounded-t-2xl sm:rounded-xl max-w-lg w-full p-4 sm:p-6 border border-slate-200 shadow-lg max-h-[92vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h3 className="text-base sm:text-lg font-heading font-bold text-slate-900">
                  เชื่อมรายการจ่าย · {linkModalMetric.card.name}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  เชื่อมต่อบัตรเข้ากับรายการค่าใช้จ่ายที่ต้องจ่ายในหน้ารายรับ-รายจ่าย เพื่อซิงก์ยอดจ่ายและสถานะจ่ายแล้วอัตโนมัติ
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLinkModalCardId(null)}
                className="text-slate-400 hover:text-slate-600 p-2 sm:p-1 rounded-md shrink-0"
                aria-label="ปิด"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Current link info bar */}
            <div className="mb-4 p-3 rounded-lg border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[11px] font-heading text-slate-500">
                  สถานะการเชื่อมต่อปัจจุบัน
                </div>
                {linkModalMetric.linkedExpense ? (
                  <div className="text-xs font-heading font-semibold text-slate-900 truncate mt-0.5">
                    เชื่อมอยู่กับ: {linkModalMetric.linkedExpense.name}
                    {linkModalMetric.linkedExpense.note &&
                    linkModalMetric.linkedExpense.note !== '-'
                      ? ` (${linkModalMetric.linkedExpense.note})`
                      : ''}{' '}
                    ·{' '}
                    <span className="font-num text-[#006A63]">
                      ฿{fmt(Number(linkModalMetric.linkedExpense.amounts?.[m]) || 0)}
                    </span>
                  </div>
                ) : (
                  <div className="text-xs font-heading text-amber-700 font-medium mt-0.5">
                    ยังไม่ได้เชื่อมกับรายการจ่ายใดในหน้ารายรับ-รายจ่าย
                  </div>
                )}
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setLinkModalCardId(null);
                    onSwitchToTransactions();
                  }}
                  className="inline-flex items-center gap-1 text-xs font-heading font-semibold text-[#006A63] hover:underline whitespace-nowrap py-1"
                >
                  <span>ไปหน้ารายรับ-รายจ่าย</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                {linkModalMetric.linkedExpense && (
                  <button
                    type="button"
                    onClick={handleUnlinkExpense}
                    className="inline-flex items-center gap-1 text-xs font-heading font-medium text-rose-600 hover:underline whitespace-nowrap py-1"
                  >
                    <Unlink className="w-3.5 h-3.5" />
                    <span>ยกเลิกเชื่อม</span>
                  </button>
                )}
              </div>
            </div>

            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg mb-4">
              <button
                type="button"
                onClick={() => {
                  setLinkModalTab('existing');
                  setLinkModalError('');
                }}
                className={`px-2.5 sm:px-3 py-2 sm:py-1.5 text-xs font-heading font-semibold rounded-md transition ${
                  linkModalTab === 'existing'
                    ? 'bg-white text-[#006A63] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                เลือกรายการที่มี ({state.expenses.length})
              </button>
              <button
                type="button"
                onClick={() => {
                  setLinkModalTab('new');
                  setLinkModalError('');
                }}
                className={`px-2.5 sm:px-3 py-2 sm:py-1.5 text-xs font-heading font-semibold rounded-md transition ${
                  linkModalTab === 'new'
                    ? 'bg-white text-[#006A63] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                + สร้างรายการใหม่
              </button>
            </div>

            {linkModalTab === 'existing' ? (
              <form onSubmit={handleConfirmLinkExisting} className="space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={linkSearchQuery}
                    onChange={(e) => setLinkSearchQuery(e.target.value)}
                    placeholder="ค้นหารายการในหน้ารายรับ-รายจ่าย..."
                    className="w-full border border-slate-300 rounded-lg pl-9 pr-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-heading focus:outline-none focus:border-[#006A63]"
                  />
                </div>

                {filteredLinkExpenses.length === 0 ? (
                  <div className="py-8 px-4 text-center border border-dashed border-slate-200 rounded-lg space-y-2">
                    <div className="text-xs font-heading text-slate-500">
                      ไม่พบรายการจ่ายที่ตรงกับคำค้นหา
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setLinkModalTab('new');
                        setNewLinkExpName(
                          linkSearchQuery.trim() || linkModalMetric.card.name
                        );
                        setLinkModalError('');
                      }}
                      className="inline-flex items-center gap-1 text-xs font-heading font-semibold text-[#006A63] hover:underline"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>สร้างรายการจ่ายใหม่ชื่อนี้เลย</span>
                    </button>
                  </div>
                ) : (
                  <div className="max-h-64 overflow-y-auto border border-slate-200 rounded-lg divide-y divide-slate-100">
                    {filteredLinkExpenses.map((exp) => {
                      const monthAmt = Number(exp.amounts?.[m]) || 0;
                      const isExpPaid = Boolean(exp.paid?.[m]);
                      const isSelected = selectedLinkExpenseId === exp.id;
                      const linkedCardInfo = expenseLinkedCardMap.get(exp.id);
                      const isLinkedToOther =
                        linkedCardInfo &&
                        linkedCardInfo.cardId !== linkModalMetric.card.id;
                      return (
                        <button
                          key={exp.id}
                          type="button"
                          onClick={() => {
                            setSelectedLinkExpenseId(exp.id);
                            setLinkModalError('');
                          }}
                          className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition ${
                            isSelected
                              ? 'bg-[#E6F3F2] ring-1 ring-inset ring-[#006A63]/30'
                              : 'bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span className="text-sm font-heading font-semibold text-slate-900 truncate">
                                {exp.name}
                              </span>
                              {linkModalMetric.linkedExpense?.id === exp.id && (
                                <span className="text-[10px] font-heading font-semibold text-[#006A63]">
                                  · เชื่อมอยู่
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-heading truncate mt-0.5">
                              {exp.category}
                              {exp.note && exp.note !== '-' ? ` · ${exp.note}` : ''}
                              {isLinkedToOther
                                ? ` · เชื่อมกับ ${linkedCardInfo.cardName} อยู่`
                                : ''}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div className="text-xs font-num font-bold text-slate-900">
                              {monthAmt > 0 ? `฿${fmt(monthAmt)}` : '฿0'}
                            </div>
                            <div
                              className={`text-[10px] font-heading ${
                                monthAmt <= 0
                                  ? 'text-slate-400'
                                  : isExpPaid
                                  ? 'text-[#0F766E]'
                                  : 'text-amber-700'
                              }`}
                            >
                              {monthAmt <= 0
                                ? `เดือน ${m}`
                                : isExpPaid
                                ? 'จ่ายแล้ว'
                                : 'รอจ่าย'}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {selectedLinkExpense &&
                  linkModalMetric.activeMonthPayment > 0 &&
                  (Number(selectedLinkExpense.amounts?.[m]) || 0) <= 0 && (
                    <label className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-xs font-heading text-amber-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={syncCardAmountOnLink}
                        onChange={(e) => setSyncCardAmountOnLink(e.target.checked)}
                        className="mt-0.5 accent-[#006A63]"
                      />
                      <span>
                        นำยอดจ่ายเดือน {m} ของบัตร (฿
                        {fmt(linkModalMetric.activeMonthPayment)}) ไปใส่ในรายการนี้ด้วย
                      </span>
                    </label>
                  )}

                {linkModalError && (
                  <div className="text-xs font-heading text-rose-600">
                    {linkModalError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setLinkModalCardId(null)}
                    className="flex-1 sm:flex-none px-4 py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading text-slate-600 hover:bg-slate-100"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    disabled={selectedLinkExpenseId === null}
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 sm:px-5 py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading font-semibold bg-[#006A63] hover:bg-[#004D48] text-white disabled:opacity-50"
                  >
                    <Link2 className="w-4 h-4" />
                    <span>เชื่อมต่อรายการ</span>
                  </button>
                </div>
              </form>
            ) : (
              <form onSubmit={handleCreateAndLinkExpense} className="space-y-4">
                <div>
                  <label
                    htmlFor="link-new-exp-name"
                    className="block text-xs font-heading font-medium text-slate-600 mb-1"
                  >
                    ชื่อรายการจ่ายในหน้ารายรับ-รายจ่าย{' '}
                    <span className="text-rose-600">*</span>
                  </label>
                  <input
                    id="link-new-exp-name"
                    type="text"
                    value={newLinkExpName}
                    onChange={(e) => {
                      setNewLinkExpName(e.target.value);
                      setLinkModalError('');
                    }}
                    placeholder="เช่น SPayLater, บัตร SCB Up2Me"
                    className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-heading focus:outline-none focus:border-[#006A63]"
                    autoFocus
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="link-new-exp-cat"
                      className="block text-xs font-heading font-medium text-slate-600 mb-1"
                    >
                      หมวดหมู่
                    </label>
                    <select
                      id="link-new-exp-cat"
                      value={newLinkExpCategory}
                      onChange={(e) =>
                        setNewLinkExpCategory(e.target.value as BudgetCategory)
                      }
                      className="w-full border border-slate-300 rounded-lg px-2.5 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-heading bg-white focus:outline-none focus:border-[#006A63]"
                    >
                      {EXPENSE_CATEGORY_OPTIONS.map((opt) => (
                        <option key={opt.name} value={opt.name}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="link-new-exp-note"
                      className="block text-xs font-heading font-medium text-slate-600 mb-1"
                    >
                      หมายเหตุ / รายละเอียด (ไม่บังคับ)
                    </label>
                    <input
                      id="link-new-exp-note"
                      type="text"
                      value={newLinkExpNote}
                      onChange={(e) => setNewLinkExpNote(e.target.value)}
                      placeholder="เช่น ตัดบัญชีวันที่ 5"
                      className="w-full border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-heading focus:outline-none focus:border-[#006A63]"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="link-new-exp-amt"
                    className="block text-xs font-heading font-medium text-slate-600 mb-1"
                  >
                    ยอดที่ต้องจ่ายเดือน {m} (บาท)
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      id="link-new-exp-amt"
                      type="number"
                      inputMode="decimal"
                      min="0"
                      step="0.01"
                      value={newLinkExpAmount}
                      onChange={(e) => setNewLinkExpAmount(e.target.value)}
                      placeholder="0"
                      className="flex-1 border border-slate-300 rounded-lg px-3 py-2 min-h-[42px] sm:min-h-0 text-base sm:text-sm font-num font-semibold text-slate-900 focus:outline-none focus:border-[#006A63]"
                    />
                    <label className="inline-flex items-center gap-2 text-xs font-heading text-slate-700 cursor-pointer whitespace-nowrap py-2">
                      <input
                        type="checkbox"
                        checked={newLinkExpPaid}
                        onChange={(e) => setNewLinkExpPaid(e.target.checked)}
                        className="w-4 h-4 accent-[#006A63] rounded"
                      />
                      <span>จ่ายแล้ว</span>
                    </label>
                  </div>
                </div>

                {linkModalError && (
                  <div className="text-xs font-heading text-rose-600">
                    {linkModalError}
                  </div>
                )}

                <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setLinkModalCardId(null)}
                    className="flex-1 sm:flex-none px-4 py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading text-slate-600 hover:bg-slate-100"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="submit"
                    className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 sm:px-5 py-2 min-h-[42px] sm:min-h-0 rounded-lg text-sm font-heading font-semibold bg-[#006A63] hover:bg-[#004D48] text-white"
                  >
                    <Plus className="w-4 h-4" />
                    <span>สร้างและเชื่อม</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {/* Bill Screenshot Upload & Extraction Modal */}
      <CardBillImportModal
        cardMetric={billImportMetric}
        months={state.months}
        activeMonth={m}
        onClose={() => setBillImportCardId(null)}
        onApply={handleApplyBillImport}
      />
    </section>
  );
};
