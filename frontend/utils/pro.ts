import { Alert, Platform } from 'react-native';
import { format } from 'date-fns';
import { FREE_CUSTOM_CATEGORY_LIMIT, FREE_GOAL_LIMIT, FREE_IMPORT_LIMIT, FREE_RECURRING_LIMIT, User } from './types';
import { parseDay } from './format';
import { t, dateLocale, plural } from './i18n';

/** "31 grudnia" when Pro is on thanks to the free test period, otherwise null. */
export function betaProUntilLabel(user: User | null | undefined): string | null {
  if (user?.pro_source !== 'beta' || !user.beta_pro_until) return null;
  return format(parseDay(user.beta_pro_until), 'd MMMM', { locale: dateLocale() });
}

/** Days left with the free full version (the last one counts as 1), or null when it isn't on. */
export const trialDaysLeft = (user: User | null | undefined): number | null =>
  user?.pro_source === 'trial' ? user.trial_days_left ?? null : null;

export const trialLeftLabel = (days: number) =>
  plural(days, ['Został {n} dzień Pro', 'Zostały {n} dni Pro', 'Zostało {n} dni Pro'], ['{n} day of Pro left', '{n} days of Pro left']);

export interface ProFeature {
  icon: string;
  title: string;
  free: string;
  pro: string;
}

/** What Pro adds. Every item works today. */
export const proFeatures = (): ProFeature[] => [
  { icon: 'compass', title: t('Prywatny asystent'), free: t('1 krok, 5 pytań dziennie'), pro: t('Bez limitu') },
  { icon: 'calculator', title: t('„Czy mogę to kupić?”'), free: '–', pro: t('Tak') },
  { icon: 'leaf', title: t('Podział nadwyżek'), free: t('Ręcznie'), pro: t('Automatycznie') },
  { icon: 'briefcase', title: t('Rezerwy na podatki i koszty'), free: t('Ręcznie'), pro: t('Procent wpływu') },
  {
    icon: 'cloud-upload',
    title: t('Import z banku i Excela'),
    free: plural(FREE_IMPORT_LIMIT, ['{n} plik', '{n} pliki', '{n} plików'], ['{n} file', '{n} files']),
    pro: t('Bez limitu'),
  },
  {
    icon: 'repeat',
    title: t('Stałe płatności i subskrypcje'),
    free: `${FREE_RECURRING_LIMIT}`,
    pro: t('Bez limitu'),
  },
  {
    icon: 'document-text',
    title: t('Podsumowanie miesiąca'),
    free: t('Skrót'),
    pro: t('Pełne'),
  },
  {
    icon: 'speedometer',
    title: t('Limity dla kategorii'),
    free: '–',
    pro: t('Tak'),
  },
  {
    icon: 'time',
    title: t('Historia dni i postępów'),
    free: t('14 dni'),
    pro: t('Cała'),
  },
  {
    icon: 'download',
    title: t('Eksport do Excela'),
    free: '–',
    pro: t('Tak'),
  },
  {
    icon: 'flag',
    title: t('Cele oszczędnościowe'),
    free: `${FREE_GOAL_LIMIT}`,
    pro: t('Bez limitu'),
  },
  {
    icon: 'help-circle',
    title: t('Pytania o wydatki'),
    free: '1',
    pro: '3',
  },
  {
    icon: 'pricetags',
    title: t('Własne kategorie'),
    free: `${FREE_CUSTOM_CATEGORY_LIMIT}`,
    pro: t('Bez limitu'),
  },
];

/**
 * Explains that something needs Pro and offers to open the Pro screen.
 * `openPro` is usually () => router.push('/pro/upgrade').
 */
export function promptPro(message: string, openPro: () => void, title = t('Funkcja Cashflo Pro')): void {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.confirm(`${title}\n\n${message}\n\n${t('Pokazać, co daje Pro?')}`)) openPro();
    return;
  }
  Alert.alert(title, message, [
    { text: t('Nie teraz'), style: 'cancel' },
    { text: t('Zobacz Pro'), onPress: openPro },
  ]);
}
