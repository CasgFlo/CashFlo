import React, { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import api from '../utils/api';
import { Simulation } from '../utils/types';
import { apiErrorMessage, parseAmount } from '../utils/format';
import { exact, inDays, today, withClock } from '../utils/plan';
import { proRoute, track } from '../utils/events';
import { t } from '../utils/i18n';
import { AmountField, DayPicker, FormScreen, Label, Note, TextField } from '../components/form';
import { Button, Card, Chip, LockedCard, SegmentedControl, space, tabular } from '../components/ui';

/** "Czy mogę to kupić?": two futures side by side. A simulation: nothing is saved until the person saves it. */
export default function PurchaseScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { user } = useAuth();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [when, setWhen] = useState<'today' | 'date'>('today');
  const [day, setDay] = useState<string>(today());
  const [monthly, setMonthly] = useState(false);
  const [result, setResult] = useState<Simulation | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const counted = useRef(false);

  const amount = parseAmount(price);
  const change = (action: () => void) => {
    action();
    setResult(null);
    setError(null);
  };
  const check = async () => {
    if (!(amount > 0)) return setError(t('Wpisz kwotę, np. 150 albo 49,99.'));
    setBusy(true);
    setError(null);
    try {
      setResult((await api.post(withClock('/simulate'), { amount, day: when === 'date' ? day : null, monthly })).data);
      // The price itself isn't sent
      if (!counted.current) track('purchase_simulation_used');
      counted.current = true;
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się policzyć. Spróbuj ponownie.')));
    } finally {
      setBusy(false);
    }
  };

  if (user && !user.is_pro) {
    return (
      <FormScreen title={t('Czy mogę to kupić?')} close>
        <LockedCard title={t('Zakupy sprawdzisz w Cashflo Pro')} text={t('Zobaczysz, jak zakup zmieni kwotę na dzień, oszczędności i budżet. Kwota na dziś jest darmowa.')} onPress={() => router.push(proRoute('purchase'))} />
      </FormScreen>
    );
  }

  const r = result;
  const look = r && {
    fits: { icon: 'checkmark-circle' as const, color: colors.success, title: t('Zakup mieści się w planie') },
    tight: { icon: 'alert-circle' as const, color: colors.warning, title: t('Zakup wymaga ograniczenia innych wydatków') },
    short: { icon: 'close-circle' as const, color: colors.error, title: t('Zakup spowoduje niedobór środków') },
  }[r.verdict];
  const rows = r
    ? [
        { label: t('Dziennie'), a: r.with.per_day, b: r.without.per_day },
        { label: t('Saldo'), a: r.with.balance, b: r.without.balance },
        { label: t('Do wykorzystania'), a: r.with.free, b: r.without.free },
        ...(r.with.left_at_payday !== null && r.without.left_at_payday !== null ? [{ label: t('Prognoza na koniec planu'), a: r.with.left_at_payday, b: r.without.left_at_payday }] : []),
        ...(r.without.saved > 0 ? [{ label: t('Cele i oszczędności'), a: r.with.saved, b: r.without.saved }] : []),
      ]
    : [];
  const signed = (value: number) => (value < 0 ? `−${exact(-value)}` : exact(value));

  return (
    <FormScreen title={t('Czy mogę to kupić?')} close error={error} button={r ? undefined : t('Sprawdź')} onSubmit={check} saving={busy}>
      <Label>{t('Cena')}</Label>
      <AmountField value={price} onChange={(v) => change(() => setPrice(v))} label={t('Cena')} big autoFocus />
      <Label>{t('Co to jest? (opcjonalnie)')}</Label>
      <TextField value={name} onChange={setName} label={t('Co to jest? (opcjonalnie)')} placeholder={t('np. słuchawki')} />
      <Label>{t('Kiedy?')}</Label>
      <View style={{ flexDirection: 'row' }}>
        <Chip label={t('Dziś')} selected={when === 'today'} onPress={() => change(() => setWhen('today'))} />
        <Chip label={t('Inny dzień')} icon="calendar-outline" selected={when === 'date'} onPress={() => change(() => setWhen('date'))} />
      </View>
      {when === 'date' ? <DayPicker value={day} onChange={(d) => change(() => setDay(d))} from={today()} to={inDays(180)} /> : null}
      <Label>{t('Koszt')}</Label>
      <SegmentedControl<'once' | 'monthly'> value={monthly ? 'monthly' : 'once'} onChange={(v) => change(() => setMonthly(v === 'monthly'))} options={[{ value: 'once', label: t('Jednorazowy') }, { value: 'monthly', label: t('Co miesiąc') }]} />

      {r && look ? (
        <>
          <Card style={{ marginTop: space.lg, borderColor: look.color }}>
            <View style={styles.verdict} accessibilityLiveRegion="polite">
              <Ionicons name={look.icon} size={24} color={look.color} />
              <Text style={[styles.title, { color: colors.text }]}>{look.title}</Text>
            </View>
            <Text style={[styles.text, { color: colors.text }]}>
              {r.missing > 0
                ? t('Przed końcem planu zabraknie {amount}.', { amount: exact(r.missing) })
                : t('Po zakupie za {price} dzienny budżet zmniejszy się z {before} do {after}.', { price: exact(amount), before: exact(r.without.per_day), after: exact(r.with.per_day) })}
              {r.from_savings > 0 ? ` ${t('Zabierze {amount} z celów i oszczędności.', { amount: exact(r.from_savings) })}` : ''}
              {r.over_budget >= 1 ? ` ${t('Budżet miesiąca zostanie przekroczony o {amount}.', { amount: exact(r.over_budget) })}` : ''}
              {r.monthly > 0 ? ` ${t('Stałe zobowiązania wzrosną o {amount} miesięcznie.', { amount: exact(r.monthly) })}` : ''}
            </Text>
            <View style={[styles.row, { marginTop: space.md }]}>
              <Text style={[styles.label, { color: colors.textLight }]} />
              <Text style={[styles.col, styles.head, { color: colors.textSecondary }]}>{t('Kupuję')}</Text>
              <Text style={[styles.col, styles.head, { color: colors.textSecondary }]}>{t('Rezygnuję')}</Text>
            </View>
            {rows.map((x) => (
              <View key={x.label} style={[styles.row, { borderTopWidth: 1, borderTopColor: colors.divider }]}>
                <Text style={[styles.label, { color: colors.textSecondary }]}>{x.label}</Text>
                <Text style={[styles.col, styles.value, tabular, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>{signed(x.a)}</Text>
                <Text style={[styles.col, styles.value, tabular, { color: colors.textSecondary, fontWeight: '600' }]} numberOfLines={1} adjustsFontSizeToFit>{signed(x.b)}</Text>
              </View>
            ))}
          </Card>
          <Button
            title={t('Potwierdź zakup i dodaj wydatek')}
            onPress={() => router.replace({ pathname: '/transaction/add', params: { amount: String(amount), description: name.trim(), ...(monthly ? { repeat: '1' } : {}), ...(when === 'date' ? { day } : {}) } })}
          />
          {r.verdict !== 'fits' ? <Button title={t('Zrób z tego cel')} variant="secondary" onPress={() => router.replace({ pathname: '/goal/add', params: { name: name.trim(), target: String(amount) } })} style={{ marginTop: space.sm }} /> : null}
        </>
      ) : null}
      <Note center>{t('To symulacja. Nic nie zapisujemy, dopóki nie potwierdzisz zakupu.')}</Note>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  verdict: { flexDirection: 'row', alignItems: 'center' },
  title: { flex: 1, fontSize: 17, fontWeight: '800', marginLeft: space.sm },
  text: { fontSize: 15, lineHeight: 22, marginTop: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm },
  label: { flex: 1, fontSize: 14, marginRight: space.sm },
  col: { width: 92, textAlign: 'right' },
  head: { fontSize: 13, fontWeight: '700' },
  value: { fontSize: 15, fontWeight: '800' },
});
