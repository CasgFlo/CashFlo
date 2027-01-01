import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import { SpendingPlan } from '../utils/types';
import { formatCurrency } from '../utils/format';
import { t } from '../utils/i18n';
import { Card, space, tabular } from './ui';

const money = (value: number) => formatCurrency(Math.round(value), { hideZeroDecimals: true });
const MAX_GOALS = 4;

interface Part {
  key: string;
  label: string;
  hint?: string;
  value: number;
  color: string;
  strong?: boolean;
}

/**
 * What every part of the account balance is for, so a big number there isn't taken for money to spend.
 * The parts always add up to the balance.
 */
export function moneyParts(plan: SpendingPlan, palette: string[]): Part[] {
  const [bills, aside, usual, spare, ...goalColors] = palette;
  const parts: Part[] = plan.goals.slice(0, MAX_GOALS).map((g, i) => ({
    key: g.id,
    label: g.name,
    hint: g.amount >= g.target ? t('cel osiągnięty') : t('z {amount}', { amount: money(g.target) }),
    value: g.amount,
    color: goalColors[i % goalColors.length],
  }));
  const others = plan.goals.slice(MAX_GOALS).reduce((sum, g) => sum + g.amount, 0);
  if (others > 0) parts.push({ key: 'others', label: t('Pozostałe cele'), value: others, color: goalColors[0] });
  if (plan.reserved > 0) parts.push({ key: 'aside', label: t('Do odłożenia'), value: plan.reserved, color: aside });
  if (plan.bills_total > 0) parts.push({ key: 'bills', label: t('Rachunki do wypłaty'), value: plan.bills_total, color: bills });
  if (plan.free > 0) {
    // With a known pace the rest splits into everyday spending and a real surplus
    const surplus = plan.forecast ? Math.min(Math.max(plan.forecast.left_at_payday, 0), plan.free) : 0;
    if (surplus >= 1) {
      if (plan.free - surplus >= 1) parts.push({ key: 'usual', label: t('Zwykłe wydatki do wypłaty'), value: plan.free - surplus, color: usual });
      parts.push({ key: 'spare', label: t('Nadwyżka'), hint: t('na nowy cel albo przyjemności'), value: surplus, color: spare, strong: true });
    } else {
      parts.push({ key: 'free', label: t('Na życie do wypłaty'), value: plan.free, color: usual, strong: true });
    }
  }
  return parts;
}

export function MoneyMap({ plan, undecided = false, action = true }: { plan: SpendingPlan; undecided?: boolean; action?: boolean }) {
  const { colors } = useTheme();
  const router = useRouter();
  if (plan.current <= 0) return null;
  const parts = moneyParts(plan, [colors.info, colors.textLight, colors.primaryText, colors.accent, '#8654CC', '#C04468', '#1F7F98', '#B8621B']);
  const total = parts.reduce((sum, p) => sum + p.value, 0);
  const surplus = parts.some((p) => p.key === 'spare');
  const openGoals = () => router.push({ pathname: '/(tabs)/goals', params: { from: 'home' } });
  return (
    <Card>
      <View style={styles.head}>
        <Text style={[styles.title, { color: colors.text }]}>{t('Na co masz te pieniądze')}</Text>
        <Text style={[styles.total, tabular, { color: colors.text }]}>{money(plan.current)}</Text>
      </View>
      <View style={styles.bar} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
        {parts.map((p) => <View key={p.key} style={{ flexGrow: p.value / total, flexBasis: 0, minWidth: 3, backgroundColor: p.color }} />)}
      </View>
      {parts.map((p) => (
        <View key={p.key} style={styles.row} accessible accessibilityLabel={`${p.label}: ${money(p.value)}`}>
          <View style={[styles.dot, { backgroundColor: p.color }]} />
          <Text style={[styles.label, { color: colors.text }, p.strong && styles.strong]}>
            {p.label}
            {p.hint ? <Text style={[styles.hint, { color: colors.textSecondary }]}>{`  ${p.hint}`}</Text> : null}
          </Text>
          <Text style={[styles.value, tabular, { color: colors.text }, p.strong && styles.strong]}>{money(p.value)}</Text>
        </View>
      ))}
      {plan.free > 0 && !plan.forecast ? (
        <Text style={[styles.note, { color: colors.textSecondary }]}>{t('Po dwóch tygodniach wpisów pokażemy tu też nadwyżkę.')}</Text>
      ) : null}
      {action && (undecided || surplus) ? (
        <TouchableOpacity onPress={openGoals} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button" style={styles.link}>
          <Text style={[styles.linkText, { color: colors.primaryText }]}>
            {undecided ? t('Zaznacz, czy pieniądze na cele są na tym koncie') : t('Przeznacz nadwyżkę na cel')}
          </Text>
        </TouchableOpacity>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.md },
  title: { flex: 1, fontSize: 15, fontWeight: '700' },
  total: { fontSize: 18, fontWeight: '800' },
  bar: { flexDirection: 'row', height: 12, borderRadius: 6, overflow: 'hidden', gap: 2, marginTop: space.md, marginBottom: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: space.sm },
  label: { flex: 1, fontSize: 14, lineHeight: 19, marginRight: space.sm },
  hint: { fontSize: 13 },
  value: { fontSize: 15, fontWeight: '600' },
  strong: { fontWeight: '800' },
  note: { fontSize: 13, lineHeight: 18, marginTop: space.xs },
  link: { marginTop: space.sm },
  linkText: { fontSize: 14, fontWeight: '700' },
});
