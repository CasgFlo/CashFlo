import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import api from '../../utils/api';
import { ExpectedIncome, PlanOverview } from '../../utils/types';
import { apiErrorMessage, parseAmount } from '../../utils/format';
import { confirmAction } from '../../utils/confirm';
import { exact, inDays, planUrl, shortDay, withClock } from '../../utils/plan';
import { t } from '../../utils/i18n';
import { brandText } from '../../components/brand';
import { AmountField, DayPicker, FormScreen, Note } from '../../components/form';
import { Button, Card, EmptyState, space, tabular } from '../../components/ui';

/** "Czy wypłata już wpłynęła?" The money is counted only after a yes here. */
export default function ConfirmIncomeScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [waiting, setWaiting] = useState<ExpectedIncome[] | null>(null);
  const [mode, setMode] = useState<'ask' | 'amount' | 'date'>('ask');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setWaiting(((await api.get(planUrl())).data as PlanOverview).expected_income);
    } catch (e) {
      setWaiting([]);
      setError(apiErrorMessage(e, t('Nie udało się wczytać danych.')));
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const income = waiting?.find((w) => w.id === id) ?? waiting?.[0];
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));

  const send = async (path: string, body: object, business = false) => {
    setBusy(true);
    setError(null);
    try {
      const res = await api.post(withClock(`/income/${income!.id}/${path}`), body);
      if (business) router.replace({ pathname: '/income/divide', params: { id: res.data.transaction_id } });
      else leave();
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.')));
      load();
    } finally {
      setBusy(false);
    }
  };
  const confirm = (extra: object = {}) => send('confirm', { occurrence: income!.occurrence, ...extra }, income!.business);
  const other = () => {
    const value = parseAmount(amount);
    if (!(value > 0)) return setError(t('Wpisz kwotę, np. 150 albo 49,99.'));
    confirm({ amount: value });
  };

  return (
    <FormScreen title={t('Wypłata')} close loading={!waiting} error={error}>
      {!income ? (
        <EmptyState icon="checkmark-circle-outline" title={t('Nic nie czeka na potwierdzenie')} text={t('Zapytamy w dniu następnej wypłaty.')} actionLabel={t('Zobacz dochody')} onAction={() => router.replace('/income')} />
      ) : (
        <>
          <Text style={[styles.title, { color: colors.text }]}>{t('Czy wypłata już wpłynęła?')}</Text>
          <Text style={[styles.text, tabular, { color: colors.textSecondary }]}>
            {[income.name, income.amount ? exact(income.amount) : t('kwota nieznana'), t('termin {date}', { date: shortDay(income.occurrence) })].join(' · ')}
          </Text>

          {income.match && mode === 'ask' ? (
            <Card style={{ borderColor: colors.primaryText }}>
              <Text style={[styles.strong, { color: colors.text }]}>{t('Ten przychód jest już w Historii?')}</Text>
              <Text style={[styles.text, tabular, { color: colors.textSecondary, marginBottom: space.md }]}>
                {[income.match.description || t('Przychód'), exact(income.match.amount), shortDay(income.match.date)].join(' · ')}
              </Text>
              <Button title={t('Tak, to ta wypłata')} onPress={() => confirm({ transaction_id: income.match!.id })} loading={busy} />
              <Note>{t('Połączymy je, więc pieniądze policzą się tylko raz.')}</Note>
            </Card>
          ) : null}

          {mode === 'ask' ? (
            <View style={{ gap: space.sm }}>
              {income.amount ? <Button title={t('Tak, wpłynęło {amount}', { amount: exact(income.amount) })} variant={income.match ? 'secondary' : 'primary'} onPress={() => confirm()} loading={busy && !income.match} /> : null}
              <Button title={income.amount ? t('Tak, ale inna kwota') : t('Tak, wpiszę kwotę')} variant={income.amount ? 'secondary' : 'primary'} onPress={() => setMode('amount')} />
              <Button title={t('Jeszcze nie')} variant="secondary" onPress={leave} />
              <Button title={t('Zmień termin')} variant="secondary" onPress={() => setMode('date')} />
              <Button
                title={t('Pomiń ten wpływ')}
                variant="ghost"
                onPress={() => confirmAction(t('Pominąć ten wpływ?'), t('Nie dopiszemy tych pieniędzy, a plan policzymy do następnej wypłaty.'), t('Pomiń'), () => send('skip', { occurrence: income.occurrence }), false)}
              />
            </View>
          ) : null}
          {mode === 'amount' ? (
            <>
              <AmountField value={amount} onChange={(v) => { setAmount(v); setError(null); }} label={t('Ile wpłynęło?')} big autoFocus />
              <Button title={t('Dodaj do salda')} onPress={other} loading={busy} style={{ marginTop: space.lg }} />
              <Button title={t('Wróć')} variant="ghost" onPress={() => setMode('ask')} />
            </>
          ) : null}
          {mode === 'date' ? (
            <>
              <DayPicker value={date} onChange={setDate} from={inDays(1)} to={inDays(180)} />
              <Note>{t('Zmieniamy tylko ten jeden termin. Plan policzymy na nowo, bez tych pieniędzy.')}</Note>
              <Button title={t('Przesuń')} onPress={() => send('postpone', { until: date })} disabled={!date} loading={busy} style={{ marginTop: space.lg }} />
              <Button title={t('Wróć')} variant="ghost" onPress={() => setMode('ask')} />
            </>
          ) : null}
          <Note center>{t('Dopóki tego nie potwierdzisz, nie liczymy tych pieniędzy.')}</Note>
        </>
      )}
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  title: { ...brandText, fontSize: 28, lineHeight: 34, letterSpacing: -0.6 },
  text: { fontSize: 15, lineHeight: 22, marginBottom: space.lg },
  strong: { fontSize: 16, fontWeight: '700' },
});
