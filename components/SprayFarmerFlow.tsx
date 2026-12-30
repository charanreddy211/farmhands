import { useEffect, useRef, useState } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import PlaceAutocompleteField from './PlaceAutocompleteField';
import SprayOperatorList from './SprayOperatorList';
import { EmptyState, FormField, InlineNotice, MotionPressable, PrimaryButton, ScreenContainer, ScreenHeader, SecondaryButton, StatusBadge } from './ui';
import { addSprayDays, SprayBookingBadge, SprayCard, SprayHeading, SprayIcon, SprayMuted, SprayRequestExpiry, SprayRow, sprayDateLabel, sprayMoney, sprayTimeLabel, sprayToday, useSprayForeground } from './SprayUI';
import { createSprayBooking, fetchSprayOperator, fetchSpraySlots, type SprayBooking, type SprayBookingInput, type SprayLocation, type SprayOperator, type SpraySlot } from '../api/spray';
import { ApiError, userFacingError } from '../api/http';
import { createIdempotencyKey } from '../api/requests';
import { colors, radii, controls } from '../theme';
import { serviceResultStyles as profileStyles, serviceAvailabilityStyles as availabilityStyles } from './servicePresentation';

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
};
type Step = 'list' | 'profile' | 'time' | 'review' | 'confirmed';

function validDate(value?: string): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value);
}

export default function SprayFarmerFlow({ onExit, onBooked, initialSelection }: Props) {
  const [step, setStep] = useState<Step>(initialSelection?.initialWorkerId ? initialSelection.initialStep ?? 'profile' : 'list');
  const [operatorId, setOperatorId] = useState(initialSelection?.initialWorkerId ?? '');
  const [operator, setOperator] = useState<SprayOperator | null>(null);
  const [profileError, setProfileError] = useState('');
  const [profileRetry, setProfileRetry] = useState(0);
  const [date, setDate] = useState(validDate(initialSelection?.scheduledDate) && initialSelection.scheduledDate >= sprayToday() ? initialSelection.scheduledDate : sprayToday());
  const [showAllDates, setShowAllDates] = useState(date > addSprayDays(sprayToday(), 6));
  const [location, setLocation] = useState<SprayLocation | null>(initialSelection?.location ?? null);
  const [address, setAddress] = useState(initialSelection?.location?.address ?? '');
  const [radius, setRadius] = useState(initialSelection?.radiusKm ?? 10);
  const [slots, setSlots] = useState<SpraySlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [slotsError, setSlotsError] = useState('');
  const [slotRetry, setSlotRetry] = useState(0);
  const [slot, setSlot] = useState<SpraySlot | null>(null);
  const [area, setArea] = useState('');
  const [crop, setCrop] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [booking, setBooking] = useState<SprayBooking | null>(null);
  const inFlight = useRef(false);
  const mutation = useRef<{ fingerprint: string; key: string } | null>(null);
  const foreground = useSprayForeground();

  useEffect(() => {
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
    const controller = new AbortController();
    setSlotsLoading(true);
    setSlotsError('');
    setSlots([]);
    fetchSpraySlots(operatorId, date, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setSlots(result.slots);
        setSlot((previous) => previous && result.slots.some((item) => item.id === previous.id && item.available) ? previous : null);
      })
      .catch((err: unknown) => { if (!controller.signal.aborted) { setSlotsError(userFacingError(err, 'Could not load available times.')); setSlot(null); } })
      .finally(() => { if (!controller.signal.aborted) setSlotsLoading(false); });
    return () => controller.abort();
  }, [step, operatorId, date, slotRetry, foreground]);

  function back() {
    if (inFlight.current) return;
    setError('');
    if (step === 'confirmed' || step === 'list') { onExit(); return; }
    if (step === 'profile') { setStep('list'); return; }
    if (step === 'time') { setStep('profile'); return; }
    setStep('time');
  }
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { back(); return true; });
    return () => sub.remove();
  });

  function selectOperator(item: SprayOperator) {
    setOperator(item);
    setOperatorId(item.id);
    setSlot(null);
    setStep('profile');
  }
  function review() {
    if (!slot || slotsLoading) { setError('Choose an available time.'); return; }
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
      operatorId: operator.id, slotId: slot.id, areaAcres: Number(area),
      location: { address: location.address, latitude: location.latitude, longitude: location.longitude },
      crop: crop.trim(), ...(notes.trim() ? { notes: notes.trim() } : {}),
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
  return <ScreenContainer>
    <ScreenHeader title={step === 'list' ? 'Find spray operators' : step === 'profile' ? 'Operator profile' : step === 'time' ? 'Choose spray time' : step === 'review' ? 'Review request' : booking?.status === 'pending' ? 'Request sent' : 'Request status'}
      subtitle={step === 'list' ? 'Find an operator for your farm.' : step === 'time' ? 'Times are shown in India Standard Time.' : undefined}
      onBack={back} />
    {step === 'list' && <>
      <SprayCard>
        <PlaceAutocompleteField label="Farm location" value={address} onChangeText={(value) => { setAddress(value); setLocation(null); }}
          onSelect={(place) => { setLocation(place); setAddress(place.address); }} />
        <SprayHeading>Search radius</SprayHeading>
        <View style={styles.wrap}>{[5, 10, 20, 30].map((km) => <MotionPressable key={km} accessibilityRole="radio" accessibilityState={{ selected: radius === km }}
          onPress={() => setRadius(km)} style={[styles.chip, radius === km && styles.selected]}><Text style={styles.chipText}>{km} km</Text></MotionPressable>)}</View>
        <SprayHeading>Preferred date</SprayHeading>
        <View style={styles.wrap}>{dates.map((day) => <MotionPressable key={day} accessibilityRole="radio" accessibilityState={{ selected: date === day }}
          onPress={() => setDate(day)} style={[styles.chip, date === day && styles.selected]}><Text style={styles.chipText}>{sprayDateLabel(day)}</Text></MotionPressable>)}</View>
      </SprayCard>
      <SprayOperatorList location={location} radiusKm={radius} scheduledDate={date} onSelect={selectOperator} />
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
    {step === 'time' && <SprayCard>
      <SprayHeading>Choose a date</SprayHeading>
      <View style={availabilityStyles.weekStrip}>{dates.slice(0, 7).map((day) => {
        const dayDate = new Date(`${day}T00:00:00Z`);
        const selected = date === day;
        return <MotionPressable key={day} accessibilityRole="button" accessibilityState={{ selected }}
          accessibilityLabel={sprayDateLabel(day)} onPress={() => { setDate(day); setSlot(null); setError(''); }}
          style={[availabilityStyles.weekDay, selected && availabilityStyles.weekDayAvailable]}>
          <Text style={[availabilityStyles.weekDayName, selected && availabilityStyles.weekDayTextAvailable]}>{dayDate.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })}</Text>
          <Text style={[availabilityStyles.weekDayNumber, selected && availabilityStyles.weekDayTextAvailable]}>{dayDate.getUTCDate()}</Text>
        </MotionPressable>;
      })}</View>
      <MotionPressable accessibilityRole="button" accessibilityState={{ expanded: showAllDates }} onPress={() => setShowAllDates(!showAllDates)}>
        <Text style={profileStyles.workerProfileHint}>{showAllDates ? 'Show less' : 'More dates'}</Text>
      </MotionPressable>
      {showAllDates && <View style={styles.wrap}>{dates.slice(7).map((day) => <MotionPressable key={day} accessibilityRole="button"
        accessibilityState={{ selected: date === day }} onPress={() => { setDate(day); setSlot(null); setError(''); }}
        style={[styles.chip, date === day && styles.selected]}><Text style={styles.chipText}>{sprayDateLabel(day)}</Text></MotionPressable>)}</View>}
      <SprayHeading>Available time slots</SprayHeading>
      <SprayMuted>Each slot lasts 1 hour. Times are shown in IST.</SprayMuted>
      {slotsLoading && <SprayMuted>Checking availability…</SprayMuted>}
      {!!slotsError && <><InlineNotice tone="danger"><Text>{slotsError}</Text></InlineNotice><SecondaryButton label="Retry times" onPress={() => setSlotRetry((n) => n + 1)} /></>}
      {!slotsLoading && !slotsError && !slots.some((item) => item.available) && <SprayMuted>No free times on this date. Choose another date.</SprayMuted>}
      {!slotsLoading && !slotsError && <View style={styles.wrap}>{slots.map((item) => <MotionPressable key={item.id} accessibilityRole="radio"
        accessibilityLabel={`${sprayTimeLabel(item.startAt)} to ${sprayTimeLabel(item.endAt)}${!item.available ? ', busy' : ''}`}
        accessibilityState={{ selected: slot?.id === item.id, disabled: !item.available }} disabled={!item.available}
        onPress={() => { setSlot(item); setError(''); }} style={[styles.chip, slot?.id === item.id && styles.selected, !item.available && styles.disabled]}>
        <Text style={styles.chipText}>{sprayTimeLabel(item.startAt)} – {sprayTimeLabel(item.endAt)}{!item.available ? ' · Busy' : ''}</Text></MotionPressable>)}</View>}
      {slot && !slotsLoading && !slotsError && <View style={styles.selectionSummary} accessibilityLiveRegion="polite">
        <SprayRow label="Start" value={new Date(slot.startAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })} />
        <SprayRow label="End" value={new Date(slot.endAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' })} />
      </View>}
      <PlaceAutocompleteField label="Farm location" value={address} onChangeText={(value) => { setAddress(value); setLocation(null); }}
        onSelect={(place) => { setLocation(place); setAddress(place.address); }} />
      <FormField label="Area (acres)"><AppTextInput accessibilityLabel="Area in acres" value={area} onChangeText={setArea} keyboardType="decimal-pad" placeholder="e.g. 5" style={styles.input} /></FormField>
      <FormField label="Crop"><AppTextInput accessibilityLabel="Crop" maxLength={80} value={crop} onChangeText={setCrop} placeholder="e.g. Rice" style={styles.input} /></FormField>
      <FormField label="Notes (optional)"><AppTextInput accessibilityLabel="Notes" maxLength={500} value={notes} onChangeText={setNotes} multiline placeholder="Field access or other details" style={styles.input} /></FormField>
      {!!error && <InlineNotice tone="danger"><Text>{error}</Text></InlineNotice>}
      <PrimaryButton label="Review request" onPress={review} disabled={slotsLoading || Boolean(slotsError)} />
    </SprayCard>}
    {step === 'review' && operator && slot && location && <SprayCard>
      <SprayHeading>Request details</SprayHeading>
      <SprayRow label="Operator" value={operator.name} />
      <SprayRow label="Date" value={sprayDateLabel(date)} />
      <SprayRow label="Time" value={`${sprayTimeLabel(slot.startAt)} – ${sprayTimeLabel(slot.endAt)}`} />
      <SprayRow label="Farm" value={location.address} />
      <SprayRow label="Crop" value={crop.trim()} />
      <SprayRow label="Area" value={`${area} acres`} />
      {notes.trim() ? <SprayRow label="Notes" value={notes.trim()} /> : null}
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
  selectionSummary: { borderRadius: radii.md, backgroundColor: colors.primarySoft, paddingHorizontal: 12 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: controls.minTouchTarget, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, justifyContent: 'center', backgroundColor: colors.surface },
  selected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  disabled: { opacity: 0.5 },
  chipText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  input: { minHeight: controls.inputHeight, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, paddingHorizontal: 14, color: colors.text, backgroundColor: colors.surface, fontSize: 15 },
});
