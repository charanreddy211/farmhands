import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { MotionPressable } from './ui';
import { colors, radii, shadows, spacing } from '../theme';

type ErrorProps = {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  compact?: boolean;
};

export function RequestErrorState({ message, onRetry, retryLabel = 'Try again', compact = false }: ErrorProps) {
  return <View style={[styles.errorCard, compact && styles.compactCard]} accessibilityRole="alert">
    <View style={styles.errorIcon}><Ionicons name="cloud-offline-outline" size={20} color={colors.danger} /></View>
    <View style={styles.copy}>
      <Text style={styles.errorTitle}>We couldn’t load this right now</Text>
      <Text style={styles.message}>{message}</Text>
      {!!onRetry && <MotionPressable
        style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
        onPress={onRetry}
        accessibilityRole="button"
        accessibilityLabel={retryLabel}
      >
        <Text style={styles.retryText}>{retryLabel}</Text>
      </MotionPressable>}
    </View>
  </View>;
}

export function RequestLoadingState({ label = 'Loading…' }: { label?: string }) {
  return <View style={styles.loading} accessibilityRole="progressbar" accessibilityLabel={label}>
    <ActivityIndicator color={colors.primary} />
    <Text style={styles.loadingText}>{label}</Text>
  </View>;
}

const styles = StyleSheet.create({
  errorCard: {
    flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, padding: spacing.lg,
    marginBottom: spacing.md, borderRadius: radii.lg, borderWidth: 1,
    borderColor: colors.dangerSoft, backgroundColor: colors.dangerSoft, ...shadows.card,
  },
  compactCard: { padding: spacing.md, marginBottom: spacing.sm, borderRadius: radii.md },
  errorIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  copy: { flex: 1, gap: 5 },
  errorTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  message: { color: colors.danger, fontSize: 13, lineHeight: 19 },
  retry: { alignSelf: 'flex-start', minHeight: 38, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radii.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.danger },
  retryText: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  pressed: { opacity: 0.72 },
  loading: { minHeight: 120, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  loadingText: { color: colors.muted, fontSize: 14 },
});
