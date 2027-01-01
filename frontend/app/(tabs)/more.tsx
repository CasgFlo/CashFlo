import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Constants from 'expo-constants';
import { useTheme, ThemeColors } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { LargeTitle, Card, ProBadge, Chip, Sheet, ListRow, Toggle, space, radius } from '../../components/ui';
import { confirmAction, showMessage } from '../../utils/confirm';
import { openSubscriptionPortal, planName, ProPlan, STRIPE_PURCHASES_ENABLED } from '../../utils/payments';
import { apiErrorMessage, isProLimitError } from '../../utils/format';
import { downloadExcelExport } from '../../utils/export';
import { promptPro, betaProUntilLabel, trialDaysLeft, trialLeftLabel } from '../../utils/pro';
import { t, LANGUAGES, currencies } from '../../utils/i18n';
import { usePreferences } from '../../contexts/PreferencesContext';
import { openStoreSubscriptions } from '../../utils/purchases';
import api from '../../utils/api';
import { isLockOn, LOCK_AVAILABLE, setLockOn, unlockWithPhone } from '../../utils/lock';
import { DEFAULT_HOUR, getReminders, hasEntryToday, hourLabel, REMINDER_HOURS, REMINDERS_AVAILABLE, ReminderSettings, saveReminders } from '../../utils/reminders';
import { proRoute } from '../../utils/events';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export default function MoreScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark, toggleTheme } = useTheme();
  const { user, logout, refreshUser } = useAuth();
  const [portalBusy, setPortalBusy] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [picker, setPicker] = useState<'language' | 'currency' | 'hour' | null>(null);
  const { language, currency, setLanguage, setCurrency, amountsHidden, setAmountsHidden } = usePreferences();
  const [lock, setLock] = useState(false);
  const [reminders, setReminders] = useState<ReminderSettings>({ daily: false, bills: false, hour: DEFAULT_HOUR });
  const styles = createStyles(colors);
  const version = Constants.expoConfig?.version || '1.0.0';

  // Pick up Pro changes (e.g. after managing the subscription in the browser)
  useFocusEffect(
    useCallback(() => {
      refreshUser();
    }, [refreshUser])
  );

  useEffect(() => {
    if (LOCK_AVAILABLE) isLockOn().then(setLock);
    if (REMINDERS_AVAILABLE) getReminders().then(setReminders);
  }, []);

  const toggleLock = async () => {
    if (!lock) {
      // Proves that the phone can unlock the app before anything is locked
      const result = await unlockWithPhone();
      if (result === 'unavailable') {
        showMessage(t('Telefon nie ma blokady ekranu'), t('Ustaw w telefonie PIN, odcisk palca albo rozpoznawanie twarzy, a potem włącz blokadę tutaj.'));
      }
      if (result !== 'ok') return;
    }
    await setLockOn(!lock);
    setLock(!lock);
  };

  const changeReminders = async (change: Partial<ReminderSettings>) => {
    const next = { ...reminders, ...change };
    setReminders(next);
    try {
      const [recurring, recent] = await Promise.all([api.get('/recurring'), api.get('/transactions?limit=5')]);
      if (await saveReminders(next, recurring.data.items, hasEntryToday(recent.data))) return;
      setReminders(reminders);
      showMessage(t('Powiadomienia są wyłączone'), t('Włącz powiadomienia dla Cashflo w ustawieniach telefonu i spróbuj ponownie.'));
    } catch (error) {
      setReminders(reminders);
      showMessage(t('Błąd'), apiErrorMessage(error, t('Nie udało się zapisać przypomnień.')));
    }
  };

  const toggleStats = async () => {
    try {
      await api.put('/auth/preferences', { usage_stats: user?.usage_stats === false });
      await refreshUser();
    } catch (error) {
      showMessage(t('Błąd'), apiErrorMessage(error, t('Spróbuj ponownie za chwilę.')));
    }
  };

  const handleLogout = () => {
    confirmAction(t('Wyloguj się'), t('Czy na pewno chcesz się wylogować?'), t('Wyloguj'), async () => {
      await logout();
      router.replace('/auth/login');
    });
  };

  const manageSubscription = async () => {
    setPortalBusy(true);
    try {
      if (user?.pro_source === 'store') await openStoreSubscriptions();
      else await openSubscriptionPortal();
      await refreshUser();
    } catch (error) {
      showMessage(t('Błąd'), apiErrorMessage(error, t('Nie udało się otworzyć ustawień subskrypcji.')));
    } finally {
      setPortalBusy(false);
    }
  };

  const exportToExcel = async () => {
    if (!user?.is_pro) {
      promptPro(t('Pobierz wszystkie transakcje i podsumowania miesięcy w jednym pliku Excel. Eksport jest dostępny w Cashflo Pro.'), () =>
        router.push(proRoute('export'))
      );
      return;
    }
    setExportBusy(true);
    try {
      await downloadExcelExport();
    } catch (error) {
      if (isProLimitError(error)) {
        promptPro(apiErrorMessage(error, ''), () => router.push(proRoute('export')));
      } else {
        showMessage(t('Błąd'), apiErrorMessage(error, t('Nie udało się przygotować pliku.')));
      }
    } finally {
      setExportBusy(false);
    }
  };

  const Row = ({
    icon,
    title,
    subtitle,
    onPress,
    right,
    first,
    tint,
    on,
  }: {
    icon: IconName;
    title: string;
    subtitle?: string;
    onPress?: () => void;
    right?: React.ReactNode;
    first?: boolean;
    tint?: string;
    on?: boolean; // makes the whole row a switch
  }) => (
    <TouchableOpacity
      style={[styles.row, !first && styles.rowDivider]}
      onPress={onPress}
      disabled={!onPress}
      activeOpacity={0.7}
      accessibilityRole={on === undefined ? 'button' : 'switch'}
      aria-checked={on}
      accessibilityLabel={on === undefined ? undefined : title}
    >
      <View style={[styles.rowIcon, { backgroundColor: (tint || colors.primaryText) + '1A' }]}>
        <Ionicons name={icon} size={18} color={tint || colors.primaryText} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.rowTitle}>{title}</Text>
        {subtitle ? <Text style={styles.rowSubtitle}>{subtitle}</Text> : null}
      </View>
      {on !== undefined ? (
        // The row takes the tap, so it isn't counted twice
        <View pointerEvents="none" importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Toggle value={on} label={title} />
        </View>
      ) : right !== undefined ? right : onPress ? <Ionicons name="chevron-forward" size={18} color={colors.textLight} /> : null}
    </TouchableOpacity>
  );

  const initial = (user?.name || user?.email || '?').trim().charAt(0).toUpperCase();
  const plan = user?.pro_plan as ProPlan | null | undefined;
  const betaUntil = betaProUntilLabel(user);
  const trialLeft = trialDaysLeft(user);
  const proSubtitle = user?.is_pro
    ? trialLeft !== null
      ? t('{left}, za darmo i bez karty', { left: trialLeftLabel(trialLeft) })
      : betaUntil
      ? t('Za darmo w testach do {date}', { date: betaUntil })
      : plan === 'lifetime'
      ? t('Aktywne na zawsze')
      : plan
      ? t('Aktywne · plan {plan}', { plan: planName(plan) })
      : t('Aktywne')
    : t('Import bez limitu, pełne podsumowania, eksport');

  return (
    <ScrollView style={styles.screen} contentContainerStyle={[styles.content, { paddingTop: insets.top + space.sm }]}>
      <LargeTitle title={t('Więcej')} />

      {/* Profile */}
      <Card style={styles.profile}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{initial}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.name} numberOfLines={1}>{user?.name}</Text>
          <Text style={styles.email} numberOfLines={1}>{user?.email}</Text>
        </View>
        {user?.is_pro ? (
          <View style={styles.proPill}>
            <Ionicons name="star" size={11} color={colors.onAccent} />
            <Text style={styles.proPillText}>PRO</Text>
          </View>
        ) : null}
      </Card>

      {/* Pro */}
      <Card style={[styles.group, !user?.is_pro && { borderColor: colors.accent }]}>
        <Row icon="star" tint={colors.warning} title="Cashflo Pro" subtitle={proSubtitle} onPress={() => router.push(proRoute('more'))} first />
        {user?.pro_source === 'store' || (STRIPE_PURCHASES_ENABLED && user?.can_manage_subscription) ? (
          <Row
            icon="card-outline"
            title={t('Zarządzaj subskrypcją')}
            subtitle={user?.pro_source === 'store' ? t('Zmień plan albo anuluj w sklepie') : t('Zmień kartę albo anuluj')}
            onPress={manageSubscription}
            right={portalBusy ? <ActivityIndicator color={colors.primaryText} /> : undefined}
          />
        ) : null}
      </Card>

      <Text style={styles.groupLabel}>{t('Finanse')}</Text>
      <Card style={styles.group}>
        <Row icon="wallet-outline" title={t('Budżet miesięczny')} onPress={() => router.push('/budget/settings')} first />
        <Row icon="repeat" title={t('Stałe płatności')} subtitle={t('Rachunki i subskrypcje')} onPress={() => router.push('/recurring')} />
        <Row icon="flag-outline" title={t('Cele')} subtitle={t('Na co odkładasz i ile brakuje')} onPress={() => router.push('/(tabs)/goals?from=more')} />
        <Row icon="today-outline" title={t('Kwota na dziś')} subtitle={t('Stan konta, wypłata i oszczędności')} onPress={() => router.push('/plan/settings')} />
        <Row icon="pricetags-outline" title={t('Kategorie')} onPress={() => router.push('/categories/manage')} />
      </Card>

      <Text style={styles.groupLabel}>{t('Twoje dane')}</Text>
      <Card style={styles.group}>
        <Row
          icon="cloud-upload-outline"
          title={t('Import z banku lub Excela')}
          subtitle={t('Wgraj historię rachunku albo swój arkusz')}
          onPress={() => router.push('/import')}
          first
        />
        <Row
          icon="download-outline"
          title={t('Eksport do Excela')}
          subtitle={t('Wszystkie transakcje w jednym pliku')}
          onPress={exportToExcel}
          right={
            exportBusy ? (
              <ActivityIndicator color={colors.primaryText} />
            ) : !user?.is_pro ? (
              <ProBadge />
            ) : undefined
          }
        />
      </Card>

      <Text style={styles.groupLabel}>{t('Prywatność')}</Text>
      <Card style={styles.group}>
        <Row
          icon={amountsHidden ? 'eye-off-outline' : 'eye-outline'}
          title={t('Ukryj kwoty')}
          subtitle={t('Kropki zamiast kwot, gdy ktoś patrzy na ekran')}
          first
          onPress={() => setAmountsHidden(!amountsHidden)}
          on={amountsHidden}
        />
        {LOCK_AVAILABLE ? (
          <Row
            icon="finger-print-outline"
            title={t('Blokada aplikacji')}
            subtitle={t('Odcisk palca, twarz albo PIN telefonu')}
            onPress={toggleLock}
            on={lock}
          />
        ) : null}
        <Row
          icon="bar-chart-outline"
          title={t('Statystyki użycia')}
          subtitle={t('Które funkcje działają, bez kwot i treści wpisów')}
          onPress={toggleStats}
          on={user?.usage_stats !== false}
        />
      </Card>

      {REMINDERS_AVAILABLE ? (
        <>
          <Text style={styles.groupLabel}>{t('Przypomnienia')}</Text>
          <Card style={styles.group}>
            <Row
              icon="create-outline"
              title={t('Dopisz wydatki')}
              subtitle={t('O {hour}, jeśli danego dnia nic nie dodasz', { hour: hourLabel(reminders.hour) })}
              first
              onPress={() => changeReminders({ daily: !reminders.daily })}
              on={reminders.daily}
            />
            {reminders.daily ? (
              <Row icon="time-outline" title={t('Godzina przypomnienia')} subtitle={hourLabel(reminders.hour)} onPress={() => setPicker('hour')} />
            ) : null}
            <Row
              icon="notifications-outline"
              title={t('Nadchodzące rachunki')}
              subtitle={t('Dzień wcześniej o 18:00')}
              onPress={() => changeReminders({ bills: !reminders.bills })}
              on={reminders.bills}
            />
          </Card>
        </>
      ) : null}

      <Text style={styles.groupLabel}>{t('Wygląd')}</Text>
      <Card style={styles.group}>
        <Row
          icon={isDark ? 'moon' : 'sunny-outline'}
          title={t('Tryb ciemny')}
          first
          onPress={toggleTheme}
          on={isDark}
        />
        <Row
          icon="language-outline"
          title={t('Język')}
          subtitle={LANGUAGES.find((l) => l.code === language)?.name}
          onPress={() => setPicker('language')}
        />
        <Row
          icon="cash-outline"
          title={t('Waluta')}
          subtitle={currency}
          onPress={() => setPicker('currency')}
        />
      </Card>

      <Sheet visible={picker === 'hour'} title={t('Godzina przypomnienia')} onClose={() => setPicker(null)}>
        <View style={styles.hours}>
          {REMINDER_HOURS.map((hour) => (
            <Chip
              key={hour}
              label={hourLabel(hour)}
              selected={hour === reminders.hour}
              onPress={() => {
                setPicker(null);
                if (hour !== reminders.hour) changeReminders({ hour });
              }}
            />
          ))}
        </View>
      </Sheet>

      <Sheet visible={picker === 'language'} title={t('Język')} onClose={() => setPicker(null)}>
        {LANGUAGES.map((l, i) => (
          <ListRow
            key={l.code}
            icon={l.code === language ? 'checkmark-circle' : 'ellipse-outline'}
            title={l.name}
            divider={i > 0}
            onPress={() => {
              setPicker(null);
              if (l.code !== language) setLanguage(l.code);
            }}
          />
        ))}
      </Sheet>

      <Sheet visible={picker === 'currency'} title={t('Waluta')} onClose={() => setPicker(null)}>
        <Text style={[styles.rowSubtitle, { marginBottom: space.sm }]}>
          {t('Waluta zmienia tylko sposób wyświetlania kwot. Kwoty nie są przeliczane.')}
        </Text>
        {currencies().map((c, i) => (
          <ListRow
            key={c.code}
            icon={c.code === currency ? 'checkmark-circle' : 'ellipse-outline'}
            title={`${c.code} · ${c.name}`}
            divider={i > 0}
            onPress={() => {
              setPicker(null);
              if (c.code !== currency) confirmAction(
                t('Zmienić walutę na {code}?', { code: c.code }),
                t('Dotychczasowe kwoty pozostaną takie same. Zmieni się ich waluta, bez przeliczenia po kursie.'),
                t('Zmień walutę'), () => setCurrency(c.code)
              );
            }}
          />
        ))}
      </Sheet>

      <Text style={styles.groupLabel}>{t('Pomoc')}</Text>
      <Card style={styles.group}>
        <Row icon="help-circle-outline" title={t('Pomoc i kontakt')} onPress={() => router.push('/support/contact')} first />
        <Row icon="document-text-outline" title={t('Regulamin')} onPress={() => router.push('/terms')} />
        <Row icon="shield-checkmark-outline" title={t('Polityka prywatności')} onPress={() => router.push('/privacy')} />
      </Card>

      {user?.is_admin ? (
        <>
          <Text style={styles.groupLabel}>{t('Administracja')}</Text>
          <Card style={styles.group}>
            <Row icon="stats-chart-outline" tint={colors.info} title={t('Panel administratora')} subtitle={t('Statystyki i użytkownicy')} onPress={() => router.push('/admin')} first />
          </Card>
        </>
      ) : null}

      <TouchableOpacity style={styles.logout} onPress={handleLogout}>
        <Ionicons name="log-out-outline" size={20} color={colors.error} />
        <Text style={styles.logoutText}>{t('Wyloguj się')}</Text>
      </TouchableOpacity>

      {/* Delete account (required by the App Store and GDPR) */}
      <TouchableOpacity style={styles.deleteAccount} onPress={() => router.push('/account/delete')}>
        <Text style={styles.deleteAccountText}>{t('Usuń konto')}</Text>
      </TouchableOpacity>

      <Text style={styles.version}>Cashflo {version}</Text>
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: space.lg, paddingBottom: space.xxl },
    profile: { flexDirection: 'row', alignItems: 'center' },
    avatar: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: space.md,
    },
    avatarText: { fontSize: 22, fontWeight: '800', color: colors.onPrimary },
    name: { fontSize: 17, fontWeight: '700', color: colors.text },
    email: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
    proPill: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.accent,
      paddingHorizontal: 8,
      paddingVertical: 4,
      borderRadius: radius.pill,
      marginLeft: space.sm,
    },
    proPillText: { fontSize: 11, fontWeight: '800', color: colors.onAccent, marginLeft: 3 },
    group: { paddingVertical: 2, paddingHorizontal: space.lg },
    groupLabel: {
      fontSize: 12,
      fontWeight: '700',
      color: colors.textLight,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginTop: space.md,
      marginBottom: space.sm,
      marginLeft: space.xs,
    },
    row: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingVertical: space.sm },
    hours: { flexDirection: 'row', flexWrap: 'wrap', paddingBottom: space.md },
    rowDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
    rowIcon: {
      width: 34,
      height: 34,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      marginRight: space.md,
    },
    rowTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
    rowSubtitle: { fontSize: 13, color: colors.textSecondary, marginTop: 1 },
    logout: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 52,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
      marginTop: space.xl,
    },
    logoutText: { fontSize: 16, fontWeight: '700', color: colors.error, marginLeft: space.sm },
    deleteAccount: { alignItems: 'center', padding: space.md, marginTop: space.sm },
    deleteAccountText: { fontSize: 14, color: colors.textSecondary, textDecorationLine: 'underline' },
    version: { fontSize: 12, color: colors.textLight, textAlign: 'center', marginTop: space.xs },
  });
