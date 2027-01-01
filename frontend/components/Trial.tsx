import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import api from '../utils/api';
import { TrialOverview, TrialTipKey, TrialUse } from '../utils/types';
import { plural, t } from '../utils/i18n';
import { trialLeftLabel } from '../utils/pro';
import { Card, IconBubble, space } from './ui';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** What was really done during the free days; null until known or when there were none. */
export function useTrial(): TrialOverview | null {
  const { user } = useAuth();
  const [trial, setTrial] = useState<TrialOverview | null>(null);
  const relevant = user?.pro_source === 'trial' || !!user?.trial_ended;
  useFocusEffect(
    useCallback(() => {
      if (relevant) api.get('/trial').then((res) => setTrial(res.data)).catch(() => {});
    }, [relevant])
  );
  return relevant ? trial : null;
}

/** Only what was done at least once: the server leaves out the zeros. */
export const trialUseLines = (used: TrialUse): { key: string; icon: IconName; text: string }[] => {
  const lines: { key: keyof TrialUse; icon: IconName; text: (n: number) => string }[] = [
    { key: 'transactions', icon: 'create', text: (n) => plural(n, ['{n} dodana transakcja', '{n} dodane transakcje', '{n} dodanych transakcji'], ['{n} transaction added', '{n} transactions added']) },
    { key: 'imported', icon: 'cloud-upload', text: (n) => plural(n, ['{n} transakcja z banku', '{n} transakcje z banku', '{n} transakcji z banku'], ['{n} transaction from the bank', '{n} transactions from the bank']) },
    { key: 'purchases', icon: 'cart', text: (n) => plural(n, ['{n} sprawdzony zakup', '{n} sprawdzone zakupy', '{n} sprawdzonych zakupów'], ['{n} purchase checked', '{n} purchases checked']) },
    { key: 'questions', icon: 'chatbubble-ellipses', text: (n) => plural(n, ['{n} pytanie do Asystenta', '{n} pytania do Asystenta', '{n} pytań do Asystenta'], ['{n} question to the Assistant', '{n} questions to the Assistant']) },
    { key: 'recurring', icon: 'repeat', text: (n) => plural(n, ['{n} stała płatność pod kontrolą', '{n} stałe płatności pod kontrolą', '{n} stałych płatności pod kontrolą'], ['{n} regular payment tracked', '{n} regular payments tracked']) },
    { key: 'subscriptions', icon: 'play-circle', text: (n) => plural(n, ['{n} sprawdzona subskrypcja', '{n} sprawdzone subskrypcje', '{n} sprawdzonych subskrypcji'], ['{n} subscription reviewed', '{n} subscriptions reviewed']) },
    { key: 'goals', icon: 'flag', text: (n) => plural(n, ['{n} cel oszczędnościowy', '{n} cele oszczędnościowe', '{n} celów oszczędnościowych'], ['{n} savings goal', '{n} savings goals']) },
  ];
  return lines.filter((l) => (used[l.key] ?? 0) > 0).map((l) => ({ key: l.key, icon: l.icon, text: l.text(used[l.key] as number) }));
};

const tips = (): Record<TrialTipKey, { icon: IconName; title: string; text: string }> => ({
  purchase: { icon: 'cart', title: t('Planujesz większy zakup?'), text: t('Sprawdź, ile zostanie Ci na każdy dzień, zanim zapłacisz.') },
  ask: { icon: 'chatbubble-ellipses', title: t('Zapytaj o swoje pieniądze'), text: t('Na przykład: czy wystarczy mi do wypłaty?') },
  import: { icon: 'cloud-upload', title: t('Wgraj historię z banku'), text: t('Od razu zobaczysz, na co idą pieniądze, bez przepisywania.') },
  recurring: { icon: 'repeat', title: t('Ile kosztują Cię stałe opłaty?'), text: t('Dodaj rachunki i subskrypcje, a kwota na dziś będzie dokładniejsza.') },
  goal: { icon: 'flag', title: t('Odkładasz na coś?'), text: t('Ustaw cel, a policzymy, kiedy go osiągniesz.') },
  ending: { icon: 'time', title: '', text: t('Zobacz, co udało Ci się zrobić. Nic nie pobierze się samo.') },
});

/** One thing worth trying during the free days. Closing it hides it for good. */
export function TrialTip({ tip, daysLeft, onPress, onClose }: { tip: TrialTipKey; daysLeft: number; onPress: () => void; onClose: () => void }) {
  const { colors } = useTheme();
  const { icon, title, text } = tips()[tip];
  return (
    <TouchableOpacity activeOpacity={0.8} onPress={onPress} accessibilityRole="button">
      <Card style={styles.row}>
        <IconBubble name={icon} color={colors.primaryText} size={40} />
        <View style={styles.body}>
          <Text style={[styles.title, { color: colors.text }]}>{tip === 'ending' ? trialLeftLabel(daysLeft) : title}</Text>
          <Text style={[styles.text, { color: colors.textSecondary }]}>{text}</Text>
        </View>
        <TouchableOpacity
          onPress={onClose}
          hitSlop={{ top: 14, bottom: 14, left: 10, right: 14 }}
          accessibilityRole="button"
          accessibilityLabel={t('Ukryj wskazówkę')}
        >
          <Ionicons name="close" size={20} color={colors.textLight} />
        </TouchableOpacity>
      </Card>
    </TouchableOpacity>
  );
}

/** The list of what was done, one line each. */
export function TrialUseList({ used }: { used: TrialUse }) {
  const { colors } = useTheme();
  return (
    <Card>
      {trialUseLines(used).map((line, i) => (
        <View key={line.key} style={[styles.row, styles.line, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]}>
          <IconBubble name={line.icon} color={colors.primaryText} size={36} />
          <Text style={[styles.lineText, { color: colors.text }]}>{line.text}</Text>
        </View>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  body: { flex: 1, marginHorizontal: space.md },
  title: { fontSize: 15, fontWeight: '700', marginBottom: 2 },
  text: { fontSize: 13, lineHeight: 18 },
  line: { paddingVertical: space.md },
  lineText: { flex: 1, fontSize: 16, fontWeight: '600', marginLeft: space.md },
});
