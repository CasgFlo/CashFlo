import React, { useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme, ThemeColors } from '../contexts/ThemeContext';
import api from '../utils/api';
import { apiErrorMessage, formatCurrency } from '../utils/format';
import { CoachOverview, CoachQuestion } from '../utils/types';
import { Card, Chip, tabular, space } from './ui';
import { t, maskAmounts } from '../utils/i18n';

/**
 * Questions about the user's spending ("Why so much on fuel?") and the savings counter.
 * Only subscriptions the user says they cancelled count as saved.
 */
export function CoachSection({
  coach,
  onChange,
  questionOnly = false,
}: {
  coach: CoachOverview | null;
  onChange: (next: CoachOverview) => void;
  questionOnly?: boolean;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = createStyles(colors);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  if (!coach) return null;
  const { questions, savings, locked_count } = coach;
  const question = questions[0];
  const showSavings = !questionOnly && (savings.saved_yearly > 0 || savings.potential_yearly > 0);
  if (!question && !showSavings) return null;

  const send = async (key: string, answer: string): Promise<boolean> => {
    setBusyKey(key);
    try {
      const res = await api.post('/coach/answer', { key, answer });
      onChange({
        ...coach,
        questions: coach.questions.filter((q) => q.key !== key),
        savings: res.data.savings,
      });
      return true;
    } catch (error) {
      Alert.alert(t('Nie udało się zapisać odpowiedzi'), apiErrorMessage(error, t('Spróbuj ponownie za chwilę.')));
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const answerQuestion = async (q: CoachQuestion, value: string) => {
    const saved = await send(q.key, value);
    if (saved && value === 'review') router.push('/recurring');
  };

  return (
    <>
      {showSavings ? (
        <Card style={styles.savingsCard}>
          <View style={styles.row}>
            <Ionicons name="leaf" size={18} color={colors.primaryText} />
            <Text style={styles.label}>{t('Zaoszczędzone dzięki Cashflo')}</Text>
          </View>
          <Text style={[styles.amount, tabular]}>{t('{amount} rocznie', { amount: formatCurrency(savings.saved_yearly, { hideZeroDecimals: true }) })}</Text>
          <Text style={styles.muted}>
            {savings.saved_items.length > 0
              ? t('Anulowane: {names}.', { names: savings.saved_items.map((i) => i.name).join(', ') })
              : t('Liczą się tylko subskrypcje, które potwierdzisz jako anulowane.')}
          </Text>
          {savings.potential_items.length > 0 ? (
            <View style={styles.potential}>
              <Text style={styles.potentialTitle}>
                {t('Do odzyskania: {amount} rocznie', { amount: formatCurrency(savings.potential_yearly, { hideZeroDecimals: true }) })}
              </Text>
              {savings.potential_items.map((item) => (
                <View key={item.key} style={styles.potentialRow}>
                  <Text style={styles.potentialName} numberOfLines={1}>
                    {item.name} · {t('{amount}/rok', { amount: formatCurrency(item.yearly_amount, { hideZeroDecimals: true }) })}
                  </Text>
                  <TouchableOpacity
                    disabled={busyKey === item.key}
                    onPress={() => send(item.key, 'cancelled')}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityRole="button"
                  >
                    <Text style={styles.link}>{t('Anulowano')}</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          ) : null}
        </Card>
      ) : null}

      {question ? (
        <Card>
          <View style={styles.row}>
            <Ionicons name="help-circle" size={18} color={colors.warning} />
            <Text style={styles.label} numberOfLines={2}>{maskAmounts(question.title)}</Text>
          </View>
          <Text style={styles.text}>{maskAmounts(question.text)}</Text>
          <View style={styles.answers}>
            {question.answers.map((a) => (
              <Chip
                key={a.value}
                label={a.label}
                selected={false}
                onPress={() => {
                  if (busyKey === null) answerQuestion(question, a.value);
                }}
              />
            ))}
          </View>
          {locked_count > 0 ? <Text style={styles.muted}>{t('Kolejne pytania odblokuje Pro.')}</Text> : null}
        </Card>
      ) : null}
    </>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    savingsCard: { borderColor: colors.primary },
    row: { flexDirection: 'row', alignItems: 'center' },
    label: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text, marginLeft: 6 },
    amount: { fontSize: 24, fontWeight: '800', color: colors.text, marginTop: space.sm, marginBottom: 2 },
    muted: { fontSize: 13, color: colors.textSecondary, marginTop: space.xs },
    text: { fontSize: 14, color: colors.text, lineHeight: 20, marginTop: space.sm },
    answers: { flexDirection: 'row', flexWrap: 'wrap', marginTop: space.md, marginBottom: -space.sm },
    potential: { marginTop: space.md, paddingTop: space.md, borderTopWidth: 1, borderTopColor: colors.divider },
    potentialTitle: { fontSize: 14, fontWeight: '700', color: colors.text },
    potentialRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: space.sm },
    potentialName: { flex: 1, fontSize: 14, color: colors.text, marginRight: space.sm },
    link: { fontSize: 14, fontWeight: '600', color: colors.primaryText },
  });
