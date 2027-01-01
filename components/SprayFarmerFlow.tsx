import { useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import SprayOperatorList from './SprayOperatorList';
import { EmptyState, FormField, InlineNotice, MotionPressable, PrimaryButton, ScreenContainer, ScreenHeader, SecondaryButton, StatusBadge } from './ui';
import { addSprayDays, SprayBookingBadge, SprayCard, SprayHeading, SprayIcon, SprayMuted, SprayRequestExpiry, SprayRow, sprayDateLabel, sprayMoney, sprayTimeLabel, sprayToday, useSprayForeground } from './SprayUI';
import { createSprayBooking, fetchSprayOperator, fetchSpraySlots, type SprayBooking, type SprayBookingInput, type SprayLocation, type SprayOperator, type SpraySlot } from '../api/spray';
import { ApiError, userFacingError } from '../api/http';
import { createIdempotencyKey } from '../api/requests';
import { colors, radii, controls } from '../theme';
import { serviceResultStyles as profileStyles } from './servicePresentation';
import SpraySchedulePicker from './SpraySchedulePicker';

export type SprayFlowSelection = {
  scheduledDate?: string;
  farmId?: string | null;
  location?: SprayLocation | null;
  radiusKm?: number;
  initialWorkerId?: string;
  initialWorkerName?: string;
  initialStep?: 'profile' | 'time';
};

type Props = {
  onExit: () => void;
  onBooked?: (booking: SprayBooking) => void;
  initialSelection?: SprayFlowSelection;
  homeLocation: { address: string; latitude: number | null; longitude: number | null };
};
type Step = 'list' | 'profile' | 'time' | 'review' | 'confirmed';

function validDate(value?: string): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value);
}

function matchesDuration(slot: SpraySlot, minutes: number) {
  return Date.parse(slot.endAt) - Date.parse(slot.startAt) === minutes * 60000;
}

export default function SprayFarmerFlow({ onExit, onBooked, initialSelection, homeLocation }: Props) {
  const [step, setStep] = useState<Step>(initialSelection?.initialWorkerId ? initialSelection.initialStep ?? 'profile' : 'list');
  const [operatorId, setOperatorId] = useState(initialSelection?.initialWorkerId ?? '');
  const [operator, setOperator] = useState<SprayOperator | null>(null);
  const [profileError, setProfileError] = useState('');
  const [profileRetry, setProfileRetry] = useState(0);
  const [date, setDate] = useState(validDate(initialSelection?.scheduledDate) && initialSelection.scheduledDate >= sprayToday() ? initialSelection.scheduledDate : sprayToday());
  const location: SprayLocation | null = initialSelection?.location ?? (
    homeLocation.address && homeLocation.latitude != null && homeLocation.longitude != null
      ? { address: homeLocation.address, latitude: homeLocation.latitude, longitude: homeLocation.longitude } : null);
  const [radius, setRadius] = useState(initialSelection?.radiusKm ?? 10);
  const [showAllDates, setShowAllDates] = useState(false);
  const [slots, setSlots] = useState<SpraySlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState('');
  const [slotRetry, setSlotRetry] = useState(0);
  const [selectedSlot, setSlot] = useState<SpraySlot | null>(null);
  const [durationChoice, setDurationChoice] = useState<number | 'custom'>(60);
  const [customMinutes, setCustomMinutes] = useState('');
  const durationMinutes = durationChoice === 'custom' ? Number(customMinutes) : durationChoice;
  const validDuration = Number.isInteger(durationMinutes) && durationMinutes >= 5 && durationMinutes <= 720 && durationMinutes % 5 === 0;
  const currentSlots = slots.filter((item) => Number.isFinite(Date.parse(item.startAt)) && matchesDuration(item, durationMinutes)
    && new Date(Date.parse(item.startAt) + 330 * 60000).toISOString().slice(0, 10) === date);
  const slot = selectedSlot ? currentSlots.find((item) => item.id === selectedSlot.id && item.available) ?? null : null;
  const [area, setArea] = useState('');
  const [crop, setCrop] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [booking, setBooking] = useState<SprayBooking | null>(null);
  const inFlight = useRef(false);
  const mutation = useRef<{ fingerprint: string; key: string } | null>(null);
  const foreground = useSprayForeground();

  useEffect(() => {
    setOperator(null);
    if (!operatorId) return;
    const controller = new AbortController();
    setProfileError('');
    fetchSprayOperator(operatorId, controller.signal)
      .then((result) => { if (!controller.signal.aborted) setOperator(result); })
      .catch((err: unknown) => { if (!controller.signal.aborted) setProfileError(userFacingError(err, 'Could not load this operator.')); });
    return () => controller.abort();
  }, [operatorId, profileRetry]);

  useEffect(() => {
    if (step !== 'time' || !operatorId) return;
    if (!validDuration) { setSlots([]); setSlotsLoading(false); setSlotsError(''); return; }
    const controller = new AbortController();
    setSlotsLoading(true);
    setSlotsError('');
    setSlots([]);
    fetchSpraySlots(operatorId, date, controller.signal, durationMinutes)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.slots.some((item) => Math.round((Date.parse(item.endAt) - Date.parse(item.startAt)) / 60000) !== durationMinutes)) {
          setSlotsError('The server has not updated its spray duration settings. Please try again after the server is updated.');
          setSlot(null);
          return;
        }
        setSlots(result.slots);
        setSlot((previous) => previous ? result.slots.find((item) => item.id === previous.id && item.available) ?? null : null);
      })
      .catch((err: unknown) => { if (!controller.signal.aborted) { setSlotsError(userFacingError(err, 'Could not load available times.')); setSlot(null); } })
      .finally(() => { if (!controller.signal.aborted) setSlotsLoading(false); });
    return () => controller.abort();
  }, [step, operatorId, date, slotRetry, foreground, durationChoice, customMinutes, durationMinutes, validDuration]);

  function back() {
    if (inFlight.current) return;
    setError('');
    if (step === 'confirmed' || step === 'list') { onExit(); return; }
    if (step === 'profile') { if (initialSelection?.initialWorkerId) onExit(); else setStep('list'); return; }
    if (step === 'time') { setStep('profile'); return; }
    setStep('time');
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  });

  function selectOperator(item: SprayOperator, target: 'profile' | 'time' = 'profile') {
    setOperator(item);
    setOperatorId(item.id);
    setSlot(null);
    setStep(target);
  }
  function review() {
    if (!slot || slotsLoading) { setError('Choose an available time.'); return; }
    if (!operator?.available) { setError('This operator is currently unavailable.'); return; }
    if (!location) { setError('Select a farm location from the suggestions.'); return; }
    const acres = Number(area);
    if (!Number.isFinite(acres) || acres < 0.01 || acres > 100000 || Math.abs(acres * 100 - Math.round(acres * 100)) > 0.000001) {
      setError('Enter 0.01–100,000 acres with up to two decimal places.'); return;
    }
    if (!crop.trim()) { setError('Enter the crop name.'); return; }
    setError('');
    setStep('review');
  }
  async function confirm() {
    if (inFlight.current || !slot || !location || !operator) return;
    const input: SprayBookingInput = {
      operatorId: operator.id, slotId: slot.id, durationMinutes, areaAcres: Number(area),
      location: { address: location.address, latitude: location.latitude, longitude: location.longitude },
      crop: crop.trim(),
    };
    const fingerprint = JSON.stringify(input);
    if (mutation.current?.fingerprint !== fingerprint) mutation.current = { fingerprint, key: createIdempotencyKey('spray.booking') };
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await createSprayBooking(input, mutation.current.key);
      setBooking(result);
      setStep('confirmed');
      onBooked?.(result);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.status === 409) {
        setSlot(null);
        setSlotRetry((n) => n + 1);
        setStep('time');
        setError('That time is no longer available. Choose another time.');
      } else {
        setError(userFacingError(err, 'Could not confirm your booking. Retry to check the same request.'));
      }
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  const dates = Array.from(new Set([date, ...Array.from({ length: 14 }, (_, i) => addSprayDays(sprayToday(), i))])).sort();
  return <ScreenContainer key={step}>
    <ScreenHeader title={step === 'list' ? 'Find spray operators' : step === 'profile' ? 'Operator profile' : step === 'time' ? 'Choose spray time' : step === 'review' ? 'Review request' : booking?.status === 'pending' ? 'Request sent' : 'Request status'}
      subtitle={step === 'list' ? 'Find an operator for your farm.' : step === 'time' ? 'Times are shown in India Standard Time.' : undefined}
      onBack={back} />
    {step === 'list' && <>
      <SprayCard>
        <SprayHeading>Search location</SprayHeading>
        <SprayMuted>{location?.address ?? 'Save your location in your profile to find nearby operators.'}</SprayMuted>
        <SprayHeading>Search radius</SprayHeading>
        <View style={styles.wrap}>{[5, 10, 20, 30].map((km) => <MotionPressable key={km} accessibilityRole="radio" accessibilityState={{ checked: radius === km }}
          onPress={() => setRadius(km)} style={[styles.chip, radius === km && styles.selected]}><Text style={styles.chipText}>{km} km</Text></MotionPressable>)}</View>
        <SprayHeading>Preferred date</SprayHeading>
        <View style={styles.wrap}>{(showAllDates ? dates : [...new Set([...dates.slice(0, 4), date])].sort()).map((day) => <MotionPressable key={day} accessibilityRole="radio" accessibilityState={{ checked: date === day }}
          onPress={() => setDate(day)} style={[styles.chip, date === day && styles.selected]}><Text style={styles.chipText}>{sprayDateLabel(day)}</Text></MotionPressable>)}</View>
        <MotionPressable style={styles.dateLink} accessibilityRole="button" accessibilityState={{ expanded: showAllDates }} onPress={() => setShowAllDates(!showAllDates)}>
          <Text style={styles.dateLinkText}>{showAllDates ? 'Show fewer dates' : 'More dates'}</Text>
          <Ionicons name={showAllDates ? 'chevron-up' : 'chevron-down'} size={17} color={colors.primary} />
        </MotionPressable>
      </SprayCard>
      {location && <SprayOperatorList location={location} radiusKm={radius} scheduledDate={date} onSelect={selectOperator} />}
    </>}
    {step === 'profile' && <>
      {!!profileError && <EmptyState title="Unable to load profile" message={profileError} actionLabel="Try again" onAction={() => setProfileRetry((n) => n + 1)} />}
      {!operator && !profileError && <EmptyState loading title="Loading" message="Loading operator profile." />}
      {operator && !profileError && <>
        <View style={profileStyles.profileHero}>
          <View style={profileStyles.profileAvatar}><Text style={profileStyles.profileAvatarText}>{operator.name.charAt(0).toUpperCase()}</Text></View>
          <View style={profileStyles.profileHeaderCopy}>
            <Text style={profileStyles.profileName}>{operator.name}</Text>
            <Text style={profileStyles.profileMeta}><Ionicons name="location-outline" size={17} color={colors.muted} /> {operator.area}</Text>
          </View>
        </View>
        <View style={profileStyles.statsRow}>
          {([['reviews', operator.reviewCount ? String(operator.reviewCount) : '—'],
            ['average rating', operator.rating === null ? '—' : operator.rating.toFixed(1)],
            ['travel radius', `${operator.serviceRadiusKm} km`]] as const).map(([label, value]) => <View key={label} style={profileStyles.stat}>
              <Text style={profileStyles.statValue}>{value}</Text><Text style={profileStyles.statLabel}>{label}</Text>
            </View>)}
        </View>
        <View style={profileStyles.infoCard}>
        <SprayRow label="Rating" value={operator.rating === null ? 'New operator' : `${operator.rating.toFixed(1)} / 5 · ${operator.reviewCount} reviews`} />
        <SprayRow label="Equipment" value={operator.equipment} />
        <SprayRow label="Service radius" value={`${operator.serviceRadiusKm} km`} />
        <SprayRow label="Rate" value={`${sprayMoney(operator.ratePerAcre)} / acre`} />
        </View>
        <PrimaryButton label="Choose time" disabled={!operator.available} onPress={() => { setStep('time'); setError(''); }} />
      </>}
    </>}
    {step === 'time' && <View style={styles.formStack}>
      {!operator && !profileError && <EmptyState loading title="Loading" message="Loading operator profile." />}
      {!!profileError && <InlineNotice tone="danger"><Text>{profileError}</Text>
        <SecondaryButton label="Retry operator profile" onPress={() => setProfileRetry((n) => n + 1)} /></InlineNotice>}
      <SpraySchedulePicker dates={dates} date={date} duration={durationChoice} customMinutes={customMinutes}
        validDuration={validDuration} slots={currentSlots} selected={slot} loading={slotsLoading} error={slotsError}
        onDate={(day) => { if (day !== date) setSlots([]); setDate(day); setSlot(null); setError(''); }}
        onDuration={(value) => { if (value !== durationChoice) setSlots([]); setDurationChoice(value); setSlot(null); setError(''); }}
        onCustomMinutes={(value) => { setSlots([]); setCustomMinutes(value); setSlot(null); }}
        onSlot={(value) => { setSlot(value); setError(''); }} onRetry={() => setSlotRetry((n) => n + 1)}>
        <View style={styles.detailsSection}>
          <Text style={styles.formHeading}>Spray details</Text>
          <FormField label="Area to spray (acres)"><AppTextInput accessibilityLabel="Area in acres" value={area} onChangeText={setArea} keyboardType="decimal-pad" placeholder="e.g. 5" style={styles.input} /></FormField>
          <FormField label="Crop"><AppTextInput accessibilityLabel="Crop" maxLength={80} value={crop} onChangeText={setCrop} placeholder="e.g. Rice" style={styles.input} /></FormField>
        </View>
      </SpraySchedulePicker>
      <SprayMuted>Using saved location · {location?.address ?? 'Location unavailable'}</SprayMuted>
      {operator && !operator.available && <InlineNotice tone="danger"><Text>This operator is currently unavailable.</Text></InlineNotice>}
      {!!error && <InlineNotice tone="danger"><Text>{error}</Text></InlineNotice>}
      <PrimaryButton label="Review request" onPress={review} disabled={!operator?.available || !slot || slotsLoading || Boolean(slotsError) || Boolean(profileError)} />
    </View>}
    {step === 'review' && operator && slot && location && <SprayCard>
      <SprayHeading>Request details</SprayHeading>
      <SprayRow label="Operator" value={operator.name} />
      <SprayRow label="Date" value={sprayDateLabel(date)} />
      <SprayRow label="Time" value={`${sprayTimeLabel(slot.startAt)} – ${sprayTimeLabel(slot.endAt)}`} />
      <SprayRow label="Farm" value={location.address} />
      <SprayRow label="Crop" value={crop.trim()} />
      <SprayRow label="Area" value={`${area} acres`} />
      <SprayRow label="Estimated total" value={sprayMoney(Number(area) * operator.ratePerAcre)} />
      <SprayMuted>Sending holds this time while the operator decides. The request expires after 15 minutes or at the start time.</SprayMuted>
      {!!error && <InlineNotice tone="danger"><Text>{error}</Text></InlineNotice>}
      <PrimaryButton label="Send request" loading={saving} onPress={() => { void confirm(); }} />
      <SecondaryButton label="Edit details" disabled={saving} onPress={back} />
    </SprayCard>}
    {step === 'confirmed' && <SprayCard>
      {booking && <SprayBookingBadge booking={booking} />}
      <SprayHeading>{booking?.status === 'pending' ? 'Your request was sent' : booking?.status === 'confirmed' ? 'Your booking is confirmed' : 'Request status updated'}</SprayHeading>
      {booking?.status === 'pending' && <><SprayMuted>The operator will accept or decline your request. Check spray bookings for updates.</SprayMuted><SprayRequestExpiry booking={booking} /></>}
      {booking && <><SprayRow label="Reference" value={booking.id} /><SprayRow label="Time" value={`${new Date(booking.startAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })} · ${sprayTimeLabel(booking.startAt)} – ${sprayTimeLabel(booking.endAt)}`} /></>}
      <PrimaryButton label="Done" onPress={onExit} />
    </SprayCard>}
  </ScreenContainer>;
}

const styles = StyleSheet.create({
  formStack: { gap: 12 },
  detailsSection: { gap: 10 },
  formHeading: { color: colors.text, fontSize: 19, fontWeight: '800' },
  selectionSummary: { borderRadius: radii.md, backgroundColor: colors.primarySoft, paddingHorizontal: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dateLink: { minHeight: 44, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 4 },
  dateLinkText: { color: colors.primary, fontWeight: '700', fontSize: 14 },
  chip: { minHeight: controls.minTouchTarget, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, justifyContent: 'center', backgroundColor: colors.surface },
  selected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  disabled: { opacity: 0.5 },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  input: { minHeight: controls.inputHeight, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, paddingHorizontal: 14, color: colors.text, backgroundColor: colors.surface, fontSize: 15 },
});
