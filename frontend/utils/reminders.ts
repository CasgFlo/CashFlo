/**
 * Reminders planned on the phone itself. Nothing is sent from a server and no push token is created.
 *
 * They are planned for two weeks ahead and made again at every visit, so an abandoned app goes quiet
 * on its own, and what no longer applies disappears. One evening gets one evening reminder: when the
 * day can be closed it asks about that, otherwise it asks about adding expenses.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { PlanOverview, RecurringPayment, Transaction } from './types';
import { parseDay, parseServerDate } from './format';
import { formatCurrency } from './format';
import { getLanguage, t } from './i18n';
import { track } from './events';

export type ReminderKind = 'daily' | 'closing' | 'bills' | 'income' | 'balance' | 'week' | 'month' | 'risk';
export interface ReminderSettings extends Record<ReminderKind, boolean> {
  hour: number; // of the evening reminder
  every: 1 | 2 | 7; // days between evening reminders
  amounts: boolean; // amounts may be shown on the lock screen
}

export const DEFAULT_HOUR = 20;
export const REMINDER_HOURS = Array.from({ length: 17 }, (_, i) => i + 7); // 7:00 to 23:00
export const hourLabel = (hour: number) => `${hour}:00`;

export const REMINDERS_AVAILABLE = Platform.OS !== 'web';
const KEY = 'reminders';
const PLANNED_KEY = 'remindersPlanned';
const PROMPT_KEY = 'reminderPromptDone';
const CHANNEL = 'reminders';
const MAX_BILLS = 20;
const DAYS_AHEAD = 14;
const BILL_HOUR = 18;
const MORNING = 9;
const BALANCE_DAYS = 14;
const KINDS: ReminderKind[] = ['daily', 'closing', 'bills', 'income', 'balance', 'week', 'month', 'risk'];

const dayId = (day: Date) => `${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`;
const eveningId = (day: Date) => `evening-${dayId(day)}`;
const at = (day: Date, plus: number, hour: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate() + plus, hour);

const load = () => import('expo-notifications');

export const REMINDERS_OFF: ReminderSettings = {
  daily: false, closing: false, bills: false, income: false, balance: false, week: false, month: false, risk: false, hour: DEFAULT_HOUR, every: 1, amounts: false,
};
export const anyOn = (s: ReminderSettings) => KINDS.some((k) => s[k]);

export async function getReminders(): Promise<ReminderSettings> {
  try {
    return { ...REMINDERS_OFF, ...JSON.parse((await AsyncStorage.getItem(KEY)) || '{}') };
  } catch {
    return REMINDERS_OFF;
  }
}

/** Whether the user typed anything in today; bills that add themselves don't count. */
export const hasEntryToday = (recent: Transaction[]) =>
  recent.some((tx) => !tx.recurring_id && parseServerDate(tx.date).toDateString() === new Date().toDateString());

/** Offer the evening reminder once: after the first entry the user typed in, if it was never set up. */
export async function reminderPromptDue(recent: Transaction[]): Promise<boolean> {
  if (!REMINDERS_AVAILABLE || !recent.some((tx) => !tx.recurring_id)) return false;
  const [settings, done] = await Promise.all([AsyncStorage.getItem(KEY), AsyncStorage.getItem(PROMPT_KEY)]).catch(() => ['x', 'x']);
  return settings === null && done === null;
}
export const closeReminderPrompt = () => AsyncStorage.setItem(PROMPT_KEY, '1').catch(() => {});

/** What the reminders are about. `plan` is left out where it isn't known; what depends on it is then skipped. */
export interface ReminderFacts {
  recurring: RecurringPayment[];
  addedToday: boolean;
  plan?: PlanOverview | null;
}

/** Asks for permission when a reminder is switched on; returns false when the user says no. */
export async function saveReminders(next: ReminderSettings, facts: ReminderFacts): Promise<boolean> {
  if (anyOn(next)) {
    const Notifications = await load();
    if (Platform.OS === 'android') {
      // Android asks for permission only once a channel exists
      await Notifications.setNotificationChannelAsync(CHANNEL, { name: t('Przypomnienia'), importance: Notifications.AndroidImportance.DEFAULT });
    }
    let { granted } = await Notifications.getPermissionsAsync();
    if (!granted) granted = (await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } })).granted;
    if (!granted) return false;
  }
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
  await AsyncStorage.removeItem(PLANNED_KEY);
  await planReminders(facts);
  if (anyOn(next)) track('notification_enabled');
  return true;
}

// Two plans made at the same time could leave every reminder twice, so they wait for each other
let queue: Promise<void> = Promise.resolve();
export const planReminders = (facts: ReminderFacts): Promise<void> => (queue = queue.then(() => makePlan(facts)));

/** An expense was just added: no reminder to add one this evening, even if the home screen isn't opened again. */
export const cancelTodaysReminder = (): Promise<void> =>
  (queue = queue.then(async () => {
    if (!REMINDERS_AVAILABLE) return;
    const settings = await getReminders();
    // The one about closing the day still makes sense
    if (!settings.daily || settings.closing) return;
    try {
      await (await load()).cancelScheduledNotificationAsync(eveningId(new Date()));
      await AsyncStorage.removeItem(PLANNED_KEY);
    } catch (error) {
      console.log("Cancelling today's reminder failed:", error);
    }
  }));

/** "Przypomnij później" when closing a day: in two hours, if reminders are allowed on this phone. */
export async function remindLater(): Promise<void> {
  if (!REMINDERS_AVAILABLE || !anyOn(await getReminders())) return;
  try {
    const Notifications = await load();
    await Notifications.scheduleNotificationAsync({
      identifier: 'later',
      content: { title: t('Zamknij dzień'), body: t('Sprawdź, czy wszystkie wydatki są zapisane.'), data: { url: '/day' } },
      trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 2 * 3600, channelId: CHANNEL },
    });
  } catch (error) {
    console.log('Planning a later reminder failed:', error);
  }
}

interface Item { id: string; at: Date; title: string; body: string; url: string }

/** Every reminder for the coming days. Kept apart from the phone, so it can be tested. */
export function buildReminders(settings: ReminderSettings, facts: ReminderFacts, now = new Date()): Item[] {
  const items: Item[] = [];
  const { plan: overview } = facts;
  const plan = overview?.plan ?? null;
  const money = (n: number) => (settings.amounts ? ` ${formatCurrency(n, { hideZeroDecimals: true })}` : '');

  if (settings.daily || settings.closing) {
    const closes = settings.closing && !!plan;
    const closedToday = overview?.day?.today?.status === 'confirmed';
    for (let i = 0; i < DAYS_AHEAD; i++) {
      // Counted from a fixed day, so opening the app every day doesn't turn "every second day" into every day
      const number = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + i) / 86400000);
      if (number % settings.every) continue;
      const done = i === 0 && (closes ? closedToday : facts.addedToday);
      if (done || (!closes && !settings.daily)) continue;
      const when = at(now, i, settings.hour);
      items.push({
        id: eveningId(when), at: when, url: closes ? '/day' : '/transaction/add',
        title: closes ? t('Czy dzisiejsze wydatki są zapisane?') : t('Masz minutę?'),
        body: closes ? t('Zamknij dzień i zobacz, ile zostało.') : t('Dopisz dzisiejsze wydatki, a jutrzejsza kwota będzie dokładna.'),
      });
    }
  }
  const active = facts.recurring.filter((r) => r.active);
  if (settings.bills) {
    active.filter((r) => r.type === 'expense')
      .map((r) => ({ r, when: at(parseServerDate(r.next_date), -1, BILL_HOUR) }))
      .sort((a, b) => a.when.getTime() - b.when.getTime())
      .slice(0, MAX_BILLS)
      .forEach(({ r, when }) => items.push({ id: `bill-${r.id}`, at: when, url: '/recurring', title: t('Jutro płatność: {name}', { name: r.name }) + money(r.amount), body: t('Sprawdź, czy masz środki na koncie.') }));
  }
  if (settings.income) {
    active.filter((r) => r.type === 'income' && r.remind !== false)
      .forEach((r) => items.push({
        id: `income-${r.id}`, at: at(parseServerDate(r.postponed_to ? `${r.postponed_to}T12:00:00Z` : r.next_date), 0, BILL_HOUR), url: '/income/confirm',
        title: t('Czy wypłata już wpłynęła?'), body: t('Potwierdź, a kwota na dziś policzy się od nowa.'),
      }));
  }
  if (settings.balance && overview?.balance_at) {
    items.push({ id: 'balance', at: at(parseServerDate(overview.balance_at), BALANCE_DAYS, MORNING + 1), url: '/balance', title: t('Czy stan konta się zgadza?'), body: t('Porównaj saldo z bankiem. Zajmie to chwilę.') });
  }
  if (settings.week) {
    const monday = at(now, (8 - now.getDay()) % 7 || 7, MORNING);
    const today = now.getDay() === 1 ? at(now, 0, MORNING) : monday;
    items.push({ id: 'week', at: today > now ? today : monday, url: '/report/week', title: t('Podsumowanie tygodnia'), body: t('Zobacz, jak minął tydzień.') });
  }
  if (settings.month) {
    items.push({ id: 'month', at: new Date(now.getFullYear(), now.getMonth() + 1, 1, MORNING + 1), url: '/report', title: t('Podsumowanie miesiąca'), body: t('Nowy miesiąc. Zobacz, na co poszły pieniądze.') });
  }
  if (settings.risk && plan?.forecast?.runs_out) {
    // Two days before the money would run out at the usual pace; gone once the pace slows down
    items.push({ id: 'risk', at: at(parseDay(plan.forecast.runs_out), -2, MORNING), url: '/(tabs)/advisor', title: t('Warto zajrzeć do planu'), body: t('Przy obecnym tempie pieniędzy może nie wystarczyć do końca planu.') });
  }
  return items.filter((i) => i.at.getTime() > now.getTime());
}

/** Plans everything again when something it depends on has changed. */
async function makePlan(facts: ReminderFacts): Promise<void> {
  if (!REMINDERS_AVAILABLE) return;
  try {
    if ((await AsyncStorage.getItem(KEY)) === null) return; // never switched on
    const items = buildReminders(await getReminders(), facts);
    const plan = JSON.stringify([getLanguage(), items.map((i) => [i.id, i.at.getTime(), i.title])]);
    if ((await AsyncStorage.getItem(PLANNED_KEY)) === plan) return;
    const Notifications = await load();
    await Notifications.cancelAllScheduledNotificationsAsync();
    for (const i of items) {
      await Notifications.scheduleNotificationAsync({
        identifier: i.id,
        content: { title: i.title, body: i.body, data: { url: i.url } },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: i.at, channelId: CHANNEL },
      });
    }
    await AsyncStorage.setItem(PLANNED_KEY, plan);
  } catch (error) {
    console.log('Planning reminders failed:', error);
  }
}

/** Opens the screen a tapped reminder is about. Returns a function that stops listening. */
export function onReminderOpened(open: (url: string) => void): () => void {
  if (!REMINDERS_AVAILABLE) return () => {};
  let stop = () => {};
  let ended = false;
  load()
    .then(async (Notifications) => {
      const go = (response: any) => {
        const url = response?.notification?.request?.content?.data?.url;
        if (typeof url === 'string' && url.startsWith('/')) open(url);
      };
      const first = await Notifications.getLastNotificationResponseAsync();
      if (ended) return;
      if (first) {
        go(first);
        await Notifications.clearLastNotificationResponseAsync?.();
      }
      const listener = Notifications.addNotificationResponseReceivedListener(go);
      stop = () => listener.remove();
      if (ended) stop();
    })
    .catch(() => {});
  return () => {
    ended = true;
    stop();
  };
}

/** After signing out no reminder about someone's bills may appear. */
export async function clearReminders(): Promise<void> {
  if (!REMINDERS_AVAILABLE) return;
  await queue;
  try {
    const wasOn = (await AsyncStorage.getItem(KEY)) !== null;
    // The next person on this phone may be asked about the reminder again
    await AsyncStorage.multiRemove([KEY, PLANNED_KEY, PROMPT_KEY]);
    if (wasOn) await (await load()).cancelAllScheduledNotificationsAsync();
  } catch (error) {
    console.log('Clearing reminders failed:', error);
  }
}
