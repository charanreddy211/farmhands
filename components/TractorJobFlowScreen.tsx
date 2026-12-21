import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { BackHandler, Platform, StyleSheet, View } from 'react-native';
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
import { fetchWorkers, type WorkerProfile, type WorkerSearchResponse } from '../api/workers';
import type { FarmLocation } from '../api/profile';
import { colors, radii, shadows, spacing } from '../theme';
import { tractorBookingConfig } from '../api/tractor-booking-config';
import TractorDriverSearchMap from './TractorDriverSearchMap';
import { FieldError, MotionPressable, PrimaryButton as SharedPrimaryButton, ScreenContainer, ScreenHeader, TextField } from './ui';

const Pressable = MotionPressable;

type Props = {
  farmerId: string;
  farms: FarmLocation[];
  homeLocation: { address: string; latitude: number | null; longitude: number | null };
  initialWorkerId?: string | null;
  initialScheduledDate?: string | null;
  initialTractorMode?: 'with_tractor' | 'driver_only';
  initialDurationHours?: number;
  initialFarmId?: string | null;
  initialSearchLocation?: { address: string; latitude: number; longitude: number } | null;
  onBack: () => void;
  onOpenBookings: () => void;
};

type Step = 'details' | 'list' | 'profile' | 'review' | 'sent';
type DetailStep = 'start' | 'job' | 'offer';
type TractorMode = 'with_tractor' | 'driver_only' | 'all';
type BookingTiming = 'now' | 'later';
type SentRequestStatus = 'waiting' | 'booked' | 'expired' | 'cancelled';
const WORK_OPTIONS = ['Ploughing', 'Rotavator', 'Harrowing', 'Trailer', 'Sowing', 'Other'];
const TRACTOR_SEARCH_DISTANCE_RANGES = [3, 5, 7, 10, 15, 20] as const;

function dateKey(date: Date): string { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date); }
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
  homeLocation,
  initialWorkerId = null,
  initialScheduledDate = null,
  initialTractorMode = 'with_tractor',
  initialDurationHours,
  initialFarmId,
  initialSearchLocation = null,
  onBack,
  onOpenBookings,
}: Props) {
  const today = dateKey(new Date());
  const firstScheduledDate = initialScheduledDate && initialScheduledDate >= today
    ? initialScheduledDate
    : addFarmDays(today, 1);
  const startsLater = firstScheduledDate > today;
  const defaultFarmId = initialFarmId === undefined ? farms[0]?.id ?? '' : initialFarmId ?? '';
  const [step, setStep] = useState<Step>('details');
  const [detailStep, setDetailStep] = useState<DetailStep>('start');
  const [workType, setWorkType] = useState(WORK_OPTIONS[0]);
  const [customWork, setCustomWork] = useState('');
  const [acres, setAcres] = useState(1);
  const [unknownAcres, setUnknownAcres] = useState(false);
  const [durationHours, setDurationHours] = useState<number>(initialDurationHours ?? tractorBookingConfig.durationHours[0]);
  const [bookingTiming, setBookingTiming] = useState<BookingTiming>(startsLater ? 'later' : 'now');
  const [scheduledDate, setScheduledDate] = useState(firstScheduledDate);
  const [scheduledTime, setScheduledTime] = useState<string>(tractorBookingConfig.startTimes[1]);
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
  const [sentRequest, setSentRequest] = useState<LabourRequest | null>(null);
  const [sentBooking, setSentBooking] = useState<BookingListItem | null>(null);
  const [sentStatus, setSentStatus] = useState<SentRequestStatus>('waiting');
  const [requestCancelling, setRequestCancelling] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const [selectedFarmId, setSelectedFarmId] = useState(defaultFarmId);
  const [searchRadiusKm, setSearchRadiusKm] = useState<typeof TRACTOR_SEARCH_DISTANCE_RANGES[number]>(tractorBookingConfig.searchRadiusKm);

  useEffect(() => {
    if (!farms.length) {
      setSelectedFarmId('');
      return;
    }
    if (selectedFarmId === '' && initialFarmId === null) return;
    if (!farms.some((location) => location.id === selectedFarmId)) {
      setSelectedFarmId(farms[0].id);
    }
  }, [farms, initialFarmId, selectedFarmId]);

  const farm = farms.find((location) => location.id === selectedFarmId);
  const searchCoordinates = farm
    ? typeof farm.latitude === 'number' && typeof farm.longitude === 'number'
      ? { latitude: farm.latitude, longitude: farm.longitude }
      : null
    : initialSearchLocation
      ? { latitude: initialSearchLocation.latitude, longitude: initialSearchLocation.longitude }
      : typeof homeLocation.latitude === 'number' && typeof homeLocation.longitude === 'number'
        ? { latitude: homeLocation.latitude, longitude: homeLocation.longitude }
      : null;
  const searchLocationLabel = farm?.address || initialSearchLocation?.address || homeLocation.address || 'Farm location';
  const scheduledDateOptions = Array.from({ length: tractorBookingConfig.scheduleDays }, (_, index) => {
    const value = addFarmDays(today, index);
    return { label: scheduleDateLabel(value), value };
  });
  if (!scheduledDateOptions.some((option) => option.value === scheduledDate)) {
    scheduledDateOptions.push({ label: scheduleDateLabel(scheduledDate), value: scheduledDate });
  }
  const jobName = workType === 'Other' ? customWork.trim() || 'Tractor work' : workType;
  const offerAmount = offerChoice === 'custom' ? Number(customOfferAmount) : Number(offerChoice);
  const startAt = bookingTiming === 'now' ? new Date() : farmDateTime(scheduledDate, scheduledTime);
  const requestDate = dateKey(startAt);
  const startLabel = bookingTiming === 'now'
    ? 'As soon as a driver accepts'
    : `${scheduleDateLabel(scheduledDate)} at ${scheduledTime}`;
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

  async function findDrivers(searchMode: TractorMode = tractorMode) {
    const nextErrors: Record<string, string> = {};
    if (!searchCoordinates) {
      nextErrors.farm = farm ? 'Add a map pin to this farm before searching.' : 'Add a map location for this search before searching.';
    }
    if (!jobName) nextErrors.work = 'Choose the tractor work.';
    if (workType === 'Other' && !customWork.trim()) nextErrors.work = 'Tell us what tractor work is needed.';
    if (!unknownAcres && (!Number.isInteger(acres) || acres < 1)) nextErrors.acres = 'Enter the field size or choose “I do not know the acres”.';
    if (!Number.isInteger(offerAmount) || offerAmount < 1) nextErrors.offer = 'Enter a whole-number offer in rupees.';
    if (bookingTiming === 'later' && startAt.getTime() < Date.now() + 10 * 60 * 1000) {
      setError('Choose a future start time at least 10 minutes from now.');
      setFieldErrors(nextErrors);
      return;
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setError('Fix the highlighted fields to continue.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const idempotencyKey = submitIdempotencyKey.current
        ?? (submitIdempotencyKey.current = createIdempotencyKey('request-create'));
      const next = await fetchWorkers({
        from: requestDate,
        to: requestDate,
        ...(searchCoordinates ? {
          latitude: searchCoordinates.latitude,
          longitude: searchCoordinates.longitude,
          maxDistanceKm: searchRadiusKm,
        } : {}),
        farmerId,
        serviceType: 'tractor',
        tractorMode: searchMode,
        durationHours,
          startAt: startAt.toISOString(),
      });
      setResult(next);
      if (initialWorkerId && next.workers.some((worker) => worker.id === initialWorkerId && worker.available)) {
        setSelectedDriverId(initialWorkerId);
      } else if (initialWorkerId) {
        setSelectedDriverId(null);
      }
      setStep('list');
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : 'Could not find tractor drivers. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  function reviewRequest(targetWorkerIds = matchingDrivers.slice(0, tractorBookingConfig.maxBroadcastDrivers).map((worker) => worker.id)) {
    const workerIds = targetWorkerIds;
    if (!workerIds.length) {
      setError('No online tractor drivers were found nearby. Try again later.');
      return;
    }
    setReviewWorkerIds(workerIds);
    setError('');
    setStep('review');
  }

  async function submitRequest() {
    if (tractorMode === 'all') { setError('Choose With tractor or Driver only first.'); return; }
    const requestServiceMode = tractorMode === 'driver_only' ? 'driver_only' : 'tractor_driver';
    if (!reviewWorkerIds.length) {
      setError('Choose at least one driver before sending the request.');
      return;
    }
    setLoading(true);
    setError('');
    try {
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
        farmLocationId: farm?.id ?? null,
        area: searchLocationLabel,
        startDate: requestStartDate,
        endDate: requestEndDate,
        peopleNeeded: 1,
        payPerDay: offerAmount,
        startAt: requestStartAt.toISOString(),
        durationHours,
        farmerId,
        workerIds: reviewWorkerIds,
      }, idempotencyKey);
      setSentRequest(request);
      submitIdempotencyKey.current = null;
      setSentBooking(null);
      setSentStatus('waiting');
      setStep('sent');
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Could not send the request. Please try again.');
    } finally {
      setLoading(false);
    }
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
        } else if (active && Date.parse(sentRequest.expiresAt) <= Date.now()) {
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

  useEffect(() => {
    if (step !== 'sent') return undefined;
    const interval = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [step]);

  const sentExpiresAt = sentBooking?.expiresAt ?? sentRequest?.expiresAt ?? '';
  const secondsRemaining = sentExpiresAt
    ? Math.max(0, Math.ceil((Date.parse(sentExpiresAt) - clock) / 1000))
    : 0;
  const countdownLabel = `${Math.floor(secondsRemaining / 60)}:${String(secondsRemaining % 60).padStart(2, '0')}`;
  const reviewDrivers = reviewWorkerIds
    .map((workerId) => matchingDrivers.find((worker) => worker.id === workerId))
    .filter((worker): worker is WorkerProfile => Boolean(worker));
  const firstReviewDriver = reviewDrivers[0] ?? null;

  const detailStepNumber = detailStep === 'start' ? 1 : detailStep === 'job' ? 2 : 3;
  const detailStepTitle = detailStep === 'start' ? 'Where and when?' : detailStep === 'job' ? 'What work is needed?' : 'Set your offer';

  function handleDetailsBack() {
    if (detailStep === 'offer') {
      setDetailStep('job');
      setError('');
      return;
    }
    if (detailStep === 'job') {
      setDetailStep('start');
      setError('');
      return;
    }
    onBack();
  }

  function openDetails() {
    setDetailStep('start');
    setError('');
    setStep('details');
  }

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (openDropdown) {
        setOpenDropdown(null);
      } else if (step === 'details') {
        handleDetailsBack();
      } else if (step === 'profile') {
        setStep('list');
      } else if (step === 'review') {
        setStep(selectedDriverId ? 'profile' : 'list');
      } else if (step === 'sent') {
        onBack();
      } else {
        openDetails();
      }
      return true;
    });
    return () => subscription.remove();
  }, [detailStep, onBack, openDropdown, selectedDriverId, step]);

  if (step === 'details') return <Screen onBack={handleDetailsBack} title="Book a tractor" subtitle="A few quick choices, then we’ll show available services." progress={detailStepNumber} footer={
    <PrimaryButton
      label={detailStep === 'start' ? 'Continue to job details' : detailStep === 'job' ? 'Continue to offer' : 'Find available services'}
      onPress={() => {
        setError('');
        if (detailStep === 'start') setDetailStep('job');
        else if (detailStep === 'job') setDetailStep('offer');
        else if (offerChoice === 'custom' && (!Number.isInteger(Number(customOfferAmount)) || Number(customOfferAmount) < 1)) {
          setFieldErrors({ offer: 'Enter a whole-number offer in rupees.' });
          setError('Fix the highlighted field to continue.');
        } else void findDrivers();
      }}
      loading={detailStep === 'offer' && loading}
    />
  }>
    <Text style={styles.stepHeading}>{detailStepTitle}</Text>
    {detailStep === 'start' && <>
      <Text style={styles.question}>Choose the farm and time for your tractor work.</Text>
      {farms.length > 1
        ? <DropdownField
          label="YOUR FARM"
          value={farm?.name || farm?.address || searchLocationLabel}
          options={[{ label: 'Home location', value: '' }, ...farms.map((location) => ({ label: location.name || location.address, value: location.id }))]}
          onSelect={(value) => { setSelectedFarmId(value); setOpenDropdown(null); }}
          open={openDropdown === 'farm'}
          onToggle={() => setOpenDropdown(openDropdown === 'farm' ? null : 'farm')}
          error={fieldErrors.farm}
        />
        : <><Text style={styles.label}>YOUR FARM</Text><View style={styles.locationCard}><Ionicons name="location-outline" size={20} color={colors.primary} /><View style={styles.locationCopy}><Text style={styles.cardTitle}>{farm?.name || 'Farm location'}</Text><Text style={styles.cardText}>{searchLocationLabel || 'Farm location not set'}</Text></View></View><FieldError>{fieldErrors.farm}</FieldError></>}
      {!searchCoordinates && <View style={styles.warningCard}><Ionicons name="warning-outline" size={19} color={colors.warning} /><Text style={styles.warningText}>Choose a location with a saved map pin before we can find nearby tractor services.</Text></View>}
      <Text style={styles.label}>WHEN DO YOU NEED IT?</Text>
      <View style={styles.timingCards}>
        <ChoiceCard icon="flash-outline" title="Now" description="Start as soon as a driver accepts" selected={bookingTiming === 'now'} onPress={() => setBookingTiming('now')} />
        <ChoiceCard icon="calendar-outline" title="Schedule later" description="Choose a future date and time" selected={bookingTiming === 'later'} onPress={() => setBookingTiming('later')} />
      </View>
      {bookingTiming === 'later' && <View style={styles.scheduleFields}>
        <DropdownField label="DATE" value={scheduleDateLabel(scheduledDate)} options={scheduledDateOptions} onSelect={(value) => { setScheduledDate(value); setOpenDropdown(null); }} open={openDropdown === 'schedule-date'} onToggle={() => setOpenDropdown(openDropdown === 'schedule-date' ? null : 'schedule-date')} />
        <DropdownField label="START TIME" value={scheduledTime} options={tractorBookingConfig.startTimes.map((value) => ({ label: value, value }))} onSelect={(value) => { setScheduledTime(value); setOpenDropdown(null); }} open={openDropdown === 'schedule-time'} onToggle={() => setOpenDropdown(openDropdown === 'schedule-time' ? null : 'schedule-time')} />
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
              accessibilityRole="button"
              accessibilityState={{ selected: searchRadiusKm === range }}
              accessibilityLabel={`${range} kilometres search radius`}
            >
              <Text style={[styles.radiusChipText, searchRadiusKm === range && styles.radiusChipTextSelected]}>{range} km</Text>
            </Pressable>
          ))}
        </View>
      </View>
    </>}
    {detailStep === 'job' && <>
      <Text style={styles.question}>What work should the tractor do?</Text>
      <DropdownField label="TYPE OF WORK" value={workType} options={WORK_OPTIONS.map((value) => ({ label: value, value }))} onSelect={(value) => { setWorkType(value); setFieldErrors((current) => ({ ...current, work: undefined })); setOpenDropdown(null); }} open={openDropdown === 'work'} onToggle={() => setOpenDropdown(openDropdown === 'work' ? null : 'work')} error={fieldErrors.work} />
      {workType === 'Other' && <TextInput value={customWork} onChange={(value) => { setCustomWork(value); setFieldErrors((current) => ({ ...current, work: undefined })); }} placeholder="Tell us the tractor work" error={fieldErrors.work} />}
      <Text style={styles.label}>FIELD SIZE</Text>
      <View style={styles.acresRow}><Pressable style={styles.roundButton} onPress={() => { setAcres((value) => Math.max(1, value - 1)); setFieldErrors((current) => ({ ...current, acres: undefined })); }} accessibilityLabel="Reduce acres"><Text style={styles.roundButtonText}>−</Text></Pressable><Text style={styles.acresValue}>{unknownAcres ? '—' : acres} {unknownAcres ? '' : 'acres'}</Text><Pressable style={styles.roundButton} onPress={() => { setAcres((value) => value + 1); setFieldErrors((current) => ({ ...current, acres: undefined })); }} accessibilityLabel="Increase acres"><Text style={styles.roundButtonText}>+</Text></Pressable></View>
      <Pressable style={styles.switchRow} onPress={() => setUnknownAcres((value) => !value)} accessibilityRole="switch" accessibilityState={{ checked: unknownAcres }}><Text style={styles.cardText}>I do not know the acres</Text><View style={[styles.switch, unknownAcres && styles.switchOn]}><View style={[styles.switchThumb, unknownAcres && styles.switchThumbOn]} /></View></Pressable>
      <FieldError>{fieldErrors.acres}</FieldError>
      <Text style={styles.label}>HOW LONG?</Text>
      <DropdownField label="WORK DURATION" value={`${durationHours} ${durationHours === 1 ? 'hour' : 'hours'}`} options={tractorBookingConfig.durationHours.map((value) => ({ label: `${value} ${value === 1 ? 'hour' : 'hours'}`, value: String(value) }))} onSelect={(value) => { setDurationHours(Number(value)); setOpenDropdown(null); }} open={openDropdown === 'duration'} onToggle={() => setOpenDropdown(openDropdown === 'duration' ? null : 'duration')} />
    </>}
    {detailStep === 'offer' && <>
      <Text style={styles.question}>What is your total offer for this job?</Text>
      <View style={styles.summaryCard}>
        <View style={styles.summaryRow}><Ionicons name="location-outline" size={18} color={colors.primary} /><Text style={styles.cardText}>{searchLocationLabel}</Text></View>
        <View style={styles.summaryRow}><Ionicons name="construct-outline" size={18} color={colors.primary} /><Text style={styles.cardText}>{jobName} · {durationHours} {durationHours === 1 ? 'hour' : 'hours'}</Text></View>
        <View style={styles.summaryRow}><Ionicons name={bookingTiming === 'now' ? 'flash-outline' : 'calendar-outline'} size={18} color={colors.primary} /><Text style={styles.cardText}>{startLabel}</Text></View>
      </View>
      <DropdownField label="TOTAL OFFER FOR THE WHOLE JOB" value={offerChoice === 'custom' ? 'Custom amount' : `₹${Number(offerChoice).toLocaleString('en-IN')}`} options={[...tractorBookingConfig.offerAmountsInr.map((value) => ({ label: `₹${value.toLocaleString('en-IN')}`, value: String(value) })), { label: 'Enter a different amount', value: 'custom' }]} onSelect={(value) => { setOfferChoice(value); setFieldErrors((current) => ({ ...current, offer: undefined })); setOpenDropdown(null); }} open={openDropdown === 'offer'} onToggle={() => setOpenDropdown(openDropdown === 'offer' ? null : 'offer')} error={fieldErrors.offer} />
      {offerChoice === 'custom' && <TextInput value={customOfferAmount} onChange={(value) => { setCustomOfferAmount(value); setFieldErrors((current) => ({ ...current, offer: undefined })); }} placeholder="Enter total offer in rupees" keyboardType="number-pad" error={fieldErrors.offer} />}
      <Text style={styles.hintText}>Only nearby drivers who are free for these hours will receive your offer. Your exact farm location is shared only after a driver accepts.</Text>
    </>}
    {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
  </Screen>;

  if (step === 'sent') return <Screen onBack={onBack} title={sentStatus === 'booked' ? 'Driver booked' : sentStatus === 'expired' ? 'No driver accepted' : sentStatus === 'cancelled' ? 'Request cancelled' : 'Asking the driver'} subtitle={sentStatus === 'waiting' ? reviewWorkerIds.length > 1 ? 'The next nearby driver is asked if this driver does not reply.' : 'Waiting for the selected driver to reply.' : 'You can review the latest booking details any time.'}>
    <View style={styles.successCard}>
      <Ionicons name={sentStatus === 'booked' ? 'checkmark-circle' : sentStatus === 'waiting' ? 'time-outline' : 'close-circle'} size={44} color={sentStatus === 'booked' ? colors.success : sentStatus === 'waiting' ? colors.primary : colors.muted} />
      <Text style={styles.successTitle}>{sentStatus === 'booked'
        ? `${sentBooking?.worker?.name || 'A driver'} accepted your offer`
        : sentStatus === 'expired'
          ? 'No nearby driver accepted this offer'
          : sentStatus === 'cancelled'
            ? 'The tractor request was cancelled'
            : `Waiting for ${sentBooking?.worker?.name || firstReviewDriver?.name || 'a driver'}`}</Text>
      <Text style={styles.cardText}>{jobName} · {durationHours}h · {startLabel}</Text>
      <Text style={styles.price}>₹{offerAmount.toLocaleString('en-IN')} total</Text>
      {sentStatus === 'waiting' && <Text style={styles.cardText}>Reply window · {countdownLabel}.{reviewWorkerIds.length > 1 ? ' The next nearest driver will be asked automatically.' : ''}</Text>}
      {sentStatus === 'booked' && <Text style={styles.cardText}>Your farm location is shared with the driver for this booking.</Text>}
      {sentStatus === 'expired' && <Text style={styles.cardText}>No driver accepted before the reply windows ended. You can try another search.</Text>}
      {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
    </View>
    {sentStatus === 'waiting' && <PrimaryButton label={requestCancelling ? 'Cancelling…' : 'Cancel request'} onPress={() => { void cancelPendingRequest(); }} loading={requestCancelling} />}
    {sentStatus === 'expired' && <PrimaryButton label="Find drivers again" onPress={() => setStep('list')} />}
    {sentStatus !== 'waiting' && <PrimaryButton label="View bookings" onPress={onOpenBookings} />}
  </Screen>;

  if (step === 'review') return <Screen onBack={() => setStep(selectedDriver ? 'profile' : 'list')} title="Review request" subtitle="Check the work, timing, and total offer before sending.">
    <View style={styles.profileCard}>
      <View style={styles.profileHeading}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{firstReviewDriver ? initials(firstReviewDriver.name) : 'T'}</Text></View>
        <View style={styles.providerCopy}>
          <Text style={styles.cardTitle}>{firstReviewDriver ? firstReviewDriver.name : `${reviewDrivers.length} nearby drivers`}</Text>
          <Text style={styles.onlineLabel}>{reviewDrivers.length > 1 ? 'ONE DRIVER AT A TIME' : 'TRACTOR REQUEST'}</Text>
        </View>
      </View>
      <Text style={styles.cardText}>Work · {jobName}</Text>
      <Text style={styles.cardText}>Service · {tractorMode === 'driver_only' ? 'Driver only' : tractorMode === 'with_tractor' ? 'Tractor + driver' : 'Choose a service'}</Text>
      <Text style={styles.cardText}>When · {startLabel} · {durationHours} hours</Text>
      <Text style={styles.cardText}>Farm · {searchLocationLabel}</Text>
      <Text style={styles.cardText}>Offer · ₹{offerAmount.toLocaleString('en-IN')} total</Text>
      <Text style={styles.privacyNote}>The driver sees the general area first. Your exact farm location is shared only after they accept.</Text>
      <Text style={styles.hintText}>{reviewDrivers.length > 1
        ? `Each driver has a limited time to respond. If they pass or do not reply, the next nearby driver is asked automatically. ${reviewDrivers.length} drivers are in this request queue.`
        : 'The selected driver has a limited time to respond. You can try another driver if they are unavailable.'}</Text>
    </View>
    {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
    <PrimaryButton label={loading ? 'Sending…' : `Request ${firstReviewDriver?.name || 'tractor driver'} now`} onPress={() => { void submitRequest(); }} loading={loading} />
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
    {!!error && <Text style={styles.errorText}>{error}</Text>}
    <PrimaryButton
      label="Review request"
      onPress={() => reviewRequest([
        selectedDriver.id,
        ...matchingDrivers.filter((worker) => worker.id !== selectedDriver.id).map((worker) => worker.id),
      ].slice(0, tractorBookingConfig.maxBroadcastDrivers))}
    />
  </Screen>;

  return <Screen onBack={openDetails} title={tractorMode === 'with_tractor' ? 'Tractors near you' : 'Drivers near you'} subtitle={`${jobName} · ${durationHours} ${durationHours === 1 ? 'hour' : 'hours'} · ${startLabel}`}>
    <TractorDriverSearchMap
      farmName={searchLocationLabel}
      drivers={matchingDrivers}
      onSelectDriver={(driverId) => { setSelectedDriverId(driverId); setStep('profile'); }}
    />
    <View style={styles.modeTabs}><ModeButton label="With tractor" selected={tractorMode === 'with_tractor'} onPress={() => { setTractorMode('with_tractor'); void findDrivers('with_tractor'); }} /><ModeButton label="Driver only" selected={tractorMode === 'driver_only'} onPress={() => { setTractorMode('driver_only'); void findDrivers('driver_only'); }} /></View>
    <View style={styles.jobSummary}>
      <View style={styles.summaryCopy}><Text style={styles.label}>YOUR OFFER</Text><Text style={styles.cardTitle}>{unknownAcres ? 'Field size unknown' : `${acres} acres`} · {durationHours}h</Text><Text style={styles.cardText}>₹{offerAmount.toLocaleString('en-IN')} total</Text></View>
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
    {!!matchingDrivers.length && <PrimaryButton label={`Review offer for ${Math.min(matchingDrivers.length, tractorBookingConfig.maxBroadcastDrivers)} drivers`} onPress={() => reviewRequest()} />}
  </Screen>;
}

function Screen({ onBack, title, subtitle, progress, footer, children }: { onBack: () => void; title: string; subtitle: string; progress?: number; footer?: ReactNode; children: ReactNode }) {
  return <View style={styles.page}>
    <ScreenContainer>
      <ScreenHeader onBack={onBack} title={title} subtitle={subtitle} />
      {progress && <View style={styles.progressBlock} accessibilityLabel={`Step ${progress} of 3`}><View style={styles.progressHeader}><Text style={styles.progressLabel}>BOOK A TRACTOR</Text><Text style={styles.progressCount}>Step {progress} of 3</Text></View><View style={styles.progressTrack}>{[1, 2, 3].map((value) => <View key={value} style={[styles.progressSegment, value <= progress && styles.progressSegmentActive]} />)}</View></View>}
      {children}
    </ScreenContainer>
    {footer && <View style={styles.stickyFooter}>{footer}</View>}
  </View>;
}
function ModeButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) { return <Pressable style={[styles.modeButton, selected && styles.modeButtonSelected]} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }}><Text style={[styles.modeButtonText, selected && styles.modeButtonTextSelected]}>{label}</Text></Pressable>; }
function ChoiceCard({ icon, title, description, selected, onPress }: { icon: keyof typeof Ionicons.glyphMap; title: string; description: string; selected: boolean; onPress: () => void }) {
  return <Pressable style={[styles.choiceCard, selected && styles.choiceCardSelected]} onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }}>
    <View style={[styles.choiceIcon, selected && styles.choiceIconSelected]}><Ionicons name={icon} size={20} color={selected ? '#FFFFFF' : colors.primary} /></View>
    <View style={styles.choiceCopy}><Text style={[styles.choiceTitle, selected && styles.choiceTitleSelected]}>{title}</Text><Text style={styles.choiceDescription}>{description}</Text></View>
    <View style={[styles.choiceRadio, selected && styles.choiceRadioSelected]}>{selected && <View style={styles.choiceRadioDot} />}</View>
  </Pressable>;
}
function TextInput({ value, onChange, placeholder, keyboardType = 'default', error }: { value: string; onChange: (value: string) => void; placeholder: string; keyboardType?: 'default' | 'number-pad'; error?: string }) { return <View><TextField value={value} onChangeText={onChange} placeholder={placeholder} keyboardType={keyboardType} /><FieldError>{error}</FieldError></View>; }
function DropdownField({ label, value, options, onSelect, open, onToggle, error }: { label: string; value: string; options: Array<{ label: string; value: string }>; onSelect: (value: string) => void; open: boolean; onToggle: () => void; error?: string }) {
  return <View style={styles.dropdownWrap}>
    <Text style={styles.dropdownLabel}>{label}</Text>
    <Pressable style={[styles.dropdownButton, Boolean(error) && styles.dropdownError]} onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}>
      <Text style={styles.dropdownValue}>{value}</Text><Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.primary} />
    </Pressable>
    {open && <View style={styles.dropdownOptions}>{options.map((option) => <Pressable key={option.value} style={styles.dropdownOption} onPress={() => onSelect(option.value)} accessibilityRole="button"><Text style={styles.dropdownOptionText}>{option.label}</Text></Pressable>)}</View>}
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
  progressBlock: { padding: spacing.md, marginBottom: 18, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  progressHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  progressLabel: { color: colors.primary, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  progressCount: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  progressTrack: { flexDirection: 'row', gap: 5 },
  progressSegment: { flex: 1, height: 5, borderRadius: 3, backgroundColor: colors.border },
  progressSegmentActive: { backgroundColor: colors.primary },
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
  radiusHeading: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  radiusHint: { maxWidth: 260, color: colors.muted, fontSize: 12, lineHeight: 17 },
  radiusSelected: { color: colors.primary, fontSize: 14, fontWeight: '800', marginTop: 16 },
  radiusChips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  radiusChip: { minWidth: 58, minHeight: 38, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 19, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceMuted },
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
  disabled: { opacity: 0.6 },
  modeTabs: { flexDirection: 'row', padding: 4, marginBottom: 14, borderRadius: radii.md, backgroundColor: colors.primarySoft, gap: 4 },
  modeButton: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  modeButtonSelected: { backgroundColor: colors.surface },
  modeButtonText: { color: colors.muted, fontWeight: '700' },
  modeButtonTextSelected: { color: colors.primary },
  jobSummary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, marginBottom: 14, borderRadius: 16, backgroundColor: colors.primarySoft },
  summaryCopy: { flex: 1 },
  linkText: { color: colors.primary, fontWeight: '800' },
  resultLabel: { color: colors.muted, fontSize: 13, marginBottom: 10 },
  providerCard: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 14, marginBottom: 10, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  avatar: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: colors.surfaceMuted },
  avatarText: { color: colors.text, fontSize: 18, fontWeight: '800' },
  providerCopy: { flex: 1 },
  providerHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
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
  successTitle: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center', marginTop: 10 },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  cardText: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 3 },
  dropdownWrap: { marginBottom: 10 },
  dropdownLabel: { color: colors.muted, fontSize: 11, fontWeight: '800', letterSpacing: 0.7, marginBottom: 7 },
  dropdownButton: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 15, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  dropdownError: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  dropdownValue: { color: colors.text, fontSize: 14, fontWeight: '700' },
  dropdownOptions: { marginTop: 4, overflow: 'hidden', borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  dropdownOption: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 15, borderBottomWidth: 1, borderBottomColor: colors.border },
  dropdownOptionText: { color: colors.text, fontSize: 14 },
});

