/** The answers of the first setup, kept on the phone until they are sent, so nothing is typed twice. */
import AsyncStorage from '@react-native-async-storage/async-storage';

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
  payday: number | null; // day of the month
  income: string; // how much comes on that day
  bills: DraftBill[];
  goals: DraftGoal[];
  aside: string;
}

const KEY = 'setupDraft';

export const emptyDraft: SetupDraft = { step: 0, balance: '', overdrawn: false, payday: null, income: '', bills: [], goals: [], aside: '' };

export async function loadDraft(userId: string): Promise<SetupDraft | null> {
  try {
    const saved = JSON.parse((await AsyncStorage.getItem(KEY)) || 'null');
    return saved?.userId === userId ? { ...emptyDraft, ...saved.draft } : null;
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

export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** For a bill without a known date: the day before payday, so it is certainly taken off in time. */
export function safeBillDay(payday: Date, now = new Date()): number {
  const before = new Date(payday.getFullYear(), payday.getMonth(), payday.getDate() - 1);
  return (before < now ? now : before).getDate();
}
