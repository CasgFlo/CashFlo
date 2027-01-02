import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemeColors, useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { brandText } from '../components/brand';
import { CountUp, Rise } from '../components/motion';
import { AmountField, Label, Note, Option } from '../components/form';
import { HorizonPicker, horizonReady } from '../components/HorizonPicker';
import { IncomeForm, incomePayload, incomeProblem } from '../components/IncomeForm';
import { MoneyBar } from '../components/MoneyMap';
import { Calculation } from './money';
import { Button, Card, Chip, ProgressBar, radius, SegmentedControl, Sheet, space, tabular } from '../components/ui';
import api from '../utils/api';
import { track } from '../utils/events';
import { incomeKinds, withoutPayday } from '../utils/money';
import { exact, isoDay, planEnd, planUrl, rounded, spendable, untilLabel } from '../utils/plan';
import { Category, Goal, PlanOverview, RecurringPayment, SpendingPlan } from '../utils/types';
import { amountToInput, apiErrorMessage, formatShortDate, isProLimitError, parseAmount, parseDay, sanitizeAmountInput } from '../utils/format';
import { clearDraft, DraftBill, DraftGoal, loadDraft, newDraft, nextDate, safeBillDay, saveDraft, SetupDraft } from '../utils/setup';
import { currencySymbol, plural, t } from '../utils/i18n';

const STEPS = 6;
const MAX_BILLS = 12;
const MAX_GOALS = 8;
const toInput = (value: number) => amountToInput(value).replace(/[.,]00$/, '');

const billIdeas = () => [
  { name: t('Czynsz'), subscription: false },
  { name: t('Prąd i gaz'), subscription: false },
  { name: t('Internet'), subscription: false },
  { name: t('Telefon'), subscription: false },
  { name: t('Rata kredytu'), subscription: false },
  { name: t('Subskrypcja'), subscription: true },
];

const goalIdeas = () => [t('Poduszka finansowa'), t('Wakacje'), t('Auto'), t('Remont')];

/** A few questions after signing up, ending with the amount that can be spent each day. */
export default function SetupScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { user, refreshUser } = useAuth();
  const styles = createStyles(colors);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<SetupDraft>(newDraft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<PlanOverview | null>(null);
  const [saved, setSaved] = useState<RecurringPayment[]>([]); // bills already in the app
  const [savedGoals, setSavedGoals] = useState<Goal[]>([]); // goals already in the app
  const [categories, setCategories] = useState<Category[]>([]);
  const [result, setResult] = useState<SpendingPlan | null>(null);
  const scroll = useRef<ScrollView>(null);
  const userId = user?.id ?? '';

  const change = (patch: Partial<SetupDraft>) => {
    setError(null);
    setDraft((current) => ({ ...current, ...patch }));
  };

  const load = useCallback(async () => {
    const [kept, plan, recurring, cats, goals] = await Promise.all([
      loadDraft(userId),
      api.get(planUrl()).then((r) => r.data as PlanOverview).catch(() => null),
      api.get('/recurring').then((r) => r.data.items as RecurringPayment[]).catch(() => []),
      api.get('/categories').then((r) => r.data as Category[]).catch(() => []),
      api.get('/goals').then((r) => r.data as Goal[]).catch(() => []),
    ]);
    setOverview(plan);
    setSaved(recurring.filter((r) => r.active && r.type === 'expense'));
    setCategories(cats);
    setSavedGoals(goals.filter((g) => g.on_account && g.current_amount > 0));
    const known: SetupDraft = plan?.plan
      ? {
          ...newDraft(), step: 1, balance: toInput(Math.abs(plan.plan.current)), overdrawn: plan.plan.current < 0, kind: user?.income_kind ?? null,
          horizon: plan.settings.horizon.kind === 'payday' || plan.plan.ended ? newDraft().horizon : plan.settings.horizon,
          ...(plan.settings.set_aside ? { saving: 'amount' as const, aside: toInput(plan.settings.set_aside) } : {}),
        }
      : newDraft();
    setDraft(kept ?? known);
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    load();
    track('onboarding_started');
  }, [userId, load]);

  // Back from changing the salary: show what it is now
  useFocusEffect(
    useCallback(() => {
      if (!loading) api.get(planUrl()).then((r) => setOverview(r.data)).catch(() => {});
    }, [loading])
  );

  // Whatever was typed survives closing the app
  useEffect(() => {
    if (!loading && !result && userId) saveDraft(userId, draft);
  }, [draft, loading, result, userId]);

  const openEnded = withoutPayday(draft.kind);
  const incomeName = openEnded ? null : overview?.settings.payday_from ?? null;
  // The day the plan ends; bills before it are taken off
  const end = useMemo(() => {
    if (openEnded) {
      const days = draft.horizon?.kind === 'rolling' ? draft.horizon.days ?? 30 : null;
      if (days) return new Date(Date.now() + days * 86400000);
      return draft.horizon?.until ? parseDay(draft.horizon.until) : null;
    }
    const day = incomeName ? overview?.settings.payday : draft.income.next;
    return day ? parseDay(day) : null;
  }, [openEnded, draft.horizon, draft.income.next, incomeName, overview]);

  const leave = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));
  const back = useCallback(() => {
    if (result || draft.step === 0) return false;
    setError(null);
    setDraft((current) => ({ ...current, step: current.step - 1 }));
    return true;
  }, [draft.step, result]);

  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', back);
    return () => listener.remove();
  }, [back]);

  const skip = () => {
    track('onboarding_skipped');
    leave();
  };

  const addBill = (name: string, subscription: boolean) => {
    if (!end || draft.bills.length >= MAX_BILLS) return;
    const bill: DraftBill = { key: `${Date.now()}${draft.bills.length}`, name, amount: '', day: String(safeBillDay(end)), subscription };
    change({ bills: [...draft.bills, bill] });
  };
  const changeBill = (key: string, patch: Partial<DraftBill>) => change({ bills: draft.bills.map((b) => (b.key === key ? { ...b, ...patch } : b)) });

  const addGoal = (name: string) => {
    if (draft.goals.length < MAX_GOALS) change({ goals: [...draft.goals, { key: `${Date.now()}${draft.goals.length}`, name, amount: '', target: '' }] });
  };
  const changeGoal = (key: string, patch: Partial<DraftGoal>) => change({ goals: draft.goals.map((g) => (g.key === key ? { ...g, ...patch } : g)) });

  // What the percent is taken from: the pay when it is known, otherwise the money there is now
  const pay = incomeName ? overview?.settings.payday_amount ?? 0 : !openEnded && !draft.income.unknown ? parseAmount(draft.income.amount) || 0 : 0;
  const percentBase = pay || (draft.overdrawn ? 0 : parseAmount(draft.balance) || 0);
  const aside = draft.saving === 'skip' ? 0 : draft.saving === 'amount' ? (draft.aside.trim() ? parseAmount(draft.aside) : 0) : Math.floor(percentBase * Number(draft.percent || 0)) / 100;

  const problem = (): string | null => {
    if (draft.step === 1) return Number.isFinite(parseAmount(draft.balance)) ? null : t('Wpisz kwotę, np. 1500. Jeśli nie masz nic, wpisz 0.');
    if (draft.step === 2) return draft.kind ? null : t('Wybierz jedną odpowiedź. Zmienisz ją w każdej chwili.');
    if (draft.step === 3) {
      if (openEnded) return horizonReady(draft.horizon) ? null : t('Wybierz, na ile dni mają wystarczyć pieniądze.');
      return incomeName ? null : incomeProblem(draft.income);
    }
    if (draft.step === 4) {
      if (draft.billsMode === 'total') return !draft.billsTotal.trim() || Number.isFinite(parseAmount(draft.billsTotal)) ? null : t('Sprawdź kwotę rachunków.');
      for (const b of draft.bills) {
        const day = Number(b.day);
        if (!b.name.trim()) return t('Nazwij każdy rachunek albo go usuń.');
        if (!(parseAmount(b.amount) > 0)) return t('{name}: wpisz kwotę albo usuń ten rachunek.', { name: b.name });
        if (!(day >= 1 && day <= 31)) return t('{name}: podaj dzień od 1 do 31.', { name: b.name });
      }
      return null;
    }
    if (draft.step === 5) {
      for (const g of draft.goals) {
        if (!g.name.trim()) return t('Nazwij każdy cel albo go usuń.');
        if (!(parseAmount(g.amount) > 0)) return t('{name}: wpisz odłożoną kwotę albo usuń ten cel.', { name: g.name });
        if (g.target.trim() && !(parseAmount(g.target) > 0)) return t('{name}: sprawdź kwotę celu.', { name: g.name });
      }
      if (draft.saving === 'percent' && !(Number(draft.percent) >= 1 && Number(draft.percent) <= 100)) return t('Podaj procent od 1 do 100.');
      return Number.isFinite(aside) ? null : t('Sprawdź kwotę, którą chcesz odkładać.');
    }
    return null;
  };

  const next = () => {
    const wrong = problem();
    if (wrong) return setError(wrong);
    if (draft.step === STEPS - 1) {
      finish();
      return;
    }
    change({ step: draft.step + 1 });
    scroll.current?.scrollTo({ y: 0, animated: false });
  };

  const categoryFor = (subscription: boolean) => {
    const expenses = categories.filter((c) => (c.type || 'expense') === 'expense');
    const wanted = subscription ? ['rozrywka', 'entertainment'] : ['dom i rachunki', 'home & bills'];
    return (expenses.find((c) => wanted.includes(c.name.toLowerCase())) ?? expenses[0])?.name ?? t('Inne');
  };

  const finish = async () => {
    setSaving(true);
    setError(null);
    const total = draft.billsMode === 'total' && parseAmount(draft.billsTotal) > 0
      ? [{ key: 'total', name: t('Rachunki razem'), amount: draft.billsTotal, day: String(safeBillDay(end!)), subscription: false }]
      : [];
    let bills = draft.billsMode === 'total' ? total : draft.bills;
    let goals = draft.goals;
    try {
      await api.put('/auth/preferences', { income_kind: draft.kind });
      if (!openEnded && !incomeName) {
        await api.post('/recurring', { ...incomePayload(draft.income), is_main: true });
        // Now it is known, so trying again can't add it twice
        setOverview((await api.get(planUrl())).data);
      }
      const balance = parseAmount(draft.balance);
      // The balance first and the bills after it: one due today is then taken off, not assumed to be paid
      await api.put(planUrl(), {
        balance: draft.overdrawn ? -balance : balance,
        set_aside: aside,
        aside_extra: overview?.plan ? null : 0,
        horizon: openEnded ? draft.horizon : { kind: 'payday' },
      });
      for (const bill of bills) {
        const made = await api.post('/recurring', {
          name: bill.name.trim(),
          amount: parseAmount(bill.amount),
          type: 'expense',
          category: categoryFor(bill.subscription),
          frequency: 'monthly',
          next_date: `${isoDay(nextDate(Number(bill.day), true))}T12:00:00Z`,
          is_subscription: bill.subscription,
        });
        // Out of the draft as soon as it is saved, so trying again can't add it twice
        bills = bills.filter((b) => b.key !== bill.key);
        setSaved((current) => [...current, made.data]);
      }
      for (const goal of draft.goals) {
        const have = parseAmount(goal.amount);
        const made = await api.post('/goals', {
          name: goal.name.trim(),
          kind: goal.name === t('Poduszka finansowa') ? 'cushion' : goal.name === t('Wakacje') ? 'holiday' : goal.name === t('Auto') ? 'car' : goal.name === t('Remont') ? 'renovation' : 'other',
          current_amount: have,
          target_amount: goal.target.trim() ? Math.max(parseAmount(goal.target), have) : have,
          on_account: true,
        });
        goals = goals.filter((g) => g.key !== goal.key);
        setSavedGoals((current) => [...current, made.data]);
      }
      const plan = ((await api.get(planUrl())).data as PlanOverview).plan;
      if (!plan) throw new Error('no plan');
      await clearDraft();
      refreshUser();
      setResult(plan);
      track('onboarding_completed');
    } catch (e) {
      setError(
        isProLimitError(e)
          ? bills.length > 0
            ? t('W planie darmowym zapiszesz 3 stałe płatności. Usuń pozostałe z listy i spróbuj ponownie.')
            : t('W planie darmowym zapiszesz 1 cel. Usuń pozostałe z listy i spróbuj ponownie.')
          : apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.'))
      );
      if (isProLimitError(e) && bills.length > 0) setDraft((current) => ({ ...current, step: 4 }));
    } finally {
      setDraft((current) => ({ ...current, ...(current.billsMode === 'total' ? { billsTotal: bills.length ? current.billsTotal : '' } : { bills }), goals }));
      setSaving(false);
    }
  };

  const edit = async () => {
    setResult(null);
    setLoading(true);
    await load();
  };

  if (loading) {
    return (
      <View style={[styles.screen, { alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator size="large" color={colors.primaryText} />
      </View>
    );
  }
  if (result) return <Result plan={result} onDone={leave} onEdit={edit} />;

  const noBills = draft.billsMode === 'total' ? !draft.billsTotal.trim() : draft.bills.length === 0;

  return (
    <KeyboardAvoidingView style={[styles.screen, { paddingTop: insets.top }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.top}>
        {draft.step > 0 ? (
          <TouchableOpacity onPress={back} style={styles.topButton} accessibilityRole="button" accessibilityLabel={t('Wstecz')}>
            <Ionicons name="arrow-back" size={22} color={colors.text} />
          </TouchableOpacity>
        ) : <View style={styles.topButton} />}
        <View style={{ flex: 1 }} accessibilityLabel={t('Krok {n} z {all}', { n: draft.step + 1, all: STEPS })}>
          <ProgressBar value={(draft.step + 1) / STEPS} color={colors.primary} />
        </View>
        <TouchableOpacity onPress={skip} style={styles.skip} accessibilityRole="button">
          <Text style={styles.skipText}>{t('Później')}</Text>
        </TouchableOpacity>
      </View>

      <ScrollView ref={scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {draft.step === 0 ? (
          <>
            <Text style={[styles.title, styles.promise]}>{t('Zobacz, ile możesz wydać i ile możesz odłożyć.')}</Text>
            <Text style={styles.text}>{t('Kilka pytań, około minuty. Potem każdego dnia jedna kwota, której możesz zaufać.')}</Text>
            {[
              { icon: 'wallet-outline' as const, text: t('Ile masz i co z tego jest już zajęte') },
              { icon: 'today-outline' as const, text: t('Ile możesz wydać dzisiaj') },
              { icon: 'leaf-outline' as const, text: t('Co zrobić, gdy coś zostanie') },
            ].map((x) => (
              <View key={x.text} style={styles.point}>
                <Ionicons name={x.icon} size={24} color={colors.primaryText} />
                <Text style={styles.pointText}>{x.text}</Text>
              </View>
            ))}
            <Note>{t('Nie łączymy się z bankiem. Liczymy tylko na tym, co wpiszesz.')}</Note>
          </>
        ) : null}

        {draft.step === 1 ? (
          <>
            <Text style={styles.title}>{t('Ile pieniędzy masz teraz?')}</Text>
            <Text style={styles.text}>{t('Wpisz stan głównego konta z aplikacji banku. Inne konta i gotówkę dodasz później.')}</Text>
            <AmountField value={draft.balance} onChange={(balance) => change({ balance })} label={t('Ile pieniędzy masz teraz?')} big autoFocus />
            <View style={{ marginTop: space.md }}>
              <SegmentedControl<'plus' | 'minus'>
                value={draft.overdrawn ? 'minus' : 'plus'}
                onChange={(value) => change({ overdrawn: value === 'minus' })}
                options={[{ value: 'plus', label: t('Na plusie') }, { value: 'minus', label: t('Na minusie') }]}
              />
            </View>
          </>
        ) : null}

        {draft.step === 2 ? (
          <>
            <Text style={styles.title}>{t('Jak otrzymujesz pieniądze?')}</Text>
            <View style={{ height: space.sm }} />
            {incomeKinds().map((k) => (
              <Option key={k.key} icon={k.icon} title={k.title} text={k.text} selected={draft.kind === k.key} onPress={() => change({ kind: k.key, income: { ...draft.income, variable: k.key === 'variable' } })} />
            ))}
          </>
        ) : null}

        {draft.step === 3 ? (
          openEnded ? (
            <>
              <Text style={styles.title}>{t('Na jak długo mają wystarczyć obecne pieniądze?')}</Text>
              <Text style={styles.text}>{t('Przychód dodasz, gdy pieniądze wpłyną. Wtedy policzymy plan od nowa.')}</Text>
              <HorizonPicker value={draft.horizon} onChange={(horizon) => change({ horizon })} />
              {draft.kind === 'business' ? <Note>{t('Rezerwy na podatki, VAT i ZUS ustawisz zaraz potem w „Moich pieniądzach”. Wpływ firmowy nie trafi cały do prywatnych pieniędzy.')}</Note> : null}
            </>
          ) : (
            <>
              <Text style={styles.title}>{draft.kind === 'several' ? t('Od której wypłaty liczyć plan?') : t('Ile dostaniesz i kiedy?')}</Text>
              {draft.kind === 'several' && !incomeName ? <Text style={styles.text}>{t('Zacznij od najważniejszej. Kolejne źródła dodasz w „Dochodach”.')}</Text> : null}
              {incomeName && end ? (
                <TouchableOpacity activeOpacity={0.8} onPress={() => router.push({ pathname: '/income/edit', params: { id: overview?.settings.payday_id ?? '' } })} accessibilityRole="button">
                  <Card style={styles.known}>
                    <Ionicons name="checkmark-circle" size={22} color={colors.income} />
                    <Text style={styles.knownText}>{[incomeName, overview?.settings.payday_amount ? rounded(overview.settings.payday_amount) : null, formatShortDate(end)].filter(Boolean).join(', ')}</Text>
                    <Text style={styles.change}>{t('Zmień')}</Text>
                  </Card>
                </TouchableOpacity>
              ) : (
                <IncomeForm value={draft.income} onChange={(patch) => change({ income: { ...draft.income, ...patch } })} named={draft.kind === 'several'} />
              )}
            </>
          )
        ) : null}

        {draft.step === 4 ? (
          <>
            <Text style={styles.title}>{t('Jakie rachunki czekają Cię w tym okresie?')}</Text>
            <Text style={styles.text}>{end ? t('Do {date}. Zapamiętamy je na kolejne miesiące.', { date: formatShortDate(end) }) : t('Zapamiętamy je na kolejne miesiące.')}</Text>
            <SegmentedControl<'list' | 'total'>
              value={draft.billsMode}
              onChange={(billsMode) => change({ billsMode })}
              options={[{ value: 'list', label: t('Każdy osobno') }, { value: 'total', label: t('Jedna kwota') }]}
            />
            <View style={{ height: space.md }} />
            {draft.billsMode === 'total' ? (
              <>
                <AmountField value={draft.billsTotal} onChange={(billsTotal) => change({ billsTotal })} label={t('Rachunki razem')} big />
                <Note>{t('Szybko na start. Później rozpiszesz to na osobne rachunki.')}</Note>
              </>
            ) : (
              <>
            <View style={styles.chips}>
              {billIdeas().filter((idea) => idea.subscription || !draft.bills.some((b) => b.name === idea.name)).map((idea) => (
                <Chip key={idea.name} label={idea.name} icon="add" selected={false} onPress={() => addBill(idea.name, idea.subscription)} />
              ))}
              <Chip label={t('Inny')} icon="add" selected={false} onPress={() => addBill('', false)} />
            </View>
            {draft.bills.map((bill) => (
              <Card key={bill.key} style={styles.bill}>
                <View style={styles.billTop}>
                  <TextInput
                    style={styles.billName}
                    value={bill.name}
                    onChangeText={(name) => changeBill(bill.key, { name })}
                    placeholder={t('Nazwa rachunku')}
                    placeholderTextColor={colors.textLight}
                    maxLength={60}
                    accessibilityLabel={t('Nazwa rachunku')}
                  />
                  <TouchableOpacity
                    onPress={() => change({ bills: draft.bills.filter((b) => b.key !== bill.key) })}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                    accessibilityRole="button"
                    accessibilityLabel={t('Usuń: {name}', { name: bill.name || t('Rachunek') })}
                  >
                    <Ionicons name="close" size={20} color={colors.textLight} />
                  </TouchableOpacity>
                </View>
                <View style={styles.billFields}>
                  <View style={[styles.small, { flex: 1 }]}>
                    <TextInput
                      style={[styles.smallInput, tabular]}
                      value={bill.amount}
                      onChangeText={(text) => changeBill(bill.key, { amount: sanitizeAmountInput(text) })}
                      placeholder="0"
                      placeholderTextColor={colors.textLight}
                      keyboardType="decimal-pad"
                      accessibilityLabel={t('{name}: kwota', { name: bill.name || t('Rachunek') })}
                    />
                    <Text style={styles.smallLabel}>{currencySymbol()}</Text>
                  </View>
                  <View style={styles.small}>
                    <Text style={styles.smallLabel}>{t('dzień')}</Text>
                    <TextInput
                      style={[styles.smallInput, styles.dayInput, tabular]}
                      value={bill.day}
                      onChangeText={(text) => changeBill(bill.key, { day: text.replace(/\D/g, '').slice(0, 2) })}
                      keyboardType="number-pad"
                      accessibilityLabel={t('{name}: dzień płatności', { name: bill.name || t('Rachunek') })}
                    />
                  </View>
                </View>
              </Card>
            ))}
              </>
            )}
            {draft.billsMode === 'list' && draft.bills.length > 0 ? <Text style={styles.hint}>{t('Nie pamiętasz dnia? Zostaw ten wpisany, a rachunek odejmiemy przed końcem planu.')}</Text> : null}
            {saved.length > 0 ? (
              <Text style={styles.hint}>{t('Już zapisane: {list}.', { list: saved.map((r) => `${r.name} ${rounded(r.amount)}`).join(', ') })}</Text>
            ) : null}
          </>
        ) : null}

        {draft.step === 5 ? (
          <>
            <Text style={styles.title}>{t('Czy chcesz odłożyć część pieniędzy?')}</Text>
            <View style={{ height: space.sm }} />
            <Option title={t('Na razie pomijam')} selected={draft.saving === 'skip'} onPress={() => change({ saving: 'skip' })} />
            <Option title={openEnded ? t('Własna kwota') : t('Własna kwota z każdej wypłaty')} selected={draft.saving === 'amount'} onPress={() => change({ saving: 'amount' })} />
            {draft.saving === 'amount' ? <AmountField value={draft.aside} onChange={(value) => change({ aside: value })} label={t('Własna kwota')} big autoFocus /> : null}
            <View style={{ height: draft.saving === 'amount' ? space.sm : 0 }} />
            <Option title={pay ? t('Procent wypłaty') : t('Procent obecnych pieniędzy')} selected={draft.saving === 'percent'} onPress={() => change({ saving: 'percent' })} />
            {draft.saving === 'percent' ? (
              <>
                <AmountField value={draft.percent} onChange={(value) => change({ percent: value.replace(/\D/g, '').slice(0, 3) })} label={t('Procent')} suffix="%" big />
                <Note>{t('To {amount}.', { amount: exact(Number.isFinite(aside) ? aside : 0) })}</Note>
              </>
            ) : null}

            <Label>{t('Czy coś z tych pieniędzy jest już odłożone?')}</Label>
            <Text style={[styles.hint, { marginTop: 0, marginBottom: space.sm }]}>{t('Np. poduszka albo wakacje. Nie policzymy tego jako pieniędzy do wydania.')}</Text>
            <View style={styles.chips}>
              {goalIdeas().filter((name) => ![...draft.goals, ...savedGoals].some((g) => g.name === name)).map((name) => (
                <Chip key={name} label={name} icon="add" selected={false} onPress={() => addGoal(name)} />
              ))}
              <Chip label={t('Inny cel')} icon="add" selected={false} onPress={() => addGoal('')} />
            </View>
            {draft.goals.map((goal) => (
              <Card key={goal.key} style={styles.bill}>
                <View style={styles.billTop}>
                  <TextInput
                    style={styles.billName}
                    value={goal.name}
                    onChangeText={(name) => changeGoal(goal.key, { name })}
                    placeholder={t('Nazwa celu')}
                    placeholderTextColor={colors.textLight}
                    maxLength={60}
                    accessibilityLabel={t('Nazwa celu')}
                  />
                  <TouchableOpacity
                    onPress={() => change({ goals: draft.goals.filter((g) => g.key !== goal.key) })}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                    accessibilityRole="button"
                    accessibilityLabel={t('Usuń: {name}', { name: goal.name || t('Cel') })}
                  >
                    <Ionicons name="close" size={20} color={colors.textLight} />
                  </TouchableOpacity>
                </View>
                <View style={styles.billFields}>
                  {([['amount', t('mam')], ['target', t('cel')]] as const).map(([field, label]) => (
                    <View key={field} style={[styles.small, { flex: 1 }]}>
                      <Text style={styles.smallLabel}>{label}</Text>
                      <TextInput
                        style={[styles.smallInput, { textAlign: 'right' }, tabular]}
                        value={goal[field]}
                        onChangeText={(text) => changeGoal(goal.key, { [field]: sanitizeAmountInput(text) })}
                        placeholder="0"
                        placeholderTextColor={colors.textLight}
                        keyboardType="decimal-pad"
                        accessibilityLabel={`${goal.name || t('Cel')}: ${label}`}
                      />
                    </View>
                  ))}
                </View>
              </Card>
            ))}
            {savedGoals.length > 0 ? (
              <Text style={styles.hint}>{t('Już zapisane: {list}.', { list: savedGoals.map((g) => `${g.name} ${rounded(g.current_amount)}`).join(', ') })}</Text>
            ) : null}
          </>
        ) : null}

        {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md }]}>
        <Button
          title={draft.step === 0 ? t('Zaczynamy') : draft.step === STEPS - 1 ? t('Pokaż mój plan') : draft.step === 4 && noBills ? t('Nie mam rachunków, dalej') : t('Dalej')}
          onPress={next}
          loading={saving}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

/** The answer everything before was for. Says so plainly when there is nothing left to spend. */
function Result({ plan, onDone, onEdit }: { plan: SpendingPlan; onDone: () => void; onEdit: () => void }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const [how, setHow] = useState(false);
  const short = plan.status === 'short';
  const rows = [
    { label: t('Zarezerwowane na rachunki'), value: plan.bills_total },
    { label: t('Zaplanowane oszczędności'), value: plan.reserved },
    ...(plan.goals_total ? [{ label: t('Już odłożone na cele'), value: plan.goals_total }] : []),
    { label: short ? t('Brakuje') : t('Do wykorzystania'), value: Math.abs(plan.free) },
  ];
  return (
    <View style={[styles.screen, { paddingTop: insets.top + space.xl }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>{t('Twój plan jest gotowy')}</Text>
        <Rise from={60} style={styles.hero}>
          <Text style={styles.heroText}>{short ? t('Do końca planu brakuje') : t('Możesz wydawać')}</Text>
          <CountUp value={short ? -plan.free : plan.per_day} format={short ? rounded : spendable} style={[styles.heroAmount, tabular]} adjustsFontSizeToFit numberOfLines={1} />
          <Text style={styles.heroText}>
            {short
              ? t('Możesz odłożyć mniej albo przesunąć któryś rachunek.')
              : plan.per_day < 1
              ? t('Wszystko jest już przeznaczone na rachunki i oszczędności.')
              : `${plural(plan.days_left, ['dziennie przez {n} dzień', 'dziennie przez {n} dni', 'dziennie przez {n} dni'], ['a day for {n} day', 'a day for {n} days'])}, ${untilLabel(plan)} (${planEnd(plan)})`}
          </Text>
        </Rise>
        <Card>
          <MoneyBar segments={plan.segments} />
          <View style={{ height: space.sm }} />
          {rows.map((row, i) => (
            <View key={row.label} style={[styles.sumRow, i > 0 && styles.divider]}>
              <Text style={styles.sumLabel}>{row.label}</Text>
              <Text style={[styles.sumValue, tabular]}>{rounded(row.value)}</Text>
            </View>
          ))}
        </Card>
        <Button title={t('Zobacz, jak to obliczyliśmy')} variant="secondary" onPress={() => setHow(true)} />
        <Text style={styles.hint}>{t('Każdy dodany wydatek od razu zmienia tę kwotę. To wyliczenie z Twoich danych, decyzja należy do Ciebie.')}</Text>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md }]}>
        <Button title={t('Przejdź do aplikacji')} onPress={onDone} />
        <Button title={t('Popraw dane')} variant="ghost" onPress={onEdit} style={{ marginTop: space.xs }} />
      </View>
      <Sheet visible={how} title={t('Jak obliczyliśmy tę kwotę?')} onClose={() => setHow(false)}><Calculation plan={plan} /></Sheet>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: space.sm, height: 56 },
    topButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    skip: { minWidth: 72, height: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.sm },
    skipText: { fontSize: 15, fontWeight: '600', color: colors.textSecondary },
    content: { paddingHorizontal: space.lg, paddingBottom: space.xl, paddingTop: space.md },
    title: { ...brandText, fontSize: 28, lineHeight: 34, letterSpacing: -0.6, color: colors.text, marginBottom: space.sm },
    promise: { fontSize: 36, lineHeight: 42, letterSpacing: -1, marginTop: space.xl },
    point: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md },
    pointText: { flex: 1, fontSize: 17, lineHeight: 23, fontWeight: '600', color: colors.text, marginLeft: space.md },
    text: { fontSize: 15, lineHeight: 22, color: colors.textSecondary, marginBottom: space.lg },
    box: {
      flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.lg,
      borderWidth: 1, borderColor: colors.border, paddingHorizontal: space.lg,
    },
    big: { flex: 1, minWidth: 0, fontSize: 40, fontWeight: '800', color: colors.text, paddingVertical: space.lg },
    currency: { fontSize: 22, fontWeight: '700', color: colors.textSecondary },
    known: { flexDirection: 'row', alignItems: 'center', marginTop: space.md },
    knownText: { flex: 1, fontSize: 16, fontWeight: '600', color: colors.text, marginLeft: space.md },
    days: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 },
    dayCell: { width: `${100 / 7}%`, padding: 3 },
    day: {
      height: 44, borderRadius: radius.sm, alignItems: 'center', justifyContent: 'center',
      backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border,
    },
    daySelected: { backgroundColor: colors.primary, borderColor: colors.primary },
    dayText: { fontSize: 16, fontWeight: '600', color: colors.text },
    section: { fontSize: 16, fontWeight: '700', color: colors.text, marginTop: space.lg, marginBottom: space.sm },
    change: { fontSize: 14, fontWeight: '700', color: colors.primaryText },
    chosen: { fontSize: 16, fontWeight: '700', color: colors.primaryText, marginTop: space.lg },
    chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.md },
    bill: { paddingVertical: space.md },
    billTop: { flexDirection: 'row', alignItems: 'center' },
    billName: { flex: 1, minWidth: 0, fontSize: 16, fontWeight: '700', color: colors.text, paddingVertical: 4 },
    billFields: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
    small: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surfaceAlt, borderRadius: radius.sm, paddingHorizontal: space.md },
    smallInput: { flex: 1, minWidth: 0, fontSize: 18, fontWeight: '700', color: colors.text, paddingVertical: 10 },
    smallLabel: { fontSize: 14, color: colors.textSecondary },
    dayInput: { flexGrow: 0, flexShrink: 0, flexBasis: 40, textAlign: 'right' },
    hint: { fontSize: 13, lineHeight: 19, color: colors.textSecondary, marginTop: space.sm },
    error: { fontSize: 14, lineHeight: 20, color: colors.error, marginTop: space.md },
    footer: { paddingHorizontal: space.lg, paddingTop: space.sm },
    hero: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: space.xl, marginTop: space.md, marginBottom: space.md },
    heroText: { color: colors.onPrimary, fontSize: 17, lineHeight: 24, fontWeight: '600' },
    heroAmount: { ...brandText, color: colors.onPrimary, fontSize: 64, lineHeight: 76, letterSpacing: -2 },
    sumRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space.md },
    divider: { borderTopWidth: 1, borderTopColor: colors.divider },
    sumLabel: { fontSize: 15, color: colors.textSecondary },
    sumValue: { fontSize: 16, fontWeight: '700', color: colors.text },
  });
