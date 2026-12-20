import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, ScrollView, StyleSheet, View } from 'react-native';
import Text from './AppText';
import { Ionicons } from '@expo/vector-icons';
import { FarmerAlert, fetchFarmerAlerts } from '../api/workers';
import { BookingBucket } from '../api/requests';
import { appHeader, appHeaderButton, colors, radii, shadows } from '../theme';
import { MotionPressable, StatusBadge } from './ui';

const Pressable = MotionPressable;

type Props = {
  farmerId: string;
  onAlertsViewed: (alerts: FarmerAlert[]) => Promise<void>;
  onBack: () => void;
  onFindWorkers: (alert?: FarmerAlert) => void;
  onOpenBookings: (bucket?: BookingBucket) => void;
  onRateWorker: (alert: FarmerAlert) => void;
  onOpenProfile: () => void;
};

function timeAgo(value: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

function alertIcon(type: FarmerAlert['type']): keyof typeof Ionicons.glyphMap {
  if (type === 'accepted') return 'checkmark';
  if (type === 'availability') return 'notifications-outline';
  if (type === 'review') return 'star-outline';
  if (type === 'expired') return 'time-outline';
  if (type === 'cancelled') return 'close';
  return 'checkmark-done-outline';
}

function alertTone(type: FarmerAlert['type']): { background: string; foreground: string } {
  if (type === 'accepted' || type === 'completed' || type === 'review') return { background: colors.successSoft, foreground: colors.success };
  if (type === 'availability') return { background: colors.primarySoft, foreground: colors.primary };
  return { background: colors.warningSoft, foreground: colors.warning };
}

function alertStatusLabel(type: FarmerAlert['type']): string {
  return type === 'accepted' ? 'Accepted'
    : type === 'cancelled' ? 'Cancelled'
      : type === 'completed' ? 'Completed'
        : type === 'expired' ? 'Expired'
          : type === 'review' ? 'Review due' : 'Availability update';
}

function alertStatusIcon(type: FarmerAlert['type']): keyof typeof Ionicons.glyphMap {
  if (type === 'accepted' || type === 'completed') return 'checkmark-circle-outline';
  if (type === 'expired') return 'time-outline';
  if (type === 'cancelled') return 'close-circle-outline';
  if (type === 'review') return 'star-outline';
  return 'notifications-outline';
}

export default function AlertsScreen({ farmerId, onAlertsViewed, onBack, onFindWorkers, onOpenBookings, onRateWorker, onOpenProfile }: Props) {
  const [alerts, setAlerts] = useState<FarmerAlert[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const refreshingAlerts = useRef(false);

  async function loadAlerts(showSpinner = true) {
    if (refreshingAlerts.current) return;
    refreshingAlerts.current = true;
    if (showSpinner) setLoading(true);
    setError('');
    try {
      const nextAlerts = await fetchFarmerAlerts(farmerId);
      await onAlertsViewed(nextAlerts);
      setAlerts(nextAlerts);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load alerts.');
    } finally {
      if (showSpinner) setLoading(false);
      refreshingAlerts.current = false;
    }
  }

  useEffect(() => {
    void loadAlerts();
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void loadAlerts(false);
    }, 60000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void loadAlerts(false);
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [farmerId, onAlertsViewed]);

  function openAlert(alert: FarmerAlert) {
    if (alert.type === 'availability') onFindWorkers(alert);
    else if (alert.type === 'expired') onFindWorkers();
    else if (alert.type === 'review') {
      if (alert.requestId && alert.workerId) onRateWorker(alert);
      else onOpenBookings('past');
    } else onOpenBookings(alert.type === 'accepted' ? 'upcoming' : 'past');
  }

  return <View style={styles.page}>
    <View style={styles.header}>
      <Pressable style={({ pressed }) => [styles.backButton, pressed && styles.pressed]} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back to previous screen">
        <Ionicons name="chevron-back" size={22} color={colors.primary} />
      </Pressable>
      <View style={styles.headerCopy}><Text style={styles.heading}>Updates</Text></View>
      <View style={styles.headerEndSpacer} />
    </View>
    <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
      {!loading && !error && alerts.length > 0 && <View style={styles.summaryCard}>
        <View style={styles.summaryIcon}><Ionicons name="sparkles-outline" size={22} color={colors.primary} /></View>
        <View style={styles.summaryCopy}>
          <Text style={styles.summaryTitle}>{alerts.length} {alerts.length === 1 ? 'update' : 'updates'} for you</Text>
          <Text style={styles.summaryText}>Replies, booking changes, and reminders appear here.</Text>
        </View>
      </View>}
      {!!error && <View style={styles.errorCard}>
        <Ionicons name="cloud-offline-outline" size={22} color={colors.danger} />
        <View style={styles.errorCopy}>
          <Text style={styles.error} accessibilityRole="alert">{error}</Text>
          <Pressable style={styles.retryButton} onPress={() => { void loadAlerts(); }} disabled={loading} accessibilityRole="button">
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      </View>}
      {loading ? <View style={styles.empty}><ActivityIndicator color={colors.primary} /><Text style={styles.emptyText}>Loading updates…</Text></View>
        : alerts.length === 0 ? <View style={styles.emptyCard}>
          <Ionicons name="notifications-outline" size={36} color={colors.primary} />
          <Text style={styles.emptyTitle}>No updates yet</Text>
          <Text style={styles.emptyText}>Replies and job alerts appear here.</Text>
        </View> : alerts.map((alert) => {
          const tone = alertTone(alert.type);
          const actionLabel = alert.type === 'availability' ? 'View workers'
            : alert.type === 'expired' ? 'Find another'
              : alert.type === 'review' ? 'Rate worker'
              : alert.type === 'accepted' ? 'View booking' : 'View details';
          return <View key={alert.id} style={[styles.card, { borderLeftColor: tone.foreground }]}>
            <View style={styles.cardTopRow}>
              <View style={[styles.icon, { backgroundColor: tone.background }]}>
                <Ionicons name={alertIcon(alert.type)} size={23} color={tone.foreground} />
              </View>
              <View style={styles.copy}>
                <View style={styles.titleRow}>
                  <Text style={styles.title}>{alert.title}</Text>
                  <Text style={styles.time}>{timeAgo(alert.createdAt)}</Text>
                </View>
                <Text style={styles.message}>{alert.message}</Text>
                <StatusBadge label={alertStatusLabel(alert.type)} icon={alertStatusIcon(alert.type)} />
              </View>
            </View>
            <View style={styles.cardFooter}>
              <Text style={styles.footerHint}>Farmhands update</Text>
              <Pressable style={({ pressed }) => [styles.action, pressed && styles.pressed]} onPress={() => openAlert(alert)} accessibilityRole="button">
                <Text style={styles.actionText}>{actionLabel}</Text>
                <Ionicons name="arrow-forward" size={16} color={colors.primary} />
              </Pressable>
            </View>
          </View>;
        })}
    </ScrollView>
    <View style={styles.bottomBar} accessibilityRole="tablist">
      <Pressable style={styles.bottomTab} onPress={() => onFindWorkers()} accessibilityRole="tab">
        <Ionicons name="search-outline" size={22} color={colors.muted} /><Text style={styles.tabText}>Find</Text>
      </Pressable>
      <Pressable style={styles.bottomTab} onPress={() => onOpenBookings()} accessibilityRole="tab">
        <Ionicons name="reader-outline" size={22} color={colors.muted} /><Text style={styles.tabText}>Bookings</Text>
      </Pressable>
      <View style={styles.bottomTab} accessibilityRole="tab" accessibilityState={{ selected: true }}>
        <Ionicons name="notifications-outline" size={22} color={colors.primary} /><Text style={[styles.tabText, styles.tabSelected]}>Updates</Text>
      </View>
      <Pressable style={styles.bottomTab} onPress={onOpenProfile} accessibilityRole="tab">
        <Ionicons name="person-outline" size={22} color={colors.muted} /><Text style={styles.tabText}>Profile</Text>
      </Pressable>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  header: { ...appHeader },
  backButton: { ...appHeaderButton },
  headerCopy: { flex: 1 },
  heading: { color: colors.text, fontSize: 30, fontWeight: '800', letterSpacing: -0.8 },
  headerEndSpacer: { width: 44, height: 44 },
  list: { flexGrow: 1, gap: 14, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 32 },
  summaryCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 15, borderWidth: 1, borderColor: '#CFE0FF', borderRadius: radii.lg, backgroundColor: colors.primarySoft },
  summaryIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21, backgroundColor: colors.surface },
  summaryCopy: { flex: 1, gap: 2 },
  summaryTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  summaryText: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  card: { padding: 16, borderWidth: 1, borderLeftWidth: 4, borderColor: colors.border, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  cardTopRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 13 },
  icon: { width: 50, height: 50, alignItems: 'center', justifyContent: 'center', borderRadius: 25 },
  copy: { flex: 1, minWidth: 0, gap: 5 },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  title: { flex: 1, color: colors.text, fontSize: 17, lineHeight: 22, fontWeight: '800' },
  message: { color: colors.muted, fontSize: 15, lineHeight: 21 },
  action: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 14, borderRadius: 20, backgroundColor: colors.primarySoft },
  actionText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  time: { color: colors.muted, fontSize: 11, fontWeight: '600', paddingTop: 3 },
  cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  footerHint: { color: colors.muted, fontSize: 11, fontWeight: '600' },
  bottomBar: { minHeight: 68, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  bottomTab: { minWidth: 68, alignItems: 'center', justifyContent: 'center', gap: 3, paddingVertical: 8 },
  tabText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  tabSelected: { color: colors.primary },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  emptyCard: { alignItems: 'center', gap: 9, padding: 25, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  emptyTitle: { color: colors.text, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  errorCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 14, borderRadius: 18, borderWidth: 1, borderColor: colors.dangerSoft, backgroundColor: colors.dangerSoft },
  errorCopy: { flex: 1, gap: 8 },
  error: { color: colors.danger, fontSize: 14, lineHeight: 19 },
  retryButton: { alignSelf: 'flex-start', minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderRadius: 18, backgroundColor: colors.surface },
  retryText: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  pressed: { transform: [{ scale: 0.98 }] },
  disabled: { opacity: 0.55 },
});
