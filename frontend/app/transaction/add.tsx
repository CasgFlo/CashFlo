import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
  Image,
  Modal,
} from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateTimePicker from '@react-native-community/datetimepicker';
import * as ImagePicker from 'expo-image-picker';
import { isToday, isYesterday, subDays, format } from 'date-fns';
import { useTheme, ThemeColors } from '../../contexts/ThemeContext';
import api from '../../utils/api';
import { Account, Category, Transaction } from '../../utils/types';
import { isoDay, newOp, withClock } from '../../utils/plan';
import { parseAmount, sanitizeAmountInput, apiErrorMessage, parseServerDate, isProLimitError, amountToInput, parseDay } from '../../utils/format';
import { confirmAction, showMessage } from '../../utils/confirm';
import { promptPro } from '../../utils/pro';
import { cancelTodaysReminder } from '../../utils/reminders';
import { looksLikeSubscription } from '../../utils/subscriptions';
import { frequentTransactions, usualCategory, Frequent } from '../../utils/frequent';
import { brandText } from '../../components/brand';
import { ScreenHeader, SegmentedControl, Chip, Button, space, radius, tabular, Toggle } from '../../components/ui';
import { t, dateLocale, currencySymbol } from '../../utils/i18n';
import { proRoute } from '../../utils/events';

type TxType = 'expense' | 'income';
const MAX_RECEIPT_CHARS = 2_400_000; // the server accepts up to 2.5 MB

/** A picked day stored at noon local time, so time zones never move it to another day. */
const atNoon = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12, 0, 0);

export default function AddTransactionScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id?: string; amount?: string; type?: string; day?: string; description?: string; repeat?: string }>();
  const editId = typeof params.id === 'string' && params.id ? params.id : null;
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = createStyles(colors);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // A price checked before the purchase comes filled in; saving it is still up to the person
  const [amount, setAmount] = useState(() => (Number(params.amount) > 0 ? amountToInput(Number(params.amount)).replace(/[.,]00$/, '') : ''));
  const [type, setType] = useState<TxType>(params.type === 'income' ? 'income' : 'expense');
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [account, setAccount] = useState<string | null>(null); // null: the main account
  const [business, setBusiness] = useState(false);
  const op = useRef(newOp());
  const [category, setCategory] = useState('');
  const [description, setDescription] = useState(params.description ?? '');
  const [date, setDate] = useState<Date>(() => (params.day && params.day !== isoDay(new Date()) ? parseDay(params.day) : new Date()));
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [isRecurring, setIsRecurring] = useState(params.repeat === '1');
  // null = not chosen yet: guessed from the name and category (Netflix, Spotify, Rozrywka...)
  const [subscriptionChoice, setSubscriptionChoice] = useState<boolean | null>(null);
  const isSubscription = type === 'expense' && (subscriptionChoice ?? looksLikeSubscription(description, category));
  const [receiptImage, setReceiptImage] = useState<string | null>(null);
  const [receiptChanged, setReceiptChanged] = useState(false);
  const [original, setOriginal] = useState<Transaction | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [history, setHistory] = useState<Transaction[]>([]);
  // Once a category is tapped, the app stops guessing it from the description
  const [categoryChosen, setCategoryChosen] = useState(!!editId);

  const filteredCategories = useMemo(() => {
    const list = categories.filter((c) => (c.type || 'expense') === type);
    // Put "Wypłata" first for income
    if (type === 'income') list.sort((a, b) => (a.name === t('Wypłata') ? -1 : b.name === t('Wypłata') ? 1 : 0));
    return list;
  }, [categories, type]);

  const frequent = useMemo(() => frequentTransactions(history, type), [history, type]);

  useEffect(() => {
    load();
    // For the one-tap suggestions; the form works without them
    if (!editId) api.get(withClock('/accounts')).then((res) => setAccounts((res.data.accounts as Account[]).filter((a) => a.purpose !== 'excluded'))).catch(() => {});
    if (!editId) api.get('/transactions?limit=100').then((res) => setHistory(res.data)).catch(() => {});
  }, []);

  const changeDescription = (value: string) => {
    setDescription(value);
    if (categoryChosen) return;
    const usual = usualCategory(history, value, type);
    if (usual && filteredCategories.some((c) => c.name === usual)) setCategory(usual);
  };

  const fillFrequent = (item: Frequent) => {
    setDescription(item.description);
    setCategory(item.category);
    if (item.amount !== null && !amount) setAmount(amountToInput(item.amount));
    setError(null);
  };

  const load = async () => {
    try {
      const [categoriesRes, txRes] = await Promise.all([
        api.get('/categories'),
        editId ? api.get(`/transactions/${editId}`) : Promise.resolve(null),
      ]);
      const cats: Category[] = categoriesRes.data;
      setCategories(cats);

      if (txRes) {
        const tx: Transaction = txRes.data;
        setOriginal(tx);
        setType(tx.type);
        setAmount(amountToInput(tx.amount));
        setCategory(tx.category);
        setDescription(tx.description || '');
        setDate(parseServerDate(tx.date));
        setReceiptImage(tx.receipt_image || null);
      } else {
        const list = cats.filter((c) => (c.type || 'expense') === type);
        const first = (type === 'income' && list.find((c) => c.name === t('Wypłata'))) || list[0];
        if (first) setCategory(first.name);
      }
    } catch (e) {
      setError(apiErrorMessage(e, editId ? t('Nie udało się wczytać transakcji.') : t('Nie udało się wczytać kategorii.')));
    } finally {
      setLoading(false);
    }
  };

  const changeType = (value: TxType) => {
    setType(value);
    const first = categories.filter((c) => (c.type || 'expense') === value);
    const pick = value === 'income' ? first.find((c) => c.name === t('Wypłata')) || first[0] : first[0];
    setCategory(pick ? pick.name : '');
  };

  // ----- receipt -----
  const applyPickedImage = (result: ImagePicker.ImagePickerResult) => {
    if (result.canceled || !result.assets[0]?.base64) return;
    const dataUrl = `data:image/jpeg;base64,${result.assets[0].base64}`;
    if (dataUrl.length > MAX_RECEIPT_CHARS) {
      showMessage(t('Zdjęcie jest za duże'), t('Przytnij zdjęcie do samego paragonu i spróbuj ponownie.'));
      return;
    }
    setReceiptImage(dataUrl);
    setReceiptChanged(true);
  };

  const pickImage = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      showMessage(t('Brak dostępu'), t('Pozwól aplikacji na dostęp do zdjęć w ustawieniach telefonu.'));
      return;
    }
    applyPickedImage(
      await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, quality: 0.4, base64: true })
    );
  };

  const takePhoto = async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      showMessage(t('Brak dostępu'), t('Pozwól aplikacji na dostęp do aparatu w ustawieniach telefonu.'));
      return;
    }
    applyPickedImage(await ImagePicker.launchCameraAsync({ allowsEditing: true, quality: 0.4, base64: true }));
  };

  const addReceipt = () => {
    if (Platform.OS === 'web') {
      pickImage();
      return;
    }
    Alert.alert(t('Dodaj paragon'), undefined, [
      { text: t('Zrób zdjęcie'), onPress: takePhoto },
      { text: t('Wybierz z galerii'), onPress: pickImage },
      { text: t('Anuluj'), style: 'cancel' },
    ]);
  };

  const removeReceipt = () => {
    setReceiptImage(null);
    setReceiptChanged(true);
  };

  // ----- save / delete -----
  const handleSubmit = async () => {
    setError(null);
    const value = parseAmount(amount);
    if (!Number.isFinite(value) || value <= 0) {
      setError(t('Wpisz kwotę, np. 25 albo 12,50.'));
      return;
    }
    if (!category) {
      setError(t('Wybierz kategorię.'));
      return;
    }
    setSaving(true);
    try {
      if (editId) {
        const payload: Record<string, any> = {
          amount: value,
          type,
          category,
          description: description.trim(),
          date: date.toISOString(),
          local_day: isoDay(date),
        };
        if (receiptChanged) {
          if (receiptImage) payload.receipt_image = receiptImage;
          else payload.remove_receipt = true;
        }
        await api.put(`/transactions/${editId}`, payload);
      } else {
        const made = await api.post('/transactions', {
          local_day: isoDay(date),
          account_id: account,
          business: type === 'income' && business,
          op_id: op.current,
          amount: value,
          type,
          category,
          description: description.trim(),
          date: date.toISOString(),
          is_recurring: isRecurring,
          recurring_day: isRecurring ? date.getDate() : null,
          is_subscription: isRecurring ? isSubscription : null,
          receipt_image: receiptImage,
        });
        if (isToday(date)) cancelTodaysReminder();
        if (type === 'income' && business) {
          router.replace({ pathname: '/income/divide', params: { id: made.data.id } });
          return;
        }
      }
      router.back();
    } catch (e) {
      if (isProLimitError(e)) {
        promptPro(
          t('W wersji darmowej możesz mieć 3 stałe płatności. Wyłącz „Powtarzaj co miesiąc” albo przejdź na Cashflo Pro.'),
          () => router.push(proRoute('recurring'))
        );
      } else {
        setError(apiErrorMessage(e, t('Nie udało się zapisać transakcji. Spróbuj ponownie.')));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    if (!editId) return;
    const extra = original?.recurring_id || original?.is_recurring
      ? t(' Ta transakcja pochodzi ze stałej płatności. Kolejne nadal będą dodawane; wyłączysz je w Stałych płatnościach.')
      : '';
    confirmAction(t('Usuń transakcję'), `${t('Tego nie da się cofnąć.')}${extra}`, t('Usuń'), async () => {
      setDeleting(true);
      try {
        await api.delete(`/transactions/${editId}`);
        router.back();
      } catch (e) {
        setError(apiErrorMessage(e, t('Nie udało się usunąć transakcji.')));
        setDeleting(false);
      }
    });
  };

  // ----- date -----
  const yesterday = subDays(new Date(), 1);
  const dateMode = isToday(date) ? 'today' : isYesterday(date) ? 'yesterday' : 'other';
  const onPickDate = (_event: any, picked?: Date) => {
    if (Platform.OS === 'android') setShowDatePicker(false);
    if (picked) setDate(isToday(picked) ? new Date() : atNoon(picked));
  };

  if (loading) {
    return (
      <View style={[styles.screen, styles.center]}>
        <ActivityIndicator size="large" color={colors.primaryText} />
      </View>
    );
  }

  const typeColor = type === 'income' ? colors.income : colors.expense;
  const categoryMissing = !!category && !filteredCategories.some((c) => c.name === category);

  return (
    <KeyboardAvoidingView style={[styles.screen, { paddingTop: insets.top }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: space.xl }]} keyboardShouldPersistTaps="handled">
        <ScreenHeader
          title={editId ? t('Edytuj transakcję') : t('Nowa transakcja')}
          icon="close"
          onBack={() => router.back()}
          right={
            editId ? (
              <TouchableOpacity onPress={handleDelete} disabled={deleting} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} accessibilityLabel={t('Usuń transakcję')}>
                {deleting ? <ActivityIndicator color={colors.error} /> : <Ionicons name="trash-outline" size={22} color={colors.error} />}
              </TouchableOpacity>
            ) : undefined
          }
        />

        <SegmentedControl<TxType>
          value={type}
          onChange={changeType}
          options={[
            { value: 'expense', label: t('Wydatek'), color: colors.expense },
            { value: 'income', label: t('Przychód'), color: colors.income },
          ]}
        />

        {/* Amount */}
        <View style={styles.amountBox}>
          <Text style={[styles.amountSign, { color: typeColor }]}>{type === 'income' ? '+' : '−'}</Text>
          <TextInput
            style={[styles.amountInput, tabular, { color: colors.text, width: Math.max((amount || amountToInput(0)).length, 2) * 28 + 12 }]}
            placeholder={amountToInput(0)}
            value={amount}
            onChangeText={(value) => {
              setAmount(sanitizeAmountInput(value));
              setError(null);
            }}
            keyboardType="decimal-pad"
            autoFocus={!editId}
            placeholderTextColor={colors.textLight}
            accessibilityLabel={t('Kwota')}
          />
          <Text style={styles.amountCurrency}>{currencySymbol()}</Text>
        </View>

        {/* What is added most often, in one tap */}
        {frequent.length > 0 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.frequent} contentContainerStyle={styles.frequentRow} keyboardShouldPersistTaps="handled">
            {frequent.map((item) => {
              const known = categories.find((c) => c.name === item.category);
              return (
                <Chip
                  key={item.description}
                  label={item.description}
                  icon={(known?.icon as any) || 'repeat'}
                  color={known?.color}
                  selected={description.trim().toLowerCase() === item.description.toLowerCase()}
                  onPress={() => fillFrequent(item)}
                />
              );
            })}
          </ScrollView>
        ) : null}

        {/* Category */}
        <View style={styles.labelRow}>
          <Text style={styles.label}>{t('Kategoria')}</Text>
          <TouchableOpacity onPress={() => router.push('/categories/manage')} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Text style={styles.labelAction}>{t('Zarządzaj')}</Text>
          </TouchableOpacity>
        </View>
        <View style={styles.chips}>
          {categoryMissing ? <Chip label={category} selected onPress={() => {}} /> : null}
          {filteredCategories.map((c) => (
            <Chip
              key={c.id}
              label={c.name}
              icon={c.icon as any}
              color={c.color}
              selected={category === c.name}
              onPress={() => {
                setCategory(c.name);
                setCategoryChosen(true);
              }}
            />
          ))}
        </View>

        {/* Date */}
        <Text style={styles.label}>{t('Data')}</Text>
        <View style={styles.chips}>
          <Chip label={t('Dziś')} selected={dateMode === 'today'} onPress={() => setDate(new Date())} />
          <Chip label={t('Wczoraj')} selected={dateMode === 'yesterday'} onPress={() => setDate(atNoon(yesterday))} />
          {Platform.OS !== 'web' ? (
            <Chip
              label={dateMode === 'other' ? format(date, 'd MMMM yyyy', { locale: dateLocale() }) : t('Inny dzień')}
              icon="calendar-outline"
              selected={dateMode === 'other'}
              onPress={() => setShowDatePicker(true)}
            />
          ) : null}
        </View>
        {showDatePicker && Platform.OS === 'android' ? (
          <DateTimePicker value={date} mode="date" maximumDate={new Date()} onChange={onPickDate} />
        ) : null}

        {accounts.length > 0 ? (
          <>
            <Text style={styles.label}>{type === 'income' ? t('Na które konto?') : t('Z którego konta?')}</Text>
            <View style={styles.chips}>
              <Chip label={t('Główne konto')} selected={account === null} onPress={() => setAccount(null)} />
              {accounts.map((a) => <Chip key={a.id} label={a.name} selected={account === a.id} onPress={() => setAccount(a.id)} />)}
            </View>
          </>
        ) : null}

        {/* Description */}
        <Text style={styles.label}>{t('Opis (opcjonalnie)')}</Text>
        <TextInput
          style={styles.textInput}
          placeholder={type === 'income' ? t('np. pensja za październik') : t('np. zakupy w Lidlu')}
          value={description}
          onChangeText={changeDescription}
          maxLength={500}
          placeholderTextColor={colors.textLight}
        />

        {!editId && type === 'income' && !isRecurring ? (
          <View style={[styles.optionCard, styles.optionRow]}>
            <Ionicons name="briefcase-outline" size={22} color={colors.primaryText} />
            <View style={styles.optionText}>
              <Text style={styles.optionTitle}>{t('To wpływ firmowy')}</Text>
              <Text style={styles.optionSubtitle}>{t('Zaproponujemy podział na podatki i koszty.')}</Text>
            </View>
            <Toggle value={business} onChange={setBusiness} label={t('To wpływ firmowy')} />
          </View>
        ) : null}
        {editId && original?.type === 'income' && original.business && !original.divided ? (
          <Button title={t('Podziel wpływ na rezerwy')} icon="git-compare-outline" variant="secondary" onPress={() => router.replace({ pathname: '/income/divide', params: { id: editId } })} style={{ marginTop: space.lg }} />
        ) : null}

        {/* Recurring (only when adding) */}
        {!editId ? (
          <View style={styles.optionCard}>
            <View style={styles.optionRow}>
              <Ionicons name="repeat" size={22} color={colors.primaryText} />
              <View style={styles.optionText}>
                <Text style={styles.optionTitle}>{t('Powtarzaj co miesiąc')}</Text>
                <Text style={styles.optionSubtitle}>
                  {isRecurring
                    ? type === 'income'
                    ? t('Każdego miesiąca {day}. dnia zapytamy, czy wpłynęło.', { day: date.getDate() })
                    : t('Kolejne płatności dodamy same, {day}. dnia każdego miesiąca.', { day: date.getDate() })
                    : t('Np. czynsz, abonament, pensja')}
                </Text>
              </View>
              <Toggle value={isRecurring} onChange={setIsRecurring} label={t('Powtarzaj co miesiąc')} />
            </View>
            {isRecurring && type === 'expense' ? (
              <View style={[styles.optionRow, styles.optionDivider]}>
                <Ionicons name="play-circle-outline" size={22} color={colors.primaryText} />
                <View style={styles.optionText}>
                  <Text style={styles.optionTitle}>{t('To subskrypcja')}</Text>
                  <Text style={styles.optionSubtitle}>{t('Np. Netflix, Spotify, siłownia. Pokażemy, ile kosztują w roku.')}</Text>
                </View>
                <Toggle value={isSubscription} onChange={setSubscriptionChoice} label={t('To subskrypcja')} />
              </View>
            ) : null}
          </View>
        ) : original?.recurring_id || original?.is_recurring || original?.recurring_parent_id ? (
          <TouchableOpacity style={[styles.optionCard, styles.optionRow]} onPress={() => router.push('/recurring')} activeOpacity={0.7}>
            <Ionicons name="repeat" size={20} color={colors.textSecondary} />
            <Text style={[styles.optionSubtitle, { flex: 1, marginLeft: space.md }]}>
              {t('Część stałej płatności. Zmiany dotyczą tylko tego wpisu.')}
            </Text>
            <Text style={styles.manageLink}>{t('Zarządzaj')}</Text>
          </TouchableOpacity>
        ) : null}

        {/* Receipt */}
        <Text style={styles.label}>{t('Paragon')}</Text>
        {receiptImage ? (
          <View>
            <Image source={{ uri: receiptImage }} style={styles.receiptImage} resizeMode="cover" accessibilityLabel={t('Zdjęcie paragonu')} />
            <TouchableOpacity style={styles.removeReceipt} onPress={removeReceipt} accessibilityLabel={t('Usuń zdjęcie paragonu')}>
              <Ionicons name="close" size={18} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
        ) : (
          <TouchableOpacity style={styles.addReceipt} onPress={addReceipt}>
            <Ionicons name="camera-outline" size={22} color={colors.primaryText} />
            <Text style={styles.addReceiptText}>{t('Dodaj zdjęcie paragonu')}</Text>
          </TouchableOpacity>
        )}

      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + space.md }]}>
        {error ? <Text style={styles.errorText}>{error}</Text> : null}
        <Button
          title={editId ? t('Zapisz zmiany') : type === 'income' ? t('Dodaj przychód') : t('Dodaj wydatek')}
          onPress={handleSubmit}
          loading={saving}
        />
      </View>

      {/* iOS date picker */}
      {Platform.OS === 'ios' ? (
        <Modal visible={showDatePicker} transparent animationType="slide" onRequestClose={() => setShowDatePicker(false)}>
          <View style={styles.overlay}>
            <View style={[styles.sheet, { paddingBottom: insets.bottom + space.lg }]}>
              <View style={styles.sheetHeader}>
                <Text style={styles.sheetTitle}>{t('Wybierz dzień')}</Text>
                <TouchableOpacity onPress={() => setShowDatePicker(false)}>
                  <Text style={styles.sheetDone}>{t('Gotowe')}</Text>
                </TouchableOpacity>
              </View>
              <DateTimePicker value={date} mode="date" display="inline" maximumDate={new Date()} onChange={onPickDate} locale="pl-PL" />
            </View>
          </View>
        </Modal>
      ) : null}

    </KeyboardAvoidingView>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    center: { alignItems: 'center', justifyContent: 'center' },
    content: { paddingHorizontal: space.lg },
    amountBox: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: space.xl,
    },
    amountSign: { fontSize: 34, fontWeight: '700', marginRight: 4 },
    frequent: { marginHorizontal: -space.lg, flexGrow: 0 },
    frequentRow: { paddingHorizontal: space.lg },
    amountInput: { ...brandText, fontSize: 48, flexShrink: 1, textAlign: 'center', paddingVertical: 0, paddingHorizontal: 0 },
    amountCurrency: { fontSize: 24, fontWeight: '700', color: colors.textSecondary, marginLeft: 6 },
    labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    label: { fontSize: 14, fontWeight: '700', color: colors.textSecondary, marginTop: space.lg, marginBottom: space.sm },
    labelAction: { fontSize: 14, fontWeight: '600', color: colors.primaryText, marginTop: space.lg, marginBottom: space.sm },
    chips: { flexDirection: 'row', flexWrap: 'wrap' },
    textInput: {
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: space.lg,
      paddingVertical: 14,
      fontSize: 16,
      color: colors.text,
    },
    optionCard: {
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      padding: space.lg,
      marginTop: space.lg,
    },
    optionRow: { flexDirection: 'row', alignItems: 'center' },
    optionDivider: { borderTopWidth: 1, borderTopColor: colors.divider, marginTop: space.md, paddingTop: space.md },
    optionText: { flex: 1, marginHorizontal: space.md },
    optionTitle: { fontSize: 15, fontWeight: '600', color: colors.text },
    optionSubtitle: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
    manageLink: { fontSize: 14, fontWeight: '700', color: colors.primaryText, marginLeft: space.sm },
    receiptImage: { width: '100%', height: 200, borderRadius: radius.md, backgroundColor: colors.surfaceAlt },
    removeReceipt: {
      position: 'absolute',
      top: space.sm,
      right: space.sm,
      width: 32,
      height: 32,
      borderRadius: 16,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    addReceipt: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 56,
      borderRadius: radius.md,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    addReceiptText: { fontSize: 15, fontWeight: '600', color: colors.primaryText, marginLeft: space.sm },
    footer: { paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.background, borderTopWidth: 1, borderTopColor: colors.divider },
    errorText: { color: colors.error, fontSize: 14, marginBottom: space.md },
    overlay: { flex: 1, backgroundColor: colors.overlay, justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.background,
      borderTopLeftRadius: radius.lg,
      borderTopRightRadius: radius.lg,
      paddingHorizontal: space.lg,
      paddingTop: space.lg,
    },
    sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
    sheetTitle: { fontSize: 18, fontWeight: '800', color: colors.text },
    sheetDone: { fontSize: 16, fontWeight: '700', color: colors.primaryText },
  });
