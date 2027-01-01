import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../contexts/ThemeContext';
import { useAuth } from '../../contexts/AuthContext';
import { brandText } from '../../components/brand';
import { Button, Card, IconBubble, ScreenHeader, space } from '../../components/ui';
import { TrialUseList, trialUseLines, useTrial } from '../../components/Trial';
import { proRoute, track } from '../../utils/events';
import { trialLeftLabel } from '../../utils/pro';
import { t } from '../../utils/i18n';

// For someone who hardly used the app, what it can do says more than "1 transaction"
const FEW_THINGS = 2;

/** The free days in numbers, all from what the person really did, and the choice of what comes next. */
export default function TrialSummaryScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { user, refreshUser } = useAuth();
  const trial = useTrial();
  const viewed = useRef(false);

  useEffect(() => {
    if (!trial || viewed.current) return;
    viewed.current = true;
    track('trial_summary_viewed').then(refreshUser);
  }, [trial, refreshUser]);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)'));
  const ended = !!user?.trial_ended;
  const active = trial ? trialUseLines(trial.used).length >= FEW_THINGS : false;
  const title = ended
    ? active ? t('Zobacz, co udało Ci się zrobić przez 10 dni') : t('Twoje 10 dni Pro minęło')
    : trial?.days_left ? trialLeftLabel(trial.days_left) : t('Twoje dni z Pro');

  return (
    <View style={{ flex: 1, backgroundColor: colors.background, paddingTop: insets.top }}>
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: insets.bottom + space.xl }}>
        <ScreenHeader title="Cashflo Pro" onBack={close} />
        {trial ? (
          <>
            <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
            {active ? <TrialUseList used={trial.used} /> : (
              <>
                <Text style={[styles.text, { color: colors.textSecondary }]}>{t('W Cashflo Pro możesz:')}</Text>
                <Card>
                  {[
                    { icon: 'chatbubble-ellipses' as const, text: t('Pytać Asystenta bez limitu') },
                    { icon: 'cart' as const, text: t('Sprawdzać skutki zakupu, zanim zapłacisz') },
                    { icon: 'cloud-upload' as const, text: t('Wgrywać historię z banku bez limitu') },
                  ].map((line, i) => (
                    <View key={line.text} style={[styles.row, i > 0 && { borderTopWidth: 1, borderTopColor: colors.divider }]}>
                      <IconBubble name={line.icon} color={colors.primaryText} size={36} />
                      <Text style={[styles.rowText, { color: colors.text }]}>{line.text}</Text>
                    </View>
                  ))}
                </Card>
              </>
            )}
            <Text style={[styles.text, { color: colors.textSecondary, marginTop: space.sm }]}>
              {ended
                ? t('Twoje dane zostają na koncie. W planie darmowym nadal zobaczysz kwotę na dziś i dodasz dowolnie dużo transakcji. Nic nie zostało pobrane.')
                : t('Potem konto przejdzie na plan darmowy, chyba że wybierzesz Pro. Twoje dane zostaną, a nic nie pobierze się samo.')}
            </Text>
            <Button title={t('Przejdź na Cashflo Pro')} onPress={() => router.replace(proRoute('trial'))} style={{ marginTop: space.lg }} />
            <Button title={t('Kontynuuj za darmo')} variant="ghost" onPress={close} style={{ marginTop: space.sm }} />
          </>
        ) : (
          <ActivityIndicator color={colors.primaryText} style={{ marginTop: space.xxl }} />
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { ...brandText, fontSize: 28, letterSpacing: -0.6, lineHeight: 34, marginTop: space.md, marginBottom: space.lg },
  text: { fontSize: 15, lineHeight: 22, marginBottom: space.md },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md },
  rowText: { flex: 1, fontSize: 16, fontWeight: '600', marginLeft: space.md },
});
