import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { addMonths } from 'date-fns';
import { Frequency, RecurringPayment } from '../utils/types';
import { amountToInput, parseAmount, parseServerDate } from '../utils/format';
import { inDays, isoDay, today } from '../utils/plan';
import { frequencyName } from '../utils/money';
import { t } from '../utils/i18n';
import { useTheme } from '../contexts/ThemeContext';
import { AmountField, DayPicker, Label, Note, SwitchRow, TextField } from './form';
import { Chip, space } from './ui';

/** Everything known about one source of income, as typed. */
export interface IncomeDraft {
  name: string;
  next: string | null;
  amount: string;
  variable: boolean;
  unknown: boolean; // the amount isn't known yet
  min: string;
  max: string;
  frequency: Frequency;
  twice: [string, string]; // days of the month
  every: string; // days
  remind: boolean;
}

export const emptyIncome = (variable = false): IncomeDraft => ({
  name: '', next: null, amount: '', variable, unknown: false, min: '', max: '', frequency: 'monthly', twice: ['10', '25'], every: '30', remind: true,
});

const input = (v?: number | null) => (v ? amountToInput(v).replace(/[.,]00$/, '') : '');

export function incomeToDraft(r: RecurringPayment): IncomeDraft {
  const [kind, details] = r.frequency.split(':');
  const twice = kind === 'semimonthly' ? (details.split(',') as [string, string]) : (['10', '25'] as [string, string]);
  return {
    name: r.name, next: isoDay(parseServerDate(r.next_date)), amount: input(r.amount), variable: !!r.variable, unknown: !r.amount, min: input(r.amount_min), max: input(r.amount_max),
    frequency: kind === 'semimonthly' || kind === 'days' ? kind : kind, twice, every: kind === 'days' ? details : '30', remind: r.remind !== false,
  };
}

/** What is wrong with it, in words, or null. */
export function incomeProblem(d: IncomeDraft): string | null {
  const ok = (v: string) => parseAmount(v) > 0;
  if (!d.next) return t('Wybierz datę następnej wypłaty.');
  if (!d.unknown && !ok(d.amount)) return t('Wpisz kwotę albo zaznacz, że jej jeszcze nie znasz.');
  if ((d.min.trim() && !ok(d.min)) || (d.max.trim() && !ok(d.max))) return t('Sprawdź zakres kwot.');
  if (d.variable && ok(d.min) && ok(d.max) && parseAmount(d.min) > parseAmount(d.max)) return t('Kwota „od” jest większa niż „do”.');
  if (d.frequency === 'semimonthly') {
    const [a, b] = d.twice.map(Number);
    if (!(a >= 1 && a <= 31 && b >= 1 && b <= 31 && a !== b)) return t('Podaj dwa różne dni miesiąca, od 1 do 31.');
  }
  if (d.frequency === 'days' && !(Number(d.every) >= 1 && Number(d.every) <= 366)) return t('Podaj, co ile dni, od 1 do 366.');
  return null;
}

export const incomePayload = (d: IncomeDraft) => ({
  name: d.name.trim() || t('Wypłata'),
  amount: d.unknown ? 0 : parseAmount(d.amount),
  type: 'income',
  category: t('Wypłata'),
  frequency: d.frequency === 'semimonthly' ? `semimonthly:${d.twice.map(Number).sort((a, b) => a - b).join(',')}` : d.frequency === 'days' ? `days:${Number(d.every)}` : d.frequency,
  next_date: `${d.next}T12:00:00Z`,
  variable: d.variable,
  amount_min: d.variable && parseAmount(d.min) > 0 ? parseAmount(d.min) : null,
  amount_max: d.variable && parseAmount(d.max) > 0 ? parseAmount(d.max) : null,
  remind: d.remind,
});

export function IncomeForm({ value, onChange, named = true }: { value: IncomeDraft; onChange: (patch: Partial<IncomeDraft>) => void; named?: boolean }) {
  const { colors } = useTheme();
  const digits = (text: string, max: number) => text.replace(/\D/g, '').slice(0, max);
  const kinds: { key: string; label: string }[] = [
    { key: 'monthly', label: t('Co miesiąc') }, { key: 'weekly', label: t('Co tydzień') }, { key: 'biweekly', label: t('Co 2 tygodnie') },
    { key: 'semimonthly', label: t('Dwa razy w miesiącu') }, { key: 'days', label: t('Niestandardowo') },
  ];
  return (
    <View>
      {named ? (
        <>
          <Label>{t('Nazwa źródła')}</Label>
          <TextField value={value.name} onChange={(name) => onChange({ name })} label={t('Nazwa źródła')} placeholder={t('np. wynagrodzenie, zlecenia, najem')} />
        </>
      ) : null}
      <Label>{value.variable ? t('Ile zwykle dostajesz na rękę?') : t('Ile dostajesz na rękę?')}</Label>
      {value.unknown ? null : <AmountField value={value.amount} onChange={(amount) => onChange({ amount })} label={t('Kwota wypłaty')} big />}
      <SwitchRow title={t('Nie znam jeszcze wysokości wypłaty')} value={value.unknown} onChange={(unknown) => onChange({ unknown })} />
      {value.variable ? (
        <>
          <Label>{t('Zakres, jeśli go znasz')}</Label>
          <View style={styles.pair}>
            <View style={{ flex: 1 }}><AmountField value={value.min} onChange={(min) => onChange({ min })} label={t('Od')} placeholder={t('od')} /></View>
            <View style={{ flex: 1 }}><AmountField value={value.max} onChange={(max) => onChange({ max })} label={t('Do')} placeholder={t('do')} /></View>
          </View>
        </>
      ) : null}
      <Label>{t('Kiedy będzie następna wypłata?')}</Label>
      <DayPicker value={value.next} onChange={(next) => onChange({ next })} from={today()} to={isoDay(addMonths(new Date(), 13))} />
      <Label>{t('Jak często?')}</Label>
      <View style={styles.chips}>{kinds.map((k) => <Chip key={k.key} label={k.label} selected={value.frequency === k.key} onPress={() => onChange({ frequency: k.key })} />)}</View>
      {value.frequency === 'semimonthly' ? (
        <View style={styles.pair}>
          {[0, 1].map((i) => (
            <View key={i} style={{ flex: 1 }}>
              <AmountField
                value={value.twice[i]}
                onChange={(text) => onChange({ twice: (i ? [value.twice[0], digits(text, 2)] : [digits(text, 2), value.twice[1]]) as [string, string] })}
                label={i ? t('Drugi dzień') : t('Pierwszy dzień')}
                suffix={t('dzień')}
              />
            </View>
          ))}
        </View>
      ) : null}
      {value.frequency === 'days' ? <AmountField value={value.every} onChange={(text) => onChange({ every: digits(text, 3) })} label={t('Co ile dni')} suffix={t('dni')} /> : null}
      <SwitchRow title={t('Zapytaj w dniu wypłaty, czy wpłynęła')} value={value.remind} onChange={(remind) => onChange({ remind })} />
      <Note>{t('Przewidywana wypłata nie zwiększa salda. Dopiszemy ją, gdy potwierdzisz wpływ.')}</Note>
      {value.next && value.next <= inDays(0) ? <Text style={{ color: colors.textSecondary, fontSize: 13 }}>{t('Dzisiaj zapytamy, czy już wpłynęła.')}</Text> : null}
    </View>
  );
}

export const incomeSummary = (r: RecurringPayment) => frequencyName(r.frequency);

const styles = StyleSheet.create({
  pair: { flexDirection: 'row', gap: space.sm },
  chips: { flexDirection: 'row', flexWrap: 'wrap' },
});
