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
  pendingCount?: number;
  failedCount?: number;
};

export default function NetworkStatusBanner({ status, onRetry, refreshing = false, pendingCount = 0, failedCount = 0 }: Props) {
  if (status.isOnline && pendingCount === 0 && failedCount === 0) return null;
  const syncing = status.isOnline;
  const hasFailed = failedCount > 0;

  return <View style={[styles.banner, syncing && styles.syncingBanner, hasFailed && styles.failedBanner]} accessibilityRole="alert">
    <View style={[styles.icon, syncing && styles.syncingIcon]}>
      <Ionicons name={syncing ? (hasFailed ? 'alert-circle-outline' : 'sync-outline') : 'cloud-offline-outline'} size={18} color={syncing && !hasFailed ? colors.primary : colors.warning} />
    </View>
    <View style={styles.copy}>
      <Text style={styles.title}>{syncing ? (hasFailed ? 'Retry needed' : 'Syncing saved actions') : 'You’re offline'}</Text>
      <Text style={styles.message}>
        {syncing && refreshing
          ? 'Sending saved actions and refreshing your latest data.'
          : syncing && hasFailed
          ? `${failedCount} action${failedCount === 1 ? '' : 's'} need${failedCount === 1 ? 's' : ''} another retry${pendingCount > 0 ? `; ${pendingCount} still pending` : ''}.`
          : syncing
          ? `${pendingCount} saved action${pendingCount === 1 ? '' : 's'} will sync now.`
          : pendingCount > 0 || failedCount > 0
          ? `${pendingCount + failedCount} saved action${pendingCount + failedCount === 1 ? '' : 's'} waiting to retry when you reconnect.`
          : 'Check your connection. Farmhands will try again when you reconnect.'}
      </Text>
    </View>
    <MotionPressable
      style={({ pressed }) => [styles.retry, pressed && styles.pressed, refreshing && styles.disabled]}
      onPress={onRetry}
      disabled={refreshing}
      accessibilityRole="button"
      accessibilityLabel={syncing ? (hasFailed ? 'Retry failed actions and refresh' : 'Sync saved actions') : 'Check connection again'}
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
  syncingBanner: { borderColor: '#BFD7FF', backgroundColor: '#F1F6FF' },
  failedBanner: { borderColor: '#EBCB91', backgroundColor: '#FFF8E9' },
  icon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFF0C9' },
  syncingIcon: { backgroundColor: '#E6F0FF' },
  copy: { flex: 1 },
  title: { color: colors.text, fontSize: 12, fontWeight: '800' },
  message: { color: colors.muted, fontSize: 11, lineHeight: 15, marginTop: 2 },
  retry: { minHeight: 36, minWidth: 52, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderRadius: radii.pill, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  retryText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.6 },
});
