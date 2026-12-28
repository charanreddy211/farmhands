import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ReactNode } from 'react';
import Text from './AppText';
import { MotionPressable } from './ui';
import { colors, radii } from '../theme';

/** Keeps contact and job metadata available without pushing the next action down. */
export default function BookingDetailsDisclosure({ children }: { children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);
  return <View style={styles.card}>
    <MotionPressable style={styles.header} onPress={() => setExpanded((value) => !value)}
      accessibilityRole="button" accessibilityLabel="Booking information" accessibilityState={{ expanded }}>
      <View style={styles.icon}><Ionicons name="reader-outline" size={20} color={colors.primary} /></View>
      <View style={styles.copy}>
        <Text style={styles.title}>Booking information</Text>
        <Text style={styles.caption}>{expanded ? 'Hide full details' : 'Dates, farm and contact details'}</Text>
      </View>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={colors.muted} />
    </MotionPressable>
    {expanded && <View style={styles.body}>{children}</View>}
  </View>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radii.lg, overflow: 'hidden' },
  header: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  icon: { width: 40, height: 40, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  copy: { flex: 1, gap: 2 },
  title: { color: colors.text, fontSize: 16, fontWeight: '800' },
  caption: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  body: { borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: 12, paddingBottom: 4 },
});
