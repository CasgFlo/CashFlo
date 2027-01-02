import React, { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { usePreferences } from '../contexts/PreferencesContext';
import api from '../utils/api';
import { DayResult, Progress } from '../utils/types';
import { apiErrorMessage } from '../utils/format';
import { exact, shortDay, withClock } from '../utils/plan';
import { achievementNames } from '../utils/money';
import { plural, t } from '../utils/i18n';
import { proRoute } from '../utils/events';
import { FormScreen, Note } from '../components/form';
import { Card, EmptyState, IconBubble, ListRow, SectionHeader, space, tabular } from '../components/ui';

/** What was really achieved, and the days behind it. */
export default function ProgressScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { user } = useAuth();
  usePreferences();
  const [data, setData] = useState<Progress | null>(null);
  const [days, setDays] = useState<DayResult[]>([]);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      Promise.all([api.get(withClock('/progress')), api.get(withClock('/days?limit=60'))])
        .then(([p, d]) => {
          setData(p.data);
          setDays(d.data);
          setError(null);
        })
        .catch((e) => setError(apiErrorMessage(e, t('Nie udało się wczytać danych.'))));
    }, [])
  );

  const s = data?.savings;
  const kinds = s
    ? [
        { icon: 'flag-outline' as const, title: t('Wpłaty i odłożone nadwyżki'), text: t('Zapisane przez Ciebie w Cashflo'), value: s.put_aside },
        { icon: 'swap-horizontal' as const, title: t('Przelewy na konto oszczędnościowe'), text: t('Zapisane jako przelew między kontami'), value: s.transferred },
        { icon: 'bookmark-outline' as const, title: t('Zarezerwowane na głównym koncie'), text: t('Oznaczone, ale nadal na tym samym koncie'), value: s.virtual },
        { icon: 'shield-checkmark-outline' as const, title: t('Na osobnych kontach'), text: t('Saldo kont oszczędnościowych'), value: s.separate },
        { icon: 'calendar-outline' as const, title: t('Zaplanowane'), text: t('Do odłożenia z wypłaty, jeszcze nie odłożone'), value: s.planned },
      ].filter((k) => k.value > 0)
    : [];
  const names = achievementNames();

  return (
    <FormScreen title={t('Twoje postępy')} loading={!data && !error} error={error}>
      {data ? (
        <>
          {data.week.put_aside > 0 ? (
            <Card style={{ backgroundColor: colors.primarySoft, borderColor: colors.primarySoft }}>
              <Text style={[styles.praise, { color: colors.text }]}>{t('Dobra robota! W ostatnich 7 dniach udało się odłożyć {amount}.', { amount: exact(data.week.put_aside) })}</Text>
            </Card>
          ) : null}

          <SectionHeader title={t('Oszczędności')} />
          {kinds.length === 0 ? (
            <EmptyState icon="leaf-outline" title={t('Jeszcze nic nie odłożono')} text={t('Zamknij dzień z nadwyżką albo wpłać coś na cel, a pojawi się tutaj.')} />
          ) : (
            <Card style={{ paddingVertical: space.xs }}>
              {kinds.map((k, i) => (
                <ListRow key={k.title} icon={k.icon} title={k.title} subtitle={k.text} divider={i > 0} right={<Text style={[styles.value, tabular, { color: colors.text }]}>{exact(k.value)}</Text>} />
              ))}
            </Card>
          )}
          {kinds.length > 1 ? <Note>{t('To różne spojrzenia na te same pieniądze, więc ich nie sumujemy.')}</Note> : null}

          {data.achievements.length > 0 ? (
            <>
              <SectionHeader title={t('Osiągnięcia')} />
              <Card>
                <View style={styles.grid}>
                  {data.achievements.map((a) => (
                    <View key={a.key} style={[styles.badge, !a.done && { opacity: 0.45 }]} accessible accessibilityLabel={`${names[a.key].title}: ${a.done ? t('zdobyte') : t('jeszcze nie')}`}>
                      <IconBubble name={a.done ? names[a.key].icon : 'lock-closed-outline'} color={a.done ? colors.primaryText : colors.textLight} size={44} />
                      <Text style={[styles.badgeText, { color: colors.text }]}>{names[a.key].title}</Text>
                    </View>
                  ))}
                </View>
              </Card>
            </>
          ) : null}

          <SectionHeader title={t('Dni')} />
          {days.length === 0 ? (
            <EmptyState icon="moon-outline" title={t('Nie ma jeszcze dni w planie')} text={t('Ustaw plan, a każdy dzień pojawi się tutaj z wynikiem.')} />
          ) : (
            <Card style={{ paddingVertical: space.xs }}>
              {days.map((d, i) => (
                <ListRow
                  key={d.day}
                  icon={d.status === 'confirmed' ? 'checkmark-circle' : 'ellipse-outline'}
                  tint={d.status === 'confirmed' ? undefined : colors.textLight}
                  title={shortDay(d.day)}
                  subtitle={`${t('plan {plan}, wydane {spent}', { plan: exact(d.plan), spent: exact(d.spent) })}${d.status === 'estimated' ? ` · ${t('szacunek')}` : d.saved ? ` · ${t('odłożone {amount}', { amount: exact(d.saved) })}` : ''}`}
                  divider={i > 0}
                  right={<Text style={[styles.value, tabular, { color: d.status === 'confirmed' ? colors.text : colors.textLight }]}>{d.over > 0 ? `−${exact(d.over)}` : `+${exact(d.surplus)}`}</Text>}
                />
              ))}
            </Card>
          )}
          <Note>
            {plural(data.confirmed_days, ['{n} potwierdzony dzień.', '{n} potwierdzone dni.', '{n} potwierdzonych dni.'], ['{n} confirmed day.', '{n} confirmed days.'])}{' '}
            {t('Nadwyżka dnia to nie oszczędności: zostaje w budżecie, dopóki jej nie odłożysz.')}
          </Note>
          {!user?.is_pro ? <ListRow icon="star" tint={colors.warning} title={t('Starsze dni zobaczysz w Cashflo Pro')} onPress={() => router.push(proRoute('other'))} /> : null}
          <ListRow icon="options-outline" title={t('Co robić z nadwyżkami')} onPress={() => router.push('/surplus')} />
        </>
      ) : null}
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  praise: { fontSize: 16, lineHeight: 23, fontWeight: '700' },
  value: { fontSize: 15, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  badge: { width: '33.33%', alignItems: 'center', paddingVertical: space.sm, paddingHorizontal: 4 },
  badgeText: { fontSize: 12, lineHeight: 16, textAlign: 'center', marginTop: 6 },
});
