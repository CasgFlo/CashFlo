import React, { useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { format } from 'date-fns';
import { useTheme } from '../contexts/ThemeContext';
import { formatCurrency } from '../utils/format';
import { t } from '../utils/i18n';
import type { Budget } from '../utils/types';
import { Card, space, tabular } from './ui';

export function BudgetPlan({ plan }: { plan: NonNullable<Budget['plan']> }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [raw, setRaw] = useState('');
  if (plan.as_of !== format(new Date(), 'yyyy-MM-dd')) return null;
  const money = (n: number) => formatCurrency(n / 100);
  const valid = /^\d{1,8}([.,]\d{0,2})?$/.test(raw);
  const left = plan.left - Math.round(Number(raw.replace(',', '.')) * 100);
  const short = (n: number) => t('Brakuje {amount} do pokrycia wydatków w budżecie.', { amount: money(-n) });
  const primary = { color: colors.primaryText, fontWeight: '700' as const };
  const sub = { color: colors.textSecondary, lineHeight: 20 };
  return (
    <Card style={{ marginBottom: space.md }}>
      <Text style={{ color: colors.text, fontWeight: '700' }}>{t('Plan dzienny')} · PRO</Text>
      <Text style={[primary, tabular, { fontSize: 26, marginVertical: space.xs }]}>{money(plan.daily)}</Text>
      <Text style={sub}>{plan.left < 0 ? short(plan.left) : t('Po odłożeniu na opłaty zostaje {amount}. Dni z dzisiejszym: {days}.', { amount: money(plan.left), days: plan.days })}</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)}
        style={{ minHeight: 44, justifyContent: 'center' }}>
        <Text style={primary}>{open ? t('Zwiń symulację') : t('Czy zakup zmieści się w budżecie?')}</Text>
      </Pressable>
      {open && <View style={{ gap: space.sm }}>
        <Text style={sub}>{t('Od reszty budżetu odejmujemy zaplanowane opłaty do końca miesiąca ({amount}). To plan wydatków, nie saldo konta.', { amount: money(plan.reserved) })}</Text>
        <Text style={{ color: colors.text }}>{t('Kwota zakupu bez zapisu transakcji')}</Text>
        <TextInput value={raw} onChangeText={setRaw} keyboardType="decimal-pad" placeholder={money(0)}
          placeholderTextColor={colors.textSecondary} accessibilityLabel={t('Kwota zakupu bez zapisu transakcji')}
          style={{ color: colors.text, borderColor: colors.primary, borderWidth: 1, borderRadius: 12, padding: 12, fontSize: 18 }} />
        {!!raw && <Text accessibilityLiveRegion="polite" style={{ color: valid && left >= 0 ? colors.text : colors.error, fontWeight: '600' }}>
          {!valid ? t('Sprawdź kwotę zakupu.') : left < 0 ? short(left) :
            t('Po zakupie zostanie {amount}, czyli {daily} dziennie od dziś.', { amount: money(left), daily: money(Math.floor(left / plan.days)) })}
        </Text>}
      </View>}
    </Card>
  );
}
