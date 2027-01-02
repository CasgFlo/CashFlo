import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import api from '../../utils/api';
import { RecurringPayment } from '../../utils/types';
import { amountToInput, apiErrorMessage, formatDueDate, parseAmount, parseServerDate } from '../../utils/format';
import { confirmAction } from '../../utils/confirm';
import { exact, isoDay, newOp, withClock } from '../../utils/plan';
import { t } from '../../utils/i18n';
import { brandText } from '../../components/brand';
import { AmountField, FormScreen, Label, Note, SwitchRow } from '../../components/form';
import { Button, space, tabular } from '../../components/ui';

/** One coming bill: paid earlier, in part, with another amount, or not at all this time. */
export default function PayBillScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [bill, setBill] = useState<RecurringPayment | null>(null);
  const [amount, setAmount] = useState('');
  const [partly, setPartly] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const op = useRef(newOp());

  const load = useCallback(async () => {
    try {
      const r = ((await api.get('/recurring')).data.items as RecurringPayment[]).find((x) => x.id === id);
      if (!r) return setError(t('Ta stała płatność została już usunięta.'));
      setBill(r);
      setAmount(amountToInput(Math.max(r.amount - (r.paid_part ?? 0), 0)).replace(/[.,]00$/, ''));
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się wczytać danych.')));
    } finally {
      setLoading(false);
    }
  }, [id]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const left = bill ? Math.round((bill.amount - (bill.paid_part ?? 0)) * 100) / 100 : 0;
  const typed = parseAmount(amount);
  const occurrence = bill ? isoDay(parseServerDate(bill.next_date)) : '';

  const send = async (path: string, body: object) => {
    setSaving(true);
    setError(null);
    try {
      await api.post(withClock(`/recurring/${id}/${path}`), { occurrence, ...body });
      router.back();
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.')));
      load();
    } finally {
      setSaving(false);
    }
  };
  const pay = () => {
    if (!(typed > 0)) return setError(t('Wpisz kwotę, np. 150 albo 49,99.'));
    send('pay', { amount: typed, partly: partly && typed < left, op_id: op.current });
  };

  return (
    <FormScreen title={t('Rachunek')} close loading={loading} button={bill ? t('Zapłacone') : undefined} onSubmit={pay} saving={saving} error={error}>
      {bill ? (
        <>
          <Text style={[styles.title, { color: colors.text }]}>{bill.name}</Text>
          <Text style={[styles.text, tabular, { color: colors.textSecondary }]}>
            {`${exact(bill.amount)} · ${formatDueDate(parseServerDate(bill.next_date))}`}
            {bill.paid_part ? `\n${t('Zapłacono już {amount}, zostało {left}.', { amount: exact(bill.paid_part), left: exact(left) })}` : ''}
          </Text>
          <Label>{t('Ile zapłacono?')}</Label>
          <AmountField value={amount} onChange={(v) => { setAmount(v); setError(null); }} label={t('Ile zapłacono?')} big />
          {typed > 0 && typed < left ? <SwitchRow title={t('To tylko część')} text={t('Resztę ({amount}) zapłacisz później.', { amount: exact(left - typed) })} value={partly} onChange={setPartly} /> : null}
          <Note>{t('Saldo i kwota odłożona na rachunki zmniejszą się razem. Nie musisz nic robić, jeśli zapłacisz w terminie: rachunek doda się sam.')}</Note>
          <View style={{ height: space.lg }} />
          <Button title={t('Edytuj rachunek')} variant="secondary" onPress={() => router.push({ pathname: '/recurring/edit', params: { id } })} />
          <Button
            title={t('Pomiń tym razem')}
            variant="ghost"
            onPress={() => confirmAction(t('Pominąć ten rachunek?'), t('{amount} wróci do kwoty, którą możesz wydać. Następny termin zostaje.', { amount: exact(left) }), t('Pomiń'), () => send('skip', {}), false)}
          />
        </>
      ) : null}
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  title: { ...brandText, fontSize: 28, lineHeight: 34, letterSpacing: -0.6 },
  text: { fontSize: 15, lineHeight: 22 },
});
