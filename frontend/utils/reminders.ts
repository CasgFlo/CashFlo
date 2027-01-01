/**
 * Reminders planned on the phone itself: an evening one to add today's spending and one the day
 * before a bill. Nothing is sent from a server and no push token is created.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { RecurringPayment, Transaction } from './types';
import { parseServerDate } from './format';
import { getLanguage, t } from './i18n';
import { track } from './events';

export interface ReminderSettings {
  daily: boolean;
  bills: boolean;
  hour: number; // of the evening reminder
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
// Planned ahead for two weeks and again at every visit, so an abandoned app goes quiet on its own
const DAYS_AHEAD = 14;
const eveningId = (day: Date) => `evening-${day.getFullYear()}-${day.getMonth() + 1}-${day.getDate()}`;
const BILL_HOUR = 18;

const load = () => import('expo-notifications');

const OFF: ReminderSettings = { daily: false, bills: false, hour: DEFAULT_HOUR };

export async function getReminders(): Promise<ReminderSettings> {
  try {
    return { ...OFF, ...JSON.parse((await AsyncStorage.getItem(KEY)) || '{}') };
  } catch {
    return OFF;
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

/** Asks for permission when a reminder is switched on; returns false when the user says no. */
export async function saveReminders(next: ReminderSettings, bills: RecurringPayment[], addedToday: boolean): Promise<boolean> {
  if (next.daily || next.bills) {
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
  await planReminders(bills, addedToday);
  if (next.daily || next.bills) track('notification_enabled');
  return true;
}

// Two plans made at the same time could leave every reminder twice, so they wait for each other
let queue: Promise<void> = Promise.resolve();
export const planReminders = (recurring: RecurringPayment[], addedToday: boolean): Promise<void> =>
  (queue = queue.then(() => makePlan(recurring, addedToday)));

/** An expense was just added: no reminder this evening, even if the home screen isn't opened again. */
export const cancelTodaysReminder = (): Promise<void> =>
  (queue = queue.then(async () => {
    if (!REMINDERS_AVAILABLE || !(await getReminders()).daily) return;
    try {
      await (await load()).cancelScheduledNotificationAsync(eveningId(new Date()));
      await AsyncStorage.removeItem(PLANNED_KEY);
    } catch (error) {
      console.log("Cancelling today's reminder failed:", error);
    }
  }));

/** Plans everything again when the bills, the language or the settings have changed. */
async function makePlan(recurring: RecurringPayment[], addedToday: boolean): Promise<void> {
  if (!REMINDERS_AVAILABLE) return;
  try {
    if ((await AsyncStorage.getItem(KEY)) === null) return; // never switched on
    const settings = await getReminders();
    const now = Date.now();
    const today = new Date();
    const evenings = settings.daily
      ? Array.from({ length: DAYS_AHEAD }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + i, settings.hour))
          .slice(addedToday ? 1 : 0)
          .filter((at) => at.getTime() > now)
      : [];
    const bills = settings.bills
      ? recurring
          .filter((r) => r.active && r.type === 'expense')
          .map((r) => {
            const due = parseServerDate(r.next_date);
            return { r, at: new Date(due.getFullYear(), due.getMonth(), due.getDate() - 1, BILL_HOUR) };
          })
          .filter((b) => b.at.getTime() > now)
          .sort((a, b) => a.at.getTime() - b.at.getTime())
          .slice(0, MAX_BILLS)
      : [];
    const plan = JSON.stringify([evenings, getLanguage(), bills.map((b) => [b.r.id, b.r.name, b.at.getTime()])]);
    if ((await AsyncStorage.getItem(PLANNED_KEY)) === plan) return;

    const Notifications = await load();
    await Notifications.cancelAllScheduledNotificationsAsync();
    const { SchedulableTriggerInputTypes } = Notifications;
    for (const at of evenings) {
      await Notifications.scheduleNotificationAsync({
        identifier: eveningId(at),
        content: { title: t('Masz minutę?'), body: t('Dopisz dzisiejsze wydatki, a jutrzejsza kwota będzie dokładna.') },
        trigger: { type: SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
      });
    }
    for (const { r, at } of bills) {
      await Notifications.scheduleNotificationAsync({
        identifier: `bill-${r.id}`,
        // Anyone can read the lock screen, so there is never an amount here
        content: { title: t('Jutro płatność: {name}', { name: r.name }), body: t('Sprawdź, czy masz środki na koncie.') },
        trigger: { type: SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
      });
    }
    await AsyncStorage.setItem(PLANNED_KEY, plan);
  } catch (error) {
    console.log('Planning reminders failed:', error);
  }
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
