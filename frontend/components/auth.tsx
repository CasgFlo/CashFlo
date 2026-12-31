import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { ThemeColors } from '../contexts/ThemeContext';
import { BRAND_FONT, LogoTile } from './brand';
import { space, radius } from './ui';

/** Logo mark and name shown at the top of the sign-in screens. */
export function AuthBrand({ colors }: { colors: ThemeColors }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: space.xxl }}>
      <LogoTile size={44} background={colors.primary} mark={colors.onPrimary} />
      <Text style={{ fontFamily: BRAND_FONT, fontSize: 24, color: colors.text, marginLeft: space.md, letterSpacing: -0.6 }}>
        Cashflo
      </Text>
    </View>
  );
}

export const createAuthStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: colors.background },
    content: { flexGrow: 1, paddingHorizontal: space.xl, maxWidth: 480, width: '100%', alignSelf: 'center' },
    title: { fontFamily: BRAND_FONT, fontSize: 32, color: colors.text, letterSpacing: -0.8 },
    subtitle: { fontSize: 15, color: colors.textSecondary, marginTop: space.sm, marginBottom: space.xl, lineHeight: 21 },
    label: { fontSize: 14, fontWeight: '600', color: colors.text, marginBottom: space.sm, marginTop: space.md },
    inputBox: {
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: colors.surface,
      borderRadius: radius.md,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: space.lg,
      minHeight: 52,
    },
    input: { flex: 1, fontSize: 16, color: colors.text, paddingVertical: 12, marginLeft: space.md },
    forgot: { alignSelf: 'flex-end', marginTop: space.md },
    link: { fontSize: 14, fontWeight: '700', color: colors.primaryText },
    errorText: { color: colors.error, fontSize: 14, marginTop: space.md, lineHeight: 20 },
    footer: { flexDirection: 'row', justifyContent: 'center', gap: space.xs, marginTop: space.xl },
    footerText: { fontSize: 14, color: colors.textSecondary },
  });
