import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { MotionPressable } from './ui';
import { colors, radii, shadows, spacing } from '../theme';
import type { NetworkStatus } from '../api/network';

type Props = {
  status: NetworkStatus;
  onRetry: () => void;
  refreshing?: boolean;
};

export default function NetworkStatusBanner({ status, onRetry, refreshing = false }: Props) {
  if (status.isOnline) return null;

  return <View style={styles.banner} accessibilityRole="alert">
    <View style={styles.icon}>
      <Ionicons name="cloud-offline-outline" size={18} color={colors.warning} />
    </View>
    <View style={styles.copy}>
      <Text style={styles.title}>You’re offline</Text>
      <Text style={styles.message}>Check your connection. Farmhands will try again when you reconnect.</Text>
    </View>
    <MotionPressable
      style={({ pressed }) => [styles.retry, pressed && styles.pressed, refreshing && styles.disabled]}
      onPress={onRetry}
      disabled={refreshing}
      accessibilityRole="button"
      accessibilityLabel="Check connection again"
    >
      {refreshing ? <ActivityIndicator size="small" color={colors.primary} /> : <Text style={styles.retryText}>Retry</Text>}
    </MotionPressable>
  </View>;
}

const styles = StyleSheet.create({
  banner: {
    position: 'absolute',
    zIndex: 30,
    top: 8,
    left: spacing.md,
    right: spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.sm,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: '#EBCB91',
    backgroundColor: '#FFF8E9',
    ...shadows.card,
  },
  icon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0C9' },
  copy: { flex: 1 },
  title: { color: colors.text, fontSize: 12, fontWeight: '800' },
  message: { color: colors.muted, fontSize: 11, lineHeight: 15, marginTop: 2 },
  retry: { minHeight: 36, minWidth: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderRadius: radii.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  retryText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.6 },
});
