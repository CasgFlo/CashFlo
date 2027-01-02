import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import api from '../utils/api';
import { apiErrorMessage } from '../utils/format';
import { showMessage } from '../utils/confirm';
import { planUrl } from '../utils/plan';
import { anyOn, getReminders, hasEntryToday, hourLabel, REMINDER_HOURS, ReminderKind, REMINDERS_AVAILABLE, REMINDERS_OFF, ReminderSettings, saveReminders } from '../utils/reminders';
import { t } from '../utils/i18n';
import { FormScreen, Label, Note, SwitchRow } from '../components/form';
import { Button, Card, Chip, EmptyState, space } from '../components/ui';

export default function NotificationsScreen() {
  const { colors } = useTheme();
  const [settings, setSettings] = useState<ReminderSettings | null>(null);
  useEffect(() => { getReminders().then(setSettings); }, []);

  const change = async (patch: Partial<ReminderSettings>) => {
    const before = settings!;
    const next = { ...before, ...patch };
    setSettings(next);
    try {
      const [recurring, recent, plan] = await Promise.all([api.get('/recurring'), api.get('/transactions?limit=5'), api.get(planUrl())]);
      if (await saveReminders(next, { recurring: recurring.data.items, addedToday: hasEntryToday(recent.data), plan: plan.data })) return;
      setSettings(before);
      showMessage(t('Powiadomienia są wyłączone'), t('Włącz powiadomienia dla Cashflo w ustawieniach telefonu i spróbuj ponownie.'));
    } catch (error) {
      setSettings(before);
      showMessage(t('Błąd'), apiErrorMessage(error, t('Nie udało się zapisać przypomnień.')));
    }
  };

  const kinds: { key: ReminderKind; title: string; text: string }[] = [
    { key: 'daily', title: t('Dopisz wydatki'), text: t('Wieczorem, jeśli danego dnia nic nie dodasz') },
    { key: 'closing', title: t('Zamknij dzień'), text: t('Wieczorem, zamiast pytania o wydatki') },
    { key: 'bills', title: t('Nadchodzące rachunki'), text: t('Dzień wcześniej o 18:00') },
    { key: 'income', title: t('Oczekiwana wypłata'), text: t('W dniu wypłaty o 18:00') },
    { key: 'balance', title: t('Aktualizacja salda'), text: t('Dwa tygodnie po ostatnim potwierdzeniu') },
    { key: 'week', title: t('Podsumowanie tygodnia'), text: t('W poniedziałek o 9:00') },
    { key: 'month', title: t('Podsumowanie miesiąca'), text: t('Pierwszego dnia miesiąca o 10:00') },
    { key: 'risk', title: t('Ryzyko braku pieniędzy'), text: t('Gdy przy obecnym tempie może nie wystarczyć') },
  ];
  const s = settings;

  return (
    <FormScreen title={t('Przypomnienia')} loading={!s}>
      {!REMINDERS_AVAILABLE ? (
        <EmptyState icon="phone-portrait-outline" title={t('Przypomnienia działają w telefonie')} text={t('W przeglądarce nie da się ich włączyć.')} />
      ) : s ? (
        <>
          <Card style={{ paddingVertical: space.xs }}>
            {kinds.map((k, i) => (
              <View key={k.key} style={i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }}>
                <SwitchRow title={k.title} text={k.text} value={s[k.key]} onChange={(on) => change({ [k.key]: on })} />
              </View>
            ))}
          </Card>
          {s.daily || s.closing ? (
            <>
              <Label>{t('Godzina wieczornego przypomnienia')}</Label>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {REMINDER_HOURS.map((h) => <Chip key={h} label={hourLabel(h)} selected={s.hour === h} onPress={() => s.hour !== h && change({ hour: h })} />)}
              </View>
              <Label>{t('Jak często?')}</Label>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
                {([[1, t('Codziennie')], [2, t('Co drugi dzień')], [7, t('Raz w tygodniu')]] as const).map(([n, label]) => <Chip key={n} label={label} selected={s.every === n} onPress={() => s.every !== n && change({ every: n })} />)}
              </View>
            </>
          ) : null}
          <Card style={{ marginTop: space.lg, paddingVertical: space.xs }}>
            <SwitchRow title={t('Tryb prywatny')} text={t('Bez kwot na ekranie blokady')} value={!s.amounts} onChange={(on) => change({ amounts: !on })} />
          </Card>
          {anyOn(s) ? <Button title={t('Wyłącz wszystkie')} variant="ghost" onPress={() => change({ ...REMINDERS_OFF, hour: s.hour, every: s.every, amounts: s.amounts })} /> : null}
          <Note>{t('Przypomnienia planuje Twój telefon. Jeśli przestaniesz otwierać Cashflo, po dwóch tygodniach wieczorne ucichną same.')}</Note>
        </>
      ) : null}
    </FormScreen>
  );
}
