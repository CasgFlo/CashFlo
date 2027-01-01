import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import { Goal } from '../utils/types';
import { formatCurrency } from '../utils/format';
import { t } from '../utils/i18n';
import { Card, ProgressBar, SectionHeader, space, tabular } from './ui';

const SHOWN = 3;

/** Savings goals with their progress, or an invitation to set the first one. `from` is where "back" returns to. */
export function GoalsCard({ goals, from }: { goals: Goal[]; from: 'home' | 'advisor' }) {
  const { colors } = useTheme();
  const router = useRouter();
  const open = () => router.push({ pathname: '/(tabs)/goals', params: { from } });
  const money = (value: number) => formatCurrency(value, { hideZeroDecimals: true });
  return (
    <>
      <SectionHeader title={t('Cele oszczędnościowe')} actionLabel={goals.length > 0 ? t('Wszystkie') : undefined} onAction={open} />
      <TouchableOpacity activeOpacity={0.8} onPress={open} accessibilityRole="button">
        {goals.length === 0 ? (
          <Card style={styles.empty}>
            <Ionicons name="flag-outline" size={22} color={colors.primaryText} />
            <Text style={[styles.emptyText, { color: colors.text }]}>{t('Na co odkładasz? Ustaw cel, a policzymy, kiedy go osiągniesz.')}</Text>
            <Ionicons name="chevron-forward" size={18} color={colors.textLight} />
          </Card>
        ) : (
          <Card>
            {goals.slice(0, SHOWN).map((g, i) => (
              <View key={g.id} style={i > 0 && { marginTop: space.lg }}>
                <View style={styles.top}>
                  <Text style={[styles.name, { color: colors.text }]} numberOfLines={1}>{g.name}</Text>
                  <Text style={[styles.amount, tabular, { color: colors.textSecondary }]}>{`${money(g.current_amount)} / ${money(g.target_amount)}`}</Text>
                </View>
                <ProgressBar value={g.target_amount > 0 ? g.current_amount / g.target_amount : 0} color={colors.primaryText} />
              </View>
            ))}
          </Card>
        )}
      </TouchableOpacity>
    </>
  );
}

const styles = StyleSheet.create({
  empty: { flexDirection: 'row', alignItems: 'center' },
  emptyText: { flex: 1, fontSize: 14, lineHeight: 20, marginHorizontal: space.md },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: space.sm, gap: space.md },
  name: { flex: 1, fontSize: 15, fontWeight: '700' },
  amount: { fontSize: 14 },
});
