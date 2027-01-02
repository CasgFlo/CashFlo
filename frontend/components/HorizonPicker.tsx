import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { addDays } from 'date-fns';
import { Horizon } from '../utils/types';
import { endOfMonth, inDays, isoDay, shortDay } from '../utils/plan';
import { parseDay } from '../utils/format';
import { plural, t } from '../utils/i18n';
import { AmountField, DayPicker, Label, Note, Option } from './form';
import { Chip, space } from './ui';

const QUICK = [7, 14, 30];
const MAX_DAYS = 366;

/** How long the money has to last when it doesn't depend on a payday: to a day, or always the same time ahead. */
export function HorizonPicker({ value, onChange }: { value: Horizon | null; onChange: (value: Horizon | null) => void }) {
  const rolling = value?.kind === 'rolling';
  const [mode, setMode] = useState<'days' | 'date' | 'own'>('days');
  const [own, setOwn] = useState('');
  const days = (n: number) => onChange(rolling ? { kind: 'rolling', days: n } : { kind: 'date', until: inDays(n) });
  const chosen = (n: number) => mode === 'days' && (rolling ? value?.days === n : value?.until === inDays(n));
  const typeDays = (text: string) => {
    const clean = text.replace(/\D/g, '').slice(0, 3);
    const n = Number(clean);
    setOwn(clean);
    if (n >= 1 && n <= MAX_DAYS) days(n);
    else onChange(rolling ? { kind: 'rolling', days: null } : null);
  };
  const toRolling = () => {
    setMode('days');
    setOwn('');
    onChange({ kind: 'rolling', days: 30 });
  };
  const toDate = () => {
    setMode('days');
    setOwn('');
    onChange({ kind: 'date', until: inDays(30) });
  };
  return (
    <View>
      <Option
        title={t('Plan do konkretnego dnia')}
        text={t('Dni codziennie ubywa. Gdy plan się skończy, wybierzesz następny.')}
        selected={!rolling}
        onPress={() => rolling && toDate()}
      />
      <Option
        title={t('Stały zapas pieniędzy')}
        text={t('Liczba dni się nie zmienia. Kwota na dziś powoli maleje, aż dojdą nowe pieniądze.')}
        selected={rolling}
        onPress={() => !rolling && toRolling()}
      />
      <Label>{rolling ? t('Na ile dni chcesz mieć zapas?') : t('Na jak długo mają wystarczyć pieniądze?')}</Label>
      <View style={styles.chips}>
        {QUICK.map((n) => (
          <Chip key={n} label={plural(n, ['{n} dzień', '{n} dni', '{n} dni'], ['{n} day', '{n} days'])} selected={!!chosen(n)} onPress={() => { setMode('days'); days(n); }} />
        ))}
        {rolling ? null : (
          <>
            <Chip label={t('Do końca miesiąca')} selected={mode === 'days' && value?.until === endOfMonth() && !QUICK.some((n) => inDays(n) === endOfMonth())} onPress={() => { setMode('days'); onChange({ kind: 'date', until: endOfMonth() }); }} />
            <Chip label={t('Do wybranej daty')} icon="calendar-outline" selected={mode === 'date'} onPress={() => setMode('date')} />
          </>
        )}
        <Chip label={t('Własna liczba dni')} selected={mode === 'own'} onPress={() => setMode('own')} />
      </View>
      {mode === 'own' ? <AmountField value={own} onChange={typeDays} label={t('Własna liczba dni')} suffix={t('dni')} autoFocus /> : null}
      {mode === 'date' ? (
        <DayPicker
          value={value?.until ? isoDay(addDays(parseDay(value.until), -1)) : null}
          from={inDays(0)}
          to={inDays(MAX_DAYS - 1)}
          onChange={(day) => onChange({ kind: 'date', until: isoDay(addDays(parseDay(day), 1)) })}
        />
      ) : null}
      {!rolling && value?.until ? <Note>{t('Plan do {date} włącznie.', { date: shortDay(isoDay(addDays(parseDay(value.until), -1))) })}</Note> : null}
    </View>
  );
}

export const horizonReady = (h: Horizon | null) => !!h && (h.kind === 'payday' || (h.kind === 'rolling' ? !!h.days : !!h.until));

const styles = StyleSheet.create({ chips: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.xs } });
