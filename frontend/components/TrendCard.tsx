import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { format } from 'date-fns';
import { useTheme, ThemeColors } from '../contexts/ThemeContext';
import { TrendMonth } from '../utils/types';
import { formatCurrency, formatMonthLabel } from '../utils/format';
import { t, dateLocale } from '../utils/i18n';
import { Card, tabular, space } from './ui';

const HEIGHT = 112;

/** Income next to spending, month by month. Tapping a month opens it. */
export function TrendCard({ months: all, selected, onSelect }: { months: TrendMonth[]; selected: { year: number; month: number }; onSelect: (year: number, month: number) => void }) {
  const { colors } = useTheme();
  const styles = createStyles(colors);
  // Nothing before the first entry, so a new account doesn't start with a row of gaps
  const months = all.slice(Math.max(all.findIndex((m) => m.income > 0 || m.expenses > 0), 0));
  const max = Math.max(...months.map((m) => Math.max(m.income, m.expenses)), 0);
  const now = new Date();
  // The month that is still going would drag the average down
  const full = months.filter((m) => m.expenses > 0 && m.income > 0 && !(m.year === now.getFullYear() && m.month === now.getMonth() + 1));
  if (max <= 0 || months.filter((m) => m.expenses > 0 || m.income > 0).length < 2) return null;
  const average = full.length ? full.reduce((sum, m) => sum + m.income - m.expenses, 0) / full.length : null;

  return (
    <Card>
      <Text style={styles.title}>{t('Ostatnie miesiące')}</Text>
      {average !== null ? (
        <Text style={styles.text}>
          {average >= 0
            ? t('Średnio zostaje {amount} miesięcznie', { amount: formatCurrency(Math.round(average), { hideZeroDecimals: true }) })
            : t('Średnio brakuje {amount} miesięcznie', { amount: formatCurrency(Math.round(-average), { hideZeroDecimals: true }) })}
        </Text>
      ) : null}
      <View style={styles.chart}>
        {months.map((m) => {
          const active = m.year === selected.year && m.month === selected.month;
          const bar = (value: number, color: string) => (
            <View style={[styles.bar, { height: value > 0 ? Math.max((value / max) * HEIGHT, 3) : 0, backgroundColor: color }]} />
          );
          return (
            <TouchableOpacity
              key={`${m.year}-${m.month}`}
              style={[styles.month, active && { backgroundColor: colors.surfaceAlt }]}
              onPress={() => onSelect(m.year, m.month)}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`${formatMonthLabel(m.year, m.month)}: ${t('Przychody')} ${formatCurrency(m.income)}, ${t('Wydatki')} ${formatCurrency(m.expenses)}`}
            >
              <View style={styles.bars}>
                {bar(m.income, colors.income)}
                {bar(m.expenses, colors.expense)}
              </View>
              <Text style={[styles.label, active && { color: colors.text, fontWeight: '700' }]}>
                {format(new Date(m.year, m.month - 1, 1), 'LLL', { locale: dateLocale() })}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
      <View style={styles.legend}>
        {[[colors.income, t('Przychody')], [colors.expense, t('Wydatki')]].map(([color, name]) => (
          <View key={name} style={styles.legendItem}>
            <View style={[styles.dot, { backgroundColor: color }]} />
            <Text style={[styles.text, tabular, { marginTop: 0 }]}>{name}</Text>
          </View>
        ))}
      </View>
    </Card>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    title: { fontSize: 15, fontWeight: '700', color: colors.text },
    text: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
    chart: { flexDirection: 'row', marginTop: space.md, marginHorizontal: -space.xs },
    month: { flex: 1, alignItems: 'center', borderRadius: 12, paddingTop: space.sm, paddingBottom: 6 },
    bars: { height: HEIGHT, flexDirection: 'row', alignItems: 'flex-end', gap: 3 },
    bar: { width: 14, borderTopLeftRadius: 4, borderTopRightRadius: 4 },
    label: { fontSize: 13, color: colors.textSecondary, marginTop: 6 },
    legend: { flexDirection: 'row', gap: space.lg, marginTop: space.sm },
    legendItem: { flexDirection: 'row', alignItems: 'center' },
    dot: { width: 10, height: 10, borderRadius: 3, marginRight: 6 },
  });
