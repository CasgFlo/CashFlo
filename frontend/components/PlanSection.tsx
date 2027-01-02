import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme, ThemeColors } from '../contexts/ThemeContext';
import { DayState, SpendingPlan, WeekSummary } from '../utils/types';
import { formatShortDate, parseDay } from '../utils/format';
import { daysLabel, exact, planEnd, rounded } from '../utils/plan';
import { t } from '../utils/i18n';
import { brandText } from './brand';
import { CountUp } from './motion';
import { proRoute } from '../utils/events';
import { Card, tabular, space, radius } from './ui';

/** What can still be spent today, how much of today's plan is used and for how long the money has to last. */
export function PlanHero({ plan, day, countUp = false }: { plan: SpendingPlan; day?: DayState | null; countUp?: boolean }) {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = createStyles(colors);
  const closed = day?.today?.status === 'confirmed' && !day.today.changed;
  const usedUp = !!plan.budget?.used_up && plan.status !== 'short' && !plan.ended;

  let label = t('Możesz jeszcze dziś wydać');
  let value = plan.left_today;
  const lines: string[] = [];
  let link: { text: string; to: any } | null = null;
  if (plan.ended) {
    label = t('Ten plan już się skończył');
    value = Math.max(plan.free, 0);
    lines.push(t('Tyle zostało do wykorzystania. Wybierz następny okres.'));
    link = { text: t('Ustaw nowy plan'), to: '/plan/settings' };
  } else if (plan.status === 'short') {
    label = t('Do końca planu brakuje');
    value = -plan.free;
    lines.push(plan.covers_bills ? t('Na rachunki wystarczy, ale nie na wszystko, co jest odłożone.') : t('Rachunki do {date} są większe niż pieniądze na koncie.', { date: planEnd(plan) }));
    link = { text: t('Zobacz, co można zmienić'), to: '/money' };
  } else if (usedUp) {
    label = t('Wykorzystano miesięczny budżet.');
    value = 0;
    lines.push(t('W ramach planu pozostało {amount}.', { amount: exact(0) }), t('Na koncie masz jeszcze {amount} do wykorzystania.', { amount: exact(Math.max(plan.free, 0)) }));
    link = { text: t('Zmień budżet'), to: '/budget/settings' };
  } else if (closed) {
    label = plan.tomorrow_per_day !== null ? t('Dzień zamknięty. Od jutra dziennie') : t('Dzień zamknięty');
    value = plan.tomorrow_per_day ?? plan.left_today;
    const today = day!.today!;
    lines.push(
      today.over > 0 ? t('Dziś {amount} ponad plan.', { amount: exact(today.over) })
      : today.saved > 0 ? t('Dziś zostało {amount}, z tego odłożone {saved}.', { amount: exact(today.surplus), saved: exact(today.saved) })
      : t('Dziś zostało {amount}.', { amount: exact(today.surplus) })
    );
  } else if (plan.status === 'over') {
    label = t('Dziś ponad plan o');
    value = plan.over_today;
    lines.push(t('Wydano {spent} z {limit}.', { spent: exact(plan.spent_today), limit: exact(plan.per_day) }));
    if (plan.tomorrow_per_day) lines.push(t('Od jutra {amount} dziennie i wrócisz do planu.', { amount: exact(plan.tomorrow_per_day) }));
  } else {
    lines.push(t('Wydano {spent} z {limit}.', { spent: exact(plan.spent_today), limit: exact(plan.per_day) }));
    if (plan.budget?.limits_today) lines.push(t('Tyle pozwala budżet miesiąca. Ze stanu konta: {amount}.', { amount: exact(plan.budget.by_balance) }));
  }
  const bar = !plan.ended && plan.status !== 'short' && !usedUp && !closed;
  const share = plan.per_day > 0 ? Math.min(plan.spent_today / plan.per_day, 1) : plan.spent_today > 0 ? 1 : 0;

  return (
    <TouchableOpacity activeOpacity={0.9} style={styles.hero} onPress={() => router.push('/money')} accessibilityRole="button" accessibilityHint={t('Otwiera szczegóły obliczeń')} accessibilityLabel={[`${label} ${exact(value)}`, ...lines, daysLabel(plan)].join('. ')}>
      <View style={styles.heroTop}>
        <Text style={styles.heroLabel}>{label}</Text>
        <Ionicons name="chevron-forward" size={18} color={colors.onPrimary} />
      </View>
      <CountUp value={value} format={exact} enabled={countUp} style={[styles.heroAmount, tabular]} adjustsFontSizeToFit numberOfLines={1} />
      {bar ? (
        <View style={styles.heroTrack}><View style={[styles.heroFill, { width: `${share * 100}%`, backgroundColor: plan.status === 'over' ? colors.accent : colors.onPrimary }]} /></View>
      ) : null}
      {lines.map((line) => <Text key={line} style={styles.heroDetail}>{line}</Text>)}
      {plan.ended ? null : <Text style={styles.heroDetail}>{`${daysLabel(plan)}${plan.horizon === 'rolling' || plan.waiting ? '' : ` (${planEnd(plan)})`}.`}</Text>}
      {link ? (
        <TouchableOpacity style={styles.setupButton} onPress={() => router.push(link!.to)} activeOpacity={0.85} accessibilityRole="button">
          <Text style={styles.setupButtonText}>{link.text}</Text>
        </TouchableOpacity>
      ) : null}
    </TouchableOpacity>
  );
}

/**
 * Shown until the account balance is given. What was entered is named as that and never
 * shown as money someone has.
 */
export function SetupHero({ entries }: { entries: { income: number; expenses: number } | null }) {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = createStyles(colors);
  return (
    <View style={styles.hero}>
      {entries ? (
        <>
          {entries.expenses > 0 ? <Text style={[styles.setupTitle, tabular]}>{t('Zapisane wydatki: {amount}.', { amount: exact(entries.expenses) })}</Text> : null}
          {entries.income > 0 ? <Text style={styles.heroDetail}>{t('Zapisane przychody: {amount}.', { amount: exact(entries.income) })}</Text> : null}
          <Text style={styles.heroDetail}>{t('To wpisy z tego miesiąca, a nie stan konta. Podaj stan konta, aby obliczyć kwotę na dziś.')}</Text>
        </>
      ) : (
        <>
          <Text style={styles.setupTitle}>{t('Ile możesz dziś wydać?')}</Text>
          <Text style={styles.heroDetail}>{t('Podaj stan konta i to, jak dostajesz pieniądze. Policzymy kwotę na każdy dzień.')}</Text>
        </>
      )}
      <TouchableOpacity style={styles.setupButton} onPress={() => router.push('/setup')} activeOpacity={0.85} accessibilityRole="button">
        <Text style={styles.setupButtonText}>{t('Oblicz moją kwotę na dziś')}</Text>
      </TouchableOpacity>
    </View>
  );
}

/** Last week against an ordinary one, shown at the start of a new week. */
export function WeekCard({ week }: { week: WeekSummary }) {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = createStyles(colors);
  const more = week.difference > 0;
  // A difference below 5% is an ordinary week
  const similar = Math.abs(week.difference) < 0.05 * week.usual;
  return (
    <Card>
      <View style={styles.row}>
        <Ionicons name="calendar-outline" size={18} color={colors.primaryText} />
        <Text style={styles.noticeTitle}>{t('Twój tydzień')}</Text>
        <Text style={styles.muted}>{`${formatShortDate(parseDay(week.from))} – ${formatShortDate(parseDay(week.to))}`}</Text>
      </View>
      <Text style={[styles.weekAmount, tabular]}>{rounded(week.spent)}</Text>
      <Text style={[styles.muted, !similar && { color: more ? colors.expense : colors.income, fontWeight: '600' }]}>
        {similar
          ? t('Tyle, co zwykle w tygodniu')
          : more
            ? t('{amount} więcej niż zwykle', { amount: rounded(week.difference) })
            : t('{amount} mniej niż zwykle', { amount: rounded(-week.difference) })}
      </Text>
      {week.top ? (
        <Text style={styles.text}>
          {t('Najbardziej wzrosło: {name}. Wróć tu do zwykłego poziomu, a w tym tygodniu zostanie Ci {amount} więcej.', {
            name: week.top.category,
            amount: rounded(week.top.extra),
          })}
        </Text>
      ) : null}
      {week.locked ? (
        <TouchableOpacity onPress={() => router.push(proRoute('week'))} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button">
          <Text style={styles.link}>{t('Zobacz w Pro, co wzrosło najbardziej')}</Text>
        </TouchableOpacity>
      ) : null}
      <Text style={[styles.muted, { marginTop: space.sm }]}>{t('Bez rachunków i stałych płatności.')}</Text>
    </Card>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    hero: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: space.xl, marginBottom: space.md },
    heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    heroLabel: { color: colors.onPrimary, fontSize: 16, fontWeight: '700' },
    heroAmount: { ...brandText, color: colors.onPrimary, fontSize: 56, lineHeight: 66, letterSpacing: -1.6, marginTop: 2 },
    heroDetail: { color: colors.onPrimary, fontSize: 14, lineHeight: 20, marginTop: 2 },
    heroTrack: { height: 8, borderRadius: 4, backgroundColor: 'rgba(255,255,255,0.25)', overflow: 'hidden', marginTop: space.sm, marginBottom: space.sm },
    heroFill: { height: 8, borderRadius: 4 },
    row: { flexDirection: 'row', alignItems: 'center' },
    noticeTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text, marginLeft: 6 },
    text: { fontSize: 14, color: colors.text, lineHeight: 20, marginTop: space.sm },
    setupTitle: { ...brandText, color: colors.onPrimary, fontSize: 28, lineHeight: 34, letterSpacing: -0.6, marginBottom: 4 },
    setupButton: { backgroundColor: colors.onPrimary, borderRadius: radius.md, minHeight: 50, alignItems: 'center', justifyContent: 'center', marginTop: space.lg, paddingHorizontal: space.md },
    setupButtonText: { color: colors.primary, fontSize: 16, fontWeight: '700', textAlign: 'center' },
    muted: { fontSize: 13, color: colors.textSecondary, lineHeight: 18 },
    weekAmount: { fontSize: 24, fontWeight: '800', color: colors.text, marginTop: space.sm },
    link: { fontSize: 14, fontWeight: '600', color: colors.primaryText, marginTop: space.sm },
  });
