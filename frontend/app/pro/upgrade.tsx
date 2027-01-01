import React, { useEffect, useRef, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, ThemeColors } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { brandText } from '../../components/brand';
import { ScreenHeader, Card, Button, space, radius } from '../../components/ui';
import { loadWebPlans, planName, ProPlan, WebPlan, startCheckout, openSubscriptionPortal, STRIPE_PURCHASES_ENABLED } from '../../utils/payments';
import {
  STORE_PURCHASES_ENABLED,
  StorePlan,
  loadStorePlans,
  buyStorePlan,
  restoreStorePurchases,
  openStoreSubscriptions,
  purchaseErrorMessage,
} from '../../utils/purchases';
import { apiErrorMessage } from '../../utils/format';
import { proFeatures, betaProUntilLabel, trialDaysLeft, trialLeftLabel } from '../../utils/pro';
import { showMessage } from '../../utils/confirm';
import { ProSource, track } from '../../utils/events';
import { TrialUseList, trialUseLines, useTrial } from '../../components/Trial';
import { getLanguage, t } from '../../utils/i18n';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** A plan as shown on the screen, from the store (phone) or from Stripe (web). */
interface PlanOption {
  id: string;
  name: string;
  price: string;
  period: string;
  note?: string | null;
  badge?: string | null;
  trial?: string | null;
  store?: StorePlan;
}

// The three things people get that the free plan doesn't have; the rest is in the table
const highlights = (): { icon: IconName; text: string }[] => [
  { icon: 'cart-outline', text: t('Przed zakupem widzisz, ile zostanie Ci na każdy dzień do wypłaty.') },
  { icon: 'chatbubble-ellipses-outline', text: t('Pytasz Asystenta bez limitu i dostajesz wszystkie kolejne kroki.') },
  { icon: 'cloud-upload-outline', text: t('Wgrywasz wyciągi z banku bez limitu, a duplikaty wykrywamy za Ciebie.') },
];

const savedPercent = (month?: number, year?: number) =>
  month && year && month > 0 && year > 0 ? Math.floor(100 * (1 - year / (month * 12))) : 0;

const inCurrency = (amount: number, currency: string) =>
  new Intl.NumberFormat(getLanguage() === 'pl' ? 'pl-PL' : 'en-GB', { style: 'currency', currency }).format(amount);

function webOptions(plans: WebPlan[]): PlanOption[] {
  const find = (id: string) => plans.find((p) => p.id === id);
  const month = find('monthly'), year = find('yearly');
  const discount = month && year && month.currency === year.currency ? savedPercent(month.amount, year.amount) : 0;
  return [month, year].filter((p): p is WebPlan => !!p).map((p) => ({
    id: p.id,
    name: p.id === 'yearly' ? t('Roczny') : t('Miesięczny'),
    price: inCurrency(p.amount, p.currency),
    period: p.id === 'yearly' ? t('na rok') : t('na miesiąc'),
    note: p.id === 'yearly' ? t('tylko {amount} miesięcznie', { amount: inCurrency(p.amount / 12, p.currency) }) : t('Anulujesz w każdej chwili'),
    badge: p.id === 'yearly' && discount > 0 ? t('−{n}%', { n: discount }) : null,
  }));
}

function storeOptions(plans: StorePlan[]): PlanOption[] {
  const month = plans.find(p => p.id === 'monthly')?.pkg.product;
  const year = plans.find(p => p.id === 'yearly')?.pkg.product;
  const discount = month && year && month.currencyCode === year.currencyCode ? savedPercent(month.price, year.price) : 0;
  return [...plans].sort((a, b) => Number(a.id === 'yearly') - Number(b.id === 'yearly')).map((p) => ({
    id: p.id,
    name: p.id === 'yearly' ? t('Roczny') : t('Miesięczny'),
    price: p.price,
    period: p.id === 'yearly' ? t('na rok') : t('na miesiąc'),
    note: p.id === 'yearly' && p.perMonth ? t('tylko {amount} miesięcznie', { amount: p.perMonth }) : t('Anulujesz w każdej chwili'),
    badge: p.id === 'yearly' && discount > 0 ? t('−{n}%', { n: discount }) : null,
    trial: p.trial,
    store: p,
  }));
}

export default function ProUpgradeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { user, refreshUser } = useAuth();
  const [plans, setPlans] = useState<PlanOption[]>([]);
  const [plansLoading, setPlansLoading] = useState(STORE_PURCHASES_ENABLED || STRIPE_PURCHASES_ENABLED);
  const [selectedId, setSelectedId] = useState<string>('monthly');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const styles = createStyles(colors);
  // During the free days the plans are already for sale
  const trialLeft = trialDaysLeft(user);
  const hasPro = !!user?.is_pro && trialLeft === null;
  const ended = !!user?.trial_ended;
  const trial = useTrial();
  const { from } = useLocalSearchParams<{ from?: ProSource }>();
  // Coming from the summary, people have just read it
  const used = trial && from !== 'trial' && trialUseLines(trial.used).length > 0 ? trial.used : null;
  const viewed = useRef(false);
  const canBuy = STORE_PURCHASES_ENABLED || STRIPE_PURCHASES_ENABLED;
  const plan = plans.find((p) => p.id === selectedId) || plans[0];

  useEffect(() => {
    if (!user || hasPro || viewed.current) return;
    viewed.current = true;
    track('paywall_viewed', from ?? 'other');
  }, [user, hasPro, from]);

  // Prices always come from where the payment is made; without them there is nothing to buy
  useEffect(() => {
    if (!canBuy || hasPro) return;
    (STORE_PURCHASES_ENABLED ? loadStorePlans().then(storeOptions) : loadWebPlans().then(webOptions))
      .then(setPlans)
      .catch((e) => {
        console.log('Loading plans failed:', e);
        setError(t('Nie udało się pobrać cen. Sprawdź internet i spróbuj ponownie.'));
      })
      .finally(() => setPlansLoading(false));
  }, [hasPro, canBuy]);

  const handlePurchase = async () => {
    if (!plan) return;
    setError(null);
    setBusy(true);
    try {
      if (plan.store) {
        const bought = await buyStorePlan(plan.store);
        if (bought) {
          await refreshUser();
          showMessage(t('Dziękujemy!'), t('Cashflo Pro jest aktywne.'));
        }
      } else {
        const sessionId = await startCheckout(plan.id as ProPlan);
        if (sessionId) {
          router.replace({ pathname: '/pro/success', params: { session_id: sessionId } });
        }
      }
    } catch (e) {
      setError(purchaseErrorMessage(e) || apiErrorMessage(e, t('Nie udało się otworzyć płatności. Spróbuj ponownie.')));
    } finally {
      setBusy(false);
    }
  };

  const handleRestore = async () => {
    setError(null);
    setBusy(true);
    try {
      await restoreStorePurchases();
      await refreshUser();
      showMessage(t('Przywróć zakupy'), t('Sprawdziliśmy zakupy na Twoim koncie sklepu.'));
    } catch (e) {
      setError(purchaseErrorMessage(e) || apiErrorMessage(e, t('Nie udało się przywrócić zakupów.')));
    } finally {
      setBusy(false);
    }
  };

  const handleManage = async () => {
    setError(null);
    setBusy(true);
    try {
      if (user?.pro_source === 'store') await openStoreSubscriptions();
      else await openSubscriptionPortal();
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się otworzyć ustawień subskrypcji. Spróbuj ponownie.')));
    } finally {
      setBusy(false);
    }
  };

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));

  const featureList = (
    <Card style={{ paddingVertical: space.sm }}>
      <View style={styles.tableHeader}>
        <Text style={[styles.tableHeadText, { flex: 1 }]}>{t('Funkcja')}</Text>
        <Text style={[styles.tableHeadText, styles.colFree]}>{t('Darmowy')}</Text>
        <Text style={[styles.tableHeadText, styles.colPro, { color: colors.primaryText }]}>Pro</Text>
      </View>
      {proFeatures().map((f) => (
        <View key={f.title} style={[styles.featureRow, styles.featureDivider]}>
          <View style={styles.featureIcon}>
            <Ionicons name={f.icon as IconName} size={16} color={colors.primaryText} />
          </View>
          <Text style={[styles.featureTitle, { flex: 1 }]}>{f.title}</Text>
          <Text style={[styles.colFree, styles.freeValue]}>{f.free}</Text>
          <Text style={[styles.colPro, styles.proValue]}>{f.pro}</Text>
        </View>
      ))}
    </Card>
  );

  if (user && hasPro) {
    const proPlan = user.pro_plan as ProPlan | null | undefined;
    const betaUntil = betaProUntilLabel(user);
    const canManage = user.pro_source === 'store' || (STRIPE_PURCHASES_ENABLED && user.can_manage_subscription);
    return (
      <View style={[styles.screen, { paddingTop: insets.top }]}>
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xl }]}>
          <ScreenHeader title="Cashflo Pro" onBack={() => router.back()} />
          <View style={styles.hero}>
            <View style={styles.heroIcon}>
              <Ionicons name="checkmark" size={30} color={colors.onAccent} />
            </View>
            <Text style={styles.heroTitle}>{betaUntil ? t('Pro za darmo w testach') : t('Masz Cashflo Pro')}</Text>
            <Text style={styles.heroText}>
              {betaUntil
                ? t('Do {date} masz wszystkie funkcje Pro bez opłat. Dziękujemy, że testujesz Cashflo!', { date: betaUntil })
                : proPlan === 'lifetime'
                ? t('Plan bezterminowy: Pro zostaje z Tobą na zawsze.')
                : proPlan
                ? t('Plan {plan}. Dziękujemy za wsparcie!', { plan: planName(proPlan) })
                : t('Wszystkie funkcje Pro są aktywne.')}
            </Text>
          </View>
          {featureList}
          {canManage ? (
            <>
              <Button title={t('Zarządzaj subskrypcją')} icon="card-outline" variant="secondary" onPress={handleManage} loading={busy} />
              <Text style={styles.note}>
                {user.pro_source === 'store'
                  ? t('Plan zmienisz albo anulujesz w ustawieniach subskrypcji sklepu. Pro działa do końca opłaconego okresu.')
                  : t('Zmienisz tam kartę albo anulujesz subskrypcję. Pro działa do końca opłaconego okresu.')}
              </Text>
            </>
          ) : null}
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xl }]}>
        <ScreenHeader title="Cashflo Pro" onBack={close} />

        <View style={styles.hero}>
          <View style={styles.heroIcon}>
            <Ionicons name="star" size={28} color={colors.onAccent} />
          </View>
          <Text style={styles.heroTitle}>
            {trialLeft !== null ? trialLeftLabel(trialLeft) : ended ? t('Twoje 10 dni Pro minęło') : t('Spokój do wypłaty, przy każdym zakupie')}
          </Text>
          <Text style={styles.heroText}>
            {trialLeft !== null
              ? t('Masz teraz wszystkie funkcje za darmo. Potem konto przejdzie na plan darmowy, chyba że wybierzesz Pro. Nic nie pobierze się samo.')
              : ended
              ? t('Masz teraz plan darmowy. Twoje dane zostały, a funkcje Pro wrócą od razu po zakupie.')
              : t('Wiesz, na co Cię stać, zanim zapłacisz.')}
          </Text>
        </View>

        <Card>
          {highlights().map((h, i) => (
            <View key={h.text} style={[styles.highlightRow, i > 0 && styles.featureDivider]}>
              <Ionicons name={h.icon} size={20} color={colors.primaryText} style={{ marginTop: 1 }} />
              <Text style={styles.highlightText}>{h.text}</Text>
            </View>
          ))}
        </Card>

        {used ? (
          <>
            <Text style={styles.sectionLabel}>{t('Z tego już korzystasz')}</Text>
            <TrialUseList used={used} />
          </>
        ) : null}

        {!canBuy || (!plansLoading && plans.length === 0 && !error) ? (
          <Card style={styles.guarantee}>
            <Ionicons name="time-outline" size={22} color={colors.primaryText} />
            <Text style={styles.guaranteeText}>
              {t('Zakup Pro w aplikacji pojawi się wkrótce.')}
            </Text>
          </Card>
        ) : (
          <>
            <Text style={styles.sectionLabel}>{t('Wybierz plan')}</Text>
            {plansLoading ? (
              <View style={styles.loadingBox}>
                <ActivityIndicator color={colors.primaryText} />
              </View>
            ) : null}
            {plans.map((p) => {
              const selected = p.id === plan?.id;
              return (
                <TouchableOpacity
                  key={p.id}
                  activeOpacity={0.85}
                  onPress={() => setSelectedId(p.id)}
                  style={[styles.planCard, selected && styles.planCardSelected]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                >
                  <View style={[styles.radio, selected && styles.radioSelected]}>
                    {selected ? <View style={styles.radioDot} /> : null}
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.planTop}>
                      <Text style={styles.planName}>{p.name}</Text>
                      {p.badge ? (
                        <View style={styles.badge}>
                          <Text style={styles.badgeText}>{p.badge}</Text>
                        </View>
                      ) : null}
                    </View>
                    {p.trial ? <Text style={[styles.planNote, { color: colors.primaryText, fontWeight: '700' }]}>{p.trial}</Text> : null}
                    {p.note ? <Text style={styles.planNote}>{p.note}</Text> : null}
                  </View>
                  <View style={{ alignItems: 'flex-end' }}>
                    <Text style={styles.planPrice}>{p.price}</Text>
                    <Text style={styles.planPeriod}>{p.period}</Text>
                  </View>
                </TouchableOpacity>
              );
            })}

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            {plan ? (
              <Button
                title={plan.trial ? t('Zacznij: {trial}', { trial: plan.trial }) : t('Kup plan {name} · {price}', { name: plan.name.toLowerCase(), price: plan.price })}
                onPress={handlePurchase}
                loading={busy}
                style={{ marginTop: space.md }}
              />
            ) : null}

            <Text style={styles.note}>
              {plan?.store
                ? plan.trial
                  ? t('Po okresie próbnym sklep pobierze {price} {period}. Subskrypcja odnawia się automatycznie; anulujesz ją w każdej chwili w ustawieniach subskrypcji sklepu, także w okresie próbnym.', { price: plan.price, period: plan.period })
                  : t('Subskrypcja odnawia się automatycznie. Anulujesz ją w każdej chwili w ustawieniach subskrypcji sklepu.')
                : t('Płatność obsługuje Stripe; dostępne metody zobaczysz na następnym ekranie. Subskrypcja odnawia się automatycznie. Anulujesz ją w każdej chwili w aplikacji: Więcej → Cashflo Pro.')}
            </Text>

            {STORE_PURCHASES_ENABLED ? (
              <TouchableOpacity style={styles.restore} onPress={handleRestore} disabled={busy}>
                <Text style={styles.restoreText}>{t('Przywróć zakupy')}</Text>
              </TouchableOpacity>
            ) : null}

            {trialLeft !== null ? (
              <Text style={styles.note}>{t('Jeśli kupisz teraz, płatność zacznie się dziś, a nie po darmowych dniach.')}</Text>
            ) : null}

            <View style={styles.legalRow}>
              <Text style={styles.legalText}>{t('Kupując, akceptujesz')} </Text>
              <TouchableOpacity onPress={() => router.push('/terms')}>
                <Text style={styles.legalLink}>{t('Regulamin')}</Text>
              </TouchableOpacity>
              <Text style={styles.legalText}> {t('i')} </Text>
              <TouchableOpacity onPress={() => router.push('/privacy')}>
                <Text style={styles.legalLink}>{t('Politykę prywatności')}</Text>
              </TouchableOpacity>
            </View>
          </>
        )}
        <Button title={t('Kontynuuj za darmo')} variant="ghost" onPress={close} style={{ marginTop: space.md }} />

        <Text style={styles.sectionLabel}>{t('Darmowy i Pro')}</Text>
        {featureList}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: space.lg },
    hero: { alignItems: 'center', paddingVertical: space.lg },
    heroIcon: {
      width: 60,
      height: 60,
      borderRadius: 30,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: space.md,
    },
    heroTitle: { ...brandText, fontSize: 26, color: colors.text, letterSpacing: -0.4, textAlign: 'center' },
    heroText: { fontSize: 15, color: colors.textSecondary, textAlign: 'center', marginTop: space.sm, lineHeight: 21, maxWidth: 320 },
    tableHeader: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.sm },
    tableHeadText: { fontSize: 12, fontWeight: '700', color: colors.textLight, textTransform: 'uppercase', letterSpacing: 0.5 },
    colFree: { width: 72, textAlign: 'center' },
    colPro: { width: 84, textAlign: 'center' },
    freeValue: { fontSize: 13, color: colors.textSecondary },
    proValue: { fontSize: 13, fontWeight: '800', color: colors.primaryText },
    featureRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md },
    featureDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
    featureIcon: {
      width: 30,
      height: 30,
      borderRadius: 15,
      backgroundColor: colors.primarySoft,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: space.sm,
    },
    featureTitle: { fontSize: 14, fontWeight: '600', color: colors.text },
    highlightRow: { flexDirection: 'row', alignItems: 'flex-start', paddingVertical: space.md },
    highlightText: { flex: 1, fontSize: 15, color: colors.text, lineHeight: 21, marginLeft: space.md },
    sectionLabel: { fontSize: 17, fontWeight: '700', color: colors.text, marginTop: space.md, marginBottom: space.md },
    planCard: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      padding: space.lg,
      marginBottom: space.sm,
    },
    planCardSelected: { borderColor: colors.primary, borderWidth: 2, padding: space.lg - 1 },
    radio: {
      width: 22,
      height: 22,
      borderRadius: 11,
      borderWidth: 2,
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: space.md,
    },
    radioSelected: { borderColor: colors.primary },
    radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
    planTop: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' },
    planName: { fontSize: 16, fontWeight: '700', color: colors.text, marginRight: space.sm },
    badge: { backgroundColor: colors.accent, paddingHorizontal: 8, paddingVertical: 2, borderRadius: radius.pill },
    badgeText: { fontSize: 11, fontWeight: '800', color: colors.onAccent },
    planNote: { fontSize: 12, color: colors.textSecondary, marginTop: 3, marginRight: space.sm },
    planPrice: { fontSize: 17, fontWeight: '800', color: colors.text },
    planPeriod: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
    errorText: { color: colors.error, fontSize: 14, marginTop: space.sm },
    note: { fontSize: 12, color: colors.textSecondary, lineHeight: 18, marginTop: space.md, textAlign: 'center' },
    guarantee: { flexDirection: 'row', alignItems: 'center', marginTop: space.lg },
    guaranteeText: { flex: 1, fontSize: 13, color: colors.text, marginLeft: space.md, lineHeight: 19 },
    legalRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: space.md },
    legalText: { fontSize: 12, color: colors.textSecondary },
    legalLink: { fontSize: 12, color: colors.primaryText, fontWeight: '600', textDecorationLine: 'underline' },
    restore: { alignSelf: 'center', paddingVertical: space.md, marginTop: space.sm },
    restoreText: { fontSize: 14, fontWeight: '600', color: colors.primaryText },
    loadingBox: { paddingVertical: space.xl, alignItems: 'center' },
  });
