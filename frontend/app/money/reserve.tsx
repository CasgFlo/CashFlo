import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import api from '../../utils/api';
import { Account, Reserve, ReserveKind } from '../../utils/types';
import { amountToInput, apiErrorMessage, isProLimitError, parseAmount } from '../../utils/format';
import { confirmAction } from '../../utils/confirm';
import { promptPro } from '../../utils/pro';
import { proRoute } from '../../utils/events';
import { exact, newOp, shortDay, withClock } from '../../utils/plan';
import { reserveKinds } from '../../utils/money';
import { t } from '../../utils/i18n';
import { AmountField, DayPicker, FormScreen, Label, Note, Option, SwitchRow, TextField } from '../../components/form';
import { brandText } from '../../components/brand';
import { Button, Card, Chip, Sheet, space, tabular } from '../../components/ui';

const toInput = (value: number) => amountToInput(value).replace(/[.,]00$/, '');

/** Money kept for a tax, a cost or a yearly bill. By the user's own rules: nothing is calculated as a tax. */
export default function ReserveScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { user } = useAuth();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [reserve, setReserve] = useState<Reserve | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loading, setLoading] = useState(!!id);
  const [kind, setKind] = useState<ReserveKind>('income_tax');
  const [name, setName] = useState('');
  const [rule, setRule] = useState<'none' | 'fixed' | 'percent'>('none');
  const [value, setValue] = useState('');
  const [withDue, setWithDue] = useState(false);
  const [due, setDue] = useState<string | null>(null);
  const [monthly, setMonthly] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'put' | 'take' | 'pay' | null>(null);
  const [amount, setAmount] = useState('');
  const [account, setAccount] = useState<string | null>(null);
  const op = useRef(newOp());

  const load = useCallback(async () => {
    try {
      const [list, accountsRes] = await Promise.all([api.get('/reserves'), api.get(withClock('/accounts'))]);
      const r = (list.data as Reserve[]).find((x) => x.id === id);
      if (!r) throw new Error('missing');
      setReserve(r);
      setAccounts((accountsRes.data.accounts as Account[]).filter((a) => a.purpose !== 'excluded'));
      setKind(r.kind);
      setName(r.name);
      setRule(r.rule?.type ?? 'none');
      setValue(r.rule ? toInput(r.rule.value) : '');
      setWithDue(!!r.due);
      setDue(r.due);
      setMonthly(!r.due || !!r.frequency);
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się wczytać danych.')));
    } finally {
      setLoading(false);
    }
  }, [id]);
  useFocusEffect(useCallback(() => { if (id) load(); }, [id, load]));

  const save = async () => {
    const number = parseAmount(value);
    if (rule !== 'none' && !(number > 0)) return setError(rule === 'percent' ? t('Wpisz procent, np. 19.') : t('Wpisz kwotę, np. 150 albo 49,99.'));
    if (rule === 'percent' && number > 100) return setError(t('Procent nie może być większy niż 100.'));
    if (withDue && !due) return setError(t('Wybierz termin w kalendarzu.'));
    setSaving(true);
    setError(null);
    const body = {
      name: name.trim() || reserveKinds().find((k) => k.key === kind)!.name,
      kind, group: 'business',
      rule: rule === 'none' ? null : { type: rule, value: number },
      due: withDue ? due : null,
      frequency: withDue && monthly ? 'monthly' : null,
    };
    try {
      if (reserve) await api.put(`/reserves/${reserve.id}`, body);
      else await api.post('/reserves', body);
      router.back();
    } catch (e) {
      if (isProLimitError(e)) promptPro(t('Procent od wpływu, liczony sam, jest w Cashflo Pro. Stałą kwotę ustawisz za darmo.'), () => router.push(proRoute('other')));
      else setError(apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.')));
    } finally {
      setSaving(false);
    }
  };

  const openSheet = (which: 'put' | 'take' | 'pay') => {
    op.current = newOp();
    setAmount(which === 'put' ? '' : toInput(reserve?.amount ?? 0));
    setSheet(which);
    setError(null);
  };
  const move = async () => {
    const number = parseAmount(amount);
    if (!(number > 0)) return setError(t('Wpisz kwotę, np. 150 albo 49,99.'));
    setSaving(true);
    try {
      if (sheet === 'pay') await api.post(withClock(`/reserves/${id}/pay`), { amount: number, account_id: account, op_id: op.current });
      else await api.post(withClock(`/reserves/${id}/move`), { amount: sheet === 'take' ? -number : number, op_id: op.current });
      setSheet(null);
      setError(null);
      await load();
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.')));
    } finally {
      setSaving(false);
    }
  };
  const remove = () =>
    confirmAction(t('Usunąć rezerwę?'), t('{amount} wróci do kwoty, którą możesz wydać.', { amount: exact(reserve!.amount) }), t('Usuń'), async () => {
      try {
        await api.delete(`/reserves/${reserve!.id}`);
        router.back();
      } catch (e) {
        setError(apiErrorMessage(e, t('Nie udało się usunąć.')));
      }
    });

  return (
    <FormScreen
      title={reserve?.name ?? t('Nowa rezerwa')}
      close
      loading={loading}
      button={t('Zapisz')}
      onSubmit={save}
      saving={saving && !sheet}
      error={sheet ? null : error}
      right={reserve ? <TouchableOpacity onPress={remove} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel={t('Usuń')}><Ionicons name="trash-outline" size={22} color={colors.error} /></TouchableOpacity> : undefined}
    >
      {reserve ? (
        <Card>
          <Text style={{ fontSize: 14, color: colors.textSecondary }}>{t('Odłożone')}</Text>
          <Text style={[styles.amount, tabular, { color: colors.text }]}>{exact(reserve.amount)}</Text>
          {reserve.due ? <Text style={{ fontSize: 14, color: colors.textSecondary }}>{t('termin {date}', { date: shortDay(reserve.due) })}</Text> : null}
          <View style={styles.buttons}>
            <Button title={t('Dołóż')} variant="secondary" onPress={() => openSheet('put')} style={{ flex: 1 }} />
            {reserve.amount > 0 ? <Button title={t('Zmniejsz')} variant="secondary" onPress={() => openSheet('take')} style={{ flex: 1 }} /> : null}
          </View>
          <Button title={t('Potwierdź zapłatę')} icon="checkmark" onPress={() => openSheet('pay')} style={{ marginTop: space.sm }} />
        </Card>
      ) : (
        <View style={styles.chips}>{reserveKinds().map((k) => <Chip key={k.key} label={k.name} icon={k.icon} selected={kind === k.key} onPress={() => setKind(k.key)} />)}</View>
      )}
      <Label>{t('Nazwa')}</Label>
      <TextField value={name} onChange={setName} label={t('Nazwa')} placeholder={reserveKinds().find((k) => k.key === kind)?.name} />
      <Label>{t('Ile odkładać z każdego wpływu firmowego?')}</Label>
      <Option title={t('Wpiszę za każdym razem')} selected={rule === 'none'} onPress={() => setRule('none')} />
      <Option title={t('Stała kwota')} selected={rule === 'fixed'} onPress={() => setRule('fixed')} />
      <Option title={t('Procent wpływu')} selected={rule === 'percent'} onPress={() => setRule('percent')} pro={!user?.is_pro} />
      {rule !== 'none' ? <AmountField value={value} onChange={setValue} label={rule === 'percent' ? t('Procent wpływu') : t('Stała kwota')} suffix={rule === 'percent' ? '%' : undefined} /> : null}
      <SwitchRow title={t('Mam termin zapłaty')} text={t('Pokażemy go przy rezerwie.')} value={withDue} onChange={setWithDue} />
      {withDue ? (
        <>
          <DayPicker value={due} onChange={setDue} />
          <SwitchRow title={t('Co miesiąc')} text={t('Po potwierdzeniu zapłaty ustawimy następny termin.')} value={monthly} onChange={setMonthly} />
        </>
      ) : null}
      <Note>{t('Cashflo pomaga rezerwować środki według Twoich ustawień. Nie oblicza należnych podatków.')}</Note>

      <Sheet visible={!!sheet} title={sheet === 'pay' ? t('Potwierdź zapłatę') : sheet === 'put' ? t('Dołóż do rezerwy') : t('Zmniejsz rezerwę')} onClose={() => { setSheet(null); setError(null); }}>
        <AmountField value={amount} onChange={setAmount} label={t('Kwota')} big />
        {sheet === 'pay' && accounts.length > 0 ? (
          <>
            <Label>{t('Z konta')}</Label>
            <View style={styles.chips}>
              {[{ id: null as string | null, name: t('Główne konto') }, ...accounts].map((a) => <Chip key={String(a.id)} label={a.name} selected={account === a.id} onPress={() => setAccount(a.id)} />)}
            </View>
          </>
        ) : null}
        <Note>
          {sheet === 'pay' ? t('Saldo i rezerwa zmniejszą się razem. Kwota na dziś zostanie taka sama. Przelew wykonaj w banku.')
            : sheet === 'put' ? t('Saldo się nie zmieni. Zmniejszy się kwota, którą możesz wydać.') : t('Te pieniądze wrócą do kwoty, którą możesz wydać.')}
        </Note>
        {error ? <Text style={{ color: colors.error, marginTop: space.sm }}>{error}</Text> : null}
        <Button title={t('Zapisz')} onPress={move} loading={saving} style={{ marginTop: space.lg }} />
      </Sheet>
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  amount: { ...brandText, fontSize: 32, lineHeight: 40 },
  buttons: { flexDirection: 'row', gap: space.sm, marginTop: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
});
