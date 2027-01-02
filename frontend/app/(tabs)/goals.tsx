import React, { useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  TextInput,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { format, differenceInCalendarDays } from 'date-fns';
import { useTheme, ThemeColors } from '../../contexts/ThemeContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import api from '../../utils/api';
import { Goal } from '../../utils/types';
import { formatCurrency, parseAmount, sanitizeAmountInput, apiErrorMessage, parseServerDate } from '../../utils/format';
import { confirmAction, showMessage } from '../../utils/confirm';
import { ScreenHeader, Card, ProgressBar, Fab, Button, Chip, IconBubble, ListRow, Sheet, tabular, space, radius } from '../../components/ui';
import { Rise } from '../../components/motion';
import { brandText } from '../../components/brand';
import * as Haptics from 'expo-haptics';
import { t, dateLocale, currencySymbol, getCurrency, plural } from '../../utils/i18n';
import { proRoute } from '../../utils/events';
import { goalIcon } from '../../utils/money';

/** Goals to start from, with an amount that makes sense in the user's currency. */
const examples = (): { icon: React.ComponentProps<typeof Ionicons>['name']; name: string; hint: string; target: number }[] => {
  const scale = { PLN: 1, CZK: 5, SEK: 3, NOK: 3, DKK: 2, UAH: 10 }[getCurrency()] ?? 0.25;
  return [
    { icon: 'umbrella-outline', name: t('Poduszka finansowa'), hint: t('Na nagłe wydatki'), target: 6000 * scale },
    { icon: 'airplane-outline', name: t('Wakacje'), hint: t('Bez raty po powrocie'), target: 4000 * scale },
    { icon: 'phone-portrait-outline', name: t('Nowy telefon'), hint: t('Kupiony za gotówkę'), target: 2000 * scale },
  ];
};

export default function GoalsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { from } = useLocalSearchParams<{ from?: string }>();
  usePreferences(); // redraw when amounts are hidden or shown
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [selectedGoal, setSelectedGoal] = useState<Goal | null>(null);
  const [amountToAdd, setAmountToAdd] = useState('');
  const [taking, setTaking] = useState(false); // the sheet takes money back instead of adding
  const [amountError, setAmountError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [canAddMore, setCanAddMore] = useState(true);
  const [upgradeModalVisible, setUpgradeModalVisible] = useState(false);
  const [reached, setReached] = useState<Goal | null>(null);
  const [history, setHistory] = useState<{ goal: Goal; rows: { at: string; amount: number; kind: string }[] | null } | null>(null);

  const styles = createStyles(colors);

  useFocusEffect(
    useCallback(() => {
      loadGoals();
    }, [])
  );

  const loadGoals = async () => {
    try {
      const [goalsRes, countRes] = await Promise.all([api.get('/goals'), api.get('/goals/count')]);
      setGoals(goalsRes.data);
      setCanAddMore(countRes.data.can_add_more);
    } catch (error) {
      console.error('Error loading goals:', error);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  const openSheet = (goal: Goal, take: boolean) => {
    setTaking(take);
    setSelectedGoal(goal);
  };

  const setPlace = async (goal: Goal, onAccount: boolean) => {
    const change = (value?: boolean | null) => setGoals((current) => current.map((g) => (g.id === goal.id ? { ...g, on_account: value } : g)));
    change(onAccount);
    try {
      await api.put(`/goals/${goal.id}`, { on_account: onAccount });
    } catch (error) {
      change(goal.on_account);
      showMessage(t('Błąd'), apiErrorMessage(error, t('Spróbuj ponownie za chwilę.')));
    }
  };

  const openHistory = async (goal: Goal) => {
    setHistory({ goal, rows: null });
    try {
      const res = await api.get(`/goals/${goal.id}/history`);
      setHistory((h) => (h?.goal.id === goal.id ? { goal, rows: res.data } : h));
    } catch (error) {
      setHistory(null);
      showMessage(t('Błąd'), apiErrorMessage(error, t('Spróbuj ponownie za chwilę.')));
    }
  };

  /** One place up: the order decides which goal is the main one and gets a surplus first. */
  const moveUp = async (index: number) => {
    const before = goals;
    const next = [...goals];
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    setGoals(next);
    try {
      for (const [i, g] of next.entries()) if (g.priority !== i + 1) await api.put(`/goals/${g.id}`, { priority: i + 1 });
    } catch (error) {
      setGoals(before);
      showMessage(t('Błąd'), apiErrorMessage(error, t('Spróbuj ponownie za chwilę.')));
    }
  };

  const closeAddAmount = () => {
    setSelectedGoal(null);
    setAmountToAdd('');
    setAmountError(null);
  };

  const handleAddAmount = async () => {
    if (!selectedGoal) return;
    const amount = parseAmount(amountToAdd);
    if (!Number.isFinite(amount) || amount <= 0) {
      setAmountError(t('Wpisz kwotę, np. 150 albo 49,99.'));
      return;
    }

    if (taking && amount > selectedGoal.current_amount) {
      setAmountError(t('Na tym celu masz {amount}.', { amount: formatCurrency(selectedGoal.current_amount) }));
      return;
    }

    setSaving(true);
    try {
      const newAmount = Math.round((selectedGoal.current_amount + (taking ? -amount : amount)) * 100) / 100;
      await api.put(`/goals/${selectedGoal.id}`, { current_amount: newAmount });
      setGoals((current) =>
        current.map((g) =>
          g.id === selectedGoal.id ? { ...g, current_amount: newAmount, progress: (newAmount / g.target_amount) * 100 } : g
        )
      );
      closeAddAmount();
      if (!taking && newAmount >= selectedGoal.target_amount) {
        if (Platform.OS !== 'web') Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        setReached({ ...selectedGoal, current_amount: newAmount });
      }
    } catch (error) {
      setAmountError(apiErrorMessage(error, t('Nie udało się zapisać kwoty. Spróbuj ponownie.')));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteGoal = (goal: Goal) => {
    confirmAction(t('Usuń cel'), t('Usunąć cel „{name}”? Tego nie da się cofnąć.', { name: goal.name }), t('Usuń'), async () => {
      try {
        await api.delete(`/goals/${goal.id}`);
        loadGoals();
      } catch (error) {
        showMessage(t('Błąd'), t('Nie udało się usunąć celu.'));
      }
    });
  };

  const onAddGoal = () => {
    if (!canAddMore) setUpgradeModalVisible(true);
    else router.push('/goal/add');
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.primaryText} />
      </View>
    );
  }

  const totalSaved = goals.reduce((sum, g) => sum + g.current_amount, 0);

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space.sm }]}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => {
              setRefreshing(true);
              loadGoals();
            }}
            tintColor={colors.primary}
            colors={[colors.primary]}
          />
        }
      >
        <ScreenHeader title={t('Cele')} onBack={() => router.navigate(from === 'home' ? '/(tabs)' : from === 'more' ? '/(tabs)/more' : '/(tabs)/advisor')} />
        <Text style={styles.subtitle}>
          {goals.length > 0 ? t('Odłożone łącznie: {amount}', { amount: formatCurrency(totalSaved) }) : t('Na co odkładasz?')}
        </Text>

        {!canAddMore ? (
          <TouchableOpacity activeOpacity={0.85} onPress={() => router.push(proRoute('goals'))}>
            <Card style={styles.upgradeBanner}>
              <Ionicons name="star" size={20} color={colors.warning} />
              <Text style={styles.upgradeText}>{t('Więcej celów odblokujesz w Cashflo Pro.')}</Text>
              <Ionicons name="chevron-forward" size={18} color={colors.textLight} />
            </Card>
          </TouchableOpacity>
        ) : null}

        {goals.length === 0 ? (
          <>
            <Card style={styles.examples}>
              <Text style={styles.examplesTitle}>{t('Zacznij od jednego z tych')}</Text>
              {examples().map((e, i) => (
                <TouchableOpacity
                  key={e.name}
                  style={[styles.exampleRow, i > 0 && styles.exampleDivider]}
                  onPress={() => router.push({ pathname: '/goal/add', params: { name: e.name, target: String(e.target) } })}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                >
                  <IconBubble name={e.icon} color={colors.primaryText} size={44} />
                  <View style={{ flex: 1, marginLeft: space.md }}>
                    <Text style={styles.goalName}>{e.name}</Text>
                    <Text style={styles.goalMeta}>{e.hint}</Text>
                  </View>
                  <Text style={[styles.exampleAmount, tabular]}>{formatCurrency(e.target, { hideZeroDecimals: true })}</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textLight} />
                </TouchableOpacity>
              ))}
            </Card>
            <Text style={styles.examplesNote}>{t('Kwoty są przykładowe. Zmienisz je w następnym kroku.')}</Text>
            <Button title={t('Utwórz własny cel')} icon="add" onPress={onAddGoal} style={{ marginTop: space.md }} />
          </>
        ) : (
          goals.map((goal, index) => {
            const done = goal.progress >= 100;
            const left = Math.max(goal.target_amount - goal.current_amount, 0);
            const deadline = goal.deadline ? parseServerDate(goal.deadline) : null;
            const daysLeft = deadline ? differenceInCalendarDays(deadline, new Date()) : null;
            return (
              <Card key={goal.id}>
                <View style={styles.goalHeader}>
                  <IconBubble name={done ? 'checkmark' : goalIcon(goal.kind)} color={done ? colors.success : colors.primaryText} size={40} />
                  <View style={styles.goalTitleBox}>
                    <Text style={styles.goalName} numberOfLines={2}>{goal.name}</Text>
                    {deadline ? (
                      <Text style={styles.goalMeta}>
                        {t('do {date}', { date: format(deadline, 'd MMM yyyy', { locale: dateLocale() }) })}
                        {daysLeft !== null && daysLeft >= 0 && !done ? ` · ${plural(daysLeft, ['zostało {n} dzień', 'zostały {n} dni', 'zostało {n} dni'], ['{n} day left', '{n} days left'])}` : ''}
                      </Text>
                    ) : null}
                  </View>
                  <TouchableOpacity
                    onPress={() => handleDeleteGoal(goal)}
                    hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
                    accessibilityLabel={t('Usuń cel {name}', { name: goal.name })}
                  >
                    <Ionicons name="trash-outline" size={20} color={colors.textLight} />
                  </TouchableOpacity>
                </View>

                <View style={styles.amountRow}>
                  <Text style={[styles.currentAmount, tabular]}>{formatCurrency(goal.current_amount)}</Text>
                  <Text style={[styles.targetAmount, tabular]}> {t('z {amount}', { amount: formatCurrency(goal.target_amount) })}</Text>
                </View>
                <ProgressBar value={goal.progress / 100} color={done ? colors.success : colors.primaryText} />
                <View style={styles.goalFooter}>
                  <Text style={[styles.goalMeta, tabular]}>{Math.min(goal.progress, 100).toFixed(0)}%</Text>
                  <Text style={[styles.goalMeta, tabular]}>{done ? t('Cel osiągnięty') : t('Brakuje {amount}', { amount: formatCurrency(left) })}</Text>
                </View>

                {goal.on_account == null && goal.current_amount > 0 ? (
                  <Text style={[styles.goalMeta, { marginTop: space.md }]}>{t('Czy te pieniądze są na koncie, z którego płacisz na co dzień?')}</Text>
                ) : null}
                <View style={styles.placeRow}>
                  <Chip label={t('Na głównym koncie')} selected={goal.on_account === true} onPress={() => setPlace(goal, true)} />
                  <Chip label={t('Osobno')} selected={goal.on_account === false} onPress={() => setPlace(goal, false)} />
                </View>

                {!done && goal.months_left ? (
                  <Text style={[styles.goalMeta, { marginTop: space.sm }]}>
                    {plural(Math.max(Math.ceil(goal.months_left), 1), ['Przy obecnym tempie cel za ok. {n} miesiąc.', 'Przy obecnym tempie cel za ok. {n} miesiące.', 'Przy obecnym tempie cel za ok. {n} miesięcy.'], ['At this pace you get there in about {n} month.', 'At this pace you get there in about {n} months.'])}
                  </Text>
                ) : null}
                <View style={styles.links}>
                  <TouchableOpacity onPress={() => openHistory(goal)} style={styles.linkButton} accessibilityRole="button"><Text style={styles.link}>{t('Historia')}</Text></TouchableOpacity>
                  <TouchableOpacity onPress={() => router.push({ pathname: '/goal/add', params: { id: goal.id } })} style={styles.linkButton} accessibilityRole="button"><Text style={styles.link}>{t('Edytuj')}</Text></TouchableOpacity>
                  {index > 0 ? <TouchableOpacity onPress={() => moveUp(index)} style={styles.linkButton} accessibilityRole="button"><Text style={styles.link}>{t('Ważniejszy')}</Text></TouchableOpacity> : null}
                </View>
                <View style={styles.goalButtons}>
                  {goal.current_amount > 0 ? <Button title={t('Wypłać')} variant={done ? 'primary' : 'ghost'} onPress={() => openSheet(goal, true)} style={{ flex: 1 }} /> : null}
                  {!done ? <Button title={t('Odłóż kwotę')} icon="add" variant="secondary" onPress={() => openSheet(goal, false)} style={{ flex: 1.4 }} /> : null}
                </View>
              </Card>
            );
          })
        )}
      </ScrollView>

      {goals.length > 0 ? <Fab onPress={onAddGoal} label={t('Nowy cel')} /> : null}

      {/* Add amount sheet */}
      <Modal visible={!!selectedGoal} transparent animationType="slide" onRequestClose={closeAddAmount}>
        <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]}>
            <Text style={styles.sheetTitle}>{taking ? t('Wypłać z celu') : t('Odłóż na cel')}</Text>
            <Text style={styles.sheetSubtitle}>
              {selectedGoal?.name}
              {taking ? `. ${t('Pieniądze wrócą do kwoty na życie. Zakup dodaj potem jako wydatek.')}` : ''}
            </Text>
            <View style={styles.sheetInputBox}>
              <TextInput
                style={[styles.sheetInput, tabular]}
                placeholder="0"
                value={amountToAdd}
                onChangeText={(value) => {
                  setAmountToAdd(sanitizeAmountInput(value));
                  setAmountError(null);
                }}
                keyboardType="decimal-pad"
                autoFocus
                placeholderTextColor={colors.textLight}
              />
              <Text style={styles.sheetCurrency}>{currencySymbol()}</Text>
            </View>
            {amountError ? <Text style={styles.errorText}>{amountError}</Text> : null}
            <View style={styles.sheetButtons}>
              <Button title={t('Anuluj')} variant="secondary" onPress={closeAddAmount} style={{ flex: 1 }} />
              <Button title={t('Zapisz')} onPress={handleAddAmount} loading={saving} style={{ flex: 1 }} />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Sheet visible={!!history} title={history ? t('Historia: {name}', { name: history.goal.name }) : ''} onClose={() => setHistory(null)}>
        {!history?.rows ? <ActivityIndicator color={colors.primaryText} /> : history.rows.length === 0 ? (
          <Text style={styles.goalMeta}>{t('Nie ma jeszcze wpłat ani wypłat. Kwota początkowa nie jest wpłatą.')}</Text>
        ) : history.rows.map((h, i) => (
          <ListRow
            key={`${h.at}${i}`}
            icon={h.amount > 0 ? 'add' : 'remove'}
            title={h.kind === 'surplus' ? t('Nadwyżka dnia') : h.amount > 0 ? t('Wpłata') : t('Wypłata z celu')}
            subtitle={format(parseServerDate(h.at), 'd MMMM yyyy', { locale: dateLocale() })}
            divider={i > 0}
            right={<Text style={[styles.exampleAmount, tabular]}>{`${h.amount > 0 ? '+' : '−'}${formatCurrency(Math.abs(h.amount))}`}</Text>}
          />
        ))}
      </Sheet>

      {/* Goal reached */}
      <Modal visible={!!reached} transparent animationType="fade" onRequestClose={() => setReached(null)}>
        <View style={styles.overlayCenter}>
          <Rise from={80}>
            <View style={styles.dialog}>
              <View style={styles.dialogIcon}>
                <Ionicons name="flag" size={28} color={colors.onAccent} />
              </View>
              <Text style={styles.reachedTitle}>{t('Udało się!')}</Text>
              <Text style={styles.dialogText}>
                {reached ? t('„{name}”: masz odłożone {amount}. To Twoja zasługa.', { name: reached.name, amount: formatCurrency(reached.current_amount, { hideZeroDecimals: true }) }) : ''}
              </Text>
              <Button title={t('Super')} onPress={() => setReached(null)} style={{ alignSelf: 'stretch' }} />
            </View>
          </Rise>
        </View>
      </Modal>

      {/* Pro limit */}
      <Modal visible={upgradeModalVisible} transparent animationType="fade" onRequestClose={() => setUpgradeModalVisible(false)}>
        <View style={styles.overlayCenter}>
          <View style={styles.dialog}>
            <View style={styles.dialogIcon}>
              <Ionicons name="star" size={28} color={colors.onAccent} />
            </View>
            <Text style={styles.dialogTitle}>{t('Więcej celów w Pro')}</Text>
            <Text style={styles.dialogText}>
              {t('W wersji darmowej możesz mieć 1 cel oszczędnościowy. Z Cashflo Pro dodasz ich tyle, ile chcesz.')}
            </Text>
            <Button
              title={t('Zobacz Cashflo Pro')}
              onPress={() => {
                setUpgradeModalVisible(false);
                router.push(proRoute('goals'));
              }}
              style={{ alignSelf: 'stretch' }}
            />
            <Button title={t('Nie teraz')} variant="ghost" onPress={() => setUpgradeModalVisible(false)} style={{ alignSelf: 'stretch', marginTop: space.xs }} />
          </View>
        </View>
      </Modal>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    subtitle: { fontSize: 15, color: colors.textSecondary, marginTop: space.xs, marginBottom: space.md },
    screen: { flex: 1, backgroundColor: colors.background },
    center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background },
    content: { paddingHorizontal: space.lg, paddingBottom: 120 },
    upgradeBanner: { flexDirection: 'row', alignItems: 'center', borderColor: colors.accent },
    upgradeText: { flex: 1, marginHorizontal: space.sm, fontSize: 14, fontWeight: '600', color: colors.text },
    examples: { paddingVertical: space.sm },
    examplesTitle: { fontSize: 15, fontWeight: '700', color: colors.text, paddingTop: space.sm, paddingBottom: space.xs },
    examplesNote: { fontSize: 13, color: colors.textSecondary, textAlign: 'center' },
    exampleRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md },
    exampleDivider: { borderTopWidth: 1, borderTopColor: colors.divider },
    exampleAmount: { fontSize: 15, fontWeight: '700', color: colors.text, marginRight: space.sm },
    reachedTitle: { ...brandText, fontSize: 28, color: colors.text, letterSpacing: -0.8, marginBottom: space.sm },
    placeRow: { flexDirection: 'row', flexWrap: 'wrap', marginTop: space.md },
    links: { flexDirection: 'row', flexWrap: 'wrap', marginTop: space.xs },
    linkButton: { minHeight: 44, justifyContent: 'center', marginRight: space.lg },
    link: { fontSize: 14, fontWeight: '700', color: colors.primaryText },
    goalButtons: { flexDirection: 'row', gap: space.sm, marginTop: space.xs },
    goalHeader: { flexDirection: 'row', alignItems: 'center' },
    goalTitleBox: { flex: 1, marginHorizontal: space.md },
    goalName: { fontSize: 16, fontWeight: '700', color: colors.text },
    goalMeta: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
    amountRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: space.lg, marginBottom: space.sm },
    currentAmount: { fontSize: 22, fontWeight: '800', color: colors.text },
    targetAmount: { fontSize: 14, color: colors.textSecondary },
    goalFooter: { flexDirection: 'row', justifyContent: 'space-between', marginTop: space.xs },
    overlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
    overlayCenter: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'center', padding: space.xl },
    sheet: {
      backgroundColor: colors.background,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      paddingHorizontal: space.xl,
      paddingTop: space.xl,
    },
    sheetTitle: { fontSize: 20, fontWeight: '800', color: colors.text },
    sheetSubtitle: { fontSize: 14, color: colors.textSecondary, marginTop: 2, marginBottom: space.lg },
    sheetInputBox: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.md,
      paddingHorizontal: space.lg,
    },
    sheetInput: { flex: 1, minWidth: 0, fontSize: 28, fontWeight: '800', color: colors.text, paddingVertical: space.md },
    sheetCurrency: { fontSize: 20, fontWeight: '700', color: colors.textSecondary },
    errorText: { color: colors.error, fontSize: 14, marginTop: space.sm },
    sheetButtons: { flexDirection: 'row', gap: space.md, marginTop: space.lg },
    dialog: {
      backgroundColor: colors.surface,
      borderRadius: radius.lg,
      padding: space.xl,
      alignItems: 'center',
    },
    dialogIcon: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: colors.accent,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: space.md,
    },
    dialogTitle: { fontSize: 20, fontWeight: '800', color: colors.text, marginBottom: space.sm },
    dialogText: { fontSize: 14, color: colors.textSecondary, textAlign: 'center', lineHeight: 20, marginBottom: space.lg },
  });
