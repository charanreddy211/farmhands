import { useRef, useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { InlineNotice, MotionPressable, PrimaryButton, SecondaryButton } from './ui';
import { colors, radii, spacing } from '../theme';
import type { SprayOperator, SprayOperatorInput, SprayServiceType } from '../api/spray';
import { userFacingError } from '../api/http';

export const sprayServices = [
  { id: 'drone', label: 'Drone' },
  { id: 'petrolPump', label: 'Petrol pump' },
] as const;

type ServiceDraft = Record<SprayServiceType, { enabled: boolean; rate: string }>;
type ServiceValues = Pick<SprayOperatorInput, 'equipment' | 'ratePerAcre' | 'serviceRadiusKm' | 'serviceRates'>;

function legacyServices(equipment: string): SprayServiceType[] {
  const pump = /\b(?:pumps?|petrol[\s_-]*pumps?)\b/i.test(equipment);
  const drone = /drone/i.test(equipment);
  return [...(!pump || drone ? ['drone' as const] : []), ...(pump ? ['petrolPump' as const] : [])];
}

export function sprayServiceDraft(operator?: SprayOperator | null): ServiceDraft {
  const legacy = new Set(legacyServices(operator?.equipment ?? ''));
  return Object.fromEntries(sprayServices.map(({ id }) => {
    const rate = operator?.serviceRates !== undefined ? operator.serviceRates[id]
      : legacy.has(id) ? operator?.ratePerAcre : undefined;
    return [id, { enabled: rate !== undefined, rate: rate === undefined ? '' : String(rate) }];
  })) as ServiceDraft;
}

export function sprayServiceValues(draft: ServiceDraft, radius: number, operator?: SprayOperator | null): ServiceValues | null {
  const chosen = sprayServices.filter(({ id }) => draft[id].enabled);
  if (!chosen.length || chosen.some(({ id }) => !/^\d+$/.test(draft[id].rate)
    || Number(draft[id].rate) < 1 || Number(draft[id].rate) > 100000)) return null;
  if (!Number.isInteger(radius) || radius < 1 || radius > 500) return null;
  const serviceRates = Object.fromEntries(chosen.map(({ id }) => [id, Number(draft[id].rate)]));
  const original = operator?.equipment ?? '';
  const parts = original.split(';').map((part) => part.trim()).filter(Boolean);
  const originalIds = new Set(legacyServices(original));
  const sameServices = chosen.every(({ id }) => originalIds.has(id))
    && sprayServices.every(({ id }) => !originalIds.has(id) || draft[id].enabled);
  const equipment = sameServices && original ? original : chosen.map(({ id, label }) =>
    parts.find((part) => /drone|pump|petrol/i.test(part) && legacyServices(part).length === 1
      && legacyServices(part)[0] === id) ?? label).join('; ');
  return { serviceRates, equipment, ratePerAcre: Number(draft[chosen[0].id].rate), serviceRadiusKm: radius };
}

export function SprayServiceFields({ value, onChange, rates = true, disabled = false }: {
  value: ServiceDraft;
  onChange: (value: ServiceDraft) => void;
  rates?: boolean;
  disabled?: boolean;
}) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width / Math.max(1, fontScale) < 340;
  function update(id: SprayServiceType, change: Partial<ServiceDraft[SprayServiceType]>) {
    onChange({ ...value, [id]: { ...value[id], ...change } });
  }
  return <View style={styles.form}>
    <Text style={styles.label}>Services offered</Text>
    <Text style={styles.hint}>Select all that apply.</Text>
    <View style={[styles.chips, compact && styles.stacked]}>{sprayServices.map(({ id, label }) => <MotionPressable key={id} disabled={disabled}
      accessibilityRole="checkbox" aria-checked={value[id].enabled} accessibilityState={{ checked: value[id].enabled }}
      style={[styles.chip, value[id].enabled && styles.selected]} onPress={() => update(id, { enabled: !value[id].enabled })}>
      <Text style={[styles.chipText, value[id].enabled && styles.selectedText]}>{value[id].enabled ? '✓ ' : ''}{label}</Text>
    </MotionPressable>)}</View>
    {rates && sprayServices.filter(({ id }) => value[id].enabled).map(({ id, label }) => <View key={id} style={styles.form}>
      <Text style={styles.label}>{label} rate (₹ per acre)</Text>
      <AppTextInput accessibilityLabel={`${label} rate per acre`} value={value[id].rate} editable={!disabled}
        onChangeText={(rate) => update(id, { rate })} keyboardType="number-pad" placeholder="Enter amount" style={styles.input} />
    </View>)}
  </View>;
}

export default function SprayServiceEditor({ operator, onCancel, onSave }: {
  operator: SprayOperator;
  onCancel: () => void;
  onSave: (values: ServiceValues) => Promise<void>;
}) {
  const [draft, setDraft] = useState(() => sprayServiceDraft(operator));
  const [radius, setRadius] = useState(String(operator.serviceRadiusKm));
  const [customRadius, setCustomRadius] = useState(!['10', '15', '25'].includes(String(operator.serviceRadiusKm)));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const lock = useRef(false);

  async function save() {
    if (lock.current) return;
    const values = /^\d+$/.test(radius) ? sprayServiceValues(draft, Number(radius), operator) : null;
    if (!values) {
      setError('Select at least one service, enter a whole-rupee rate of 1–100,000 for each, and a radius of 1–500 km.');
      return;
    }
    lock.current = true;
    setSaving(true);
    setError('');
    try {
      await onSave(values);
    } catch (err) {
      setError(userFacingError(err, 'Could not save your spray service. Please try again.'));
    } finally {
      lock.current = false;
      setSaving(false);
    }
  }

  return <View style={styles.form}>
    <SprayServiceFields value={draft} onChange={setDraft} disabled={saving} />
    <Text style={styles.label}>Travel radius</Text>
    <View style={styles.chips}>{['10', '15', '25', 'Other'].map((value) => {
      const selected = value === 'Other' ? customRadius : !customRadius && radius === value;
      return <MotionPressable key={value} disabled={saving} accessibilityRole="radio" aria-checked={selected} accessibilityState={{ checked: selected }}
        style={[styles.chip, selected && styles.selected]} onPress={() => {
          setCustomRadius(value === 'Other');
          if (value !== 'Other') setRadius(value);
          else if (!customRadius) setRadius('');
        }}>
        <Text style={[styles.chipText, selected && styles.selectedText]}>{value === 'Other' ? value : value + ' km'}</Text>
      </MotionPressable>;
    })}</View>
    {customRadius && <AppTextInput accessibilityLabel="Travel radius in kilometres" value={radius}
      onChangeText={setRadius} keyboardType="number-pad" editable={!saving} placeholder="Enter km" style={styles.input} />}
    {!!error && <InlineNotice tone="danger"><Text>{error}</Text></InlineNotice>}
    <View style={styles.actions}>
      <SecondaryButton label="Cancel" disabled={saving} onPress={onCancel} />
      <PrimaryButton label="Save changes" loading={saving} onPress={() => { void save(); }} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  form: { gap: spacing.sm },
  stacked: { flexDirection: 'column', alignItems: 'stretch' },
  label: { color: colors.text, fontSize: 14, fontWeight: '700', marginTop: spacing.sm },
  input: { minHeight: 50, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, paddingHorizontal: spacing.md, color: colors.text, backgroundColor: colors.surface, fontSize: 16 },
  hint: { color: colors.muted, fontSize: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { minHeight: 48, justifyContent: 'center', paddingHorizontal: spacing.md, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border },
  selected: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  chipText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  selectedText: { color: colors.primary },
  actions: { gap: spacing.sm, marginTop: spacing.sm },
});
