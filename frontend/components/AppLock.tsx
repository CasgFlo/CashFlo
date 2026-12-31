import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { isLockOn, setLockOn, unlockWithPhone } from '../utils/lock';
import { t } from '../utils/i18n';
import { brandText, LogoTile } from './brand';
import { Button, space } from './ui';

// Switching apps for a moment (a bank code, a photo of a receipt) doesn't lock the app
const LOCK_AFTER_MS = 60_000;

/** Covers the app until the phone's owner confirms with a fingerprint, face or the phone's PIN. */
export function AppLock() {
  const { isAuthenticated, loading, logout } = useAuth();
  const { colors } = useTheme();
  // null: not known yet whether the lock is on
  const [locked, setLocked] = useState<boolean | null>(Platform.OS === 'web' ? false : null);
  const asking = useRef(false);
  const leftAt = useRef<number | null>(null);

  const ask = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      const result = await unlockWithPhone();
      // The phone has no lock any more: there is nothing to check against, so don't shut the user out
      if (result === 'unavailable') await setLockOn(false);
      if (result !== 'refused') setLocked(false);
    } finally {
      asking.current = false;
    }
  }, []);

  useEffect(() => {
    if (Platform.OS === 'web' || loading) return;
    // Someone who has just typed their password doesn't need to confirm again
    if (isAuthenticated) {
      isLockOn().then((on) => {
        setLocked(on);
        if (on) ask();
      });
    } else {
      setLocked(false);
    }
  }, [loading]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const listener = AppState.addEventListener('change', async (state) => {
      if (asking.current) return;
      if (state === 'background') {
        leftAt.current = Date.now();
      } else if (state === 'active' && leftAt.current !== null) {
        const away = Date.now() - leftAt.current;
        leftAt.current = null;
        if (away >= LOCK_AFTER_MS && (await isLockOn())) {
          setLocked(true);
          ask();
        }
      }
    });
    return () => listener.remove();
  }, [ask]);

  if (locked === false || !isAuthenticated) return null;
  return (
    <View style={[StyleSheet.absoluteFill, styles.cover, { backgroundColor: colors.background }]} accessibilityViewIsModal>
      <LogoTile size={96} background="#0F6B54" mark="#F8F5ED" />
      {locked ? (
        <>
          <Text style={[styles.title, { color: colors.text }]}>{t('Cashflo jest zablokowane')}</Text>
          <Button title={t('Odblokuj')} icon="lock-open-outline" onPress={ask} style={styles.button} />
          <TouchableOpacity
            style={styles.logout}
            onPress={async () => {
              await logout();
              setLocked(false);
            }}
            accessibilityRole="button"
          >
            <Text style={{ color: colors.textSecondary, fontSize: 15, fontWeight: '600' }}>{t('Wyloguj się')}</Text>
          </TouchableOpacity>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { alignItems: 'center', justifyContent: 'center', padding: space.xl, zIndex: 100, elevation: 100 },
  title: { ...brandText, fontSize: 26, letterSpacing: -0.6, textAlign: 'center', marginTop: space.xl },
  button: { alignSelf: 'stretch', marginTop: space.xl },
  logout: { minHeight: 48, justifyContent: 'center', marginTop: space.sm },
});
