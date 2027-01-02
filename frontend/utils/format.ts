import { format, isToday, isYesterday, isSameYear } from 'date-fns';
import { t, plural, dateLocale, formatMoney, decimalSeparator } from './i18n';

/** 1234.5 -> "1 234,50 zł" in Polish, "€1,234.50" in English (in the user's currency). */
export function formatCurrency(amount: number, options?: { hideZeroDecimals?: boolean }): string {
  return formatMoney(amount, options);
}

/** Amount with + for income and − for expenses. */
export function formatSignedCurrency(amount: number, type: 'income' | 'expense'): string {
  return `${type === 'income' ? '+' : '−'}${formatCurrency(Math.abs(amount))}`;
}

/**
 * Reads an amount typed by the user. Accepts "12,50", "12.50", "1 200" and "1,200.50".
 * Returns NaN when the text is not a valid amount.
 */
export function parseAmount(text: string): number {
  let cleaned = text.replace(/[\s ]/g, '');
  if (decimalSeparator() === '.') {
    cleaned = cleaned.replace(/,(?=\d{3}(\D|$))/g, ''); // "1,200.50" -> "1200.50"
  }
  cleaned = cleaned.replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return NaN;
  return parseFloat(cleaned);
}

/** Amount for an input field: 12.5 -> "12,50" (Polish) or "12.50" (English). */
export function amountToInput(amount: number): string {
  return amount.toFixed(2).replace('.', decimalSeparator());
}

/** Keeps only what can be part of an amount while typing (digits and one decimal separator). */
export function sanitizeAmountInput(text: string): string {
  const sep = decimalSeparator();
  let result = text.replace(/[^\d.,]/g, '').replace(/[.,]/g, sep);
  const first = result.indexOf(sep);
  if (first !== -1) {
    result = result.slice(0, first + 1) + result.slice(first + 1).split(sep).join('').slice(0, 2);
  }
  return result;
}

/**
 * Dates from the server are UTC but may come without a time zone marker.
 * Read them as UTC so they show the right day and time on the phone.
 */
export function parseServerDate(value: string): Date {
  return new Date(/([zZ]|[+-]\d\d:?\d\d)$/.test(value) ? value : `${value}Z`);
}

/** "Dziś", "Wczoraj", "12 października" or "12 października 2025". */
export function formatDayLabel(date: Date): string {
  if (isToday(date)) return t('Dziś');
  if (isYesterday(date)) return t('Wczoraj');
  return format(date, isSameYear(date, new Date()) ? 'd MMMM' : 'd MMMM yyyy', { locale: dateLocale() });
}

/** First letter upper case, the rest as it is: Polish month names stay lower case. */
export const capitalizeFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "Październik 2026" */
export function formatMonthLabel(year: number, month: number): string {
  const label = format(new Date(year, month - 1, 1), 'LLLL yyyy', { locale: dateLocale() });
  return capitalizeFirst(label);
}

/** "12 paź" */
export function formatShortDate(date: Date): string {
  return format(date, 'd MMM', { locale: dateLocale() });
}

/** Turns an error from the server into a message for the user. */
export function apiErrorMessage(error: any, fallback: string): string {
  if (!error?.response) {
    return t('Brak połączenia z serwerem. Sprawdź internet i spróbuj ponownie.');
  }
  const detail = error.response?.data?.detail;
  const known: Record<string, string> = {
    'Too many attempts': t('Za dużo prób. Odczekaj kwadrans i spróbuj ponownie.'),
    'Invalid credentials': t('Nieprawidłowy e-mail lub hasło.'),
    'Email already registered': t('Konto z tym adresem e-mail już istnieje.'),
    'Invalid or expired code': t('Kod jest nieprawidłowy albo wygasł.'),
    'Password reset is not available': t('Reset hasła jest chwilowo niedostępny. Napisz do nas: cashflo2026@gmail.com.'),
    'Could not send e-mail': t('Nie udało się wysłać e-maila. Spróbuj za chwilę.'),
    'Category already exists': t('Taka kategoria już istnieje.'),
    'Receipt image is too large': t('Zdjęcie paragonu jest za duże. Przytnij je i spróbuj ponownie.'),
    'Payments are not configured': t('Płatności są chwilowo niedostępne.'),
    'Could not start payment': t('Nie udało się rozpocząć płatności. Spróbuj ponownie.'),
    'User already has Pro': t('Masz już Cashflo Pro.'),
    'Daily advisor questions are used up': t('Na dziś to wszystkie darmowe pytania. Wróć jutro albo przejdź na Cashflo Pro.'),
    'Category limits are a Pro feature': t('Limity dla kategorii są dostępne w Cashflo Pro.'),
    'Export is a Pro feature': t('Eksport do Excela jest dostępny w Cashflo Pro.'),
    'Import session expired': t('Minęło zbyt dużo czasu od wybrania pliku. Wybierz go jeszcze raz.'),
    'Nothing to import': t('Nie zaznaczono żadnej transakcji do importu.'),
    'Recurring payment not found': t('Ta stała płatność została już usunięta.'),
    'Import error: empty': t('Plik jest pusty.'),
    'Import error: too_large': t('Plik jest za duży (najwyżej 5 MB). Pobierz z banku krótszy okres.'),
    'Import error: old_excel': t('To plik w starym formacie Excela (.xls). Zapisz go jako .xlsx albo .csv i spróbuj ponownie.'),
    'Import error: pdf': t('Wyciągu w PDF nie da się zaimportować. Pobierz z banku historię rachunku w formacie CSV albo Excel.'),
    'Import error: unreadable': t('Nie udało się odczytać pliku. Wybierz plik CSV albo Excel (.xlsx).'),
    'Import error: mapping': t('Wskaż kolumnę z datą i kolumnę z kwotą.'),
    'This payment has changed': t('Ta płatność była już zmieniona. Odświeżyliśmy dane, sprawdź je jeszcze raz.'),
    'Set up the plan first': t('Najpierw podaj stan konta.'),
    'Payday is required': t('Podaj dzień wypłaty albo wybierz, na ile dni mają wystarczyć pieniądze.'),
    'The plan has to end later than today': t('Plan musi kończyć się później niż dziś.'),
    'Shares add up to more than 100%': t('Procenty wszystkich rezerw razem przekraczają 100%.'),
    'The parts are more than the income': t('Suma części jest większa niż wpływ.'),
    "There isn't that much in the reserve": t('W tej rezerwie nie ma tylu pieniędzy.'),
    'The money of this goal is in another account. Move it with a transfer.': t('Pieniądze tego celu są na innym koncie. Użyj przelewu między kontami.'),
    "Currency can't be changed once there are transactions": t('Waluty nie można zmienić, gdy są już transakcje. Kwoty stałyby się nieprawdziwe.'),
    'Choose a later day': t('Wybierz późniejszy dzień.'),
    'Purchase could not be verified': t('Nie udało się potwierdzić zakupu. Jeśli pieniądze zostały pobrane, napisz do nas: cashflo2026@gmail.com.'),
  };
  if (typeof detail === 'string') {
    if (known[detail]) return known[detail];
    if (detail.startsWith('Free users can create')) {
      return detail.includes('goal')
        ? t('W wersji darmowej możesz mieć 1 cel. Przejdź na Pro, aby dodać więcej.')
        : t('W wersji darmowej możesz dodać 3 własne kategorie. Przejdź na Pro, aby dodać więcej.');
    }
    if (detail.startsWith('Free users can have up to')) {
      return t('W wersji darmowej możesz mieć 3 stałe płatności. Przejdź na Pro, aby dodać więcej.');
    }
    if (detail.startsWith('Free users can import')) {
      return t('Darmowy import został już wykorzystany. W Pro importujesz pliki bez limitu.');
    }
  }
  return fallback;
}

/** True when the server refused because the free plan's limit was reached. */
export function isProLimitError(error: any): boolean {
  const detail = error?.response?.data?.detail;
  return (
    error?.response?.status === 403 &&
    typeof detail === 'string' &&
    (detail.startsWith('Free users') || detail.includes('Pro feature') || detail.includes('needs Pro'))
  );
}

/** A calendar day sent by the server as "YYYY-MM-DD" (no time zone): read it as that day, locally. */
export function parseDay(value: string): Date {
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 12, 0, 0);
}

/** "dziś", "jutro", "za 3 dni", or "5 lis". */
export function formatDueDate(date: Date): string {
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const day = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((day.getTime() - start.getTime()) / 86400000);
  if (days === 0) return t('dziś');
  if (days === 1) return t('jutro');
  if (days > 1 && days < 7) return plural(days, ['za {n} dzień', 'za {n} dni', 'za {n} dni'], ['in {n} day', 'in {n} days']);
  return formatShortDate(date);
}

/** "+31%" / "−12%" */
export function formatChange(pct: number): string {
  const value = Math.round(Math.abs(pct) * 100);
  return `${pct >= 0 ? '+' : '−'}${value}%`;
}
