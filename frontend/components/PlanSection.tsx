import React, { useEffect, useRef, useState } from 'react';
import { View, Text, TextInput, StyleSheet, TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme, ThemeColors } from '../contexts/ThemeContext';
import { SpendingPlan, WeekSummary } from '../utils/types';
import { formatCurrency, formatShortDate, parseAmount, parseDay, sanitizeAmountInput } from '../utils/format';
import { t, plural, currencySymbol } from '../utils/i18n';
import { brandText } from './brand';
import { CountUp } from './motion';
import { proRoute, track } from '../utils/events';
import { purchaseEffect } from '../utils/plan';
import { Button, Card, ProBadge, tabular, space, radius } from './ui';

/** Rounded down, so the app never promises more than there is. */
const spendable = (amount: number) => formatCurrency(amount >= 10 ? Math.floor(amount) : amount, { hideZeroDecimals: true });
const rounded = (amount: number) => formatCurrency(Math.round(amount), { hideZeroDecimals: true });

/** The amount that can be spent today, and what it is made of. */
export function PlanHero({ plan, countUp = false }: { plan: SpendingPlan; countUp?: boolean }) {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = createStyles(colors);
  const payday = formatShortDate(parseDay(plan.payday));

  let label = t('Możesz dziś wydać');
  let value = plan.left_today;
  let show = spendable;
  // Why the amount is what it is, when it isn't only about the balance
  let reason: string | null = null;
  let detail =
    plural(plan.days_left, ['{n} dzień do wypłaty', '{n} dni do wypłaty', '{n} dni do wypłaty'], ['{n} day to payday', '{n} days to payday']) +
    ` (${payday}${plan.payday_amount ? `, +${rounded(plan.payday_amount)}` : ''})`;
  if (plan.status === 'short') {
    label = t('Do wypłaty brakuje');
    value = -plan.free;
    show = rounded;
    detail = plan.covers_bills
      ? plan.goals_total > 0 && -plan.free > plan.reserved
        ? t('Na rachunki wystarczy, ale część pieniędzy na cele jest już wydana.')
        : t('Na rachunki wystarczy, ale nie na całą kwotę, którą chcesz odłożyć.')
      : t('Rachunki do {date} są większe niż stan konta.', { date: payday });
  } else if (plan.status === 'over') {
    label = t('Dziś przekroczone o');
    value = plan.over_today;
    show = rounded;
    if (plan.tomorrow_per_day !== null) {
      detail = plan.budget?.limits_today
        ? t('Od jutra {amount} dziennie i zmieścisz się w budżecie.', { amount: spendable(plan.tomorrow_per_day) })
        : t('Od jutra {amount} dziennie i wystarczy do wypłaty.', { amount: spendable(plan.tomorrow_per_day) });
    }
  } else if (plan.spent_today > 0) {
    detail = `${t('Dziś wydano {spent} z {limit}', { spent: rounded(plan.spent_today), limit: spendable(plan.per_day) })} · ${detail}`;
  }

  if (plan.status === 'ok' && plan.budget?.limits_today) {
    reason = t('Tyle, żeby zmieścić się w budżecie. Stan konta pozwala na {amount}.', { amount: spendable(plan.budget.by_balance) });
  } else if (plan.status === 'ok' && plan.budget?.used_up) {
    reason = t('Budżet na ten miesiąc jest już wykorzystany. To kwota ze stanu konta.');
  }
  const amount = show(value);

  const parts = [
    { label: t('Stan konta'), value: plan.current },
    { label: t('Rachunki'), value: plan.bills_total },
    { label: plan.goals_total > 0 ? t('Cele i oszczędności') : t('Odkładasz'), value: plan.reserved + plan.goals_total },
  ];

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      style={styles.hero}
      onPress={() => router.push('/plan/settings')}
      accessibilityRole="button"
      accessibilityLabel={[`${label}: ${amount}`, reason, detail].filter(Boolean).join('. ')}
    >
      <View style={styles.heroTop}>
        <Text style={styles.heroLabel}>{label}</Text>
        <Ionicons name="create-outline" size={18} color={colors.onPrimary} />
      </View>
      <CountUp value={value} format={show} enabled={countUp} style={[styles.heroAmount, tabular]} adjustsFontSizeToFit numberOfLines={1} />
      {reason ? <Text style={[styles.heroDetail, styles.heroReason]}>{reason}</Text> : null}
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

/**
 * Shown until the account balance is given. The sum of the entries is not an account balance,
 * so it is named as what it is and never shown as money someone has.
 */
export function SetupHero({ entries }: { entries: { balance: number; income: number; expenses: number } | null }) {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = createStyles(colors);
  return (
    <View style={styles.hero}>
      <Text style={styles.setupTitle}>{t('Ile możesz dziś wydać?')}</Text>
      <Text style={styles.heroDetail}>{t('Podaj stan konta i dzień wypłaty. Policzymy kwotę na każdy dzień.')}</Text>
      <TouchableOpacity style={styles.setupButton} onPress={() => router.push('/setup')} activeOpacity={0.85} accessibilityRole="button">
        <Text style={styles.setupButtonText}>{t('Oblicz moją kwotę na dziś')}</Text>
      </TouchableOpacity>
      {entries ? (
        <>
          <View style={styles.heroDivider} />
          <View style={styles.heroRow}>
            {[
              { label: t('Przychody'), value: entries.income },
              { label: t('Wydatki'), value: entries.expenses },
              { label: t('Bilans wpisów'), value: entries.balance },
            ].map((part) => (
              <View key={part.label} style={styles.heroCol}>
                <Text style={styles.heroColLabel}>{part.label}</Text>
                <Text style={[styles.heroColValue, tabular]} numberOfLines={1} adjustsFontSizeToFit>{rounded(part.value)}</Text>
              </View>
            ))}
          </View>
          <Text style={styles.setupNote}>{t('To suma wpisów w Cashflo z tego miesiąca, a nie stan konta.')}</Text>
        </>
      ) : null}
    </View>
  );
}

/** What the plan has to say, if anything: a warning, an old balance to check, or that all is well. */
export function planNotice(plan: SpendingPlan): 'runs_out' | 'over_budget' | 'stale' | 'fine' | null {
  if (plan.forecast?.runs_out) return 'runs_out';
  if (budgetOverrun(plan) >= 1) return 'over_budget';
  if (plan.balance_stale) return 'stale';
  if (plan.forecast && plan.forecast.left_at_payday >= 1 && !plan.budget?.used_up) return 'fine';
  return null;
}

/** How far past this month's budget the usual pace leads. */
function budgetOverrun(plan: SpendingPlan): number {
  if (!plan.forecast || !plan.budget?.limits_today) return 0;
  const restOfToday = Math.max(plan.forecast.pace - plan.spent_today, 0);
  return restOfToday + plan.forecast.pace * (plan.budget.days - 1) - plan.budget.left;
}

/** A warning when the usual pace is too fast, and a reminder to check an old balance. */
export function PlanNotice({ plan }: { plan: SpendingPlan }) {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = createStyles(colors);
  const { forecast } = plan;
  // The same amount as in the hero, unless today's is already spent
  const enough = plan.status === 'over' ? plan.tomorrow_per_day ?? 0 : plan.per_day;

  const notice = planNotice(plan);

  if (notice === 'runs_out' && forecast?.runs_out) {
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
  if (notice === 'over_budget' && forecast) {
    return (
      <Card style={{ borderColor: colors.warning }}>
        <View style={styles.row}>
          <Ionicons name="alert-circle" size={20} color={colors.warning} />
          <Text style={styles.noticeTitle}>{t('W tym tempie przekroczysz budżet o {amount}', { amount: rounded(budgetOverrun(plan)) })}</Text>
        </View>
        <Text style={styles.text}>
          {t('Zwykle wydajesz ok. {pace} dziennie. Przy {amount} dziennie zmieścisz się do końca miesiąca.', {
            pace: rounded(forecast.pace),
            amount: spendable(enough),
          })}
        </Text>
      </Card>
    );
  }
  if (notice === 'stale') {
    return (
      <TouchableOpacity activeOpacity={0.8} onPress={() => router.push('/plan/settings')} accessibilityRole="button">
        <Card style={styles.promptCard}>
          <Ionicons name="refresh" size={20} color={colors.primaryText} style={{ marginRight: space.md }} />
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>{t('Czy stan konta się zgadza?')}</Text>
            <Text style={styles.muted}>{t('Według Cashflo masz {amount}. Popraw, jeśli w banku jest inaczej.', { amount: rounded(plan.current) })}</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.textLight} />
        </Card>
      </TouchableOpacity>
    );
  }
  if (notice === 'fine' && forecast) {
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

/** "Can I buy this?": what a purchase would change. A simulation: nothing is saved until the person saves it. */
export function PurchaseCheck({ plan, isPro, startOpen = false }: { plan: SpendingPlan; isPro: boolean; startOpen?: boolean }) {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = createStyles(colors);
  const [open, setOpen] = useState(startOpen);
  const [price, setPrice] = useState('');
  const counted = useRef(new Set<number>());

  const amount = parseAmount(price);
  const valid = Number.isFinite(amount) && amount > 0;

  // One check is a price someone stopped at, not every digit on the way. The price itself isn't sent.
  useEffect(() => {
    if (!open || !valid || counted.current.has(amount)) return;
    const timer = setTimeout(() => {
      counted.current.add(amount);
      track('purchase_simulation_used');
    }, 1500);
    return () => clearTimeout(timer);
  }, [open, valid, amount]);

  const money = (value: number) => formatCurrency(value, { hideZeroDecimals: true });
  const effect = valid ? purchaseEffect(plan, amount) : null;
  let summary = '';
  let serious = false;
  if (effect) {
    if (effect.missing > 0) {
      summary = t('Przed wypłatą zabraknie {amount}.', { amount: money(effect.missing) });
      serious = true;
    } else if (effect.fromSavings > 0) {
      summary = t('Ten zakup zabierze {amount} z odkładanych pieniędzy.', { amount: money(effect.fromSavings) });
    } else if (effect.overBudget >= 1) {
      summary = t('Pieniędzy starczy, ale przekroczysz budżet na ten miesiąc o {amount}.', { amount: money(effect.overBudget) });
    } else {
      summary = t('Ten zakup zmniejszy Twój dzienny budżet o {amount}.', { amount: money(effect.dailyBefore - effect.dailyAfter) });
    }
  }
  const rows = effect
    ? [
        { label: t('Dziennie'), before: effect.dailyBefore, after: effect.dailyAfter },
        { label: t('Na życie do wypłaty'), before: effect.freeBefore, after: effect.freeAfter },
        ...(effect.reservedBefore > 0 ? [{ label: t('Cele i oszczędności'), before: effect.reservedBefore, after: effect.reservedAfter }] : []),
      ]
    : [];

  return (
    <Card>
      <TouchableOpacity
        style={styles.row}
        onPress={() => (isPro ? setOpen(!open) : router.push(proRoute('purchase')))}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
      >
        <Ionicons name="cart-outline" size={20} color={colors.primaryText} />
        <View style={{ flex: 1, marginLeft: space.sm }}>
          <Text style={styles.title}>{t('Czy mogę to kupić?')}</Text>
          {open ? null : <Text style={styles.muted}>{t('Zobacz skutki zakupu, zanim zapłacisz')}</Text>}
        </View>
        {isPro ? <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textLight} /> : <ProBadge />}
      </TouchableOpacity>
      {open && isPro ? (
        <>
          <View style={styles.priceBox}>
            <TextInput
              style={[styles.priceInput, tabular]}
              value={price}
              onChangeText={(value) => setPrice(sanitizeAmountInput(value))}
              placeholder={t('Cena')}
              placeholderTextColor={colors.textLight}
              keyboardType="decimal-pad"
              accessibilityLabel={t('Cena')}
            />
            <Text style={styles.muted}>{currencySymbol()}</Text>
          </View>
          {effect ? (
            <>
              <View style={[styles.effectRow, { marginTop: space.md }]}>
                <Text style={[styles.effectHead, { flex: 1 }]} />
                <Text style={[styles.effectHead, styles.effectCol]}>{t('Teraz')}</Text>
                <Text style={[styles.effectHead, styles.effectCol]}>{t('Po zakupie')}</Text>
              </View>
              {rows.map((r) => (
                <View key={r.label} style={[styles.effectRow, styles.effectLine]}>
                  <Text style={styles.effectLabel}>{r.label}</Text>
                  <Text style={[styles.effectCol, styles.effectBefore, tabular]} numberOfLines={1} adjustsFontSizeToFit>{money(r.before)}</Text>
                  <Text style={[styles.effectCol, styles.effectAfter, tabular]} numberOfLines={1} adjustsFontSizeToFit>{money(r.after)}</Text>
                </View>
              ))}
              <Text accessibilityLiveRegion="polite" style={[styles.text, styles.effectSummary, serious && { color: colors.error }]}>{summary}</Text>
              <Button
                title={t('Kupione? Zapisz wydatek')}
                variant="secondary"
                onPress={() => {
                  router.push({ pathname: '/transaction/add', params: { amount: String(amount) } });
                  // Already counted once it is saved, so the old price must not stay here
                  setOpen(false);
                  setPrice('');
                }}
                style={{ marginTop: space.md }}
              />
            </>
          ) : null}
          <Text style={[styles.muted, { marginTop: space.sm }]}>{t('To tylko symulacja. Nic nie zapisujemy.')}</Text>
        </>
      ) : null}
    </Card>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    hero: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: space.xl, marginBottom: space.md },
    heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    heroLabel: { color: colors.onPrimary, fontSize: 16, fontWeight: '700' },
    heroAmount: { ...brandText, color: colors.onPrimary, fontSize: 56, lineHeight: 66, letterSpacing: -1.6, marginTop: 2 },
    heroReason: { fontWeight: '600', marginBottom: 2 },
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
    setupTitle: { ...brandText, color: colors.onPrimary, fontSize: 28, lineHeight: 34, letterSpacing: -0.6, marginBottom: 4 },
    setupButton: { backgroundColor: colors.onPrimary, borderRadius: radius.md, minHeight: 50, alignItems: 'center', justifyContent: 'center', marginTop: space.lg, paddingHorizontal: space.md },
    setupButtonText: { color: colors.primary, fontSize: 16, fontWeight: '700', textAlign: 'center' },
    setupNote: { color: colors.onPrimary, opacity: 0.85, fontSize: 13, lineHeight: 18, marginTop: space.md },
    effectRow: { flexDirection: 'row', alignItems: 'center' },
    effectLine: { borderTopWidth: 1, borderTopColor: colors.divider, paddingVertical: space.sm + 2 },
    effectHead: { fontSize: 12, fontWeight: '700', color: colors.textLight, marginBottom: space.xs },
    effectLabel: { flex: 1, fontSize: 14, color: colors.textSecondary },
    effectCol: { width: 96, textAlign: 'right' },
    effectBefore: { fontSize: 15, color: colors.textSecondary },
    effectAfter: { fontSize: 16, fontWeight: '800', color: colors.text },
    effectSummary: { fontSize: 15, fontWeight: '600' },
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
    link: { fontSize: 14, fontWeight: '600', color: colors.primaryText, marginTop: space.sm },
  });
