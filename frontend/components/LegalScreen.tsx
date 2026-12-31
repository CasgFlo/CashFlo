import React from 'react';
import { View, Text, StyleSheet, ScrollView, TouchableOpacity } from 'react-native';
import { useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme, ThemeColors } from '../contexts/ThemeContext';
import { LegalDocument } from '../locales/legal';
import { space, radius } from './ui';

/**
 * Terms and privacy policy. Blocks: { h } heading, { p } paragraph, { li } list item, { box } highlighted note.
 * "**Word**" at the start of a list item is shown in bold.
 */
export function LegalScreen({ doc }: { doc: LegalDocument }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const styles = createStyles(colors);

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton} accessibilityRole="button">
          <Ionicons name="arrow-back" size={24} color={colors.text} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>{doc.title}</Text>
        <View style={{ width: 40 }} />
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}>
        <Text style={styles.updated}>{doc.updated}</Text>
        {doc.blocks.map((b, i) => {
          if ('h' in b) return <Text key={i} style={styles.heading}>{b.h}</Text>;
          if ('box' in b)
            return (
              <View key={i} style={styles.box}>
                <Ionicons name="shield-checkmark" size={22} color={colors.primaryText} />
                <Text style={styles.boxText}>{b.box}</Text>
              </View>
            );
          const text = 'li' in b ? b.li : b.p;
          const bold = text.match(/^\*\*(.+?)\*\*(.*)$/s);
          const content = bold ? (
            <>
              <Text style={styles.bold}>{bold[1]}</Text>
              {bold[2]}
            </>
          ) : (
            text
          );
          return 'li' in b ? (
            <Text key={i} style={styles.listItem}>• {content}</Text>
          ) : (
            <Text key={i} style={styles.paragraph}>{content}</Text>
          );
        })}
      </ScrollView>
    </View>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      paddingHorizontal: space.lg,
      paddingVertical: space.md,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    backButton: { padding: space.sm },
    headerTitle: { fontSize: 18, fontWeight: '600', color: colors.text },
    content: { padding: 20 },
    updated: { fontSize: 12, color: colors.textSecondary, marginBottom: space.lg },
    heading: { fontSize: 18, fontWeight: '700', color: colors.primaryText, marginTop: space.xl, marginBottom: space.md },
    paragraph: { fontSize: 15, color: colors.text, lineHeight: 23, marginBottom: space.md },
    listItem: { fontSize: 15, color: colors.text, lineHeight: 23, marginBottom: space.sm, paddingLeft: space.sm },
    bold: { fontWeight: '700' },
    box: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      backgroundColor: colors.primarySoft,
      padding: space.lg,
      borderRadius: radius.md,
      marginTop: space.xl,
    },
    boxText: { flex: 1, fontSize: 14, color: colors.text, lineHeight: 21, marginLeft: space.md },
  });
