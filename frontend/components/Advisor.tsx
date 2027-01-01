import React, { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import { useTheme, ThemeColors } from '../contexts/ThemeContext';
import api from '../utils/api';
import { AdvisorAction, AdvisorCheck, AdvisorStep } from '../utils/types';
import { apiErrorMessage, formatCurrency } from '../utils/format';
import { showMessage } from '../utils/confirm';
import { t, maskAmounts } from '../utils/i18n';
import { brandText } from './brand';
import { Card, IconBubble, tabular, radius, space } from './ui';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** Runs what an advisor's button promises: opens a screen or saves an answer. */
export function useAdvisorAction(onDone?: () => void) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const run = async (action: AdvisorAction) => {
    if (action.type === 'route') {
      router.push({ pathname: action.to as any, params: action.params });
      return;
    }
    setBusy(true);
    try {
      await api.post('/coach/answer', { key: action.key, answer: action.answer });
      onDone?.();
    } catch (error) {
      showMessage(t('Nie udało się zapisać odpowiedzi'), apiErrorMessage(error, t('Spróbuj ponownie za chwilę.')));
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}

/** The most useful thing to do now, on the green card. */
export function MainStep({ step, onChange }: { step: AdvisorStep; onChange: () => void }) {
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const { run, busy } = useAdvisorAction(onChange);

  const later = async () => {
    try {
      await api.post('/advisor/dismiss', { key: step.key });
      onChange();
    } catch (error) {
      showMessage(t('Błąd'), apiErrorMessage(error, t('Spróbuj ponownie za chwilę.')));
    }
  };

  return (
    <View style={styles.main}>
      <Text style={styles.mainLabel}>{t('Najlepszy krok na teraz')}</Text>
      <Text style={styles.mainTitle}>{maskAmounts(step.title)}</Text>
      <Text style={styles.mainText}>{maskAmounts(step.text)}</Text>
      {step.yearly > 0 ? (
        <View style={styles.effect}>
          <Ionicons name="trending-up" size={16} color={colors.onAccent} />
          <Text style={[styles.effectText, tabular]}>
            {t('+{amount} rocznie', { amount: formatCurrency(step.yearly, { hideZeroDecimals: true }) })}
          </Text>
        </View>
      ) : null}
      <View style={styles.mainButtons}>
        <TouchableOpacity style={styles.mainButton} onPress={() => run(step.action)} disabled={busy} activeOpacity={0.85} accessibilityRole="button">
          {busy ? <ActivityIndicator color="#0A4F3E" /> : <Text style={styles.mainButtonText}>{step.action.label}</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={styles.laterButton} onPress={later} disabled={busy} accessibilityRole="button">
          <Text style={styles.laterText}>{t('Nie teraz')}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

/** One of the further steps, in a list or on the home screen (`from` names who says it). */
export function StepRow({ step, onChange, divider, from }: { step: AdvisorStep; onChange?: () => void; divider?: boolean; from?: string }) {
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const { run, busy } = useAdvisorAction(onChange);
  return (
    <TouchableOpacity style={[styles.step, divider && styles.divider]} onPress={() => run(step.action)} disabled={busy} activeOpacity={0.7} accessibilityRole="button">
      <IconBubble name={step.icon as IconName} color={colors.primaryText} size={40} />
      <View style={{ flex: 1, marginHorizontal: space.md }}>
        {from ? <Text style={styles.from}>{from}</Text> : null}
        <Text style={styles.stepTitle}>{maskAmounts(step.title)}</Text>
        <Text style={styles.stepText}>{maskAmounts(step.text)}</Text>
      </View>
      {busy ? <ActivityIndicator color={colors.primaryText} /> : <Ionicons name="chevron-forward" size={18} color={colors.textLight} />}
    </TouchableOpacity>
  );
}

const statusLook = (colors: ThemeColors): Record<AdvisorCheck['status'], { icon: IconName; color: string; label: string }> => ({
  good: { icon: 'checkmark-circle', color: colors.success, label: t('w porządku') },
  watch: { icon: 'alert-circle', color: colors.warning, label: t('do obserwacji') },
  act: { icon: 'arrow-up-circle', color: colors.error, label: t('do poprawy') },
  unknown: { icon: 'help-circle', color: colors.textLight, label: t('brak danych') },
});

/** Four checks of everyday finances, with how many of them are fine. */
export function ChecksCard({ checks }: { checks: AdvisorCheck[] }) {
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const { run } = useAdvisorAction();
  const look = statusLook(colors);
  const good = checks.filter((c) => c.status === 'good').length;
  const ring = 2 * Math.PI * 24;
  const weak = checks.filter((c) => c.status === 'act' || c.status === 'watch').map((c) => c.title.toLowerCase());
  const summary = weak.length ? t('Do poprawy: {names}', { names: weak.join(', ') })
    : good === checks.length ? t('Wszystko w porządku')
    : good === 0 ? t('Dodaj pierwsze wpisy, a wszystko policzymy') : t('Na resztę potrzeba więcej wpisów');

  return (
    <Card>
      <View style={styles.checksTop}>
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle} accessibilityRole="header">{t('Twoje finanse w 4 punktach')}</Text>
          <Text style={styles.stepText}>{summary}</Text>
        </View>
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Svg width={58} height={58} viewBox="0 0 58 58">
            <Circle cx={29} cy={29} r={24} stroke={colors.surfaceAlt} strokeWidth={7} fill="none" />
            {good > 0 ? (
              <Circle
                cx={29} cy={29} r={24} stroke={colors.success} strokeWidth={7} fill="none" strokeLinecap="round"
                strokeDasharray={`${(ring * good) / checks.length} ${ring}`} transform="rotate(-90 29 29)"
              />
            ) : null}
          </Svg>
          <View style={styles.ringLabel}>
            <Text style={styles.ringText}>{good}/{checks.length}</Text>
          </View>
        </View>
      </View>
      {checks.map((c) => (
        <TouchableOpacity
          key={c.key}
          style={[styles.check, styles.divider]}
          onPress={() => c.action && run(c.action)}
          disabled={!c.action}
          activeOpacity={0.7}
          accessibilityLabel={`${c.title}: ${look[c.status].label}. ${maskAmounts([c.value, c.text].filter(Boolean).join('. '))}`}
        >
          <Ionicons name={look[c.status].icon} size={24} color={look[c.status].color} />
          <View style={{ flex: 1, marginHorizontal: space.md }}>
            <View style={styles.checkTop}>
              <Text style={styles.stepTitle}>{c.title}</Text>
              {c.value ? <Text style={[styles.checkValue, tabular]}>{maskAmounts(c.value)}</Text> : null}
            </View>
            <Text style={styles.stepText}>{maskAmounts(c.text)}</Text>
          </View>
          {c.action ? <Ionicons name="chevron-forward" size={18} color={colors.textLight} /> : <View style={{ width: 18 }} />}
        </TouchableOpacity>
      ))}
    </Card>
  );
}

/** Looks like a text field and opens the conversation. */
export function AskBar({ questions }: { questions: string[] }) {
  const { colors } = useTheme();
  const router = useRouter();
  const styles = createStyles(colors);
  return (
    <View style={styles.askWrap}>
      {questions.length > 0 ? (
        <Questions questions={questions} onPick={(q) => router.push({ pathname: '/ask', params: { q } })} />
      ) : null}
      <TouchableOpacity style={styles.ask} onPress={() => router.push('/ask')} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel={t('Zapytaj asystenta')}>
        <Ionicons name="chatbubble-ellipses" size={20} color={colors.primaryText} />
        <Text style={styles.askText} numberOfLines={1}>{t('Zapytaj o swoje pieniądze')}</Text>
        <View style={styles.askGo}>
          <Ionicons name="arrow-up" size={18} color={colors.onPrimary} />
        </View>
      </TouchableOpacity>
    </View>
  );
}

/** Ready questions in one row, so nobody starts with an empty box. */
export function Questions({ questions, onPick, disabled }: { questions: string[]; onPick: (question: string) => void; disabled?: boolean }) {
  const { colors } = useTheme();
  const styles = createStyles(colors);
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0 }} contentContainerStyle={styles.questions} keyboardShouldPersistTaps="handled">
      {questions.map((q) => (
        <TouchableOpacity key={q} style={styles.question} onPress={() => onPick(q)} disabled={disabled} activeOpacity={0.7} accessibilityRole="button">
          <Text style={styles.questionText}>{q}</Text>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    main: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: space.xl, marginBottom: space.md },
    mainLabel: { color: colors.onPrimary, fontSize: 14, fontWeight: '600', opacity: 0.9 },
    mainTitle: { ...brandText, color: colors.onPrimary, fontSize: 28, lineHeight: 33, letterSpacing: -0.8, marginTop: space.xs },
    mainText: { color: colors.onPrimary, fontSize: 15, lineHeight: 22, marginTop: space.sm },
    effect: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      backgroundColor: colors.accent,
      borderRadius: radius.sm,
      paddingHorizontal: 10,
      paddingVertical: 6,
      marginTop: space.md,
    },
    effectText: { color: colors.onAccent, fontSize: 15, fontWeight: '800', marginLeft: 6 },
    mainButtons: { flexDirection: 'row', alignItems: 'center', marginTop: space.lg },
    mainButton: { flex: 1, minHeight: 48, borderRadius: radius.md, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.md },
    mainButtonText: { color: '#0A4F3E', fontSize: 16, fontWeight: '700' },
    laterButton: { minHeight: 48, justifyContent: 'center', paddingHorizontal: space.lg, marginRight: -space.sm },
    laterText: { color: colors.onPrimary, fontSize: 15, fontWeight: '600' },
    step: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md },
    divider: { borderTopWidth: 1, borderTopColor: colors.divider },
    from: { fontSize: 13, fontWeight: '700', color: colors.primaryText, marginBottom: 2 },
    stepTitle: { fontSize: 15, fontWeight: '700', color: colors.text, flexShrink: 1 },
    stepText: { fontSize: 13, lineHeight: 18, color: colors.textSecondary, marginTop: 2 },
    cardTitle: { fontSize: 17, fontWeight: '700', color: colors.text },
    checksTop: { flexDirection: 'row', alignItems: 'center', marginBottom: space.md },
    ringLabel: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
    ringText: { fontSize: 15, fontWeight: '800', color: colors.text },
    check: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md },
    checkTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', columnGap: space.sm },
    checkValue: { fontSize: 14, fontWeight: '600', color: colors.text },
    askWrap: { paddingBottom: space.sm },
    questions: { paddingHorizontal: space.lg, paddingVertical: space.sm, gap: space.sm },
    question: { backgroundColor: colors.primarySoft, borderRadius: radius.md, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' },
    questionText: { fontSize: 14, fontWeight: '600', color: colors.primaryText },
    ask: {
      marginHorizontal: space.lg,
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 54,
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: 27,
      paddingLeft: space.lg,
      paddingRight: 8,
    },
    askText: { flex: 1, fontSize: 15, color: colors.textSecondary, marginHorizontal: space.md },
    askGo: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  });
