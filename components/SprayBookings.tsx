import { useEffect, useRef, useState } from 'react';
import { AppState, Pressable as TabPressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import AppDialog from './AppDialog';
import Text from './AppText';
import { EmptyState, InlineNotice, MotionPressable, PrimaryButton, ScreenContainer, ScreenHeader, SecondaryButton } from './ui';
import { serviceBookingStyles as bookingStyles } from './servicePresentation';
import { SprayBookingBadge, SprayCard, SprayHeading, SprayMuted, SprayRequestExpiry, SprayRow, sprayMoney, sprayTimeLabel, useSprayForeground, useSprayPendingTick } from './SprayUI';
import { cancelSprayBooking, fetchFarmerSprayBookings, fetchSprayOperator, sprayServiceName, type SprayBooking } from '../api/spray';
import { userFacingError } from '../api/http';
import { createIdempotencyKey } from '../api/requests';
import { groupSprayBookings, type SprayBookingBucket } from './useFarmerSprayBookings';
import SprayBookingContact from './SprayBookingContact';

export type SprayBookingsProps = {
  onBack: () => void;
  onOpenFind?: () => void;
  initialBucket?: SprayBookingBucket;
  initialBookingId?: string | null;
};

export default function SprayBookings({ onBack, onOpenFind, initialBucket = 'upcoming', initialBookingId = null }: SprayBookingsProps) {
  const { width, fontScale } = useWindowDimensions();
  const [bucket, setBucket] = useState<SprayBookingBucket>(initialBucket);
  const [expandedId, setExpandedId] = useState<string | null>(initialBookingId);
  const [bookings, setBookings] = useState<SprayBooking[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [target, setTarget] = useState<SprayBooking | null>(null);
  const [cancelError, setCancelError] = useState('');
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const cancelKeys = useRef(new Map<string, string>());
  const loaded = useRef(false);
  const knownNames = useRef(new Set<string>());
  const foreground = useSprayForeground();
  const pendingTick = useSprayPendingTick(bookings.some((booking) => booking.status === 'pending'));
  useEffect(() => {
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') setRetry((n) => n + 1);
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(!loaded.current);
    setError('');
    fetchFarmerSprayBookings(controller.signal).then(async (result) => {
      if (controller.signal.aborted) return;
      loaded.current = true;
      setBookings(result.bookings);
      setLoading(false);
      const ids = [...new Set(result.bookings.map((booking) => booking.operatorId))];
      await Promise.all(ids.map(async (id) => {
        if (knownNames.current.has(id)) return;
        try {
          const operator = await fetchSprayOperator(id, controller.signal);
          if (!controller.signal.aborted) {
            knownNames.current.add(id);
            setNames((previous) => ({ ...previous, [id]: operator.name }));
          }
        } catch { /* Booking details remain usable if a profile is unavailable. */ }
      }));
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setError(userFacingError(err, 'Could not load your spray bookings.'));
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [retry, foreground, pendingTick]);

  async function cancel() {
    if (!target || inFlight.current) return;
    const id = target.id;
    const key = cancelKeys.current.get(id) ?? createIdempotencyKey('spray.cancel');
    cancelKeys.current.set(id, key);
    inFlight.current = true;
    setSaving(true);
    setCancelError('');
    try {
      const updated = await cancelSprayBooking(id, key);
      setBookings((previous) => previous.map((booking) => booking.id === id ? updated : booking));
      setTarget(null);
      setRetry((n) => n + 1);
    } catch (err: unknown) {
      setCancelError(userFacingError(err, 'Could not cancel this booking. Please try again.'));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const groups = groupSprayBookings(bookings);
  function card(booking: SprayBooking) {
    const canCancel = (booking.status === 'confirmed' || booking.status === 'pending') && Date.parse(booking.startAt) > Date.now();
    return <SprayCard key={booking.id}>
      <View style={bookingStyles.cardMain}>
        <View style={bookingStyles.avatar}><Text style={bookingStyles.avatarText}>{(names[booking.operatorId] ?? 'S').charAt(0).toUpperCase()}</Text></View>
        <View style={bookingStyles.cardCopy}>
          <View style={bookingStyles.nameAndBadge}><Text style={bookingStyles.personName}>{booking.operatorName ?? names[booking.operatorId] ?? 'Spray operator'}</Text>
            <SprayBookingBadge booking={booking} /></View>
          <Text style={bookingStyles.cardMeta}>{booking.crop} · {booking.areaAcres} acres</Text>
          {sprayServiceName(booking.serviceType) && <Text style={bookingStyles.cardMeta}>{sprayServiceName(booking.serviceType)}</Text>}
          <Text style={bookingStyles.cardMeta}>{new Date(booking.startAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })} · {sprayTimeLabel(booking.startAt)}</Text>
        </View>
      </View>
      <SprayRequestExpiry booking={booking} />
      <SprayBookingContact booking={booking} viewer="farmer" />
      {booking.ratePerAcre != null && <Text style={bookingStyles.personName}>{sprayMoney(booking.ratePerAcre * booking.areaAcres)} total</Text>}
      <MotionPressable style={styles.detailToggle} accessibilityRole="button" aria-expanded={expandedId === booking.id} accessibilityState={{ expanded: expandedId === booking.id }}
        onPress={() => setExpandedId(expandedId === booking.id ? null : booking.id)}>
        <Text style={bookingStyles.tabTextSelected}>{expandedId === booking.id ? 'Hide details' : 'View details'}</Text>
      </MotionPressable>
      {expandedId === booking.id && <>
        <SprayRow label="Time" value={`${sprayTimeLabel(booking.startAt)} – ${sprayTimeLabel(booking.endAt)}`} />
        <SprayRow label="Farm" value={booking.location.address} />
        <SprayMuted>Reference {booking.id}</SprayMuted>
      </>}
      {canCancel && <SecondaryButton label="Cancel booking" danger onPress={() => { setCancelError(''); setTarget(booking); }} />}
    </SprayCard>;
  }
  return <ScreenContainer>
    <ScreenHeader title="Spray bookings" subtitle="View and manage your farm bookings." onBack={onBack} />
    <View style={[bookingStyles.tabs, { marginHorizontal: 0 }, (width < 360 || fontScale > 1.3) && styles.verticalTabs]} accessibilityRole="tablist">
      {(['upcoming', 'pending', 'past'] as const).map((value) => <TabPressable key={value} accessibilityRole="tab"
        aria-selected={bucket === value}
        accessibilityState={{ selected: bucket === value }} onPress={() => setBucket(value)}
        style={[bookingStyles.tab, (width < 360 || fontScale > 1.3) && styles.verticalTab, bucket === value && bookingStyles.tabSelected]}>
        <Text style={bucket === value ? bookingStyles.tabTextSelected : bookingStyles.tabText}>{value.charAt(0).toUpperCase() + value.slice(1)}</Text>
        <Text style={bookingStyles.tabCount}>{groups[value].length}</Text>
      </TabPressable>)}
    </View>
    {loading && <EmptyState loading title="Loading" message="Checking your spray bookings." />}
    {!!error && (loaded.current ? <InlineNotice tone="danger"><Text>Updates unavailable. Showing the last loaded bookings.</Text>
      <SecondaryButton label="Try again" onPress={() => setRetry((n) => n + 1)} /></InlineNotice>
      : <EmptyState title="Unable to load bookings" message={error} actionLabel="Try again" onAction={() => setRetry((n) => n + 1)} />)}
    {!loading && (!error || loaded.current) && <>
      {!groups[bucket].length && <EmptyState icon="calendar-outline" title={`No ${bucket} bookings`} message="Your spray requests and bookings will appear here." />}
      {groups[bucket].map(card)}
      {onOpenFind && <PrimaryButton label="Find spray operators" onPress={onOpenFind} />}
    </>}
    <AppDialog visible={Boolean(target)} title="Cancel spray booking?" message="This will release the reserved time. The operator will be notified."
      confirmLabel="Cancel booking" cancelLabel="Keep booking" tone="danger" loading={saving} error={cancelError}
      onConfirm={() => { void cancel(); }} onCancel={() => { if (!inFlight.current) setTarget(null); }} />
  </ScreenContainer>;
}

const styles = StyleSheet.create({
  detailToggle: { minHeight: 48, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 8 },
  verticalTabs: { flexDirection: 'column' },
  verticalTab: { flex: 0, flexBasis: 'auto', minHeight: 48, paddingHorizontal: 12, justifyContent: 'space-between' },
});
