import React, { useState } from 'react';
import { View, Text, TextInput, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme, ThemeColors } from '../contexts/ThemeContext';
import { PlanOverview, SpendingPlan, WeekSummary } from '../utils/types';
import { formatCurrency, formatShortDate, parseAmount, parseDay, sanitizeAmountInput } from '../utils/format';
import { t, plural, currencySymbol } from '../utils/i18n';
import { Card, ProBadge, tabular, space, radius } from './ui';

/** Rounded down, so the app never promises more than there is. */
const spendable = (amount: number) => formatCurrency(amount >= 10 ? Math.floor(amount) : amount, { hideZeroDecimals: true });
const rounded = (amount: number) => formatCurrency(Math.round(amount), { hideZeroDecimals: true });

/** The amount that can be spent today, and what it is made of. */
export function PlanHero({ plan }: { plan: SpendingPlan }) {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = createStyles(colors);
  const payday = formatShortDate(parseDay(plan.payday));

  let label = t('Możesz dziś wydać');
  let amount = spendable(plan.left_today);
  let detail =
    plural(plan.days_left, ['{n} dzień do wypłaty', '{n} dni do wypłaty', '{n} dni do wypłaty'], ['{n} day to payday', '{n} days to payday']) +
    ` (${payday})`;
  if (plan.status === 'short') {
    label = t('Do wypłaty brakuje');
    amount = rounded(-plan.free);
    detail = plan.covers_bills
      ? t('Na rachunki wystarczy, ale nie na całą kwotę, którą chcesz odłożyć.')
      : t('Rachunki do {date} są większe niż stan konta.', { date: payday });
  } else if (plan.status === 'over') {
    label = t('Dziś przekroczone o');
    amount = rounded(plan.over_today);
    if (plan.tomorrow_per_day !== null) detail = t('Od jutra {amount} dziennie i wystarczy do wypłaty.', { amount: spendable(plan.tomorrow_per_day) });
  } else if (plan.spent_today > 0) {
    detail = `${t('Dziś wydano {spent} z {limit}', { spent: rounded(plan.spent_today), limit: spendable(plan.per_day) })} · ${detail}`;
  }

  const parts = [
    { label: t('Stan konta'), value: plan.current },
    { label: t('Rachunki'), value: plan.bills_total },
    { label: t('Odkładasz'), value: plan.reserved },
  ];

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      style={styles.hero}
      onPress={() => router.push('/plan/settings')}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${amount}. ${detail}`}
    >
      <View style={styles.heroTop}>
        <Text style={styles.heroLabel}>{label}</Text>
        <Ionicons name="create-outline" size={18} color={colors.onPrimary} />
      </View>
      <Text style={[styles.heroAmount, tabular]} adjustsFontSizeToFit numberOfLines={1}>{amount}</Text>
      <Text style={styles.heroDetail}>{detail}</Text>
      <View style={styles.heroDivider} />
      <View style={styles.heroRow}>
        {parts.map((p) => (
          <View key={p.label} style={styles.heroCol}>
            <Text style={styles.heroColLabel}>{p.label}</Text>
            <Text style={[styles.heroColValue, tabular]} numberOfLines={1} adjustsFontSizeToFit>{rounded(p.value)}</Text>
          </View>
        ))}
      </View>
    </TouchableOpacity>
  );
}

/** Shown until the account balance is given. */
export function PlanPrompt() {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = createStyles(colors);
  return (
    <TouchableOpacity activeOpacity={0.8} onPress={() => router.push('/plan/settings')} accessibilityRole="button">
      <Card style={[styles.promptCard, { borderColor: colors.accent }]}>
        <View style={styles.promptIcon}>
          <Ionicons name="sparkles" size={20} color={colors.onAccent} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>{t('Ile możesz dziś wydać?')}</Text>
          <Text style={styles.muted}>{t('Podaj stan konta. Odejmiemy rachunki i policzymy kwotę na każdy dzień do wypłaty.')}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.textLight} />
      </Card>
    </TouchableOpacity>
  );
}

/** A warning when the usual pace is too fast, and a reminder to check an old balance. */
export function PlanNotice({ plan }: { plan: SpendingPlan }) {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = createStyles(colors);
  const { forecast } = plan;
  // The same amount as in the hero, unless today's is already spent
  const enough = plan.status === 'over' ? plan.tomorrow_per_day ?? 0 : plan.per_day;

  if (forecast?.runs_out) {
    return (
      <Card style={{ borderColor: colors.warning }}>
        <View style={styles.row}>
          <Ionicons name="alert-circle" size={20} color={colors.warning} />
          <Text style={styles.noticeTitle}>{t('W tym tempie zabraknie Ci {amount}', { amount: rounded(-forecast.left_at_payday) })}</Text>
        </View>
        <Text style={styles.text}>
          {t('Zwykle wydajesz ok. {pace} dziennie, więc pieniądze skończą się {date}. Przy {amount} dziennie wystarczy do wypłaty.', {
            pace: rounded(forecast.pace),
            date: formatShortDate(parseDay(forecast.runs_out)),
            amount: spendable(enough),
          })}
        </Text>
      </Card>
    );
  }
  if (plan.balance_stale) {
    return (
      <TouchableOpacity activeOpacity={0.8} onPress={() => router.push('/plan/settings')} accessibilityRole="button">
        <Card style={styles.promptCard}>
          <Ionicons name="refresh" size={20} color={colors.primary} style={{ marginRight: space.md }} />
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{t('Czy stan konta się zgadza?')}</Text>
            <Text style={styles.muted}>{t('Według Cashflo masz {amount}. Popraw, jeśli w banku jest inaczej.', { amount: rounded(plan.current) })}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textLight} />
        </Card>
      </TouchableOpacity>
    );
  }
  if (forecast && forecast.left_at_payday >= 1) {
    return (
      <Card style={styles.promptCard}>
        <Ionicons name="checkmark-circle" size={20} color={colors.income} style={{ marginRight: space.md }} />
        <Text style={[styles.text, { flex: 1, marginTop: 0 }]}>
          {t('W tym tempie do wypłaty zostanie Ci {amount}.', { amount: rounded(forecast.left_at_payday) })}
        </Text>
      </Card>
    );
  }
  return null;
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
        <Ionicons name="calendar-outline" size={18} color={colors.primary} />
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
        <TouchableOpacity onPress={() => router.push('/pro/upgrade')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button">
          <Text style={styles.link}>{t('Zobacz w Pro, co wzrosło najbardziej')}</Text>
        </TouchableOpacity>
      ) : null}
      <Text style={[styles.muted, { marginTop: space.sm }]}>{t('Bez rachunków i stałych płatności.')}</Text>
    </Card>
  );
}

/** "Can I buy this?": what a purchase would do to the daily amount. Nothing is saved. */
export function PurchaseCheck({ plan, isPro }: { plan: SpendingPlan; isPro: boolean }) {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = createStyles(colors);
  const [open, setOpen] = useState(false);
  const [price, setPrice] = useState('');
  if (plan.status === 'short') return null;

  const amount = parseAmount(price);
  const left = plan.free - amount;
  const daysAfter = Math.max(plan.days_left - 1, 1);
  let answer: string | null = null;
  if (Number.isFinite(amount) && amount > 0) {
    if (left < 0) answer = t('Lepiej poczekać do wypłaty: zabraknie {amount}.', { amount: rounded(-left) });
    else if (plan.days_left === 1) answer = t('Zmieści się. Do wypłaty zostanie {amount}.', { amount: spendable(left) });
    else answer = t('Zmieści się. Od jutra zostanie {amount} dziennie.', { amount: spendable(left / daysAfter) });
  }

  return (
    <Card>
      <TouchableOpacity
        style={styles.row}
        onPress={() => (isPro ? setOpen(!open) : router.push('/pro/upgrade'))}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Ionicons name="cart-outline" size={20} color={colors.primary} />
        <Text style={styles.noticeTitle}>{t('Czy mogę to kupić?')}</Text>
        {isPro ? <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textLight} /> : <ProBadge />}
      </TouchableOpacity>
      {open ? (
        <>
          <View style={styles.priceBox}>
            <TextInput
              style={[styles.priceInput, tabular]}
              value={price}
              onChangeText={(value) => setPrice(sanitizeAmountInput(value))}
              placeholder="0"
              placeholderTextColor={colors.textLight}
              keyboardType="decimal-pad"
              accessibilityLabel={t('Cena')}
            />
            <Text style={styles.muted}>{currencySymbol()}</Text>
          </View>
          <Text accessibilityLiveRegion="polite" style={[styles.text, answer !== null && left < 0 && { color: colors.error }]}>
            {answer ?? t('Wpisz cenę. Niczego nie zapiszemy.')}
          </Text>
        </>
      ) : null}
    </Card>
  );
}

/** Everything on the home screen that comes from GET /plan, apart from the hero. */
export function PlanCards({ overview, isPro }: { overview: PlanOverview; isPro: boolean }) {
  return (
    <>
      {overview.plan ? <PlanNotice plan={overview.plan} /> : <PlanPrompt />}
      {overview.plan ? <PurchaseCheck plan={overview.plan} isPro={isPro} /> : null}
      {overview.week ? <WeekCard week={overview.week} /> : null}
    </>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    hero: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: space.xl, marginBottom: space.md },
    heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    heroLabel: { color: colors.onPrimary, fontSize: 16, fontWeight: '700' },
    heroAmount: { color: colors.onPrimary, fontSize: 52, fontWeight: '800', letterSpacing: -1.2, marginTop: 2 },
    heroDetail: { color: colors.onPrimary, fontSize: 14, lineHeight: 20, marginTop: 2 },
    heroDivider: { height: 1, backgroundColor: colors.onPrimary, opacity: 0.18, marginVertical: space.lg },
    heroRow: { flexDirection: 'row', gap: space.md },
    heroCol: { flex: 1 },
    heroColLabel: { color: colors.onPrimary, opacity: 0.85, fontSize: 13 },
    heroColValue: { color: colors.onPrimary, fontSize: 17, fontWeight: '700', marginTop: 2 },
    row: { flexDirection: 'row', alignItems: 'center' },
    promptCard: { flexDirection: 'row', alignItems: 'center' },
    promptIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: space.md,
    },
    title: { fontSize: 15, fontWeight: '700', color: colors.text, marginBottom: 2 },
    noticeTitle: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text, marginLeft: 6 },
    text: { fontSize: 14, color: colors.text, lineHeight: 20, marginTop: space.sm },
    muted: { fontSize: 13, color: colors.textSecondary, lineHeight: 18 },
    priceBox: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surfaceAlt,
      borderRadius: radius.md,
      paddingHorizontal: space.lg,
      marginTop: space.md,
    },
    priceInput: { flex: 1, minWidth: 0, fontSize: 22, fontWeight: '800', color: colors.text, paddingVertical: 10 },
    weekAmount: { fontSize: 24, fontWeight: '800', color: colors.text, marginTop: space.sm },
    link: { fontSize: 14, fontWeight: '600', color: colors.primary, marginTop: space.sm },
  });
