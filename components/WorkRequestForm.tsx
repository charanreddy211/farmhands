import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import AppTextInput from './AppTextInput';
import Text from './AppText';
import type { FarmLocation } from '../api/profile';
import { createIdempotencyKey, createRequest, fetchRequestOptions } from '../api/requests';
import type { LabourRequest } from '../api/requests';
import type { WorkerProfile } from '../api/workers';
import { colors, radii, shadows, spacing } from '../theme';
import { FieldError, MotionPressable, ScreenReveal } from './ui';
import FarmSelector, { hasFarmPin } from './FarmSelector';
import MyFarmsScreen from './MyFarmsScreen';

const Pressable = MotionPressable;

type Props = {
  farmerId: string;
  farms: FarmLocation[];
  initialFarmId: string | null;
  onFarmsChange: (farms: FarmLocation[]) => void;
  onChangeSearchFarm: (farm: FarmLocation) => void;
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
  initialFarmId,
  onFarmsChange,
  onChangeSearchFarm,
  homeLocation,
  selectedWorkers,
  initialDates,
  onBackToSearch,
  onRequestCreated,
  onViewRequests,
}: Props) {
  const initialFarm = farms.find((farm) => farm.id === initialFarmId && hasFarmPin(farm)) ?? null;
  const [managingFarms, setManagingFarms] = useState(false);
  const [workType, setWorkType] = useState('');
  const [customWorkType, setCustomWorkType] = useState('');
  const [crop, setCrop] = useState(initialFarm?.crop ?? '');
  const [customCrop, setCustomCrop] = useState('');
  const [farmLocationId, setFarmLocationId] = useState<string | null>(initialFarm?.id ?? null);
  const [area, setArea] = useState(initialFarm?.address || '');
  const selectedCapacity = selectedWorkers.reduce((total, worker) => total + (worker.groupSize ?? 1), 0);
  const [people, setPeople] = useState(String(Math.min(Math.max(selectedCapacity, 1), 100)));
  const [pay, setPay] = useState('');
  const [customPay, setCustomPay] = useState('');
  const [step, setStep] = useState<'details' | 'review'>('details');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [createdRequest, setCreatedRequest] = useState<LabourRequest | null>(null);
  const submitIdempotencyKey = useRef<string | null>(null);
  const [workOptions, setWorkOptions] = useState(FALLBACK_WORK_TYPES);
  const [cropOptions, setCropOptions] = useState(FALLBACK_CROPS);
  const [showAllCrops, setShowAllCrops] = useState(false);
  const [optionsLoading, setOptionsLoading] = useState(true);
  const [optionsError, setOptionsError] = useState('');
  const effectiveWorkType = workType === 'Other farm work' ? customWorkType : workType;
  const effectiveCrop = crop === 'Other crop' ? customCrop : crop;
  const peopleNeeded = Number(people);
  const payPerDay = Number(pay === 'other' ? customPay : pay);
  const requestDays = dateKeysBetween(initialDates.from, initialDates.to);
  const dayCount = requestDays.length;
  const estimatedTotal = peopleNeeded * dayCount * payPerDay;
  const initialCropOptions = cropOptions.slice(0, 8);
  const visibleCropOptions = showAllCrops || cropOptions.length <= 8
    ? cropOptions
    : Array.from(new Set([...initialCropOptions, ...(crop && !initialCropOptions.includes(crop) ? [crop] : [])]));

  function clearFieldError(field: string) {
    setError('');
    setFieldErrors((current) => {
      if (!current[field]) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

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
    const nextFieldErrors: Record<string, string> = {};
    if (!work) nextFieldErrors.work = 'Choose the type of work.';
    if (workType === 'Other farm work' && !customWorkType.trim()) nextFieldErrors.customWork = 'Tell us what work is needed.';
    if (!selectedCrop) nextFieldErrors.crop = 'Choose the crop.';
    if (crop === 'Other crop' && !customCrop.trim()) nextFieldErrors.customCrop = 'Tell us which crop you are growing.';
    if (!farmLocationId || !farms.some((farm) => farm.id === farmLocationId && hasFarmPin(farm))) nextFieldErrors.area = 'Choose a saved farm with a map pin.';
    if (work.length > 80 || selectedCrop.length > 80 || farmArea.length > 160
      || work.length + selectedCrop.length + 1 > 160) {
      if (work.length > 80 || work.length + selectedCrop.length + 1 > 160) nextFieldErrors.work = 'Keep the work description under 80 characters.';
      if (selectedCrop.length > 80 || work.length + selectedCrop.length + 1 > 160) nextFieldErrors.crop = 'Keep the crop name under 80 characters.';
      if (farmArea.length > 160) nextFieldErrors.area = 'Keep the farm location under 160 characters.';
    }
    if (dayCount < 1 || dayCount > 31) {
      setError('Choose a valid date range of 31 days or fewer from Find workers.');
      setFieldErrors(nextFieldErrors);
      return false;
    }
    if (!Number.isInteger(peopleNeeded) || peopleNeeded < 1 || peopleNeeded > 100) nextFieldErrors.people = 'Enter between 1 and 100 people.';
    if (peopleNeeded > selectedCapacity) {
      setError(`The selected groups have capacity for ${selectedCapacity} people. Select more groups or lower the people needed.`);
      setFieldErrors(nextFieldErrors);
      return false;
    }
    if (!Number.isInteger(payPerDay) || payPerDay < 1 || payPerDay > 100000) nextFieldErrors.pay = 'Enter a whole-number daily pay from ₹1 to ₹100,000.';
    const unavailableWorker = selectedWorkers.find((worker) =>
      requestDays.some((date) => !worker.availableDates.includes(date)));
    if (unavailableWorker) {
      setError(`${unavailableWorker.name} is not available for every selected date. Go back and update the dates or workers.`);
      setFieldErrors(nextFieldErrors);
      return false;
    }
    setFieldErrors(nextFieldErrors);
    if (Object.keys(nextFieldErrors).length) {
      // Each invalid input renders its own message beside the field. Avoid a
      // second generic banner that repeats the same problem on small screens.
      setError('');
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
      const idempotencyKey = submitIdempotencyKey.current
        ?? (submitIdempotencyKey.current = createIdempotencyKey('request-create'));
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
      }, idempotencyKey);
      setCreatedRequest(request);
      submitIdempotencyKey.current = null;
      await onRequestCreated();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not send the request. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }

  function selectFarm(farm: FarmLocation) {
    if (farm.id !== initialFarmId) {
      // Availability and distance were calculated from the previous field.
      onChangeSearchFarm(farm);
      return;
    }
    setFarmLocationId(farm.id);
    setArea(farm.address);
    if (farm.crop) setCrop(farm.crop);
    clearFieldError('area');
    setManagingFarms(false);
  }

  if (managingFarms) return <MyFarmsScreen farmerId={farmerId} farms={farms}
    onFarmsChange={onFarmsChange} onBack={() => setManagingFarms(false)} onSelect={selectFarm} />;

  if (createdRequest) {
    return <View style={styles.page}>
      <ScrollView contentContainerStyle={[styles.content, styles.successContent]} showsVerticalScrollIndicator={false}>
        <ScreenReveal>
        <Pressable style={styles.backButton} onPress={onBackToSearch} accessibilityRole="button" accessibilityLabel="Back to worker search">
          <Icon name="chevron-back" color={colors.primary} />
          <Text style={styles.backText}>Find workers</Text>
        </Pressable>
        <LinearGradient colors={[colors.primaryDark, colors.primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.successHero}>
          <View style={styles.successIcon}><Icon name="checkmark" size={30} color={colors.success} /></View>
          <Text style={styles.successEyebrow}>REQUEST SENT</Text>
          <Text style={styles.successTitle}>Workers have been notified</Text>
          <Text style={styles.successSubtitle}>Your selected workers can now see the job and send their reply.</Text>
        </LinearGradient>

        <View style={styles.successCard}>
          <View style={styles.successCardHeader}><View><Text style={styles.successCardTitle}>Your request</Text><Text style={styles.successCardHint}>Check the details you sent</Text></View><View style={styles.sentBadge}><Icon name="checkmark-circle" size={15} color={colors.success} /><Text style={styles.sentBadgeText}>Sent</Text></View></View>
          <SuccessSummaryRow icon="hand-left-outline" label="Work" value={createdRequest.workType} />
          <SuccessSummaryRow icon="leaf-outline" label="Crop" value={createdRequest.crop} />
          <SuccessSummaryRow icon="people-outline" label="Workers" value={`${createdRequest.peopleNeeded} ${createdRequest.peopleNeeded === 1 ? 'person' : 'people'}`} />
          <SuccessSummaryRow icon="calendar-outline" label="Dates" value={`${formatDate(createdRequest.startDate)}${createdRequest.startDate === createdRequest.endDate ? '' : ` – ${formatDate(createdRequest.endDate)}`}`} />
          <SuccessSummaryRow icon="cash-outline" label="Daily pay" value={`₹${createdRequest.payPerDay} per worker`} last />
        </View>

        <View style={styles.nextStepsCard}>
          <Text style={styles.nextStepsTitle}>What happens next?</Text>
          <View style={styles.nextStep}><View style={styles.nextStepNumber}><Text style={styles.nextStepNumberText}>1</Text></View><View style={styles.nextStepCopy}><Text style={styles.nextStepTitle}>Workers review your request</Text><Text style={styles.nextStepText}>They have up to 6 hours to accept or decline.</Text></View></View>
          <View style={styles.nextStep}><View style={styles.nextStepNumber}><Text style={styles.nextStepNumberText}>2</Text></View><View style={styles.nextStepCopy}><Text style={styles.nextStepTitle}>You get an update</Text><Text style={styles.nextStepText}>Accepted requests will appear in your Bookings tab.</Text></View></View>
          <View style={styles.nextStep}><View style={styles.nextStepNumber}><Text style={styles.nextStepNumberText}>3</Text></View><View style={styles.nextStepCopy}><Text style={styles.nextStepTitle}>Chat after acceptance</Text><Text style={styles.nextStepText}>Confirm the farm location and arrival time together.</Text></View></View>
        </View>
        </ScreenReveal>
      </ScrollView>
      <View style={styles.footer}>
        <Pressable style={({ pressed }) => [styles.primaryButton, pressed && styles.buttonPressed]} onPress={onViewRequests} accessibilityRole="button">
          <Text style={styles.primaryButtonText}>View my requests</Text>
          <Icon name="arrow-forward" color="#FFFFFF" />
        </Pressable>
        <Pressable style={({ pressed }) => [styles.secondaryButton, styles.secondaryAction, pressed && styles.buttonPressed]} onPress={onBackToSearch} accessibilityRole="button">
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
            <Icon name="chevron-back" color={colors.primary} />
          </Pressable>
          <Text style={styles.reviewTitle}>Review request</Text>
        </View>
        <RequestProgress current={2} />
        <Text style={styles.reviewIntro}>Confirm the details below. The request will be sent only after you tap Send request.</Text>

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
          <ReviewRow icon="calendar-outline" label="Dates" value={`${formatDate(initialDates.from)}${initialDates.from === initialDates.to ? '' : ` – ${formatDate(initialDates.to)}`}`} />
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
          testID="work-request-send"
          style={({ pressed }) => [styles.primaryButton, submitting && styles.buttonDisabled, pressed && !submitting && styles.buttonPressed]}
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
        <Icon name="chevron-back" color={colors.primary} />
        <Text style={styles.backText}>Find workers</Text>
      </Pressable>
      <RequestProgress current={1} />
      <Text style={styles.title}>Work details</Text>
      <Text style={styles.subtitle}>Tell the selected worker{selectedWorkers.length === 1 ? '' : 's'} what work you need and when.</Text>

      <View style={styles.sectionCard}>
        <View style={styles.sectionTitleRow}><Text style={styles.sectionTitleCompact}>Selected workers</Text><View style={styles.countBadge}><Text style={styles.countBadgeText}>{selectedWorkers.length} {selectedWorkers.length === 1 ? 'group' : 'groups'}</Text></View></View>
        <Text style={styles.sectionHint}>{selectedCapacity} {selectedCapacity === 1 ? 'person is' : 'people are'} available in these groups.</Text>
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
        <View style={styles.selectionHeader}><View style={styles.selectionIcon}><Icon name="hand-left-outline" size={17} color={colors.primary} /></View><View style={styles.selectionHeaderCopy}><Text style={styles.selectionTitle}>Type of work</Text><Text style={styles.selectionHint}>Choose one</Text></View>{workType && <Text style={styles.selectedValue}>{friendlyWorkLabel(workType)}</Text>}</View>
        <View style={styles.choiceRow}>
          {workOptions.map((option) => <Pressable key={option} style={({ pressed }) => [styles.choice, workType === option && styles.choiceSelected, pressed && styles.choicePressed]} onPress={() => { setWorkType(option); clearFieldError('work'); clearFieldError('customWork'); }} accessibilityRole="radio" accessibilityState={{ selected: workType === option }}>
            {workType === option && <Icon name="checkmark" size={14} color="#FFFFFF" />}
            <Text style={[styles.choiceText, workType === option && styles.choiceTextSelected]}>{friendlyWorkLabel(option)}</Text>
          </Pressable>)}
        </View>
        {!!fieldErrors.work && !workType && <FieldError>{fieldErrors.work}</FieldError>}
        {workType === 'Other farm work' && <Field label="Tell us the work" value={customWorkType} onChangeText={(value) => { setCustomWorkType(value); clearFieldError('customWork'); }} placeholder="For example: bund repair" error={fieldErrors.customWork} />}
        <View style={styles.selectionHeader}><View style={styles.selectionIcon}><Icon name="leaf-outline" size={17} color={colors.primary} /></View><View style={styles.selectionHeaderCopy}><Text style={styles.selectionTitle}>Crop in your field</Text><Text style={styles.selectionHint}>Choose one</Text></View>{crop && <Text style={styles.selectedValue}>{friendlyCropLabel(crop)}</Text>}</View>
        <View style={styles.choiceRow}>
          {visibleCropOptions.map((option) => <Pressable key={option} style={({ pressed }) => [styles.choice, crop === option && styles.choiceSelected, pressed && styles.choicePressed]} onPress={() => { setCrop(option); clearFieldError('crop'); clearFieldError('customCrop'); }} accessibilityRole="radio" accessibilityState={{ selected: crop === option }}>
            {crop === option && <Icon name="checkmark" size={14} color="#FFFFFF" />}
            <Text style={[styles.choiceText, crop === option && styles.choiceTextSelected]}>{friendlyCropLabel(option)}</Text>
          </Pressable>)}
        </View>
        {cropOptions.length > 8 && <Pressable style={({ pressed }) => [styles.showMoreButton, pressed && styles.choicePressed]} onPress={() => setShowAllCrops((value) => !value)} accessibilityRole="button" accessibilityState={{ expanded: showAllCrops }}>
          <Text style={styles.showMoreText}>{showAllCrops ? 'Show fewer crops' : `Show all ${cropOptions.length} crops`}</Text>
          <Icon name={showAllCrops ? 'chevron-up' : 'chevron-down'} size={17} color={colors.primary} />
        </Pressable>}
        {!!fieldErrors.crop && !crop && <FieldError>{fieldErrors.crop}</FieldError>}
        {crop === 'Other crop' && <Field label="Tell us the crop" value={customCrop} onChangeText={(value) => { setCustomCrop(value); clearFieldError('customCrop'); }} placeholder="For example: tomato" error={fieldErrors.customCrop} />}
        {optionsLoading && <Text style={styles.optionsHint}>Loading your farm options…</Text>}
        {!!optionsError && <Text style={styles.optionsHint}>{optionsError}</Text>}
      </View>

      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>Where will the work happen?</Text>
        <FarmSelector farms={farms} selectedId={farmLocationId} onSelect={selectFarm} onManage={() => setManagingFarms(true)} />
        <FieldError>{fieldErrors.area}</FieldError>
        <View style={styles.dateCard}>
          <Icon name="calendar-outline" color={colors.primary} />
          <View style={styles.dateCopy}><Text style={styles.dateLabel}>Work date</Text><Text style={styles.dateText}>{formatDate(initialDates.from)}{initialDates.from === initialDates.to ? '' : ` – ${formatDate(initialDates.to)}`}</Text></View>
          <Text style={styles.dateHint}>From search</Text>
        </View>
      </View>

      <View style={styles.sectionCard}>
        <Text style={styles.sectionTitle}>How many workers and pay?</Text>
        <Text style={styles.fieldLabel}>Number of workers</Text>
        <Text style={styles.fieldHint}>Choose up to {selectedCapacity} {selectedCapacity === 1 ? 'person' : 'people'} from the selected groups.</Text>
        <View style={styles.choiceRow}>
          {Array.from({ length: Math.min(selectedCapacity, 6) }, (_, index) => String(index + 1)).map((option) => <Pressable key={option} style={({ pressed }) => [styles.choice, people === option && styles.choiceSelected, pressed && styles.choicePressed]} onPress={() => { setPeople(option); clearFieldError('people'); }} accessibilityRole="radio" accessibilityState={{ selected: people === option }}>
            <Text style={[styles.choiceText, people === option && styles.choiceTextSelected]}>{option} {option === '1' ? 'person' : 'people'}</Text>
          </Pressable>)}
          {selectedCapacity > 6 && <Pressable style={({ pressed }) => [styles.choice, people === String(selectedCapacity) && styles.choiceSelected, pressed && styles.choicePressed]} onPress={() => { setPeople(String(selectedCapacity)); clearFieldError('people'); }} accessibilityRole="radio" accessibilityState={{ selected: people === String(selectedCapacity) }}>
            <Text style={[styles.choiceText, people === String(selectedCapacity) && styles.choiceTextSelected]}>All {selectedCapacity}</Text>
          </Pressable>}
        </View>
        <Text style={styles.fieldLabel}>Daily pay for each worker</Text>
        <Text style={styles.fieldHint}>Choose the amount you will pay each worker for one day.</Text>
        <View style={styles.choiceRow}>
          {PAY_OPTIONS.map((option) => <Pressable key={option} style={({ pressed }) => [styles.choice, pay === option && styles.choiceSelected, pressed && styles.choicePressed]} onPress={() => { setPay(option); clearFieldError('pay'); }} accessibilityRole="radio" accessibilityState={{ selected: pay === option }}>
            <Text style={[styles.choiceText, pay === option && styles.choiceTextSelected]}>₹{option}</Text>
          </Pressable>)}
          <Pressable style={({ pressed }) => [styles.choice, pay === 'other' && styles.choiceSelected, pressed && styles.choicePressed]} onPress={() => { setPay('other'); clearFieldError('pay'); }} accessibilityRole="radio" accessibilityState={{ selected: pay === 'other' }}>
            <Text style={[styles.choiceText, pay === 'other' && styles.choiceTextSelected]}>Other amount</Text>
          </Pressable>
        </View>
        {pay === 'other' && <Field label="Enter daily pay (₹)" value={customPay} onChangeText={(value) => { setCustomPay(value); clearFieldError('pay'); }} placeholder="For example: 550" keyboardType="number-pad" error={fieldErrors.pay} />}
        {!!fieldErrors.people && <FieldError>{fieldErrors.people}</FieldError>}
        {!!fieldErrors.pay && pay !== 'other' && <FieldError>{fieldErrors.pay}</FieldError>}
        {Number.isInteger(peopleNeeded) && peopleNeeded > 0 && Number.isInteger(payPerDay) && payPerDay > 0 && dayCount > 0
          && <View style={styles.totalRow}>
            <Text style={styles.totalLabel}>{peopleNeeded} people × {dayCount} {dayCount === 1 ? 'day' : 'days'} × ₹{payPerDay}</Text>
            <Text style={styles.totalValue}>₹{estimatedTotal.toLocaleString('en-IN')}</Text>
          </View>}
      </View>
      {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
    </ScrollView>
    <View style={styles.footer}>
        <Pressable testID="work-request-review" style={({ pressed }) => [styles.primaryButton, pressed && styles.buttonPressed]} onPress={() => { if (validateDetails()) setStep('review'); }} accessibilityRole="button">
        <Text style={styles.primaryButtonText}>Review request</Text>
      </Pressable>
    </View>
  </View>;
}

function Field({ label, value, onChangeText, placeholder, keyboardType, error }: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'number-pad';
  error?: string;
}) {
  return <View style={styles.field}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <AppTextInput
      style={[styles.input, Boolean(error) && styles.inputError]}
      value={value}
      onChangeText={(value) => { onChangeText(value); }}
      placeholder={placeholder}
      placeholderTextColor={colors.muted}
      keyboardType={keyboardType}
    />
    <FieldError>{error}</FieldError>
  </View>;
}

function RequestProgress({ current }: { current: 1 | 2 }) {
  const isReview = current === 2;
  return <View
    style={styles.progressCard}
    accessibilityRole="summary"
    accessibilityLabel={`Step ${current} of 2: ${isReview ? 'review and send' : 'add work details'}`}
  >
    <View style={styles.progressHeader}>
      <Text style={styles.progressEyebrow}>STEP {current} OF 2</Text>
      <Text style={styles.progressTitle}>{isReview ? 'Review before sending' : 'Add work details'}</Text>
    </View>
    <View style={styles.progressTrack}>
      <View style={[styles.progressFill, isReview && styles.progressFillComplete]} />
    </View>
    <View style={styles.progressLabels}>
      <Text style={[styles.progressLabel, !isReview && styles.progressLabelActive]}>Details</Text>
      <Text style={[styles.progressLabel, isReview && styles.progressLabelActive]}>Review & send</Text>
    </View>
  </View>;
}

function SuccessSummaryRow({ icon, label, value, last = false }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  value: string;
  last?: boolean;
}) {
  return <View style={[styles.successSummaryRow, !last && styles.successSummaryRowBorder]}>
    <View style={styles.successSummaryIcon}><Icon name={icon} size={16} color={colors.primary} /></View>
    <Text style={styles.summaryLabel}>{label}</Text>
    <Text style={styles.summaryValue} numberOfLines={2}>{value}</Text>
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
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xl },
  successContent: { flexGrow: 1, paddingBottom: 30 },
  backButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, paddingRight: spacing.sm, marginBottom: spacing.md },
  backText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  progressCard: { padding: spacing.md, marginBottom: spacing.xl, borderWidth: 1, borderColor: colors.border, borderRadius: radii.lg, backgroundColor: colors.surface, ...shadows.card },
  progressHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.md },
  progressEyebrow: { color: colors.primary, fontSize: 10, fontWeight: '800', letterSpacing: 0.8 },
  progressTitle: { flex: 1, color: colors.text, fontSize: 12, fontWeight: '700', textAlign: 'right' },
  progressTrack: { height: 7, overflow: 'hidden', borderRadius: radii.pill, backgroundColor: colors.surfaceMuted },
  progressFill: { width: '50%', height: '100%', borderRadius: radii.pill, backgroundColor: colors.primary },
  progressFillComplete: { width: '100%' },
  progressLabels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.sm },
  progressLabel: { color: colors.muted, fontSize: 11, fontWeight: '700' },
  progressLabelActive: { color: colors.text },
  title: { color: colors.text, fontSize: 28, lineHeight: 34, fontWeight: '800', letterSpacing: -0.6 },
  subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 5, marginBottom: spacing.xl },
  sectionCard: { padding: spacing.lg, marginBottom: spacing.lg, borderWidth: 1, borderColor: colors.border, borderRadius: radii.lg, backgroundColor: colors.surface, ...shadows.card },
  sectionTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginBottom: 3 },
  sectionTitle: { color: colors.text, fontSize: 17, lineHeight: 22, fontWeight: '800', marginBottom: spacing.md },
  sectionTitleCompact: { flex: 1, color: colors.text, fontSize: 17, lineHeight: 22, fontWeight: '800' },
  sectionHint: { color: colors.muted, fontSize: 12, lineHeight: 18, marginBottom: 8 },
  countBadge: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: radii.pill, backgroundColor: colors.primarySoft },
  countBadgeText: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  workerRow: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  workerAvatar: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 20, backgroundColor: colors.surfaceMuted },
  avatarText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  workerCopy: { flex: 1, minWidth: 0 },
  workerName: { color: colors.text, fontSize: 14, fontWeight: '700' },
  workerMeta: { color: colors.muted, fontSize: 12, marginTop: 2 },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 12 },
  choice: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceMuted },
  choiceSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  choicePressed: { transform: [{ scale: 0.98 }] },
  choiceText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  choiceTextSelected: { color: '#FFFFFF', fontWeight: '800' },
  selectionHeader: { minHeight: 46, flexDirection: 'row', alignItems: 'center', gap: 9, padding: 8, marginBottom: 9, borderRadius: 14, backgroundColor: colors.primarySoft },
  selectionIcon: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: 10, backgroundColor: colors.surface },
  selectionHeaderCopy: { flex: 1 },
  selectionTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  selectionHint: { color: colors.muted, fontSize: 10, marginTop: 1 },
  selectedValue: { maxWidth: '42%', color: colors.primary, fontSize: 11, fontWeight: '800', textAlign: 'right' },
  showMoreButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: -2, marginBottom: 6, borderRadius: radii.md, backgroundColor: colors.primarySoft },
  showMoreText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  field: { marginBottom: 12 },
  fieldLabel: { color: colors.muted, fontSize: 12, fontWeight: '700', marginBottom: 6 },
  fieldHint: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: -2, marginBottom: 8 },
  optionsHint: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 2 },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: 14, backgroundColor: colors.surface, paddingHorizontal: 13, color: colors.text, fontSize: 15 },
  inputError: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  farmChoices: { gap: 7, marginBottom: 12 },
  farmChoice: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 11, borderWidth: 1, borderColor: colors.border, borderRadius: 14 },
  farmChoiceSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  farmCopy: { flex: 1, minWidth: 0 },
  farmName: { color: colors.text, fontSize: 13, fontWeight: '700' },
  farmAddress: { color: colors.muted, fontSize: 11, marginTop: 2 },
  dateCard: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, borderRadius: 13, backgroundColor: colors.primarySoft },
  dateCopy: { flex: 1, gap: 2 },
  dateLabel: { color: colors.muted, fontSize: 10, fontWeight: '700' },
  dateText: { color: colors.text, fontSize: 13, fontWeight: '800' },
  dateHint: { color: colors.muted, fontSize: 11, marginLeft: 'auto' },
  reviewHeader: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 4 },
  reviewTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  reviewIntro: { color: colors.muted, fontSize: 13, lineHeight: 19, marginBottom: 14 },
  reviewCard: { paddingHorizontal: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radii.lg, backgroundColor: colors.surface, ...shadows.card },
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
  buttonPressed: { transform: [{ scale: 0.98 }] },
  successHero: { alignItems: 'center', paddingHorizontal: 22, paddingVertical: 24, marginTop: 8, marginBottom: 14, borderRadius: radii.xl, ...shadows.card },
  successIcon: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center', marginBottom: 12, borderRadius: 29, backgroundColor: colors.successSoft },
  successEyebrow: { color: '#D7F8ED', fontSize: 11, fontWeight: '800', letterSpacing: 1.1, marginBottom: 6 },
  successTitle: { color: '#FFFFFF', fontSize: 24, lineHeight: 30, fontWeight: '800', textAlign: 'center', letterSpacing: -0.3 },
  successSubtitle: { color: '#E6EEFF', fontSize: 13, lineHeight: 20, textAlign: 'center', marginTop: 6 },
  successCard: { padding: 16, marginBottom: 14, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  successCardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 5 },
  successCardTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  successCardHint: { color: colors.muted, fontSize: 12, marginTop: 3 },
  sentBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 6, borderRadius: radii.pill, backgroundColor: colors.successSoft },
  sentBadgeText: { color: colors.success, fontSize: 11, fontWeight: '800' },
  successSummaryRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 9 },
  successSummaryRowBorder: { borderBottomWidth: 1, borderBottomColor: colors.surfaceMuted },
  successSummaryIcon: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center', borderRadius: radii.sm, backgroundColor: colors.primarySoft },
  summaryRow: { width: '100%', flexDirection: 'row', justifyContent: 'space-between', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border },
  summaryLabel: { color: colors.muted, fontSize: 13 },
  summaryValue: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'right' },
  nextStepsCard: { padding: 16, marginBottom: 6, borderWidth: 1, borderColor: colors.primarySoft, borderRadius: radii.xl, backgroundColor: colors.primarySoft },
  nextStepsTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginBottom: 12 },
  nextStep: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, marginBottom: 13 },
  nextStepNumber: { width: 25, height: 25, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primary },
  nextStepNumberText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  nextStepCopy: { flex: 1, paddingTop: 1 },
  nextStepTitle: { color: colors.text, fontSize: 13, fontWeight: '800' },
  nextStepText: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 2 },
  secondaryAction: { marginTop: 2 },
});
