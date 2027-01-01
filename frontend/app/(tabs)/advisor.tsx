import React, { useCallback, useState } from 'react';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, ThemeColors } from '../../contexts/ThemeContext';
import { usePreferences } from '../../contexts/PreferencesContext';
import api from '../../utils/api';
import { advisorUrl } from '../../utils/plan';
import { AdvisorOverview, Goal } from '../../utils/types';
import { formatCurrency } from '../../utils/format';
import { AskBar, ChecksCard, MainStep, StepRow } from '../../components/Advisor';
import { Card, EmptyState, LargeTitle, LockedCard, ProgressBar, SectionHeader, tabular, space } from '../../components/ui';
import { t, plural } from '../../utils/i18n';
import { proRoute } from '../../utils/events';

export default function AdvisorScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  usePreferences(); // redraw when amounts are hidden or shown
  const styles = createStyles(colors);
  const [data, setData] = useState<AdvisorOverview | null>(null);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [advisorRes, goalsRes] = await Promise.all([api.get(advisorUrl()), api.get('/goals')]);
      setData(advisorRes.data);
      setGoals(goalsRes.data);
      setFailed(false);
    } catch (error) {
      console.log('Loading the advisor failed:', error);
      setFailed(true);
    } finally {
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const [first, ...rest] = data?.steps ?? [];

  return (
    <View style={styles.screen}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingTop: insets.top + space.sm }]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(); }} tintColor={colors.primary} colors={[colors.primary]} />
        }
      >
        <LargeTitle title={t('Asystent')} subtitle={t('Liczy tylko na Twoich danych')} />

        {!data ? (
          failed ? (
            <EmptyState icon="cloud-offline-outline" title={t('Nie udało się wczytać asystenta')} text={t('Przeciągnij w dół, aby spróbować ponownie.')} />
          ) : (
            <ActivityIndicator style={{ marginTop: space.xxl }} color={colors.primaryText} />
          )
        ) : (
          <>
            {first ? (
              <MainStep key={first.key} step={first} onChange={load} />
            ) : (
              <Card style={styles.allDone}>
                <Ionicons name="checkmark-circle" size={28} color={colors.success} />
                <View style={{ flex: 1, marginLeft: space.md }}>
                  <Text style={styles.title}>{t('Na dziś wszystko zrobione')}</Text>
                  <Text style={styles.text}>{t('Dodawaj wydatki, a podpowiemy, gdy coś się zmieni.')}</Text>
                </View>
              </Card>
            )}

            {rest.length > 0 ? (
              <Card style={styles.list}>
                <Text style={styles.listTitle}>{t('Następne kroki')}</Text>
                {rest.map((step, i) => (
                  <StepRow key={step.key} step={step} onChange={load} divider={i > 0} />
                ))}
              </Card>
            ) : null}
            {data.locked_count > 0 ? (
              <LockedCard
                title={plural(data.locked_count, ['Jeszcze {n} krok dla Ciebie', 'Jeszcze {n} kroki dla Ciebie', 'Jeszcze {n} kroków dla Ciebie'], ['{n} more step for you', '{n} more steps for you'])}
                text={t('W Cashflo Pro asystent pokazuje całą listę i odpowiada na pytania bez limitu.')}
                onPress={() => router.push(proRoute('assistant'))}
              />
            ) : null}

            <ChecksCard checks={data.checks} />

            <SectionHeader title={t('Cele')} actionLabel={goals.length > 0 ? t('Wszystkie') : undefined} onAction={() => router.push('/(tabs)/goals')} />
            {goals.length === 0 ? (
              <TouchableOpacity activeOpacity={0.8} onPress={() => router.push('/(tabs)/goals')}>
                <Card style={styles.goalEmpty}>
                  <Ionicons name="flag-outline" size={22} color={colors.primaryText} />
                  <Text style={[styles.text, { flex: 1, marginHorizontal: space.md, marginTop: 0 }]}>{t('Na co odkładasz? Ustaw cel, a policzymy, kiedy go osiągniesz.')}</Text>
                  <Ionicons name="chevron-forward" size={18} color={colors.textLight} />
                </Card>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity activeOpacity={0.8} onPress={() => router.push('/(tabs)/goals')}>
                <Card>
                  {goals.slice(0, 3).map((g, i) => (
                    <View key={g.id} style={i > 0 && styles.goalGap}>
                      <View style={styles.goalTop}>
                        <Text style={styles.goalName} numberOfLines={1}>{g.name}</Text>
                        <Text style={[styles.text, tabular, { marginTop: 0 }]}>
                          {formatCurrency(g.current_amount, { hideZeroDecimals: true })} / {formatCurrency(g.target_amount, { hideZeroDecimals: true })}
                        </Text>
                      </View>
                      <ProgressBar value={g.target_amount > 0 ? g.current_amount / g.target_amount : 0} color={colors.primaryText} />
                    </View>
                  ))}
                </Card>
              </TouchableOpacity>
            )}

            <Text style={styles.note}>
              {t('To wyliczenia z Twoich wpisów, a nie doradztwo inwestycyjne. Nic nie trafia do zewnętrznej AI.')}
            </Text>
          </>
        )}
      </ScrollView>
      <AskBar questions={data?.questions ?? []} />
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { paddingHorizontal: space.lg, paddingBottom: space.lg },
    allDone: { flexDirection: 'row', alignItems: 'center' },
    title: { fontSize: 16, fontWeight: '700', color: colors.text },
    text: { fontSize: 14, lineHeight: 20, color: colors.textSecondary, marginTop: 2 },
    list: { paddingBottom: space.xs },
    listTitle: { fontSize: 17, fontWeight: '700', color: colors.text },
    goalEmpty: { flexDirection: 'row', alignItems: 'center' },
    goalGap: { marginTop: space.lg },
    goalTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: space.sm, gap: space.md },
    goalName: { flex: 1, fontSize: 15, fontWeight: '700', color: colors.text },
    note: { fontSize: 13, lineHeight: 18, color: colors.textSecondary, textAlign: 'center', marginTop: space.sm },
  });
