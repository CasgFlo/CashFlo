import React, { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import api from '../utils/api';
import { closeReminderPrompt, DEFAULT_HOUR, getReminders, hourLabel, hasEntryToday, saveReminders } from '../utils/reminders';
import { showMessage } from '../utils/confirm';
import { t } from '../utils/i18n';
import { Button, Card, IconBubble, space } from './ui';

/** Offers the evening reminder on the home screen. Either answer closes it for good. */
export function ReminderPrompt({ onDone }: { onDone: () => void }) {
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);

  const close = () => {
    closeReminderPrompt();
    onDone();
  };

  const turnOn = async () => {
    setBusy(true);
    try {
      const [settings, recurring, recent] = await Promise.all([getReminders(), api.get('/recurring'), api.get('/transactions?limit=5')]);
      if (!(await saveReminders({ ...settings, daily: true }, { recurring: recurring.data.items, addedToday: hasEntryToday(recent.data) }))) {
        showMessage(t('Powiadomienia są wyłączone'), t('Włączysz je w ustawieniach telefonu, a przypomnienie w zakładce Więcej.'));
      }
      close();
    } catch (error) {
      console.log('Turning on the reminder failed:', error);
      showMessage(t('Błąd'), t('Nie udało się zapisać przypomnień.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <View style={styles.row}>
        <IconBubble name="notifications" color={colors.primaryText} size={40} />
        <View style={{ flex: 1, marginLeft: space.md }}>
          <Text style={[styles.title, { color: colors.text }]}>{t('Przypomnieć wieczorem o wydatkach?')}</Text>
          <Text style={[styles.text, { color: colors.textSecondary }]}>{t('O {hour}, tylko w dni, w których nic nie dodasz. Godzinę zmienisz w zakładce Więcej.', { hour: hourLabel(DEFAULT_HOUR) })}</Text>
        </View>
      </View>
      <View style={styles.buttons}>
        <Button title={t('Nie, dziękuję')} variant="ghost" onPress={close} disabled={busy} style={{ flex: 1 }} />
        <Button title={t('Przypominaj')} onPress={turnOn} loading={busy} style={{ flex: 1, marginLeft: space.sm }} />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: 15, fontWeight: '700' },
  text: { fontSize: 13, lineHeight: 18, marginTop: 2 },
  buttons: { flexDirection: 'row', marginTop: space.md },
});
