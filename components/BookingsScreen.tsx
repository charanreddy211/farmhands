import { serviceBookingStyles } from './servicePresentation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Linking, Modal, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Text from './AppText';
import { Ionicons } from '@expo/vector-icons';
import {
  BookingBucket,
  BookingCancellationReason,
  BookingDetails,
  BookingListItem,
  cancelBooking,
  cancelRequest,
  createIdempotencyKey,
  fetchBookingDetails,
  fetchBookings,
} from '../api/requests';
import { BookingWorkerReview, fetchBookingWorkerReview } from '../api/workers';
import RateWorkerScreen from './RateWorkerScreen';
import { appHeader, appHeaderButton, colors, radii, shadows, spacing } from '../theme';
import BookingChat from './BookingChat';
import TractorLiveLocationCard from './TractorLiveLocationCard';
import TractorJourneyCard, { tractorJourneyLabel } from './TractorJourneyCard';
import { formatTractorDuration } from '../api/tractor-duration';
import type { ReportTarget } from './supportTypes';
import { MotionPressable, PrimaryButton as SharedPrimaryButton, SecondaryButton as SharedSecondaryButton, StatusBadge, statusToneFor } from './ui';
import { RequestErrorState, RequestLoadingState } from './RequestState';
import BookingDetailsDisclosure from './BookingDetailsDisclosure';
import { useFarmerSprayBookings, type SprayBookingBucket } from './useFarmerSprayBookings';
import SprayBookingContact from './SprayBookingContact';
import { SprayBookingBadge, sprayMoney, sprayTimeLabel } from './SprayUI';
import { sprayServiceName } from '../api/spray';
import RoleTabButton, { roleNavigationStyles } from './RoleTabButton';

const Pressable = MotionPressable;

type Props = {
  farmerId: string;
  alertCount: number;
  alertCountError: string;
  initialBucket?: BookingBucket;
  initialFocus?: { requestId: string; workerId?: string };
  onFindWorkers: () => void;
  onBack: () => void;
  onOpenAlerts: () => void;
  onOpenProfile: () => void;
  onReportUser: (target: ReportTarget) => void;
  onOpenSprayBookings?: (bucket?: SprayBookingBucket, bookingId?: string) => void;
};

const buckets: BookingBucket[] = ['upcoming', 'pending', 'past'];
function isBookingBucket(value: unknown): value is BookingBucket {
  return value === 'upcoming' || value === 'pending' || value === 'past';
}

const farmerLabourCancellationReasons: Array<{ value: BookingCancellationReason; label: string }> = [
  { value: 'plans_changed', label: 'Plans changed' },
  { value: 'found_another_worker', label: 'Found another worker' },
  { value: 'dates_changed', label: 'Dates changed' },
  { value: 'other', label: 'Other' },
];
const farmerTractorCancellationReasons: Array<{ value: BookingCancellationReason; label: string }> = [
  { value: 'plans_changed', label: 'Plans changed' },
  { value: 'found_another_worker', label: 'Found another driver' },
  { value: 'field_not_ready', label: 'Field is not ready' },
];

function Icon({ name, size = 20, color = colors.text }: {
  name: keyof typeof Ionicons.glyphMap;
  size?: number;
  color?: string;
}) {
  return <Ionicons name={name} size={size} color={color} />;
}

function formatDate(value: string, includeYear = false): string {
  return new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(includeYear ? { year: 'numeric' } : {}),
  });
}

function formatDateRange(start: string, end: string): string {
  return start === end
    ? formatDate(start, true)
    : `${formatDate(start)} – ${formatDate(end, true)}`;
}

function formatTractorStart(value: string | null | undefined): string {
  return value
    ? new Date(value).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
    : 'Start time unavailable';
}

function countdown(expiresAt: string): string {
  const remaining = new Date(expiresAt).getTime() - Date.now();
  if (remaining <= 0) return 'Reply deadline passed';
  if (remaining < 60_000) {
    const seconds = Math.ceil(remaining / 1000);
    return `Reply due in 0:${String(seconds).padStart(2, '0')}`;
  }
  const hours = Math.floor(remaining / 3600000);
  const minutes = Math.floor((remaining % 3600000) / 60000);
  return hours ? `Reply due in ${hours}h` : `Reply due in ${minutes}m`;
}

function humanStatus(value: string): string {
  return value === 'pending' ? 'Waiting for reply'
    : value === 'confirmed' ? 'Confirmed'
      : value === 'completed' ? 'Completed'
        : value === 'cancelled' ? 'Cancelled'
          : value === 'declined' ? 'Declined'
            : value === 'expired' ? 'Expired'
              : value.charAt(0).toUpperCase() + value.slice(1);
}

function bookingItemStatus(item: BookingListItem, bucket: BookingBucket): string {
  if (item.type === 'expired') return 'Expired';
  if (item.request.serviceType === 'tractor' && item.booking?.status === 'confirmed') {
    return tractorJourneyLabel(item.booking.tractorProgress);
  }
  if (item.booking?.status) return humanStatus(item.booking.status);
  if (bucket === 'pending') return 'Waiting for reply';
  return humanStatus(item.responseStatus);
}

export default function BookingsScreen({
  farmerId,
  alertCount,
  alertCountError,
  initialBucket = 'upcoming',
  initialFocus,
  onFindWorkers,
  onBack,
  onOpenAlerts,
  onOpenProfile,
  onReportUser,
  onOpenSprayBookings,
}: Props) {
  const { width, fontScale } = useWindowDimensions();
  const stackedTabs = width < 360 || fontScale > 1.2;
  const spray = useFarmerSprayBookings();
  const [bucket, setBucket] = useState<BookingBucket>(initialBucket);
  const [items, setItems] = useState<Record<BookingBucket, BookingListItem[]>>({
    upcoming: [],
    pending: [],
    past: [],
  });
  const [selectedItem, setSelectedItem] = useState<BookingListItem | null>(null);
  const [detail, setDetail] = useState<BookingDetails | null>(null);
  const [workerReview, setWorkerReview] = useState<BookingWorkerReview | null>(null);
  const [ratingOpen, setRatingOpen] = useState(false);
  const [ratingSubmitted, setRatingSubmitted] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState<BookingCancellationReason | null>(null);
  const [loading, setLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const refreshInProgress = useRef(false);
  const focusedBooking = useRef<string | null>(null);
  const cancelIdempotencyKey = useRef<{ fingerprint: string; key: string } | null>(null);
  const cancellationLock = useRef(false);
  const activeBucket = isBookingBucket(bucket) ? bucket : 'upcoming';
  const activeItems = items[activeBucket];
  const visibleItems = Array.isArray(activeItems) ? activeItems : [];

  const loadBookings = useCallback(async (showLoading = true) => {
    if (refreshInProgress.current) return;
    refreshInProgress.current = true;
    if (showLoading) setLoading(true);
    setError('');
    try {
      const [upcoming, pending, past] = await Promise.all(
        buckets.map((view) => fetchBookings(farmerId, 'farmer', view)),
      );
      setItems({ upcoming, pending, past });
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load bookings. Please try again.');
    } finally {
      if (showLoading) setLoading(false);
      refreshInProgress.current = false;
    }
  }, [farmerId]);

  useEffect(() => {
    void loadBookings();
    const refreshInterval = setInterval(() => {
      if (AppState.currentState === 'active') void loadBookings(false);
    }, 10000);
    return () => clearInterval(refreshInterval);
  }, [loadBookings]);

  useEffect(() => {
    if (!initialFocus || loading) return;
    const focusKey = `${initialFocus.requestId}:${initialFocus.workerId ?? ''}`;
    if (focusedBooking.current === focusKey) return;
    for (const view of buckets) {
      const item = items[view].find((entry) => entry.request.id === initialFocus.requestId
        && (!initialFocus.workerId || (entry.booking?.workerId ?? entry.worker?.id) === initialFocus.workerId));
      if (item) {
        focusedBooking.current = focusKey;
        setBucket(view);
        void openItem(item);
        return;
      }
    }
  }, [initialFocus, items, loading]);

  useEffect(() => {
    if (!selectedItem || selectedItem.type !== 'booking' || !selectedItem.booking || !detail) return undefined;
    let active = true;
    let refreshing = false;
    const refreshSelectedBooking = async () => {
      if (!active || refreshing) return;
      refreshing = true;
      try {
        const latest = await fetchBookingDetails(selectedItem.request.id, selectedItem.booking!.workerId, farmerId);
        if (!active) return;
        setDetail(latest);
        setSelectedItem((current) => current?.booking
          ? {
            ...current,
            booking: {
              ...current.booking,
              status: latest.booking.status,
              tractorProgress: latest.booking.tractorProgress,
            },
          }
          : current);
        if (latest.booking.status === 'completed') {
          const latestReview = await fetchBookingWorkerReview(latest.request.id, latest.booking.workerId, farmerId);
          if (active) setWorkerReview(latestReview);
        }
      } catch {
        // Keep the current booking visible if a background refresh is briefly unavailable.
      } finally {
        refreshing = false;
      }
    };
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void refreshSelectedBooking();
    }, 10000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [detail?.booking.requestId, farmerId, selectedItem?.booking?.workerId, selectedItem?.request.id, selectedItem?.type]);

  async function openItem(item: BookingListItem) {
    setSelectedItem(item);
    setDetail(null);
    setWorkerReview(null);
    setRatingSubmitted(false);
    setError('');
    if (item.type !== 'booking' || !item.booking) return;
    setDetailLoading(true);
    try {
      const [bookingDetails, ratingState] = await Promise.all([
        fetchBookingDetails(item.request.id, item.booking.workerId, farmerId),
        item.booking.status === 'completed'
          ? fetchBookingWorkerReview(item.request.id, item.booking.workerId, farmerId)
          : Promise.resolve(null),
      ]);
      setDetail(bookingDetails);
      setWorkerReview(ratingState);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load booking details.');
    } finally {
      setDetailLoading(false);
    }
  }

  async function callWorker(item: BookingListItem) {
    if (!item.booking) return;
    setSaving(true);
    setError('');
    try {
      const booking = await fetchBookingDetails(item.request.id, item.booking.workerId, farmerId);
      if (!booking.worker.phone) throw new Error('The worker phone number is not available.');
      await Linking.openURL(`tel:${booking.worker.phone}`);
    } catch (callError) {
      setError(callError instanceof Error ? callError.message : 'Could not open the phone dialer.');
    } finally {
      setSaving(false);
    }
  }

  async function submitCancellation() {
    if (!selectedItem || !cancelReason || cancellationLock.current) return;
    cancellationLock.current = true;
    setSaving(true);
    setError('');
    try {
      const fingerprint = JSON.stringify([selectedItem.type, selectedItem.request.id, selectedItem.booking?.workerId, cancelReason]);
      if (cancelIdempotencyKey.current?.fingerprint !== fingerprint) {
        cancelIdempotencyKey.current = {
          fingerprint, key: createIdempotencyKey(selectedItem.type === 'booking' ? 'booking-cancel' : 'request-cancel'),
        };
      }
      const idempotencyKey = cancelIdempotencyKey.current.key;
      if (selectedItem.type === 'booking' && selectedItem.booking) {
        await cancelBooking(selectedItem.request.id, selectedItem.booking.workerId, farmerId, cancelReason, idempotencyKey);
      } else {
        await cancelRequest(selectedItem.request.id, farmerId, cancelReason, idempotencyKey);
      }
      cancelIdempotencyKey.current = null;
      setCancelOpen(false);
      setCancelReason(null);
      setSelectedItem(null);
      setDetail(null);
      await loadBookings();
    } catch (cancelError) {
      setError(cancelError instanceof Error ? cancelError.message : 'Could not cancel this booking.');
    } finally {
      cancellationLock.current = false;
      setSaving(false);
    }
  }

  async function openFarmMap() {
    const mapLink = detail?.farmer.farmMapLink;
    if (!mapLink) {
      setError('This farm does not have a saved map pin.');
      return;
    }
    try {
      await Linking.openURL(mapLink);
    } catch (mapError) {
      setError(mapError instanceof Error ? mapError.message : 'Could not open the farm map.');
    }
  }

  const selectedRequest = selectedItem?.request;
  const selectedType = selectedItem?.type;
  const selectedIsTractor = selectedItem?.request.serviceType === 'tractor';
  const selectedName = selectedItem?.worker?.name?.trim() || detail?.worker?.name?.trim()
    || (selectedItem?.type === 'request' && !selectedIsTractor ? 'Farm worker request' : selectedIsTractor ? 'Tractor owner' : 'worker');
  const cancelReasons = selectedIsTractor ? farmerTractorCancellationReasons : farmerLabourCancellationReasons;
  const confirmedPeopleCount = selectedItem?.booking?.peopleCount ?? selectedRequest?.peopleNeeded ?? 0;
  const durationDays = selectedRequest
    ? Math.max(1, Math.round(
      (new Date(`${selectedRequest.endDate}T00:00:00`).getTime()
        - new Date(`${selectedRequest.startDate}T00:00:00`).getTime()) / 86400000,
    ) + 1)
    : 0;
  const totalCost = selectedRequest
    ? selectedRequest.serviceType === 'tractor'
      ? selectedRequest.payPerDay
      : confirmedPeopleCount * durationDays * selectedRequest.payPerDay
    : 0;

  if (ratingOpen && selectedItem?.booking && detail) {
    return <RateWorkerScreen
      requestId={selectedItem.request.id}
      workerId={selectedItem.booking.workerId}
      farmerId={farmerId}
      workerName={detail.worker.name?.trim() || selectedName}
      workerImageUrl={detail.worker.profileImageUrl}
      requestTitle={selectedItem.request.workType}
      startDate={selectedItem.request.startDate}
      endDate={selectedItem.request.endDate}
      peopleNeeded={selectedItem.booking.peopleCount ?? selectedItem.request.peopleNeeded}
      onBack={() => setRatingOpen(false)}
      onSubmitted={() => {
        setRatingOpen(false);
        setRatingSubmitted(true);
        setWorkerReview((current) => current ? { ...current, canRate: false } : current);
        void loadBookings();
      }}
    />;
  }

  return <View style={styles.page}>
    <View style={styles.header}>
      <Pressable
        style={styles.backButton}
        onPress={selectedItem ? () => { setSelectedItem(null); setDetail(null); setError(''); } : onBack}
        accessibilityRole="button"
        accessibilityLabel={selectedItem ? 'Back to bookings' : 'Find workers'}
      >
        <Icon name="chevron-back" size={22} />
      </Pressable>
      <View style={styles.headerCopy}>
        <Text style={styles.heading}>{selectedItem?.type === 'expired' ? 'Request expired' : selectedItem ? 'Booking details' : 'Bookings'}</Text>
        {selectedItem && <Text style={styles.subtitle}>Dates, work details, and contact.</Text>}
      </View>
      <View style={styles.headerEndSpacer} />
    </View>

    {!selectedItem ? <>
      <View style={[styles.tabs, stackedTabs && styles.verticalTabs]} accessibilityRole="tablist">
        {buckets.map((value) => <Pressable
          key={value}
          style={[styles.tab, stackedTabs && styles.verticalTab, activeBucket === value && styles.tabSelected]}
          onPress={() => { setBucket(value); setError(''); }}
          accessibilityRole="tab"
          aria-selected={activeBucket === value}
          accessibilityState={{ selected: activeBucket === value }}
        >
          <Text style={[styles.tabText, activeBucket === value && styles.tabTextSelected]}>
            {value === 'upcoming' ? 'Upcoming' : value === 'pending' ? 'Pending' : 'Past'}
          </Text>
          <Text style={[styles.tabCount, activeBucket === value && styles.tabTextSelected]}>
            {(Array.isArray(items[value]) ? items[value].length : 0) + (onOpenSprayBookings ? spray.groups[value].length : 0)}
          </Text>
        </Pressable>)}
      </View>
      <ScrollView contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
        {!!error && <RequestErrorState message={error} onRetry={() => { void loadBookings(); }} compact />}
        {onOpenSprayBookings && !!spray.error && <RequestErrorState message={spray.error} onRetry={spray.refresh} compact />}
        {onOpenSprayBookings && spray.groups[activeBucket].map((booking) => <View key={`spray-${booking.id}`} style={serviceBookingStyles.bookingCard}>
          <View style={serviceBookingStyles.cardMain}>
            <View style={serviceBookingStyles.avatar}><Ionicons name="leaf-outline" size={25} color={colors.primary} /></View>
            <View style={serviceBookingStyles.cardCopy}>
              <View style={serviceBookingStyles.nameAndBadge}><Text style={serviceBookingStyles.personName}>{booking.operatorName ?? 'Spray service'}</Text><SprayBookingBadge booking={booking} /></View>
              <Text style={serviceBookingStyles.cardMeta}>{booking.crop} · {booking.areaAcres} acres</Text>
              {sprayServiceName(booking.serviceType) && <Text style={serviceBookingStyles.cardMeta}>{sprayServiceName(booking.serviceType)}</Text>}
              <Text style={serviceBookingStyles.cardMeta}>{new Date(booking.startAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' })} · {sprayTimeLabel(booking.startAt)} – {sprayTimeLabel(booking.endAt)}</Text>
              {booking.ratePerAcre != null && <Text style={serviceBookingStyles.cardMeta}>{sprayMoney(booking.ratePerAcre * booking.areaAcres)} total</Text>}
            </View>
          </View>
          <SprayBookingContact booking={booking} viewer="farmer" />
          <SharedSecondaryButton label="View details" onPress={() => onOpenSprayBookings(activeBucket, booking.id)} />
        </View>)}
        {loading || (onOpenSprayBookings && spray.loading) ? <RequestLoadingState label="Loading bookings…" />
          : visibleItems.length === 0 && (!onOpenSprayBookings || spray.groups[activeBucket].length === 0) ? <View style={styles.emptyState}>
            <View style={styles.emptyIcon}><Icon name={activeBucket === 'past' ? 'time-outline' : 'reader-outline'} size={38} color={colors.primary} /></View>
            <Text style={styles.emptyTitle}>{activeBucket === 'upcoming' ? 'No bookings yet' : activeBucket === 'pending' ? 'No pending replies' : 'No past bookings'}</Text>
            <Text style={styles.emptyText}>{activeBucket === 'upcoming' ? 'Find workers and send a request.' : activeBucket === 'pending' ? 'Waiting requests appear here.' : 'Past work appears here.'}</Text>
            {activeBucket === 'upcoming' && <PrimaryButton label="Find workers" onPress={onFindWorkers} disabled={false} />}
          </View> : visibleItems.map((item, index) => <BookingCard
            key={`${item.request.id}-${item.booking?.workerId ?? item.worker?.id ?? item.type}`}
            item={item}
            bucket={activeBucket}
            onOpen={() => { void openItem(item); }}
            onCall={() => { void callWorker(item); }}
            onCancel={() => { setSelectedItem(item); setCancelReason(null); setCancelOpen(true); setError(''); }}
            responding={saving}
            showProgress={visibleItems.findIndex((entry) => entry.request.id === item.request.id) === index}
          />)}
      </ScrollView>
      {!!alertCountError && <Text style={styles.alertCountError} accessibilityRole="alert">{alertCountError}</Text>}
      <View style={roleNavigationStyles.tabBar} accessibilityRole="tablist">
        <RoleTabButton label="Find" icon="search-outline" selected={false} onPress={onFindWorkers} />
        <RoleTabButton label="Bookings" icon="reader-outline" selected onPress={() => undefined} />
        <RoleTabButton label="Updates" icon="notifications-outline" selected={false} badgeCount={alertCount} onPress={onOpenAlerts} />
        <RoleTabButton label="Profile" icon="person-outline" selected={false} onPress={onOpenProfile} />
      </View>
    </> : <ScrollView contentContainerStyle={styles.detailContent} showsVerticalScrollIndicator={false}>
      {selectedType === 'expired' ? <View style={styles.expiredHero}>
        <View style={styles.expiredIcon}><Icon name="time-outline" size={38} color={colors.warning} /></View>
        <Text style={styles.expiredTitle}>{selectedName} did not reply</Text>
          <Text style={styles.expiredCopy}>The reply deadline passed. Nothing was charged.</Text>
      </View> : <View style={styles.personCard}>
        {selectedItem.worker?.profileImageUrl
          ? <Image source={{ uri: selectedItem.worker.profileImageUrl }} style={styles.avatarImage} />
          : <View style={styles.avatar}><Text style={styles.avatarText}>{selectedName.charAt(0).toUpperCase() || '?'}</Text></View>}
        <View style={styles.personCopy}>
          {selectedIsTractor && <Text style={styles.personRole}>TRACTOR DRIVER</Text>}
          <Text style={styles.personName}>{selectedName}</Text>
          {(() => {
            const status = selectedType === 'booking'
              ? humanStatus(selectedItem.booking?.status ?? 'confirmed')
              : humanStatus(selectedItem.responseStatus);
            return <StatusBadge label={status} tone={statusToneFor(status)} icon={status === 'Confirmed' || status === 'Completed' ? 'checkmark-circle-outline' : status === 'Waiting for reply' ? 'time-outline' : status === 'Cancelled' || status === 'Declined' || status === 'Expired' ? 'close-circle-outline' : 'information-circle-outline'} />;
          })()}
        </View>
      </View>}

      {selectedItem && selectedRequest?.serviceType === 'labour' && selectedRequest.confirmedPeople !== undefined
        && <WorkerRequestProgress request={selectedRequest} onFindMore={onFindWorkers} />}
      {selectedType === 'booking' && detail && selectedRequest?.serviceType === 'tractor' && detail.booking.status !== 'cancelled'
        && <TractorJourneyCard viewer="farmer" progress={detail.booking.status === 'completed' ? 'done' : detail.booking.tractorProgress}
          updatedAt={detail.booking.tractorProgressUpdatedAt} />}
      {selectedType === 'booking' && detail && selectedRequest?.serviceType === 'tractor' && <TractorLiveLocationCard requestId={selectedRequest.id} workerId={detail.booking.workerId} userId={farmerId} />}

      {selectedType === 'booking' && selectedRequest && <View style={styles.bookingOverview}>
        <View style={styles.overviewHeading}>
          <View style={styles.overviewIcon}><Icon name="briefcase-outline" color={colors.primary} /></View>
          <View style={styles.personCopy}>
            <Text style={styles.personRole}>BOOKED WORK</Text>
            <Text style={styles.overviewTitle}>{selectedRequest.workType || 'Farm work'}</Text>
          </View>
        </View>
        <View style={styles.overviewLine}>
          <Icon name="calendar-outline" size={17} color={colors.primary} />
          <Text style={styles.overviewMeta}>{selectedIsTractor ? formatTractorStart(selectedRequest.startAt) : formatDateRange(selectedRequest.startDate, selectedRequest.endDate)}</Text>
        </View>
        <View style={styles.overviewLine}>
          <Icon name="cash-outline" size={17} color={colors.primary} />
          <Text style={styles.overviewMeta}>₹{totalCost.toLocaleString('en-IN')}{selectedIsTractor ? ' total' : ' estimated total'}</Text>
        </View>
      </View>}

      {detailLoading ? <View style={styles.loadingState}><ActivityIndicator color={colors.primary} /><Text style={styles.emptyText}>Loading contact and farm details…</Text></View>
        : selectedType === 'booking' ? <BookingDetailsDisclosure><View>
          <DetailRow icon="calendar-outline" label={selectedIsTractor ? 'Start time' : 'Dates'} value={selectedRequest ? selectedIsTractor ? formatTractorStart(selectedRequest.startAt) : formatDateRange(selectedRequest.startDate, selectedRequest.endDate) : ''} />
          {selectedIsTractor && <DetailRow icon="construct-outline" label="Service" value={selectedRequest?.tractorServiceMode === 'driver_only' ? 'Driver only' : 'Tractor + driver'} />}
          {selectedIsTractor && !!selectedRequest?.durationHours && <DetailRow icon="time-outline" label="Duration" value={formatTractorDuration(selectedRequest.durationHours)} />}
          {!!selectedRequest?.crop && selectedRequest.crop !== 'Tractor work' && <DetailRow icon="leaf-outline" label="Crop" value={selectedRequest.crop} />}
          <DetailRow icon="location-outline" label="Farm" value={selectedRequest?.area ?? ''} />
          {detail?.worker.phone && detail.booking.status !== 'cancelled' && <DetailRow icon="call-outline" label="Worker mobile" value={detail.worker.phone} last />}
        </View></BookingDetailsDisclosure> : <View style={styles.detailsCard}>
          <DetailRow icon="calendar-outline" label={selectedRequest?.serviceType === 'tractor' ? 'Start time' : 'Dates'} value={selectedRequest ? selectedRequest.serviceType === 'tractor' ? formatTractorStart(selectedRequest.startAt) : formatDateRange(selectedRequest.startDate, selectedRequest.endDate) : ''} />
          {selectedRequest?.serviceType === 'tractor' && <DetailRow icon="construct-outline" label="Service" value={selectedRequest.tractorServiceMode === 'driver_only' ? 'Driver only' : 'Tractor + driver'} />}
          <DetailRow icon="reader-outline" label="Work" value={selectedRequest?.workType ?? ''} />
          {selectedRequest?.serviceType === 'tractor' && selectedRequest.durationHours && <DetailRow icon="time-outline" label="Duration" value={formatTractorDuration(selectedRequest.durationHours)} />}
          <DetailRow icon="leaf-outline" label="Crop" value={selectedRequest?.crop ?? ''} />
          <DetailRow icon="location-outline" label="Farm" value={selectedRequest?.area ?? ''} />
          {selectedRequest?.serviceType !== 'tractor' && <DetailRow
            icon="people-outline"
            label={selectedItem.booking ? 'People confirmed' : 'People needed'}
            value={selectedItem.booking
              ? `${confirmedPeopleCount} of ${selectedRequest?.peopleNeeded ?? confirmedPeopleCount}`
              : String(selectedRequest?.peopleNeeded ?? 0)}
          />}
          <DetailRow icon="cash-outline" label={selectedRequest?.serviceType === 'tractor' ? 'Total farmer offer' : 'Pay'} value={`₹${selectedRequest?.payPerDay.toLocaleString('en-IN') ?? 0}${selectedRequest?.serviceType === 'tractor' ? ' total' : ' / day'}`} last={!detail?.worker.phone} />
          {detail?.worker.phone && detail.booking.status !== 'cancelled' && <DetailRow icon="call-outline" label="Worker mobile" value={detail.worker.phone} last />}
        </View>}

      {selectedType === 'request' && selectedItem.responseStatus === 'pending' && selectedItem.expiresAt && <Text style={styles.helperText}>{countdown(selectedItem.expiresAt)} · Phone numbers are shared after a worker accepts.</Text>}
      {selectedType === 'request' && selectedItem.declineReason === 'already_booked'
        && <Text style={styles.helperText}>Worker unavailable — they accepted another booking for overlapping dates.</Text>}
      {selectedType === 'booking' && detail && !selectedIsTractor && <View style={styles.costCard}>
        <Text style={styles.costFormula}>{selectedRequest?.serviceType === 'tractor'
          ? 'Agreed total offer'
          : `${confirmedPeopleCount} people × ${durationDays} days × ₹${selectedRequest?.payPerDay}`}</Text>
        <Text style={styles.costTotal}>₹{totalCost.toLocaleString('en-IN')}</Text>
        <Text style={styles.helperText}>Payment is arranged directly with workers.</Text>
      </View>}

      {selectedType === 'booking' && detail && detail.booking.status !== 'cancelled' && <BookingChat
        requestId={detail.booking.requestId}
        workerId={detail.booking.workerId}
        userId={farmerId}
        otherName={detail.worker.name || selectedName}
        phone={detail.worker.phone}
        onCall={() => { if (selectedItem) void callWorker(selectedItem); }}
        quickMessages={selectedIsTractor
          ? ['Please tell me your arrival time.', 'I will share the exact farm location.', 'Call me when you are on the way.']
          : ['Please tell me your arrival time.', 'Please share the exact farm location.', 'I will call before the work starts.']}
      />}

      {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
      <View style={styles.detailActions}>
        {selectedType === 'booking' && detail && detail.booking.status !== 'cancelled' && <BookingContact
          person={selectedIsTractor ? 'tractor owner' : 'farm worker'} phone={detail.worker.phone}
          onCall={detail.worker.phone ? () => { void callWorker(selectedItem); } : undefined} busy={saving} />}
        {selectedType === 'booking' && detail?.farmer.farmMapLink && <SecondaryButton label="Open in Maps" icon="location-outline" onPress={() => { void openFarmMap(); }} />}
        {selectedType === 'booking' && detail?.booking.status === 'completed' && workerReview?.canRate
          && !workerReview.review && !ratingSubmitted && <PrimaryButton
            label="Rate worker"
            icon="star-outline"
            onPress={() => setRatingOpen(true)}
            disabled={detailLoading}
          />}
        {selectedType === 'booking' && detail?.booking.status === 'completed' && (workerReview?.review || ratingSubmitted)
          && <Text style={styles.helperText}>You rated this booking. Thank you for sharing your experience.</Text>}
        {(selectedType === 'booking' && detail?.booking.status === 'confirmed') && <SecondaryButton
          label="Cancel booking"
          danger
          onPress={() => { setCancelReason(null); setCancelOpen(true); }}
        />}
        {selectedType === 'request' && <SecondaryButton
          label="Cancel request"
          onPress={() => { setCancelReason(null); setCancelOpen(true); }}
        />}
        {selectedType === 'booking' && detail && <SecondaryButton label="Report or block worker" icon="flag-outline" onPress={() => onReportUser({ userId: detail.worker.id, name: detail.worker.name || selectedName, role: 'labour' })} />}
        {selectedType === 'expired' && <PrimaryButton label="Find another worker" onPress={onFindWorkers} disabled={false} />}
      </View>
    </ScrollView>}

    <Modal transparent animationType="slide" visible={cancelOpen} onRequestClose={() => { if (!cancellationLock.current) setCancelOpen(false); }}>
      <View style={styles.modalBackdrop}>
        <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalSheet} keyboardShouldPersistTaps="handled">
          <Text style={styles.modalTitle}>{selectedItem?.type === 'booking' ? 'Cancel this booking?' : (selectedItem?.request.confirmedPeople ?? 0) > 0 ? 'Stop waiting for replies?' : 'Cancel this request?'}</Text>
          <Text style={styles.modalCopy}>{selectedType === 'request' && (selectedItem?.request.confirmedPeople ?? 0) > 0
            ? 'Unanswered invitations will close. Your confirmed bookings will stay active.'
            : selectedType === 'booking' && selectedIsTractor
            ? `${selectedName} will be told right away. Please choose a reason.`
            : 'The other person will be told right away. Please choose a reason.'}</Text>
          {cancelReasons.map((reason) => <Pressable
            key={reason.value}
            style={[styles.reasonOption, cancelReason === reason.value && styles.reasonOptionSelected]}
            onPress={() => setCancelReason(reason.value)}
            disabled={saving}
            accessibilityRole="radio"
            aria-checked={cancelReason === reason.value}
            accessibilityState={{ checked: cancelReason === reason.value, disabled: saving }}
          >
            <Text style={styles.reasonText}>{reason.label}</Text>
            <View style={[styles.radio, cancelReason === reason.value && styles.radioSelected]}>{cancelReason === reason.value && <View style={styles.radioDot} />}</View>
          </Pressable>)}
          {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
          <PrimaryButton
            label={saving ? 'Saving…' : selectedType === 'request' && (selectedItem?.request.confirmedPeople ?? 0) > 0 ? 'Stop waiting' : 'Yes, cancel'}
            onPress={() => { void submitCancellation(); }}
            disabled={!cancelReason || saving}
          />
          <SecondaryButton label={selectedType === 'booking' ? 'Keep booking' : 'Keep request'} disabled={saving} onPress={() => { if (!cancellationLock.current) setCancelOpen(false); }} />
        </ScrollView>
      </View>
    </Modal>
  </View>;
}

function WorkerRequestProgress({ request, onFindMore }: { request: BookingListItem['request']; onFindMore?: () => void }) {
  const required = request.peopleNeeded;
  const confirmed = request.confirmedPeople ?? 0;
  const remaining = Math.max(0, required - confirmed);
  const percent = required > 0 ? Math.min(100, confirmed / required * 100) : 0;
  return <View style={styles.progressCard} accessibilityLabel={`${confirmed} of ${required} workers confirmed, ${remaining} still needed`}>
    <View style={styles.progressHeading}>
      <Text style={styles.progressTitle}>Worker progress</Text>
          <Text style={[styles.progressStatus, remaining === 0 && styles.progressComplete]}>{remaining === 0 ? 'Fully staffed' : request.status === 'open' ? 'Filling' : 'Replies closed'}</Text>
    </View>
    <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${percent}%` }]} /></View>
    <View style={styles.progressMetrics}>
      <View style={styles.progressMetric}><Text style={styles.progressValue}>{required}</Text><Text style={styles.progressLabel}>Required</Text></View>
      <View style={styles.progressMetric}><Text style={[styles.progressValue, styles.progressGreen]}>{confirmed}</Text><Text style={styles.progressLabel}>Accepted</Text></View>
      <View style={styles.progressMetric}><Text style={styles.progressValue}>{remaining}</Text><Text style={styles.progressLabel}>Still needed</Text></View>
    </View>
    {request.status === 'open' && <Text style={styles.progressHint}>
      {request.pendingInvitations ? `${request.pendingInvitations} ${request.pendingInvitations === 1 ? 'invitation' : 'invitations'} awaiting reply.`
        : 'No invitations awaiting reply.'}
    </Text>}
    {remaining === 0 && <Text style={styles.progressHint}>Other unanswered invitations have been closed.</Text>}
    {remaining > 0 && request.status === 'open' && !request.pendingInvitations && onFindMore
      && <Pressable style={styles.detailsButton} onPress={onFindMore} accessibilityRole="button">
        <Text style={styles.detailsButtonText}>Find more workers</Text>
      </Pressable>}
  </View>;
}

function BookingCard({ item, bucket, onOpen, onCall, onCancel, responding, showProgress }: {
  item: BookingListItem;
  bucket: BookingBucket;
  onOpen: () => void;
  onCall: () => void;
  onCancel: () => void;
  responding: boolean;
  showProgress: boolean;
}) {
  const name = item.worker?.name?.trim()
    || (item.request.serviceType === 'tractor' ? 'Tractor owner' : 'Farm worker request');
  const badge = bookingItemStatus(item, bucket);
  const dateAndPeople = item.request.serviceType === 'tractor'
    ? `${formatTractorStart(item.request.startAt)} · ${formatTractorDuration(item.request.durationHours)}`
    : `${formatDateRange(item.request.startDate, item.request.endDate)} · ${item.booking
      ? `${item.booking.peopleCount ?? 1} ${item.booking.peopleCount === 1 ? 'person' : 'people'} in this booking`
      : `${item.request.peopleNeeded} people requested`}`;
  return <View style={styles.bookingCard}>
    <Pressable style={styles.cardMain} onPress={onOpen} accessibilityRole="button" accessibilityLabel={`View ${badge.toLowerCase()} booking with ${name}`}>
      {item.worker?.profileImageUrl
        ? <Image source={{ uri: item.worker.profileImageUrl }} style={styles.avatarImage} />
        : <View style={styles.avatar}><Text style={styles.avatarText}>{name.charAt(0).toUpperCase() || '?'}</Text></View>}
      <View style={styles.cardCopy}>
        <View style={styles.nameAndBadge}><Text style={styles.personName}>{name}</Text>
          {!(item.request.serviceType === 'tractor' && item.booking?.status === 'confirmed') && <StatusBadge label={badge} tone={statusToneFor(badge)} />}
        </View>
        <Text style={styles.cardMeta}>{item.request.workType} · {item.request.crop}</Text>
        <Text style={styles.cardMeta}>{dateAndPeople}</Text>
      </View>
    </Pressable>
    {item.request.serviceType === 'tractor' && item.booking && item.booking.status !== 'cancelled'
      && <TractorJourneyCard viewer="farmer" compact progress={item.booking.status === 'completed' ? 'done' : item.booking.tractorProgress} />}
    {showProgress && item.request.serviceType === 'labour' && item.request.confirmedPeople !== undefined && bucket !== 'past'
      && <WorkerRequestProgress request={item.request} />}
    <Text style={styles.payLine}>₹{item.request.payPerDay.toLocaleString('en-IN')}{item.request.serviceType === 'tractor' ? ' total offer' : ' / day'}</Text>
    {bucket === 'pending' && item.expiresAt && <View style={styles.deadlineBox}><Icon name="time-outline" size={16} color={colors.warning} /><Text style={styles.deadlineText}>{countdown(item.expiresAt)} · {item.request.serviceType === 'tractor' ? 'The next nearby driver is asked automatically if this driver passes or times out.' : 'Waiting for the worker to reply.'}</Text></View>}
    {bucket === 'past' && item.responseStatus === 'declined' && item.declineReason === 'already_booked'
      && <Text style={styles.deadlineText}>Worker unavailable — they accepted another booking for overlapping dates.</Text>}
    {bucket === 'upcoming' && item.booking?.status === 'confirmed' && <View style={{ gap: 8 }}>
      <BookingContact person={item.request.serviceType === 'tractor' ? 'tractor owner' : 'farm worker'} phone={item.worker?.phone} onCall={onCall} busy={responding} />
      <Pressable style={styles.detailsButton} onPress={onOpen} accessibilityRole="button"><Text style={styles.detailsButtonText}>Details</Text></Pressable>
    </View>}
    {bucket === 'pending' && <Pressable style={styles.cancelButton} onPress={onCancel} accessibilityRole="button"><Text style={styles.cancelButtonText}>{item.request.serviceType === 'labour' && (item.request.confirmedPeople ?? 0) > 0 ? 'Stop waiting for replies' : 'Cancel request'}</Text></Pressable>}
    {bucket === 'past' && item.type !== 'expired' && <Pressable style={styles.detailsButton} onPress={onOpen} accessibilityRole="button"><Text style={styles.detailsButtonText}>Details</Text></Pressable>}
    {bucket === 'past' && item.type === 'expired' && <Text style={styles.deadlineText}>This worker did not reply before the deadline.</Text>}
  </View>;
}

function DetailRow({ icon, label, value, last = false }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  last?: boolean;
}) {
  const { width, fontScale } = useWindowDimensions();
  const stacked = fontScale > 1.2 || (width < 400 && value.length > 28);
  return <View style={[styles.detailRow, stacked && styles.stackedDetail, last && styles.detailRowLast]}>
    <Icon name={icon} color={colors.text} />
    <Text style={styles.detailLabel}>{label}</Text>
    <Text style={[styles.detailValue, stacked && styles.stackedDetailValue]}>{value}</Text>
  </View>;
}

function PrimaryButton({ label, icon, onPress, disabled }: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  disabled: boolean;
}) {
  return <SharedPrimaryButton label={label} icon={icon} onPress={onPress} disabled={disabled} />;
}

function SecondaryButton({ label, icon, danger, onPress, disabled = false }: {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  danger?: boolean;
  onPress: () => void;
  disabled?: boolean;
}) {
  return <SharedSecondaryButton label={label} icon={icon} danger={danger} onPress={onPress} disabled={disabled} />;
}

const styles = StyleSheet.create({
  ...serviceBookingStyles,
  verticalTabs: { flexDirection: 'column', marginHorizontal: spacing.xl },
  verticalTab: { flex: 0, flexBasis: 'auto', minHeight: 44 },
  stackedDetail: { flexDirection: 'column', alignItems: 'stretch', paddingVertical: 10, gap: 4 },
  stackedDetailValue: { flex: 0, maxWidth: '100%', textAlign: 'left' },
  page: { flex: 1, backgroundColor: 'transparent' },
  header: { ...appHeader },
  backButton: { ...appHeaderButton },
  headerCopy: { flex: 1 },
  heading: { color: colors.text, fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.8 },
  subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 2 },
  headerEndSpacer: { width: 44, height: 44 },
  listContent: { width: '100%', maxWidth: 760, alignSelf: 'center', gap: 14, paddingHorizontal: spacing.xl, paddingTop: 6, paddingBottom: 32 },
  loadingState: { minHeight: 200, alignItems: 'center', justifyContent: 'center', gap: 12 },
  emptyState: { flex: 1, minHeight: 430, alignItems: 'center', justifyContent: 'center', gap: 16, paddingHorizontal: 16 },
  emptyIcon: { width: 112, height: 112, alignItems: 'center', justifyContent: 'center', borderRadius: 56, backgroundColor: colors.primarySoft },
  emptyTitle: { color: colors.text, fontSize: 24, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: colors.muted, fontSize: 16, lineHeight: 23, textAlign: 'center' },
  progressCard: { padding: 14, gap: 10, borderRadius: 16, backgroundColor: colors.primarySoft },
  progressHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  progressTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  progressStatus: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  progressComplete: { color: colors.success },
  progressTrack: { height: 8, backgroundColor: colors.border, borderRadius: 8, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: colors.primary, borderRadius: 8 },
  progressMetrics: { flexDirection: 'row', gap: 6 },
  progressMetric: { flex: 1, alignItems: 'center', gap: 2 },
  progressValue: { color: colors.text, fontSize: 23, fontWeight: '800' },
  progressGreen: { color: colors.success },
  progressLabel: { color: colors.muted, fontSize: 12, textAlign: 'center' },
  progressHint: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  avatarImage: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.surfaceMuted },
  personMeta: { color: colors.muted, fontSize: 15 },
  statusBadge: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 10, backgroundColor: colors.successSoft },
  statusText: { color: colors.success, fontSize: 11, fontWeight: '800' },
  pendingBadge: { backgroundColor: colors.warningSoft },
  pendingText: { color: colors.warning },
  payLine: { color: colors.text, fontSize: 16, fontWeight: '700' },
  deadlineBox: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 11, paddingVertical: 9, borderRadius: 12, backgroundColor: colors.warningSoft },
  deadlineText: { flex: 1, color: colors.warning, fontSize: 13, lineHeight: 19 },
  actionRow: { flexDirection: 'row', gap: 10 },
  callButton: { minHeight: 52, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 28, backgroundColor: colors.primary },
  callButtonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  detailsButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 18, borderWidth: 1, borderColor: colors.border, borderRadius: 25, backgroundColor: colors.surface },
  detailsButtonText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  cancelButton: { minHeight: 46, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: 17, borderWidth: 1, borderColor: '#FECACA', borderRadius: 23, backgroundColor: '#FFF7F7' },
  cancelButtonText: { color: colors.danger, fontSize: 14, fontWeight: '700' },
  detailContent: { width: '100%', maxWidth: 760, alignSelf: 'center', gap: 16, padding: 20, paddingBottom: 34 },
  personCard: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  personCopy: { flex: 1, gap: 5 },
  personRole: { color: colors.primary, fontSize: 10, fontWeight: '800', letterSpacing: 0.8, marginBottom: 1 },
  bookingOverview: { gap: 9, padding: 15, borderRadius: radii.lg, backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: '#D4E2FF' },
  overviewHeading: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  overviewIcon: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  overviewTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  overviewLine: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  overviewMeta: { flex: 1, color: colors.text, fontSize: 14, lineHeight: 20, fontWeight: '600' },
  costCard: { padding: 18, borderRadius: 22, backgroundColor: colors.primarySoft },
  costFormula: { color: colors.muted, fontSize: 16 },
  costTotal: { color: colors.text, fontSize: 29, fontWeight: '800', marginTop: 4 },
  helperText: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  detailActions: { gap: 12, marginTop: 8 },
  primaryButton: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 18, borderRadius: radii.xl, backgroundColor: colors.primary, ...shadows.card },
  primaryButtonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  secondaryButton: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 28, backgroundColor: colors.surface },
  secondaryButtonText: { color: colors.text, fontSize: 17, fontWeight: '600' },
  dangerText: { color: colors.danger },
  expiredHero: { alignItems: 'center', gap: 14, paddingTop: 24, paddingBottom: 4 },
  expiredIcon: { width: 112, height: 112, alignItems: 'center', justifyContent: 'center', borderRadius: 56, backgroundColor: colors.warningSoft },
  expiredTitle: { color: colors.text, fontSize: 27, lineHeight: 34, fontWeight: '800', textAlign: 'center' },
  expiredCopy: { color: colors.muted, fontSize: 16, lineHeight: 23, textAlign: 'center' },
  errorText: { color: colors.danger, fontSize: 14, lineHeight: 20 },
  bottomBar: { minHeight: 68, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  bottomTab: { minWidth: 68, alignItems: 'center', justifyContent: 'center', gap: 3, paddingVertical: 8 },
  bottomTabIcon: { position: 'relative' },
  alertBadge: { position: 'absolute', top: -8, right: -5, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: 9, backgroundColor: colors.danger },
  alertBadgeText: { color: '#FFFFFF', fontSize: 10, lineHeight: 13, fontWeight: '800' },
  bottomTabText: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  alertCountError: { color: colors.danger, fontSize: 12, textAlign: 'center', paddingHorizontal: 12, paddingVertical: 5 },
  bottomTabSelected: { color: colors.primary },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(17, 26, 46, 0.48)' },
  modalScroll: { flexGrow: 0, maxHeight: '90%' },
  modalSheet: { gap: 12, padding: 20, paddingBottom: 30, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: colors.background },
  modalTitle: { color: colors.text, fontSize: 24, lineHeight: 30, fontWeight: '800' },
  modalCopy: { color: colors.muted, fontSize: 15, lineHeight: 22, marginBottom: 4 },
  reasonOption: { minHeight: 62, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 17, borderWidth: 1, borderColor: colors.border, borderRadius: 20, backgroundColor: colors.surface },
  reasonOptionSelected: { borderWidth: 2, borderColor: colors.primary },
  reasonText: { color: colors.text, fontSize: 17, fontWeight: '600' },
  radio: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#CBD5E1', borderRadius: 14 },
  radioSelected: { borderColor: colors.primary },
  radioDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.primary },
  disabled: { opacity: 0.6 },
});
import BookingContact from './BookingContact';
