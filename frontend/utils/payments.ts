import { Platform } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import api from './api';
import { t } from './i18n';

export type ProPlan = 'monthly' | 'yearly' | 'lifetime';

/** Plans sold through Stripe in the web version (prices as set in Stripe). */
export const webPlans = (): { id: ProPlan; name: string; price: string; period: string; note?: string; badge?: string }[] => [
  { id: 'yearly', name: t('Roczny'), price: '99,99 zł', period: t('na rok'), note: t('ok. 8,33 zł miesięcznie, 58% taniej niż miesięczny'), badge: t('Najlepsza cena') },
  { id: 'monthly', name: t('Miesięczny'), price: '19,99 zł', period: t('na miesiąc'), note: t('Anulujesz w każdej chwili') },
];

/** "miesięczny", "roczny", "bezterminowy" */
export function planName(plan: ProPlan): string {
  return { monthly: t('miesięczny'), yearly: t('roczny'), lifetime: t('bezterminowy') }[plan];
}

/**
 * Phone apps must sell Pro through the store's own billing (Google Play, App Store),
 * so Stripe is used only in the web version.
 */
export const STRIPE_PURCHASES_ENABLED = Platform.OS === 'web' && process.env.EXPO_PUBLIC_STORE !== 'play';

const isWeb = Platform.OS === 'web';
const webOrigin = () => (isWeb && typeof window !== 'undefined' ? window.location.origin : undefined);

/**
 * Opens Stripe's payment page for a plan.
 * On the phone it resolves with the checkout session id once the payment page closes;
 * in the browser the page itself navigates to Stripe and back, so it resolves with null.
 */
export async function startCheckout(plan: ProPlan): Promise<string | null> {
  const { data } = await api.post('/payments/checkout', {
    plan,
    platform: isWeb ? 'web' : 'native',
    origin_url: webOrigin(),
  });
  if (isWeb) {
    window.location.href = data.url;
    return null;
  }
  await WebBrowser.openAuthSessionAsync(data.url, Linking.createURL('pro/success'));
  return data.session_id as string;
}

/** Opens Stripe's page for changing the payment method or cancelling the subscription. */
export async function openSubscriptionPortal(): Promise<void> {
  const { data } = await api.post('/payments/portal', {
    platform: isWeb ? 'web' : 'native',
    origin_url: webOrigin(),
  });
  if (isWeb) {
    window.location.href = data.url;
    return;
  }
  await WebBrowser.openAuthSessionAsync(data.url, Linking.createURL('more'));
}
