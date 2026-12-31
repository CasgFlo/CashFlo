import React, { useEffect, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { format } from 'date-fns';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, ThemeColors } from '../contexts/ThemeContext';
import { capitalizeFirst, formatCurrency } from '../utils/format';
import { t, dateLocale } from '../utils/i18n';
import { brandText, LogoTile } from '../components/brand';
import { CountUp, easeOut, motionReduced, NATIVE, Rise } from '../components/motion';
import { Card, LetterBubble, ProgressBar, tabular, radius, space } from '../components/ui';

export const WELCOME_SEEN = 'welcomeSeen';

const whole = (n: number) => formatCurrency(Math.round(n), { hideZeroDecimals: true });

/** First start: the home screen with sample numbers, then a panel that rises over it. */
export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const { colors } = useTheme();
  const styles = createStyles(colors);
  const leaving = useRef(false);

  const panel = useRef(new Animated.Value(0)).current; // 0 below the screen, 1 in place
  const lines = useRef([0, 1, 2, 3].map(() => new Animated.Value(0))).current;
  const drag = useRef(new Animated.Value(0)).current;
  const exit = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (motionReduced()) {
      [panel, ...lines].forEach((v) => v.setValue(1));
      return;
    }
    const move = (value: Animated.Value, delay: number) =>
      Animated.timing(value, { toValue: 1, duration: 900, delay, easing: easeOut, useNativeDriver: NATIVE });
    const animation = Animated.parallel([move(panel, 950), ...lines.map((v, i) => move(v, 1090 + i * 80))]);
    animation.start();
    return () => animation.stop();
  }, []);

  const leave = (to: '/auth/register' | '/auth/login') => {
    if (leaving.current) return;
    leaving.current = true;
    AsyncStorage.setItem(WELCOME_SEEN, '1').catch(() => {});
    if (motionReduced()) {
      router.replace(to);
      return;
    }
    Animated.timing(exit, { toValue: 1, duration: 380, useNativeDriver: NATIVE }).start(() => router.replace(to));
  };

  const responder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dy) > 6 && Math.abs(g.dy) > Math.abs(g.dx),
      onPanResponderMove: (_e, g) => drag.setValue(g.dy < 0 ? Math.max(g.dy * 0.2, -24) : g.dy),
      onPanResponderRelease: (_e, g) => {
        if (g.dy > 90) leave('/auth/register');
        else Animated.spring(drag, { toValue: 0, bounciness: 0, useNativeDriver: NATIVE }).start();
      },
      onPanResponderTerminate: () => Animated.spring(drag, { toValue: 0, bounciness: 0, useNativeDriver: NATIVE }).start(),
    })
  ).current;

  const out = exit.interpolate({ inputRange: [0, 1], outputRange: [0, height] });
  const panelY = Animated.add(Animated.add(panel.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }), drag), out);
  const line = (i: number) => ({ transform: [{ translateY: lines[i].interpolate({ inputRange: [0, 1], outputRange: [80, 0] }) }] });

  return (
    <View style={styles.screen}>
      <Animated.View
        style={[styles.preview, { paddingTop: insets.top + space.md, transform: [{ translateY: out }] }]}
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
      >
        <Rise order={0} style={styles.top}>
          <View style={{ flex: 1 }}>
            <Text style={styles.date}>{capitalizeFirst(format(new Date(), 'EEEE, d MMMM', { locale: dateLocale() }))}</Text>
            <Text style={styles.greeting}>{t('Cześć!')}</Text>
          </View>
          <View style={styles.sample}>
            <Text style={styles.sampleText}>{t('Przykładowe dane')}</Text>
          </View>
        </Rise>
        <Rise order={1}>
          <View style={styles.hero}>
            <Text style={styles.heroLabel}>{t('Możesz dziś wydać')}</Text>
            <CountUp value={128} format={whole} style={[styles.heroAmount, tabular]} />
            <Text style={styles.heroText}>{t('Po odjęciu rachunków i oszczędności')}</Text>
          </View>
        </Rise>
        <Rise order={2}>
          <Card>
            <Text style={styles.cardTitle}>{t('Budżet na ten miesiąc')}</Text>
            <Text style={[styles.cardAmount, tabular]}>{t('Zostało {amount}', { amount: whole(1240) })}</Text>
            <ProgressBar value={0.62} color={colors.primaryText} />
          </Card>
        </Rise>
        <Rise order={3}>
          <Card>
            <Text style={styles.cardTitle}>{t('Najbliższe płatności')}</Text>
            {[['Netflix', 49], ['Spotify', 24]].map(([name, amount]) => (
              <View key={name} style={styles.payment}>
                <LetterBubble name={String(name)} size={32} />
                <Text style={styles.paymentName}>{name}</Text>
                <Text style={[styles.paymentAmount, tabular]}>{whole(Number(amount))}</Text>
              </View>
            ))}
          </Card>
        </Rise>
      </Animated.View>

      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.dim, { opacity: Animated.multiply(panel, exit.interpolate({ inputRange: [0, 1], outputRange: [0.18, 0] })) }]} />

      <Animated.View {...responder.panHandlers} style={[styles.panel, { paddingBottom: PANEL_OVERLAP + insets.bottom + space.md, transform: [{ translateY: panelY }] }]}>
        <View style={styles.handle} />
        <View style={styles.clip}>
          <Animated.View style={line(0)}>
            <LogoTile size={60} background="#F8F5ED" mark="#0F6B54" />
          </Animated.View>
        </View>
        <View style={styles.clip}>
          <Animated.Text style={[styles.title, line(1)]} accessibilityRole="header">{t('Witamy\nw Cashflo')}</Animated.Text>
        </View>
        <View style={styles.clip}>
          <Animated.Text style={[styles.text, line(2)]}>{t('Zobacz, dokąd idą Twoje pieniądze.')}</Animated.Text>
        </View>
        <Animated.View style={line(3)}>
          <TouchableOpacity style={styles.start} onPress={() => leave('/auth/register')} activeOpacity={0.85} accessibilityRole="button">
            <Text style={styles.startText}>{t('Zaczynamy')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.login} onPress={() => leave('/auth/login')} accessibilityRole="button">
            <Text style={styles.loginText}>{t('Mam już konto')}</Text>
          </TouchableOpacity>
        </Animated.View>
      </Animated.View>
    </View>
  );
}

// The panel reaches below the screen, so pulling it up never shows a gap
const PANEL_OVERLAP = 40;

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background, overflow: 'hidden' },
    preview: { ...StyleSheet.absoluteFillObject, paddingHorizontal: space.lg },
    top: { flexDirection: 'row', alignItems: 'center', marginBottom: space.lg },
    date: { fontSize: 13, color: colors.textSecondary },
    greeting: { ...brandText, fontSize: 28, color: colors.text, letterSpacing: -0.7, marginTop: 2 },
    sample: { backgroundColor: colors.surfaceAlt, borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 5 },
    sampleText: { fontSize: 12, fontWeight: '600', color: colors.textSecondary },
    hero: { backgroundColor: colors.primary, borderRadius: radius.lg, padding: space.xl, marginBottom: space.md },
    heroLabel: { color: colors.onPrimary, fontSize: 16, fontWeight: '700' },
    heroAmount: { ...brandText, color: colors.onPrimary, fontSize: 56, lineHeight: 66, letterSpacing: -1.6, marginTop: 2 },
    heroText: { color: colors.onPrimary, fontSize: 14, marginTop: 2 },
    cardTitle: { fontSize: 15, fontWeight: '700', color: colors.text },
    cardAmount: { fontSize: 22, fontWeight: '800', color: colors.text, marginTop: space.sm, marginBottom: space.md },
    payment: { flexDirection: 'row', alignItems: 'center', paddingTop: space.md },
    paymentName: { flex: 1, fontSize: 14, fontWeight: '600', color: colors.text, marginLeft: space.sm },
    paymentAmount: { fontSize: 14, fontWeight: '700', color: colors.text },
    dim: { backgroundColor: '#0A1410' },
    panel: {
      position: 'absolute',
      left: 0,
      right: 0,
      bottom: -PANEL_OVERLAP,
      backgroundColor: colors.primary,
      borderTopLeftRadius: 32,
      borderTopRightRadius: 32,
      paddingHorizontal: space.xl,
      paddingTop: space.md,
      elevation: 16,
      shadowColor: '#0A1410',
      shadowOffset: { width: 0, height: -10 },
      shadowOpacity: 0.2,
      shadowRadius: 30,
    },
    handle: { width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.35)', alignSelf: 'center', marginBottom: space.lg },
    clip: { overflow: 'hidden' },
    title: { ...brandText, color: colors.onPrimary, fontSize: 48, lineHeight: 53, letterSpacing: -1.8, marginTop: space.md, paddingBottom: 6 },
    text: { color: colors.onPrimary, fontSize: 17, lineHeight: 24, marginTop: space.xs, marginBottom: space.xl },
    start: { minHeight: 56, borderRadius: radius.md, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
    startText: { fontSize: 17, fontWeight: '700', color: '#0A4F3E' },
    login: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    loginText: { fontSize: 16, fontWeight: '600', color: colors.onPrimary },
  });
