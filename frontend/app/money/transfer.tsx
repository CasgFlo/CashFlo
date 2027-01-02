import React, { useCallback, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import api from '../../utils/api';
import { Account } from '../../utils/types';
import { apiErrorMessage, formatShortDate, parseAmount, parseServerDate } from '../../utils/format';
import { confirmAction } from '../../utils/confirm';
import { exact, newOp, withClock } from '../../utils/plan';
import { t } from '../../utils/i18n';
import { AmountField, FormScreen, Label, Note } from '../../components/form';
import { Card, Chip, EmptyState, ListRow, SectionHeader, space } from '../../components/ui';

interface Move { id: string; from: string | null; to: string | null; amount: number; at: string }

/** Between one's own accounts: neither spending nor income. */
export default function TransferScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [moves, setMoves] = useState<Move[]>([]);
  const [from, setFrom] = useState<string | null>(null);
  const [to, setTo] = useState<string | null | undefined>(undefined);
  const [amount, setAmount] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const op = useRef(newOp());

  const load = useCallback(async () => {
    try {
      const [a, m] = await Promise.all([api.get(withClock('/accounts')), api.get('/transfers')]);
      setAccounts(a.data.accounts);
      setMoves(m.data);
      setTo((current) => (current === undefined ? a.data.accounts[0]?.id : current));
    } catch (e) {
      setAccounts([]);
      setError(apiErrorMessage(e, t('Nie udało się wczytać danych.')));
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const names = [{ id: null as string | null, name: t('Główne konto') }, ...(accounts ?? []).map((a) => ({ id: a.id as string | null, name: a.name }))];
  const nameOf = (id: string | null) => names.find((n) => n.id === id)?.name ?? t('usunięte konto');

  const save = async () => {
    const value = parseAmount(amount);
    if (!(value > 0)) return setError(t('Wpisz kwotę, np. 150 albo 49,99.'));
    if (from === to) return setError(t('Wybierz dwa różne konta.'));
    setSaving(true);
    setError(null);
    try {
      await api.post('/transfers', { amount: value, from_account: from, to_account: to, op_id: op.current });
      router.back();
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.')));
    } finally {
      setSaving(false);
    }
  };
  const undo = (m: Move) =>
    confirmAction(t('Cofnąć ten przelew?'), t('Zmieni się tylko zapis w Cashflo. Prawdziwego przelewu nie cofamy.'), t('Cofnij'), async () => {
      try {
        await api.delete(`/transfers/${m.id}`);
        load();
      } catch (e) {
        setError(apiErrorMessage(e, t('Spróbuj ponownie za chwilę.')));
      }
    });

  return (
    <FormScreen title={t('Przelew między kontami')} close loading={!accounts} button={accounts?.length ? t('Zapisz przelew') : undefined} onSubmit={save} saving={saving} error={error}>
      {accounts?.length === 0 ? (
        <EmptyState icon="card-outline" title={t('Masz tu jedno konto')} text={t('Dodaj drugie, np. oszczędnościowe albo gotówkę.')} actionLabel={t('Dodaj konto')} onAction={() => router.push('/money/account')} />
      ) : (
        <>
          <AmountField value={amount} onChange={setAmount} label={t('Kwota')} big autoFocus />
          <Label>{t('Z konta')}</Label>
          <View style={styles.chips}>{names.map((n) => <Chip key={`f${n.id}`} label={n.name} selected={from === n.id} onPress={() => setFrom(n.id)} />)}</View>
          <Label>{t('Na konto')}</Label>
          <View style={styles.chips}>{names.map((n) => <Chip key={`t${n.id}`} label={n.name} selected={to === n.id} onPress={() => setTo(n.id)} />)}</View>
          <Note>{t('Zapisujemy przelew, który robisz w banku. Cashflo nie przesyła pieniędzy. Łączna kwota się nie zmienia.')}</Note>
        </>
      )}
      {moves.length > 0 ? (
        <>
          <SectionHeader title={t('Ostatnie przelewy')} />
          <Card style={{ paddingVertical: space.xs }}>
            {moves.slice(0, 10).map((m, i) => (
              <ListRow
                key={m.id}
                icon="swap-horizontal"
                title={`${nameOf(m.from)} → ${nameOf(m.to)}`}
                subtitle={`${exact(m.amount)} · ${formatShortDate(parseServerDate(m.at))}`}
                divider={i > 0}
                right={
                  <TouchableOpacity onPress={() => undo(m)} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }} accessibilityLabel={t('Cofnij')}>
                    <Ionicons name="arrow-undo-outline" size={20} color={colors.textLight} />
                  </TouchableOpacity>
                }
              />
            ))}
          </Card>
        </>
      ) : null}
      <Text />
    </FormScreen>
  );
}

const styles = StyleSheet.create({ chips: { flexDirection: 'row', flexWrap: 'wrap' } });
