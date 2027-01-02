import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import api from '../utils/api';
import { Account, PlanOverview } from '../utils/types';
import { amountToInput, apiErrorMessage, formatShortDate, parseAmount, parseServerDate } from '../utils/format';
import { balanceTime, exact, newOp, planUrl, withClock } from '../utils/plan';
import { t } from '../utils/i18n';
import { AmountField, FormScreen, Label, Note, Option } from '../components/form';
import { Card, Chip, EmptyState, ListRow, SectionHeader, SegmentedControl, space, tabular } from '../components/ui';

type Reason = 'expense' | 'income' | 'transfer' | 'correction' | 'unknown';
interface Entry { at: string; before: number; after: number; difference: number; reason: string; account_id: string | null }

const reasonName = (reason: string): string =>
  (({ expense: t('Brakujący wydatek'), income: t('Brakujący przychód'), transfer: t('Przelew między kontami'), correction: t('Korekta salda'), unknown: t('Nieznana przyczyna'), confirmed: t('Saldo się zgadzało') }) as Record<string, string>)[reason] ?? reason;

/** The balance from the bank against the one counted here, and what the difference comes from. */
export default function BalanceScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [data, setData] = useState<PlanOverview | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [history, setHistory] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [balance, setBalance] = useState('');
  const [minus, setMinus] = useState(false);
  const [reason, setReason] = useState<Reason | null>(null);
  const [other, setOther] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const op = useRef(newOp());

  useFocusEffect(
    useCallback(() => {
      Promise.all([api.get(planUrl()), api.get(withClock('/accounts')), api.get('/balance/history')])
        .then(([p, a, h]) => {
          setData(p.data);
          setAccounts(a.data.accounts);
          setHistory(h.data);
          if (p.data.plan) {
            setBalance(amountToInput(Math.abs(p.data.plan.current)).replace(/[.,]00$/, ''));
            setMinus(p.data.plan.current < 0);
          }
        })
        .catch((e) => setError(apiErrorMessage(e, t('Nie udało się wczytać danych.'))))
        .finally(() => setLoading(false));
    }, [])
  );

  const plan = data?.plan;
  const typed = parseAmount(balance);
  const value = minus ? -typed : typed;
  const difference = plan && Number.isFinite(typed) ? Math.round((value - plan.current) * 100) / 100 : 0;
  const options: { key: Reason; title: string; text: string }[] = [
    ...(difference < 0 ? [{ key: 'expense' as const, title: t('Brakujący wydatek'), text: t('Dodamy go do dzisiejszych wydatków.') }] : []),
    ...(difference > 0 ? [{ key: 'income' as const, title: t('Brakujący przychód'), text: t('Dodamy go do przychodów.') }] : []),
    ...(accounts.length > 0 ? [{ key: 'transfer' as const, title: t('Przelew między kontami'), text: t('Nie zmieni wydatków ani przychodów.') }] : []),
    { key: 'correction', title: t('Korekta salda'), text: t('Np. opłata banku albo pomyłka. Nie trafi do wydatków.') },
    { key: 'unknown', title: t('Nie wiem'), text: t('Poprawimy saldo i zapiszemy różnicę w historii.') },
  ];
  const chosen = options.some((o) => o.key === reason) ? reason : null;

  const save = async () => {
    if (!Number.isFinite(typed)) return setError(t('Wpisz stan konta, np. 1500.'));
    if (difference && !chosen) return setError(t('Wybierz, z czego wynika różnica.'));
    if (chosen === 'transfer' && !other) return setError(t('Wybierz drugie konto.'));
    setSaving(true);
    setError(null);
    try {
      await api.post(withClock('/balance'), { balance: value, reason: difference ? chosen : 'confirmed', account_id: chosen === 'transfer' ? other : null, op_id: op.current });
      router.back();
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.')));
    } finally {
      setSaving(false);
    }
  };

  const row = (label: string, amount: string) => (
    <View style={styles.row}>
      <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.value, tabular, { color: colors.text }]}>{amount}</Text>
    </View>
  );

  return (
    <FormScreen title={t('Zaktualizuj saldo')} close loading={loading} error={error} saving={saving} onSubmit={save} button={plan ? (difference ? t('Zapisz nowe saldo') : t('Saldo się zgadza')) : undefined}>
      {!plan ? (
        <EmptyState icon="wallet-outline" title={t('Podaj stan konta')} text={t('Bez niego nie wiemy, ile masz, więc nic nie zgadujemy.')} actionLabel={t('Ustaw plan')} onAction={() => router.replace('/setup')} />
      ) : (
        <>
          <Label>{t('Ile masz teraz na koncie według banku?')}</Label>
          <AmountField value={balance} onChange={(v) => { setBalance(v); setError(null); }} label={t('Ile masz teraz na koncie według banku?')} big />
          <View style={{ marginTop: space.sm }}>
            <SegmentedControl<'plus' | 'minus'> value={minus ? 'minus' : 'plus'} onChange={(v) => setMinus(v === 'minus')} options={[{ value: 'plus', label: t('Na plusie') }, { value: 'minus', label: t('Na minusie') }]} />
          </View>
          <Card style={{ marginTop: space.lg }}>
            {row(t('Saldo według Cashflo'), exact(plan.current))}
            {Number.isFinite(typed) ? row(t('Saldo podane przez Ciebie'), exact(value)) : null}
            {difference ? row(t('Różnica'), `${difference > 0 ? '+' : '−'}${exact(Math.abs(difference))}`) : null}
          </Card>
          {difference ? (
            <>
              <Label>{t('Z czego wynika różnica?')}</Label>
              {options.map((o) => <Option key={o.key} title={o.title} text={o.text} selected={chosen === o.key} onPress={() => { setReason(o.key); setError(null); }} />)}
              {chosen === 'transfer' ? (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                  {accounts.map((a) => <Chip key={a.id} label={a.name} selected={other === a.id} onPress={() => setOther(a.id)} />)}
                </View>
              ) : null}
            </>
          ) : null}
          {data?.balance_at ? <Note>{balanceTime(data.balance_at)}</Note> : null}
          <Note>{t('Cashflo korzysta z danych, które dodajesz. Nie pobiera automatycznie salda z Twojego banku.')}</Note>
          {history.length > 0 ? (
            <>
              <SectionHeader title={t('Historia zmian salda')} />
              <Card style={{ paddingVertical: space.xs }}>
                {history.slice(0, 15).map((h, i) => (
                  <ListRow
                    key={h.at}
                    icon={h.difference ? 'create-outline' : 'checkmark'}
                    title={reasonName(h.reason)}
                    subtitle={[formatShortDate(parseServerDate(h.at)), h.account_id ? accounts.find((a) => a.id === h.account_id)?.name : null].filter(Boolean).join(' · ')}
                    divider={i > 0}
                    right={<Text style={[styles.value, tabular, { color: colors.text }]}>{h.difference ? `${h.difference > 0 ? '+' : '−'}${exact(Math.abs(h.difference))}` : exact(h.after)}</Text>}
                  />
                ))}
              </Card>
            </>
          ) : null}
        </>
      )}
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 },
  label: { flex: 1, fontSize: 15 },
  value: { fontSize: 16, fontWeight: '700' },
});
