import React, { useCallback, useEffect, useState } from 'react';
import { TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import api from '../../utils/api';
import { Account, AccountKind, AccountPurpose } from '../../utils/types';
import { amountToInput, apiErrorMessage, parseAmount } from '../../utils/format';
import { confirmAction } from '../../utils/confirm';
import { balanceTime, withClock } from '../../utils/plan';
import { accountKinds, purposes } from '../../utils/money';
import { t } from '../../utils/i18n';
import { AmountField, FormScreen, Label, Note, Option, TextField } from '../../components/form';
import { Chip } from '../../components/ui';

export default function AccountScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const [account, setAccount] = useState<Account | null>(null);
  const [kind, setKind] = useState<AccountKind>('cash');
  const [purpose, setPurpose] = useState<AccountPurpose>('spend');
  const [name, setName] = useState('');
  const [balance, setBalance] = useState('');
  const [loading, setLoading] = useState(!!id);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const found = ((await api.get(withClock('/accounts'))).data.accounts as Account[]).find((a) => a.id === id);
      if (!found) throw new Error('missing');
      setAccount(found);
      setKind(found.kind);
      setPurpose(found.purpose);
      setName(found.name);
      setBalance(amountToInput(Math.abs(found.balance)).replace(/[.,]00$/, ''));
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się wczytać danych.')));
    } finally {
      setLoading(false);
    }
  }, [id]);
  useEffect(() => { if (id) load(); }, [id, load]);

  const save = async () => {
    const amount = parseAmount(balance);
    if (!Number.isFinite(amount)) return setError(t('Wpisz, ile jest teraz na tym koncie. Jeśli nic, wpisz 0.'));
    setSaving(true);
    setError(null);
    const title = name.trim() || accountKinds().find((k) => k.key === kind)!.name;
    try {
      if (account) await api.put(withClock(`/accounts/${account.id}`), { name: title, purpose, ...(amount !== account.balance ? { balance: amount } : {}) });
      else await api.post(withClock('/accounts'), { name: title, kind, purpose, balance: amount });
      router.back();
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.')));
    } finally {
      setSaving(false);
    }
  };
  const remove = () =>
    confirmAction(t('Usunąć to konto z Cashflo?'), t('Pieniądze przestaną się liczyć. Wpisy w historii zostaną.'), t('Usuń'), async () => {
      try {
        await api.delete(`/accounts/${account!.id}`);
        router.back();
      } catch (e) {
        setError(apiErrorMessage(e, t('Nie udało się usunąć.')));
      }
    });

  return (
    <FormScreen
      title={id ? t('Konto') : t('Dodaj konto')}
      close
      loading={loading}
      button={t('Zapisz')}
      onSubmit={save}
      saving={saving}
      error={error}
      right={account ? <TouchableOpacity onPress={remove} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel={t('Usuń')}><Ionicons name="trash-outline" size={22} color={colors.error} /></TouchableOpacity> : undefined}
    >
      {account ? null : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {accountKinds().map((k) => (
            <Chip key={k.key} label={k.name} icon={k.icon} selected={kind === k.key} onPress={() => { setKind(k.key); setPurpose(k.purpose); }} />
          ))}
        </View>
      )}
      <Label>{t('Nazwa')}</Label>
      <TextField value={name} onChange={setName} label={t('Nazwa')} placeholder={accountKinds().find((k) => k.key === kind)?.name} />
      <Label>{t('Ile jest tam teraz?')}</Label>
      <AmountField value={balance} onChange={setBalance} label={t('Ile jest tam teraz?')} />
      {account ? <Note>{balanceTime(account.balance_at)}</Note> : <Note>{t('Nie wpisuj tu pieniędzy, które są już w głównym saldzie. Policzylibyśmy je dwa razy.')}</Note>}
      <Label>{t('Do czego służą te pieniądze?')}</Label>
      {purposes().map((p) => <Option key={p.key} title={p.title} text={p.text} selected={purpose === p.key} onPress={() => setPurpose(p.key)} />)}
    </FormScreen>
  );
}
