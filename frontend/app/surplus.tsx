import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import api from '../utils/api';
import { Goal, SurplusRule } from '../utils/types';
import { apiErrorMessage } from '../utils/format';
import { promptPro } from '../utils/pro';
import { proRoute } from '../utils/events';
import { t } from '../utils/i18n';
import { defaultTarget, TargetPicker } from '../components/TargetPicker';
import { FormScreen, Label, Note, Option } from '../components/form';
import { Chip } from '../components/ui';

const SHARES = [25, 50, 75];

/** What happens with a surplus by itself once a day is confirmed. For the days to come only. */
export default function SurplusScreen() {
  const router = useRouter();
  const { user, refreshUser } = useAuth();
  const [mode, setMode] = useState<SurplusRule['mode']>(user?.surplus_rule?.mode ?? 'flexible');
  const [percent, setPercent] = useState(user?.surplus_rule?.percent ?? 50);
  const [target, setTarget] = useState<string | null>(user?.surplus_rule?.target ?? null);
  const [goals, setGoals] = useState<Goal[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get('/goals')
      .then((r) => {
        setGoals(r.data);
        if (!user?.surplus_rule) setTarget(defaultTarget(r.data));
      })
      .catch(() => setGoals([]));
  }, []);

  const pick = (next: SurplusRule['mode']) => {
    if (next !== 'flexible' && !user?.is_pro) {
      promptPro(t('Automatyczny podział nadwyżek jest w Cashflo Pro. Bez Pro wybierasz po każdym zamkniętym dniu, za darmo.'), () => router.push(proRoute('other')));
      return;
    }
    setMode(next);
  };
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await api.put('/surplus-rule', { mode, percent, target: mode === 'flexible' ? null : target });
      await refreshUser();
      router.back();
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.')));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormScreen title={t('Co robić z nadwyżkami')} loading={!goals} button={t('Zapisz')} onSubmit={save} saving={saving} error={error}>
      <Option icon="water-outline" title={t('Elastycznie')} text={t('Niewydana kwota zostaje w budżecie i zwiększa kolejne dni. Po zamknięciu dnia możesz ją też odłożyć.')} selected={mode === 'flexible'} onPress={() => pick('flexible')} />
      <Option icon="shield-checkmark-outline" title={t('Oszczędnie')} text={t('Cała nadwyżka potwierdzonego dnia idzie do oszczędności.')} selected={mode === 'saving'} onPress={() => pick('saving')} pro={!user?.is_pro} />
      <Option icon="git-compare-outline" title={t('Po równo')} text={t('Część odkładamy, część zostaje w budżecie.')} selected={mode === 'balanced'} onPress={() => pick('balanced')} pro={!user?.is_pro} />
      {mode === 'balanced' ? (
        <>
          <Label>{t('Ile odkładać?')}</Label>
          <View style={{ flexDirection: 'row' }}>{SHARES.map((n) => <Chip key={n} label={`${n}%`} selected={percent === n} onPress={() => setPercent(n)} />)}</View>
        </>
      ) : null}
      {mode !== 'flexible' ? (
        <>
          <Label>{t('Dokąd?')}</Label>
          <TargetPicker goals={goals ?? []} value={target} onChange={setTarget} />
        </>
      ) : null}
      <Note>{t('Zmiana dotyczy dni zamykanych od teraz. Tego, co już odłożone, nie ruszamy.')}</Note>
    </FormScreen>
  );
}
