/**
 * Translations and money formatting for the whole app.
 *
 * Texts are written in Polish in the code and wrapped in t(text). For English the Polish text is
 * looked up in locales/en.ts; a text that is missing there is shown in Polish.
 * Placeholders: t(text, { name }) with "{name}" in the text — the same {name} must appear in the English text.
 * `npm run check-translations` (also run in CI) lists texts that have no English version.
 */
import { enUS, pl as plLocale } from 'date-fns/locale';
import en from '../locales/en';

export type Language = 'pl' | 'en';
export const LANGUAGES: { code: Language; name: string }[] = [
  { code: 'pl', name: 'Polski' },
  { code: 'en', name: 'English' },
];

/** Currencies to choose from, with names in the user's language. */
export const currencies = (): { code: string; name: string }[] => [
  { code: 'PLN', name: t('Złoty polski') },
  { code: 'EUR', name: t('Euro') },
  { code: 'USD', name: t('Dolar amerykański') },
  { code: 'GBP', name: t('Funt brytyjski') },
  { code: 'CHF', name: t('Frank szwajcarski') },
  { code: 'CZK', name: t('Korona czeska') },
  { code: 'SEK', name: t('Korona szwedzka') },
  { code: 'NOK', name: t('Korona norweska') },
  { code: 'DKK', name: t('Korona duńska') },
  { code: 'CAD', name: t('Dolar kanadyjski') },
  { code: 'AUD', name: t('Dolar australijski') },
  { code: 'UAH', name: t('Hrywna ukraińska') },
];

const SYMBOLS: Record<string, string> = { PLN: 'zł', EUR: '€', USD: '$', GBP: '£', CAD: 'CA$', AUD: 'A$', UAH: '₴' };
// Symbols written before the amount in English ("€12.50"); everything else goes after it
const PREFIX_IN_ENGLISH = new Set(['EUR', 'USD', 'GBP', 'CAD', 'AUD']);

const REGION_CURRENCY: Record<string, string> = {
  PL: 'PLN', US: 'USD', GB: 'GBP', CH: 'CHF', CZ: 'CZK', SE: 'SEK', NO: 'NOK', DK: 'DKK',
  CA: 'CAD', AU: 'AUD', UA: 'UAH', IE: 'EUR', DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR',
  NL: 'EUR', BE: 'EUR', AT: 'EUR', PT: 'EUR', FI: 'EUR', GR: 'EUR', SK: 'EUR', LT: 'EUR', LV: 'EUR',
  EE: 'EUR', SI: 'EUR', HR: 'EUR', LU: 'EUR', MT: 'EUR', CY: 'EUR',
};

function deviceLocale(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || '';
  } catch {
    return '';
  }
}

/** Polish for phones set to Polish, English for everything else. */
export function detectLanguage(): Language {
  return deviceLocale().toLowerCase().startsWith('pl') ? 'pl' : 'en';
}

/** Currency of the phone's region ("en-GB" -> GBP); euro when the region is unknown. */
export function detectCurrency(): string {
  const locale = deviceLocale();
  const region = locale.split(/[-_]/).find((part, i) => i > 0 && /^[A-Z]{2}$/.test(part));
  if (region && REGION_CURRENCY[region]) return REGION_CURRENCY[region];
  return locale.toLowerCase().startsWith('pl') ? 'PLN' : 'EUR';
}

let language: Language = detectLanguage();
let currency: string = language === 'pl' ? 'PLN' : detectCurrency();

export const getLanguage = () => language;
export const getCurrency = () => currency;
export function applyPreferences(next: { language?: Language | null; currency?: string | null }) {
  if (next.language === 'pl' || next.language === 'en') language = next.language;
  if (next.currency && /^[A-Z]{3}$/.test(next.currency)) currency = next.currency;
}

// Amounts shown as dots, for using the app on a bus. A phone setting, not an account one.
let amountsHidden = false;
export const areAmountsHidden = () => amountsHidden;
export const applyAmountsHidden = (hidden: boolean) => {
  amountsHidden = hidden;
};
const DOTS = '•••';

type Params = Record<string, string | number>;

function fill(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (match, key) => (key in params ? String(params[key]) : match));
}

/** The text in the user's language. */
export function t(text: string, params?: Params): string {
  const translated = language === 'en' ? (en as Record<string, string>)[text] ?? text : text;
  return fill(translated, params);
}

/**
 * A text that depends on a number: Polish has three forms ("1 dzień", "2 dni", "5 dni"),
 * English two ("1 day", "2 days"). Use {n} for the number.
 */
export function plural(n: number, polish: [string, string, string], english: [string, string], params: Record<string, string | number> = {}): string {
  let form: string;
  if (language === 'en') {
    form = n === 1 ? english[0] : english[1];
  } else {
    const mod10 = n % 10;
    const mod100 = n % 100;
    form = n === 1 ? polish[0] : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? polish[1] : polish[2];
  }
  return fill(form, { n, ...params });
}

/** Locale for date-fns: format(date, 'd MMMM', { locale: dateLocale() }) */
export const dateLocale = () => (language === 'en' ? enUS : plLocale);

/** Decimal separator people type in this language. */
export const decimalSeparator = () => (language === 'en' ? '.' : ',');

/** 1234.5 -> "1 234,50 zł" (Polish) or "€1,234.50" (English). */
export function formatMoney(amount: number, options?: { hideZeroDecimals?: boolean; currency?: string }): string {
  const code = options?.currency || currency;
  if (amountsHidden) {
    const mark = SYMBOLS[code] || code;
    return language === 'en' && PREFIX_IN_ENGLISH.has(code) ? `${mark}${DOTS}` : `${DOTS} ${mark}`;
  }
  const value = Number.isFinite(amount) ? amount : 0;
  const negative = value < 0;
  const [whole, fraction] = Math.abs(value).toFixed(2).split('.');
  const english = language === 'en';
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, english ? ',' : ' ');
  const showFraction = !(options?.hideZeroDecimals && fraction === '00');
  const number = `${grouped}${showFraction ? `${english ? '.' : ','}${fraction}` : ''}`;
  const symbol = SYMBOLS[code] || code;
  const sign = negative ? '−' : '';
  if (english && PREFIX_IN_ENGLISH.has(code)) return `${sign}${symbol}${number}`;
  return `${sign}${number} ${symbol}`;
}

/** Short symbol of the current currency, for input fields ("zł", "€"). */
export const currencySymbol = () => SYMBOLS[currency] || currency;

/** Hides the amounts inside a sentence written by the server ("To 588 zł rocznie" -> "To ••• zł rocznie"). */
export function maskAmounts(text: string): string {
  if (!amountsHidden) return text;
  const marks = [...new Set([...Object.values(SYMBOLS), currency])].map((m) => m.replace(/\$/g, '\\$')).join('|');
  return text
    .replace(new RegExp(`\\d[\\d\\s\u00a0.,]*(?=[\\s\u00a0]?(?:${marks})(?![a-z]))`, 'g'), `${DOTS} `)
    .replace(new RegExp(`(${marks})\\d[\\d.,]*\\d|(${marks})\\d`, 'g'), (_all, a, b) => `${a || b}${DOTS}`)
    .replace(/••• {2,}/g, `${DOTS} `);
}
