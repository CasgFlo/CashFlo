/** Addresses and small helpers for everything counted by the server. The app never works out amounts itself. */
import { addDays } from 'date-fns';
import { formatCurrency, formatShortDate, parseDay, parseServerDate } from './format';
import { plural, t } from './i18n';
import { HorizonKind, SpendingPlan } from './types';

const zone = (() => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
})();

/**
 * Adds the phone's clock: minutes ahead of UTC (Poland in winter: 60) and the name of the time zone.
 * `v=2` says that this version asks about incomes instead of expecting them to be added by themselves.
 */
export const withClock = (path: string) =>
  `${path}${path.includes('?') ? '&' : '?'}v=2&offset=${-new Date().getTimezoneOffset()}${zone ? `&tz=${encodeURIComponent(zone)}` : ''}`;
export const planUrl = () => withClock('/plan');
export const advisorUrl = (path = '') => withClock(`/advisor${path}`);

/** An id for one form. Sending the same form twice then does a thing once. */
export const newOp = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 8)}`;

export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const today = () => isoDay(new Date());
export const inDays = (n: number) => isoDay(addDays(new Date(), n));
export const endOfMonth = (from = new Date()) => isoDay(new Date(from.getFullYear(), from.getMonth() + 1, 1));

/** Rounded down, so the app never promises more than there is. */
export const spendable = (amount: number) => formatCurrency(amount >= 10 ? Math.floor(amount) : amount, { hideZeroDecimals: true });
export const rounded = (amount: number) => formatCurrency(Math.round(amount), { hideZeroDecimals: true });
/** To the cent, but without ",00". */
export const exact = (amount: number) => formatCurrency(amount, { hideZeroDecimals: true });

/** "12 dni do wypłaty", "12 dni do końca planu", "zapas na 30 dni" */
export function daysLabel(plan: Pick<SpendingPlan, 'days_left' | 'horizon' | 'waiting'>): string {
  if (plan.waiting) return t('Czekamy na wypłatę, więc liczymy na {n} dni', { n: plan.days_left });
  const n = plan.days_left;
  const words: Record<HorizonKind, string> = {
    payday: plural(n, ['{n} dzień do wypłaty', '{n} dni do wypłaty', '{n} dni do wypłaty'], ['{n} day to payday', '{n} days to payday']),
    date: plural(n, ['{n} dzień do końca planu', '{n} dni do końca planu', '{n} dni do końca planu'], ['{n} day left in the plan', '{n} days left in the plan']),
    rolling: plural(n, ['Zapas na {n} dzień', 'Zapas na {n} dni', 'Zapas na {n} dni'], ['Buffer for {n} day', 'Buffer for {n} days']),
  };
  return words[plan.horizon];
}

/** "do wypłaty" / "do końca planu": how the time of the plan is called in a sentence. */
export const untilLabel = (plan: Pick<SpendingPlan, 'horizon'>) => (plan.horizon === 'payday' ? t('do wypłaty') : t('do końca planu'));

/** "dzisiaj o 14:32", "wczoraj o 9:05" or "12 sty" */
export function balanceTime(value: string): string {
  const at = parseServerDate(value);
  const time = `${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`;
  const day = isoDay(at);
  if (day === today()) return t('Saldo zaktualizowane dzisiaj o {time}.', { time });
  if (day === inDays(-1)) return t('Saldo zaktualizowane wczoraj o {time}.', { time });
  return t('Saldo zaktualizowane {date}.', { date: formatShortDate(at) });
}

export const shortDay = (value: string) => formatShortDate(parseDay(value));

/** The last day covered by the plan; for a payday, the payday itself. */
export const planEnd = (plan: Pick<SpendingPlan, 'horizon' | 'payday'>) =>
  formatShortDate(plan.horizon === 'payday' ? parseDay(plan.payday) : addDays(parseDay(plan.payday), -1));
