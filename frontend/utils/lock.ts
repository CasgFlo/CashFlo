/** The app lock: asks for the fingerprint, face or PIN already set up on the phone. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import * as LocalAuthentication from 'expo-local-authentication';
import { t } from './i18n';

export const LOCK_AVAILABLE = Platform.OS !== 'web';
const KEY = 'appLock';

export const isLockOn = async () => (await AsyncStorage.getItem(KEY).catch(() => null)) === '1';
export const setLockOn = (on: boolean) => AsyncStorage.setItem(KEY, on ? '1' : '0').catch(() => {});

/** 'unavailable' when the phone itself has no lock (or can't be asked). */
export async function unlockWithPhone(): Promise<'ok' | 'refused' | 'unavailable'> {
  try {
    const level = await LocalAuthentication.getEnrolledLevelAsync();
    if (level === LocalAuthentication.SecurityLevel.NONE) return 'unavailable';
    const result = await LocalAuthentication.authenticateAsync({ promptMessage: t('Odblokuj Cashflo'), cancelLabel: t('Anuluj') });
    if (result.success) return 'ok';
    return result.error === 'not_available' || result.error === 'not_enrolled' || result.error === 'passcode_not_set' ? 'unavailable' : 'refused';
  } catch (error) {
    console.log('App lock failed:', error);
    return 'unavailable';
  }
}
