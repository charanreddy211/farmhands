import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Linking, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Text from './AppText';
import { Ionicons } from '@expo/vector-icons';
import {
  BookingCancellationReason,
  fetchWorkerRequests,
  fetchBookingDetails,
  BookingDetails,
  cancelBooking,
  RequestDeclineReason,
  respondToRequest,
  WorkerRequest,
  WorkerRequestBucket,
} from '../api/requests';
import {
  BookingFarmerReview,
  FarmerRatingSummary,
  fetchBookingFarmerReview,
  fetchFarmerRatingSummary,
} from '../api/workers';
import RateFarmerScreen from './RateFarmerScreen';
import { colors } from '../theme';
import BookingChat from './BookingChat';
import type { ReportTarget } from './supportTypes';

type Props = {
  workerId: string;
  onBackToHome: () => void;
  onOpenProfile: () => void;
  onReportUser: (target: ReportTarget) => void;
};

const buckets: WorkerRequestBucket[] = ['new', 'accepted', 'past'];
const declineReasons: Array<{ value: RequestDeclineReason; label: string }> = [
  { value: 'already_booked', label: 'Already booked' },
  { value: 'too_far', label: 'Too far' },
  { value: 'pay_too_low', label: 'Pay is too low' },
  { value: 'not_available', label: 'Not available' },
];
const cancellationReasons: Array<{ value: BookingCancellationReason; label: string }> = [
  { value: 'plans_changed', label: 'Plans changed' },
  { value: 'dates_changed', label: 'Dates changed' },
  { value: 'other', label: 'Other' },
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

function countdown(expiresAt: string): string {
  const remaining = new Date(expiresAt).getTime() - Date.now();
  if (remaining <= 0) return 'This request expired';
  const hours = Math.floor(remaining / 3600000);
  const minutes = Math.floor((remaining % 3600000) / 60000);
  return hours ? `Expires in ${hours} hours` : `Expires in ${minutes} minutes`;
}

function declineReasonLabel(reason: RequestDeclineReason | null): string | null {
  if (!reason) return null;
  return declineReasons.find((item) => item.value === reason)?.label ?? reason;
}

function distanceLabel(distanceKm: number | null | undefined, isApproximate = false): string {
  return typeof distanceKm === 'number'
    ? `${distanceKm.toFixed(1)} km (${isApproximate ? 'approx. straight-line' : 'driving'})`
    : 'Driving distance unavailable';
}

export default function LabourRequestsScreen({ workerId, onBackToHome, onOpenProfile, onReportUser }: Props) {
  const [bucket, setBucket] = useState<WorkerRequestBucket>('new');
  const [requests, setRequests] = useState<Record<WorkerRequestBucket, WorkerRequest[]>>({
    new: [],
    accepted: [],
    past: [],
  });
  const [selectedRequest, setSelectedRequest] = useState<WorkerRequest | null>(null);
  const [bookingDetails, setBookingDetails] = useState<BookingDetails | null>(null);
  const [bookingFarmerReview, setBookingFarmerReview] = useState<BookingFarmerReview | null>(null);
  const [farmerRatingSummary, setFarmerRatingSummary] = useState<FarmerRatingSummary | null>(null);
  const [ratingFarmer, setRatingFarmer] = useState(false);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [acceptOpen, setAcceptOpen] = useState(false);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState<RequestDeclineReason | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState<BookingCancellationReason | null>(null);
  const [loading, setLoading] = useState(true);
  const [responding, setResponding] = useState(false);
  const [error, setError] = useState('');
  const refreshingRequests = useRef(false);

  async function loadRequests(showSpinner = true) {
    if (refreshingRequests.current) return;
    refreshingRequests.current = true;
    if (showSpinner) setLoading(true);
    setError('');
    try {
      const [newRequests, acceptedRequests, pastRequests] = await Promise.all(
        buckets.map((view) => fetchWorkerRequests(workerId, view)),
      );
      setRequests({ new: newRequests, accepted: acceptedRequests, past: pastRequests });
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load requests. Please try again.');
    } finally {
      if (showSpinner) setLoading(false);
      refreshingRequests.current = false;
    }
  }

  useEffect(() => {
    void loadRequests();
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void loadRequests(false);
    }, 60000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void loadRequests(false);
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [workerId]);

  async function openRequestDetails(request: WorkerRequest) {
    setSelectedRequest(request);
    setBookingDetails(null);
    setBookingFarmerReview(null);
    setFarmerRatingSummary(null);
    setError('');
    const hasBooking = request.responseStatus === 'accepted'
      && (request.bookingStatus === 'confirmed' || request.bookingStatus === 'completed');
    if (!request.farmer && !hasBooking) return;
    setDetailsLoading(true);
    try {
      const [ratingSummary, details, review] = await Promise.all([
        request.farmer ? fetchFarmerRatingSummary(request.farmer.id) : Promise.resolve(null),
        hasBooking ? fetchBookingDetails(request.request.id, workerId, workerId) : Promise.resolve(null),
        hasBooking && request.bookingStatus === 'completed'
          ? fetchBookingFarmerReview(request.request.id, workerId, workerId)
          : Promise.resolve(null),
      ]);
      setFarmerRatingSummary(ratingSummary);
      setBookingDetails(details);
      setBookingFarmerReview(review);
    } catch (detailsError) {
      setError(detailsError instanceof Error ? detailsError.message : 'Could not load booking details.');
    } finally {
      setDetailsLoading(false);
    }
  }

  async function refreshFarmerReview() {
    if (!selectedRequest || !bookingDetails) return;
    setRatingFarmer(false);
    try {
      const [review, ratingSummary] = await Promise.all([
        fetchBookingFarmerReview(selectedRequest.request.id, workerId, workerId),
        bookingDetails.farmer.id ? fetchFarmerRatingSummary(bookingDetails.farmer.id) : Promise.resolve(null),
      ]);
      setBookingFarmerReview(review);
      setFarmerRatingSummary(ratingSummary);
      await loadRequests();
    } catch (reviewError) {
      setError(reviewError instanceof Error ? reviewError.message : 'Could not refresh feedback.');
    }
  }

  async function callFarmer(request: WorkerRequest) {
    setResponding(true);
    setError('');
    try {
      const details = await fetchBookingDetails(request.request.id, workerId, workerId);
      if (!details.farmer.phone) throw new Error('The farmer phone number is not available.');
      await Linking.openURL(`tel:${details.farmer.phone}`);
    } catch (callError) {
      setError(callError instanceof Error ? callError.message : 'Could not open the phone dialer.');
    } finally {
      setResponding(false);
    }
  }

  async function submitCancellation() {
    if (!selectedRequest || !cancelReason || selectedRequest.bookingStatus !== 'confirmed') return;
    setResponding(true);
    setError('');
    try {
      await cancelBooking(selectedRequest.request.id, workerId, workerId, cancelReason);
      setCancelOpen(false);
      setCancelReason(null);
      setSelectedRequest(null);
      setBookingDetails(null);
      setBucket('past');
      await loadRequests();
    } catch (cancelError) {
      setError(cancelError instanceof Error ? cancelError.message : 'Could not cancel this booking.');
    } finally {
      setResponding(false);
    }
  }

  async function openFarmMap() {
    if (!bookingDetails?.farmer.farmMapLink) {
      setError('This farm does not have a saved map pin.');
      return;
    }
    try {
      await Linking.openURL(bookingDetails.farmer.farmMapLink);
    } catch (mapError) {
      setError(mapError instanceof Error ? mapError.message : 'Could not open the farm map.');
    }
  }

  function beginAccept(request: WorkerRequest) {
    setSelectedRequest(request);
    setAcceptOpen(true);
    setError('');
  }

  async function submitResponse(status: 'accepted' | 'declined') {
    if (!selectedRequest || (status === 'declined' && !declineReason)) return;
    setResponding(true);
    setError('');
    try {
      await respondToRequest(
        selectedRequest.request.id,
        workerId,
        status,
        status === 'declined' ? declineReason ?? undefined : undefined,
      );
      setSelectedRequest(null);
      setAcceptOpen(false);
      setDeclineOpen(false);
      setDeclineReason(null);
      setBucket(status === 'accepted' ? 'accepted' : 'past');
      await loadRequests();
    } catch (responseError) {
      setError(responseError instanceof Error ? responseError.message : 'Could not save your response. Please try again.');
    } finally {
      setResponding(false);
    }
  }

  const activeRequests = requests[bucket];
  const detail = selectedRequest;
  const acceptingPeopleCount = selectedRequest?.maxAcceptingPeople ?? 0;

  if (ratingFarmer && detail?.farmer && bookingDetails?.booking.status === 'completed') {
    return <RateFarmerScreen
      requestId={detail.request.id}
      workerId={workerId}
      farmerId={detail.farmer.id}
      farmerName={detail.farmer.name}
      dateRange={formatDateRange(detail.request.startDate, detail.request.endDate)}
      workType={detail.request.workType}
      onBack={() => setRatingFarmer(false)}
      onSubmitted={() => { void refreshFarmerReview(); }}
    />;
  }

  return <View style={styles.page}>
    <View style={styles.header}>
      <Pressable
        style={styles.backButton}
        onPress={detail ? () => setSelectedRequest(null) : onBackToHome}
        accessibilityRole="button"
        accessibilityLabel={detail ? 'Back to requests' : 'Back to worker home'}
      >
        <Icon name="chevron-back" size={22} />
      </Pressable>
      <View style={styles.headerCopy}>
        <Text style={styles.heading}>{detail ? 'Request details' : 'Requests'}</Text>
        <Text style={styles.subtitle}>{detail ? 'పని వివరాలు, మీ సమాధానం.' : 'రైతుల నుండి వచ్చిన పనులు'}</Text>
      </View>
      <Pressable
        style={styles.refreshButton}
        onPress={() => { void loadRequests(); }}
        disabled={loading || responding}
        accessibilityRole="button"
        accessibilityLabel="Refresh requests"
      >
        <Icon name="refresh-outline" color={colors.primary} />
      </Pressable>
    </View>

    {detail ? <ScrollView contentContainerStyle={styles.detailContent} showsVerticalScrollIndicator={false}>
      <View style={styles.farmerHeader}>
        {detail.farmer?.profileImageUrl
          ? <Image source={{ uri: detail.farmer.profileImageUrl }} style={styles.avatarImage} />
          : <View style={styles.avatar}><Text style={styles.avatarText}>{detail.farmer?.name.charAt(0).toUpperCase() || '?'}</Text></View>}
        <View style={styles.farmerCopy}>
          <Text style={styles.farmerName}>{detail.farmer?.name || 'Farmer profile unavailable'}</Text>
          <Text style={styles.statusText}>{detail.responseStatus === 'pending' ? 'Awaiting your response'
            : detail.responseStatus === 'accepted' ? 'You accepted this request'
              : detail.responseStatus === 'expired' ? 'This request expired'
                : detail.responseStatus === 'cancelled' ? 'This request was cancelled' : 'You declined this request'}</Text>
          {!!farmerRatingSummary?.reviewCount && <Text style={styles.farmerRating}>
            ★ {farmerRatingSummary.averageRating?.toFixed(1) ?? '—'} · {farmerRatingSummary.reviewCount} {farmerRatingSummary.reviewCount === 1 ? 'rating' : 'ratings'}
          </Text>}
        </View>
      </View>
      {detailsLoading && <View style={styles.loadingRow}><ActivityIndicator color={colors.primary} /><Text style={styles.helperText}>Loading booking contact…</Text></View>}
      <View style={styles.detailsCard}>
        <DetailRow icon="calendar-outline" label="Dates" value={formatDateRange(detail.request.startDate, detail.request.endDate)} />
        <DetailRow icon="reader-outline" label="Work" value={detail.request.workType} />
        <DetailRow icon="leaf-outline" label="Crop" value={detail.request.crop} />
        <DetailRow icon="people-outline" label="People needed" value={String(detail.request.peopleNeeded)} />
        <DetailRow icon="cash-outline" label="Pay per day" value={`₹${detail.request.payPerDay.toLocaleString('en-IN')}`} />
        <DetailRow icon="location-outline" label="Farm location" value={detail.request.area} />
        <DetailRow icon="navigate-outline" label="Distance to farm" value={distanceLabel(detail.distanceKm, detail.distanceIsApproximate)} last={!bookingDetails?.farmer.phone} />
        {bookingDetails?.farmer.phone && <DetailRow icon="call-outline" label="Farmer phone" value={bookingDetails.farmer.phone} />}
      </View>
      {!!farmerRatingSummary?.reviews.length && <View style={styles.farmerReviewsCard}>
        <Text style={styles.farmerReviewsTitle}>Worker feedback</Text>
        {farmerRatingSummary.reviews.map((review) => <View key={review.id} style={styles.farmerReviewRow}>
          <Text style={styles.farmerReviewByline}>★ {review.rating} · {review.workerName}</Text>
          {!!review.comment && <Text style={styles.farmerReviewComment}>{review.comment}</Text>}
        </View>)}
      </View>}
      {detail.responseStatus === 'pending' && <View style={styles.detailActions}>
        <PrimaryButton label="Accept" onPress={() => beginAccept(detail)} disabled={responding} />
        <SecondaryButton label="Decline" onPress={() => { setDeclineReason(null); setDeclineOpen(true); }} disabled={responding} />
      </View>}
      {detail.responseStatus === 'accepted' && detail.bookingStatus === 'confirmed' && <View style={styles.detailActions}>
        <PrimaryButton label={`Call ${detail.farmer?.name ?? 'farmer'}`} onPress={() => { void callFarmer(detail); }} disabled={responding || !bookingDetails?.farmer.phone} />
        {!!bookingDetails?.farmer.farmMapLink && <SecondaryButton label="Open in Maps" onPress={() => { void openFarmMap(); }} disabled={false} />}
        <SecondaryButton label="Cancel job" onPress={() => { setCancelReason(null); setCancelOpen(true); }} disabled={responding} />
      </View>}
      {detail.responseStatus === 'accepted' && bookingDetails && bookingDetails.booking.status !== 'cancelled' && <BookingChat
        requestId={bookingDetails.booking.requestId}
        workerId={bookingDetails.booking.workerId}
        userId={workerId}
        otherName={bookingDetails.farmer.name}
      />}
      {detail.responseStatus === 'accepted' && detail.bookingStatus === 'completed' && bookingFarmerReview?.canRate
        && !bookingFarmerReview.review && <View style={styles.detailActions}>
          <PrimaryButton label="Rate farmer" onPress={() => setRatingFarmer(true)} disabled={detailsLoading} />
        </View>}
      {detail.responseStatus === 'accepted' && detail.bookingStatus === 'completed' && bookingFarmerReview?.review
        && <Text style={styles.helperText}>Your feedback is submitted. Thank you.</Text>}
      {!!detail.farmer && <View style={styles.detailActions}><SecondaryButton label="Report or block farmer" onPress={() => onReportUser({ userId: detail.farmer?.id ?? null, name: detail.farmer?.name ?? 'Farmer', role: 'farmer' })} disabled={responding} /></View>}
      {detail.responseStatus === 'declined' && detail.declineReason && <Text style={styles.helperText}>
        Reason: {declineReasonLabel(detail.declineReason)}
      </Text>}
      {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
    </ScrollView> : <>
      <View style={styles.tabs} accessibilityRole="tablist">
        {buckets.map((value) => <Pressable
          key={value}
          style={[styles.tab, bucket === value && styles.tabSelected]}
          onPress={() => { setBucket(value); setError(''); }}
          accessibilityRole="tab"
          accessibilityState={{ selected: bucket === value }}
        >
          <Text style={[styles.tabText, bucket === value && styles.tabTextSelected]}>
            {value === 'new' ? 'New' : value === 'accepted' ? 'Accepted' : 'Past'}
          </Text>
          <View style={[styles.countBadge, bucket === value && styles.countBadgeSelected]}>
            <Text style={[styles.countText, bucket === value && styles.countTextSelected]}>{requests[value].length}</Text>
          </View>
        </Pressable>)}
      </View>
      <ScrollView contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
        {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
        {loading ? <View style={styles.loadingState}><ActivityIndicator color={colors.primary} /><Text style={styles.emptyText}>Loading requests…</Text></View>
          : activeRequests.length === 0 ? <View style={styles.emptyCard}>
            <Icon name={bucket === 'new' ? 'mail-open-outline' : bucket === 'accepted' ? 'checkmark-circle-outline' : 'time-outline'} size={34} color={colors.primary} />
            <Text style={styles.emptyTitle}>{bucket === 'new' ? 'No new requests' : bucket === 'accepted' ? 'No accepted requests' : 'No past requests'}</Text>
            <Text style={styles.emptyText}>{bucket === 'new' ? 'Farmer requests appear here.' : 'Past requests appear here.'}</Text>
          </View> : activeRequests.map((item) => <RequestCard
            key={`${item.request.id}-${item.responseStatus}`}
            item={item}
            bucket={bucket}
            onOpen={() => { void openRequestDetails(item); }}
            onAccept={() => beginAccept(item)}
            onCall={() => { void callFarmer(item); }}
            onDecline={() => { setSelectedRequest(item); setDeclineReason(null); setDeclineOpen(true); setError(''); }}
            responding={responding}
          />)}
      </ScrollView>
    </>}

    {!!error && detail && <Text style={[styles.errorText, styles.detailError]} accessibilityRole="alert">{error}</Text>}

    {!detail && <View style={styles.bottomBar}>
      <Pressable style={styles.bottomTab} onPress={onBackToHome} accessibilityRole="button">
        <Icon name="home-outline" color={colors.muted} />
        <Text style={styles.bottomTabText}>Home</Text>
      </Pressable>
      <View style={styles.bottomTab} accessibilityRole="tab" accessibilityState={{ selected: true }}>
        <Icon name="notifications-outline" color={colors.primary} />
        <Text style={[styles.bottomTabText, styles.bottomTabSelected]}>Requests</Text>
      </View>
      <Pressable style={styles.bottomTab} onPress={onOpenProfile} accessibilityRole="button">
        <Icon name="person-outline" color={colors.muted} />
        <Text style={styles.bottomTabText}>Profile</Text>
      </Pressable>
    </View>}

    <Modal transparent animationType="slide" visible={acceptOpen} onRequestClose={() => setAcceptOpen(false)}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalSheet}>
          <Text style={styles.modalTitle}>Accept this work?</Text>
          {selectedRequest && <View style={styles.acceptSummary}>
            <SummaryValue label="People" value={`${acceptingPeopleCount}`} />
            <SummaryValue label="Pay" value={`₹${selectedRequest.request.payPerDay.toLocaleString('en-IN')} / day`} />
            <SummaryValue label="Work" value={selectedRequest.request.workType} />
            <SummaryValue label="Crop" value={selectedRequest.request.crop} />
            <SummaryValue label="Date" value={formatDateRange(selectedRequest.request.startDate, selectedRequest.request.endDate)} />
            <SummaryValue label="Distance" value={distanceLabel(selectedRequest.distanceKm, selectedRequest.distanceIsApproximate)} last />
          </View>}
          {!selectedRequest?.maxAcceptingPeople && <Text style={styles.errorText}>No places remain. Refresh and try again.</Text>}
          {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
          <Pressable
            style={[styles.primaryButton, (!selectedRequest?.maxAcceptingPeople || responding) && styles.buttonDisabled]}
            onPress={() => { void submitResponse('accepted'); }}
            disabled={!selectedRequest?.maxAcceptingPeople || responding}
            accessibilityRole="button"
          >
            {responding && <ActivityIndicator color="#FFFFFF" />}
            <Text style={styles.primaryButtonText}>{responding ? 'Saving…' : `Accept · ${acceptingPeopleCount} ${acceptingPeopleCount === 1 ? 'person' : 'people'}`}</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => setAcceptOpen(false)} accessibilityRole="button">
            <Text style={styles.secondaryButtonText}>Go back</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
    <Modal transparent animationType="slide" visible={declineOpen} onRequestClose={() => setDeclineOpen(false)}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalSheet}>
          <Text style={styles.modalTitle}>Why are you declining?</Text>
          {declineReasons.map((reason) => <Pressable
            key={reason.value}
            style={[styles.reasonOption, declineReason === reason.value && styles.reasonOptionSelected]}
            onPress={() => setDeclineReason(reason.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: declineReason === reason.value }}
          >
            <Text style={styles.reasonText}>{reason.label}</Text>
            <View style={[styles.radio, declineReason === reason.value && styles.radioSelected]}>
              {declineReason === reason.value && <View style={styles.radioDot} />}
            </View>
          </Pressable>)}
          {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
          <Pressable
            style={[styles.primaryButton, (!declineReason || responding) && styles.buttonDisabled]}
            onPress={() => { void submitResponse('declined'); }}
            disabled={!declineReason || responding}
            accessibilityRole="button"
          >
            {responding && <ActivityIndicator color="#FFFFFF" />}
            <Text style={styles.primaryButtonText}>{responding ? 'Saving…' : 'Decline request'}</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => setDeclineOpen(false)} accessibilityRole="button">
            <Text style={styles.secondaryButtonText}>Go back</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
    <Modal transparent animationType="slide" visible={cancelOpen} onRequestClose={() => setCancelOpen(false)}>
      <View style={styles.modalBackdrop}>
        <View style={styles.modalSheet}>
          <Text style={styles.modalTitle}>Cancel this booking?</Text>
          <Text style={styles.helperText}>This booking will be removed from your upcoming work.</Text>
          {cancellationReasons.map((reason) => <Pressable
            key={reason.value}
            style={[styles.reasonOption, cancelReason === reason.value && styles.reasonOptionSelected]}
            onPress={() => setCancelReason(reason.value)}
            accessibilityRole="radio"
            accessibilityState={{ selected: cancelReason === reason.value }}
          >
            <Text style={styles.reasonText}>{reason.label}</Text>
            <View style={[styles.radio, cancelReason === reason.value && styles.radioSelected]}>{cancelReason === reason.value && <View style={styles.radioDot} />}</View>
          </Pressable>)}
          <Pressable style={[styles.primaryButton, (!cancelReason || responding) && styles.buttonDisabled]} onPress={() => { void submitCancellation(); }} disabled={!cancelReason || responding} accessibilityRole="button">
            {responding && <ActivityIndicator color="#FFFFFF" />}
            <Text style={styles.primaryButtonText}>{responding ? 'Saving…' : 'Yes, cancel'}</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => setCancelOpen(false)} accessibilityRole="button"><Text style={styles.secondaryButtonText}>Keep booking</Text></Pressable>
        </View>
      </View>
    </Modal>
  </View>;

}

function RequestCard({ item, bucket, onOpen, onAccept, onCall, onDecline, responding }: {
  item: WorkerRequest;
  bucket: WorkerRequestBucket;
  onOpen: () => void;
  onAccept: () => void;
  onCall: () => void;
  onDecline: () => void;
  responding: boolean;
}) {
  const farmerName = item.farmer?.name || 'Farmer profile unavailable';
  return <View style={styles.requestCard}>
    {bucket === 'new' && <View style={styles.newRequestLabel}>
      <Icon name="flash-outline" size={15} color={colors.primary} />
      <Text style={styles.newRequestLabelText}>New request - please review</Text>
    </View>}
    <Pressable style={styles.cardMain} onPress={onOpen} accessibilityRole="button" accessibilityLabel={`View request from ${farmerName}`}>
      {item.farmer?.profileImageUrl
        ? <Image source={{ uri: item.farmer.profileImageUrl }} style={styles.avatarImage} />
        : <View style={styles.avatar}><Text style={styles.avatarText}>{farmerName.charAt(0).toUpperCase() || '?'}</Text></View>}
      <View style={styles.cardCopy}>
        <Text style={styles.farmerName}>{farmerName}</Text>
        <Text style={styles.cardMeta}>{item.request.workType} · {item.request.crop}</Text>
      </View>
      <Icon name="chevron-forward" color={colors.muted} />
    </Pressable>
    <Text style={styles.requestSummary}>
      {formatDateRange(item.request.startDate, item.request.endDate)} · <Text style={styles.payText}>₹{item.request.payPerDay.toLocaleString('en-IN')}/day</Text>
    </Text>
    <View style={styles.distanceRow}>
      <Icon name="navigate-outline" size={16} color={item.distanceKm == null ? colors.warning : colors.primary} />
      <Text style={[styles.distanceText, item.distanceKm == null && styles.distanceUnavailable]}>
        {item.distanceKm == null
          ? 'Distance unavailable'
          : `${item.distanceKm.toFixed(1)} km ${item.distanceIsApproximate ? '(approx. straight-line)' : 'driving distance'}`}
      </Text>
    </View>
    {item.reviewReminderDue && <Pressable style={styles.reviewReminder} onPress={onOpen} accessibilityRole="button">
      <Icon name="star-outline" color={colors.primary} size={17} />
      <Text style={styles.reviewReminderText}>Feedback due · Rate farmer</Text>
      <Icon name="chevron-forward" color={colors.primary} size={16} />
    </Pressable>}
    {bucket === 'new' && <Text style={styles.deadlineText}>{countdown(item.expiresAt)}</Text>}
    {bucket === 'new' ? <View style={styles.actionRow}>
      <Pressable style={[styles.acceptButton, responding && styles.buttonDisabled]} onPress={onAccept} disabled={responding} accessibilityRole="button">
        {responding && <ActivityIndicator color="#FFFFFF" />}
        <Text style={styles.acceptButtonText}>{responding ? 'Saving…' : 'Accept'}</Text>
      </Pressable>
      <Pressable style={styles.declineButton} onPress={onDecline} disabled={responding} accessibilityRole="button">
        <Text style={styles.declineButtonText}>Decline</Text>
      </Pressable>
    </View> : item.responseStatus === 'accepted' && item.bookingStatus === 'confirmed'
      ? <View style={styles.actionRow}>
        <Pressable style={[styles.acceptButton, responding && styles.buttonDisabled]} onPress={onCall} disabled={responding} accessibilityRole="button">
          {responding ? <ActivityIndicator color="#FFFFFF" /> : <Icon name="call-outline" color="#FFFFFF" />}
          <Text style={styles.acceptButtonText}>{responding ? 'Opening…' : 'Call farmer'}</Text>
        </Pressable>
        <Pressable style={styles.declineButton} onPress={onOpen} accessibilityRole="button"><Text style={styles.declineButtonText}>Details</Text></Pressable>
      </View>
      : <Text style={styles.responseLabel}>
        {item.responseStatus === 'accepted' ? 'Accepted' : item.responseStatus === 'declined' ? 'Declined'
          : item.responseStatus === 'expired' ? 'Expired' : item.responseStatus === 'cancelled' ? 'Cancelled' : 'Request unavailable'}
      </Text>}
    {item.responseStatus === 'declined' && declineReasonLabel(item.declineReason) && <Text style={styles.declineReasonText}>
      Reason: {declineReasonLabel(item.declineReason)}
    </Text>}
  </View>;
}

function DetailRow({ icon, label, value, last = false }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  last?: boolean;
}) {
  return <View style={[styles.detailRow, last && styles.detailRowLast]}>
    <Icon name={icon} color={colors.text} />
    <Text style={styles.detailLabel}>{label}</Text>
    <Text style={styles.detailValue}>{value}</Text>
  </View>;
}

function SummaryValue({ label, value, last = false }: { label: string; value: string; last?: boolean }) {
  return <View style={[styles.summaryValueRow, last && styles.summaryValueRowLast]}>
    <Text style={styles.summaryValueLabel}>{label}</Text>
    <Text style={styles.summaryValueText} numberOfLines={2}>{value}</Text>
  </View>;
}

function PrimaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled: boolean }) {
  return <Pressable style={[styles.primaryButton, disabled && styles.buttonDisabled]} onPress={onPress} disabled={disabled} accessibilityRole="button">
    {disabled && <ActivityIndicator color="#FFFFFF" />}
    <Text style={styles.primaryButtonText}>{label}</Text>
  </Pressable>;
}

function SecondaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled: boolean }) {
  return <Pressable style={[styles.secondaryButton, disabled && styles.buttonDisabled]} onPress={onPress} disabled={disabled} accessibilityRole="button">
    <Text style={styles.secondaryButtonText}>{label}</Text>
  </Pressable>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 12, paddingBottom: 12, backgroundColor: 'transparent' },
  backButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 24, backgroundColor: colors.surface },
  headerCopy: { flex: 1 },
  heading: { color: colors.text, fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6 },
  subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 2 },
  refreshButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.surface },
  tabs: { flexDirection: 'row', gap: 4, marginHorizontal: 20, marginBottom: 4, padding: 4, borderRadius: 17, backgroundColor: colors.surfaceMuted },
  tab: { minHeight: 46, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 13 },
  tabSelected: { backgroundColor: colors.surface },
  tabText: { color: colors.muted, fontSize: 15, fontWeight: '600' },
  tabTextSelected: { color: colors.text, fontWeight: '700' },
  countBadge: { minWidth: 24, height: 24, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, borderRadius: 12, backgroundColor: colors.border },
  countBadgeSelected: { backgroundColor: colors.primarySoft },
  countText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  countTextSelected: { color: colors.primary },
  listContent: { width: '100%', maxWidth: 760, alignSelf: 'center', gap: 16, padding: 20, paddingBottom: 28 },
  loadingState: { minHeight: 220, alignItems: 'center', justifyContent: 'center', gap: 12 },
  emptyCard: { alignItems: 'center', gap: 10, paddingHorizontal: 24, paddingVertical: 36, borderWidth: 1, borderColor: colors.border, borderRadius: 24, backgroundColor: colors.surface },
  emptyTitle: { color: colors.text, fontSize: 20, fontWeight: '700', textAlign: 'center' },
  emptyText: { color: colors.muted, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  requestCard: { padding: 18, borderWidth: 1, borderColor: colors.border, borderRadius: 24, backgroundColor: colors.surface },
  newRequestLabel: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10, paddingHorizontal: 10, paddingVertical: 7, alignSelf: 'flex-start', borderRadius: 12, backgroundColor: colors.primarySoft },
  newRequestLabelText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  cardMain: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatar: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 28, backgroundColor: colors.surfaceMuted },
  avatarImage: { width: 56, height: 56, borderRadius: 28, backgroundColor: colors.surfaceMuted },
  avatarText: { color: colors.text, fontSize: 23, fontWeight: '700' },
  cardCopy: { flex: 1 },
  farmerCopy: { flex: 1 },
  farmerName: { color: colors.text, fontSize: 19, lineHeight: 25, fontWeight: '700' },
  cardMeta: { color: colors.muted, fontSize: 15, lineHeight: 21 },
  requestSummary: { color: colors.muted, fontSize: 16, lineHeight: 24, marginTop: 14, marginBottom: 14 },
  distanceRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  distanceText: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  distanceUnavailable: { color: colors.warning },
  reviewReminder: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.primarySoft },
  reviewReminderText: { flex: 1, color: colors.primary, fontSize: 14, fontWeight: '700' },
  payText: { color: colors.text, fontWeight: '700' },
  actionRow: { flexDirection: 'row', gap: 12 },
  acceptButton: { minHeight: 54, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 28, backgroundColor: colors.primary },
  acceptButtonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '700' },
  declineButton: { minHeight: 54, flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 28, backgroundColor: colors.surface },
  declineButtonText: { color: colors.text, fontSize: 17, fontWeight: '600' },
  responseLabel: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  declineReasonText: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 5 },
  helperText: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  deadlineText: { color: colors.warning, fontSize: 14, lineHeight: 20, fontWeight: '700', marginBottom: 10 },
  detailContent: { width: '100%', maxWidth: 760, alignSelf: 'center', gap: 18, padding: 20, paddingBottom: 32 },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  detailActions: { gap: 10, marginTop: 4 },
  farmerHeader: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 14 },
  statusText: { color: colors.muted, fontSize: 15, marginTop: 3 },
  farmerRating: { color: colors.primary, fontSize: 14, fontWeight: '700', marginTop: 4 },
  detailsCard: { paddingHorizontal: 16, paddingVertical: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 24, backgroundColor: colors.surface },
  farmerReviewsCard: { gap: 9, padding: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 22, backgroundColor: colors.surface },
  farmerReviewsTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  farmerReviewRow: { gap: 4, paddingTop: 9, borderTopWidth: 1, borderTopColor: colors.border },
  farmerReviewByline: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  farmerReviewComment: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  detailRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 13, borderBottomWidth: 1, borderBottomColor: colors.border },
  detailRowLast: { borderBottomWidth: 0 },
  detailLabel: { flex: 1, color: colors.muted, fontSize: 16 },
  detailValue: { maxWidth: '60%', color: colors.text, fontSize: 16, fontWeight: '700', textAlign: 'right' },
  errorText: { color: colors.danger, fontSize: 14, lineHeight: 20, paddingVertical: 6 },
  detailError: { marginHorizontal: 20 },
  bottomBar: { minHeight: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  bottomTab: { minWidth: 76, alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8 },
  bottomTabText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  bottomTabSelected: { color: colors.primary },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(17, 26, 46, 0.48)' },
  modalSheet: { gap: 12, padding: 20, paddingBottom: 30, borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: colors.background },
  modalTitle: { color: colors.text, fontSize: 24, lineHeight: 30, fontWeight: '800', marginBottom: 4 },
  acceptSummary: { paddingHorizontal: 14, borderRadius: 18, backgroundColor: colors.surface },
  summaryValueRow: { minHeight: 43, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  summaryValueRowLast: { borderBottomWidth: 0 },
  summaryValueLabel: { color: colors.muted, fontSize: 14 },
  summaryValueText: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800', textAlign: 'right' },
  reasonOption: { minHeight: 62, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 17, borderWidth: 1, borderColor: colors.border, borderRadius: 20, backgroundColor: colors.surface },
  reasonOptionSelected: { borderWidth: 2, borderColor: colors.primary },
  reasonText: { color: colors.text, fontSize: 17, fontWeight: '600' },
  radio: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#CBD5E1', borderRadius: 14 },
  radioSelected: { borderColor: colors.primary },
  radioDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.primary },
  primaryButton: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 2, borderRadius: 30, backgroundColor: colors.primary },
  primaryButtonText: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  buttonDisabled: { opacity: 0.65 },
  secondaryButton: { minHeight: 56, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 28, backgroundColor: colors.surface },
  secondaryButtonText: { color: colors.text, fontSize: 17, fontWeight: '600' },
});
