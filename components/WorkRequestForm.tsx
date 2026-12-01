import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AppTextInput from './AppTextInput';
import Text from './AppText';
import type { FarmLocation } from '../api/profile';
import { createRequest, fetchRequestOptions } from '../api/requests';
import type { LabourRequest } from '../api/requests';
import type { WorkerProfile } from '../api/workers';
import { colors } from '../theme';

type Props = {
  farmerId: string;
  farms: FarmLocation[];
  homeLocation: { address: string; latitude: number | null; longitude: number | null };
  selectedWorkers: WorkerProfile[];
  initialDates: { from: string; to: string };
  onBackToSearch: () => void;
  onRequestCreated: () => void | Promise<void>;
  onViewRequests: () => void;
};

const FALLBACK_WORK_TYPES = ['Seed sowing', 'Weeding (removing weeds)', 'Applying fertilizer', 'Harvesting crops', 'Other farm work'];
const FALLBACK_CROPS = [
  'Vegetables', 'Paddy (Rice)', 'Soybean', 'Maize (Corn)', 'Turmeric', 'Millets', 'Wheat', 'Cotton',
  'Groundnut (Peanut)', 'Sunflower', 'Chilli', 'Onion', 'Tomato', 'Banana', 'Sugarcane',
  'Chickpea (Gram)', 'Other crop',
];
const PAY_OPTIONS = ['300', '400', '500', '600', '800', '1000'];

function friendlyWorkLabel(value: string): string {
  return ({
    'Weeding (removing weeds)': 'Remove weeds',
    'Applying fertilizer': 'Give fertilizer',
    'Harvesting crops': 'Harvest crops',
    'Other farm work': 'Other work',
  } as Record<string, string>)[value] ?? value;
}

function friendlyCropLabel(value: string): string {
  return value === 'Other crop' ? 'Other crop' : value;
}

function isValidDateKey(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

function dateKeysBetween(from: string, to: string): string[] {
  if (!isValidDateKey(from) || !isValidDateKey(to) || to < from) return [];
  const [year, month, day] = from.split('-').map(Number);
  const current = new Date(year, month - 1, day);
  const [endYear, endMonth, endDay] = to.split('-').map(Number);
  const end = new Date(endYear, endMonth - 1, endDay);
  const dates: string[] = [];
  while (current <= end && dates.length <= 31) {
    dates.push(`${current.getFullYear()}-${String(current.getMonth() + 1).padStart(2, '0')}-${String(current.getDate()).padStart(2, '0')}`);
    current.setDate(current.getDate() + 1);
  }
  return dates;
}

function formatDate(value: string): string {
  if (!isValidDateKey(value)) return value;
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function Icon({ name, size = 20, color = colors.text }: {
  name: keyof typeof Ionicons.glyphMap;
  size?: number;
  color?: string;
}) {
  return <Ionicons name={name} size={size} color={color} />;
}

export default function WorkRequestForm({
  farmerId,
  farms,
  homeLocation,
  selectedWorkers,
  initialDates,
  onBackToSearch,
  onRequestCreated,
  onViewRequests,
}: Props) {
  const initialFarm = farms[0] ?? null;
  const [workType, setWorkType] = useState('');
  const [customWorkType, setCustomWorkType] = useState('');
  const [crop, setCrop] = useState(initialFarm?.crop ?? '');
  const [customCrop, setCustomCrop] = useState('');
  const [farmLocationId, setFarmLocationId] = useState<string | null>(initialFarm?.id ?? null);
  const [area, setArea] = useState(initialFarm?.address || homeLocation.address);
  const selectedCapacity = selectedWorkers.reduce((total, worker) => total + (worker.groupSize ?? 1), 0);
  const [people, setPeople] = useState(String(Math.min(Math.max(selectedCapacity, 1), 100)));
  const [pay, setPay] = useState('');
  const [customPay, setCustomPay] = useState('');
  const [step, setStep] = useState<'details' | 'review'>('details');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [createdRequest, setCreatedRequest] = useState<LabourRequest | null>(null);
  const [workOptions, setWorkOptions] = useState(FALLBACK_WORK_TYPES);
  const [cropOptions, setCropOptions] = useState(FALLBACK_CROPS);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');
  const effectiveWorkType = workType === 'Other farm work' ? customWorkType : workType;
  const effectiveCrop = crop === 'Other crop' ? customCrop : crop;
  const peopleNeeded = Number(people);
  const payPerDay = Number(pay === 'other' ? customPay : pay);
  const requestDays = dateKeysBetween(initialDates.from, initialDates.to);
  const dayCount = requestDays.length;
  const estimatedTotal = peopleNeeded * dayCount * payPerDay;

  useEffect(() => {
    let active = true;
    fetchRequestOptions(farmerId)
      .then((options) => {
        if (!active) return;
        const allowedWorkTypes = new Set(FALLBACK_WORK_TYPES);
        setWorkOptions([...new Set([...FALLBACK_WORK_TYPES, ...options.workTypes.filter((option) => allowedWorkTypes.has(option))])]);
        setCropOptions([...new Set([...FALLBACK_CROPS, ...options.crops.filter(Boolean), ...(initialFarm?.crop ? [initialFarm.crop] : [])])]);
        setOptionsError('');
      })
      .catch(() => {
        if (active) setOptionsError('Showing standard farm options. You can still choose Other.');
      })
      .finally(() => { if (active) setOptionsLoading(false); });
    return () => { active = false; };
  }, [farmerId, initialFarm?.crop]);

  function validateDetails(): boolean {
    const work = effectiveWorkType.trim();
    const selectedCrop = effectiveCrop.trim();
    const farmArea = area.trim();
    if (!work || !selectedCrop || !farmArea) {
      setError('Choose the work, crop, and farm location. Select Other when you need to enter a custom value.');
      return false;
    }
    if (work.length > 80 || selectedCrop.length > 80 || farmArea.length > 160
      || work.length + selectedCrop.length + 1 > 160) {
      setError('Work and crop must each be 80 characters or fewer and location 160 or fewer.');
      return false;
    }
    if (dayCount < 1 || dayCount > 31) {
      setError('Choose a valid date range of 31 days or fewer from Find workers.');
      return false;
    }
    if (!Number.isInteger(peopleNeeded) || peopleNeeded < 1 || peopleNeeded > 100) {
      setError('People needed must be a whole number between 1 and 100.');
      return false;
    }
    if (peopleNeeded > selectedCapacity) {
      setError(`The selected groups have capacity for ${selectedCapacity} people. Select more groups or lower the people needed.`);
      return false;
    }
    if (!Number.isInteger(payPerDay) || payPerDay < 1 || payPerDay > 100000) {
      setError('Daily pay must be a whole number between ₹1 and ₹100,000 per worker.');
      return false;
    }
    const unavailableWorker = selectedWorkers.find((worker) =>
      requestDays.some((date) => !worker.availableDates.includes(date)));
    if (unavailableWorker) {
      setError(`${unavailableWorker.name} is not available for every selected date. Go back and update the dates or workers.`);
      return false;
    }
    setError('');
    return true;
  }

  async function submitRequest() {
    if (!validateDetails()) return;
    const work = effectiveWorkType.trim();
    const selectedCrop = effectiveCrop.trim();
    const farmArea = area.trim();
    setSubmitting(true);
    try {
      const request = await createRequest({
        title: `${selectedCrop} ${work}`,
        workType: work,
        crop: selectedCrop,
        farmLocationId,
        area: farmArea,
        startDate: initialDates.from,
        endDate: initialDates.to,
        peopleNeeded,
        payPerDay,
        farmerId,
        workerIds: selectedWorkers.map((worker) => worker.id),
      });
      setCreatedRequest(request);
      await onRequestCreated();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not send the request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  if (createdRequest) {
    return <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <Pressable style={styles.backButton} onPress={onBackToSearch} accessibilityRole="button" accessibilityLabel="Back to worker search">
          <Icon name="chevron-back" />
          <Text style={styles.backText}>Find workers</Text>
        </Pressable>
        <View style={styles.successCard}>
          <View style={styles.successIcon}><Icon name="checkmark" size={30} color={colors.success} /></View>
          <Text style={styles.title}>Request sent</Text>
          <Text style={styles.subtitle}>Your selected workers can now see this work request.</Text>
          <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Work</Text><Text style={styles.summaryValue}>{createdRequest.workType}</Text></View>
          <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Crop</Text><Text style={styles.summaryValue}>{createdRequest.crop}</Text></View>
          <View style={styles.summaryRow}><Text style={styles.summaryLabel}>People</Text><Text style={styles.summaryValue}>{createdRequest.peopleNeeded}</Text></View>
          <View style={styles.summaryRow}><Text style={styles.summaryLabel}>Dates</Text><Text style={styles.summaryValue}>{formatDate(createdRequest.startDate)} – {formatDate(createdRequest.endDate)}</Text></View>
        </View>
      </ScrollView>
      <View style={styles.footer}>
        <Pressable style={styles.primaryButton} onPress={onViewRequests} accessibilityRole="button">
          <Text style={styles.primaryButtonText}>View request</Text>
          <Icon name="arrow-forward" color="#FFFFFF" />
        </Pressable>
        <Pressable style={styles.secondaryButton} onPress={onBackToSearch} accessibilityRole="button">
          <Text style={styles.secondaryButtonText}>Back to workers</Text>
        </Pressable>
      </View>
    </View>;
  }

  if (step === 'review') {
    const selectedFarm = farms.find((farm) => farm.id === farmLocationId);
    return <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.reviewHeader}>
          <Pressable
            style={styles.backButton}
            onPress={() => { setError(''); setStep('details'); }}
            accessibilityRole="button"
            accessibilityLabel="Edit request details"
          >
            <Icon name="chevron-back" />
          </Pressable>
          <Text style={styles.reviewTitle}>Review request</Text>
        </View>

        <View style={styles.reviewCard}>
          {selectedWorkers.map((worker, index) => {
            const groupSize = worker.groupSize ?? 1;
            return <View key={worker.id} style={[styles.reviewRow, index > 0 && styles.reviewRowDivider]}>
              <Icon name={groupSize === 1 ? 'person-outline' : 'people-outline'} size={19} color={colors.muted} />
              <Text style={styles.reviewLabel}>{worker.groupName || worker.name} · {groupSize === 1 ? 'solo' : `${groupSize} people`}</Text>
              <Text style={styles.reviewValue}>{groupSize}</Text>
            </View>;
          })}
        </View>

        <View style={styles.reviewCard}>
          <ReviewRow icon="calendar-outline" label="Dates" value={`${formatDate(initialDates.from)} – ${formatDate(initialDates.to)}`} />
          <ReviewRow icon="list-outline" label="Work" value={effectiveWorkType.trim()} />
          <ReviewRow icon="leaf-outline" label="Crop" value={effectiveCrop.trim()} />
          <ReviewRow icon="location-outline" label={selectedFarm?.name || 'Farm'} value={area.trim()} />
        </View>

        <View style={styles.costCard}>
          <Text style={styles.costFormula}>{peopleNeeded} {peopleNeeded === 1 ? 'person' : 'people'} × {dayCount} {dayCount === 1 ? 'day' : 'days'} × ₹{payPerDay}</Text>
          <Text style={styles.costTotal}>₹{estimatedTotal.toLocaleString('en-IN')}</Text>
          <Text style={styles.costNote}>Paid in cash to workers. Nothing to pay in the app.</Text>
        </View>

        <View style={styles.replyNotice}>
          <Icon name="time-outline" size={18} color={colors.muted} />
          <Text style={styles.replyText}>They have 6 hours to reply.</Text>
        </View>
        {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
      </ScrollView>
      <View style={styles.footer}>
        <Pressable
          style={[styles.primaryButton, submitting && styles.buttonDisabled]}
          onPress={() => { void submitRequest(); }}
          disabled={submitting}
          accessibilityRole="button"
        >
          {submitting && <ActivityIndicator color="#FFFFFF" />}
          <Text style={styles.primaryButtonText}>{submitting ? 'Sending request…' : `Send request to ${selectedWorkers.length}`}</Text>
        </Pressable>
      </View>
    </View>;
  }

  return <View style={styles.page}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <Pressable style={styles.backButton} onPress={onBackToSearch} accessibilityRole="button" accessibilityLabel="Back to worker search">
        <Icon name="chevron-back" />
        <Text style={styles.backText}>Find workers</Text>
      </Pressable>
      <Text style={styles.title}>Work details</Text>
      <Text style={styles.subtitle}>Send this job to {selectedWorkers.length} selected {selectedWorkers.length === 1 ? 'group' : 'groups'} · {selectedCapacity} people selected.</Text>

      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>Selected workers</Text>
        {selectedWorkers.map((worker) => <View key={worker.id} style={styles.workerRow}>
          <View style={styles.workerAvatar}><Text style={styles.avatarText}>{worker.name.trim().charAt(0).toUpperCase() || '?'}</Text></View>
          <View style={styles.workerCopy}>
            <Text style={styles.workerName}>{worker.name}</Text>
            <Text style={styles.workerMeta}>{worker.groupSize ?? 1} {(worker.groupSize ?? 1) === 1 ? 'person' : 'people'} · {worker.area}</Text>
          </View>
        </View>)}
      </View>

      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>What work is needed?</Text>
        <View style={styles.selectionHeader}><View style={styles.selectionIcon}><Icon name="hand-left-outline" size={17} color={colors.primary} /></View><View style={styles.selectionHeaderCopy}><Text style={styles.selectionTitle}>Work needed</Text><Text style={styles.selectionHint}>Tap one option</Text></View>{workType && <Text style={styles.selectedValue}>{friendlyWorkLabel(workType)}</Text>}</View>
        <View style={styles.choiceRow}>
          {workOptions.map((option) => <Pressable key={option} style={[styles.choice, workType === option && styles.choiceSelected]} onPress={() => setWorkType(option)} accessibilityRole="radio" accessibilityState={{ selected: workType === option }}>
            {workType === option && <Icon name="checkmark" size={14} color="#FFFFFF" />}
            <Text style={[styles.choiceText, workType === option && styles.choiceTextSelected]}>{friendlyWorkLabel(option)}</Text>
          </Pressable>)}
        </View>
        {workType === 'Other farm work' && <Field label="Tell us the work" value={customWorkType} onChangeText={setCustomWorkType} placeholder="For example: bund repair" />}
        <View style={styles.selectionHeader}><View style={styles.selectionIcon}><Icon name="leaf-outline" size={17} color={colors.primary} /></View><View style={styles.selectionHeaderCopy}><Text style={styles.selectionTitle}>Crop</Text><Text style={styles.selectionHint}>Tap the crop in your field</Text></View>{crop && <Text style={styles.selectedValue}>{friendlyCropLabel(crop)}</Text>}</View>
        <View style={styles.choiceRow}>
          {cropOptions.map((option) => <Pressable key={option} style={[styles.choice, crop === option && styles.choiceSelected]} onPress={() => setCrop(option)} accessibilityRole="radio" accessibilityState={{ selected: crop === option }}>
            {crop === option && <Icon name="checkmark" size={14} color="#FFFFFF" />}
            <Text style={[styles.choiceText, crop === option && styles.choiceTextSelected]}>{friendlyCropLabel(option)}</Text>
          </Pressable>)}
        </View>
        {crop === 'Other crop' && <Field label="Tell us the crop" value={customCrop} onChangeText={setCustomCrop} placeholder="For example: tomato" />}
        {optionsLoading && <Text style={styles.optionsHint}>Loading your farm options…</Text>}
        {!!optionsError && <Text style={styles.optionsHint}>{optionsError}</Text>}
      </View>

      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>Where and when?</Text>
        {farms.length > 0 && <View style={styles.farmChoices}>
          {farms.map((farm) => <Pressable
            key={farm.id}
            style={[styles.farmChoice, farmLocationId === farm.id && styles.farmChoiceSelected]}
            onPress={() => {
              setFarmLocationId(farm.id);
              setArea(farm.address);
              if (!crop && farm.crop) setCrop(farm.crop);
            }}
            accessibilityRole="radio"
            accessibilityState={{ selected: farmLocationId === farm.id }}
          >
            <Icon name="location-outline" color={farmLocationId === farm.id ? colors.primary : colors.muted} />
            <View style={styles.farmCopy}>
              <Text style={styles.farmName}>{farm.name}</Text>
              <Text style={styles.farmAddress}>{farm.address}</Text>
            </View>
            {farmLocationId === farm.id && <Icon name="checkmark-circle" color={colors.primary} />}
          </Pressable>)}
        </View>}
        <Field label="Farm location" value={area} onChangeText={(value) => { setArea(value); setFarmLocationId(null); }} placeholder="Enter farm location" />
        <View style={styles.dateCard}>
          <Icon name="calendar-outline" color={colors.primary} />
          <Text style={styles.dateText}>{formatDate(initialDates.from)} – {formatDate(initialDates.to)}</Text>
          <Text style={styles.dateHint}>From your search</Text>
        </View>
      </View>

      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>People and pay</Text>
        <Text style={styles.fieldLabel}>How many people do you need?</Text>
        <View style={styles.choiceRow}>
          {Array.from({ length: Math.min(selectedCapacity, 6) }, (_, index) => String(index + 1)).map((option) => <Pressable key={option} style={[styles.choice, people === option && styles.choiceSelected]} onPress={() => setPeople(option)} accessibilityRole="radio" accessibilityState={{ selected: people === option }}>
            <Text style={[styles.choiceText, people === option && styles.choiceTextSelected]}>{option} {option === '1' ? 'person' : 'people'}</Text>
          </Pressable>)}
          {selectedCapacity > 6 && <Pressable style={[styles.choice, people === String(selectedCapacity) && styles.choiceSelected]} onPress={() => setPeople(String(selectedCapacity))} accessibilityRole="radio" accessibilityState={{ selected: people === String(selectedCapacity) }}>
            <Text style={[styles.choiceText, people === String(selectedCapacity) && styles.choiceTextSelected]}>All {selectedCapacity}</Text>
          </Pressable>}
        </View>
        <Text style={styles.fieldLabel}>Pay per worker per day</Text>
        <View style={styles.choiceRow}>
          {PAY_OPTIONS.map((option) => <Pressable key={option} style={[styles.choice, pay === option && styles.choiceSelected]} onPress={() => setPay(option)} accessibilityRole="radio" accessibilityState={{ selected: pay === option }}>
            <Text style={[styles.choiceText, pay === option && styles.choiceTextSelected]}>₹{option}</Text>
          </Pressable>)}
          <Pressable style={[styles.choice, pay === 'other' && styles.choiceSelected]} onPress={() => setPay('other')} accessibilityRole="radio" accessibilityState={{ selected: pay === 'other' }}>
            <Text style={[styles.choiceText, pay === 'other' && styles.choiceTextSelected]}>Other amount</Text>
          </Pressable>
        </View>
        {pay === 'other' && <Field label="Enter daily pay (₹)" value={customPay} onChangeText={setCustomPay} placeholder="For example: 550" keyboardType="number-pad" />}
        {Number.isInteger(peopleNeeded) && peopleNeeded > 0 && Number.isInteger(payPerDay) && payPerDay > 0 && dayCount > 0
          && <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>{peopleNeeded} people × {dayCount} {dayCount === 1 ? 'day' : 'days'} × ₹{payPerDay}</Text>
            <Text style={styles.totalValue}>₹{estimatedTotal.toLocaleString('en-IN')}</Text>
          </View>}
      </View>
      {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
    </ScrollView>
    <View style={styles.footer}>
      <Pressable style={styles.primaryButton} onPress={() => { if (validateDetails()) setStep('review'); }} accessibilityRole="button">
        <Text style={styles.primaryButtonText}>Review request</Text>
      </Pressable>
    </View>
  </View>;
}

function Field({ label, value, onChangeText, placeholder, keyboardType }: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'number-pad';
}) {
  return <View style={styles.field}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <AppTextInput
      style={styles.input}
      value={value}
      onChangeText={(value) => { onChangeText(value); }}
      placeholder={placeholder}
      placeholderTextColor={colors.muted}
      keyboardType={keyboardType}
    />
  </View>;
}

function ReviewRow({ icon, label, value }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
}) {
  return <View style={styles.reviewRowDivider}>
    <View style={styles.reviewRow}>
      <Icon name={icon} size={19} color={colors.muted} />
      <Text style={styles.reviewLabel}>{label}</Text>
      <Text style={styles.reviewValue}>{value}</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 24 },
  backButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, marginBottom: 12 },
  backText: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  title: { color: colors.text, fontSize: 27, fontWeight: '800', letterSpacing: -0.5 },
  subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 5, marginBottom: 15 },
  sectionCard: { padding: 16, marginBottom: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 20, backgroundColor: colors.surface },
  sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginBottom: 12 },
  workerRow: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  workerAvatar: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: colors.surfaceMuted },
  avatarText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  workerCopy: { flex: 1, minWidth: 0 },
  workerName: { color: colors.text, fontSize: 14, fontWeight: '700' },
  workerMeta: { color: colors.muted, fontSize: 12, marginTop: 2 },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 12 },
  choice: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceMuted },
  choiceSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  choiceText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  choiceTextSelected: { color: '#FFFFFF', fontWeight: '800' },
  selectionHeader: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 9, padding: 8, marginBottom: 9, borderRadius: 14, backgroundColor: colors.primarySoft },
  selectionIcon: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: colors.surface },
  selectionHeaderCopy: { flex: 1 },
  selectionTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  selectionHint: { color: colors.muted, fontSize: 10, marginTop: 1 },
  selectedValue: { maxWidth: '42%', color: colors.primary, fontSize: 11, fontWeight: '800', textAlign: 'right' },
  field: { marginBottom: 12 },
  fieldLabel: { color: colors.muted, fontSize: 12, fontWeight: '700', marginBottom: 6 },
  optionsHint: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 2 },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.surface, paddingHorizontal: 13, color: colors.text, fontSize: 15 },
  farmChoices: { gap: 7, marginBottom: 12 },
  farmChoice: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 11, borderWidth: 1, borderColor: colors.border, borderRadius: 14 },
  farmChoiceSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  farmCopy: { flex: 1, minWidth: 0 },
  farmName: { color: colors.text, fontSize: 13, fontWeight: '700' },
  farmAddress: { color: colors.muted, fontSize: 11, marginTop: 2 },
  dateCard: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: 13, backgroundColor: colors.primarySoft },
  dateText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  dateHint: { color: colors.muted, fontSize: 11, marginLeft: 'auto' },
  reviewHeader: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  reviewTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  reviewCard: { paddingHorizontal: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 20, backgroundColor: colors.surface },
  reviewRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10 },
  reviewRowDivider: { borderTopWidth: 1, borderTopColor: colors.surfaceMuted },
  reviewLabel: { flex: 1, color: colors.muted, fontSize: 14 },
  reviewValue: { maxWidth: '55%', color: colors.text, fontSize: 14, fontWeight: '700', textAlign: 'right' },
  costCard: { padding: 16, marginBottom: 10, borderWidth: 1, borderColor: colors.surfaceMuted, borderRadius: 20, backgroundColor: colors.screenTop },
  costFormula: { color: colors.muted, fontSize: 14 },
  costTotal: { color: colors.text, fontSize: 28, fontWeight: '800', marginTop: 4 },
  costNote: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 5 },
  replyNotice: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 3 },
  replyText: { color: colors.muted, fontSize: 13 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  totalLabel: { color: colors.muted, fontSize: 12, flex: 1 },
  totalValue: { color: colors.text, fontSize: 16, fontWeight: '800' },
  errorText: { color: colors.danger, fontSize: 13, lineHeight: 19, textAlign: 'center', marginVertical: 8 },
  footer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  primaryButton: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 16, borderRadius: 28, backgroundColor: colors.primary },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  secondaryButton: { minHeight: 42, alignItems: 'center', justifyContent: 'center' },
  secondaryButtonText: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  buttonDisabled: { opacity: 0.65 },
  successCard: { alignItems: 'center', padding: 22, marginTop: 20, borderWidth: 1, borderColor: colors.border, borderRadius: 22, backgroundColor: colors.surface },
  successIcon: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center', marginBottom: 12, borderRadius: 29, backgroundColor: colors.successSoft },
  summaryRow: { width: '100%', flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border },
  summaryLabel: { color: colors.muted, fontSize: 13 },
  summaryValue: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'right' },
});
