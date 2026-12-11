import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import {
  cancelRequest,
  createRequest,
  fetchBookings,
  type BookingListItem,
  type LabourRequest,
} from '../api/requests';
import { fetchWorkers, type WorkerProfile, type WorkerSearchResponse } from '../api/workers';
import type { FarmLocation } from '../api/profile';
import { colors } from '../theme';
import { tractorBookingConfig } from '../api/tractor-booking-config';
import TractorDriverSearchMap from './TractorDriverSearchMap';

type Props = {
  farmerId: string;
  farms: FarmLocation[];
  homeLocation: { address: string; latitude: number | null; longitude: number | null };
  onBack: () => void;
  onOpenBookings: () => void;
};

type Step = 'details' | 'list' | 'profile' | 'review' | 'sent';
type TractorMode = 'with_tractor' | 'driver_only' | 'all';
type SentRequestStatus = 'waiting' | 'booked' | 'expired' | 'cancelled';
const WORK_OPTIONS = ['Ploughing', 'Rotavator', 'Harrowing', 'Trailer', 'Sowing', 'Other'];

function dateKey(date: Date): string { return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date); }
function initials(name: string): string { return name.trim().charAt(0).toUpperCase() || '?'; }
function driverRateLabel(worker: WorkerProfile): string {
  return worker.tractorRate && worker.tractorRateType
    ? `Listed rate ₹${worker.tractorRate.toLocaleString('en-IN')} / ${worker.tractorRateType}`
    : 'Rate not listed';
}

export default function TractorJobFlowScreen({ farmerId, farms, homeLocation, onBack, onOpenBookings }: Props) {
  const [step, setStep] = useState<Step>('details');
  const [workType, setWorkType] = useState(WORK_OPTIONS[0]);
  const [customWork, setCustomWork] = useState('');
  const [acres, setAcres] = useState(1);
  const [unknownAcres, setUnknownAcres] = useState(false);
  const [durationHours, setDurationHours] = useState<number>(tractorBookingConfig.durationHours[0]);
  const [offerChoice, setOfferChoice] = useState(String(tractorBookingConfig.offerAmountsInr[2]));
  const [customOfferAmount, setCustomOfferAmount] = useState('');
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const [tractorMode, setTractorMode] = useState<TractorMode>('with_tractor');
  const [result, setResult] = useState<WorkerSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [selectedDriverId, setSelectedDriverId] = useState<string | null>(null);
  const [reviewWorkerIds, setReviewWorkerIds] = useState<string[]>([]);
  const [sentRequest, setSentRequest] = useState<LabourRequest | null>(null);
  const [sentBooking, setSentBooking] = useState<BookingListItem | null>(null);
  const [sentStatus, setSentStatus] = useState<SentRequestStatus>('waiting');
  const [requestCancelling, setRequestCancelling] = useState(false);
  const [clock, setClock] = useState(Date.now());
  const [selectedFarmId, setSelectedFarmId] = useState(farms[0]?.id ?? '');

  useEffect(() => {
    if (!farms.length) {
      setSelectedFarmId('');
      return;
    }
    if (!farms.some((location) => location.id === selectedFarmId)) {
      setSelectedFarmId(farms[0].id);
    }
  }, [farms, selectedFarmId]);

  const farm = farms.find((location) => location.id === selectedFarmId);
  const searchCoordinates = farm
    ? typeof farm.latitude === 'number' && typeof farm.longitude === 'number'
      ? { latitude: farm.latitude, longitude: farm.longitude }
      : null
    : typeof homeLocation.latitude === 'number' && typeof homeLocation.longitude === 'number'
      ? { latitude: homeLocation.latitude, longitude: homeLocation.longitude }
      : null;
  const jobName = workType === 'Other' ? customWork.trim() || 'Tractor work' : workType;
  const offerAmount = offerChoice === 'custom' ? Number(customOfferAmount) : Number(offerChoice);
  const startAt = new Date();
  const requestDate = dateKey(startAt);
  const matchingDrivers = (result?.workers ?? []).filter((worker) => worker.available);
  const selectedDriver = matchingDrivers.find((worker) => worker.id === selectedDriverId) ?? null;

  async function findDrivers(searchMode: TractorMode = tractorMode) {
    if (!searchCoordinates) {
      setError(farm
        ? 'Add a map pin to the selected farm before searching nearby drivers.'
        : 'Add a map location for your home before searching nearby drivers.');
      return;
    }
    if (!jobName || (!unknownAcres && (!Number.isInteger(acres) || acres < 1))) {
      setError('Choose the tractor work and field size to continue.');
      return;
    }
    if (!Number.isInteger(offerAmount) || offerAmount < 1) {
      setError('Enter a valid whole-number offer in rupees.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const next = await fetchWorkers({
        from: requestDate,
        to: requestDate,
        ...(searchCoordinates ? {
          latitude: searchCoordinates.latitude,
          longitude: searchCoordinates.longitude,
          maxDistanceKm: tractorBookingConfig.searchRadiusKm,
        } : {}),
        farmerId,
        serviceType: 'tractor',
        tractorMode: searchMode,
        durationHours,
      });
      setResult(next);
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
    if (!reviewWorkerIds.length) {
      setError('Choose at least one driver before sending the request.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const requestStartAt = new Date();
      const requestEndAt = new Date(requestStartAt.getTime() + durationHours * 60 * 60 * 1000);
      const requestStartDate = dateKey(requestStartAt);
      const requestEndDate = dateKey(requestEndAt);
      const request = await createRequest({
        serviceType: 'tractor',
        title: `${jobName} tractor service`,
        workType: jobName,
        crop: 'Tractor work',
        farmLocationId: farm?.id ?? null,
        area: farm?.address || homeLocation.address || 'Farm location',
        startDate: requestStartDate,
        endDate: requestEndDate,
        peopleNeeded: 1,
        payPerDay: offerAmount,
        startAt: requestStartAt.toISOString(),
        durationHours,
        farmerId,
        workerIds: reviewWorkerIds,
      });
      setSentRequest(request);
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
      await cancelRequest(sentRequest.id, farmerId, 'plans_changed');
      setSentStatus('cancelled');
      setSentBooking(null);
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

  if (step === 'details') return <Screen onBack={onBack} title="Tractor job" subtitle="ట్రాక్టర్ దేనికి కావాలి?">
    <Text style={styles.question}>What do you need the <Text style={styles.accent}>tractor</Text> for?</Text>
    <DropdownField label="TYPE OF WORK" value={workType} options={WORK_OPTIONS.map((value) => ({ label: value, value }))} onSelect={(value) => { setWorkType(value); setOpenDropdown(null); }} open={openDropdown === 'work'} onToggle={() => setOpenDropdown(openDropdown === 'work' ? null : 'work')} />
    {workType === 'Other' && <TextInput value={customWork} onChange={setCustomWork} placeholder="Tell us the tractor work" />}
    <Text style={styles.label}>FIELD SIZE</Text>
    <View style={styles.acresRow}><Pressable style={styles.roundButton} onPress={() => setAcres((value) => Math.max(1, value - 1))}><Text style={styles.roundButtonText}>−</Text></Pressable><Text style={styles.acresValue}>{unknownAcres ? '—' : acres} {unknownAcres ? '' : 'acres'}</Text><Pressable style={styles.roundButton} onPress={() => setAcres((value) => value + 1)}><Text style={styles.roundButtonText}>+</Text></Pressable></View>
    <Pressable style={styles.switchRow} onPress={() => setUnknownAcres((value) => !value)} accessibilityRole="switch" accessibilityState={{ checked: unknownAcres }}><Text style={styles.cardText}>I do not know the acres</Text><View style={[styles.switch, unknownAcres && styles.switchOn]}><View style={[styles.switchThumb, unknownAcres && styles.switchThumbOn]} /></View></Pressable>
    <Text style={styles.label}>HOW LONG?</Text>
    <DropdownField label="WORK DURATION" value={`${durationHours} ${durationHours === 1 ? 'hour' : 'hours'}`} options={tractorBookingConfig.durationHours.map((value) => ({ label: `${value} ${value === 1 ? 'hour' : 'hours'}`, value: String(value) }))} onSelect={(value) => { setDurationHours(Number(value)); setOpenDropdown(null); }} open={openDropdown === 'duration'} onToggle={() => setOpenDropdown(openDropdown === 'duration' ? null : 'duration')} />
    <Text style={styles.label}>START TIME</Text>
    <View style={styles.infoRow}><Ionicons name="time-outline" size={18} color={colors.primary} /><Text style={styles.cardText}>As soon as a driver accepts</Text></View>
    <Text style={styles.label}>YOUR TOTAL OFFER (₹)</Text>
    <DropdownField label="OFFER FOR THE WHOLE JOB" value={offerChoice === 'custom' ? 'Custom amount' : `₹${Number(offerChoice).toLocaleString('en-IN')}`} options={[...tractorBookingConfig.offerAmountsInr.map((value) => ({ label: `₹${value.toLocaleString('en-IN')}`, value: String(value) })), { label: 'Enter a different amount', value: 'custom' }]} onSelect={(value) => { setOfferChoice(value); setOpenDropdown(null); }} open={openDropdown === 'offer'} onToggle={() => setOpenDropdown(openDropdown === 'offer' ? null : 'offer')} />
    {offerChoice === 'custom' && <TextInput value={customOfferAmount} onChange={setCustomOfferAmount} placeholder="Enter your total offer in rupees" keyboardType="number-pad" />}
    <Text style={styles.hintText}>Only nearby drivers who are free for these hours will receive your offer. Preset amounts can be changed in the tractor booking config.</Text>
    {farms.length > 1
      ? <DropdownField
        label="FARM"
        value={farm?.name || farm?.address || 'Choose a farm'}
        options={farms.map((location) => ({ label: location.name || location.address, value: location.id }))}
        onSelect={(value) => { setSelectedFarmId(value); setOpenDropdown(null); }}
        open={openDropdown === 'farm'}
        onToggle={() => setOpenDropdown(openDropdown === 'farm' ? null : 'farm')}
      />
      : <><Text style={styles.label}>FARM</Text><View style={styles.infoRow}><Ionicons name="location-outline" size={18} color={colors.primary} /><Text style={styles.cardText}>{farm?.name || farm?.address || homeLocation.address || 'Farm location not set'}</Text></View></>}
    {farm && !searchCoordinates && <Text style={styles.hintText}>This farm needs a saved map pin before nearby drivers can be searched.</Text>}
    {!!error && <Text style={styles.errorText}>{error}</Text>}
    <PrimaryButton label="Find tractor drivers" onPress={() => { void findDrivers(); }} loading={loading} />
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
      <Text style={styles.cardText}>{jobName} · {durationHours}h · Starting when accepted</Text>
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
      <Text style={styles.cardText}>When · Now · about {durationHours} hours</Text>
      <Text style={styles.cardText}>Farm · {farm?.name || farm?.address || 'Selected farm'}</Text>
      <Text style={styles.cardText}>Offer · ₹{offerAmount.toLocaleString('en-IN')} total</Text>
      <Text style={styles.privacyNote}>The driver sees the general area first. Your exact farm location is shared only after they accept.</Text>
      <Text style={styles.hintText}>{reviewDrivers.length > 1
        ? `Each driver has 60 seconds to respond. If they pass or do not reply, the next nearby driver is asked automatically. ${reviewDrivers.length} drivers are in this request queue.`
        : 'The selected driver has 60 seconds to respond. You can try another driver if they are unavailable.'}</Text>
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
          <Text style={styles.onlineLabel}>ONLINE NOW · {selectedDriver.tractorServiceMode === 'tractor_driver' ? 'TRACTOR + DRIVER' : 'DRIVER ONLY'}</Text>
        </View>
      </View>
      <Text style={styles.cardText}>{selectedDriver.rating === null ? 'No ratings yet' : `★ ${selectedDriver.rating} · ${selectedDriver.reviewCount} jobs`}</Text>
      <Text style={styles.cardText}>{selectedDriver.distanceKm === null ? 'Distance unavailable' : `${selectedDriver.distanceKm} km away · approximate area`}</Text>
      <Text style={styles.cardText}>{driverRateLabel(selectedDriver)}</Text>
      <Text style={styles.cardText}>{selectedDriver.tractorBrand ? `${selectedDriver.tractorBrand} ${selectedDriver.tractorModel || ''}` : 'Driver service'}{selectedDriver.tractorHorsepower ? ` · ${selectedDriver.tractorHorsepower} HP` : ''}</Text>
      {!!selectedDriver.tractorAttachments?.length && <Text style={styles.cardText}>{selectedDriver.tractorAttachments.join(', ')}</Text>}
      <View style={styles.licenseRow}>
        <Ionicons name={selectedDriver.tractorLicenceStatus === 'approved' ? 'shield-checkmark' : 'shield-outline'} size={18} color={selectedDriver.tractorLicenceStatus === 'approved' ? colors.success : colors.muted} />
        <Text style={styles.cardText}>{selectedDriver.tractorLicenceStatus === 'approved' ? 'Licence verified' : 'Licence not verified'}</Text>
      </View>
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

  return <Screen onBack={() => setStep('details')} title="Drivers near you" subtitle={`${jobName} · ${durationHours} ${durationHours === 1 ? 'hour' : 'hours'} · Starting now`}>
    <TractorDriverSearchMap
      farmName={farm?.name || farm?.address || homeLocation.address || 'Farm location'}
      drivers={matchingDrivers}
      onSelectDriver={(driverId) => { setSelectedDriverId(driverId); setStep('profile'); }}
    />
    <View style={styles.modeTabs}><ModeButton label="With tractor" selected={tractorMode === 'with_tractor'} onPress={() => { setTractorMode('with_tractor'); void findDrivers('with_tractor'); }} /><ModeButton label="Driver only" selected={tractorMode === 'driver_only'} onPress={() => { setTractorMode('driver_only'); void findDrivers('driver_only'); }} /></View>
    <View style={styles.jobSummary}>
      <View style={styles.summaryCopy}><Text style={styles.label}>YOUR OFFER</Text><Text style={styles.cardTitle}>{unknownAcres ? 'Field size unknown' : `${acres} acres`} · {durationHours}h</Text><Text style={styles.cardText}>₹{offerAmount.toLocaleString('en-IN')} total</Text></View>
      <Pressable onPress={() => setStep('details')} accessibilityRole="button"><Text style={styles.linkText}>Edit</Text></Pressable>
    </View>
    <Text style={styles.resultLabel}>{matchingDrivers.length} drivers free · {Math.min(matchingDrivers.length, tractorBookingConfig.maxBroadcastDrivers)} will receive the offer</Text>
    {matchingDrivers.map((worker) => <Pressable key={worker.id} style={styles.providerCard} onPress={() => { setSelectedDriverId(worker.id); setStep('profile'); }} accessibilityRole="button" accessibilityLabel={`View ${worker.name}'s tractor driver profile`}>
      <View style={styles.avatar}><Text style={styles.avatarText}>{initials(worker.name)}</Text></View>
      <View style={styles.providerCopy}>
        <View style={styles.providerHeading}><Text style={styles.cardTitle}>{worker.name}</Text><Ionicons name="chevron-forward" size={18} color={colors.muted} /></View>
        <Text style={styles.onlineLabel}>ONLINE NOW · {worker.tractorServiceMode === 'tractor_driver' ? 'TRACTOR + DRIVER' : 'DRIVER ONLY'}</Text>
        <Text style={styles.cardText}>{worker.rating === null ? 'No ratings' : `★ ${worker.rating} · ${worker.reviewCount} jobs`} · {worker.distanceKm === null ? 'Distance unavailable' : `${worker.distanceKm} km away`}</Text>
        <Text style={styles.cardText}>{driverRateLabel(worker)}</Text>
        <Text style={styles.cardText}>{worker.tractorBrand ? `${worker.tractorBrand} ${worker.tractorModel || ''}` : 'Driver service'}{worker.tractorAttachments?.length ? ` · ${worker.tractorAttachments.join(', ')}` : ''}</Text>
      </View>
    </Pressable>)}
    {!!error && <Text style={styles.errorText}>{error}</Text>}
    {!matchingDrivers.length && <View style={styles.infoCard}>
      <View style={styles.emptyIcon}><Ionicons name="wifi-outline" size={28} color={colors.primary} /></View>
      <Text style={styles.cardTitle}>No driver is free nearby</Text>
      <Text style={styles.cardText}>{result?.total ? `${result.total} drivers are online, but none are free for this time.` : 'Try another service type or check again later. Drivers are often online in the morning.'}</Text>
      {tractorMode === 'with_tractor' && <Pressable style={styles.secondaryButton} onPress={() => { setTractorMode('driver_only'); void findDrivers('driver_only'); }} disabled={loading} accessibilityRole="button">
        <Text style={styles.secondaryButtonText}>Try driver only</Text><Ionicons name="chevron-forward" size={18} color={colors.primary} />
      </Pressable>}
      <Pressable style={{ alignSelf: 'flex-start', paddingHorizontal: 14, paddingVertical: 9, marginTop: 4, borderRadius: 16, backgroundColor: colors.primarySoft }} onPress={() => setStep('details')} accessibilityRole="button">
        <Text style={{ color: colors.primary, fontWeight: '800' }}>Edit job details</Text>
      </Pressable>
    </View>}
    {!!matchingDrivers.length && <PrimaryButton label={`Review offer for ${Math.min(matchingDrivers.length, tractorBookingConfig.maxBroadcastDrivers)} drivers`} onPress={() => reviewRequest()} />}
  </Screen>;
}

function Screen({ onBack, title, subtitle, children }: { onBack: () => void; title: string; subtitle: string; children: ReactNode }) { return <View style={styles.page}><ScrollView contentContainerStyle={styles.content}><Pressable style={styles.backButton} onPress={onBack} accessibilityRole="button"><Ionicons name="chevron-back" size={22} color={colors.primary} /><Text style={styles.backText}>Back</Text></Pressable><Text style={styles.title}>{title}</Text><Text style={styles.subtitle}>{subtitle}</Text>{children}</ScrollView></View>; }
function ModeButton({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) { return <Pressable style={[styles.modeButton, selected && styles.modeButtonSelected]} onPress={onPress}><Text style={[styles.modeButtonText, selected && styles.modeButtonTextSelected]}>{label}</Text></Pressable>; }
function TextInput({ value, onChange, placeholder, keyboardType = 'default' }: { value: string; onChange: (value: string) => void; placeholder: string; keyboardType?: 'default' | 'number-pad' }) { return <AppTextInput value={value} onChangeText={onChange} placeholder={placeholder} keyboardType={keyboardType} placeholderTextColor={colors.muted} style={styles.textInput} />; }
function DropdownField({ label, value, options, onSelect, open, onToggle }: { label: string; value: string; options: Array<{ label: string; value: string }>; onSelect: (value: string) => void; open: boolean; onToggle: () => void }) {
  return <View style={styles.dropdownWrap}>
    <Text style={styles.dropdownLabel}>{label}</Text>
    <Pressable style={styles.dropdownButton} onPress={onToggle} accessibilityRole="button" accessibilityState={{ expanded: open }}>
      <Text style={styles.dropdownValue}>{value}</Text><Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.primary} />
    </Pressable>
    {open && <View style={styles.dropdownOptions}>{options.map((option) => <Pressable key={option.value} style={styles.dropdownOption} onPress={() => onSelect(option.value)} accessibilityRole="button"><Text style={styles.dropdownOptionText}>{option.label}</Text></Pressable>)}</View>}
  </View>;
}
function PrimaryButton({ label, onPress, loading, disabled = false }: { label: string; onPress: () => void; loading?: boolean; disabled?: boolean }) { return <Pressable style={[styles.primaryButton, (loading || disabled) && styles.disabled]} onPress={onPress} disabled={loading || disabled}>{loading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>{label}</Text>}</Pressable>; }

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', padding: 20, paddingBottom: 28 },
  backButton: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 14 },
  backText: { color: colors.primary, fontWeight: '800' },
  title: { color: colors.text, fontSize: 29, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 15, lineHeight: 21, marginTop: 5, marginBottom: 18 },
  question: { color: colors.text, fontSize: 22, lineHeight: 28, fontWeight: '800', marginBottom: 16 },
  accent: { color: colors.primary },
  label: { color: colors.muted, fontSize: 11, fontWeight: '800', letterSpacing: 0.7, marginTop: 16, marginBottom: 8 },
  textInput: { minHeight: 50, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  acresRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 20, padding: 14, borderRadius: 18, backgroundColor: colors.surface },
  roundButton: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 17, borderWidth: 1, borderColor: colors.border },
  roundButtonText: { color: colors.primary, fontSize: 22 },
  acresValue: { minWidth: 90, color: colors.text, fontSize: 20, fontWeight: '800', textAlign: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, marginTop: 10, borderRadius: 16, backgroundColor: colors.primarySoft },
  switch: { width: 46, height: 26, justifyContent: 'center', padding: 3, borderRadius: 14, backgroundColor: colors.border },
  switchOn: { backgroundColor: colors.primary },
  switchThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.surface },
  switchThumbOn: { alignSelf: 'flex-end' },
  infoRow: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 14, borderRadius: 16, backgroundColor: colors.surface },
  errorText: { color: colors.danger, fontSize: 13, lineHeight: 18, marginTop: 12 },
  hintText: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 8 },
  primaryButton: { minHeight: 56, alignItems: 'center', justifyContent: 'center', marginTop: 24, borderRadius: 28, backgroundColor: colors.primary },
  primaryButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  disabled: { opacity: 0.6 },
  modeTabs: { flexDirection: 'row', padding: 4, marginBottom: 14, borderRadius: 16, backgroundColor: colors.primarySoft, gap: 4 },
  modeButton: { flex: 1, minHeight: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 12 },
  modeButtonSelected: { backgroundColor: colors.surface },
  modeButtonText: { color: colors.muted, fontWeight: '700' },
  modeButtonTextSelected: { color: colors.primary },
  jobSummary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 14, marginBottom: 14, borderRadius: 16, backgroundColor: colors.primarySoft },
  summaryCopy: { flex: 1 },
  linkText: { color: colors.primary, fontWeight: '800' },
  resultLabel: { color: colors.muted, fontSize: 13, marginBottom: 10 },
  providerCard: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 14, marginBottom: 10, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  avatar: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: colors.surfaceMuted },
  avatarText: { color: colors.text, fontSize: 18, fontWeight: '800' },
  providerCopy: { flex: 1 },
  providerHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  onlineLabel: { color: colors.success, fontSize: 10, fontWeight: '800', marginTop: 4 },
  profileCard: { padding: 18, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  profileHeading: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  licenseRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 10 },
  privacyNote: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 16 },
  price: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: 5 },
  infoCard: { padding: 16, marginTop: 12, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  emptyIcon: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginBottom: 10, borderRadius: 26, backgroundColor: colors.primarySoft },
  secondaryButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 14, marginTop: 14, marginBottom: 8, borderRadius: 16, borderWidth: 1, borderColor: colors.border },
  secondaryButtonText: { color: colors.text, fontSize: 14, fontWeight: '800' },
  successCard: { alignItems: 'center', padding: 24, borderRadius: 20, backgroundColor: colors.surface },
  successTitle: { color: colors.text, fontSize: 18, fontWeight: '800', textAlign: 'center', marginTop: 10 },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  cardText: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 3 },
  dropdownWrap: { marginBottom: 10 },
  dropdownLabel: { color: colors.muted, fontSize: 11, fontWeight: '800', letterSpacing: 0.7, marginBottom: 7 },
  dropdownButton: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 15, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  dropdownValue: { color: colors.text, fontSize: 14, fontWeight: '700' },
  dropdownOptions: { marginTop: 4, overflow: 'hidden', borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  dropdownOption: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 15, borderBottomWidth: 1, borderBottomColor: colors.border },
  dropdownOptionText: { color: colors.text, fontSize: 14 },
});

