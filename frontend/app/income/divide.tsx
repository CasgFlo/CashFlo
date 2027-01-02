import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import api from '../../utils/api';
import { Division } from '../../utils/types';
import { amountToInput, apiErrorMessage, parseAmount } from '../../utils/format';
import { exact, withClock } from '../../utils/plan';
import { t } from '../../utils/i18n';
import { AmountField, FormScreen, Label, Note } from '../../components/form';
import { Card, EmptyState, tabular } from '../../components/ui';

/** A business income split into reserves by the user's own rules. What is left becomes private money. */
export default function DivideScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [data, setData] = useState<Division | null>(null);
  const [parts, setParts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      api.get(`/income/${id}/division`)
        .then((res) => {
          const d: Division = res.data;
          setData(d);
          setParts((current) => ({
            ...Object.fromEntries(d.reserves.map((r) => [r.id, ''])),
            ...Object.fromEntries(d.parts.filter((p) => p.amount).map((p) => [p.reserve_id, amountToInput(p.amount).replace(/[.,]00$/, '')])),
            ...Object.fromEntries(Object.entries(current).filter(([, v]) => v)),
          }));
        })
        .catch((e) => setError(apiErrorMessage(e, t('Nie udało się wczytać danych.'))))
        .finally(() => setLoading(false));
    }, [id])
  );

  const values = Object.entries(parts).filter(([, v]) => v.trim());
  const sum = values.reduce((total, [, v]) => total + (parseAmount(v) || 0), 0);
  const left = Math.round(((data?.amount ?? 0) - sum) * 100) / 100;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));

  const save = async () => {
    if (values.some(([, v]) => !Number.isFinite(parseAmount(v)))) return setError(t('Sprawdź wpisane kwoty.'));
    if (left < 0) return setError(t('Suma części jest większa niż wpływ.'));
    setSaving(true);
    setError(null);
    try {
      await api.post(withClock(`/income/${id}/division`), { parts: values.map(([reserve_id, v]) => ({ reserve_id, amount: parseAmount(v) })) });
      leave();
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormScreen title={t('Podziel wpływ firmowy')} close loading={loading} error={error} button={data && !data.divided ? t('Zatwierdź podział') : undefined} onSubmit={save} saving={saving}>
      {data?.divided ? (
        <EmptyState icon="checkmark-circle-outline" title={t('Ten wpływ jest już podzielony')} text={t('Kwoty rezerw zmienisz w „Moich pieniądzach”.')} actionLabel={t('Moje pieniądze')} onAction={() => router.replace('/money')} />
      ) : data ? (
        <>
          <Card>
            <View style={styles.row}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>{t('Wpływ')}</Text>
              <Text style={[styles.value, tabular, { color: colors.text }]}>{exact(data.amount)}</Text>
            </View>
            <View style={styles.row}>
              <Text style={[styles.label, { color: colors.text, fontWeight: '700' }]}>{left < 0 ? t('Za dużo o') : t('Zostaje do dyspozycji')}</Text>
              <Text style={[styles.value, tabular, { color: left < 0 ? colors.error : colors.primaryText, fontSize: 22 }]}>{exact(Math.abs(left))}</Text>
            </View>
          </Card>
          {data.reserves.length === 0 ? (
            <EmptyState icon="briefcase-outline" title={t('Nie masz jeszcze rezerw')} text={t('Dodaj np. podatek, VAT i ZUS, a podział zaproponujemy sami. Możesz też zatwierdzić bez nich.')} actionLabel={t('Dodaj rezerwę')} onAction={() => router.push('/money/reserve')} />
          ) : data.reserves.map((r) => (
            <View key={r.id}>
              <Label>{r.name}</Label>
              <AmountField value={parts[r.id] ?? ''} onChange={(v) => { setError(null); setParts((p) => ({ ...p, [r.id]: v })); }} label={r.name} />
            </View>
          ))}
          {data.parts.some((p) => p.cut) ? <Note>{t('Wpływ nie wystarcza na wszystkie stałe kwoty, więc część z nich jest mniejsza.')}</Note> : null}
          {data.paused ? <Note>{t('Procenty liczone same są wstrzymane bez Pro. Twoje ustawienia zostały, a kwoty wpiszesz ręcznie.')}</Note> : null}
          <Note>{t('Cashflo pomaga rezerwować środki według Twoich ustawień. Nie oblicza należnych podatków.')}</Note>
        </>
      ) : null}
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 6 },
  label: { flex: 1, fontSize: 15 },
  value: { fontSize: 17, fontWeight: '800' },
});
