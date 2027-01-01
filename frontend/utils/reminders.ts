/**
 * Reminders planned on the phone itself: an evening one to add today's spending and one the day
 * before a bill. Nothing is sent from a server and no push token is created.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { RecurringPayment, Transaction } from './types';
import { formatCurrency, parseServerDate } from './format';
import { areAmountsHidden, getCurrency, getLanguage, t } from './i18n';

export interface ReminderSettings {
  daily: boolean;
  bills: boolean;
}

export const REMINDERS_AVAILABLE = Platform.OS !== 'web';
const KEY = 'reminders';
const PLANNED_KEY = 'remindersPlanned';
const PROMPT_KEY = 'reminderPromptDone';
const CHANNEL = 'reminders';
const MAX_BILLS = 20;
// Planned ahead for two weeks and again at every visit, so an abandoned app goes quiet on its own
const DAYS_AHEAD = 14;
const EVENING_HOUR = 20;
const BILL_HOUR = 18;

const load = () => import('expo-notifications');

export async function getReminders(): Promise<ReminderSettings> {
  try {
    return { daily: false, bills: false, ...JSON.parse((await AsyncStorage.getItem(KEY)) || '{}') };
  } catch {
    return { daily: false, bills: false };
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
  return true;
}

/** Plans everything again when the bills, the language or the settings have changed. */
export async function planReminders(recurring: RecurringPayment[], addedToday: boolean): Promise<void> {
  if (!REMINDERS_AVAILABLE) return;
  try {
    if ((await AsyncStorage.getItem(KEY)) === null) return; // never switched on
    const settings = await getReminders();
    const now = Date.now();
    const today = new Date();
    const evenings = settings.daily
      ? Array.from({ length: DAYS_AHEAD }, (_, i) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + i, EVENING_HOUR))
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
    const plan = JSON.stringify([evenings, getLanguage(), getCurrency(), areAmountsHidden(), bills.map((b) => [b.r.id, b.r.name, b.r.amount, b.at.getTime()])]);
    if ((await AsyncStorage.getItem(PLANNED_KEY)) === plan) return;

    const Notifications = await load();
    await Notifications.cancelAllScheduledNotificationsAsync();
    const { SchedulableTriggerInputTypes } = Notifications;
    for (const at of evenings) {
      await Notifications.scheduleNotificationAsync({
        content: { title: t('Masz minutę?'), body: t('Dopisz dzisiejsze wydatki, a jutrzejsza kwota będzie dokładna.') },
        trigger: { type: SchedulableTriggerInputTypes.DATE, date: at, channelId: CHANNEL },
      });
    }
    for (const { r, at } of bills) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: t('Jutro płatność: {name}', { name: r.name }),
          // The lock screen is public: no amount when amounts are hidden
          body: areAmountsHidden() ? t('Sprawdź, czy masz środki na koncie.') : t('Przygotuj {amount} na koncie.', { amount: formatCurrency(r.amount) }),
        },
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
  try {
    if ((await AsyncStorage.getItem(KEY)) === null) return;
    await AsyncStorage.multiRemove([KEY, PLANNED_KEY]);
    await (await load()).cancelAllScheduledNotificationsAsync();
  } catch (error) {
    console.log('Clearing reminders failed:', error);
  }
}
