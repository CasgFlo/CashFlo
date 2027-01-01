import React, { useCallback, useRef, useState } from 'react';
import { View, Text, StyleSheet, TextInput, ScrollView, KeyboardAvoidingView, Platform, ActivityIndicator, TouchableOpacity } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, ThemeColors } from '../../contexts/ThemeContext';
import api from '../../utils/api';
import { PlanOverview } from '../../utils/types';
import { amountToInput, apiErrorMessage, formatCurrency, formatShortDate, parseAmount, parseDay, sanitizeAmountInput } from '../../utils/format';
import { planUrl } from '../../utils/plan';
import { ScreenHeader, Card, ListRow, Button, SegmentedControl, space, radius, tabular } from '../../components/ui';
import { t, currencySymbol } from '../../utils/i18n';

const toInput = (value: number) => amountToInput(value).replace(/[.,]00$/, '');

export default function PlanSettingsScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overview, setOverview] = useState<PlanOverview | null>(null);
  const [balance, setBalance] = useState('');
  const [overdrawn, setOverdrawn] = useState(false);
  const [setAside, setSetAside] = useState('');
  const [paydayDay, setPaydayDay] = useState('');
  const [income, setIncome] = useState('');

  const filled = useRef(false);
  const { aside: advised } = useLocalSearchParams<{ aside?: string }>(); // suggested by the advisor

  const load = useCallback(async () => {
    try {
      const data: PlanOverview = (await api.get(planUrl())).data;
      setOverview(data);
      // Back from the regular payments: only the payday may have changed, keep what was typed
      if (filled.current) return;
      filled.current = true;
      if (data.plan) {
        setBalance(toInput(Math.abs(data.plan.current)));
        setOverdrawn(data.plan.current < 0);
      }
      if (Number(advised) > 0) setSetAside(toInput(Number(advised)));
      else if (data.settings.set_aside) setSetAside(toInput(data.settings.set_aside));
      if (data.settings.payday_day) setPaydayDay(String(data.settings.payday_day));
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się wczytać danych.')));
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const incomeName = overview?.settings.payday_from ?? null;
  const suggested = overview?.settings.suggested_set_aside ?? 0;

  const save = async () => {
    const amount = parseAmount(balance);
    if (!Number.isFinite(amount)) {
      setError(t('Wpisz stan konta, np. 1500.'));
      return;
    }
    const aside = setAside.trim() ? parseAmount(setAside) : 0;
    if (!Number.isFinite(aside)) {
      setError(t('Sprawdź kwotę, którą chcesz odkładać.'));
      return;
    }
    const day = parseInt(paydayDay, 10);
    if (!incomeName && !(day >= 1 && day <= 31)) {
      setError(t('Podaj dzień wypłaty: liczbę od 1 do 31.'));
      return;
    }
    const incomeAmount = income.trim() ? parseAmount(income) : null;
    if (incomeAmount !== null && !(incomeAmount > 0)) {
      setError(t('Sprawdź kwotę wypłaty.'));
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await api.put(planUrl(), {
        balance: overdrawn ? -amount : amount,
        set_aside: aside,
        // January has all 31 days; the server moves the date on to the next payday
        payday: incomeName ? null : `${new Date().getFullYear()}-01-${String(day).padStart(2, '0')}`,
        income_amount: incomeName ? null : incomeAmount,
      });
      router.back();
    } catch (e) {
      setError(apiErrorMessage(e, t('Nie udało się zapisać. Spróbuj ponownie.')));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <View style={[styles.screen, { alignItems: 'center', justifyContent: 'center' }]}>
        <ActivityIndicator size="large" color={colors.primaryText} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView style={[styles.screen, { paddingTop: insets.top }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + space.xl }]} keyboardShouldPersistTaps="handled">
        <ScreenHeader title={t('Kwota na dziś')} onBack={() => router.back()} />
        <Text style={styles.intro}>
          {t('Od stanu konta odejmiemy rachunki i to, co chcesz odłożyć. Resztę podzielimy na dni do wypłaty.')}
        </Text>

        <Text style={styles.label}>{t('Ile masz teraz na koncie?')}</Text>
        <SegmentedControl<'plus' | 'minus'>
          value={overdrawn ? 'minus' : 'plus'}
          onChange={(value) => setOverdrawn(value === 'minus')}
          options={[
            { value: 'plus', label: t('Na plusie') },
            { value: 'minus', label: t('Na minusie') },
          ]}
        />
        <View style={[styles.box, { marginTop: space.sm }]}>
          <TextInput
            style={[styles.input, styles.big, tabular]}
            value={balance}
            onChangeText={(value) => {
              setBalance(sanitizeAmountInput(value));
              setError(null);
            }}
            placeholder="0"
            placeholderTextColor={colors.textLight}
            keyboardType="decimal-pad"
            accessibilityLabel={t('Ile masz teraz na koncie?')}
          />
          <Text style={styles.currency}>{currencySymbol()}</Text>
        </View>
        <Text style={styles.hint}>{t('Wpisz kwotę z aplikacji banku. Kolejne wydatki dodane w Cashflo odejmą się same.')}</Text>

        <Text style={styles.label}>{t('Ile chcesz odkładać z każdej wypłaty?')}</Text>
        <View style={styles.box}>
          <TextInput
            style={[styles.input, tabular]}
            value={setAside}
            onChangeText={(value) => {
              setSetAside(sanitizeAmountInput(value));
              setError(null);
            }}
            placeholder="0"
            placeholderTextColor={colors.textLight}
            keyboardType="decimal-pad"
            accessibilityLabel={t('Ile chcesz odkładać z każdej wypłaty?')}
          />
          <Text style={styles.currency}>{currencySymbol()}</Text>
        </View>
        {suggested > 0 ? (
          <TouchableOpacity onPress={() => setSetAside(toInput(suggested))} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }} accessibilityRole="button">
            <Text style={[styles.hint, { color: colors.primaryText, fontWeight: '600' }]}>
              {t('Twoje cele potrzebują ok. {amount} miesięcznie. Wpisz tę kwotę', { amount: formatCurrency(suggested, { hideZeroDecimals: true }) })}
            </Text>
          </TouchableOpacity>
        ) : null}

        <Text style={styles.label}>{t('Wypłata i rachunki')}</Text>
        {incomeName ? null : (
          <>
            <View style={styles.box}>
              <Text style={styles.boxLabel}>{t('Dzień miesiąca, w którym dostajesz wypłatę')}</Text>
              <TextInput
                style={[styles.dayInput, tabular]}
                value={paydayDay}
                onChangeText={(value) => {
                  setPaydayDay(value.replace(/\D/g, '').slice(0, 2));
                  setError(null);
                }}
                placeholder="10"
                placeholderTextColor={colors.textLight}
                keyboardType="number-pad"
                accessibilityLabel={t('Dzień miesiąca, w którym dostajesz wypłatę')}
              />
            </View>
            <View style={[styles.box, { marginTop: space.sm }]}>
              <Text style={styles.boxLabel}>{t('Kwota wypłaty')}</Text>
              <TextInput
                style={[styles.dayInput, styles.incomeInput, tabular]}
                value={income}
                onChangeText={(value) => {
                  setIncome(sanitizeAmountInput(value));
                  setError(null);
                }}
                placeholder="0"
                placeholderTextColor={colors.textLight}
                keyboardType="decimal-pad"
                accessibilityLabel={t('Kwota wypłaty')}
              />
              <Text style={styles.currency}>{` ${currencySymbol()}`}</Text>
            </View>
            <Text style={styles.hint}>{t('W dniu wypłaty dodamy ją sami. Bywa różna? Zostaw puste.')}</Text>
            <View style={{ height: space.md }} />
          </>
        )}
        {incomeName && overview?.settings.payday_id ? (
          <Card style={{ paddingVertical: space.xs }}>
            <ListRow
              icon="wallet-outline"
              title={`${incomeName}: ${formatCurrency(overview.settings.payday_amount ?? 0, { hideZeroDecimals: true })}`}
              subtitle={t('Najbliższa: {date}. Dotknij, aby zmienić.', { date: overview.settings.payday ? formatShortDate(parseDay(overview.settings.payday)) : '' })}
              onPress={() => router.push({ pathname: '/recurring/edit', params: { id: overview.settings.payday_id! } })}
            />
          </Card>
        ) : null}
        <Card style={{ paddingVertical: space.xs }}>
          <ListRow
            icon="repeat"
            title={t('Stałe płatności')}
            subtitle={t('Im więcej stałych płatności dodasz, tym dokładniejsza kwota.')}
            onPress={() => router.push('/recurring')}
          />
        </Card>

        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        <Button title={t('Policz kwotę na dziś')} onPress={save} loading={saving} style={{ marginTop: space.lg }} />
        <Text style={[styles.hint, { textAlign: 'center' }]}>{t('To wyliczenie z Twoich danych. Decyzja należy do Ciebie.')}</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: space.lg },
    intro: { fontSize: 15, color: colors.textSecondary, lineHeight: 21 },
    label: { fontSize: 14, fontWeight: '700', color: colors.textSecondary, marginTop: space.xl, marginBottom: space.sm },
    box: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: space.lg,
    },
    boxLabel: { flex: 1, fontSize: 15, color: colors.text, paddingVertical: space.md },
    input: { flex: 1, minWidth: 0, fontSize: 20, fontWeight: '700', color: colors.text, paddingVertical: 12 },
    big: { fontSize: 28, fontWeight: '800' },
    dayInput: { width: 56, fontSize: 20, fontWeight: '700', color: colors.text, paddingVertical: 12, textAlign: 'right' },
    incomeInput: { width: 120 },
    currency: { fontSize: 18, fontWeight: '700', color: colors.textSecondary },
    hint: { fontSize: 13, color: colors.textSecondary, lineHeight: 18, marginTop: space.sm },
    errorText: { color: colors.error, fontSize: 14, marginTop: space.md },
  });
