import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useAuth } from '../contexts/AuthContext';
import { useTheme } from '../contexts/ThemeContext';
import { LogoTile } from '../components/brand';
import { WELCOME_SEEN } from './welcome';

/** Shows the logo (the same as the splash screen) until it is known where to go. */
export default function Index() {
  const router = useRouter();
  const { isAuthenticated, loading } = useAuth();
  const { colors } = useTheme();

  useEffect(() => {
    if (loading) return;
    let active = true;
    (async () => {
      const seen = isAuthenticated || (await AsyncStorage.getItem(WELCOME_SEEN).catch(() => '1'));
      if (active) router.replace(isAuthenticated ? '/(tabs)' : seen ? '/auth/login' : '/welcome');
    })();
    return () => {
      active = false;
    };
  }, [isAuthenticated, loading]);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <LogoTile size={120} background="#0F6B54" mark="#F8F5ED" />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center' },
});
