/**
 * Where the sign-in token lives: in the phone's encrypted storage (Android Keystore, iOS Keychain).
 * The browser has none, so the web version keeps it in local storage.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const KEY = 'authToken';
// Readable only on this phone and only while it is unlocked; never part of a backup
const OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

// Read once, then kept in memory: every request needs it
let cached: string | null | undefined;

export async function getToken(): Promise<string | null> {
  if (cached !== undefined) return cached;
  if (Platform.OS === 'web') return (cached = await AsyncStorage.getItem(KEY));
  let token: string | null = null;
  try {
    token = await SecureStore.getItemAsync(KEY, OPTIONS);
  } catch (error) {
    // Happens when the phone's keys were replaced (e.g. moved to a new phone): sign in again
    console.log('Secure storage could not be read:', error);
  }
  const old = await AsyncStorage.getItem(KEY);
  if (old) {
    // Version 1.1 and older kept it unencrypted: move it, so the update doesn't sign anyone out
    if (!token) {
      token = old;
      await setToken(old);
    }
    await AsyncStorage.removeItem(KEY);
  }
  return (cached = token);
}

export async function setToken(token: string): Promise<void> {
  cached = token;
  if (Platform.OS === 'web') return AsyncStorage.setItem(KEY, token);
  try {
    await SecureStore.setItemAsync(KEY, token, OPTIONS);
  } catch (error) {
    // Signed in until the app is closed; better than writing the token down in the open
    console.log('Secure storage could not be written:', error);
  }
}

export async function clearToken(): Promise<void> {
  cached = null;
  if (Platform.OS === 'web') return AsyncStorage.removeItem(KEY);
  await SecureStore.deleteItemAsync(KEY, OPTIONS).catch((error) => console.log('Secure storage could not be cleared:', error));
}
