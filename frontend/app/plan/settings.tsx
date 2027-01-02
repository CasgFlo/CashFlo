import React, { useCallback, useRef, useState } from 'react';
import { TouchableOpacity, Text } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import api from '../../utils/api';
import { Horizon, PlanOverview } from '../../utils/types';
import { amountToInput, apiErrorMessage, parseAmount } from '../../utils/format';
import { balanceTime, exact, planUrl, rounded, shortDay } from '../../utils/plan';
import { t } from '../../utils/i18n';
import { AmountField, FormScreen, Label, Note, Option } from '../../components/form';
import { HorizonPicker, horizonReady } from '../../components/HorizonPicker';
import { Card, ListRow, space } from '../../components/ui';

const toInput = (value: number) => amountToInput(value).replace(/[.,]00$/, '');

/** How long the plan lasts and how much is put aside. The balance has its own screen. */
export default function PlanSettingsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { aside: advised } = useLocalSearchParams<{ aside?: string }>(); // suggested by the assistant
  const [data, setData] = useState<PlanOverview | null>(null);
  const [horizon, setHorizon] = useState<Horizon | null>(null);
  const [aside, setAside] = useState('');
  const [extra, setExtra] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const filled = useRef(false);

  const load = useCallback(async () => {
    try {
      const d: PlanOverview = (await api.get(planUrl())).data;
      if (!d.configured && !d.settings.horizon) return router.replace('/setup');
      setData(d);
      // Back from another screen: keep what was typed
      if (filled.current) return;
      filled.current = true;
      setHorizon(d.plan?.ended ? null : d.settings.horizon);
      if (Number(advised) > 0) setAside(toInput(Number(advised)));
      else if (d.settings.set_aside) setAside(toInput(d.settings.set_aside));
      if (d.settings.aside_extra) setExtra(toInput(d.settings.aside_extra));
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się wczytać danych.')));
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const s = data?.settings;
  const byPayday = horizon?.kind === 'payday';
  const save = async () => {
    const amount = aside.trim() ? parseAmount(aside) : 0;
    const before = extra.trim() ? parseAmount(extra) : 0;
    if (!Number.isFinite(amount) || !Number.isFinite(before)) return setError(t('Sprawdź kwotę, którą chcesz odkładać.'));
    if (!horizonReady(horizon)) return setError(t('Wybierz, na ile dni mają wystarczyć pieniądze.'));
    if (byPayday && !s?.payday) return setError(t('Dodaj wypłatę albo wybierz liczbę dni.'));
    const same = JSON.stringify(horizon) === JSON.stringify(s?.horizon);
    setSaving(true);
    setError(null);
    try {
      await api.put(planUrl(), { set_aside: amount, aside_extra: s?.aside_extra ? before : null, horizon: same ? null : horizon });
      router.back();
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormScreen title={t('Ustawienia planu')} loading={!data && !error} button={data ? t('Zapisz') : undefined} onSubmit={save} saving={saving} error={error}>
      {data && !data.configured ? (
        <Card style={{ paddingVertical: space.xs }}><ListRow icon="wallet-outline" title={t('Podaj stan konta')} subtitle={t('Zaczniemy od kilku pytań')} onPress={() => router.replace('/setup')} /></Card>
      ) : data && s ? (
        <>
          {data.plan?.ended ? <Note>{t('Poprzedni plan się skończył. Wybierz następny okres, sami go nie przedłużamy.')}</Note> : null}
          <Card style={{ paddingVertical: space.xs }}>
            <ListRow icon="wallet-outline" title={t('Saldo: {amount}', { amount: exact(data.plan?.current ?? 0) })} subtitle={data.balance_at ? balanceTime(data.balance_at) : undefined} onPress={() => router.push('/balance')} />
            <ListRow icon="cash-outline" title={t('Dochody')} subtitle={s.payday_from ? `${s.payday_from}, ${s.payday ? shortDay(s.payday) : ''}` : t('Nie ma stałej wypłaty')} divider onPress={() => router.push('/income')} />
            <ListRow icon="repeat" title={t('Stałe płatności')} subtitle={t('Im więcej stałych płatności dodasz, tym dokładniejsza kwota.')} divider onPress={() => router.push('/recurring')} />
          </Card>

          <Label>{t('Do kiedy mają wystarczyć pieniądze?')}</Label>
          {s.payday ? <Option title={t('Do następnej wypłaty')} text={s.payday_from ? `${s.payday_from}, ${shortDay(s.payday)}` : shortDay(s.payday)} selected={!!byPayday} onPress={() => setHorizon({ kind: 'payday' })} /> : null}
          {byPayday ? (
            <Option title={t('Niezależnie od wypłaty')} text={t('Do wybranego dnia albo stały zapas na kilka dni.')} selected={false} onPress={() => setHorizon({ kind: 'date', until: null })} />
          ) : <HorizonPicker value={horizon} onChange={setHorizon} />}

          <Label>{byPayday ? t('Ile chcesz odkładać z każdej wypłaty?') : t('Ile chcesz odłożyć w tym okresie?')}</Label>
          <AmountField value={aside} onChange={(v) => { setAside(v); setError(null); }} label={t('Ile chcesz odkładać z każdej wypłaty?')} />
          {s.suggested_set_aside > 0 ? (
            <TouchableOpacity onPress={() => setAside(toInput(s.suggested_set_aside))} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button">
              <Text style={{ color: colors.primaryText, fontSize: 13, fontWeight: '600', marginTop: space.sm }}>
                {t('Twoje cele potrzebują ok. {amount} miesięcznie. Wpisz tę kwotę', { amount: rounded(s.suggested_set_aside) })}
              </Text>
            </TouchableOpacity>
          ) : null}
          {s.aside_extra > 0 ? (
            <>
              <Label>{t('Odłożone z poprzednich wypłat')}</Label>
              <AmountField value={extra} onChange={(v) => { setExtra(v); setError(null); }} label={t('Odłożone z poprzednich wypłat')} />
              <Note>{t('Nadal są na koncie i nie liczą się do wydania. Wpisz 0, jeśli już ich nie odkładasz.')}</Note>
            </>
          ) : null}
          <Note>{t('To wyliczenie z Twoich danych. Decyzja należy do Ciebie.')}</Note>
        </>
      ) : null}
    </FormScreen>
  );
}
