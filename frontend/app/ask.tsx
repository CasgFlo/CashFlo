import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, ThemeColors } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import api from '../utils/api';
import { advisorUrl } from '../utils/plan';
import { AdvisorOverview, AdvisorReply } from '../utils/types';
import { apiErrorMessage } from '../utils/format';
import { Questions, useAdvisorAction } from '../components/Advisor';
import { LogoTile } from '../components/brand';
import { Rise } from '../components/motion';
import { Button, ScreenHeader, radius, space } from '../components/ui';
import { t, plural, maskAmounts } from '../utils/i18n';
import { proRoute } from '../utils/events';

interface Exchange {
  id: number;
  question: string;
  reply?: AdvisorReply;
  error?: string;
  needsPro?: boolean;
}

// The conversation lasts until the app is closed; it is never stored
let kept: { user: string; items: Exchange[] } = { user: '', items: [] };
let nextId = 1;

export default function AskScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { user } = useAuth();
  const styles = createStyles(colors);
  const { q } = useLocalSearchParams<{ q?: string }>();
  const scroll = useRef<ScrollView>(null);
  const asked = useRef(false);
  const { run } = useAdvisorAction();

  const [items, setItems] = useState<Exchange[]>(kept.user === user?.id ? kept.items : []);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    kept = { user: user?.id ?? '', items: items.filter((i) => i.reply) };
    const timer = setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 60);
    return () => clearTimeout(timer);
  }, [items]);

  const ask = useCallback(async (question: string) => {
    const clean = question.trim();
    if (!clean) return;
    const id = nextId++;
    setText('');
    setBusy(true);
    setItems((current) => [...current, { id, question: clean }]);
    const finish = (patch: Partial<Exchange>) => setItems((current) => current.map((i) => (i.id === id ? { ...i, ...patch } : i)));
    try {
      const reply: AdvisorReply = (await api.post(advisorUrl('/ask'), { question: clean })).data;
      setLeft(reply.questions_left);
      finish({ reply });
    } catch (error: any) {
      finish({ error: apiErrorMessage(error, t('Nie udało się policzyć. Spróbuj ponownie.')), needsPro: error?.response?.status === 403 });
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    api.get(advisorUrl())
      .then((res) => {
        const overview: AdvisorOverview = res.data;
        setSuggestions(overview.questions);
        setLeft((current) => current ?? overview.questions_left);
      })
      .catch(() => {});
    if (q && !asked.current) {
      asked.current = true;
      ask(q);
    }
  }, []);

  // Amounts from the server hold a hard space, typed ones an ordinary one
  const plain = (text: string) => text.replace(/\s+/g, ' ').toLowerCase();
  const openSuggestions = suggestions.filter((s) => !items.some((i) => plain(i.question) === plain(s)));

  return (
    <KeyboardAvoidingView style={[styles.screen, { paddingTop: insets.top }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={{ paddingHorizontal: space.lg }}>
        <ScreenHeader title={t('Zapytaj asystenta')} onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/advisor'))} />
      </View>
      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={styles.thread} keyboardShouldPersistTaps="handled">
        <View style={styles.intro}>
          <LogoTile size={44} background={colors.primary} mark={colors.onPrimary} />
          <Text style={styles.introText}>
            {t('Zapytaj o zakup, wydatki, rachunki albo oszczędzanie. Odpowiadam na podstawie Twoich wpisów i nie zapisuję pytań.')}
          </Text>
        </View>

        {items.map((item) => (
          <View key={item.id}>
            <View style={styles.mine}>
              <Text style={styles.mineText}>{item.question}</Text>
            </View>
            {item.reply ? (
              <Rise from={24} style={styles.reply}>
                <Text style={styles.replyTitle}>{maskAmounts(item.reply.title)}</Text>
                {item.reply.lines.map((line, i) => (
                  <Text key={i} style={styles.replyText}>{maskAmounts(line)}</Text>
                ))}
                {item.reply.action ? (
                  <Button title={item.reply.action.label} variant="secondary" onPress={() => run(item.reply!.action!)} style={styles.replyButton} />
                ) : null}
              </Rise>
            ) : item.error ? (
              <View style={styles.reply}>
                <Text style={styles.replyText}>{item.error}</Text>
                <Button
                  title={item.needsPro ? t('Zobacz Cashflo Pro') : t('Spróbuj ponownie')}
                  variant="secondary"
                  onPress={() => {
                    if (item.needsPro) {
                      router.push(proRoute('assistant'));
                      return;
                    }
                    setItems((current) => current.filter((i) => i.id !== item.id));
                    ask(item.question);
                  }}
                  style={styles.replyButton}
                />
              </View>
            ) : (
              <View style={[styles.reply, styles.counting]}>
                <ActivityIndicator size="small" color={colors.primaryText} />
                <Text style={[styles.replyText, { marginTop: 0, marginLeft: space.sm }]}>{t('Liczę…')}</Text>
              </View>
            )}
          </View>
        ))}
      </ScrollView>

      {openSuggestions.length > 0 && left !== 0 ? (
        <Questions questions={openSuggestions} onPick={ask} disabled={busy} />
      ) : null}

      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md }]}>
        {left !== null ? (
          <Text style={styles.left}>
            {left === 0 ? t('Kolejne darmowe pytania jutro') : plural(left, ['Dziś zostało {n} pytanie', 'Dziś zostały {n} pytania', 'Dziś zostało {n} pytań'], ['{n} question left today', '{n} questions left today'])}
          </Text>
        ) : null}
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            placeholder={t('Napisz pytanie')}
            placeholderTextColor={colors.textLight}
            maxLength={200}
            returnKeyType="send"
            onSubmitEditing={() => !busy && ask(text)}
            submitBehavior="submit"
            autoFocus={!q && items.length === 0}
            accessibilityLabel={t('Twoje pytanie')}
          />
          <TouchableOpacity
            style={[styles.send, (!text.trim() || busy) && { opacity: 0.4 }]}
            onPress={() => ask(text)}
            disabled={!text.trim() || busy}
            accessibilityRole="button"
            accessibilityLabel={t('Wyślij')}
          >
            <Ionicons name="arrow-up" size={22} color={colors.onPrimary} />
          </TouchableOpacity>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    thread: { paddingHorizontal: space.lg, paddingBottom: space.lg },
    intro: { flexDirection: 'row', alignItems: 'center', marginTop: space.sm, marginBottom: space.md },
    introText: { flex: 1, fontSize: 14, lineHeight: 20, color: colors.textSecondary, marginLeft: space.md },
    mine: { alignSelf: 'flex-end', maxWidth: '85%', backgroundColor: colors.primary, borderRadius: radius.lg, borderBottomRightRadius: 6, paddingHorizontal: space.lg, paddingVertical: space.md, marginTop: space.md },
    mineText: { fontSize: 16, lineHeight: 22, color: colors.onPrimary },
    reply: {
      alignSelf: 'flex-start',
      maxWidth: '92%',
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: radius.lg,
      borderBottomLeftRadius: 6,
      padding: space.lg,
      marginTop: space.sm,
    },
    counting: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.md },
    replyTitle: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: colors.text },
    replyText: { fontSize: 15, lineHeight: 22, color: colors.text, marginTop: 6 },
    replyButton: { marginTop: space.md, minHeight: 46 },
    footer: { paddingHorizontal: space.lg, paddingTop: space.xs },
    left: { fontSize: 13, color: colors.textSecondary, textAlign: 'center', marginBottom: space.sm },
    inputRow: { flexDirection: 'row', alignItems: 'center' },
    input: {
      flex: 1,
      minWidth: 0,
      minHeight: 50,
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderWidth: 1,
      borderRadius: 25,
      paddingHorizontal: space.lg,
      fontSize: 16,
      color: colors.text,
      marginRight: space.sm,
    },
    send: { width: 50, height: 50, borderRadius: 25, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  });
