import React, { useCallback, useState } from 'react';
import { Text, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import api from '../../utils/api';
import { IncomeKind, PlanOverview, RecurringPayment } from '../../utils/types';
import { apiErrorMessage, formatDueDate, parseServerDate } from '../../utils/format';
import { showMessage } from '../../utils/confirm';
import { daysLabel, exact, planUrl } from '../../utils/plan';
import { frequencyName, incomeKinds, withoutPayday } from '../../utils/money';
import { t } from '../../utils/i18n';
import { FormScreen, Note, Option } from '../../components/form';
import { Button, Card, EmptyState, ListRow, SectionHeader, Sheet, space, tabular } from '../../components/ui';

/** How the person is paid, every source, and what the plan is counted to. */
export default function IncomeScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { user, refreshUser } = useAuth();
  const [items, setItems] = useState<RecurringPayment[] | null>(null);
  const [plan, setPlan] = useState<PlanOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choosing, setChoosing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [list, planRes] = await Promise.all([api.get('/recurring'), api.get(planUrl())]);
      setItems((list.data.items as RecurringPayment[]).filter((r) => r.type === 'income'));
      setPlan(planRes.data);
      setError(null);
    } catch (e) {
      setItems([]);
      setError(apiErrorMessage(e, t('Nie udało się wczytać danych.')));
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const active = (items ?? []).filter((r) => r.active);
  const main = active.find((r) => r.id === plan?.settings.payday_id);
  const kind = incomeKinds().find((k) => k.key === user?.income_kind);

  const choose = async (key: IncomeKind) => {
    setChoosing(false);
    try {
      await api.put('/auth/preferences', { income_kind: key });
      await refreshUser();
      // The plan is never switched by itself: the person sees the choice and makes it
      if (withoutPayday(key) && plan?.plan?.horizon === 'payday') router.push('/plan/settings');
      else if (!withoutPayday(key) && active.length === 0) router.push({ pathname: '/income/edit', params: key === 'variable' ? { variable: '1' } : {} });
    } catch (e) {
      showMessage(t('Błąd'), apiErrorMessage(e, t('Spróbuj ponownie za chwilę.')));
    }
  };
  const makeMain = async (r: RecurringPayment) => {
    try {
      await api.put(`/recurring/${r.id}`, { is_main: true });
      load();
    } catch (e) {
      showMessage(t('Błąd'), apiErrorMessage(e, t('Spróbuj ponownie za chwilę.')));
    }
  };

  return (
    <FormScreen title={t('Dochody')} loading={!items} error={error}>
      <Card style={{ paddingVertical: space.xs }}>
        <ListRow icon={kind?.icon ?? 'help-circle-outline'} title={t('Jak otrzymujesz pieniądze?')} subtitle={kind?.title ?? t('Wybierz odpowiedź')} onPress={() => setChoosing(true)} />
        {plan?.plan ? <ListRow icon="hourglass-outline" title={t('Na jak długo liczymy plan')} subtitle={daysLabel(plan.plan)} divider onPress={() => router.push('/plan/settings')} /> : null}
      </Card>

      <SectionHeader title={t('Źródła dochodu')} />
      {active.length === 0 ? (
        <EmptyState icon="cash-outline" title={t('Nie ma zapisanych źródeł')} text={t('Jeśli pieniądze wpływają nieregularnie, nic tu nie musisz dodawać. Przychód dopiszesz, gdy wpłynie.')} />
      ) : (
        <Card style={{ paddingVertical: space.xs }}>
          {active.map((r, i) => (
            <ListRow
              key={r.id}
              icon={r.business ? 'briefcase-outline' : 'cash-outline'}
              title={r.name}
              subtitle={`${frequencyName(r.frequency)} · ${formatDueDate(parseServerDate(r.postponed_to ?? r.next_date))}${r.id === main?.id && active.length > 1 ? ` · ${t('główne')}` : ''}`}
              divider={i > 0}
              onPress={() => router.push({ pathname: '/income/edit', params: { id: r.id } })}
              right={<Text style={[{ fontSize: 15, fontWeight: '700', color: colors.text }, tabular]}>{r.amount ? exact(r.amount) : t('nieznana')}</Text>}
            />
          ))}
        </Card>
      )}
      <Button title={t('Dodaj źródło dochodu')} icon="add" variant="secondary" onPress={() => router.push('/income/edit')} />

      {active.length > 1 && plan?.plan?.horizon === 'payday' ? (
        <>
          <SectionHeader title={t('Do której wypłaty liczyć plan?')} />
          {active.map((r) => <Option key={r.id} title={r.name} text={t('najbliższa {when}', { when: formatDueDate(parseServerDate(r.next_date)) })} selected={r.id === main?.id} onPress={() => makeMain(r)} />)}
        </>
      ) : null}
      <Note>{t('Żadna przewidywana wypłata nie zwiększa salda, dopóki nie potwierdzisz wpływu.')}</Note>

      <Sheet visible={choosing} title={t('Jak otrzymujesz pieniądze?')} onClose={() => setChoosing(false)}>
        <View>{incomeKinds().map((k) => <Option key={k.key} icon={k.icon} title={k.title} text={k.text} selected={user?.income_kind === k.key} onPress={() => choose(k.key)} />)}</View>
      </Sheet>
    </FormScreen>
  );
}
