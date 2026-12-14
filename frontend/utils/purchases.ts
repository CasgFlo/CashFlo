/**
 * Pro bought in Google Play (and later the App Store) through RevenueCat.
 *
 * RevenueCat handles the store; our server asks RevenueCat what the user paid for
 * (POST /payments/store/sync and RevenueCat's webhook), so Pro can't be faked in the app.
 * Keys: EXPO_PUBLIC_REVENUECAT_ANDROID_KEY / EXPO_PUBLIC_REVENUECAT_IOS_KEY (public SDK keys, set in eas.json).
 */
import { Linking, Platform } from 'react-native';
import Purchases, { PurchasesPackage } from 'react-native-purchases';
import api from './api';
import { plural, t } from './i18n';

const API_KEY =
  Platform.OS === 'android'
    ? process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY
    : Platform.OS === 'ios'
    ? process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY
    : undefined;

/** True in the phone app when the store key is set. */
export const STORE_PURCHASES_ENABLED = !!API_KEY;

let configuredFor: string | null = null;

/** Ties purchases to the signed-in user (RevenueCat's app user id = our user id). */
export async function setupPurchases(userId: string | null): Promise<void> {
  if (!STORE_PURCHASES_ENABLED || !API_KEY) return;
  try {
    if (!userId) {
      if (configuredFor) await Purchases.logOut();
      configuredFor = null;
      return;
    }
    if (configuredFor === userId) return;
    if (!(await Purchases.isConfigured())) {
      Purchases.configure({ apiKey: API_KEY, appUserID: userId });
    } else {
      await Purchases.logIn(userId);
    }
    configuredFor = userId;
  } catch (error) {
    console.log('Purchases setup failed:', error);
  }
}

export interface StorePlan {
  id: 'yearly' | 'monthly';
  pkg: PurchasesPackage;
  /** "129,99 zł" – in the store's currency for the user's country */
  price: string;
  /** "10,83 zł" for the yearly plan */
  perMonth: string | null;
  /** "7 dni za darmo" when the plan starts with a free trial */
  trial: string | null;
}

function trialLabel(pkg: PurchasesPackage): string | null {
  const product: any = pkg.product;
  const period = product.defaultOption?.freePhase?.billingPeriod ?? (product.introPrice?.price === 0 ? product.introPrice : null);
  const value: number | undefined = period?.value ?? period?.periodNumberOfUnits;
  const unit: string | undefined = period?.unit ?? period?.periodUnit;
  if (!value || !unit) return null;
  const days = unit.startsWith('WEEK') ? value * 7 : unit.startsWith('MONTH') ? value * 30 : value;
  return plural(days, ['{n} dzień za darmo', '{n} dni za darmo', '{n} dni za darmo'], ['{n} day free', '{n} days free']);
}

/** The plans from the store, yearly first. Empty when the store has none (e.g. not set up yet). */
export async function loadStorePlans(): Promise<StorePlan[]> {
  const offerings = await Purchases.getOfferings();
  const current = offerings.current;
  const plans: StorePlan[] = [];
  if (current?.annual) {
    const product: any = current.annual.product;
    plans.push({
      id: 'yearly',
      pkg: current.annual,
      price: product.priceString,
      perMonth: product.pricePerMonthString ?? null,
      trial: trialLabel(current.annual),
    });
  }
  if (current?.monthly) {
    plans.push({
      id: 'monthly',
      pkg: current.monthly,
      price: current.monthly.product.priceString,
      perMonth: null,
      trial: trialLabel(current.monthly),
    });
  }
  return plans;
}

/** Asks our server to check the purchase with RevenueCat; returns false when the user cancelled. */
export async function buyStorePlan(plan: StorePlan): Promise<boolean> {
  try {
    await Purchases.purchasePackage(plan.pkg);
  } catch (error: any) {
    if (error?.userCancelled) return false;
    throw error;
  }
  await api.post('/payments/store/sync');
  return true;
}

/** "Restore purchases": Pro bought on another phone or before reinstalling. */
export async function restoreStorePurchases(): Promise<void> {
  await Purchases.restorePurchases();
  await api.post('/payments/store/sync');
}

/** Opens the store's subscription settings (change plan, cancel). */
export async function openStoreSubscriptions(): Promise<void> {
  let url: string | null = null;
  try {
    url = (await Purchases.getCustomerInfo()).managementURL;
  } catch {
    url = null;
  }
  if (!url) {
    url =
      Platform.OS === 'ios'
        ? 'https://apps.apple.com/account/subscriptions'
        : 'https://play.google.com/store/account/subscriptions?package=cash.cashflo.mobile';
  }
  await Linking.openURL(url);
}

/** Message for a failed purchase. */
export function purchaseErrorMessage(error: any): string {
  if (error?.response) return '';
  const code = String(error?.code ?? '');
  if (code === '2' || code === 'STORE_PROBLEM_ERROR') return t('Sklep jest chwilowo niedostępny. Spróbuj za chwilę.');
  if (code === '3' || code === 'PURCHASE_NOT_ALLOWED_ERROR') return t('Na tym urządzeniu zakupy są wyłączone.');
  if (code === '6' || code === 'PRODUCT_ALREADY_PURCHASED_ERROR')
    return t('Ten plan jest już kupiony na Twoim koncie sklepu. Użyj „Przywróć zakupy”.');
  return t('Nie udało się dokończyć zakupu. Pieniądze nie zostały pobrane.');
}
