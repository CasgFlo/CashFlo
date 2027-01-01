import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { AppState, View, Text, StyleSheet, ScrollView, TouchableOpacity, RefreshControl, ActivityIndicator } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { format } from 'date-fns';
import { useTheme, ThemeColors } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import api from '../../utils/api';
import { Transaction, MonthlyStats, Budget, Category, MonthlyReport, RecurringPayment, CoachOverview, PlanOverview, AdvisorStep, Goal, TrialTipKey } from '../../utils/types';
import { BudgetPlan } from '../../components/BudgetPlan';
import { CoachSection } from '../../components/CoachSection';
import { PlanHero, PlanNotice, PurchaseCheck, SetupHero, planNotice } from '../../components/PlanSection';
import { brandText } from '../../components/brand';
import { Rise } from '../../components/motion';
import { StepRow } from '../../components/Advisor';
import { advisorUrl, planUrl } from '../../utils/plan';
import { trialDaysLeft, trialLeftLabel } from '../../utils/pro';
import { proRoute } from '../../utils/events';
import { TrialTip, useTrial } from '../../components/Trial';
import { MoneyMap } from '../../components/MoneyMap';
import { GoalsCard } from '../../components/GoalsCard';
import { ReminderPrompt } from '../../components/ReminderPrompt';
import { hasEntryToday, planReminders, reminderPromptDue } from '../../utils/reminders';
import { budgetTone } from '../../utils/budget';
import { capitalizeFirst, formatCurrency, formatDayLabel, formatDueDate, parseServerDate } from '../../utils/format';
import { makeCategoryLookup } from '../../utils/categories';
import { Card, SectionHeader, ProgressBar, TransactionRow, EmptyState, Button, LetterBubble, tabular, space, radius } from '../../components/ui';
import { t, dateLocale, maskAmounts, plural } from '../../utils/i18n';

// The summary of last month is offered on the home screen during the first days of a new month
const SUMMARY_DAYS = 10;

// The cards rise once per app start, not every time the tab is opened
let introPlayed = false;
// The end of the free days is said once; the server remembers it, this covers the time until it answers
let trialEndShown = false;
// How often the home screen asks whether Pro is still on
const USER_REFRESH_MS = 10 * 60000;

export default function DashboardScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { user, refreshUser } = useAuth();
  const { amountsHidden, setAmountsHidden } = usePreferences();
  const insets = useSafeAreaInsets();
  const [loading, setLoading] = useState(true);
  const [slow, setSlow] = useState(false);
  const intro = useRef(!introPlayed).current;
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [stats, setStats] = useState<MonthlyStats | null>(null);
  const [recentTransactions, setRecentTransactions] = useState<Transaction[]>([]);
  const [budget, setBudget] = useState<Budget | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [lastMonth, setLastMonth] = useState<MonthlyReport | null>(null);
  const [upcoming, setUpcoming] = useState<RecurringPayment[]>([]);
  const [coach, setCoach] = useState<CoachOverview | null>(null);
  const [plan, setPlan] = useState<PlanOverview | null>(null);
  const trial = useTrial();
  const [closedTips, setClosedTips] = useState<string[]>([]);
  const [checkOpened, setCheckOpened] = useState(0);
  const userChecked = useRef(Date.now());
  const [askReminder, setAskReminder] = useState(false);
  const [goals, setGoals] = useState<Goal[] | null>(null); // null until known
  const [step, setStep] = useState<AdvisorStep | null>(null);

  const styles = createStyles(colors);
  const lookup = useMemo(() => makeCategoryLookup(categories), [categories]);

  // A spinner only when loading takes noticeably long
  useEffect(() => {
    if (!loading) {
      introPlayed = true;
      return;
    }
    const timer = setTimeout(() => setSlow(true), 700);
    return () => clearTimeout(timer);
  }, [loading]);

  // The free days with Pro are over: what was done and what comes next, shown once
  const showTrialEnd = !!user?.trial_ended && !user.trial_summary_seen;
  useEffect(() => {
    if (!showTrialEnd || trialEndShown) return;
    trialEndShown = true;
    router.push('/pro/trial');
  }, [showTrialEnd]);

  // Refresh data when screen comes into focus
  useFocusEffect(
    useCallback(() => {
      loadDashboardData();
      // Pro can begin or end while the app is open
      if (Date.now() - userChecked.current > USER_REFRESH_MS) {
        userChecked.current = Date.now();
        refreshUser();
      }
      let day = format(new Date(), 'yyyy-MM-dd');
      const refreshDay = () => {
        const current = format(new Date(), 'yyyy-MM-dd');
        if (current !== day) {
          day = current;
          setBudget(null);
          refreshUser();
          loadDashboardData();
        }
      };
      const timer = setInterval(refreshDay, 60000);
      const listener = AppState.addEventListener('change', state => {
        if (state === 'active') refreshDay();
      });
      return () => {
        clearInterval(timer);
        listener.remove();
      };
    }, [])
  );

  const loadDashboardData = async () => {
    try {
      const [statsRes, transactionsRes, categoriesRes] = await Promise.all([
        api.get('/transactions/stats/monthly'),
        api.get('/transactions?limit=3'),
        api.get('/categories'),
      ]);
      setStats(statsRes.data);
      setRecentTransactions(transactionsRes.data);
      setCategories(categoriesRes.data);
      setLoadError(false);

      try {
        const budgetRes = await api.get('/budget');
        setBudget(budgetRes.data);
      } catch {
        setBudget(null); // budget not set yet
      }

      // Extras: never block the home screen
      const today = new Date();
      const prev = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      const [recurringRes, reportRes, coachRes, planRes, advisorRes, goalsRes] = await Promise.allSettled([
        api.get('/recurring'),
        today.getDate() <= SUMMARY_DAYS
          ? api.get(`/reports/monthly?year=${prev.getFullYear()}&month=${prev.getMonth() + 1}`)
          : Promise.resolve(null),
        api.get('/coach'),
        api.get(planUrl()),
        api.get(advisorUrl()),
        api.get('/goals'),
      ]);
      if (goalsRes.status === 'fulfilled') setGoals(goalsRes.value.data);
      setStep(advisorRes.status === 'fulfilled' ? advisorRes.value.data.steps[0] ?? null : null);
      setPlan(planRes.status === 'fulfilled' ? planRes.value.data : null);
      setCoach(coachRes.status === 'fulfilled' ? coachRes.value.data : null);
      if (recurringRes.status === 'fulfilled') {
        planReminders(recurringRes.value.data.items, hasEntryToday(transactionsRes.data));
        setAskReminder(await reminderPromptDue(transactionsRes.data));
        const weekAhead = Date.now() + 7 * 86400000;
        setUpcoming(
          (recurringRes.value.data.items as RecurringPayment[])
            .filter((r) => r.active && r.type === 'expense' && parseServerDate(r.next_date).getTime() <= weekAhead)
            .slice(0, 3)
        );
      }
      if (reportRes.status === 'fulfilled' && reportRes.value) {
        const report: MonthlyReport = reportRes.value.data;
        setLastMonth(report.has_data ? report : null);
      } else {
        setLastMonth(null);
      }
    } catch (error) {
      console.error('Error loading dashboard:', error);
      setLoadError(true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const onRefresh = () => {
    setRefreshing(true);
    loadDashboardData();
  };

  const trialLeft = trialDaysLeft(user);
  const greeting = (
    <View style={styles.greetingRow}>
      <View style={{ flex: 1 }}>
        <Text style={styles.date}>{capitalizeFirst(format(new Date(), 'EEEE, d MMMM', { locale: dateLocale() }))}</Text>
        <Text style={styles.greeting} numberOfLines={1}>
          {user?.name ? t('Cześć, {name}', { name: user.name.split(' ')[0] }) : t('Cześć!')}
        </Text>
      </View>
      <TouchableOpacity
        style={styles.eye}
        onPress={() => setAmountsHidden(!amountsHidden)}
        accessibilityRole="button"
        accessibilityLabel={amountsHidden ? t('Pokaż kwoty') : t('Ukryj kwoty')}
      >
        <Ionicons name={amountsHidden ? 'eye-off-outline' : 'eye-outline'} size={22} color={colors.textSecondary} />
      </TouchableOpacity>
      {user?.is_pro ? (
        <TouchableOpacity
          style={styles.proPill}
          onPress={() => router.push(proRoute('home'))}
          disabled={trialLeft === null}
          hitSlop={{ top: 10, bottom: 10, left: 4, right: 10 }}
          accessibilityLabel={trialLeft !== null ? trialLeftLabel(trialLeft) : 'Cashflo Pro'}
        >
          <Ionicons name="star" size={12} color={colors.onAccent} />
          <Text style={styles.proPillText}>
            {trialLeft !== null ? plural(trialLeft, ['PRO · {n} dzień', 'PRO · {n} dni', 'PRO · {n} dni'], ['PRO · {n} day', 'PRO · {n} days']) : 'PRO'}
          </Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );

  if (loading) {
    return (
      <View style={styles.screen}>
        <View style={[styles.content, { paddingTop: insets.top + space.md }]}>{greeting}</View>
        {slow ? <ActivityIndicator size="large" color={colors.primaryText} style={{ marginTop: space.xxl }} /> : null}
      </View>
    );
  }

  const income = stats?.total_income || 0;
  const expenses = stats?.total_expenses || 0;

  // Categories close to their limit (Pro)
  const categoryWarnings =
    budget?.category_limits_active && budget.category_spending
      ? Object.entries(budget.category_limits || {})
          .map(([name, limit]) => ({ name, share: limit > 0 ? (budget.category_spending?.[name] || 0) / limit : 0 }))
          .filter((c) => c.share >= 0.8)
          .sort((a, b) => b.share - a.share)
          .slice(0, 2)
      : [];

  const budgetUsed = budget && budget.monthly_limit > 0 ? budget.current_month_spending / budget.monthly_limit : 0;
  const budgetLeft = budget ? budget.monthly_limit - budget.current_month_spending : 0;
  const budgetColor = budgetTone(budgetUsed, colors);

  // One thing to know or do, the most pressing first. The rest waits in Asystent and Analizy.
  const notice = plan?.plan ? planNotice(plan.plan) : null;
  const pressing = notice === 'runs_out' || notice === 'over_budget' || notice === 'stale';
  const trialTip = trial?.active && trial.tip && !closedTips.includes(trial.tip) ? trial.tip : null;
  const tip: 'trial' | 'reminder' | 'plan' | 'summary' | 'question' | 'advisor' | null =
    pressing ? 'plan'
    : askReminder ? 'reminder'
    : trialTip === 'ending' ? 'trial'
    : lastMonth ? 'summary'
    : trialTip ? 'trial'
    : coach?.questions.length ? 'question'
    : step ? 'advisor'
    : notice ? 'plan'
    : null;
  const openTip = (key: TrialTipKey) => {
    if (key === 'purchase') setCheckOpened((n) => n + 1);
    else router.push(({ ask: '/ask', import: '/import', recurring: '/recurring', goal: '/goal/add', ending: '/pro/trial' } as const)[key]);
  };
  const closeTip = (key: TrialTipKey) => {
    setClosedTips((current) => [...current, key]);
    api.post('/advisor/dismiss', { key: `trial:${key}` }).catch(() => {});
  };
  const billsLeft = plan?.plan?.budget?.bills ?? 0;

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space.md }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.primary} colors={[colors.primary]} />}
      >
        {greeting}

        {loadError || !plan ? (
          <Card style={styles.errorCard}>
            <Ionicons name="cloud-offline-outline" size={20} color={colors.error} />
            <Text style={styles.errorText}>{t('Nie udało się pobrać danych. Przeciągnij w dół, aby spróbować ponownie.')}</Text>
          </Card>
        ) : null}

        {/* How much can be spent today; the all-time balance until that is set up */}
        <Rise order={0} enabled={intro}>
        {plan?.plan ? (
          <PlanHero plan={plan.plan} countUp={intro} />
        ) : !plan ? null : (
          <SetupHero entries={income > 0 || expenses > 0 ? { balance: income - expenses, income, expenses } : null} />
        )}
        </Rise>

        <Rise order={1} enabled={intro}>
        {tip === 'trial' && trialTip ? (
          <TrialTip tip={trialTip} daysLeft={trial?.days_left ?? 1} onPress={() => openTip(trialTip)} onClose={() => closeTip(trialTip)} />
        ) : null}
        {tip === 'reminder' ? <ReminderPrompt onDone={() => setAskReminder(false)} /> : null}
        {tip === 'plan' && plan?.plan ? <PlanNotice plan={plan.plan} /> : null}
        {tip === 'question' ? <CoachSection coach={coach} onChange={setCoach} questionOnly /> : null}
        {tip === 'advisor' && step ? (
          <Card style={styles.advisor}>
            <StepRow step={step} onChange={loadDashboardData} from={t('Asystent')} />
          </Card>
        ) : null}
        {/* Last month's summary, in the first days of a new month */}
        {tip === 'summary' && lastMonth ? (
          <TouchableOpacity
            activeOpacity={0.8}
            onPress={() => router.push({ pathname: '/report', params: { year: String(lastMonth.year), month: String(lastMonth.month) } })}
          >
            <Card style={styles.summaryCard}>
              <View style={styles.summaryIcon}>
                <Ionicons name="document-text" size={20} color={colors.onAccent} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.promptTitle}>{t('Podsumowanie {month} jest gotowe', { month: lastMonth.month_genitive })}</Text>
                <Text style={styles.muted} numberOfLines={2}>
                  {maskAmounts(lastMonth.insights[0]?.text ?? '') || t('Zobacz, na co poszły pieniądze i co się zmieniło.')}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textLight} />
            </Card>
          </TouchableOpacity>
        ) : null}

        </Rise>

        {plan?.plan ? <MoneyMap plan={plan.plan} undecided={!!goals?.some((g) => g.on_account == null && g.current_amount > 0)} /> : null}

        {/* Budget */}
        <Rise order={2} enabled={intro}>
        {budget && budget.monthly_limit > 0 ? (
          <TouchableOpacity activeOpacity={0.8} onPress={() => router.push('/budget/settings')}>
            <Card>
              <View style={styles.rowBetween}>
                <Text style={styles.cardLabel}>{t('Budżet na ten miesiąc')}</Text>
                <Ionicons name="chevron-forward" size={18} color={colors.textLight} />
              </View>
              <Text style={[styles.budgetLeft, tabular, { color: budgetLeft < 0 ? colors.error : colors.text }]}>
                {budgetLeft < 0 ? t('Przekroczony o {amount}', { amount: formatCurrency(-budgetLeft) }) : t('Zostało {amount}', { amount: formatCurrency(budgetLeft) })}
              </Text>
              <ProgressBar value={budgetUsed} color={budgetColor} />
              <Text style={[styles.muted, tabular, { marginTop: space.sm }]}>
                {t('Wydano {spent} z {limit}', { spent: formatCurrency(budget.current_month_spending), limit: formatCurrency(budget.monthly_limit) })}
              </Text>
              {billsLeft > 0 && budgetLeft > 0 ? (
                <Text style={[styles.muted, tabular]}>{t('W tym {amount} na rachunki do końca miesiąca', { amount: formatCurrency(billsLeft) })}</Text>
              ) : null}
              {categoryWarnings.map((c) => (
                <View key={c.name} style={styles.warningRow}>
                  <Ionicons name="alert-circle" size={16} color={c.share >= 1 ? colors.error : colors.warning} />
                  <Text style={styles.warningText} numberOfLines={1}>
                    {c.name}: {c.share >= 1 ? t('limit przekroczony') : t('{pct}% limitu', { pct: Math.round(c.share * 100) })}
                  </Text>
                </View>
              ))}
            </Card>
          </TouchableOpacity>
        ) : null}

        {!loadError && !refreshing && user?.is_pro && !plan?.plan && budget?.plan && <BudgetPlan key={budget.plan.as_of} plan={budget.plan} />}
        {plan?.plan ? <PurchaseCheck key={checkOpened} plan={plan.plan} isPro={!!user?.is_pro} startOpen={checkOpened > 0} /> : null}
        </Rise>

        {/* Recurring payments due soon */}
        <Rise order={3} enabled={intro}>
        {upcoming.length > 0 ? (
          <TouchableOpacity activeOpacity={0.8} onPress={() => router.push('/recurring')}>
            <Card>
              <View style={styles.rowBetween}>
                <Text style={styles.cardLabel}>{t('Najbliższe płatności')}</Text>
                <Ionicons name="chevron-forward" size={18} color={colors.textLight} />
              </View>
              {upcoming.map((r) => (
                <View key={r.id} style={styles.upcomingRow}>
                  <LetterBubble name={r.name} size={32} />
                  <Text style={styles.upcomingName} numberOfLines={1}>{r.name}</Text>
                  <Text style={styles.upcomingWhen}>{formatDueDate(parseServerDate(r.next_date))}</Text>
                  <Text style={[styles.upcomingAmount, tabular]}>{formatCurrency(r.amount)}</Text>
                </View>
              ))}
            </Card>
          </TouchableOpacity>
        ) : null}

        </Rise>

        {/* Goals already shown with the money above aren't repeated */}
        {stats && goals && !(plan?.plan && goals.length > 0 && goals.every((g) => plan.plan?.goals.some((m) => m.id === g.id))) ? <Rise order={3} enabled={intro}><GoalsCard goals={goals} from="home" /></Rise> : null}

        {/* Recent transactions; without a connection nobody is told they have none */}
        {stats ? <Rise order={4} enabled={intro}>
        <SectionHeader
          title={t('Ostatnie transakcje')}
          actionLabel={recentTransactions.length > 0 ? t('Wszystkie') : undefined}
          onAction={() => router.push('/(tabs)/transactions')}
        />
        {recentTransactions.length === 0 ? (
          <>
            <EmptyState
              icon="receipt-outline"
              title={t('Nie masz jeszcze transakcji')}
              text={t('Dodaj pierwszy wydatek albo wgraj historię z banku lub Excela. Zobaczysz od razu, gdzie idą pieniądze.')}
            />
            <Button
              title={t('Importuj z banku lub Excela')}
              icon="cloud-upload-outline"
              variant="secondary"
              onPress={() => router.push('/import')}
              style={{ marginTop: space.sm }}
            />
          </>
        ) : (
          <Card style={styles.listCard}>
            {recentTransactions.map((tx, index) => (
              <View key={tx.id}>
                {index > 0 ? <View style={styles.separator} /> : null}
                <TransactionRow
                  transaction={tx}
                  category={lookup(tx.category, tx.type)}
                  showDate
                  dateLabel={formatDayLabel(parseServerDate(tx.date))}
                  onPress={() => router.push({ pathname: '/transaction/add', params: { id: tx.id } })}
                />
              </View>
            ))}
          </Card>
        )}
        </Rise> : null}
      </ScrollView>

      <Button icon="add" title={t('Dodaj transakcję')} onPress={() => router.push('/transaction/add')}
        style={{ marginHorizontal: space.lg, marginVertical: space.sm }} />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: space.lg, paddingBottom: space.lg },
    greetingRow: { flexDirection: 'row', alignItems: 'center', marginBottom: space.lg },
    date: { fontSize: 13, color: colors.textSecondary },
    greeting: { ...brandText, fontSize: 28, color: colors.text, letterSpacing: -0.7, marginTop: 2 },
    proPill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.accent,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: radius.pill,
    },
    proPillText: { fontSize: 11, fontWeight: '800', color: colors.onAccent, marginLeft: 4, letterSpacing: 0.5 },
    errorCard: { flexDirection: 'row', alignItems: 'center', borderColor: colors.error + '55' },
    errorText: { flex: 1, marginLeft: space.sm, color: colors.text, fontSize: 14 },
    rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    cardLabel: { fontSize: 15, fontWeight: '700', color: colors.text },
    link: { fontSize: 14, fontWeight: '600', color: colors.primaryText },
    muted: { fontSize: 13, color: colors.textSecondary },
    budgetLeft: { fontSize: 22, fontWeight: '800', marginTop: space.sm, marginBottom: space.md },
    promptTitle: { fontSize: 15, fontWeight: '700', color: colors.text, marginBottom: 2 },
    advisor: { paddingVertical: space.xs },
    eye: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: space.xs },
    summaryCard: { flexDirection: 'row', alignItems: 'center', borderColor: colors.accent },
    summaryIcon: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: space.md,
    },
    warningRow: { flexDirection: 'row', alignItems: 'center', marginTop: space.sm },
    warningText: { flex: 1, fontSize: 13, fontWeight: '600', color: colors.text, marginLeft: 6 },
    upcomingRow: { flexDirection: 'row', alignItems: 'center', paddingTop: space.md },
    upcomingName: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text, marginLeft: space.sm },
    upcomingWhen: { fontSize: 13, color: colors.textSecondary, marginHorizontal: space.sm },
    upcomingAmount: { fontSize: 14, fontWeight: '700', color: colors.text },
    listCard: { paddingVertical: space.xs },
    separator: { height: 1, backgroundColor: colors.divider, marginLeft: 54 },
  });
