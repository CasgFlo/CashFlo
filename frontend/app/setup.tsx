import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ThemeColors, useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { brandText } from '../components/brand';
import { CountUp, Rise } from '../components/motion';
import { Button, Card, Chip, ProgressBar, radius, SegmentedControl, space, tabular } from '../components/ui';
import api from '../utils/api';
import { track } from '../utils/events';
import { planUrl } from '../utils/plan';
import { Category, PlanOverview, RecurringPayment, SpendingPlan } from '../utils/types';
import { amountToInput, apiErrorMessage, formatCurrency, formatShortDate, isProLimitError, parseAmount, parseDay, sanitizeAmountInput } from '../utils/format';
import { clearDraft, DraftBill, emptyDraft, isoDay, loadDraft, nextDate, safeBillDay, saveDraft, SetupDraft } from '../utils/setup';
import { currencySymbol, plural, t } from '../utils/i18n';

const STEPS = 4;
const MAX_BILLS = 12;
const toInput = (value: number) => amountToInput(value).replace(/[.,]00$/, '');
const rounded = (value: number) => formatCurrency(Math.round(value), { hideZeroDecimals: true });
const spendable = (value: number) => formatCurrency(value >= 10 ? Math.floor(value) : value, { hideZeroDecimals: true });

const billIdeas = () => [
  { name: t('Czynsz'), subscription: false },
  { name: t('Prąd i gaz'), subscription: false },
  { name: t('Internet'), subscription: false },
  { name: t('Telefon'), subscription: false },
  { name: t('Rata kredytu'), subscription: false },
  { name: t('Subskrypcja'), subscription: true },
];

/** Three or four questions after signing up, ending with the amount that can be spent each day. */
export default function SetupScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { user } = useAuth();
  const styles = createStyles(colors);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState<SetupDraft>(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<PlanOverview | null>(null);
  const [saved, setSaved] = useState<RecurringPayment[]>([]); // bills already in the app
  const [categories, setCategories] = useState<Category[]>([]);
  const [result, setResult] = useState<SpendingPlan | null>(null);
  const scroll = useRef<ScrollView>(null);
  const userId = user?.id ?? '';

  const change = (patch: Partial<SetupDraft>) => {
    setError(null);
    setDraft((current) => ({ ...current, ...patch }));
  };

  const load = useCallback(async () => {
    const [kept, plan, recurring, cats] = await Promise.all([
      loadDraft(userId),
      api.get(planUrl()).then((r) => r.data as PlanOverview).catch(() => null),
      api.get('/recurring').then((r) => r.data.items as RecurringPayment[]).catch(() => []),
      api.get('/categories').then((r) => r.data as Category[]).catch(() => []),
    ]);
    setOverview(plan);
    setSaved(recurring.filter((r) => r.active && r.type === 'expense'));
    setCategories(cats);
    const known: SetupDraft = plan?.plan
      ? { ...emptyDraft, balance: toInput(Math.abs(plan.plan.current)), overdrawn: plan.plan.current < 0, payday: plan.settings.payday_day, aside: plan.settings.set_aside ? toInput(plan.settings.set_aside) : '' }
      : emptyDraft;
    setDraft(kept ?? known);
    setLoading(false);
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    load();
    track('onboarding_started');
  }, [userId, load]);

  // Whatever was typed survives closing the app
  useEffect(() => {
    if (!loading && !result && userId) saveDraft(userId, draft);
  }, [draft, loading, result, userId]);

  const incomeName = overview?.settings.payday_from ?? null;
  const payday = useMemo(() => {
    if (incomeName && overview?.settings.payday) return parseDay(overview.settings.payday);
    return draft.payday ? nextDate(draft.payday, false) : null;
  }, [incomeName, overview, draft.payday]);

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
    if (!payday || draft.bills.length >= MAX_BILLS) return;
    const bill: DraftBill = { key: `${Date.now()}${draft.bills.length}`, name, amount: '', day: String(safeBillDay(payday)), subscription };
    change({ bills: [...draft.bills, bill] });
  };
  const changeBill = (key: string, patch: Partial<DraftBill>) => change({ bills: draft.bills.map((b) => (b.key === key ? { ...b, ...patch } : b)) });

  const problem = (): string | null => {
    if (draft.step === 0) return Number.isFinite(parseAmount(draft.balance)) ? null : t('Wpisz kwotę, np. 1500. Jeśli nie masz nic, wpisz 0.');
    if (draft.step === 1) return payday ? null : t('Wybierz dzień wypłaty.');
    if (draft.step === 2) {
      for (const b of draft.bills) {
        const day = Number(b.day);
        if (!b.name.trim()) return t('Nazwij każdy rachunek albo go usuń.');
        if (!(parseAmount(b.amount) > 0)) return t('{name}: wpisz kwotę albo usuń ten rachunek.', { name: b.name });
        if (!(day >= 1 && day <= 31)) return t('{name}: podaj dzień od 1 do 31.', { name: b.name });
      }
      return null;
    }
    return !draft.aside.trim() || Number.isFinite(parseAmount(draft.aside)) ? null : t('Sprawdź kwotę, którą chcesz odkładać.');
  };

  const next = () => {
    const wrong = problem();
    if (wrong) {
      setError(wrong);
      return;
    }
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
    let bills = draft.bills;
    try {
      const balance = parseAmount(draft.balance);
      // The balance first and the bills after it: one due today is then taken off, not assumed to be paid
      await api.put(planUrl(), {
        balance: draft.overdrawn ? -balance : balance,
        set_aside: draft.aside.trim() ? parseAmount(draft.aside) : 0,
        payday: incomeName || !payday ? null : isoDay(payday),
      });
      for (const bill of draft.bills) {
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
      const plan = ((await api.get(planUrl())).data as PlanOverview).plan;
      if (!plan) throw new Error('no plan');
      await clearDraft();
      setResult(plan);
      track('onboarding_completed');
    } catch (e) {
      setError(
        isProLimitError(e)
          ? t('W planie darmowym zapiszesz 3 stałe płatności. Usuń pozostałe z listy i spróbuj ponownie.')
          : apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.'))
      );
      if (isProLimitError(e)) setDraft((current) => ({ ...current, step: 2 }));
    } finally {
      setDraft((current) => ({ ...current, bills }));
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

  const input = (value: string, onChange: (text: string) => void, label: string, autoFocus = false) => (
    <View style={styles.box}>
      <TextInput
        style={[styles.big, tabular]}
        value={value}
        onChangeText={(text) => onChange(sanitizeAmountInput(text))}
        placeholder="0"
        placeholderTextColor={colors.textLight}
        keyboardType="decimal-pad"
        accessibilityLabel={label}
        autoFocus={autoFocus}
      />
      <Text style={styles.currency}>{currencySymbol()}</Text>
    </View>
  );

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
            <Text style={styles.title}>{t('Ile masz teraz do dyspozycji?')}</Text>
            <Text style={styles.text}>{t('Wpisz stan konta z aplikacji banku. To punkt startu, a nie przychód.')}</Text>
            {input(draft.balance, (balance) => change({ balance }), t('Ile masz teraz do dyspozycji?'), true)}
            <View style={{ marginTop: space.md }}>
              <SegmentedControl<'plus' | 'minus'>
                value={draft.overdrawn ? 'minus' : 'plus'}
                onChange={(value) => change({ overdrawn: value === 'minus' })}
                options={[{ value: 'plus', label: t('Na plusie') }, { value: 'minus', label: t('Na minusie') }]}
              />
            </View>
          </>
        ) : null}

        {draft.step === 1 ? (
          <>
            <Text style={styles.title}>{t('Kiedy dostaniesz następną wypłatę?')}</Text>
            {incomeName && payday ? (
              <Card style={styles.known}>
                <Ionicons name="checkmark-circle" size={22} color={colors.income} />
                <Text style={styles.knownText}>{`${incomeName}, ${formatShortDate(payday)}`}</Text>
              </Card>
            ) : (
              <>
                <Text style={styles.text}>{t('Wybierz dzień miesiąca. Nie masz stałej wypłaty? Wybierz 1, a policzymy do końca miesiąca.')}</Text>
                <View style={styles.days}>
                  {Array.from({ length: 31 }, (_, i) => i + 1).map((day) => {
                    const selected = draft.payday === day;
                    return (
                      <View key={day} style={styles.dayCell}>
                        <TouchableOpacity
                          style={[styles.day, selected && styles.daySelected]}
                          onPress={() => change({ payday: day })}
                          accessibilityRole="button"
                          accessibilityState={{ selected }}
                          accessibilityLabel={t('Dzień {n}', { n: day })}
                        >
                          <Text style={[styles.dayText, tabular, selected && { color: colors.onPrimary }]}>{day}</Text>
                        </TouchableOpacity>
                      </View>
                    );
                  })}
                </View>
                {payday ? <Text style={styles.chosen}>{t('Najbliższa wypłata: {date}', { date: formatShortDate(payday) })}</Text> : null}
              </>
            )}
          </>
        ) : null}

        {draft.step === 2 ? (
          <>
            <Text style={styles.title}>{t('Jakie rachunki masz jeszcze do zapłacenia?')}</Text>
            <Text style={styles.text}>{t('Dotknij, aby dodać. Zapamiętamy je na kolejne miesiące.')}</Text>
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
            {draft.bills.length > 0 ? <Text style={styles.hint}>{t('Nie pamiętasz dnia? Zostaw ten wpisany, a rachunek odejmiemy przed wypłatą.')}</Text> : null}
            {saved.length > 0 ? (
              <Text style={styles.hint}>{t('Już zapisane: {list}.', { list: saved.map((r) => `${r.name} ${rounded(r.amount)}`).join(', ') })}</Text>
            ) : null}
          </>
        ) : null}

        {draft.step === 3 ? (
          <>
            <Text style={styles.title}>{t('Ile chcesz odłożyć?')}</Text>
            <Text style={styles.text}>{t('Z każdej wypłaty. Możesz zostawić puste i wrócić do tego później.')}</Text>
            {input(draft.aside, (aside) => change({ aside }), t('Ile chcesz odłożyć?'))}
          </>
        ) : null}

        {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md }]}>
        <Button
          title={draft.step === STEPS - 1 ? t('Pokaż mój plan') : draft.step === 2 && draft.bills.length === 0 ? t('Nie mam rachunków, dalej') : t('Dalej')}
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
  const date = formatShortDate(parseDay(plan.payday));
  const short = plan.status === 'short';
  const nothing = !short && plan.per_day < 1;
  const rows = [
    { label: t('Stan konta'), value: rounded(plan.current) },
    { label: t('Rachunki do wypłaty'), value: plan.bills_total ? `−${rounded(plan.bills_total)}` : rounded(0) },
    { label: t('Odkładasz'), value: plan.reserved ? `−${rounded(plan.reserved)}` : rounded(0) },
  ];
  return (
    <View style={[styles.screen, { paddingTop: insets.top + space.xl }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>{t('Twój plan jest gotowy')}</Text>
        <Rise from={60} style={styles.hero}>
          <Text style={styles.heroText}>
            {short ? t('Do wypłaty brakuje') : plan.days_left === 1 ? t('Możesz dziś wydać') : t('Możesz wydawać około')}
          </Text>
          <CountUp value={short ? -plan.free : plan.per_day} format={short ? rounded : spendable} style={[styles.heroAmount, tabular]} adjustsFontSizeToFit numberOfLines={1} />
          <Text style={styles.heroText}>
            {short
              ? t('Wypłata {date}. Możesz odłożyć mniej albo przesunąć któryś rachunek.', { date })
              : nothing
              ? t('Wszystko jest już przeznaczone na rachunki i oszczędności. Wypłata {date}.', { date })
              : plan.days_left === 1
              ? t('Jutro wypłata.')
              : plural(plan.days_left, ['dziennie przez najbliższy {n} dzień', 'dziennie przez najbliższe {n} dni', 'dziennie przez najbliższe {n} dni'], ['a day for the next {n} day', 'a day for the next {n} days'])}
          </Text>
        </Rise>
        <Card>
          {rows.map((row, i) => (
            <View key={row.label} style={[styles.sumRow, i > 0 && styles.divider]}>
              <Text style={styles.sumLabel}>{row.label}</Text>
              <Text style={[styles.sumValue, tabular]}>{row.value}</Text>
            </View>
          ))}
          <View style={[styles.sumRow, styles.divider]}>
            <Text style={[styles.sumLabel, { color: colors.text, fontWeight: '700' }]}>{short ? t('Brakuje') : t('Zostaje na życie')}</Text>
            <Text style={[styles.sumValue, tabular, { fontSize: 18 }]}>{rounded(Math.abs(plan.free))}</Text>
          </View>
        </Card>
        <Text style={styles.hint}>{t('Każdy dodany wydatek od razu zmienia tę kwotę. To wyliczenie z Twoich danych, decyzja należy do Ciebie.')}</Text>
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md }]}>
        <Button title={t('Przejdź do aplikacji')} onPress={onDone} />
        <Button title={t('Popraw dane')} variant="ghost" onPress={onEdit} style={{ marginTop: space.xs }} />
      </View>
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
