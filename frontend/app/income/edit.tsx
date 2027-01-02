import React, { useEffect, useState } from 'react';
import { TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import api from '../../utils/api';
import { RecurringPayment } from '../../utils/types';
import { apiErrorMessage } from '../../utils/format';
import { confirmAction } from '../../utils/confirm';
import { t } from '../../utils/i18n';
import { FormScreen, SwitchRow } from '../../components/form';
import { emptyIncome, IncomeDraft, IncomeForm, incomePayload, incomeProblem, incomeToDraft } from '../../components/IncomeForm';

export default function IncomeEditScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { id, variable } = useLocalSearchParams<{ id?: string; variable?: string }>();
  const [draft, setDraft] = useState<IncomeDraft>(() => emptyIncome(variable === '1'));
  const [original, setOriginal] = useState<RecurringPayment | null>(null);
  const [business, setBusiness] = useState(false);
  const [loading, setLoading] = useState(!!id);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    api.get('/recurring')
      .then((res) => {
        const r = (res.data.items as RecurringPayment[]).find((x) => x.id === id);
        if (!r) return setError(t('Ta stała płatność została już usunięta.'));
        setOriginal(r);
        setDraft(incomeToDraft(r));
        setBusiness(!!r.business);
      })
      .catch((e) => setError(apiErrorMessage(e, t('Nie udało się wczytać danych.'))))
      .finally(() => setLoading(false));
  }, [id]);

  const save = async () => {
    const wrong = incomeProblem(draft);
    if (wrong) return setError(wrong);
    setSaving(true);
    setError(null);
    const payload = { ...incomePayload(draft), business, ...(original ? { category: original.category } : {}) };
    try {
      if (original) await api.put(`/recurring/${original.id}`, payload);
      else await api.post('/recurring', payload);
      router.back();
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.')));
    } finally {
      setSaving(false);
    }
  };
  const remove = () =>
    confirmAction(t('Usunąć to źródło?'), t('Zapisane już przychody zostaną w historii.'), t('Usuń'), async () => {
      try {
        await api.delete(`/recurring/${original!.id}`);
        router.back();
      } catch (e) {
        setError(apiErrorMessage(e, t('Nie udało się usunąć.')));
      }
    });

  return (
    <FormScreen
      title={id ? t('Źródło dochodu') : t('Nowe źródło dochodu')} close loading={loading} button={t('Zapisz')} onSubmit={save} saving={saving} error={error}
      right={original ? <TouchableOpacity onPress={remove} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel={t('Usuń')}><Ionicons name="trash-outline" size={22} color={colors.error} /></TouchableOpacity> : undefined}
    >
      <SwitchRow title={t('Wysokość bywa różna')} text={t('Możesz podać zakres albo zostawić kwotę nieznaną.')} value={draft.variable} onChange={(v) => setDraft({ ...draft, variable: v })} />
      <IncomeForm value={draft} onChange={(patch) => { setError(null); setDraft((d) => ({ ...d, ...patch })); }} />
      <SwitchRow title={t('To wpływ firmowy')} text={t('Po wpływie zaproponujemy podział na rezerwy. Dopiero reszta trafi do prywatnych pieniędzy.')} value={business} onChange={setBusiness} />
    </FormScreen>
  );
}
