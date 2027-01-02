import ServiceProgress from './ServiceProgress';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { BackHandler, Platform, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import {
  cancelRequest,
  createIdempotencyKey,
  createRequest,
  fetchBookings,
  type BookingListItem,
  type LabourRequest,
} from '../api/requests';
import { fetchTractorAvailability, fetchWorkers, type WorkerProfile, type WorkerSearchResponse } from '../api/workers';
import TractorTimeSlots from './TractorTimeSlots';
import type { FarmLocation } from '../api/profile';
import BookingLocationField, { type BookingLocation } from './BookingLocationField';
import { hasFarmPin } from '../api/profile';
import { colors, radii, shadows, spacing } from '../theme';
import { tractorBookingConfig } from '../api/tractor-booking-config';
import { formatTractorDuration } from '../api/tractor-duration';
import { tractorReplyDeadline } from '../api/offer-time';
import { ChoiceCard as SharedChoiceCard, FieldError, MotionPressable, PrimaryButton as SharedPrimaryButton, SecondaryButton, ScreenContainer, ScreenHeader, TextField } from './ui';

const Pressable = MotionPressable;

type Props = {
  farmerId: string;
  farms: FarmLocation[];
  onFarmsChange: (farms: FarmLocation[]) => void;
  homeLocation: { address: string; latitude: number | null; longitude: number | null };
  initialWorkerId?: string | null;
  initialWorkerName?: string;
  initialScheduledDate?: string | null;
  initialScheduledTime?: string;
  initialTractorMode?: 'with_tractor' | 'driver_only';
  initialDurationHours?: number;
  initialFarmId?: string | null;
  initialSearchLocation?: BookingLocation | null;
  onBack: () => void;
  onOpenBookings: () => void;
};

type Step = 'details' | 'list' | 'profile' | 'review' | 'sent';
type ReviewOrigin = 'details' | 'list' | 'profile';
type TractorMode = 'with_tractor' | 'driver_only' | 'all';
type BookingTiming = 'now' | 'later';
type SentRequestStatus = 'waiting' | 'booked' | 'expired' | 'cancelled';
const WORK_OPTIONS = ['Ploughing', 'Rotavator', 'Harrowing', 'Trailer', 'Sowing', 'Other'];
const TRACTOR_SEARCH_DISTANCE_RANGES = [3, 5, 7, 10, 15, 20] as const;

function dateKey(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
function addFarmDays(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
function farmDateTime(date: string, time: string): Date { return new Date(`${date}T${time}:00+05:30`); }
function scheduleDateLabel(value: string): string {
  const today = dateKey(new Date());
  if (value === today) return 'Today';
  if (value === addFarmDays(today, 1)) return 'Tomorrow';
  return new Date(`${value}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
}
function initials(name: string): string { return name.trim().charAt(0).toUpperCase() || '?'; }
function driverRateLabel(worker: WorkerProfile): string {
  return worker.tractorRate && worker.tractorRateType
    ? `Listed rate ₹${worker.tractorRate.toLocaleString('en-IN')} / ${worker.tractorRateType}`
    : 'Rate not listed';
}

export default function TractorJobFlowScreen({
  farmerId,
  farms,
  onFarmsChange,
  homeLocation,
  initialWorkerId = null,
  initialWorkerName,
  initialScheduledDate = null,
  initialScheduledTime,
  initialTractorMode = 'with_tractor',
  initialDurationHours,
  initialFarmId,
  initialSearchLocation = null,
  onBack,
  onOpenBookings,
}: Props) {
  const today = dateKey(new Date());
  const validInitialTime = initialScheduledTime && /^([01]\d|2[0-3]):[0-5]\d$/.test(initialScheduledTime)
    ? initialScheduledTime : undefined;
  const firstScheduledDate = initialScheduledDate && initialScheduledDate >= today
    ? initialScheduledDate
    : validInitialTime ? today : addFarmDays(today, 1);
  const startsLater = firstScheduledDate > today;
  const initialFarm = farms.find((farm) => farm.id === initialFarmId && hasFarmPin(farm));
  const [bookingLocation, setBookingLocation] = useState<BookingLocation | null>(() =>
    initialSearchLocation ?? (initialFarm && hasFarmPin(initialFarm)
      ? { address: initialFarm.address, latitude: initialFarm.latitude!, longitude: initialFarm.longitude!, mapLink: initialFarm.mapLink }
      : homeLocation.latitude != null && homeLocation.longitude != null && homeLocation.address
        ? { address: homeLocation.address, latitude: homeLocation.latitude, longitude: homeLocation.longitude } : null));
  const [step, setStep] = useState<Step>('details');
  const [workType, setWorkType] = useState(WORK_OPTIONS[0]);
  const [customWork, setCustomWork] = useState('');
  const [durationHours, setDurationHours] = useState<number>(initialDurationHours ?? tractorBookingConfig.durationHours[0]);
  const [customDuration, setCustomDuration] = useState(() => initialDurationHours !== undefined && !tractorBookingConfig.durationHours.some((value) => value === initialDurationHours));
  const [bookingTiming, setBookingTiming] = useState<BookingTiming>(startsLater || validInitialTime ? 'later' : 'now');
  const [scheduledDate, setScheduledDate] = useState(firstScheduledDate);
  const [scheduledTime, setScheduledTime] = useState<string>(validInitialTime ?? tractorBookingConfig.startTimes[1]);
  const [offerChoice, setOfferChoice] = useState(String(tractorBookingConfig.offerAmountsInr[2]));
  const [customOfferAmount, setCustomOfferAmount] = useState('');
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const [tractorMode, setTractorMode] = useState<TractorMode>(initialTractorMode);
  const [result, setResult] = useState<WorkerSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const submitIdempotencyKey = useRef<string | null>(null);
  const cancelIdempotencyKey = useRef<string | null>(null);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string | undefined>>({});
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(initialWorkerId);
  const [reviewWorkerIds, setReviewWorkerIds] = useState<string[]>([]);
  const [reviewTargets, setReviewTargets] = useState<string[]>([]);
  const [reviewOrigin, setReviewOrigin] = useState<ReviewOrigin>('list');
  const submitting = useRef(false);
  const searching = useRef(false);
  const [sentRequest, setSentRequest] = useState<LabourRequest | null>(null);
  const [sentBooking, setSentBooking] = useState<BookingListItem | null>(null);
  const [sentStatus, setSentStatus] = useState<SentRequestStatus>('waiting');
  const [requestCancelling, setRequestCancelling] = useState(false);
  const [searchRadiusKm, setSearchRadiusKm] = useState<typeof TRACTOR_SEARCH_DISTANCE_RANGES[number]>(tractorBookingConfig.searchRadiusKm);

  const searchCoordinates = bookingLocation
    ? { latitude: bookingLocation.latitude, longitude: bookingLocation.longitude } : null;
  const searchLocationLabel = bookingLocation?.address || '';
  const scheduledDateOptions = Array.from({ length: tractorBookingConfig.scheduleDays }, (_, index) => {
    const value = addFarmDays(today, index);
    return { label: scheduleDateLabel(value), value };
  });
  if (!scheduledDateOptions.some((option) => option.value === scheduledDate)) {
    scheduledDateOptions.push({ label: scheduleDateLabel(scheduledDate), value: scheduledDate });
  }
  const jobName = workType === 'Other' ? customWork.trim() || 'Tractor work' : workType;
  const offerAmount = offerChoice === 'custom' ? Number(customOfferAmount) : Number(offerChoice);
  const startAt = bookingTiming === 'now' || !scheduledTime ? new Date() : farmDateTime(scheduledDate, scheduledTime);
  const requestDate = dateKey(startAt);
  const startLabel = bookingTiming === 'now'
    ? 'As soon as a driver accepts'
    : scheduledTime ? `${scheduleDateLabel(scheduledDate)} at ${scheduledTime}` : 'Choose a start time';
  const availabilityLabel = bookingTiming === 'now' ? 'AVAILABLE NOW' : 'AVAILABLE AT SELECTED TIME';
  const matchingDrivers = (result?.workers ?? []).filter((worker) => worker.available);
  const selectedDriver = matchingDrivers.find((worker) => worker.id === selectedDriverId) ?? null;
  const distanceExclusionMessages: string[] = [];

  if (result?.distanceExclusions?.farmerRadius) {
    distanceExclusionMessages.push(`${result.distanceExclusions.farmerRadius} drivers were beyond your search radius by driving distance.`);
  }
  if (result?.distanceExclusions?.driverTravelRadius) {
    distanceExclusionMessages.push(`${result.distanceExclusions.driverTravelRadius} drivers were beyond their own travel radius.`);
  }

  async function findDrivers(searchMode: TractorMode = tractorMode, sendSelectedId?: string) {
    const nextErrors: Record<string, string> = {};
    if (!searchCoordinates) {
      nextErrors.farm = 'Select a farm location before searching.';
    }
    if (!jobName) nextErrors.work = 'Choose the tractor work.';
    if (workType === 'Other' && !customWork.trim()) nextErrors.work = 'Tell us what tractor work is needed.';
    if (durationHours < 1 / 60 || durationHours > 24) nextErrors.duration = 'Choose a duration between 1 minute and 24 hours.';
    if (!Number.isInteger(offerAmount) || offerAmount < 1) nextErrors.offer = 'Enter a whole-number offer in rupees.';
    if (bookingTiming === 'later' && !scheduledTime) nextErrors.time = 'Choose a start time for this date.';
    if (bookingTiming === 'later' && scheduledTime && startAt.getTime() < Date.now() + 10 * 60 * 1000) {
      setError('Choose a future start time at least 10 minutes from now.');
      setFieldErrors(nextErrors);
      return;
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setError('Fix the highlighted fields to continue.');
      return;
    }
    if (searching.current) return;
    searching.current = true;
    setLoading(true);
    setError('');
    try {
      const calendarDriverId = sendSelectedId ?? (step === 'details' ? initialWorkerId : null);
      if (bookingTiming === 'later' && calendarDriverId) {
        const calendar = await fetchTractorAvailability(calendarDriverId, scheduledDate, durationHours);
        if (!calendar.slots.some((slot) => slot.time === scheduledTime && slot.status === 'available')) {
          throw new Error('That time is unavailable. Choose a free time for the selected driver.');
        }
      }
      const searchParams = {
        from: requestDate,
        to: requestDate,
        ...(searchCoordinates ? {
          latitude: searchCoordinates.latitude,
          longitude: searchCoordinates.longitude,
          maxDistanceKm: searchRadiusKm,
        } : {}),
        farmerId,
        serviceType: 'tractor' as const,
        tractorMode: searchMode,
        durationHours,
        startAt: startAt.toISOString(),
      };
      const nameQuery = sendSelectedId && sendSelectedId === initialWorkerId ? initialWorkerName?.trim() : undefined;
      let next = await fetchWorkers({ ...searchParams, ...(nameQuery ? { query: nameQuery } : {}) });
      if (sendSelectedId && !next.workers.some((worker) => worker.id === sendSelectedId && worker.available)) {
        // Names can change or match several drivers. Search the unfiltered pages by ID.
        if (nameQuery) next = await fetchWorkers(searchParams);
        let page = next;
        while (!next.workers.some((worker) => worker.id === sendSelectedId && worker.available)
          && page.hasMore && page.nextPage !== null && page.nextPage > page.page && page.nextPage <= 10000) {
          page = await fetchWorkers({ ...searchParams, page: page.nextPage });
          if (page.workers.some((worker) => worker.id === sendSelectedId && worker.available)) next = page;
        }
        if (!next.workers.some((worker) => worker.id === sendSelectedId && worker.available) && page.searchTruncated) {
          throw new Error('Search results were limited, so this driver could not be confirmed. Please try again later.');
        }
      }
      setResult(next);
      if (sendSelectedId && next.workers.some((worker) => worker.id === sendSelectedId && worker.available)) {
        setSelectedDriverId(sendSelectedId);
        setReviewTargets([sendSelectedId]);
        setReviewOrigin('details');
        setStep('review');
        return;
      }
      if (initialWorkerId && next.workers.some((worker) => worker.id === initialWorkerId && worker.available)) {
        setSelectedDriverId(initialWorkerId);
      } else if (initialWorkerId) {
        setSelectedDriverId(null);
      }
      setStep('list');
      if (sendSelectedId) setError('This driver is no longer available. Choose another driver.');
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : 'Could not find tractor drivers. Please try again.');
    } finally {
      searching.current = false;
      setLoading(false);
    }
  }

  async function submitRequest(targetIds: string[]) {
    if (submitting.current) return;
    if (bookingTiming === 'later' && !scheduledTime) { setError('Choose a start time for this date.'); return; }
    if (durationHours < 1 / 60 || durationHours > 24) { setError('Choose a duration between 1 minute and 24 hours.'); return; }
    if (tractorMode === 'all') { setError('Choose With tractor or Driver only first.'); return; }
    const requestServiceMode = tractorMode === 'driver_only' ? 'driver_only' : 'tractor_driver';
    if (!targetIds.length) {
      setError('Choose at least one driver before sending the request.');
      return;
    }
    submitting.current = true;
    setLoading(true);
    setError('');
    try {
      if (bookingTiming === 'later') {
        if (startAt.getTime() < Date.now() + 10 * 60 * 1000) {
          throw new Error('Choose a future start time at least 10 minutes from now.');
        }
        if (targetIds.length === 1) {
          const calendar = await fetchTractorAvailability(targetIds[0], scheduledDate, durationHours);
          if (!calendar.slots.some((slot) => slot.time === scheduledTime && slot.status === 'available')) {
            throw new Error('That time is no longer available. Go back and choose another time.');
          }
        }
      }
      const idempotencyKey = submitIdempotencyKey.current
        ?? (submitIdempotencyKey.current = createIdempotencyKey('request-create'));
      const requestStartAt = startAt;
      const requestEndAt = new Date(requestStartAt.getTime() + durationHours * 60 * 60 * 1000);
      const requestStartDate = dateKey(requestStartAt);
      const requestEndDate = dateKey(requestEndAt);
      const request = await createRequest({
        serviceType: 'tractor',
        tractorServiceMode: requestServiceMode,
        title: `${jobName} · ${requestServiceMode === 'driver_only' ? 'Driver only' : 'Tractor + driver'}`,
        workType: jobName,
        crop: 'Tractor work',
        farmLocation: bookingLocation ?? undefined,
        area: searchLocationLabel,
        startDate: requestStartDate,
        endDate: requestEndDate,
        peopleNeeded: 1,
        payPerDay: offerAmount,
        startAt: requestStartAt.toISOString(),
        durationHours,
        farmerId,
        workerIds: targetIds,
      }, idempotencyKey);
      setSentRequest(request);
      setReviewWorkerIds(targetIds);
      submitIdempotencyKey.current = null;
      setSentBooking(null);
      setSentStatus('waiting');
      setStep('sent');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not send the request. Please try again.');
    } finally {
      submitting.current = false;
      setLoading(false);
    }
  }

  function reviewRequest(targetIds: string[], origin: ReviewOrigin) {
    if (loading || !targetIds.length) return;
    setError('');
    setReviewTargets(targetIds);
    setReviewOrigin(origin);
    setStep('review');
  }

  async function cancelPendingRequest() {
    if (!sentRequest || requestCancelling) return;
    setRequestCancelling(true);
    setError('');
    try {
      const idempotencyKey = cancelIdempotencyKey.current
        ?? (cancelIdempotencyKey.current = createIdempotencyKey('request-cancel'));
      await cancelRequest(sentRequest.id, farmerId, 'plans_changed', idempotencyKey);
      setSentStatus('cancelled');
      setSentBooking(null);
      cancelIdempotencyKey.current = null;
    } catch (cancelError) {
      setError(cancelError instanceof Error ? cancelError.message : 'Could not cancel this request. Please try again.');
    } finally {
      setRequestCancelling(false);
    }
  }

  useEffect(() => {
    if (step !== 'sent' || !sentRequest) return undefined;
    let active = true;
    let refreshing = false;
    const refreshRequest = async () => {
      if (refreshing || sentStatus === 'cancelled') return;
      refreshing = true;
      try {
        const pendingItems = await fetchBookings(farmerId, 'farmer', 'pending');
        const pending = pendingItems.find((item) => item.request.id === sentRequest.id);
        if (active && pending) {
          setSentBooking(pending);
          setSentStatus('waiting');
          return;
        }
        const upcomingItems = await fetchBookings(farmerId, 'farmer', 'upcoming');
        const confirmed = upcomingItems.find((item) => item.request.id === sentRequest.id);
        if (active && confirmed) {
          setSentBooking(confirmed);
          setSentStatus('booked');
          return;
        }
        const pastItems = await fetchBookings(farmerId, 'farmer', 'past');
        const past = pastItems.find((item) => item.request.id === sentRequest.id);
        if (active && past?.booking?.status === 'completed') {
          setSentBooking(past);
          setSentStatus('booked');
        } else if (active && past?.request.status === 'closed') {
          setSentStatus('cancelled');
        } else if (active && (past?.request.status === 'expired' || Date.parse(sentRequest.expiresAt) <= Date.now())) {
          setSentStatus('expired');
        }
      } catch (refreshError) {
        if (active) setError(refreshError instanceof Error ? refreshError.message : 'Could not refresh the request status.');
      } finally {
        refreshing = false;
      }
    };
    void refreshRequest();
    const interval = setInterval(() => { void refreshRequest(); }, 5000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [farmerId, sentRequest, sentStatus, step]);

  const sentExpiresAt = sentBooking?.expiresAt ?? sentRequest?.expiresAt ?? '';
  const reviewDrivers = reviewWorkerIds
    .map((workerId) => matchingDrivers.find((worker) => worker.id === workerId))
    .filter((worker): worker is WorkerProfile => Boolean(worker));
  const firstReviewDriver = reviewDrivers[0] ?? null;

  function handleDetailsBack() {
    onBack();
  }

  function openDetails() {
    setError('');
    setStep('details');
  }

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (submitting.current) {
        return true;
      } else if (openDropdown) {
        setOpenDropdown(null);
      } else if (step === 'details') {
        handleDetailsBack();
      } else if (step === 'profile') {
        setStep('list');
      } else if (step === 'review') {
        setStep(reviewOrigin);
      } else if (step === 'sent') {
        onBack();
      } else {
        openDetails();
      }
      return true;
    });
    return () => subscription.remove();
  }, [onBack, openDropdown, reviewOrigin, step]);

  if (step === 'details') return <Screen onBack={handleDetailsBack} title="Tractor job" subtitle={initialWorkerId ? `Request ${initialWorkerName || 'the selected driver'}` : 'Enter the job details to find drivers.'} footer={
    <PrimaryButton
      label={initialWorkerId ? 'Review request' : 'Find available services'}
      onPress={() => {
        setError('');
        if (!searchCoordinates) { setFieldErrors({ farm: 'Select a farm location from the suggestions.' }); return; }
        void findDrivers(tractorMode, initialWorkerId ?? undefined);
      }}
      loading={loading}
    />
  }>
    {initialWorkerName && <View style={styles.jobSummary}><View style={styles.summaryCopy}><Text style={styles.label}>SELECTED DRIVER</Text><Text style={styles.cardTitle}>{initialWorkerName}</Text></View></View>}
    <>
      <Text style={styles.question}>Choose the farm and time for your tractor work.</Text>
      <BookingLocationField location={bookingLocation} error={fieldErrors.farm} onChange={(location) => {
        setBookingLocation(location); setFieldErrors((current) => ({ ...current, farm: undefined }));
      }} />
      <Text style={styles.label}>WHEN DO YOU NEED IT?</Text>
      <View style={styles.timingCards}>
        <ChoiceCard icon="flash-outline" title="Now" description="Start as soon as a driver accepts" selected={bookingTiming === 'now'} onPress={() => setBookingTiming('now')} />
        <ChoiceCard icon="calendar-outline" title="Schedule later" description="Choose a future date and time" selected={bookingTiming === 'later'} onPress={() => setBookingTiming('later')} />
      </View>
      {bookingTiming === 'later' && <View style={styles.scheduleFields}>
        <DropdownField label="DATE" value={scheduleDateLabel(scheduledDate)} options={scheduledDateOptions} onSelect={(value) => {
          if (value !== scheduledDate) {
            setScheduledDate(value); setScheduledTime(''); setError('');
            setFieldErrors((current) => ({ ...current, time: undefined }));
          }
          setOpenDropdown(null);
        }} open={openDropdown === 'schedule-date'} onToggle={() => setOpenDropdown(openDropdown === 'schedule-date' ? null : 'schedule-date')} />
        {initialWorkerId || selectedDriverId
          ? <TractorTimeSlots driverId={(initialWorkerId ?? selectedDriverId)!} date={scheduledDate} durationHours={durationHours}
              selectedTime={scheduledTime || undefined} onSelect={(value) => {
                setScheduledTime(value); setError(''); setFieldErrors((current) => ({ ...current, time: undefined }));
              }} />
          : <DropdownField label="START TIME" value={scheduledTime || 'Select start time'} options={tractorBookingConfig.startTimes.map((value) => ({ label: value, value }))} onSelect={(value) => {
              setScheduledTime(value); setOpenDropdown(null); setError('');
              setFieldErrors((current) => ({ ...current, time: undefined }));
            }} open={openDropdown === 'schedule-time'} onToggle={() => setOpenDropdown(openDropdown === 'schedule-time' ? null : 'schedule-time')} />}
        <FieldError>{fieldErrors.time}</FieldError>
        <View style={styles.infoRow}><Ionicons name="calendar-outline" size={18} color={colors.primary} /><Text style={styles.cardText}>Drivers can accept this future job now.</Text></View>
      </View>}
      <View style={styles.radiusPanel}>
        <View style={styles.radiusHeading}>
          <View>
            <Text style={styles.label}>SEARCH RADIUS</Text>
            <Text style={styles.radiusHint}>Show available tractors and drivers within this driving distance.</Text>
          </View>
          <Text style={styles.radiusSelected}>{searchRadiusKm} km</Text>
        </View>
        <View style={styles.radiusChips}>
          {TRACTOR_SEARCH_DISTANCE_RANGES.map((range) => (
            <Pressable
              key={range}
              style={[styles.radiusChip, searchRadiusKm === range && styles.radiusChipSelected]}
              onPress={() => setSearchRadiusKm(range)}
              accessibilityRole="radio"
              accessibilityState={{ checked: searchRadiusKm === range }}
              accessibilityLabel={`${range} kilometres search radius`}
            >
              <Text style={[styles.radiusChipText, searchRadiusKm === range && styles.radiusChipTextSelected]}>{range} km</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </>
    <>
      <Text style={styles.question}>What work should the tractor do?</Text>
      <DropdownField label="TYPE OF WORK" value={workType} options={WORK_OPTIONS.map((value) => ({ label: value, value }))} onSelect={(value) => { setWorkType(value); setFieldErrors((current) => ({ ...current, work: undefined })); setOpenDropdown(null); }} open={openDropdown === 'work'} onToggle={() => setOpenDropdown(openDropdown === 'work' ? null : 'work')} error={fieldErrors.work} />
      {workType === 'Other' && <TextInput value={customWork} onChange={(value) => { setCustomWork(value); setFieldErrors((current) => ({ ...current, work: undefined })); }} placeholder="Tell us the tractor work" error={fieldErrors.work} />}
      <Text style={styles.label}>HOW LONG?</Text>
      <DropdownField label="WORK DURATION" value={customDuration ? `Custom · ${formatTractorDuration(durationHours)}` : formatTractorDuration(durationHours)}
        options={[...[...tractorBookingConfig.durationHours].sort((a, b) => a - b).map((value) => ({ label: formatTractorDuration(value), value: String(value) })), { label: 'Custom hours and minutes', value: 'custom' }]}
        onSelect={(value) => { setCustomDuration(value === 'custom'); if (value !== 'custom') { setDurationHours(Number(value)); setScheduledTime(''); } setOpenDropdown(null); }}
        open={openDropdown === 'duration'} onToggle={() => setOpenDropdown(openDropdown === 'duration' ? null : 'duration')} />
      {customDuration && <>
        <DropdownField label="HOURS" value={String(Math.floor(Math.round(durationHours * 60) / 60))}
          options={Array.from({ length: 25 }, (_, value) => ({ label: String(value), value: String(value) }))}
          onSelect={(value) => { const hours = Number(value); const minutes = hours === 24 ? 0 : Math.round(durationHours * 60) % 60; setDurationHours((hours * 60 + minutes) / 60); setScheduledTime(''); setOpenDropdown(null); }}
          open={openDropdown === 'custom-hours'} onToggle={() => setOpenDropdown(openDropdown === 'custom-hours' ? null : 'custom-hours')} />
        <DropdownField label="MINUTES" value={String(Math.round(durationHours * 60) % 60).padStart(2, '0')}
          options={Array.from({ length: Math.floor(Math.round(durationHours * 60) / 60) === 24 ? 1 : 60 }, (_, value) => ({ label: String(value).padStart(2, '0'), value: String(value) }))}
          onSelect={(value) => { setDurationHours((Math.floor(Math.round(durationHours * 60) / 60) * 60 + Number(value)) / 60); setScheduledTime(''); setOpenDropdown(null); }}
          open={openDropdown === 'custom-minutes'} onToggle={() => setOpenDropdown(openDropdown === 'custom-minutes' ? null : 'custom-minutes')} />
      </>}
      <FieldError>{fieldErrors.duration}</FieldError>
      {durationHours >= 1 / 60 && durationHours <= 24 && (bookingTiming === 'now' || scheduledTime) && <View style={styles.infoRow}>
        <Ionicons name="time-outline" size={18} color={colors.primary} />
        <Text style={styles.cardText}>{bookingTiming === 'now' ? 'Estimated finish if started now' : 'Expected finish'} · {new Date(startAt.getTime() + Math.round(durationHours * 60) * 60000).toLocaleString('en-IN', {
          timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
        })}</Text>
      </View>}
    </>
    <>
      <Text style={styles.question}>What is your total offer for this job?</Text>
      <View style={styles.summaryCard}>
        <View style={styles.summaryRow}><Ionicons name="location-outline" size={18} color={colors.primary} /><Text style={styles.cardText}>{searchLocationLabel}</Text></View>
        <View style={styles.summaryRow}><Ionicons name="construct-outline" size={18} color={colors.primary} /><Text style={styles.cardText}>{jobName} · {formatTractorDuration(durationHours)}</Text></View>
        <View style={styles.summaryRow}><Ionicons name={bookingTiming === 'now' ? 'flash-outline' : 'calendar-outline'} size={18} color={colors.primary} /><Text style={styles.cardText}>{startLabel}</Text></View>
      </View>
      <DropdownField label="TOTAL OFFER FOR THE WHOLE JOB" value={offerChoice === 'custom' ? 'Custom amount' : `₹${Number(offerChoice).toLocaleString('en-IN')}`} options={[...tractorBookingConfig.offerAmountsInr.map((value) => ({ label: `₹${value.toLocaleString('en-IN')}`, value: String(value) })), { label: 'Enter a different amount', value: 'custom' }]} onSelect={(value) => { setOfferChoice(value); setFieldErrors((current) => ({ ...current, offer: undefined })); setOpenDropdown(null); }} open={openDropdown === 'offer'} onToggle={() => setOpenDropdown(openDropdown === 'offer' ? null : 'offer')} error={fieldErrors.offer} />
      {offerChoice === 'custom' && <TextInput value={customOfferAmount} onChange={(value) => { setCustomOfferAmount(value); setFieldErrors((current) => ({ ...current, offer: undefined })); }} placeholder="Enter total offer in rupees" keyboardType="number-pad" error={fieldErrors.offer} />}
      <Text style={styles.hintText}>Only nearby drivers who are free for these hours will receive your offer. Your exact farm location is shared only after a driver accepts.</Text>
    </>
    {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
  </Screen>;

  if (step === 'review') return <Screen onBack={() => { if (!submitting.current) setStep(reviewOrigin); }} title="Review tractor request"
    subtitle="Check the job details before sending your offer." footer={
      <PrimaryButton label="Confirm and send request" loading={loading} disabled={loading}
        onPress={() => { void submitRequest(reviewTargets); }} />
    }>
    <View style={styles.summaryCard}>
      <View style={styles.summaryRow}><Ionicons name="person-outline" size={18} color={colors.primary} />
        <Text style={styles.cardText}>{reviewTargets.map((id) => matchingDrivers.find((driver) => driver.id === id)?.name
          || (id === initialWorkerId ? initialWorkerName : null) || 'Selected driver').join(', ')}</Text></View>
      <View style={styles.summaryRow}><Ionicons name="location-outline" size={18} color={colors.primary} /><Text style={styles.cardText}>{searchLocationLabel}</Text></View>
      <View style={styles.summaryRow}><Ionicons name="construct-outline" size={18} color={colors.primary} /><Text style={styles.cardText}>{jobName} · {formatTractorDuration(durationHours)} · {tractorMode === 'driver_only' ? 'Driver only' : 'Tractor + driver'}</Text></View>
      <View style={styles.summaryRow}><Ionicons name="calendar-outline" size={18} color={colors.primary} /><Text style={styles.cardText}>{startLabel}</Text></View>
      <Text style={styles.price}>₹{offerAmount.toLocaleString('en-IN')} total</Text>
    </View>
    <Text style={styles.hintText}>Your exact farm location is shared after a driver accepts.</Text>
    {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
  </Screen>;

  if (step === 'sent' && sentStatus === 'expired') return <Screen
    onBack={onBack}
    title="No driver accepted"
    subtitle="Your offer is closed. You can search again."
  >
    <View style={styles.closedOfferCard}>
      <View style={styles.closedOfferIcon}><Ionicons name="time-outline" size={26} color={colors.warning} /></View>
      <Text style={styles.closedOfferLabel}>OFFER CLOSED</Text>
      <Text style={styles.closedOfferTitle}>{jobName}</Text>
      <Text style={styles.closedOfferMeta}>{formatTractorDuration(durationHours)} · {startLabel}</Text>
      <View style={styles.closedOfferDivider} />
      <View style={styles.closedOfferPriceRow}>
        <Text style={styles.closedOfferMeta}>Your total offer</Text>
        <Text style={styles.closedOfferPrice}>₹{offerAmount.toLocaleString('en-IN')}</Text>
      </View>
      <Text style={styles.closedOfferHint}>No booking was made. Try another driver or adjust your offer.</Text>
    </View>
    <View style={styles.sentActions}>
      <PrimaryButton label="Find drivers again" onPress={() => { void findDrivers(tractorMode); }} />
      <SecondaryButton label="View bookings" onPress={onOpenBookings} />
    </View>
  </Screen>;

  if (step === 'sent') return <Screen onBack={onBack} title={sentStatus === 'booked' ? 'Driver booked' : sentStatus === 'cancelled' ? 'Request cancelled' : 'Asking the driver'} subtitle={sentStatus === 'waiting' ? reviewWorkerIds.length > 1 ? 'The next nearby driver is asked if this driver declines.' : 'Waiting for the selected driver to reply.' : 'You can review the latest booking details any time.'}>
    <View style={styles.successCard}>
      <Ionicons name={sentStatus === 'booked' ? 'checkmark-circle' : sentStatus === 'waiting' ? 'time-outline' : 'close-circle'} size={44} color={sentStatus === 'booked' ? colors.success : sentStatus === 'waiting' ? colors.primary : colors.muted} />
      <Text style={styles.successTitle}>{sentStatus === 'booked'
        ? `${sentBooking?.worker?.name || 'A driver'} accepted your offer`
        : sentStatus === 'cancelled'
          ? 'The tractor request was cancelled'
          : `Waiting for ${sentBooking?.worker?.name || firstReviewDriver?.name || 'a driver'}`}</Text>
      <Text style={styles.cardText}>{jobName} · {formatTractorDuration(durationHours)} · {startLabel}</Text>
      <Text style={styles.price}>₹{offerAmount.toLocaleString('en-IN')} total</Text>
      {sentStatus === 'waiting' && <Text style={styles.cardText}>{tractorReplyDeadline(sentExpiresAt)}.{reviewWorkerIds.length > 1 ? ' The next driver is asked if this driver declines.' : ''}</Text>}
      {sentStatus === 'booked' && <Text style={styles.cardText}>Your farm location is shared with the driver for this booking.</Text>}
      {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
    </View>
    {sentStatus === 'waiting' && <PrimaryButton label={requestCancelling ? 'Cancelling…' : 'Cancel request'} onPress={() => { void cancelPendingRequest(); }} loading={requestCancelling} />}
    {sentStatus !== 'waiting' && <View style={styles.sentActions}><PrimaryButton label="View bookings" onPress={onOpenBookings} /></View>}
  </Screen>;

  if (step === 'profile' && selectedDriver) return <Screen onBack={() => setStep('list')} title="Tractor driver" subtitle="Driver profile">
    <View style={styles.profileCard}>
      <View style={styles.profileHeading}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{initials(selectedDriver.name)}</Text></View>
        <View style={styles.providerCopy}>
          <Text style={styles.cardTitle}>{selectedDriver.name}</Text>
        <Text style={styles.onlineLabel}>{availabilityLabel} · {selectedDriver.tractorServiceMode === 'tractor_driver' ? 'TRACTOR + DRIVER' : 'DRIVER ONLY'}</Text>
        </View>
      </View>
      <Text style={styles.cardText}>{selectedDriver.rating === null ? 'No ratings yet' : `★ ${selectedDriver.rating} · ${selectedDriver.reviewCount} jobs`}</Text>
      <Text style={styles.cardText}>{selectedDriver.distanceKm === null ? 'Distance unavailable' : `${selectedDriver.distanceKm} km away · approximate area`}</Text>
      <Text style={styles.cardText}>{driverRateLabel(selectedDriver)}</Text>
      {selectedDriver.tractorServiceMode === 'tractor_driver'
        ? <><Text style={styles.cardText}>{selectedDriver.tractorBrand ? `${selectedDriver.tractorBrand} ${selectedDriver.tractorModel || ''}` : 'Tractor service'}{selectedDriver.tractorHorsepower ? ` · ${selectedDriver.tractorHorsepower} HP` : ''}</Text>{!!selectedDriver.tractorAttachments?.length && <Text style={styles.cardText}>{selectedDriver.tractorAttachments.join(', ')}</Text>}</>
        : <Text style={styles.cardText}>Driver service · Farmer provides the tractor</Text>}
      <Text style={styles.privacyNote}>Your exact farm location is shared only after the driver accepts.</Text>
    </View>
    <Pressable onPress={() => { setBookingTiming('later'); openDetails(); }} accessibilityRole="button">
      <Text style={styles.linkText}>Check this driver’s calendar</Text>
    </Pressable>
    {!!error && <Text style={styles.errorText}>{error}</Text>}
    <PrimaryButton label="Review request" loading={loading} onPress={() => reviewRequest([selectedDriver.id], 'profile')} />
  </Screen>;

  return <Screen onBack={openDetails} title={tractorMode === 'with_tractor' ? 'Tractors near you' : 'Drivers near you'} subtitle={`${jobName} · ${formatTractorDuration(durationHours)} · ${startLabel}`}>
    <View style={styles.modeTabs}><ModeButton label="With tractor" selected={tractorMode === 'with_tractor'} onPress={() => { setTractorMode('with_tractor'); void findDrivers('with_tractor'); }} /><ModeButton label="Driver only" selected={tractorMode === 'driver_only'} onPress={() => { setTractorMode('driver_only'); void findDrivers('driver_only'); }} /></View>
    <View style={styles.jobSummary}>
      <View style={styles.summaryCopy}><Text style={styles.label}>YOUR OFFER</Text><Text style={styles.cardTitle}>{formatTractorDuration(durationHours)}</Text><Text style={styles.cardText}>₹{offerAmount.toLocaleString('en-IN')} total</Text></View>
      <Pressable onPress={openDetails} accessibilityRole="button"><Text style={styles.linkText}>Edit details</Text></Pressable>
    </View>
    <Text style={styles.cardText}>Search radius · {searchRadiusKm} km · Available providers only</Text>
    <Text style={styles.resultLabel}>{matchingDrivers.length} {tractorMode === 'with_tractor' ? (matchingDrivers.length === 1 ? 'tractor' : 'tractors') : (matchingDrivers.length === 1 ? 'driver' : 'drivers')} available{matchingDrivers.length > 0 ? ' · Drivers are asked one by one' : ''}</Text>
    <Text style={styles.cardText}>Approximate areas. Search uses driving distance (or an estimate) and driver travel limits.</Text>
    {distanceExclusionMessages.map((message) => <Text key={message} style={styles.cardText}>{message}</Text>)}
    {matchingDrivers.map((worker) => <Pressable key={worker.id} style={styles.providerCard} onPress={() => { setSelectedDriverId(worker.id); setStep('profile'); }} accessibilityRole="button" accessibilityLabel={`View ${worker.name}'s tractor driver profile`}>
      <View style={styles.avatar}><Text style={styles.avatarText}>{initials(worker.name)}</Text></View>
      <View style={styles.providerCopy}>
        <View style={styles.providerHeading}><Text style={styles.cardTitle}>{worker.name}</Text><Ionicons name="chevron-forward" size={18} color={colors.muted} /></View>
        <Text style={styles.onlineLabel}>{availabilityLabel} · {worker.tractorServiceMode === 'tractor_driver' ? 'TRACTOR + DRIVER' : 'DRIVER ONLY'}</Text>
        <Text style={styles.cardText}>{worker.rating === null ? 'No ratings' : `★ ${worker.rating} · ${worker.reviewCount} jobs`} · {worker.distanceKm === null ? 'Distance unavailable' : `${worker.distanceKm} km away`}</Text>
        <Text style={styles.cardText}>{driverRateLabel(worker)}</Text>
        <Text style={styles.cardText}>{worker.tractorServiceMode === 'tractor_driver'
          ? `${worker.tractorBrand ? `${worker.tractorBrand} ${worker.tractorModel || ''}` : 'Tractor service'}${worker.tractorAttachments?.length ? ` · ${worker.tractorAttachments.join(', ')}` : ''}`
          : 'Driver service · Farmer provides the tractor'}</Text>
      </View>
    </Pressable>)}
    {!!error && <Text style={styles.errorText}>{error}</Text>}
    {!matchingDrivers.length && <View style={styles.infoCard}>
      <View style={styles.emptyIcon}><Ionicons name="wifi-outline" size={28} color={colors.primary} /></View>
      <Text style={styles.cardTitle}>{tractorMode === 'with_tractor' ? 'No tractors available nearby' : 'No drivers available nearby'}</Text>
      <Text style={styles.cardText}>{result?.total ? 'Matches are not free for the full job time.' : 'Try another time or change your search.'}</Text>
      {tractorMode === 'with_tractor' && <Pressable style={styles.secondaryButton} onPress={() => { setTractorMode('driver_only'); void findDrivers('driver_only'); }} disabled={loading} accessibilityRole="button">
        <Text style={styles.secondaryButtonText}>Try driver only</Text><Ionicons name="chevron-forward" size={18} color={colors.primary} />
      </Pressable>}
      <Pressable style={{ alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 9, marginTop: 4, borderRadius: 16, backgroundColor: colors.primarySoft }} onPress={openDetails} accessibilityRole="button">
        <Text style={{ color: colors.primary, fontWeight: '800' }}>Edit job details</Text>
      </Pressable>
    </View>}
    {!!matchingDrivers.length && <PrimaryButton
      label={`Request ${Math.min(matchingDrivers.length, tractorBookingConfig.maxBroadcastDrivers)} nearby ${matchingDrivers.length === 1 ? 'driver' : 'drivers'}`}
      loading={loading}
      onPress={() => reviewRequest(matchingDrivers.slice(0, tractorBookingConfig.maxBroadcastDrivers).map((worker) => worker.id), 'list')}
    />}
  </Screen>;
}

function Screen({ onBack, title, subtitle, progress, footer, children }: { onBack: () => void; title: string; subtitle: string; progress?: number; footer?: ReactNode; children: ReactNode }) {
  const { height, fontScale } = useWindowDimensions();
  const scrollFooter = height < 500 || fontScale >= 1.5;
  return <View style={styles.page}>
    <ScreenContainer key={title}>
      <ScreenHeader onBack={onBack} title={title} subtitle={subtitle} />
      {progress && <ServiceProgress label="BOOK A TRACTOR" step={progress} total={3} />}
      {children}
      {scrollFooter && footer && <View style={styles.inlineFooter}>{footer}</View>}
    </ScreenContainer>
    {!scrollFooter && footer && <View style={styles.stickyFooter}>{footer}</View>}
  </View>;
}
function ModeButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) { return <Pressable style={[styles.modeButton, selected && styles.modeButtonSelected]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }}><Text style={[styles.modeButtonText, selected && styles.modeButtonTextSelected]}>{label}</Text></Pressable>; }
function ChoiceCard({ icon, title, description, selected, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; description: string; selected: boolean; onPress: () => void }) {
  return <SharedChoiceCard title={title} description={description} selected={selected} onPress={onPress}
    icon={<Ionicons name={icon} size={22} color={colors.primary} />} />;
}
function TextInput({ value, onChange, placeholder, keyboardType = 'default', error }: { value: string; onChange: (value: string) => void; placeholder: string; keyboardType?: 'default' | 'number-pad'; error?: string }) { return <View><TextField value={value} onChangeText={onChange} placeholder={placeholder} keyboardType={keyboardType} /><FieldError>{error}</FieldError></View>; }
function DropdownField({ label, value, options, onSelect, open, onToggle, error }: { label: string; value: string; options: Array<{ label: string; value: string }>; onSelect: (value: string) => void; open: boolean; onToggle: () => void; error?: string }) {
  const renderOption = (option: { value: string; label: string }) => {
    const checked = option.value === value || option.label === value;
    return <Pressable key={option.value} style={[styles.dropdownOption, checked && styles.dropdownOptionSelected]}
      onPress={() => onSelect(option.value)} accessibilityRole="radio" accessibilityState={{ checked }}>
      <Text style={styles.dropdownOptionText}>{option.label}</Text>
      {checked && <Ionicons name="checkmark" size={18} color={colors.primary} />}
    </Pressable>;
  };
  return <View style={styles.dropdownWrap}>
    <Text style={styles.dropdownLabel}>{label}</Text>
    <Pressable style={[styles.dropdownButton, Boolean(error) && styles.dropdownError]} onPress={onToggle}
      accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} accessibilityState={{ expanded: open }}>
      <Text style={styles.dropdownValue}>{value}</Text><Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.primary} />
    </Pressable>
    {open && <View style={styles.dropdownOptions}>{options.length > 12
      ? <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={{ maxHeight: 240 }}>{options.map(renderOption)}</ScrollView>
      : options.map(renderOption)}</View>}
    <FieldError>{error}</FieldError>
  </View>;
}
function PrimaryButton({ label, onPress, loading, disabled = false }: { label: string; onPress: () => void; loading?: boolean; disabled?: boolean }) { return <SharedPrimaryButton label={label} onPress={onPress} loading={loading} disabled={disabled} />; }

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: spacing.xl, paddingBottom: 28 },
  backButton: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: spacing.md },
  backText: { color: colors.primary, fontWeight: '800' },
  title: { color: colors.text, fontSize: 30, lineHeight: 37, fontWeight: '800', letterSpacing: -0.6 },
  subtitle: { color: colors.muted, fontSize: 15, lineHeight: 21, marginTop: 5, marginBottom: 18 },
  question: { color: colors.text, fontSize: 22, lineHeight: 28, fontWeight: '800', marginBottom: 16 },
  stepHeading: { color: colors.text, fontSize: 20, lineHeight: 26, fontWeight: '800', marginBottom: 8 },
  accent: { color: colors.primary },
  label: { color: colors.muted, fontSize: 11, fontWeight: '800', letterSpacing: 0.7, marginTop: 16, marginBottom: 8 },
  textInput: { minHeight: 50, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  acresRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 20, padding: 14, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  roundButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 17, borderWidth: 1, borderColor: colors.border },
  roundButtonText: { color: colors.primary, fontSize: 22 },
  acresValue: { minWidth: 90, color: colors.text, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, marginTop: 10, borderRadius: 16, backgroundColor: colors.primarySoft },
  switch: { width: 46, height: 26, justifyContent: 'center', padding: 3, borderRadius: 14, backgroundColor: colors.border },
  switchOn: { backgroundColor: colors.primary },
  switchThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.surface },
  switchThumbOn: { alignSelf: 'flex-end' },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  locationCard: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  locationCopy: { flex: 1 },
  warningCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 12, marginTop: 8, borderRadius: 16, borderWidth: 1, borderColor: '#FDE68A', backgroundColor: colors.warningSoft },
  warningText: { flex: 1, color: colors.warning, fontSize: 12, lineHeight: 18 },
  timingCards: { gap: 10 },
  choiceCard: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 13, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  choiceCardSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  choiceIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: colors.primarySoft },
  choiceIconSelected: { backgroundColor: colors.primary },
  choiceCopy: { flex: 1 },
  choiceTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  choiceTitleSelected: { color: colors.primary },
  choiceDescription: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  choiceRadio: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center', borderRadius: 11, borderWidth: 1.5, borderColor: colors.border },
  choiceRadioSelected: { borderColor: colors.primary },
  choiceRadioDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.primary },
  scheduleFields: { marginTop: 14 },
  radiusPanel: { padding: 14, marginTop: 16, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  radiusHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 },
  radiusHint: { maxWidth: 260, color: colors.muted, fontSize: 12, lineHeight: 17 },
  radiusSelected: { color: colors.primary, fontSize: 14, fontWeight: '800', marginTop: 16 },
  radiusChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  radiusChip: { minWidth: 58, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 19, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceMuted },
  radiusChipSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  radiusChipText: { color: colors.text, fontSize: 12, fontWeight: '800' },
  radiusChipTextSelected: { color: '#FFFFFF' },
  summaryCard: { gap: 10, padding: 14, marginBottom: 6, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.primarySoft, backgroundColor: colors.primarySoft },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  errorText: { color: colors.danger, fontSize: 13, lineHeight: 18, marginTop: 12 },
  hintText: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 8 },
  primaryButton: { minHeight: 56, alignItems: 'center', justifyContent: 'center', marginTop: 24, borderRadius: radii.xl, backgroundColor: colors.primary, ...shadows.card },
  primaryButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  stickyFooter: { paddingHorizontal: spacing.xl, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  inlineFooter: { marginTop: 12, marginBottom: 20 },
  disabled: { opacity: 0.6 },
  modeTabs: { flexDirection: 'row', padding: 4, marginBottom: 14, borderRadius: radii.md, backgroundColor: colors.primarySoft, gap: 4 },
  modeButton: { flex: 1, minHeight: 44, paddingHorizontal: 6, paddingVertical: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  modeButtonSelected: { backgroundColor: colors.surface },
  modeButtonText: { color: colors.muted, fontWeight: '700' },
  modeButtonTextSelected: { color: colors.primary },
  jobSummary: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, padding: 14, marginBottom: 14, borderRadius: 16, backgroundColor: colors.primarySoft },
  summaryCopy: { flexGrow: 1, flexShrink: 1, minWidth: 0 },
  linkText: { color: colors.primary, fontWeight: '800' },
  resultLabel: { color: colors.muted, fontSize: 13, marginBottom: 10 },
  providerCard: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 14, marginBottom: 10, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  avatar: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: colors.surfaceMuted },
  avatarText: { color: colors.text, fontSize: 18, fontWeight: '800' },
  providerCopy: { flex: 1, minWidth: 0 },
  providerHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  onlineLabel: { color: colors.success, fontSize: 10, fontWeight: '800', marginTop: 4 },
  profileCard: { padding: 18, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  profileHeading: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  licenseRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 10 },
  privacyNote: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 16 },
  price: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: 5 },
  infoCard: { padding: 16, marginTop: 12, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  emptyIcon: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: 10, borderRadius: 26, backgroundColor: colors.primarySoft },
  secondaryButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, marginTop: 14, marginBottom: 8, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  secondaryButtonText: { color: colors.text, fontSize: 14, fontWeight: '800' },
  successCard: { alignItems: 'center', padding: 24, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  closedOfferCard: { padding: 20, gap: 8, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  closedOfferIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.warningSoft },
  closedOfferLabel: { color: colors.warning, fontSize: 11, fontWeight: '800', letterSpacing: 0.8, marginTop: 4 },
  closedOfferTitle: { color: colors.text, fontSize: 22, fontWeight: '800' },
  closedOfferMeta: { color: colors.muted, fontSize: 15, lineHeight: 22 },
  closedOfferDivider: { height: 1, backgroundColor: colors.border, marginVertical: 4 },
  closedOfferPriceRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  closedOfferPrice: { color: colors.text, fontSize: 21, fontWeight: '800' },
  closedOfferHint: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 4 },
  sentActions: { gap: 12, marginTop: 20 },
  successTitle: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center', marginTop: 10 },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  cardText: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 3 },
  dropdownWrap: { marginBottom: 10 },
  dropdownLabel: { color: colors.muted, fontSize: 11, fontWeight: '800', letterSpacing: 0.7, marginBottom: 7 },
  dropdownButton: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 15, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  dropdownError: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  dropdownValue: { color: colors.text, fontSize: 14, fontWeight: '700', flex: 1, minWidth: 0 },
  dropdownOptions: { marginTop: 4, overflow: 'hidden', borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  dropdownOption: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 15, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  dropdownOptionSelected: { backgroundColor: colors.primarySoft },
  dropdownOptionText: { color: colors.text, fontSize: 14 },
});

