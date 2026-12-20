import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, ScrollView, StyleSheet, Switch, View } from 'react-native';
import Text from './AppText';
import { Ionicons } from '@expo/vector-icons';
import AppDialog from './AppDialog';
import { fetchSavedWorkers, removeSavedWorker, SavedWorkerProfile, setWorkerAvailabilityAlert } from '../api/workers';
import { appHeader, appHeaderButton, colors, radii, shadows, spacing } from '../theme';
import { MotionPressable } from './ui';

const Pressable = MotionPressable;

type Props = {
  farmerId: string;
  onBack: () => void;
  onStartRequest?: (worker: SavedWorkerProfile) => void;
};

function dateLabel(value: string): string {
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
}

function sameDayAvailabilityOpen(now = new Date()): boolean {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(now));
  return hour < 7;
}

export default function MyWorkersScreen({ farmerId, onBack, onStartRequest }: Props) {
  const [clockTick, setClockTick] = useState(() => Date.now());
  const freeTodayAvailable = sameDayAvailabilityOpen(new Date(clockTick));
  const [freeTodayOnly, setFreeTodayOnly] = useState(false);
  const [workers, setWorkers] = useState<SavedWorkerProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [removingWorkerId, setRemovingWorkerId] = useState<string | null>(null);
  const [workerToRemove, setWorkerToRemove] = useState<SavedWorkerProfile | null>(null);
  const [error, setError] = useState('');
  const [alertUpdatingId, setAlertUpdatingId] = useState<string | null>(null);
  const [selectedWorker, setSelectedWorker] = useState<SavedWorkerProfile | null>(null);

  useEffect(() => {
    const interval = setInterval(() => setClockTick(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, []);

  async function loadWorkers() {
    setLoading(true);
    setError('');
    try {
      setWorkers(await fetchSavedWorkers(farmerId, freeTodayOnly));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load your saved workers.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!freeTodayAvailable && freeTodayOnly) setFreeTodayOnly(false);
    void loadWorkers();
  }, [farmerId, freeTodayOnly, freeTodayAvailable]);

  async function removeWorker(worker: SavedWorkerProfile) {
    setRemovingWorkerId(worker.id);
    setError('');
    try {
      await removeSavedWorker(farmerId, worker.id);
      setWorkers((current) => current.filter((item) => item.id !== worker.id));
      setWorkerToRemove(null);
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : 'Could not remove this saved worker.');
    } finally {
      setRemovingWorkerId(null);
    }
  }

  function confirmRemoveWorker(worker: SavedWorkerProfile) {
    if (!worker.saved || removingWorkerId) return;
    setWorkerToRemove(worker);
  }

  async function toggleAvailabilityAlert(worker: SavedWorkerProfile, value: boolean) {
    if (alertUpdatingId) return;
    setAlertUpdatingId(worker.id);
    setError('');
    setWorkers((current) => current.map((item) => item.id === worker.id ? { ...item, notifyWhenAvailable: value } : item));
    try {
      await setWorkerAvailabilityAlert(farmerId, worker.id, value);
    } catch (alertError) {
      setWorkers((current) => current.map((item) => item.id === worker.id ? { ...item, notifyWhenAvailable: worker.notifyWhenAvailable } : item));
      setError(alertError instanceof Error ? alertError.message : 'Could not update this availability alert.');
    } finally {
      setAlertUpdatingId(null);
    }
  }

  return <View style={styles.page}>
    <View style={styles.header}>
      <View style={styles.headerSide}>
        <Pressable style={({ pressed }) => [styles.backButton, pressed && styles.pressed]} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back to worker search" hitSlop={6}>
          <Ionicons name="chevron-back" size={23} color={colors.primary} />
        </Pressable>
      </View>
      <Text style={styles.heading}>Saved workers</Text>
      <View style={styles.headerSide}>
        <Pressable style={({ pressed }) => [styles.refreshButton, pressed && styles.pressed, loading && styles.disabled]} onPress={() => { void loadWorkers(); }} disabled={loading} accessibilityRole="button" accessibilityLabel="Refresh saved workers" hitSlop={6}>
          {loading ? <ActivityIndicator size="small" color={colors.primary} /> : <Ionicons name="refresh-outline" size={21} color={colors.primary} />}
        </Pressable>
      </View>
    </View>

    <View style={styles.filters} accessibilityRole="tablist">
      <Pressable
        style={({ pressed }) => [styles.filter, !freeTodayOnly && styles.filterSelected, pressed && styles.pressed]}
        onPress={() => setFreeTodayOnly(false)}
        accessibilityRole="tab"
        accessibilityState={{ selected: !freeTodayOnly }}
      ><Text style={[styles.filterText, !freeTodayOnly && styles.filterTextSelected]}>All</Text></Pressable>
      <Pressable
        style={({ pressed }) => [styles.filter, freeTodayOnly && styles.filterSelected, pressed && styles.pressed]}
        onPress={() => setFreeTodayOnly(true)}
        disabled={!freeTodayAvailable}
        accessibilityRole="tab"
        accessibilityState={{ selected: freeTodayOnly, disabled: !freeTodayAvailable }}
      ><Text style={[styles.filterText, freeTodayOnly && styles.filterTextSelected, !freeTodayAvailable && styles.disabledText]}>Free today</Text></Pressable>
    </View>

    <ScrollView contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
      {!!error && <View style={styles.errorCard}>
        <Ionicons name="cloud-offline-outline" size={22} color={colors.danger} />
        <View style={styles.errorCopy}>
          <Text style={styles.error} accessibilityRole="alert">{error}</Text>
          <Pressable style={styles.retryButton} onPress={() => { void loadWorkers(); }} disabled={loading} accessibilityRole="button">
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      </View>}
      {loading ? <View style={styles.empty}><ActivityIndicator color={colors.primary} /><Text style={styles.muted}>Loading your workers…</Text></View>
        : workers.length === 0 ? <View style={styles.emptyCard}>
          <Ionicons name="people-outline" size={34} color={colors.primary} />
          <Text style={styles.emptyTitle}>{freeTodayOnly ? 'No workers are free today' : 'No saved workers yet'}</Text>
          <Text style={styles.muted}>Save a worker after rating a completed booking. Your saved workers will appear here.</Text>
        </View> : workers.map((worker) => <View key={worker.id} style={styles.card}>
          {worker.profileImageUrl
            ? <Image source={{ uri: worker.profileImageUrl }} style={styles.avatarImage} />
            : <View style={styles.avatar}><Text style={styles.avatarText}>{worker.name.charAt(0).toUpperCase() || '?'}</Text></View>}
          <View style={styles.copy}>
            <View style={styles.workerNameRow}>
              <Pressable onPress={() => setSelectedWorker(worker)} accessibilityRole="button" accessibilityLabel={`Open ${worker.name}'s saved profile`}>
                <Text style={styles.workerName} numberOfLines={1}>{worker.name}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}
                onPress={() => confirmRemoveWorker(worker)}
                disabled={removingWorkerId === worker.id}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${worker.name} from saved workers`}
                hitSlop={6}
              >
                {removingWorkerId === worker.id ? <ActivityIndicator size="small" color={colors.danger} /> : <Ionicons name="trash-outline" size={17} color={colors.danger} />}
              </Pressable>
            </View>
            <View style={styles.metaRow}>
              {!!worker.skills.length && <Text style={styles.badge}>{worker.skills[0].toUpperCase()}</Text>}
              <Text style={styles.meta}>
                {worker.rating === null ? 'No rating' : `★ ${worker.rating.toFixed(1)}`}
                {worker.area ? ` · ${worker.area}` : ''}
              </Text>
              <Text style={styles.savedBadge}>Saved</Text>
            </View>
            <Text style={[styles.availability, worker.available ? styles.available : styles.booked]}>
              {worker.available ? 'Free today' : worker.bookedThrough ? `Booked till ${dateLabel(worker.bookedThrough)}` : 'Not free today'}
            </Text>
            <View style={styles.alertRow}>
              <Text style={styles.alertLabel}>{worker.notifyWhenAvailable ? 'Notify me when free' : 'Availability alert off'}</Text>
              <Switch value={worker.notifyWhenAvailable} onValueChange={(value) => { void toggleAvailabilityAlert(worker, value); }} disabled={alertUpdatingId === worker.id} trackColor={{ false: colors.border, true: colors.primarySoft }} thumbColor={worker.notifyWhenAvailable ? colors.primary : colors.surfaceMuted} accessibilityLabel={`Notify me when ${worker.name} is available`} />
            </View>
          </View>
        </View>)}
      <Text style={styles.footerNote}>Turn on an alert for a saved worker to get a native push notification when they are free. Phone notification permission must also be enabled.</Text>
    </ScrollView>
    <AppDialog
      visible={Boolean(workerToRemove)}
      title="Remove saved worker?"
      message={workerToRemove ? `Remove ${workerToRemove.name} from your saved workers?` : ''}
      confirmLabel="Remove"
      cancelLabel="Keep"
      tone="danger"
      loading={Boolean(workerToRemove && removingWorkerId === workerToRemove.id)}
      onCancel={() => { if (!removingWorkerId) setWorkerToRemove(null); }}
      onConfirm={() => { if (workerToRemove) void removeWorker(workerToRemove); }}
    />
    <Modal visible={Boolean(selectedWorker)} transparent animationType="slide" onRequestClose={() => setSelectedWorker(null)}>
      <View style={styles.modalBackdrop}>
        <View style={styles.detailSheet}>
          <View style={styles.sheetHandle} />
          <View style={styles.detailHeader}>
            {selectedWorker?.profileImageUrl
              ? <Image source={{ uri: selectedWorker.profileImageUrl }} style={styles.detailAvatarImage} />
              : <View style={styles.detailAvatar}><Text style={styles.detailAvatarText}>{selectedWorker?.name.charAt(0).toUpperCase() || '?'}</Text></View>}
            <View style={styles.detailCopy}>
              <Text style={styles.detailName}>{selectedWorker?.name}</Text>
              <Text style={styles.detailMeta}>{selectedWorker?.rating === null || selectedWorker?.rating === undefined ? 'No rating yet' : `★ ${selectedWorker.rating.toFixed(1)} · ${selectedWorker.reviewCount} reviews`}</Text>
              {!!selectedWorker?.area && <Text style={styles.detailMeta}>{selectedWorker.area}</Text>}
            </View>
            <Pressable style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]} onPress={() => setSelectedWorker(null)} accessibilityRole="button" accessibilityLabel="Close saved worker profile">
              <Ionicons name="close" size={20} color={colors.text} />
            </Pressable>
          </View>
          <View style={styles.detailStats}>
            <View style={styles.detailStat}><Text style={styles.detailStatValue}>{selectedWorker?.dailyRate === null || selectedWorker?.dailyRate === undefined ? '—' : `₹${selectedWorker.dailyRate}`}</Text><Text style={styles.detailStatLabel}>daily rate</Text></View>
            <View style={styles.detailStat}><Text style={styles.detailStatValue}>{selectedWorker?.travelRadius === null || selectedWorker?.travelRadius === undefined ? '—' : `${selectedWorker.travelRadius} km`}</Text><Text style={styles.detailStatLabel}>travel radius</Text></View>
            <View style={styles.detailStat}><Text style={styles.detailStatValue}>{selectedWorker?.available ? 'Free' : 'Busy'}</Text><Text style={styles.detailStatLabel}>today</Text></View>
          </View>
          {!!selectedWorker?.skills.length && <View style={styles.skillRow}>{selectedWorker.skills.map((skill) => <View key={skill} style={styles.skillChip}><Text style={styles.skillChipText}>{skill}</Text></View>)}</View>}
          <Text style={styles.detailAvailability}>{selectedWorker?.available ? 'This worker is free today.' : selectedWorker?.bookedThrough ? `Booked until ${dateLabel(selectedWorker.bookedThrough)}.` : 'This worker is not free today.'}</Text>
          <Pressable
            style={({ pressed }) => [styles.requestButton, (!selectedWorker || !onStartRequest) && styles.disabled, pressed && selectedWorker && onStartRequest && styles.pressed]}
            onPress={() => {
              if (!selectedWorker || !onStartRequest) return;
              const worker = selectedWorker;
              setSelectedWorker(null);
              onStartRequest(worker);
            }}
            disabled={!selectedWorker || !onStartRequest}
            accessibilityRole="button"
            accessibilityLabel="Choose dates and request this worker"
          >
            <Text style={styles.requestButtonText}>Choose dates and request</Text>
          </Pressable>
          <Text style={styles.detailNote}>You will choose the work dates and details before sending the request.</Text>
        </View>
      </View>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  header: { ...appHeader },
  headerSide: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  backButton: { ...appHeaderButton },
  heading: { flex: 1, color: colors.text, fontSize: 22, lineHeight: 28, fontWeight: '800', textAlign: 'center', letterSpacing: -0.2 },
  refreshButton: { ...appHeaderButton },
  filters: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.xl, paddingVertical: spacing.sm },
  filter: { minHeight: 46, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 22, borderWidth: 1, borderColor: colors.border, borderRadius: radii.pill, backgroundColor: colors.surface },
  filterSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  filterTextSelected: { color: '#FFFFFF' },
  disabledText: { color: colors.muted },
  list: { gap: spacing.md, paddingHorizontal: spacing.xl, paddingTop: spacing.md, paddingBottom: spacing.xxxl },
  card: { minHeight: 124, flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  avatarImage: { width: 56, height: 56, borderRadius: 28 },
  avatar: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceMuted },
  avatarText: { color: colors.text, fontSize: 23, fontWeight: '700' },
  copy: { flex: 1, minWidth: 90, gap: 5 },
  workerNameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  workerName: { color: colors.text, fontSize: 19, fontWeight: '800' },
  removeButton: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: radii.sm, borderWidth: 1, borderColor: colors.dangerSoft, backgroundColor: colors.dangerSoft },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  badge: { overflow: 'hidden', color: colors.success, fontSize: 11, fontWeight: '800', backgroundColor: colors.successSoft, paddingHorizontal: 8, paddingVertical: 4, borderRadius: 10 },
  meta: { color: colors.muted, fontSize: 13 },
  savedBadge: { color: colors.primary, fontSize: 10, fontWeight: '800', backgroundColor: colors.primarySoft, paddingHorizontal: 7, paddingVertical: 4, borderRadius: radii.pill },
  availability: { alignSelf: 'flex-start', overflow: 'hidden', fontSize: 12, fontWeight: '700', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10 },
  available: { color: colors.success, backgroundColor: colors.successSoft },
  booked: { color: colors.warning, backgroundColor: colors.warningSoft },
  alertRow: { minHeight: 32, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 5 },
  alertLabel: { color: colors.muted, fontSize: 12, flexShrink: 1 },
  empty: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xxxl },
  emptyCard: { alignItems: 'center', gap: spacing.sm, padding: spacing.xxl, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  emptyTitle: { color: colors.text, fontSize: 19, fontWeight: '800', textAlign: 'center' },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  errorCard: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.dangerSoft, backgroundColor: colors.dangerSoft },
  errorCopy: { flex: 1, gap: spacing.sm },
  error: { color: colors.danger, fontSize: 14, lineHeight: 19 },
  retryButton: { alignSelf: 'flex-start', minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, borderRadius: radii.pill, backgroundColor: colors.surface },
  retryText: { color: colors.danger, fontSize: 13, fontWeight: '800' },
  footerNote: { color: colors.muted, fontSize: 12, lineHeight: 18, paddingHorizontal: spacing.sm, textAlign: 'center' },
  pressed: { transform: [{ scale: 0.98 }] },
  disabled: { opacity: 0.55 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15, 23, 42, 0.42)' },
  detailSheet: { padding: spacing.xl, paddingBottom: spacing.xxxl, borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl, backgroundColor: colors.surface },
  sheetHandle: { width: 42, height: 4, borderRadius: radii.pill, backgroundColor: colors.border, alignSelf: 'center', marginBottom: spacing.lg },
  detailHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  detailAvatarImage: { width: 64, height: 64, borderRadius: 32 },
  detailAvatar: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  detailAvatarText: { color: colors.primary, fontSize: 26, fontWeight: '800' },
  detailCopy: { flex: 1, gap: 3 },
  detailName: { color: colors.text, fontSize: 21, fontWeight: '800' },
  detailMeta: { color: colors.muted, fontSize: 13 },
  closeButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.surfaceMuted },
  detailStats: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  detailStat: { flex: 1, alignItems: 'center', paddingVertical: spacing.md, borderRadius: radii.md, backgroundColor: colors.surfaceMuted },
  detailStatValue: { color: colors.text, fontSize: 15, fontWeight: '800' },
  detailStatLabel: { color: colors.muted, fontSize: 11, marginTop: 3 },
  skillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.lg },
  skillChip: { paddingHorizontal: 10, paddingVertical: 7, borderRadius: radii.pill, backgroundColor: colors.primarySoft },
  skillChipText: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  detailAvailability: { color: colors.text, fontSize: 14, lineHeight: 20, marginTop: spacing.lg },
  requestButton: { minHeight: 54, alignItems: 'center', justifyContent: 'center', marginTop: spacing.lg, borderRadius: radii.pill, backgroundColor: colors.primary },
  requestButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  detailNote: { color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: spacing.sm },
});
