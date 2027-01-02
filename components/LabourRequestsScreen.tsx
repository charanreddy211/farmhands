import { useEffect, useRef, useState } from 'react';
import { tractorReplyDeadline } from '../api/offer-time';
import { ActivityIndicator, AppState, BackHandler, Image, Linking, Modal, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import * as Location from 'expo-location';
import Text from './AppText';
import RoleTabButton, { roleNavigationStyles } from './RoleTabButton';
import { Ionicons } from '@expo/vector-icons';
import {
  BookingCancellationReason,
  createIdempotencyKey,
  fetchWorkerRequests,
  fetchBookingDetails,
  BookingDetails,
  cancelBooking,
  RequestDeclineReason,
  updateTractorBookingProgress,
  respondToRequest,
  TractorBookingProgress,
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
import { appHeader, appHeaderButton, colors } from '../theme';
import { updateTractorLocation } from '../api/profile';
import BookingChat from './BookingChat';
import BookingContact from './BookingContact';
import TractorJourneyCard, { tractorJourneyLabel } from './TractorJourneyCard';
import { formatTractorDuration } from '../api/tractor-duration';
import type { ReportTarget } from './supportTypes';
import { MotionPressable, PrimaryButton as SharedPrimaryButton, SecondaryButton as SharedSecondaryButton, StatusBadge } from './ui';
import { RequestErrorState, RequestLoadingState } from './RequestState';

const Pressable = MotionPressable;

function useCompactLabourLayout() {
  const { width, fontScale } = useWindowDimensions();
  return width / Math.max(1, fontScale) < 400;
}

type Props = {
  workerId: string;
  initialRequestId?: string;
  bookingsMode?: boolean;
  tractorMode?: boolean;
  showBookingTabs?: boolean;
  onBackToHome: () => void;
  onOpenBookings?: () => void;
  onOpenProfile: () => void;
  onOpenRequests?: () => void;
  onReportUser: (target: ReportTarget) => void;
};

const requestBuckets: WorkerRequestBucket[] = ['new', 'past'];
const buckets: WorkerRequestBucket[] = ['new', 'accepted', 'past'];
const bookingBuckets: WorkerRequestBucket[] = ['accepted', 'past'];
const labourDeclineReasons: Array<{ value: RequestDeclineReason; label: string }> = [
  { value: 'already_booked', label: 'Already booked' },
  { value: 'too_far', label: 'Too far' },
  { value: 'pay_too_low', label: 'Pay is too low' },
  { value: 'not_available', label: 'Not available' },
];
const tractorDeclineReasons: Array<{ value: RequestDeclineReason; label: string }> = [
  { value: 'already_booked', label: 'Tractor is booked' },
  { value: 'too_far', label: 'Too far' },
  { value: 'tractor_needs_repair', label: 'Tractor needs repair' },
  { value: 'field_not_suitable', label: 'Field not suitable' },
];
const labourCancellationReasons: Array<{ value: BookingCancellationReason; label: string }> = [
  { value: 'plans_changed', label: 'Plans changed' },
  { value: 'dates_changed', label: 'Dates changed' },
  { value: 'other', label: 'Other' },
];
const tractorCancellationReasons: Array<{ value: BookingCancellationReason; label: string }> = [
  { value: 'tractor_broke_down', label: 'Tractor broke down' },
  { value: 'emergency', label: 'Emergency' },
  { value: 'booked_by_mistake', label: 'Booked by mistake' },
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

function farmDateKey(value: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(value);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function isBeforeTractorBookingDate(value: string | null | undefined): boolean {
  return Boolean(value && farmDateKey(new Date(value)) > farmDateKey(new Date()));
}

function countdown(expiresAt: string, now: number): string {
  const remaining = new Date(expiresAt).getTime() - now;
  if (remaining <= 0) return 'This request expired';
  if (remaining < 60_000) {
    const seconds = Math.ceil(remaining / 1000);
    return `Expires in 0:${String(seconds).padStart(2, '0')}`;
  }
  const hours = Math.floor(remaining / 3600000);
  const minutes = Math.floor((remaining % 3600000) / 60000);
  return hours ? `Expires in ${hours} hours` : `Expires in ${minutes} minutes`;
}

function declineReasonLabel(reason: RequestDeclineReason | null): string | null {
  if (!reason) return null;
  return [...labourDeclineReasons, ...tractorDeclineReasons].find((item) => item.value === reason)?.label ?? reason;
}

function distanceLabel(distanceKm: number | null | undefined, isApproximate = false): string {
  return typeof distanceKm === 'number'
    ? `${distanceKm.toFixed(1)} km (${isApproximate ? 'approx. area' : 'driving'})`
    : 'Driving distance unavailable';
}

function workerRequestStatusLabel(item: WorkerRequest, detail = false): string {
  if (item.responseStatus === 'cancelled' && item.request.status === 'filled' && !item.bookingStatus) return 'Request filled';
  if (item.bookingStatus === 'completed') return 'Completed';
  if (item.bookingStatus === 'cancelled') return 'Cancelled';
  if (item.responseStatus === 'pending' && item.request.serviceType === 'tractor' && item.request.status === 'filled') return detail ? 'No longer available' : 'Unavailable';
  if (item.responseStatus === 'pending') return detail ? 'Awaiting your response' : 'New request';
  if (item.responseStatus === 'accepted') return item.bookingStatus === 'confirmed' ? 'Confirmed' : 'Accepted';
  if (item.responseStatus === 'expired') return 'Expired';
  if (item.responseStatus === 'cancelled') return 'Cancelled';
  return 'Declined';
}

export default function LabourRequestsScreen({ workerId, initialRequestId, bookingsMode = false, tractorMode = false, showBookingTabs = false, onBackToHome, onOpenBookings, onOpenProfile, onOpenRequests, onReportUser }: Props) {
  const compactLayout = useCompactLabourLayout();
  const { width, fontScale } = useWindowDimensions();
  const stackTabs = width < 330 || fontScale > 1.3;
  const [bucket, setBucket] = useState<WorkerRequestBucket>(() => bookingsMode ? 'accepted' : 'new');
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
  const [detailsLoadFailed, setDetailsLoadFailed] = useState(false);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [progressRefreshFailedFor, setProgressRefreshFailedFor] = useState<string | null>(null);
  const [progressRefreshingFor, setProgressRefreshingFor] = useState<string | null>(null);
  const [acceptOpen, setAcceptOpen] = useState(false);
  const [declineOpen, setDeclineOpen] = useState(false);
  const [declineReason, setDeclineReason] = useState<RequestDeclineReason | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [completeTractorOpen, setCompleteTractorOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState<BookingCancellationReason | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasLoadedRequests, setHasLoadedRequests] = useState(false);
  const [responding, setResponding] = useState(false);
  const [error, setError] = useState('');
  const [clock, setClock] = useState(Date.now());
  const responseInFlight = useRef(false);
  const refreshingRequests = useRef(false);
  const reloadRequested = useRef(false);
  const requestGeneration = useRef(0);
  const detailGeneration = useRef(0);
  const focusedRequestHandled = useRef<string | null>(null);
  const mutationKeys = useRef(new Map<string, string>());
  const progressRevision = useRef(0);
  const selectedRequestId = useRef<string | null>(null);
  selectedRequestId.current = selectedRequest?.request.id ?? null;

  function mutationKey(scope: string, id: string): string {
    const mapKey = `${scope}:${id}`;
    const existing = mutationKeys.current.get(mapKey);
    if (existing) return existing;
    const key = createIdempotencyKey(scope);
    mutationKeys.current.set(mapKey, key);
    return key;
  }

  function clearMutationKey(scope: string, id: string) {
    mutationKeys.current.delete(`${scope}:${id}`);
  }

  async function loadRequests(showSpinner = true, silent = false) {
    if (refreshingRequests.current) {
      reloadRequested.current = true;
      return;
    }
    const generation = requestGeneration.current;
    refreshingRequests.current = true;
    if (showSpinner) setLoading(true);
    if (!silent) setError('');
    try {
      const [newRequests, acceptedRequests, pastRequests] = await Promise.all(
        buckets.map((view) => fetchWorkerRequests(workerId, view)),
      );
      if (generation !== requestGeneration.current) return;
      setRequests({ new: newRequests, accepted: acceptedRequests, past: pastRequests });
      setHasLoadedRequests(true);
    } catch (loadError) {
      if (generation === requestGeneration.current && !silent) setError(loadError instanceof Error ? loadError.message : 'Could not load requests. Please try again.');
    } finally {
      if (generation === requestGeneration.current) {
        if (showSpinner) setLoading(false);
        refreshingRequests.current = false;
        if (reloadRequested.current) {
          reloadRequested.current = false;
          void loadRequests();
        }
      }
    }
  }

  useEffect(() => {
    setHasLoadedRequests(false);
    setRequests({ new: [], accepted: [], past: [] });
    setSelectedRequest(null);
    setBucket(bookingsMode ? 'accepted' : 'new');
    void loadRequests();
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void loadRequests(false);
    }, 60000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void loadRequests(false);
    });
    return () => {
      requestGeneration.current += 1;
      detailGeneration.current += 1;
      refreshingRequests.current = false;
      reloadRequested.current = false;
      clearInterval(interval);
      subscription.remove();
    };
  }, [workerId]);

  function closeRequestDetails() {
    detailGeneration.current += 1;
    setSelectedRequest(null);
    setBookingDetails(null);
    setDetailsLoading(false);
    setDetailsLoadFailed(false);
    setError('');
    setBucket((current) => bookingsMode ? current === 'past' ? 'past' : 'accepted' : 'new');
  }

  useEffect(() => {
    if (Platform.OS !== 'android' || !selectedRequest || acceptOpen || declineOpen || cancelOpen || completeTractorOpen || ratingFarmer) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      closeRequestDetails();
      return true;
    });
    return () => subscription.remove();
  }, [selectedRequest, acceptOpen, declineOpen, cancelOpen, completeTractorOpen, ratingFarmer, bookingsMode]);

  useEffect(() => {
    const interval = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    const isTravelling = selectedRequest?.request.serviceType === 'tractor'
      && bookingDetails?.booking.status === 'confirmed'
      && bookingDetails.booking.tractorProgress === 'on_the_way';
    if (!isTravelling) return undefined;

    let active = true;
    let locationSubscription: Location.LocationSubscription | null = null;
    let sendingLocation = false;

    const sendLocation = async (location: Location.LocationObject) => {
      if (!active || sendingLocation) return;
      sendingLocation = true;
      try {
        await updateTractorLocation(workerId, location.coords.latitude, location.coords.longitude);
      } catch (locationError) {
        if (active) setError(locationError instanceof Error ? locationError.message : 'Could not share your live location.');
      } finally {
        sendingLocation = false;
      }
    };

    const startLocationSharing = async () => {
      try {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) {
          throw new Error('Allow location access so the farmer can see you on the way.');
        }
        const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        await sendLocation(current);
        if (!active) return;
        locationSubscription = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.Balanced, timeInterval: 10000, distanceInterval: 50 },
          (location) => { void sendLocation(location); },
        );
      } catch (locationError) {
        if (active) setError(locationError instanceof Error ? locationError.message : 'Could not start live location sharing.');
      }
    };

    void startLocationSharing();
    return () => {
      active = false;
      locationSubscription?.remove();
    };
  }, [bookingDetails?.booking.status, bookingDetails?.booking.tractorProgress, selectedRequest?.request.serviceType, workerId]);

  useEffect(() => {
    if (!selectedRequest || selectedRequest.responseStatus !== 'accepted' || !bookingDetails) return undefined;
    let active = true;
    let refreshing = false;
    const refreshDetails = async () => {
      if (!active || refreshing) return;
      refreshing = true;
      const revision = progressRevision.current;
      try {
        const details = await fetchBookingDetails(selectedRequest.request.id, workerId, workerId);
        if (!active || revision !== progressRevision.current) return;
        setBookingDetails((current) => current?.booking.requestId === details.booking.requestId ? details : current);
        setProgressRefreshFailedFor((current) => current === details.booking.requestId ? null : current);
        setSelectedRequest((current) => current?.request.id === details.booking.requestId
          ? { ...current, bookingStatus: details.booking.status, tractorProgress: details.booking.tractorProgress }
          : current);
      } catch {
        // Keep the current booking visible if a background refresh is briefly unavailable.
      } finally {
        refreshing = false;
      }
    };
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void refreshDetails();
    }, 15000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [bookingDetails?.booking.requestId, selectedRequest?.request.id, selectedRequest?.responseStatus, workerId]);

  useEffect(() => {
    if (!initialRequestId || loading || focusedRequestHandled.current === initialRequestId) return;
    const matchingBucket = buckets.find((view) =>
      requests[view].some((item) => item.request.id === initialRequestId));
    const request = matchingBucket && requests[matchingBucket].find((item) => item.request.id === initialRequestId);
    if (matchingBucket && request) {
      focusedRequestHandled.current = initialRequestId;
      setBucket(matchingBucket);
      void openRequestDetails(request);
    }
  }, [initialRequestId, loading, requests]);

  async function openRequestDetails(request: WorkerRequest) {
    const generation = ++detailGeneration.current;
    progressRevision.current += 1;
    setDetailsExpanded(false);
    setDetailsLoading(false);
    setDetailsLoadFailed(false);
    setProgressRefreshFailedFor(null);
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
        request.farmer ? fetchFarmerRatingSummary(request.farmer.id).catch(() => null) : Promise.resolve(null),
        hasBooking ? fetchBookingDetails(request.request.id, workerId, workerId) : Promise.resolve(null),
        hasBooking && request.bookingStatus === 'completed'
          ? fetchBookingFarmerReview(request.request.id, workerId, workerId).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (generation !== detailGeneration.current) return;
      setFarmerRatingSummary(ratingSummary);
      setBookingDetails(details);
      setBookingFarmerReview(review);
    } catch (detailsError) {
      if (generation === detailGeneration.current) {
        setDetailsLoadFailed(true);
        setError(detailsError instanceof Error ? detailsError.message : 'Could not load booking details.');
      }
    } finally {
      if (generation === detailGeneration.current) setDetailsLoading(false);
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
      const key = mutationKey('booking-cancel', selectedRequest.request.id);
      await cancelBooking(selectedRequest.request.id, workerId, workerId, cancelReason, key);
      clearMutationKey('booking-cancel', selectedRequest.request.id);
      setCancelOpen(false);
      setCancelReason(null);
      setSelectedRequest(null);
      setBookingDetails(null);
      setBucket(bookingsMode ? 'past' : 'new');
      await loadRequests();
    } catch (cancelError) {
      setError(cancelError instanceof Error ? cancelError.message : 'Could not cancel this booking.');
    } finally {
      setResponding(false);
    }
  }

  async function openFarmMap() {
    const farmPin = bookingDetails?.tractorLiveLocation?.farmLocation;
    const driverPin = bookingDetails?.tractorLiveLocation?.driverLocation;
    const mapUrl = farmPin
      ? `https://www.google.com/maps/dir/?api=1${driverPin ? `&origin=${driverPin.latitude},${driverPin.longitude}` : ''}&destination=${farmPin.latitude},${farmPin.longitude}`
      : bookingDetails?.farmer.farmMapLink ?? null;
    if (!mapUrl) {
      setError('This farm does not have a saved map pin.');
      return false;
    }
    try {
      await Linking.openURL(mapUrl);
      return true;
    } catch (mapError) {
      setError(mapError instanceof Error ? mapError.message : 'Could not open the farm map.');
      return false;
    }
  }

  async function refreshProgressDetails(requestId: string) {
    const revision = progressRevision.current;
    setProgressRefreshingFor(requestId);
    try {
      const details = await fetchBookingDetails(requestId, workerId, workerId);
      if (revision !== progressRevision.current || selectedRequestId.current !== requestId) return;
      setBookingDetails((current) => current?.booking.requestId === requestId ? details : current);
      setSelectedRequest((current) => current?.request.id === requestId
        ? { ...current, bookingStatus: details.booking.status, tractorProgress: details.booking.tractorProgress }
        : current);
      setProgressRefreshFailedFor((current) => current === requestId ? null : current);
    } catch {
      if (revision === progressRevision.current && selectedRequestId.current === requestId) {
        setProgressRefreshFailedFor(requestId);
      }
    } finally {
      setProgressRefreshingFor((current) => current === requestId ? null : current);
    }
  }

  async function advanceTractorProgress() {
    if (!selectedRequest || !bookingDetails) return;
    const currentProgress = bookingDetails.booking.tractorProgress ?? 'accepted';
    const nextProgress: Record<Exclude<TractorBookingProgress, 'done'> | 'done', TractorBookingProgress | null> = {
      accepted: 'on_the_way',
      on_the_way: 'arrived',
      arrived: 'done',
      working: 'done',
      done: null,
    };
    const progress = nextProgress[currentProgress];
    if (!progress) return;
    setResponding(true);
    setError('');
    const requestId = selectedRequest.request.id;
    let result: Awaited<ReturnType<typeof updateTractorBookingProgress>>;
    try {
      const key = mutationKey('booking-progress', `${requestId}:${progress}`);
      result = await updateTractorBookingProgress(requestId, workerId, workerId, progress, key);
    } catch (progressError) {
      setError(progressError instanceof Error ? progressError.message : 'Could not update tractor job progress.');
      return;
    } finally {
      setResponding(false);
    }
    progressRevision.current += 1;
    clearMutationKey('booking-progress', `${requestId}:${progress}`);
    setCompleteTractorOpen(false);
    setProgressRefreshFailedFor((current) => current === requestId ? null : current);
    setBookingDetails((current) => current?.booking.requestId === requestId
      ? { ...current, booking: { ...current.booking, status: result.status, tractorProgress: result.tractorProgress, tractorProgressUpdatedAt: null } }
      : current);
    setSelectedRequest((current) => current?.request.id === requestId
      ? { ...current, bookingStatus: result.status, tractorProgress: result.tractorProgress }
      : current);
    if (selectedRequestId.current === requestId) void refreshProgressDetails(requestId);
    void loadRequests(false, true);
  }

  function canRespond(request: WorkerRequest) {
    const latest = requests.new.find((item) => item.request.id === request.request.id);
    return Boolean(latest && latest.responseStatus === 'pending' && latest.request.status === 'open'
      && new Date(latest.expiresAt).getTime() > Date.now());
  }

  function beginAccept(request: WorkerRequest) {
    if (responseInFlight.current || !canRespond(request)) return;
    setSelectedRequest(request);
    setAcceptOpen(true);
    setError('');
  }

  async function submitResponse(status: 'accepted' | 'declined') {
    if (!selectedRequest || responseInFlight.current || (status === 'declined' && !declineReason)) return;
    if (!canRespond(selectedRequest)) {
      setError('This request is no longer available. Close this dialog and refresh requests.');
      return;
    }
    responseInFlight.current = true;
    const acceptedTractorRequest = status === 'accepted' && selectedRequest.request.serviceType === 'tractor'
      ? selectedRequest.request.id
      : null;
    setResponding(true);
    setError('');
    try {
      const key = mutationKey('request-respond', `${selectedRequest.request.id}:${status}:${declineReason ?? ''}`);
      await respondToRequest(
        selectedRequest.request.id,
        workerId,
        status,
        status === 'declined' ? declineReason ?? undefined : undefined,
        key,
      );
      clearMutationKey('request-respond', `${selectedRequest.request.id}:${status}:${declineReason ?? ''}`);
      setSelectedRequest(null);
      setAcceptOpen(false);
      setDeclineOpen(false);
      setDeclineReason(null);
      setBucket(bookingsMode ? status === 'accepted' ? 'accepted' : 'past' : 'new');
      await loadRequests();
      if (acceptedTractorRequest) {
        const acceptedRequests = await fetchWorkerRequests(workerId, 'accepted');
        setRequests((current) => ({ ...current, accepted: acceptedRequests }));
        const acceptedBooking = acceptedRequests.find((item) => item.request.id === acceptedTractorRequest);
        if (acceptedBooking) await openRequestDetails(acceptedBooking);
      }
    } catch (responseError) {
      setError(responseError instanceof Error ? responseError.message : 'Could not save your response. Please try again.');
    } finally {
      responseInFlight.current = false;
      setResponding(false);
    }
  }

  const bookingRequests: Record<WorkerRequestBucket, WorkerRequest[]> = {
    new: [],
    accepted: requests.accepted.filter((request) => request.bookingStatus !== null),
    past: requests.past.filter((request) => request.bookingStatus !== null),
  };
  const visibleRequests = bookingsMode ? bookingRequests : requests;
  const visibleBuckets = bookingsMode ? bookingBuckets : requestBuckets;
  const activeRequests = visibleRequests[bucket];
  const detail = selectedRequest;
  const homeBackLabel = tractorMode ? 'Back to tractor home' : 'Back to worker home';
  // Older backend deployments do not include maxAcceptingPeople yet. Treat a
  // missing value as an unknown capacity and let the accept endpoint perform
  // the authoritative availability check. Only an explicit zero means that
  // this request is already full.
  const acceptingPeopleCount = selectedRequest?.maxAcceptingPeople ?? 1;
  const noPlacesRemain = selectedRequest?.maxAcceptingPeople === 0;
  const tractorStartsOnFutureDate = detail?.request.serviceType === 'tractor'
    && detail.responseStatus === 'accepted'
    && bookingDetails?.booking.status === 'confirmed'
    && isBeforeTractorBookingDate(detail.request.startAt);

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
        onPress={detail ? closeRequestDetails : onBackToHome}
        accessibilityRole="button"
        accessibilityLabel={detail ? bookingsMode ? 'Back to bookings' : 'Back to requests' : homeBackLabel}
      >
        <Icon name="chevron-back" size={22} />
      </Pressable>
      <View style={styles.headerCopy}>
        <Text style={styles.heading}>{detail ? bookingsMode ? 'Booking details' : 'Request details' : bookingsMode ? 'Bookings' : 'Requests'}</Text>
        {!detail && <Text style={styles.subtitle}>{bookingsMode ? (tractorMode ? 'Your tractor bookings.' : 'Your bookings.') : 'Work requests from farmers.'}</Text>}
      </View>
      {!detail && !compactLayout && <View style={styles.headerEndSpacer} />}
    </View>

    {detail ? <ScrollView contentContainerStyle={styles.detailContent} showsVerticalScrollIndicator={false}>
      <View style={styles.detailHero}>
        <View style={styles.heroTop}>
          <View style={styles.heroIcon}><Icon name={detail.request.serviceType === 'tractor' ? 'construct-outline' : 'leaf-outline'} size={23} color={colors.primary} /></View>
          <View style={styles.heroCopy}>
            <Text style={styles.heroTitle}>{detail.request.workType}</Text>
            <Text style={styles.heroSubtitle}>{detail.farmer?.name || 'Farmer profile unavailable'}</Text>
          </View>
          <StatusBadge label={detail.request.serviceType === 'tractor' && detail.bookingStatus === 'confirmed'
            && bookingDetails?.booking.tractorProgress
            ? tractorJourneyLabel(bookingDetails.booking.tractorProgress) : workerRequestStatusLabel(detail, true)} />
        </View>
        <View style={styles.heroFacts}>
          <View style={styles.heroFact}>
            <Icon name="calendar-outline" size={16} color={colors.muted} />
            <Text style={styles.heroFactText}>{detail.request.serviceType === 'tractor' ? formatTractorStart(detail.request.startAt) : formatDateRange(detail.request.startDate, detail.request.endDate)}</Text>
          </View>
          <View style={styles.heroFact}>
            <Icon name="cash-outline" size={16} color={colors.primary} />
            <Text style={styles.heroPay}>₹{detail.request.payPerDay.toLocaleString('en-IN')}{detail.request.serviceType === 'tractor' ? ' total' : ' / day'}</Text>
          </View>
          {detail.request.serviceType === 'tractor' && !!detail.request.durationHours && <View style={styles.heroFact}>
            <Icon name="time-outline" size={16} color={colors.muted} />
            <Text style={styles.heroFactText}>{formatTractorDuration(detail.request.durationHours)}</Text>
          </View>}
          <View style={styles.heroFact}>
            <Icon name="location-outline" size={16} color={colors.muted} />
            <Text style={styles.heroFactText}>{detail.request.serviceType === 'tractor' && detail.responseStatus !== 'accepted' ? 'Area only' : detail.request.area}</Text>
          </View>
          <View style={styles.heroFact}>
            <Icon name="navigate-outline" size={16} color={colors.muted} />
            <Text style={styles.heroFactText}>{distanceLabel(detail.distanceKm, detail.distanceIsApproximate)}</Text>
          </View>
        </View>
        {!!farmerRatingSummary?.reviewCount && <Text style={styles.farmerRating}>
          ★ {farmerRatingSummary.averageRating?.toFixed(1) ?? '—'} · {farmerRatingSummary.reviewCount} {farmerRatingSummary.reviewCount === 1 ? 'rating' : 'ratings'}
        </Text>}
      </View>
      {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
      {detailsLoadFailed && <DetailAction icon="refresh-outline" label="Retry booking details"
        onPress={() => { void openRequestDetails(detail); }} disabled={detailsLoading} />}
      {progressRefreshFailedFor === detail.request.id && <View style={styles.refreshNotice}>
        <Text style={styles.helperText} accessibilityRole="alert">Progress saved. Booking details could not be refreshed.</Text>
        <DetailAction icon="refresh-outline" label={progressRefreshingFor === detail.request.id ? 'Refreshing…' : 'Retry refresh'}
          onPress={() => { void refreshProgressDetails(detail.request.id); }} disabled={progressRefreshingFor === detail.request.id} />
      </View>}
      {detail.request.serviceType === 'tractor' && detail.responseStatus !== 'accepted'
        && <Text style={styles.helperText}>The exact farm location is shared only after you accept.</Text>}
      {detailsLoading && <View style={styles.loadingRow}><ActivityIndicator color={colors.primary} /><Text style={styles.helperText}>Loading booking contact…</Text></View>}
      {detail.responseStatus === 'pending' && detail.request.status === 'open' && canRespond(detail) && <View style={styles.detailActions}>
        {detail.request.serviceType === 'tractor' && <Text style={styles.helperText}>{tractorReplyDeadline(detail.expiresAt)} · One driver at a time.</Text>}
        <PrimaryButton label="Accept" onPress={() => beginAccept(detail)} disabled={responding} />
        <SecondaryButton label="Decline" onPress={() => { setDeclineReason(null); setDeclineOpen(true); }} disabled={responding} />
      </View>}
      {detail.responseStatus === 'pending' && detail.request.serviceType !== 'tractor' && !canRespond(detail)
        && <Text style={styles.helperText} accessibilityRole="alert">This request is no longer available. Return to requests to refresh.</Text>}
      {detail.responseStatus === 'pending' && detail.request.serviceType === 'tractor' && detail.request.status === 'filled'
        && <Text style={styles.helperText}>This offer is no longer available because another driver accepted it.</Text>}
      {detail.responseStatus === 'accepted' && detail.bookingStatus === 'confirmed'
        && detail.request.serviceType === 'tractor' && bookingDetails && <View style={styles.detailActions}>
          {tractorStartsOnFutureDate && <Text style={styles.helperText}>You can start travelling on the booking date: {formatTractorStart(detail.request.startAt)}.</Text>}
          <PrimaryButton
            label={tractorStartsOnFutureDate ? `Start on ${new Date(detail.request.startAt ?? '').toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}`
              : bookingDetails.booking.tractorProgress === 'on_the_way' ? 'I have arrived'
              : bookingDetails.booking.tractorProgress === 'arrived' || bookingDetails.booking.tractorProgress === 'working' ? 'Complete job'
              : 'Start journey to farm'}
            onPress={() => {
              if (bookingDetails.booking.tractorProgress === 'arrived' || bookingDetails.booking.tractorProgress === 'working') setCompleteTractorOpen(true);
              else void advanceTractorProgress();
            }}
            disabled={responding || tractorStartsOnFutureDate} loading={responding}
          />
        </View>}
      {detail.responseStatus === 'accepted' && detail.bookingStatus === 'confirmed'
        && detail.request.serviceType !== 'tractor' && <PrimaryButton label={`Call ${detail.farmer?.name ?? 'farmer'}`} onPress={() => { void callFarmer(detail); }} disabled={responding || !bookingDetails?.farmer.phone} />}
      {detail.responseStatus === 'accepted' && detail.bookingStatus === 'completed' && bookingFarmerReview?.canRate
        && !bookingFarmerReview.review && <PrimaryButton label="Rate farmer" onPress={() => setRatingFarmer(true)} disabled={detailsLoading} />}
      {detail.responseStatus === 'accepted' && detail.bookingStatus === 'completed' && bookingFarmerReview?.review
        && <Text style={styles.helperText}>Your feedback is submitted. Thank you.</Text>}
      {detail.responseStatus === 'accepted' && detail.bookingStatus === 'confirmed'
        && (detail.request.serviceType !== 'tractor' || bookingDetails) && <View style={styles.secondaryActions}>
        {detail.request.serviceType === 'tractor' && bookingDetails?.booking.tractorProgress === 'on_the_way'
          && <DetailAction icon="map-outline" label="Open farm in Maps" onPress={() => { void openFarmMap(); }} disabled={responding} />}
        {detail.request.serviceType === 'tractor' && bookingDetails
          && <DetailAction icon="call-outline" label={`Call ${detail.farmer?.name ?? 'farmer'}`} onPress={() => { void callFarmer(detail); }} disabled={responding || !bookingDetails.farmer.phone} />}
        {detail.request.serviceType !== 'tractor' && !!bookingDetails?.farmer.farmMapLink
          && <DetailAction icon="map-outline" label="Open in Maps" onPress={() => { void openFarmMap(); }} disabled={responding} />}
        <DetailAction icon="close-circle-outline" label="Cancel job" onPress={() => { setCancelReason(null); setCancelOpen(true); }} disabled={responding} />
      </View>}
      <View style={styles.detailsCard}>
        <Pressable style={styles.detailsToggle} onPress={() => setDetailsExpanded((expanded) => !expanded)}
          accessibilityRole="button" accessibilityState={{ expanded: detailsExpanded }}>
          <Icon name="reader-outline" color={colors.primary} />
          <Text style={styles.detailsToggleText}>{bookingsMode || detail.responseStatus === 'accepted' ? 'Booking details' : 'Request details'}</Text>
          <Icon name={detailsExpanded ? 'chevron-up' : 'chevron-down'} color={colors.muted} />
        </Pressable>
        {detailsExpanded && <View>
          {detail.responseStatus === 'accepted' && detail.request.serviceType === 'tractor' && bookingDetails
            && bookingDetails.booking.status !== 'cancelled' && <TractorJourneyCard
              viewer="driver" progress={bookingDetails.booking.status === 'completed' ? 'done' : bookingDetails.booking.tractorProgress}
              updatedAt={bookingDetails.booking.tractorProgressUpdatedAt}
            />}
          {detail.request.serviceType === 'tractor' && <DetailRow icon="briefcase-outline" label="Service" value={detail.request.tractorServiceMode === 'driver_only' ? 'Driver only' : detail.request.tractorServiceMode === 'tractor_driver' ? 'Tractor + driver' : 'Not recorded'} />}
          <DetailRow icon="leaf-outline" label="Crop" value={detail.request.crop} />
          {detail.request.serviceType !== 'tractor' && <DetailRow icon="people-outline" label="People needed" value={String(detail.request.peopleNeeded)} last={!bookingDetails?.farmer.phone} />}
          {bookingDetails?.farmer.phone && <DetailRow icon="call-outline" label="Farmer phone" value={bookingDetails.farmer.phone} last />}
        </View>}
      </View>
      {detail.responseStatus === 'accepted' && bookingDetails && bookingDetails.booking.status !== 'cancelled' && <BookingChat
        requestId={bookingDetails.booking.requestId}
        workerId={bookingDetails.booking.workerId}
        userId={workerId}
        otherName={bookingDetails.farmer.name}
        phone={bookingDetails.farmer.phone}
        onCall={() => { if (selectedRequest) void callFarmer(selectedRequest); }}
        quickMessages={detail.request.serviceType === 'tractor'
          ? ['I am on the way.', 'Please confirm the farm entrance.', 'I have arrived at the farm.']
          : ['I am on the way.', 'Please share the exact farm location.', 'I will call when I arrive.']}
      />}
      {detail.responseStatus === 'accepted' && bookingDetails && bookingDetails.booking.status !== 'cancelled' && <BookingContact
        person="farmer" phone={bookingDetails.farmer.phone} onCall={() => { if (selectedRequest) void callFarmer(selectedRequest); }} busy={responding} />}
      {!!farmerRatingSummary?.reviews.length && <View style={styles.farmerReviewsCard}>
        <Text style={styles.farmerReviewsTitle}>Worker feedback</Text>
        {farmerRatingSummary.reviews.map((review) => <View key={review.id} style={styles.farmerReviewRow}>
          <Text style={styles.farmerReviewByline}>★ {review.rating} · {review.workerName}</Text>
          {!!review.comment && <Text style={styles.farmerReviewComment}>{review.comment}</Text>}
        </View>)}
      </View>}
      {!!detail.farmer && <SecondaryButton label="Report or block farmer" onPress={() => onReportUser({ userId: detail.farmer?.id ?? null, name: detail.farmer?.name ?? 'Farmer', role: 'farmer' })} disabled={responding} />}
      {detail.responseStatus === 'declined' && detail.declineReason && <Text style={styles.helperText}>
        Reason: {declineReasonLabel(detail.declineReason)}
      </Text>}
    </ScrollView> : <>
      {visibleBuckets.length > 1 && <View style={[styles.tabs, compactLayout && styles.compactTabs, stackTabs && styles.stackedTabs]} accessibilityRole="tablist">
        {visibleBuckets.map((value) => <Pressable
          key={value}
          style={[styles.tab, compactLayout && styles.compactTab, stackTabs && styles.stackedTab, bucket === value && styles.tabSelected]}
          onPress={() => { setBucket(value); setError(''); }}
          accessibilityRole="tab"
          aria-selected={bucket === value}
          accessibilityState={{ selected: bucket === value }}
        >
          <Text style={[styles.tabText, bucket === value && styles.tabTextSelected]}>
            {bookingsMode ? value === 'accepted' ? 'Upcoming' : 'Past' : value === 'new' ? 'Awaiting' : value === 'accepted' ? 'Accepted' : 'Past'}
          </Text>
          <View style={[styles.countBadge, bucket === value && styles.countBadgeSelected]}>
            <Text style={[styles.countText, bucket === value && styles.countTextSelected]}>{visibleRequests[value].length}</Text>
          </View>
        </Pressable>)}
      </View>}
      <ScrollView key={bucket} contentContainerStyle={styles.listContent} showsVerticalScrollIndicator={false}>
        {!!error && <RequestErrorState message={error} onRetry={() => { void loadRequests(); }} compact />}
        {loading ? <RequestLoadingState label="Loading requests…" />
          : !hasLoadedRequests ? null
          : activeRequests.length === 0 && !error ? <View style={styles.emptyCard}>
            <Icon name={bucket === 'new' ? 'mail-open-outline' : bucket === 'accepted' ? 'checkmark-circle-outline' : 'time-outline'} size={34} color={colors.primary} />
            <Text style={styles.emptyTitle}>{bookingsMode ? bucket === 'accepted' ? 'No upcoming bookings' : 'No past bookings' : bucket === 'new' ? 'No new requests' : bucket === 'accepted' ? 'No accepted requests' : 'No past requests'}</Text>
            <Text style={styles.emptyText}>{bookingsMode ? (tractorMode ? 'Accepted tractor jobs will appear here.' : 'Accepted bookings will appear here.') : bucket === 'new' ? 'Farmer requests appear here.' : 'Past requests appear here.'}</Text>
          </View> : activeRequests.map((item) => <RequestCard
            key={`${item.request.id}-${item.responseStatus}`}
            item={item}
            bucket={bucket}
            now={clock}
            onOpen={() => { void openRequestDetails(item); }}
            onAccept={() => beginAccept(item)}
            onCall={() => { void callFarmer(item); }}
            onDecline={() => { setSelectedRequest(item); setDeclineReason(null); setDeclineOpen(true); setError(''); }}
            responding={responding}
            canRespond={canRespond(item)}
          />)}
      </ScrollView>
    </>}


    {!detail && <View style={roleNavigationStyles.tabBar} accessibilityRole="tablist">
      <RoleTabButton label="Home" icon="home-outline" selected={false} onPress={onBackToHome} />
      <RoleTabButton label="Requests" icon="notifications-outline" selected={!bookingsMode} onPress={onOpenRequests ?? (() => undefined)} />
      {(showBookingTabs || onOpenBookings) && <RoleTabButton label="Bookings" icon="reader-outline" selected={bookingsMode} onPress={onOpenBookings ?? (() => undefined)} />}
      <RoleTabButton label="Profile" icon="person-outline" selected={false} onPress={onOpenProfile} />
    </View>}

    <Modal transparent animationType="slide" visible={completeTractorOpen} onRequestClose={() => setCompleteTractorOpen(false)}>
      <View style={styles.modalBackdrop}><ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalSheet}>
        <Text style={styles.modalTitle}>Complete this job?</Text>
        <Text style={styles.helperText}>The farmer will see that this work is completed.</Text>
        <PrimaryButton label="Confirm completion" onPress={() => { void advanceTractorProgress(); }} disabled={responding} loading={responding} />
        <SecondaryButton label="Go back" onPress={() => setCompleteTractorOpen(false)} disabled={responding} />
        {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
      </ScrollView></View>
    </Modal>
    <Modal transparent animationType="slide" visible={acceptOpen} onRequestClose={() => { if (!responding) setAcceptOpen(false); }}>
      <View style={styles.modalBackdrop}>
        <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalSheet}>
          <Text style={styles.modalTitle}>Accept this work?</Text>
          {selectedRequest && <View style={styles.acceptSummary}>
            {selectedRequest.request.serviceType !== 'tractor' && <SummaryValue label="People" value={`${acceptingPeopleCount}`} />}
            {selectedRequest.request.serviceType === 'tractor' && <SummaryValue label="Service" value={selectedRequest.request.tractorServiceMode === 'driver_only' ? 'Driver only' : selectedRequest.request.tractorServiceMode === 'tractor_driver' ? 'Tractor + driver' : 'Not recorded'} />}
            <SummaryValue
              label={selectedRequest.request.serviceType === 'tractor' ? 'Total offer' : 'Pay'}
              value={`₹${selectedRequest.request.payPerDay.toLocaleString('en-IN')}${selectedRequest.request.serviceType === 'tractor' ? ' total' : ' / day'}`}
            />
            <SummaryValue label="Work" value={selectedRequest.request.workType} />
            <SummaryValue label="Crop" value={selectedRequest.request.crop} />
            {selectedRequest.request.serviceType === 'tractor'
              ? <SummaryValue label="Duration" value={formatTractorDuration(selectedRequest.request.durationHours)} />
              : <SummaryValue label="Date" value={formatDateRange(selectedRequest.request.startDate, selectedRequest.request.endDate)} />}
            <SummaryValue label="Distance" value={distanceLabel(selectedRequest.distanceKm, selectedRequest.distanceIsApproximate)} last />
          </View>}
          {selectedRequest && !canRespond(selectedRequest) && <Text style={styles.errorText} accessibilityRole="alert">This request is no longer available.</Text>}
          {noPlacesRemain && <Text style={styles.errorText}>No places remain. Refresh and try again.</Text>}
          {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
          <Pressable
            testID="worker-request-confirm-accept"
            style={[styles.primaryButton, (noPlacesRemain || responding || Boolean(selectedRequest && !canRespond(selectedRequest))) && styles.buttonDisabled]}
            onPress={() => { void submitResponse('accepted'); }}
            disabled={noPlacesRemain || responding || Boolean(selectedRequest && !canRespond(selectedRequest))}
            accessibilityRole="button"
          >
            {responding && <ActivityIndicator color="#FFFFFF" />}
            <Text style={styles.primaryButtonText}>{responding ? 'Saving…' : selectedRequest?.request.serviceType === 'tractor' ? 'Accept offer' : `Accept · ${acceptingPeopleCount} ${acceptingPeopleCount === 1 ? 'person' : 'people'}`}</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => setAcceptOpen(false)} disabled={responding} accessibilityRole="button">
            <Text style={styles.secondaryButtonText}>Go back</Text>
          </Pressable>
        </ScrollView>
      </View>
    </Modal>
    <Modal transparent animationType="slide" visible={declineOpen} onRequestClose={() => { if (!responding) setDeclineOpen(false); }}>
      <View style={styles.modalBackdrop}>
        <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalSheet}>
          <Text style={styles.modalTitle}>Why are you declining?</Text>
          {(selectedRequest?.request.serviceType === 'tractor' ? tractorDeclineReasons : labourDeclineReasons).map((reason) => <Pressable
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
          {selectedRequest && !canRespond(selectedRequest) && <Text style={styles.errorText} accessibilityRole="alert">This request is no longer available.</Text>}
          {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
          <Pressable
            testID="worker-request-confirm-decline"
            style={[styles.primaryButton, (!declineReason || responding || Boolean(selectedRequest && !canRespond(selectedRequest))) && styles.buttonDisabled]}
            onPress={() => { void submitResponse('declined'); }}
            disabled={!declineReason || responding || Boolean(selectedRequest && !canRespond(selectedRequest))}
            accessibilityRole="button"
          >
            {responding && <ActivityIndicator color="#FFFFFF" />}
            <Text style={styles.primaryButtonText}>{responding ? 'Saving…' : 'Decline request'}</Text>
          </Pressable>
          <Pressable style={styles.secondaryButton} onPress={() => setDeclineOpen(false)} disabled={responding} accessibilityRole="button">
            <Text style={styles.secondaryButtonText}>Go back</Text>
          </Pressable>
        </ScrollView>
      </View>
    </Modal>
    <Modal transparent animationType="slide" visible={cancelOpen} onRequestClose={() => setCancelOpen(false)}>
      <View style={styles.modalBackdrop}>
        <ScrollView style={styles.modalScroll} contentContainerStyle={styles.modalSheet}>
          <Text style={styles.modalTitle}>{selectedRequest?.request.serviceType === 'tractor' ? 'Cancel this job?' : 'Cancel this booking?'}</Text>
          <Text style={styles.helperText}>{bookingDetails?.farmer.name ?? 'The farmer'} will be told right away. Please choose a reason.</Text>
          {(selectedRequest?.request.serviceType === 'tractor' ? tractorCancellationReasons : labourCancellationReasons).map((reason) => <Pressable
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
          <Pressable style={styles.secondaryButton} onPress={() => setCancelOpen(false)} accessibilityRole="button"><Text style={styles.secondaryButtonText}>{selectedRequest?.request.serviceType === 'tractor' ? 'Keep job' : 'Keep booking'}</Text></Pressable>
        </ScrollView>
      </View>
    </Modal>
  </View>;

}

function RequestCard({ item, bucket, now, onOpen, onAccept, onCall, onDecline, responding, canRespond = true }: {
  item: WorkerRequest;
  bucket: WorkerRequestBucket;
  now: number;
  onOpen: () => void;
  onAccept: () => void;
  onCall: () => void;
  onDecline: () => void;
  responding: boolean;
  canRespond?: boolean;
}) {
  const compactLayout = useCompactLabourLayout();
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
      {item.request.serviceType === 'tractor'
        ? `${formatTractorStart(item.request.startAt)} · ${formatTractorDuration(item.request.durationHours)} · `
        : `${formatDateRange(item.request.startDate, item.request.endDate)} · `}
      <Text style={styles.payText}>₹{item.request.payPerDay.toLocaleString('en-IN')}{item.request.serviceType === 'tractor' ? ' total' : '/day'}</Text>
    </Text>
    <View style={styles.distanceRow}>
      <Icon name="navigate-outline" size={16} color={item.distanceKm == null ? colors.warning : colors.primary} />
      <Text style={[styles.distanceText, item.distanceKm == null && styles.distanceUnavailable]}>
        {item.distanceKm == null
          ? 'Distance unavailable'
          : `${item.distanceKm.toFixed(1)} km ${item.distanceIsApproximate ? '(approx. area)' : 'driving distance'}`}
      </Text>
    </View>
    {item.reviewReminderDue && <Pressable style={styles.reviewReminder} onPress={onOpen} accessibilityRole="button">
      <Icon name="star-outline" color={colors.primary} size={17} />
      <Text style={styles.reviewReminderText}>Feedback due · Rate farmer</Text>
      <Icon name="chevron-forward" color={colors.primary} size={16} />
    </Pressable>}
    {bucket === 'new' && <Text style={styles.deadlineText}>{item.request.serviceType === 'tractor'
      ? tractorReplyDeadline(item.expiresAt) : countdown(item.expiresAt, now)}</Text>}
    {bucket === 'new' && !canRespond ? <Text style={styles.helperText}>This request is no longer available.</Text>
      : bucket === 'new' ? <View style={[styles.actionRow, compactLayout && styles.compactActionRow]}>
      <Pressable testID="worker-request-accept" style={[styles.acceptButton, compactLayout && styles.fullWidthAction, responding && styles.buttonDisabled]} onPress={onAccept} disabled={responding} accessibilityRole="button">
        {responding && <ActivityIndicator color="#FFFFFF" />}
        <Text style={styles.acceptButtonText}>{responding ? 'Saving…' : 'Accept'}</Text>
      </Pressable>
      <Pressable testID="worker-request-decline" style={[styles.declineButton, compactLayout && styles.fullWidthAction]} onPress={onDecline} disabled={responding} accessibilityRole="button">
        <Text style={styles.declineButtonText}>Decline</Text>
      </Pressable>
    </View> : item.responseStatus === 'accepted' && item.bookingStatus === 'confirmed'
      ? <View style={{ gap: 8 }}>
        <BookingContact person="farmer" phone={item.farmer?.phone} onCall={onCall} busy={responding} />
        <Pressable style={styles.declineButton} onPress={onOpen} accessibilityRole="button"><Text style={styles.declineButtonText}>Details</Text></Pressable>
      </View>
      : <StatusBadge label={workerRequestStatusLabel(item)} />}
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
  const compactLayout = useCompactLabourLayout();
  return <View style={[styles.detailRow, compactLayout && styles.compactValueRow, last && styles.detailRowLast]}>
    <Icon name={icon} color={colors.text} />
    <Text style={styles.detailLabel}>{label}</Text>
    <Text style={[styles.detailValue, compactLayout && styles.compactValueText]}>{value}</Text>
  </View>;
}

function DetailAction({ icon, label, onPress, disabled }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  disabled: boolean;
}) {
  return <Pressable style={[styles.detailAction, disabled && styles.buttonDisabled]} onPress={onPress}
    disabled={disabled} accessibilityRole="button" accessibilityState={{ disabled }}>
    <Icon name={icon} size={18} color={colors.primary} />
    <Text style={styles.detailActionText}>{label}</Text>
  </Pressable>;
}

function SummaryValue({ label, value, last = false }: { label: string; value: string; last?: boolean }) {
  const compactLayout = useCompactLabourLayout();
  return <View style={[styles.summaryValueRow, compactLayout && styles.compactValueRow, last && styles.summaryValueRowLast]}>
    <Text style={styles.summaryValueLabel}>{label}</Text>
    <Text style={[styles.summaryValueText, compactLayout && styles.compactValueText]}>{value}</Text>
  </View>;
}

function PrimaryButton({ label, onPress, disabled, loading = disabled }: { label: string; onPress: () => void; disabled: boolean; loading?: boolean }) {
  return <SharedPrimaryButton label={label} onPress={onPress} disabled={disabled} loading={loading} />;
}

function SecondaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled: boolean }) {
  return <SharedSecondaryButton label={label} onPress={onPress} disabled={disabled} />;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  header: { ...appHeader },
  backButton: { ...appHeaderButton },
  headerCopy: { flex: 1, minWidth: 0 },
  heading: { color: colors.text, fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6 },
  subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 2 },
  headerEndSpacer: { width: 44, height: 44 },
  tabs: { flexDirection: 'row', gap: 4, marginHorizontal: 20, marginBottom: 4, padding: 4, borderRadius: 17, backgroundColor: colors.surfaceMuted },
  tab: { minHeight: 46, flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 13 },
  compactTabs: { alignItems: 'stretch', marginHorizontal: 12 },
  compactTab: { flexDirection: 'column', paddingVertical: 8, paddingHorizontal: 2 },
  stackedTabs: { flexDirection: 'column' },
  stackedTab: { flex: 0, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 12 },
  compactActionRow: { flexDirection: 'column' },
  fullWidthAction: { flex: 0, width: '100%', paddingVertical: 10 },
  compactValueRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', paddingVertical: 10 },
  compactValueText: { flexBasis: '100%', flexGrow: 0, flexShrink: 1, maxWidth: '100%', textAlign: 'left' },
  tabSelected: { backgroundColor: colors.surface },
  tabText: { color: colors.muted, fontSize: 15, fontWeight: '600' },
  tabTextSelected: { color: colors.text, fontWeight: '700' },
  countBadge: { minWidth: 20, height: 22, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: 11, backgroundColor: colors.border },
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
  cardCopy: { flex: 1, minWidth: 0 },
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
  bookedConfirmation: { alignItems: 'center', gap: 5, padding: 18, borderRadius: 22, backgroundColor: colors.primarySoft },
  confirmedIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.successSoft },
  bookedTitle: { color: colors.text, fontSize: 22, fontWeight: '800' },
  detailContent: { width: '100%', maxWidth: 760, alignSelf: 'center', gap: 12, paddingHorizontal: 20, paddingTop: 4, paddingBottom: 28 },
  detailHero: { gap: 10, padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 20, backgroundColor: colors.surface },
  heroTop: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  heroIcon: { width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  heroCopy: { flex: 1, minWidth: 95 },
  heroTitle: { color: colors.text, fontSize: 20, lineHeight: 25, fontWeight: '800' },
  heroSubtitle: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  heroFacts: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 14, rowGap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  heroFact: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  heroFactText: { flexShrink: 1, color: colors.muted, fontSize: 14, lineHeight: 20 },
  heroPay: { color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '800' },
  secondaryActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  refreshNotice: { gap: 8, padding: 12, borderRadius: 16, backgroundColor: colors.surfaceMuted, alignItems: 'flex-start' },
  detailAction: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  detailActionText: { color: colors.primary, fontSize: 14, fontWeight: '700', flexShrink: 1 },
  detailsToggle: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  detailsToggleText: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '700' },
  loadingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  detailActions: { gap: 8 },
  farmerHeader: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 14 },
  statusText: { color: colors.muted, fontSize: 15, marginTop: 3 },
  farmerRating: { color: colors.primary, fontSize: 14, fontWeight: '700', marginTop: 4 },
  detailsCard: { paddingHorizontal: 16, paddingVertical: 4, borderWidth: 1, borderColor: colors.border, borderRadius: 24, backgroundColor: colors.surface },
  farmerReviewsCard: { gap: 9, padding: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 22, backgroundColor: colors.surface },
  farmerReviewsTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  farmerReviewRow: { gap: 4, paddingTop: 9, borderTopWidth: 1, borderTopColor: colors.border },
  farmerReviewByline: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  farmerReviewComment: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  detailRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  detailRowLast: { borderBottomWidth: 0 },
  detailLabel: { flex: 1, color: colors.muted, fontSize: 16 },
  detailValue: { maxWidth: '60%', flexShrink: 1, color: colors.text, fontSize: 16, fontWeight: '700', textAlign: 'right' },
  errorText: { color: colors.danger, fontSize: 14, lineHeight: 20, paddingVertical: 6 },
  detailError: { marginHorizontal: 20 },
  bottomBar: { minHeight: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  bottomTab: { minWidth: 76, alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8 },
  bottomTabText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  bottomTabSelected: { color: colors.primary },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(17, 26, 46, 0.48)' },
  modalScroll: { flexGrow: 0, maxHeight: '90%', borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: colors.background },
  modalSheet: { gap: 12, padding: 20, paddingBottom: 30 },
  modalTitle: { color: colors.text, fontSize: 24, lineHeight: 30, fontWeight: '800', marginBottom: 4 },
  acceptSummary: { paddingHorizontal: 14, borderRadius: 18, backgroundColor: colors.surface },
  summaryValueRow: { minHeight: 43, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  summaryValueRowLast: { borderBottomWidth: 0 },
  summaryValueLabel: { color: colors.muted, fontSize: 14 },
  summaryValueText: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800', textAlign: 'right' },
  reasonOption: { minHeight: 62, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 17, borderWidth: 1, borderColor: colors.border, borderRadius: 20, backgroundColor: colors.surface },
  reasonOptionSelected: { borderWidth: 2, borderColor: colors.primary },
  reasonText: { flex: 1, color: colors.text, fontSize: 17, fontWeight: '600' },
  radio: { flexShrink: 0, width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#CBD5E1', borderRadius: 14 },
  radioSelected: { borderColor: colors.primary },
  radioDot: { width: 14, height: 14, borderRadius: 7, backgroundColor: colors.primary },
  primaryButton: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 2, borderRadius: 30, backgroundColor: colors.primary },
  primaryButtonText: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  buttonDisabled: { opacity: 0.65 },
  secondaryButton: { minHeight: 56, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 28, backgroundColor: colors.surface },
  secondaryButtonText: { color: colors.text, fontSize: 17, fontWeight: '600' },
});
