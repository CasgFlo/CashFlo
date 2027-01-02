import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import { MoneySegment, SegmentKey, SpendingPlan } from '../utils/types';
import { rounded } from '../utils/plan';
import { segmentColor, segmentLabel } from '../utils/money';
import { t } from '../utils/i18n';
import { Card, space, tabular } from './ui';

/** The money as one bar, each purpose in its own colour. */
export function MoneyBar({ segments, height = 12, onPress, chosen }: { segments: MoneySegment[]; height?: number; onPress?: (key: SegmentKey) => void; chosen?: SegmentKey | null }) {
  const { colors } = useTheme();
  const shown = segments.filter((s) => s.amount > 0);
  const total = shown.reduce((sum, s) => sum + s.amount, 0);
  if (!total) return null;
  return (
    <View style={[styles.bar, { height, borderRadius: height / 2 }]} {...(onPress ? {} : { importantForAccessibility: 'no-hide-descendants', accessibilityElementsHidden: true })}>
      {shown.map((s) => {
        const style = { flexGrow: s.amount / total, flexBasis: 0, minWidth: onPress ? 10 : 3, backgroundColor: segmentColor(s.key, colors), opacity: chosen && chosen !== s.key ? 0.4 : 1 };
        return onPress ? (
          <TouchableOpacity key={s.key} style={style} onPress={() => onPress(s.key)} accessibilityRole="button" accessibilityLabel={`${segmentLabel(s.key)}: ${rounded(s.amount)}`} />
        ) : <View key={s.key} style={style} />;
      })}
    </View>
  );
}

/** "Moje pieniądze" on the home screen: all of it, what is kept and what can be used. */
export function MoneyMap({ plan }: { plan: SpendingPlan }) {
  const { colors } = useTheme();
  const router = useRouter();
  const free = Math.max(plan.free, 0);
  const rows = [
    { label: t('Łącznie'), value: plan.total },
    { label: t('Zarezerwowane'), value: Math.max(plan.total - free, 0) },
    { label: t('Do wykorzystania'), value: free },
  ];
  return (
    <TouchableOpacity activeOpacity={0.8} onPress={() => router.push('/money')} accessibilityRole="button" accessibilityLabel={`${t('Moje pieniądze')}. ${rows.map((r) => `${r.label}: ${rounded(r.value)}`).join('. ')}`}>
      <Card>
        <View style={styles.head}>
          <Text style={[styles.title, { color: colors.text }]}>{t('Moje pieniądze')}</Text>
          <Ionicons name="chevron-forward" size={18} color={colors.textLight} />
        </View>
        <MoneyBar segments={plan.segments} />
        <View style={styles.cols}>
          {rows.map((r, i) => (
            <View key={r.label} style={{ flexShrink: 1 }}>
              <Text style={[styles.label, { color: colors.textSecondary }]} numberOfLines={1}>{r.label}</Text>
              <Text style={[styles.value, tabular, { color: i === 2 ? colors.primaryText : colors.text }]} numberOfLines={1} adjustsFontSizeToFit>{rounded(r.value)}</Text>
            </View>
          ))}
        </View>
      </Card>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 15, fontWeight: '700' },
  bar: { flexDirection: 'row', overflow: 'hidden', gap: 2, marginTop: space.md },
  cols: { flexDirection: 'row', justifyContent: 'space-between', gap: space.md, marginTop: space.md },
  label: { fontSize: 12 },
  value: { fontSize: 17, fontWeight: '800', marginTop: 2 },
});
