import React, { useCallback, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import api from '../utils/api';
import { DayResult, Goal, PlanOverview } from '../utils/types';
import { apiErrorMessage } from '../utils/format';
import { exact, planUrl, shortDay, spendable, today, withClock } from '../utils/plan';
import { remindLater } from '../utils/reminders';
import { plural, t } from '../utils/i18n';
import { brandText } from '../components/brand';
import { CountUp, Rise } from '../components/motion';
import { FormScreen, Note } from '../components/form';
import { defaultTarget, TargetPicker } from '../components/TargetPicker';
import { Button, Card, EmptyState, ProgressBar, space, tabular } from '../components/ui';

type Choice = 'keep' | 'save' | 'split' | 'auto';

/** Closing a day: are all expenses in, what was left, and what happens with it. */
export default function DayScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { user } = useAuth();
  usePreferences();
  const params = useLocalSearchParams<{ day?: string }>();
  const [data, setData] = useState<PlanOverview | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [target, setTarget] = useState<string | null>(null);
  const [picking, setPicking] = useState<'save' | 'split' | null>(null);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [planRes, goalsRes] = await Promise.all([api.get(planUrl()), api.get('/goals')]);
      setData(planRes.data);
      setGoals(goalsRes.data);
      setTarget((current) => current ?? defaultTarget(goalsRes.data));
      setError(null);
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się wczytać danych.')));
      setData((d) => d ?? ({ plan: null, day: null } as any));
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const state = data?.day;
  const day: DayResult | null = params.day ? [state?.today, state?.to_confirm, state?.changed, state?.last].find((d) => d?.day === params.day) ?? null : state?.today ?? null;
  const isToday = day?.day === today();
  const plan = data?.plan;
  const automatic = !!user?.is_pro && !!state && state.rule.mode !== 'flexible';
  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));

  const send = async (choice: Choice, name = choice as string) => {
    setBusy(name);
    setError(null);
    try {
      const res = await api.post(withClock(`/days/${day!.day}/close`), { choice, target: choice === 'save' || choice === 'split' ? (day!.changed ? day!.target : target) : null });
      setData(res.data);
      setPicking(null);
      setChanging(false);
      if (name === 'confirm' && Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.')));
    } finally {
      setBusy(null);
    }
  };
  const reopen = async () => {
    setBusy('reopen');
    try {
      setData((await api.post(withClock(`/days/${day!.day}/reopen`))).data);
      setChanging(false);
    } catch (e) {
      setError(apiErrorMessage(e, t('Spróbuj ponownie za chwilę.')));
    } finally {
      setBusy(null);
    }
  };
  const later = async () => {
    await remindLater();
    close();
  };

  const confirmed = day?.status === 'confirmed' && !day.changed;
  const title = !day ? t('Podsumowanie dnia') : isToday ? t('Dzisiaj') : shortDay(day.day);
  const goalName = day?.target?.startsWith('goal:') ? goals.find((g) => `goal:${g.id}` === day.target)?.name : null;

  return (
    <FormScreen title={title} close loading={!data} error={error}>
      {data && !day ? (
        <EmptyState icon="moon-outline" title={plan ? t('Tego dnia nie ma w planie') : t('Podaj stan konta')} text={plan ? t('Wynik pokazujemy dla dni, w których plan już działał.') : t('Wtedy policzymy plan na każdy dzień.')} actionLabel={plan ? undefined : t('Ustaw plan')} onAction={() => router.replace('/setup')} />
      ) : null}

      {day && !confirmed ? (
        <>
          <Text style={[styles.title, { color: colors.text }]}>{day.changed ? t('Ten dzień się zmienił') : isToday ? t('Czy wszystkie dzisiejsze wydatki są zapisane?') : t('Czy wszystkie wydatki z tego dnia są zapisane?')}</Text>
          {day.changed ? (
            <Text style={[styles.text, { color: colors.textSecondary }]}>
              {t('Po zamknięciu dnia zmieniły się wpisy: było {before}, jest {after}.', { before: exact(day.spent), after: exact(day.changed.spent) })}
              {day.saved ? ` ${t('Odłożona kwota dostosuje się do nowej nadwyżki: {amount}.', { amount: exact(day.changed.surplus) })}` : ''}
            </Text>
          ) : null}
          <Summary day={day.changed ? { ...day, ...day.changed } : day} />
          {day.changed ? (
            <Button title={t('Zapisz poprawiony wynik')} onPress={() => send(day.choice === 'save' || day.choice === 'split' ? day.choice : 'keep', 'confirm')} loading={busy === 'confirm'} />
          ) : (
            <View style={{ gap: space.sm }}>
              <Button title={day.spent > 0 ? t('Tak, zakończ dzień') : isToday ? t('Dziś nic nie wydano') : t('Tego dnia nic nie wydano')} onPress={() => send(automatic ? 'auto' : 'keep', 'confirm')} loading={busy === 'confirm'} />
              <Button title={t('Dodaj brakujący wydatek')} icon="add" variant="secondary" onPress={() => router.push({ pathname: '/transaction/add', params: { day: day.day } })} />
              <Button title={t('Przypomnij później')} variant="ghost" onPress={later} />
            </View>
          )}
          <Note center>{t('Bez potwierdzenia wynik jest szacunkowy. Brak wpisów nie znaczy, że nic nie wydano.')}</Note>
        </>
      ) : null}

      {day && confirmed ? (
        day.over > 0 ? (
          <>
            <Text style={[styles.title, { color: colors.text }]}>{t('Dzień zamknięty')}</Text>
            <Summary day={day} />
            <Recovery day={day} overview={data!} />
            <Button title={t('Gotowe')} onPress={close} />
            <Button title={t('Cofnij zamknięcie dnia')} variant="ghost" onPress={reopen} loading={busy === 'reopen'} />
          </>
        ) : (
          <>
            <Rise from={60} enabled={user?.achievements !== false}>
              <View style={[styles.hero, { backgroundColor: colors.primary }]}>
                <View style={[styles.mark, { backgroundColor: colors.accent }]}><Ionicons name="checkmark" size={26} color={colors.onAccent} /></View>
                <Text style={[styles.heroText, { color: colors.onPrimary }]}>{day.surplus > 0 ? (isToday ? t('Świetna robota! Dzisiaj zostało dodatkowo') : t('Świetna robota! Zostało dodatkowo')) : t('Dzień zgodnie z planem')}</Text>
                <CountUp value={day.surplus} format={exact} enabled={user?.achievements !== false} style={[styles.heroAmount, tabular, { color: colors.onPrimary }]} numberOfLines={1} adjustsFontSizeToFit />
                {day.saved > 0 ? (
                  <Text style={[styles.heroText, { color: colors.onPrimary }]}>
                    {goalName ? t('{amount} odłożone: {name}', { amount: exact(day.saved), name: goalName }) : t('{amount} odłożone w oszczędnościach', { amount: exact(day.saved) })}
                  </Text>
                ) : null}
              </View>
            </Rise>

            {day.surplus > 0 && (day.choice === 'keep' && !day.saved || changing) && !(changing === false && automatic) ? (
              <>
                <Text style={[styles.subtitle, { color: colors.text }]}>{t('Co chcesz zrobić z nadwyżką?')}</Text>
                {picking ? (
                  <>
                    <TargetPicker goals={goals} value={target} onChange={setTarget} />
                    <Button title={picking === 'save' ? t('Odłóż {amount}', { amount: exact(day.surplus) }) : t('Odłóż {amount}', { amount: exact(Math.floor(day.surplus * 50) / 100) })} onPress={() => send(picking)} loading={busy === picking} />
                    <Button title={t('Wróć')} variant="ghost" onPress={() => setPicking(null)} />
                  </>
                ) : (
                  <View style={{ gap: space.sm }}>
                    <Button title={t('Odłóż na cel')} icon="flag" onPress={() => setPicking('save')} />
                    <Button title={t('Podziel pół na pół')} icon="git-compare-outline" variant="secondary" onPress={() => setPicking('split')} />
                    <Button title={t('Zostaw w budżecie')} variant="secondary" onPress={() => (changing ? send('keep') : close())} loading={busy === 'keep'} />
                  </View>
                )}
              </>
            ) : (
              <View style={{ gap: space.sm }}>
                <Button title={t('Gotowe')} onPress={close} />
                {day.surplus > 0 ? <Button title={t('Zmień wybór')} variant="secondary" onPress={() => setChanging(true)} /> : null}
              </View>
            )}
            {isToday && plan?.tomorrow_per_day != null && !plan.ended ? <Note center>{t('Od jutra: {amount} dziennie.', { amount: exact(plan.tomorrow_per_day) })}</Note> : null}
            <Note center>{t('Odkładanie nie zmienia salda. Pieniądze zostają na koncie, tylko nie liczą się do wydania.')}</Note>
            <Button title={t('Cofnij zamknięcie dnia')} variant="ghost" onPress={reopen} loading={busy === 'reopen'} />
          </>
        )
      ) : null}
    </FormScreen>
  );
}

function Summary({ day }: { day: DayResult }) {
  const { colors } = useTheme();
  const rows = [
    { label: t('Plan dnia'), value: day.plan },
    { label: t('Wydane'), value: day.spent },
    { label: day.over > 0 ? t('Ponad plan') : t('Zostało'), value: day.over > 0 ? day.over : day.surplus },
  ];
  return (
    <Card>
      <View style={styles.cols}>
        {rows.map((r) => (
          <View key={r.label} style={{ flex: 1 }}>
            <Text style={{ fontSize: 13, color: colors.textSecondary }}>{r.label}</Text>
            <Text style={[styles.value, tabular, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>{exact(r.value)}</Text>
          </View>
        ))}
      </View>
      <ProgressBar value={day.plan > 0 ? day.spent / day.plan : day.spent > 0 ? 1 : 0} color={day.over > 0 ? colors.warning : colors.primaryText} />
      {day.start_plan !== day.plan ? <Note>{t('Rano plan wynosił {amount}. Zmienił się po korekcie salda, rachunku albo wpływie.', { amount: exact(day.start_plan) })}</Note> : null}
    </Card>
  );
}

/** How to get back on plan, only when it is really possible. */
function Recovery({ day, overview }: { day: DayResult; overview: PlanOverview }) {
  const { colors } = useTheme();
  const router = useRouter();
  const plan = overview.plan;
  if (!plan) return null;
  if (plan.status === 'short') {
    return (
      <Card>
        <Text style={[styles.text, { color: colors.text }]}>{t('Do końca planu brakuje {amount}. Możesz odłożyć mniej, przesunąć rachunek albo sprawdzić, czy saldo jest aktualne.', { amount: exact(-plan.free) })}</Text>
        <Button title={t('Zobacz, co można zmienić')} variant="secondary" onPress={() => router.push('/money')} />
      </Card>
    );
  }
  const days = plan.days_left - 1;
  const next = plan.tomorrow_per_day ?? 0;
  const less = Math.round((day.plan - next) * 100) / 100;
  return (
    <Card>
      <Text style={[styles.text, { color: colors.text, marginBottom: 0 }]}>
        {t('Wydatki przekroczyły plan o {amount}.', { amount: exact(day.over) })}{' '}
        {days > 0 && next > 0 && less > 0
          ? plural(days, ['Jeśli przez następny {n} dzień wydasz o {less} mniej, czyli {next}, wrócisz do planu.', 'Jeśli przez kolejne {n} dni wydasz średnio o {less} mniej, czyli {next} dziennie, wrócisz do planu.', 'Jeśli przez kolejne {n} dni wydasz średnio o {less} mniej, czyli {next} dziennie, wrócisz do planu.'],
            ['Spend {less} less on the next {n} day, {next}, and you are back on plan.', 'Spend {less} less a day for the next {n} days, {next} a day, and you are back on plan.'], { less: exact(less), next: spendable(next) })
          : days > 0 && next > 0 ? t('Od jutra {amount} dziennie i wystarczy do końca planu.', { amount: spendable(next) }) : ''}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { ...brandText, fontSize: 26, lineHeight: 32, letterSpacing: -0.5, marginBottom: space.md },
  subtitle: { fontSize: 18, fontWeight: '800', marginVertical: space.md },
  text: { fontSize: 15, lineHeight: 22, marginBottom: space.md },
  cols: { flexDirection: 'row', gap: space.md, marginBottom: space.md },
  value: { fontSize: 20, fontWeight: '800', marginTop: 2 },
  hero: { borderRadius: 20, padding: space.xl, alignItems: 'center', marginBottom: space.md },
  mark: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', marginBottom: space.md },
  heroText: { fontSize: 16, lineHeight: 22, fontWeight: '600', textAlign: 'center' },
  heroAmount: { ...brandText, fontSize: 52, lineHeight: 62, letterSpacing: -1.4 },
});
