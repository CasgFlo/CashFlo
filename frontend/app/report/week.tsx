import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import api from '../../utils/api';
import { AdvisorStep, WeeklyReport } from '../../utils/types';
import { apiErrorMessage } from '../../utils/format';
import { advisorUrl, exact, shortDay, withClock } from '../../utils/plan';
import { t } from '../../utils/i18n';
import { FormScreen, Note } from '../../components/form';
import { StepRow } from '../../components/Advisor';
import { Card, EmptyState, SectionHeader, space, tabular } from '../../components/ui';

/** One week: what went out and in, how it compares with the plan, and what was really put aside. */
export default function WeekScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  usePreferences();
  const [back, setBack] = useState(1);
  const [r, setR] = useState<WeeklyReport | null>(null);
  const [step, setStep] = useState<AdvisorStep | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    Promise.all([api.get(withClock(`/reports/weekly?back=${back}`)), api.get(advisorUrl())])
      .then(([report, advisor]) => {
        setR(report.data);
        setStep(advisor.data.steps[0] ?? null);
        setError(null);
      })
      .catch((e) => setError(apiErrorMessage(e, t('Nie udało się wczytać danych.'))));
  }, [back]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const line = (label: string, value: string, first = false, hint?: string) => (
    <View style={[styles.row, !first && { borderTopWidth: 1, borderTopColor: colors.divider }]}>
      <View style={{ flex: 1 }}>
        <Text style={{ fontSize: 15, color: colors.text }}>{label}</Text>
        {hint ? <Text style={{ fontSize: 13, color: colors.textSecondary }}>{hint}</Text> : null}
      </View>
      <Text style={[styles.value, tabular, { color: colors.text }]}>{value}</Text>
    </View>
  );
  const arrow = (icon: 'chevron-back' | 'chevron-forward', delta: number, off: boolean, label: string) => (
    <TouchableOpacity style={[styles.arrow, off && { opacity: 0.35 }]} disabled={off} onPress={() => setBack(back + delta)} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={20} color={colors.text} />
    </TouchableOpacity>
  );

  return (
    <FormScreen title={t('Podsumowanie tygodnia')} loading={!r && !error} error={error}>
      {r ? (
        <>
          <View style={styles.switcher}>
            {arrow('chevron-back', 1, back >= 5, t('Poprzedni tydzień'))}
            <Text style={{ fontSize: 16, fontWeight: '700', color: colors.text }}>{`${shortDay(r.from)} – ${shortDay(r.to)}`}</Text>
            {arrow('chevron-forward', -1, back === 0, t('Następny tydzień'))}
          </View>
          {r.expenses === 0 && r.income === 0 && r.confirmed_days === 0 ? (
            <EmptyState icon="calendar-outline" title={t('W tym tygodniu nie ma wpisów')} text={t('Dodaj wydatki albo wgraj historię z banku.')} actionLabel={t('Dodaj wydatek')} onAction={() => router.push('/transaction/add')} />
          ) : (
            <>
              <Card>
                {line(t('Wydatki'), exact(r.expenses), true)}
                {line(t('Przychody'), exact(r.income))}
                {line(
                  t('Wynik względem planu'),
                  r.against_plan === null ? '–' : `${r.against_plan < 0 ? '−' : '+'}${exact(Math.abs(r.against_plan))}`, false,
                  t('{n} z {all} dni potwierdzonych', { n: r.confirmed_days, all: r.days })
                )}
                {line(t('Odłożone'), exact(r.put_aside), false, t('Wpłaty na cele i odłożone nadwyżki'))}
              </Card>
              <Note>{t('Wynik względem planu to nie oszczędności. Liczymy go tylko z potwierdzonych dni.')}</Note>
              {r.categories.length > 0 ? (
                <>
                  <SectionHeader title={t('Największe kategorie')} />
                  <Card>{r.categories.map((c, i) => <View key={c.category}>{line(c.category, exact(c.amount), i === 0)}</View>)}</Card>
                </>
              ) : null}
            </>
          )}
          {step ? (
            <>
              <SectionHeader title={t('Najważniejsze teraz')} />
              <Card style={{ paddingVertical: space.xs }}><StepRow step={step} onChange={load} /></Card>
            </>
          ) : null}
          {r.unfinished ? <Note>{t('Ten tydzień jeszcze trwa, więc liczby się zmienią.')}</Note> : null}
        </>
      ) : null}
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  switcher: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
  arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md },
  value: { fontSize: 17, fontWeight: '800' },
});
