/** The answers of the first setup, kept on the phone until they are sent, so nothing is typed twice. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Horizon, IncomeKind } from './types';
import { inDays } from './plan';
import { emptyIncome, IncomeDraft } from '../components/IncomeForm';

export interface DraftBill {
  key: string;
  name: string;
  amount: string;
  day: string;
  subscription: boolean;
}

/** Money in the account that already has a purpose. */
export interface DraftGoal {
  key: string;
  name: string;
  amount: string;
  target: string;
}

export interface SetupDraft {
  step: number;
  balance: string;
  overdrawn: boolean;
  kind: IncomeKind | null;
  income: IncomeDraft;
  horizon: Horizon | null;
  billsMode: 'total' | 'list';
  billsTotal: string;
  bills: DraftBill[];
  goals: DraftGoal[];
  saving: 'skip' | 'amount' | 'percent';
  aside: string;
  percent: string;
}

const KEY = 'setupDraft2';

export const newDraft = (): SetupDraft => ({
  step: 0, balance: '', overdrawn: false, kind: null, income: emptyIncome(), horizon: { kind: 'date', until: inDays(30) },
  billsMode: 'list', billsTotal: '', bills: [], goals: [], saving: 'skip', aside: '', percent: '10',
});

export async function loadDraft(userId: string): Promise<SetupDraft | null> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(KEY)) || 'null');
    if (saved?.userId !== userId) return null;
    const draft: SetupDraft = { ...newDraft(), ...saved.draft };
    // A day chosen last week may already be over
    if (draft.horizon?.kind === 'date' && (draft.horizon.until ?? '') <= inDays(0)) draft.horizon = { kind: 'date', until: inDays(30) };
    if (draft.income.next && draft.income.next < inDays(0)) draft.income = { ...draft.income, next: null };
    return draft;
  } catch {
    return null;
  }
}
export const saveDraft = (userId: string, draft: SetupDraft) => AsyncStorage.setItem(KEY, JSON.stringify({ userId, draft })).catch(() => {});
export const clearDraft = () => AsyncStorage.removeItem(KEY).catch(() => {});

const atDay = (year: number, month: number, day: number) => new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));

/** The next date with this day of the month; `today` counts only when asked for. */
export function nextDate(day: number, includeToday: boolean, now = new Date()): Date {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const here = atDay(today.getFullYear(), today.getMonth(), day);
  if (here > today || (includeToday && here.getTime() === today.getTime())) return here;
  return atDay(today.getFullYear(), today.getMonth() + 1, day);
}

/** For a bill without a known date: the day before the plan ends, so it is certainly taken off in time. */
export function safeBillDay(end: Date, now = new Date()): number {
  const before = new Date(end.getFullYear(), end.getMonth(), end.getDate() - 1);
  const inMonth = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 27);
  return (before < now ? now : before > inMonth ? inMonth : before).getDate();
}
