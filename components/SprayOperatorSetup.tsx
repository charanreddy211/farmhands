import { useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { EmptyState, FormField, InlineNotice, MotionPressable, PrimaryButton, ScreenHeader } from './ui';
import ServiceProgress from './ServiceProgress';
import { fetchSprayOperatorProfile, saveSprayOperatorProfile, type SprayOperator, type SprayOperatorInput } from '../api/spray';
import { userFacingError } from '../api/http';
import { createIdempotencyKey } from '../api/requests';
import { colors } from '../theme';
import { serviceSetupStyles as setupStyles } from './servicePresentation';
import { SprayServiceFields, sprayServiceDraft, sprayServiceValues } from './SprayServiceEditor';

const RADIUS_OPTIONS = ['10', '15', '25'];

export type SprayOperatorSetupProps = {
  profile?: SprayOperator | null;
  accountLocation?: string;
  onProfileChange?: (profile: SprayOperator) => void;
  onBack: () => void;
  onComplete?: (profile: SprayOperator) => void;
};

export default function SprayOperatorSetup({ profile, accountLocation, onProfileChange, onBack, onComplete }: SprayOperatorSetupProps) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width / Math.max(1, fontScale) < 340;
  const [current, setCurrent] = useState<SprayOperator | null | undefined>(profile);
  const [step, setStep] = useState<'equipment' | 'rates'>('equipment');
  const [radius, setRadius] = useState(profile ? String(profile.serviceRadiusKm) : '10');
  const [customRadius, setCustomRadius] = useState(Boolean(profile && !RADIUS_OPTIONS.includes(String(profile.serviceRadiusKm))));
  const [services, setServices] = useState(() => sprayServiceDraft(profile));
  const [available, setAvailable] = useState(profile?.available ?? false);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState('');
  const [retry, setRetry] = useState(0);
  const [saving, setSaving] = useState(false);
  const inFlight = useRef(false);
  const mutation = useRef<{ fingerprint: string; key: string } | null>(null);
  const scroll = useRef<ScrollView>(null);

  useEffect(() => {
    Keyboard.dismiss();
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [step]);

  useEffect(() => {
    if (profile !== undefined) return;
    const controller = new AbortController();
    setLoadError('');
    fetchSprayOperatorProfile(controller.signal).then((value) => {
      if (controller.signal.aborted) return;
      setCurrent(value);
      setRadius(value ? String(value.serviceRadiusKm) : '10');
      setCustomRadius(Boolean(value && !RADIUS_OPTIONS.includes(String(value.serviceRadiusKm))));
      setServices(sprayServiceDraft(value));
      setAvailable(value?.available ?? false);
    }).catch((err: unknown) => {
      if (!controller.signal.aborted) setLoadError(userFacingError(err, 'Could not load your spray profile.'));
    });
    return () => controller.abort();
  }, [profile, retry]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!inFlight.current) {
        if (step === 'rates') { setStep('equipment'); setError(''); }
        else onBack();
      }
      return true;
    });
    return () => sub.remove();
  }, [onBack, step]);

  function goBack() {
    if (inFlight.current) return;
    if (step === 'rates') { setStep('equipment'); setError(''); }
    else onBack();
  }

  function continueToRates() {
    if (!Object.values(services).some((service) => service.enabled)) {
      setError('Select at least one service.');
      return;
    }
    setError('');
    setStep('rates');
  }

  async function save() {
    if (inFlight.current) return;
    const values = /^\d+$/.test(radius) ? sprayServiceValues(services, Number(radius), current) : null;
    if (!values) {
      setError('Select at least one service, enter a whole-rupee rate of 1–100,000 for each, and a radius of 1–500 km.');
      return;
    }
    const savedArea = (accountLocation || current?.area || '').trim().slice(0, 160);
    const input: SprayOperatorInput = {
      ...values, available,
      // Older servers require area. Use the saved account location without asking for it again.
      ...(savedArea ? { area: savedArea } : {}),
    };
    const fingerprint = JSON.stringify(input);
    if (mutation.current?.fingerprint !== fingerprint) mutation.current = { fingerprint, key: createIdempotencyKey('spray.profile') };
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await saveSprayOperatorProfile(input, mutation.current.key);
      setCurrent(result);
      onProfileChange?.(result);
      onComplete?.(result);
    } catch (err: unknown) {
      setError(userFacingError(err, 'Could not save your spray profile. Please try again.'));
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return <ScrollView ref={scroll} contentContainerStyle={setupStyles.page} keyboardShouldPersistTaps="handled"
    keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}>
    <ScreenHeader title={step === 'rates' ? 'Rates and area' : current ? 'Edit spray profile' : 'Your spray service'}
      subtitle={step === 'rates' ? 'Set your price per acre and how far you can travel.' : 'Tell farmers what equipment you can operate.'} onBack={goBack} />
    {current === undefined && (loadError
      ? <EmptyState title="Unable to load profile" message={loadError} actionLabel="Try again" onAction={() => setRetry((n) => n + 1)} />
      : <EmptyState loading title="Loading" message="Loading your spray profile." />)}
    {current !== undefined && <>
      <ServiceProgress label="SPRAY SERVICE" step={step === 'equipment' ? 1 : 2} total={2} />
      {step === 'equipment' ? <>
      <SprayServiceFields value={services} onChange={setServices} rates={false} />
      {!!current?.equipment && current.serviceRates === undefined && <Text style={setupStyles.helperText}>Previous equipment · {current.equipment}</Text>}
      </> : <>
      <SprayServiceFields value={services} onChange={setServices} />
      <Text style={setupStyles.fieldLabel}>HOW FAR CAN YOU TRAVEL?</Text>
      <View style={[setupStyles.chipRow, compact && styles.stacked]} accessibilityRole="radiogroup">{[...RADIUS_OPTIONS, 'Other'].map((value) => {
        const selected = value === 'Other' ? customRadius : !customRadius && radius === value;
        return <MotionPressable key={value} accessibilityRole="radio" aria-checked={selected} accessibilityState={{ checked: selected }}
          onPress={() => { setCustomRadius(value === 'Other'); if (value !== 'Other') setRadius(value); else if (!customRadius) setRadius(''); }}
          style={[setupStyles.optionChip, styles.chip, selected && setupStyles.optionChipSelected]}>
          <Text style={[setupStyles.optionChipText, selected && setupStyles.optionChipTextSelected]}>{selected ? '✓ ' : ''}{value === 'Other' ? value : `${value} km`}</Text>
        </MotionPressable>;
      })}</View>
      {customRadius && <FormField label="Travel distance (km)"><AppTextInput accessibilityLabel="Service radius in kilometres" value={radius} onChangeText={setRadius} keyboardType="number-pad" placeholder="Enter kilometres" style={setupStyles.input} /></FormField>}
      <View style={setupStyles.infoBox}><Ionicons name="location-outline" size={19} color={colors.primary} />
        <Text style={setupStyles.infoText}>Your saved profile location is the centre of this radius.</Text></View>
      </>}
      {!!error && <InlineNotice tone="danger"><Text>{error}</Text></InlineNotice>}
      <View style={setupStyles.actions}>
        <PrimaryButton label={step === 'equipment' ? 'Continue' : 'Save spray profile'} loading={saving}
          onPress={() => { if (step === 'equipment') continueToRates(); else void save(); }} />
      </View>
    </>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  stacked: { flexDirection: 'column', alignItems: 'stretch' },
  chip: { minHeight: 48 },
});
