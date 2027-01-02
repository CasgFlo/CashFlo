/** Names, icons and colours of accounts, reserves, goals and parts of the money. */
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { ThemeColors } from '../contexts/ThemeContext';
import { AccountKind, AccountPurpose, AchievementKey, Frequency, GoalKind, IncomeKind, ReserveKind, SegmentKey } from './types';
import { plural, t } from './i18n';

export type IconName = React.ComponentProps<typeof Ionicons>['name'];

export const goalKinds = (): { key: GoalKind; icon: IconName; name: string }[] => [
  { key: 'cushion', icon: 'umbrella', name: t('Poduszka finansowa') },
  { key: 'holiday', icon: 'airplane', name: t('Wakacje') },
  { key: 'car', icon: 'car-sport', name: t('Samochód') },
  { key: 'home', icon: 'home', name: t('Mieszkanie') },
  { key: 'renovation', icon: 'hammer', name: t('Remont') },
  { key: 'electronics', icon: 'laptop', name: t('Elektronika') },
  { key: 'debt', icon: 'trending-down', name: t('Spłata zobowiązania') },
  { key: 'other', icon: 'flag', name: t('Własny cel') },
];
export const goalIcon = (kind?: GoalKind | null): IconName => goalKinds().find((k) => k.key === kind)?.icon ?? 'flag';

export const accountKinds = (): { key: AccountKind; icon: IconName; name: string; purpose: AccountPurpose }[] => [
  { key: 'personal', icon: 'card', name: t('Konto osobiste'), purpose: 'spend' },
  { key: 'cash', icon: 'cash', name: t('Gotówka'), purpose: 'spend' },
  { key: 'savings', icon: 'shield-checkmark', name: t('Konto oszczędnościowe'), purpose: 'savings' },
  { key: 'business', icon: 'briefcase', name: t('Konto firmowe'), purpose: 'business' },
  { key: 'other', icon: 'wallet', name: t('Inne środki'), purpose: 'excluded' },
];
export const accountIcon = (kind: AccountKind): IconName => accountKinds().find((k) => k.key === kind)?.icon ?? 'wallet';

export const purposes = (): { key: AccountPurpose; title: string; text: string }[] => [
  { key: 'spend', title: t('Na bieżące wydatki'), text: t('Wlicza się do kwoty na dziś.') },
  { key: 'savings', title: t('Na oszczędności'), text: t('Widać je w „Moich pieniądzach”, ale nie są do wydania.') },
  { key: 'business', title: t('Na działalność'), text: t('Pokrywa rezerwy firmowe. Nie są do wydania prywatnie.') },
  { key: 'excluded', title: t('Poza planem'), text: t('Tylko zapisane. Nie wliczamy ich nigdzie.') },
];

export const reserveKinds = (): { key: ReserveKind; icon: IconName; name: string }[] => [
  { key: 'income_tax', icon: 'document-text', name: t('Podatek dochodowy') },
  { key: 'vat', icon: 'receipt', name: 'VAT' },
  { key: 'social', icon: 'medkit', name: 'ZUS' },
  { key: 'costs', icon: 'construct', name: t('Koszty działalności') },
  { key: 'staff', icon: 'people', name: t('Koszty pracowników') },
  { key: 'other', icon: 'folder', name: t('Inne zobowiązania') },
];
export const reserveIcon = (kind: ReserveKind): IconName => reserveKinds().find((k) => k.key === kind)?.icon ?? 'folder';

export const incomeKinds = (): { key: IncomeKind; icon: IconName; title: string; text?: string }[] => [
  { key: 'fixed', icon: 'calendar', title: t('Regularna wypłata o stałej wysokości') },
  { key: 'variable', icon: 'swap-vertical', title: t('Regularna wypłata o zmiennej wysokości') },
  { key: 'irregular', icon: 'shuffle', title: t('Nieregularne dochody'), text: t('Dodasz przychód, gdy pieniądze wpłyną.') },
  { key: 'business', icon: 'briefcase', title: t('Prowadzę działalność gospodarczą'), text: t('Z rezerwami na podatki i koszty.') },
  { key: 'several', icon: 'layers', title: t('Mam kilka źródeł dochodu') },
  { key: 'none', icon: 'pause-circle', title: t('Obecnie nie mam stałych dochodów') },
];
/** With these answers the plan starts from a number of days, not from a payday. */
export const withoutPayday = (kind?: IncomeKind | null) => kind === 'irregular' || kind === 'business' || kind === 'none';

export const achievementNames = (): Record<AchievementKey, { title: string; icon: IconName }> => ({
  first_day: { title: t('Pierwszy potwierdzony dzień'), icon: 'checkmark-done' },
  first_surplus: { title: t('Pierwsza nadwyżka'), icon: 'leaf' },
  saved_100: { title: t('Pierwsze 100 odłożone'), icon: 'wallet' },
  saved_500: { title: t('Pierwsze 500 odłożone'), icon: 'wallet' },
  saved_1000: { title: t('Pierwszy 1000 odłożony'), icon: 'wallet' },
  first_goal: { title: t('Pierwszy zrealizowany cel'), icon: 'flag' },
  month_on_plan: { title: t('Miesiąc zgodnie z planem'), icon: 'calendar' },
  three_months: { title: t('Trzy miesiące regularnego odkładania'), icon: 'repeat' },
  month_covered: { title: t('Miesiąc kosztów życia w poduszce'), icon: 'umbrella' },
});

export const segmentLabel = (key: SegmentKey): string =>
  ({
    bills: t('Rachunki i zobowiązania'),
    cushion: t('Poduszka finansowa'),
    goals: t('Cele oszczędnościowe'),
    aside: t('Oszczędności'),
    business: t('Podatki i firma'),
    savings_account: t('Konta oszczędnościowe'),
    business_account: t('Konta firmowe'),
    usual: t('Zwykłe wydatki'),
    spare: t('Nadwyżka'),
    free: t('Do swobodnego wykorzystania'),
  })[key];

/** Why this part isn't free, or what it can be used for. */
export const segmentReason = (key: SegmentKey): string =>
  ({
    bills: t('Zapłacisz je przed końcem planu, więc nie liczymy ich jako pieniędzy do wydania.'),
    cushion: t('Na nagłe wydatki. Te pieniądze są na koncie, ale nie są częścią kwoty na dziś.'),
    goals: t('Odłożone na Twoje cele. Wypłata z celu zwiększy kwotę na dziś.'),
    aside: t('Kwota, którą odkładasz z wypłaty, i odłożone nadwyżki dni.'),
    business: t('Rezerwy na podatki i koszty oraz wpływy firmowe, które czekają na podział.'),
    savings_account: t('Na osobnych kontach. Nie liczymy ich do kwoty na dziś.'),
    business_account: t('Na koncie firmowym. Nie liczymy ich do kwoty na dziś.'),
    usual: t('Tyle zwykle wydajesz w tym czasie, sądząc po ostatnich 4 tygodniach.'),
    spare: t('Tyle zostanie przy zwykłym tempie wydawania. Możesz przeznaczyć to na cel albo przyjemności. To prognoza, nie gwarancja.'),
    free: t('Na życie do końca planu: jedzenie, transport, przyjemności.'),
  })[key];

export const segmentColor = (key: SegmentKey, colors: ThemeColors): string =>
  ({
    bills: colors.info, cushion: '#8654CC', goals: '#C04468', aside: '#1F7F98', business: '#B8621B',
    savings_account: '#5059C4', business_account: '#8A6D3B', usual: colors.primaryText, spare: colors.accent, free: colors.primaryText,
  })[key];

export function frequencyName(value: Frequency): string {
  const [kind, details] = value.split(':');
  if (kind === 'semimonthly') {
    const [a, b] = (details ?? '').split(',');
    return t('dwa razy w miesiącu: {a}. i {b}.', { a, b });
  }
  if (kind === 'days') return plural(Number(details), ['co {n} dzień', 'co {n} dni', 'co {n} dni'], ['every {n} day', 'every {n} days']);
  return ({ weekly: t('co tydzień'), biweekly: t('co 2 tygodnie'), monthly: t('co miesiąc'), yearly: t('co rok') } as Record<string, string>)[kind] ?? value;
}
