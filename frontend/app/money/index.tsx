import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTheme } from '../../contexts/ThemeContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import api from '../../utils/api';
import { Account, MoneySegment, PlanOverview, Reserve, SegmentKey, SpendingPlan } from '../../utils/types';
import { apiErrorMessage } from '../../utils/format';
import { confirmAction, showMessage } from '../../utils/confirm';
import { balanceTime, daysLabel, exact, planEnd, planUrl, rounded, shortDay, withClock } from '../../utils/plan';
import { accountIcon, purposes, reserveIcon, segmentColor, segmentLabel, segmentReason } from '../../utils/money';
import { plural, t } from '../../utils/i18n';
import { FormScreen, Note } from '../../components/form';
import { MoneyBar } from '../../components/MoneyMap';
import { Button, Card, EmptyState, ListRow, SectionHeader, Sheet, space, tabular } from '../../components/ui';
import { brandText } from '../../components/brand';

export default function MoneyScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  usePreferences(); // redraw when amounts are hidden or shown
  const [data, setData] = useState<PlanOverview | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [reserves, setReserves] = useState<Reserve[]>([]);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<SegmentKey | null>(null);
  const [how, setHow] = useState(false);

  const load = useCallback(async () => {
    try {
      const [planRes, accountsRes, reservesRes] = await Promise.all([api.get(planUrl()), api.get(withClock('/accounts')), api.get('/reserves')]);
      setData(planRes.data);
      setAccounts(accountsRes.data.accounts);
      setReserves(reservesRes.data);
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const plan = data?.plan ?? null;
  const go = (path: any) => {
    setOpen(null);
    router.push(path);
  };
  const segment = plan?.segments.find((s) => s.key === open) ?? null;
  const business = reserves.filter((r) => r.group === 'business');
  const short = plan?.status === 'short';
  const closed = data?.day?.today?.status === 'confirmed';

  return (
    <FormScreen title={t('Moje pieniądze')} loading={!data && !failed}>
      {failed ? <EmptyState icon="cloud-offline-outline" title={t('Nie udało się wczytać danych.')} text={t('Sprawdź internet i otwórz ten ekran ponownie.')} /> : null}
      {data && !plan ? (
        <EmptyState icon="wallet-outline" title={t('Podaj stan konta')} text={t('Bez niego nie wiemy, ile masz, więc nic nie zgadujemy.')} actionLabel={t('Ustaw plan')} onAction={() => router.push('/setup')} />
      ) : null}
      {plan ? (
        <>
          <Card>
            <Text style={[styles.muted, { color: colors.textSecondary }]}>{t('Łącznie')}</Text>
            <Text style={[styles.total, tabular, { color: colors.text }]} numberOfLines={1} adjustsFontSizeToFit>{exact(plan.total)}</Text>
            <MoneyBar segments={plan.segments} height={18} onPress={setOpen} chosen={open} />
            <View style={{ marginTop: space.sm }}>
              {plan.segments.map((s) => (
                <TouchableOpacity key={s.key} style={styles.row} onPress={() => setOpen(s.key)} accessibilityRole="button">
                  <View style={[styles.dot, { backgroundColor: segmentColor(s.key, colors) }]} />
                  <Text style={[styles.label, { color: colors.text }]}>{segmentLabel(s.key)}</Text>
                  <Text style={[styles.value, tabular, { color: colors.text }]}>{rounded(s.amount)}</Text>
                  <Ionicons name="chevron-forward" size={16} color={colors.textLight} />
                </TouchableOpacity>
              ))}
            </View>
            <View style={[styles.result, { borderTopColor: colors.divider }]}>
              {short ? (
                <>
                  <Text style={[styles.strong, { color: colors.text }]}>{t('Brakuje {amount}', { amount: exact(-plan.free) })}</Text>
                  <Text style={[styles.muted, { color: colors.textSecondary }]}>
                    {plan.covers_bills ? t('Na rachunki wystarczy, ale nie na wszystko, co jest odłożone.') : t('Rachunki są większe niż pieniądze na koncie. Zacznij od mieszkania, prądu i rat, a o przesunięcie reszty poproś przed terminem.')}
                  </Text>
                </>
              ) : (
                <>
                  <Text style={[styles.strong, { color: colors.text }]}>{daysLabel(plan)}</Text>
                  <Text style={[styles.muted, { color: colors.textSecondary }]}>{closed && plan.tomorrow_per_day !== null ? t('Od jutra: {amount} dziennie.', { amount: exact(plan.tomorrow_per_day) }) : t('Możesz wydawać {amount} dziennie.', { amount: exact(plan.per_day) })}</Text>
                </>
              )}
            </View>
            {short ? <Button title={t('Zobacz rachunki')} variant="secondary" onPress={() => setOpen('bills')} style={{ marginTop: space.md }} /> : null}
            <Button title={t('Jak obliczyliśmy tę kwotę?')} variant="ghost" onPress={() => setHow(true)} style={{ marginTop: space.xs }} />
          </Card>

          <Card>
            <Text style={[styles.strong, { color: colors.text }]}>{t('Saldo według Cashflo: {amount}', { amount: exact(plan.current) })}</Text>
            {data?.balance_at ? <Text style={[styles.muted, { color: colors.textSecondary }]}>{balanceTime(data.balance_at)}</Text> : null}
            <Button title={t('Zaktualizuj saldo')} icon="refresh" variant="secondary" onPress={() => router.push('/balance')} style={{ marginTop: space.md }} />
            <Note>{t('Cashflo korzysta z danych, które dodajesz. Nie pobiera automatycznie salda z Twojego banku.')}</Note>
          </Card>

          <SectionHeader title={t('Inne konta')} actionLabel={t('Dodaj')} onAction={() => router.push('/money/account')} />
          <Card style={styles.list}>
            {accounts.length === 0 ? <ListRow icon="add" title={t('Dodaj gotówkę albo drugie konto')} subtitle={t('Opcjonalnie. Zdecydujesz, czy wlicza się do kwoty na dziś.')} onPress={() => router.push('/money/account')} /> : null}
            {accounts.map((a, i) => (
              <ListRow
                key={a.id}
                icon={accountIcon(a.kind)}
                title={a.name}
                subtitle={purposes().find((p) => p.key === a.purpose)?.title}
                divider={i > 0}
                onPress={() => router.push({ pathname: '/money/account', params: { id: a.id } })}
                right={<Text style={[styles.value, tabular, { color: colors.text }]}>{exact(a.balance)}</Text>}
              />
            ))}
            {accounts.length > 0 ? <ListRow icon="swap-horizontal" title={t('Przelew między kontami')} subtitle={t('To nie wydatek ani przychód')} divider onPress={() => router.push('/money/transfer')} /> : null}
          </Card>

          <SectionHeader title={t('Rezerwy na podatki i koszty')} actionLabel={t('Dodaj')} onAction={() => router.push('/money/reserve')} />
          <Card style={styles.list}>
            {business.length === 0 ? <ListRow icon="briefcase-outline" title={t('Dodaj rezerwę')} subtitle={t('Np. VAT, ZUS albo ubezpieczenie raz w roku.')} onPress={() => router.push('/money/reserve')} /> : null}
            {business.map((r, i) => (
              <ListRow
                key={r.id}
                icon={reserveIcon(r.kind)}
                title={r.name}
                subtitle={r.due ? t('termin {date}', { date: shortDay(r.due) }) : undefined}
                divider={i > 0}
                onPress={() => router.push({ pathname: '/money/reserve', params: { id: r.id } })}
                right={<Text style={[styles.value, tabular, { color: colors.text }]}>{exact(r.amount)}</Text>}
              />
            ))}
          </Card>
          {business.length > 0 ? <Note>{t('Cashflo pomaga rezerwować środki według Twoich ustawień. Nie oblicza należnych podatków.')}</Note> : null}
        </>
      ) : null}

      <Sheet visible={!!segment} title={segment ? segmentLabel(segment.key) : ''} onClose={() => setOpen(null)}>
        {segment && plan ? <SegmentDetails segment={segment} plan={plan} reserves={reserves} go={go} reload={load} /> : null}
      </Sheet>
      <Sheet visible={how && !!plan} title={t('Jak obliczyliśmy tę kwotę?')} onClose={() => setHow(false)}>
        {plan ? <Calculation plan={plan} closed={closed} /> : null}
      </Sheet>
    </FormScreen>
  );
}

/** What is inside one part, why it is kept and where to change it. */
function SegmentDetails({ segment, plan, reserves, go, reload }: { segment: MoneySegment; plan: SpendingPlan; reserves: Reserve[]; go: (path: any) => void; reload: () => void }) {
  const { colors } = useTheme();
  const general = segment.key === 'aside' ? reserves.find((r) => r.system === 'general') : undefined;
  const edit = (kind: string, id: string) =>
    kind === 'bill' ? (id ? { pathname: '/recurring/pay', params: { id } } : '/(tabs)/transactions')
    : kind === 'goal' ? { pathname: '/(tabs)/goals', params: { from: 'home' } }
    : kind === 'account' ? { pathname: '/money/account', params: { id } }
    : general ? null : { pathname: '/money/reserve', params: { id } };
  const perDay = segment.amount / Math.max(plan.days_left, 1);
  const kept = !['usual', 'spare', 'free', 'savings_account', 'business_account'].includes(segment.key);
  const main: Partial<Record<SegmentKey, { title: string; to: any }>> = {
    bills: { title: t('Stałe płatności'), to: '/recurring' },
    cushion: { title: t('Zobacz cele'), to: { pathname: '/(tabs)/goals', params: { from: 'home' } } },
    goals: { title: t('Zobacz cele'), to: { pathname: '/(tabs)/goals', params: { from: 'home' } } },
    aside: { title: t('Zmień odkładaną kwotę'), to: '/plan/settings' },
    business: { title: t('Dodaj rezerwę'), to: '/money/reserve' },
    spare: { title: t('Przeznacz na cel'), to: { pathname: '/(tabs)/goals', params: { from: 'home' } } },
  };
  const release = () =>
    confirmAction(
      t('Uwolnić odłożone nadwyżki?'),
      t('{amount} wróci do kwoty, którą możesz wydać.', { amount: exact(general!.amount) }),
      t('Uwolnij'),
      async () => {
        try {
          await api.post(withClock(`/reserves/${general!.id}/move`), { amount: -general!.amount, op_id: `release-${general!.id}-${Date.now()}` });
          reload();
        } catch (e) {
          showMessage(t('Błąd'), apiErrorMessage(e, t('Spróbuj ponownie za chwilę.')));
        }
      },
      false
    );
  return (
    <View>
      <Text style={[styles.total, tabular, { color: colors.text }]}>{exact(segment.amount)}</Text>
      <Text style={[styles.muted, { color: colors.textSecondary, marginBottom: space.sm }]}>{segmentReason(segment.key)}</Text>
      {segment.key === 'aside' && plan.reserved > 0 ? (
        <ListRow icon="calendar-outline" title={t('Odkładane z wypłaty')} right={<Text style={[styles.value, tabular, { color: colors.text }]}>{exact(plan.reserved)}</Text>} />
      ) : null}
      {segment.key === 'business' && plan.undivided > 0 ? (
        <ListRow icon="hourglass-outline" title={t('Wpływ czeka na podział')} subtitle={t('Otwórz go w Historii')} onPress={() => go('/(tabs)/transactions')} right={<Text style={[styles.value, tabular, { color: colors.text }]}>{exact(plan.undivided)}</Text>} />
      ) : null}
      {segment.items.map((item, i) => {
        const to = edit(item.kind, item.id);
        return (
          <ListRow
            key={`${item.id}${item.date}${i}`}
            icon={item.kind === 'bill' ? 'receipt-outline' : item.kind === 'goal' ? 'flag-outline' : item.kind === 'account' ? 'card-outline' : 'folder-outline'}
            title={item.name}
            subtitle={item.date ? t('termin {date}', { date: shortDay(item.date) }) : undefined}
            divider={i > 0 || plan.reserved > 0}
            onPress={to ? () => go(to) : undefined}
            right={<Text style={[styles.value, tabular, { color: colors.text }]}>{exact(item.amount)}</Text>}
          />
        );
      })}
      {kept && !plan.ended && perDay >= 1 ? (
        <Note>{t('Bez tej części kwota na dziś byłaby wyższa o ok. {amount}.', { amount: rounded(perDay) })}</Note>
      ) : null}
      {general && general.amount > 0 ? <Button title={t('Uwolnij odłożone nadwyżki')} variant="ghost" onPress={release} style={{ marginTop: space.sm }} /> : null}
      {main[segment.key] ? <Button title={main[segment.key]!.title} variant="secondary" onPress={() => go(main[segment.key]!.to)} style={{ marginTop: space.md }} /> : null}
    </View>
  );
}

/** The sum written out, the same one the server made. */
export function Calculation({ plan, closed = false }: { plan: SpendingPlan; closed?: boolean }) {
  const { colors } = useTheme();
  const extra = plan.accounts.filter((a) => a.purpose === 'spend');
  const minus = [
    { label: t('rachunki'), value: plan.bills_total },
    { label: t('cele i poduszka'), value: plan.goals_total },
    { label: t('odkładane z wypłaty'), value: plan.reserved },
    { label: t('odłożone nadwyżki'), value: plan.savings_total },
    { label: t('podatki i firma'), value: plan.business_total },
  ].filter((m) => m.value > 0);
  const line = (key: string, label: string, value: string, strong = false) => (
    <View key={key} style={[styles.sum, strong && { borderTopWidth: 1, borderTopColor: colors.divider }]}>
      <Text style={[styles.label, { color: strong ? colors.text : colors.textSecondary }, strong && styles.strong]}>{label}</Text>
      <Text style={[styles.value, tabular, { color: colors.text }]}>{value}</Text>
    </View>
  );
  // Today's amount is made before today's spending
  const base = plan.free + (closed ? 0 : plan.spent_today);
  const days = closed ? plan.days_left - 1 : plan.days_left;
  return (
    <View>
      {line('balance', t('saldo'), exact(plan.current))}
      {extra.map((a) => line(a.id, a.name, `+ ${exact(a.balance)}`))}
      {minus.map((m) => line(m.label, m.label, `− ${exact(m.value)}`))}
      {line('free', plan.free < 0 ? t('brakuje') : t('do wykorzystania'), exact(Math.abs(plan.free)), true)}
      {plan.free >= 0 && !plan.ended && days > 0 ? (
        <>
          {plan.spent_today > 0 && !closed ? line('today', t('wydane dzisiaj'), `+ ${exact(plan.spent_today)}`) : null}
          <Text style={[styles.formula, tabular, { color: colors.text }]}>
            {`${exact(base)} ÷ ${plural(days, ['{n} dzień', '{n} dni', '{n} dni'], ['{n} day', '{n} days'])} = ${exact(Math.floor((base / days) * 100 + 1e-6) / 100)}`}
          </Text>
          {closed ? <Note>{t('Dzisiejszy dzień jest zamknięty, więc liczymy od jutra.')}</Note> : null}
          {plan.budget?.limits_today && !closed ? (
            <Note>{t('Niżej jest limit z budżetu miesiąca, dlatego dziś to {amount}. Ze stanu konta zostałoby {balance}.', { amount: exact(plan.per_day), balance: exact(plan.budget.by_balance) })}</Note>
          ) : null}
          {plan.spent_today > 0 && !closed ? <Note>{t('Dzisiejsze wydatki dodajemy z powrotem, aby plan dnia nie zmieniał się po każdym zakupie.')}</Note> : null}
          <Note>{t('Grosze zaokrąglamy w dół. Reszta zostaje na ostatnie dni. Plan do: {date}.', { date: planEnd(plan) })}</Note>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  muted: { fontSize: 14, lineHeight: 20 },
  total: { ...brandText, fontSize: 34, lineHeight: 42, letterSpacing: -0.8 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  dot: { width: 12, height: 12, borderRadius: 6, marginRight: space.md },
  label: { flex: 1, fontSize: 15, marginRight: space.sm },
  value: { fontSize: 15, fontWeight: '700', marginRight: 4 },
  strong: { fontSize: 16, fontWeight: '700' },
  result: { borderTopWidth: 1, marginTop: space.sm, paddingTop: space.md },
  list: { paddingVertical: space.xs },
  sum: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm },
  formula: { fontSize: 18, fontWeight: '800', marginTop: space.md },
});
