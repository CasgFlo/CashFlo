/** Fields and choices shared by the money screens, so a form looks and works the same everywhere. */
import React, { useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { addDays, addMonths, format, isSameDay, startOfMonth } from 'date-fns';
import { ThemeColors, useTheme } from '../contexts/ThemeContext';
import { capitalizeFirst, sanitizeAmountInput } from '../utils/format';
import { currencySymbol, dateLocale, t } from '../utils/i18n';
import { isoDay } from '../utils/plan';
import { parseDay } from '../utils/format';
import { brandText } from './brand';
import { Button, radius, ScreenHeader, space, tabular, Toggle } from './ui';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/** A screen with a header, scrolling content and the main button always in reach. */
export function FormScreen({
  title, children, button, onSubmit, saving = false, disabled = false, error, loading = false, close = false, right, footer,
}: {
  title: string;
  children: React.ReactNode;
  button?: string;
  onSubmit?: () => void;
  saving?: boolean;
  disabled?: boolean;
  error?: string | null;
  loading?: boolean;
  close?: boolean;
  right?: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const s = createStyles(colors);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));
  return (
    <KeyboardAvoidingView style={[s.screen, { paddingTop: insets.top }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <ScreenHeader title={title} icon={close ? 'close' : 'arrow-back'} onBack={back} right={right} />
        {loading ? <ActivityIndicator style={{ marginTop: space.xxl }} size="large" color={colors.primaryText} /> : children}
      </ScrollView>
      {!loading && (button || footer || error) ? (
        <View style={[s.footer, { paddingBottom: insets.bottom + space.md }]}>
          {error ? <Text style={s.error} accessibilityLiveRegion="polite">{error}</Text> : null}
          {button && onSubmit ? <Button title={button} onPress={onSubmit} loading={saving} disabled={disabled} /> : null}
          {footer}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

export function Heading({ children }: { children: string }) {
  const { colors } = useTheme();
  return <Text style={createStyles(colors).heading} accessibilityRole="header">{children}</Text>;
}
export function Label({ children }: { children: string }) {
  const { colors } = useTheme();
  return <Text style={createStyles(colors).label}>{children}</Text>;
}
export function Note({ children, center = false }: { children: React.ReactNode; center?: boolean }) {
  const { colors } = useTheme();
  return <Text style={[createStyles(colors).note, center && { textAlign: 'center' }]}>{children}</Text>;
}

export function AmountField({
  value, onChange, label, big = false, autoFocus = false, suffix, placeholder = '0',
}: {
  value: string; onChange: (text: string) => void; label: string; big?: boolean; autoFocus?: boolean; suffix?: string; placeholder?: string;
}) {
  const { colors } = useTheme();
  const s = createStyles(colors);
  return (
    <View style={s.box}>
      <TextInput
        style={[s.amount, big && s.amountBig, tabular]}
        value={value}
        onChangeText={(text) => onChange(sanitizeAmountInput(text))}
        placeholder={placeholder}
        placeholderTextColor={colors.textLight}
        keyboardType="decimal-pad"
        accessibilityLabel={label}
        autoFocus={autoFocus}
      />
      <Text style={s.suffix}>{suffix ?? currencySymbol()}</Text>
    </View>
  );
}

export function TextField({ value, onChange, label, placeholder }: { value: string; onChange: (text: string) => void; label: string; placeholder?: string }) {
  const { colors } = useTheme();
  const s = createStyles(colors);
  return (
    <View style={s.box}>
      <TextInput style={s.textInput} value={value} onChangeText={onChange} placeholder={placeholder} placeholderTextColor={colors.textLight} maxLength={60} accessibilityLabel={label} />
    </View>
  );
}

/** One of several answers, with room for an explanation. */
export function Option({ icon, title, text, selected, onPress, pro = false }: {
  icon?: IconName; title: string; text?: string; selected: boolean; onPress: () => void; pro?: boolean;
}) {
  const { colors } = useTheme();
  const s = createStyles(colors);
  return (
    <TouchableOpacity
      style={[s.option, selected && { borderColor: colors.primaryText, borderWidth: 2, padding: space.lg - 1 }]}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
    >
      {icon ? <Ionicons name={icon} size={22} color={colors.primaryText} style={{ marginRight: space.md }} /> : null}
      <View style={{ flex: 1 }}>
        <Text style={s.optionTitle}>{title}</Text>
        {text ? <Text style={s.optionText}>{text}</Text> : null}
      </View>
      {pro ? <Text style={s.pro}>PRO</Text> : null}
      <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={20} color={selected ? colors.primaryText : colors.textLight} style={{ marginLeft: space.md }} />
    </TouchableOpacity>
  );
}

export function SwitchRow({ title, text, value, onChange }: { title: string; text?: string; value: boolean; onChange: (value: boolean) => void }) {
  const { colors } = useTheme();
  const s = createStyles(colors);
  return (
    <View style={s.switchRow}>
      <View style={{ flex: 1, marginRight: space.md }}>
        <Text style={s.optionTitle}>{title}</Text>
        {text ? <Text style={s.optionText}>{text}</Text> : null}
      </View>
      <Toggle value={value} onChange={onChange} label={title} />
    </View>
  );
}

/** A month of days to choose from. The same on phones and in the browser, unlike the system's picker. */
export function DayPicker({ value, onChange, from, to }: { value: string | null; onChange: (day: string) => void; from?: string; to?: string }) {
  const { colors } = useTheme();
  const s = createStyles(colors);
  const [month, setMonth] = useState(() => startOfMonth(value ? parseDay(value) : from ? parseDay(from) : new Date()));
  const first = (month.getDay() + 6) % 7; // weeks start on Monday
  const count = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  const now = new Date();
  const monday = new Date(2027, 0, 4);
  return (
    <View style={s.calendar}>
      <View style={s.calendarTop}>
        <TouchableOpacity onPress={() => setMonth(addMonths(month, -1))} style={s.arrow} accessibilityRole="button" accessibilityLabel={t('Poprzedni miesiąc')}>
          <Ionicons name="chevron-back" size={20} color={colors.text} />
        </TouchableOpacity>
        <Text style={s.month}>{capitalizeFirst(format(month, 'LLLL yyyy', { locale: dateLocale() }))}</Text>
        <TouchableOpacity onPress={() => setMonth(addMonths(month, 1))} style={s.arrow} accessibilityRole="button" accessibilityLabel={t('Następny miesiąc')}>
          <Ionicons name="chevron-forward" size={20} color={colors.text} />
        </TouchableOpacity>
      </View>
      <View style={s.grid}>
        {Array.from({ length: 7 }, (_, i) => (
          <Text key={i} style={s.weekday}>{format(addDays(monday, i), 'EEEEEE', { locale: dateLocale() })}</Text>
        ))}
        {Array.from({ length: first }, (_, i) => <View key={`e${i}`} style={s.cell} />)}
        {Array.from({ length: count }, (_, i) => {
          const date = new Date(month.getFullYear(), month.getMonth(), i + 1);
          const day = isoDay(date);
          const selected = day === value;
          const off = (!!from && day < from) || (!!to && day > to);
          return (
            <View key={day} style={s.cell}>
              <TouchableOpacity
                style={[s.day, selected && { backgroundColor: colors.primary }, !selected && isSameDay(date, now) && { borderWidth: 1, borderColor: colors.primaryText }]}
                disabled={off}
                onPress={() => onChange(day)}
                accessibilityRole="button"
                accessibilityState={{ selected, disabled: off }}
                accessibilityLabel={format(date, 'd MMMM', { locale: dateLocale() })}
              >
                <Text style={[s.dayText, tabular, selected && { color: colors.onPrimary }, off && { color: colors.textLight, opacity: 0.5 }]}>{i + 1}</Text>
              </TouchableOpacity>
            </View>
          );
        })}
      </View>
    </View>
  );
}

export const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: space.lg, paddingBottom: space.xl },
    footer: { paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.background, borderTopWidth: 1, borderTopColor: colors.divider },
    error: { color: colors.error, fontSize: 14, lineHeight: 20, marginBottom: space.sm },
    heading: { ...brandText, fontSize: 26, lineHeight: 32, letterSpacing: -0.5, color: colors.text, marginBottom: space.sm },
    label: { fontSize: 14, fontWeight: '700', color: colors.textSecondary, marginTop: space.lg, marginBottom: space.sm },
    note: { fontSize: 13, lineHeight: 19, color: colors.textSecondary, marginTop: space.sm },
    box: {
      flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md,
      borderWidth: 1, borderColor: colors.border, paddingHorizontal: space.lg,
    },
    amount: { flex: 1, minWidth: 0, fontSize: 22, fontWeight: '800', color: colors.text, paddingVertical: 12 },
    amountBig: { fontSize: 38, paddingVertical: space.lg },
    suffix: { fontSize: 18, fontWeight: '700', color: colors.textSecondary },
    textInput: { flex: 1, minWidth: 0, fontSize: 16, color: colors.text, paddingVertical: 14 },
    option: {
      flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1,
      borderColor: colors.border, padding: space.lg, marginBottom: space.sm,
    },
    optionTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
    optionText: { fontSize: 13, lineHeight: 18, color: colors.textSecondary, marginTop: 2 },
    pro: { fontSize: 11, fontWeight: '800', color: colors.onAccent, backgroundColor: colors.accent, borderRadius: radius.pill, overflow: 'hidden', paddingHorizontal: 8, paddingVertical: 3, marginLeft: space.sm },
    switchRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md },
    calendar: { backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: space.sm },
    calendarTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    arrow: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    month: { fontSize: 15, fontWeight: '700', color: colors.text },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    weekday: { width: `${100 / 7}%`, textAlign: 'center', fontSize: 12, color: colors.textLight, paddingVertical: 4 },
    cell: { width: `${100 / 7}%`, height: 44, alignItems: 'center', justifyContent: 'center' },
    day: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    dayText: { fontSize: 15, fontWeight: '600', color: colors.text },
  });
