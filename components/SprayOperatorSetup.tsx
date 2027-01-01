import { useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { ChoiceCard, EmptyState, FormField, InlineNotice, MotionPressable, PrimaryButton, ScreenHeader } from './ui';
import ServiceProgress from './ServiceProgress';
import { fetchSprayOperatorProfile, saveSprayOperatorProfile, type SprayOperator, type SprayOperatorInput } from '../api/spray';
import { userFacingError } from '../api/http';
import { createIdempotencyKey } from '../api/requests';
import { colors } from '../theme';
import { serviceSetupStyles as setupStyles } from './servicePresentation';

type EquipmentType = 'Drone' | 'Pump';
const RADIUS_OPTIONS = ['10', '15', '25'];

function parseEquipment(value: string): { types: EquipmentType[]; models: Record<EquipmentType, string>; custom: string } {
  const models = { Drone: '', Pump: '' };
  const types: EquipmentType[] = [];
  if (!value.trim()) return { types, models, custom: '' };
  for (const part of value.split(';')) {
    const match = /^(Drone|Pump)(?:\s*[—–-]\s*(.+))?$/i.exec(part.trim());
    if (!match) return { types: [], models: { Drone: '', Pump: '' }, custom: value };
    const type: EquipmentType = match[1].toLowerCase() === 'drone' ? 'Drone' : 'Pump';
    if (types.includes(type)) return { types: [], models: { Drone: '', Pump: '' }, custom: value };
    types.push(type);
    models[type] = match[2] ?? '';
  }
  return { types, models, custom: '' };
}

export type SprayOperatorSetupProps = {
  profile?: SprayOperator | null;
  accountLocation?: string;
  onProfileChange?: (profile: SprayOperator) => void;
  onBack: () => void;
  onComplete?: (profile: SprayOperator) => void;
};

export default function SprayOperatorSetup({ profile, accountLocation, onProfileChange, onBack, onComplete }: SprayOperatorSetupProps) {
  const [current, setCurrent] = useState<SprayOperator | null | undefined>(profile);
  const [step, setStep] = useState<'equipment' | 'rates'>('equipment');
  const [radius, setRadius] = useState(profile ? String(profile.serviceRadiusKm) : '10');
  const [customRadius, setCustomRadius] = useState(Boolean(profile && !RADIUS_OPTIONS.includes(String(profile.serviceRadiusKm))));
  const [rate, setRate] = useState(profile ? String(profile.ratePerAcre) : '');
  const [equipmentTypes, setEquipmentTypes] = useState<EquipmentType[]>(parseEquipment(profile?.equipment ?? '').types);
  const [models, setModels] = useState(parseEquipment(profile?.equipment ?? '').models);
  const [customEquipment, setCustomEquipment] = useState(parseEquipment(profile?.equipment ?? '').custom);
  const [customSelected, setCustomSelected] = useState(Boolean(parseEquipment(profile?.equipment ?? '').custom));
  const originalEquipment = useRef(profile?.equipment ?? '');
  const [equipmentChanged, setEquipmentChanged] = useState(false);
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
      setRate(value ? String(value.ratePerAcre) : '');
      const equipment = value?.equipment ?? '';
      const parsed = parseEquipment(equipment);
      originalEquipment.current = equipment;
      setEquipmentTypes(parsed.types);
      setModels(parsed.models);
      setCustomEquipment(parsed.custom);
      setCustomSelected(Boolean(parsed.custom));
      setEquipmentChanged(false);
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
    if ((!customSelected && !equipmentTypes.length && (equipmentChanged || !originalEquipment.current))
      || (customSelected && !customEquipment.trim())
      || (!customSelected && equipmentTypes.some((type) => models[type].includes(';')))) {
      setError('Choose your equipment and check the model name.');
      return;
    }
    setError('');
    setStep('rates');
  }

  async function save() {
    if (inFlight.current) return;
    if (!customSelected && equipmentTypes.some((type) => models[type].includes(';'))) {
      setError('Equipment models cannot contain a semicolon.');
      return;
    }
    const equipment = !equipmentChanged ? originalEquipment.current : customSelected ? customEquipment.trim()
      : equipmentTypes.map((type) => `${type}${models[type].trim() ? ` — ${models[type].trim()}` : ''}`).join('; ');
    if (equipment.length > 160) { setError('Shorten the equipment models to fit within 160 characters.'); return; }
    if (!equipment.trim() || !Number.isInteger(Number(radius)) || Number(radius) < 1 || Number(radius) > 500
      || !Number.isInteger(Number(rate)) || Number(rate) < 1 || Number(rate) > 100000) {
      setError('Select equipment, a radius of 1–500 km and a whole-rupee rate of 1–100,000.');
      return;
    }
    const savedArea = (accountLocation || current?.area || '').trim().slice(0, 160);
    const input: SprayOperatorInput = {
      serviceRadiusKm: Number(radius), ratePerAcre: Number(rate), equipment: equipment.trim(), available,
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
      <Text style={setupStyles.fieldLabel}>WHAT CAN YOU OPERATE?</Text>
      <Text style={setupStyles.helperText}>Select all that apply.</Text>
      <View style={setupStyles.chipRow}>{(['Drone', 'Pump'] as const).map((type) => {
        const selected = !customSelected && equipmentTypes.includes(type);
        return <MotionPressable key={type} accessibilityRole="checkbox" accessibilityLabel={type}
          accessibilityState={{ checked: selected }} style={[setupStyles.optionChip, selected && setupStyles.optionChipSelected]}
          onPress={() => {
            setCustomSelected(false);
            setEquipmentTypes((previous) => selected ? previous.filter((item) => item !== type) : previous.includes(type) ? previous : [...previous, type]);
            setEquipmentChanged(true);
          }}>
            <Text style={[setupStyles.optionChipText, selected && setupStyles.optionChipTextSelected]}>{type}</Text>
        </MotionPressable>;
      })}</View>
      {!!customEquipment && <ChoiceCard title="Existing custom equipment" description={customEquipment}
        icon={<Ionicons name="construct-outline" size={23} color={colors.primary} />}
        selected={customSelected} onPress={() => { setCustomSelected(true); setEquipmentChanged(true); }} />}
      {customSelected && <FormField label="Existing custom equipment">
        <AppTextInput accessibilityLabel="Custom equipment" maxLength={160} value={customEquipment}
          onChangeText={(value) => { setCustomEquipment(value); setEquipmentChanged(true); }} style={setupStyles.input} />
      </FormField>}
      {!customSelected && equipmentTypes.map((type) => <FormField key={type} label={`${type} model (optional)`}>
        <AppTextInput accessibilityLabel={`${type} model`} maxLength={150} value={models[type]}
          onChangeText={(value) => { setModels((previous) => ({ ...previous, [type]: value })); setEquipmentChanged(true); }}
          placeholder="Enter model" style={setupStyles.input} />
      </FormField>)}
      </> : <>
      <Text style={setupStyles.fieldLabel}>YOUR RATE (₹ / ACRE)</Text>
      <AppTextInput accessibilityLabel="Rate per acre" value={rate} onChangeText={setRate} keyboardType="number-pad" placeholder="Enter amount" style={setupStyles.input} />
      <Text style={setupStyles.fieldLabel}>HOW FAR CAN YOU TRAVEL?</Text>
      <View style={setupStyles.chipRow}>{[...RADIUS_OPTIONS, 'Other'].map((value) => {
        const selected = value === 'Other' ? customRadius : !customRadius && radius === value;
        return <MotionPressable key={value} accessibilityRole="radio" accessibilityState={{ checked: selected }}
          onPress={() => { setCustomRadius(value === 'Other'); if (value !== 'Other') setRadius(value); else if (!customRadius) setRadius(''); }}
          style={[setupStyles.optionChip, selected && setupStyles.optionChipSelected]}>
          <Text style={[setupStyles.optionChipText, selected && setupStyles.optionChipTextSelected]}>{value === 'Other' ? value : `${value} km`}</Text>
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
