import { useEffect, useRef, useState } from 'react';
import { formatTractorDuration } from '../api/tractor-duration';
import { ActivityIndicator, AppState, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import * as Notifications from 'expo-notifications';
import { Ionicons } from '@expo/vector-icons';
import { createIdempotencyKey, fetchWorkerRequests, respondToRequest, type RequestDeclineReason, type WorkerRequest } from '../api/requests';
import { colors, radii, spacing } from '../theme';
import Text from './AppText';

const declineReasons: Array<{ value: RequestDeclineReason; label: string }> = [
  { value: 'already_booked', label: 'Already booked' },
  { value: 'too_far', label: 'Too far' },
  { value: 'field_not_suitable', label: 'Field not suitable' },
  { value: 'tractor_needs_repair', label: 'Tractor needs repair' },
  { value: 'not_available', label: 'Not available' },
];

/** Foreground fallback for tractor offers, including on Requests and Profile. */
export default function TractorOfferPrompt({ workerId, onResponded }: { workerId: string; onResponded: () => void }) {
  const [offer, setOffer] = useState<WorkerRequest | null>(null);
  const [declining, setDeclining] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const dismissed = useRef(new Set<string>());
  const current = useRef<WorkerRequest | null>(null);
  const busy = useRef(false);
  const keys = useRef(new Map<string, string>());

  useEffect(() => {
    let active = true;
    let refreshing = false;
    const refresh = async () => {
      if (!active || refreshing || busy.current || (AppState.currentState && AppState.currentState !== 'active')) return;
      refreshing = true;
      try {
        const requests = (await fetchWorkerRequests(workerId, 'new')).filter((item) =>
          item.request.serviceType === 'tractor' && item.responseStatus === 'pending'
          && item.request.status === 'open' && Date.parse(item.expiresAt) > Date.now());
        if (!active || busy.current) return;
        if (current.current && requests.some((item) => item.request.id === current.current?.request.id)) return;
        const next = requests.find((item) => !dismissed.current.has(item.request.id)) ?? null;
        current.current = next;
        setOffer(next);
        setDeclining(false);
        setError('');
      } catch {
        // A later poll or foreground notification will retry.
      } finally { refreshing = false; }
    };
    void refresh();
    const interval = setInterval(() => { void refresh(); }, 8000);
    const appState = AppState.addEventListener('change', (state) => { if (state === 'active') void refresh(); });
    const notification = Platform.OS === 'web' ? null : Notifications.addNotificationReceivedListener((event) => {
      if (event.request.content.data?.type === 'request_created') void refresh();
    });
    return () => { active = false; clearInterval(interval); appState.remove(); notification?.remove(); };
  }, [workerId]);

  function dismiss() {
    if (busy.current) return;
    if (current.current) dismissed.current.add(current.current.request.id);
    current.current = null;
    setOffer(null);
    setDeclining(false);
    setError('');
  }

  async function respond(status: 'accepted' | 'declined', reason?: RequestDeclineReason) {
    if (!offer || busy.current) return;
    if (Date.parse(offer.expiresAt) <= Date.now()) { dismiss(); return; }
    const keyId = `${offer.request.id}:${status}:${reason ?? ''}`;
    const key = keys.current.get(keyId) ?? createIdempotencyKey(`request-${status}`);
    keys.current.set(keyId, key);
    busy.current = true;
    setSaving(true);
    setError('');
    try {
      await respondToRequest(offer.request.id, workerId, status, reason, key);
      keys.current.delete(keyId);
      dismissed.current.add(offer.request.id);
      current.current = null;
      setOffer(null);
      setDeclining(false);
      onResponded();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save your response. Please try again.');
    } finally { busy.current = false; setSaving(false); }
  }

  return <Modal visible={offer !== null} transparent animationType="slide" onRequestClose={dismiss}>
    <View style={styles.backdrop}>
      <View style={styles.sheet} accessibilityViewIsModal>
        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.icon}><Ionicons name="notifications-outline" size={24} color={colors.primary} /></View>
          <Text style={styles.title}>{declining ? 'Why decline?' : 'New tractor offer'}</Text>
          {offer && <>
            <Text style={styles.name}>{offer.farmer?.name ?? 'Farmer'} · {offer.request.workType}</Text>
            <Text style={styles.copy}>{offer.request.startAt ? new Date(offer.request.startAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' }) : offer.request.startDate} · {formatTractorDuration(offer.request.durationHours)}</Text>
            <Text style={styles.copy}>{typeof offer.distanceKm === 'number' ? `${offer.distanceKm.toFixed(1)} km${offer.distanceIsApproximate ? ' approx.' : ' driving'}` : offer.request.area}</Text>
            <Text style={styles.name}>₹{offer.request.payPerDay.toLocaleString('en-IN')} total</Text>
            {declining ? declineReasons.filter((reason) => offer.request.tractorServiceMode !== 'driver_only' || reason.value !== 'tractor_needs_repair').map((reason) => <Pressable key={reason.value} style={styles.reason} disabled={saving} onPress={() => { void respond('declined', reason.value); }} accessibilityRole="button"><Text style={styles.name}>{reason.label}</Text></Pressable>) : <>
              <Pressable style={styles.accept} disabled={saving} onPress={() => { void respond('accepted'); }} accessibilityRole="button">{saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.acceptText}>Accept offer</Text>}</Pressable>
              <Pressable style={styles.reason} disabled={saving} onPress={() => setDeclining(true)} accessibilityRole="button"><Text style={styles.name}>Decline</Text></Pressable>
            </>}
            {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
            <Pressable style={styles.later} disabled={saving} onPress={declining ? () => setDeclining(false) : dismiss} accessibilityRole="button"><Text style={styles.link}>{declining ? 'Go back' : 'Close'}</Text></Pressable>
          </>}
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.48)' },
  sheet: { maxHeight: '90%', backgroundColor: colors.surface, borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl },
  content: { padding: spacing.xl, paddingBottom: 28, gap: 10 },
  icon: { width: 44, height: 44, borderRadius: 16, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 23, fontWeight: '800', color: colors.text },
  name: { fontSize: 16, fontWeight: '800', color: colors.text },
  copy: { fontSize: 15, color: colors.muted },
  accept: { minHeight: 48, borderRadius: 24, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  acceptText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  reason: { minHeight: 46, borderRadius: 14, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  later: { minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  link: { color: colors.primary, fontWeight: '700' },
  error: { color: colors.danger, fontSize: 14 },
});
