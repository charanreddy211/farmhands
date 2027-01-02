import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Image, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Text from './AppText';
import TabButton, { roleNavigationStyles } from './RoleTabButton';
import AppTextInput from './AppTextInput';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import PlaceAutocompleteField from './PlaceAutocompleteField';
import { ProfileDetails, updateProfile, uploadProfileImage, UserProfile } from '../api/profile';
import { createIdempotencyKey, fetchWorkerRequests, respondToRequest, type RequestDeclineReason, type WorkerRequest } from '../api/requests';
import { fetchLabourGroup } from '../api/groups';
import { appHeaderButton, colors, radii, shadows, spacing } from '../theme';
import LogoutConfirmModal from './LogoutConfirmModal';
import { FieldError, MotionPressable, PrimaryButton as SharedPrimaryButton } from './ui';
import PhotoSourceDialog from './PhotoSourceDialog';
import ProfileIdentityCard from './ProfileIdentityCard';

const Pressable = MotionPressable;

type Screen = 'home' | 'skills' | 'availability' | 'profile';
type Props = {
  userId: string;
  profile: UserProfile;
  initialScreen?: Screen;
  onBack?: () => void;
  onProfileChange: (profile: UserProfile) => void;
  onOpenRequests: () => void;
  onOpenBookings: () => void;
  onOpenGroup: () => void;
  onOpenReviews: () => void;
  onOpenHelpSupport: () => void;
  onOpenReportSupport: () => void;
  onOpenAccountSettings: () => void;
  onSwitchRole?: () => void;
  onSignOut: () => Promise<void>;
};

const FARM_WORK_SKILLS = ['Seed sowing', 'Weeding (removing weeds)', 'Applying fertilizer', 'Harvesting crops', 'Other farm work'];
const TRAVEL_OPTIONS = ['5', '10', '20', '30', '50'];
const EXPECTED_PAY_OPTIONS = [400, 500, 600];
type WorkPreference = { workTypes: string[]; expectedPay: number | null };
type AvailabilitySelect = 'people' | 'work' | 'pay';
const QUICK_DECLINE_REASONS: Array<{ value: RequestDeclineReason; label: string }> = [
  { value: 'too_far', label: 'Too far' },
  { value: 'pay_too_low', label: 'Pay is too low' },
  { value: 'already_booked', label: 'Already booked' },
  { value: 'not_available', label: 'Not available' },
];

function Icon({ name, size = 20, color = colors.text }: { name: keyof typeof Ionicons.glyphMap; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} />;
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function countdown(expiresAt: string): string {
  const remaining = new Date(expiresAt).getTime() - Date.now();
  if (remaining <= 0) return 'Response time ended';
  const hours = Math.floor(remaining / 3600000);
  const minutes = Math.floor((remaining % 3600000) / 60000);
  return hours ? `Reply within ${hours}h` : `Reply within ${minutes}m`;
}

function requestDateLabel(start: string, end: string): string {
  const format = (value: string, includeYear = false) => new Date(`${value.slice(0, 10)}T00:00:00`).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(includeYear ? { year: 'numeric' } : {}),
  });
  return start.slice(0, 10) === end.slice(0, 10)
    ? format(start, true)
    : `${format(start)} - ${format(end, true)}`;
}

function canSetSameDayAvailability(now: Date): boolean {
  const hour = Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(now));
  return hour < 7;
}

function isAvailabilityDateCurrent(key: string, now: Date): boolean {
  const today = dateKey(now);
  return key > today || (key === today && canSetSameDayAvailability(now));
}

function isProfileComplete(profile: UserProfile): boolean {
  return Boolean(
    profile.firstName.trim()
    && profile.labourArea.trim()
    && profile.labourSkills.length
    && profile.labourTravelRadius,
  );
}

export default function LabourExperienceScreen({ userId, profile, initialScreen, onBack, onProfileChange, onOpenRequests, onOpenBookings, onOpenGroup, onOpenReviews, onOpenHelpSupport, onOpenReportSupport, onOpenAccountSettings, onSwitchRole, onSignOut }: Props) {
  const { width, fontScale } = useWindowDimensions();
  // The calendar needs seven usable touch targets within the content padding.
  const compactCalendar = Math.min(width, 760) - spacing.xl * 2 < 308 * Math.max(1, fontScale);
  const compactWeek = Math.min(width, 760) - spacing.xl * 2 - 36 < 336 * Math.max(1, fontScale);
  const weekColumns = fontScale > 1.3 || width < 300 ? 2 : 4;
  const firstScreen = profile.onboardingComplete && isProfileComplete(profile) ? initialScreen ?? 'home' : 'setup';
  const [screen, setScreen] = useState<Screen | 'setup'>(firstScreen);
  const screenScroll = useRef<ScrollView>(null);
  const compactProfileMetrics = width / Math.max(1, fontScale) < 360;
  useEffect(() => {
    screenScroll.current?.scrollTo({ y: 0, animated: false });
  }, [screen]);
  const screenHistory = useRef<Array<Screen | 'setup'>>([]);
  const [name, setName] = useState(`${profile.firstName} ${profile.lastName}`.trim());
  const [area, setArea] = useState(profile.labourLocationSet ? profile.labourArea : profile.homeAddress || profile.labourArea);
  const [travelRadius, setTravelRadius] = useState(profile.labourTravelRadius?.toString() ?? '');
  const [customTravelRadius, setCustomTravelRadius] = useState('');
  const [locationCoordinates, setLocationCoordinates] = useState<{ latitude: number; longitude: number } | null>(() =>
    profile.labourLatitude !== null && profile.labourLongitude !== null
      ? { latitude: profile.labourLatitude, longitude: profile.labourLongitude }
      : !profile.labourLocationSet && profile.homeLatitude != null && profile.homeLongitude != null
        ? { latitude: profile.homeLatitude, longitude: profile.homeLongitude }
        : null);
  const [locationDirty, setLocationDirty] = useState(() =>
    !profile.labourLocationSet && profile.homeLatitude != null && profile.homeLongitude != null);
  const [locationMapLink, setLocationMapLink] = useState(profile.homeAddressMapLink);
  const [skills, setSkills] = useState(profile.labourSkills.filter((skill) => FARM_WORK_SKILLS.includes(skill)));
  const [skillSelectOpen, setSkillSelectOpen] = useState(false);
  const [selectedDates, setSelectedDates] = useState(() => new Set(profile.labourAvailableDates.filter((date) => isAvailabilityDateCurrent(date, new Date()))));
  const [availabilityPeopleByDate, setAvailabilityPeopleByDate] = useState(() => profile.labourAvailablePeopleByDate ?? {});
  const [workPreferences, setWorkPreferences] = useState<Record<string, WorkPreference>>(() => profile.labourWorkPreferencesByDate ?? {});
  const [availabilityChoiceDate, setAvailabilityChoiceDate] = useState<string | null>(null);
  const [choiceCapacity, setChoiceCapacity] = useState(1);
  const [choiceSkills, setChoiceSkills] = useState<string[]>([]);
  const [choicePay, setChoicePay] = useState<number | 'other' | null>(null);
  const [customChoicePay, setCustomChoicePay] = useState('');
  const [choiceError, setChoiceError] = useState('');
  const [openAvailabilitySelect, setOpenAvailabilitySelect] = useState<AvailabilitySelect | null>(null);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [saving, setSaving] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [bookedDates, setBookedDates] = useState<Set<string>>(() => new Set());
  const [bookingsLoading, setBookingsLoading] = useState(true);
  const [bookingsError, setBookingsError] = useState('');
  const bookingsRefreshing = useRef(false);
  const bookingsGeneration = useRef(0);
  const [groupCapacity, setGroupCapacity] = useState(1);
  const [groupEnabled, setGroupEnabled] = useState(false);
  const [groupMemberNames, setGroupMemberNames] = useState<string[]>([]);
  const [groupLoading, setGroupLoading] = useState(true);
  const [groupError, setGroupError] = useState('');
  const [newRequestCount, setNewRequestCount] = useState(0);
  const [newRequestPreview, setNewRequestPreview] = useState<WorkerRequest | null>(null);
  const [dismissedRequestId, setDismissedRequestId] = useState<string | null>(null);
  const [quickAction, setQuickAction] = useState<'decline' | null>(null);
  const [quickResponding, setQuickResponding] = useState(false);
  const [requestCountError, setRequestCountError] = useState('');
  const [requestCountRetry, setRequestCountRetry] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const [profileImageSaving, setProfileImageSaving] = useState(false);
  const [photoSourceOpen, setPhotoSourceOpen] = useState(false);
  const [languagePickerOpen, setLanguagePickerOpen] = useState(false);
  const quickResponseInFlight = useRef(false);
  const responseIdempotencyKeys = useRef(new Map<string, string>());

  function responseKey(requestId: string, status: 'accepted' | 'declined', reason?: RequestDeclineReason): string {
    const mapKey = `${requestId}:${status}:${reason ?? ''}`;
    const existing = responseIdempotencyKeys.current.get(mapKey);
    if (existing) return existing;
    const key = createIdempotencyKey(`request-${status}`);
    responseIdempotencyKeys.current.set(mapKey, key);
    return key;
  }

  function navigateScreen(nextScreen: Screen | 'setup') {
    if (nextScreen === screen) return;
    screenHistory.current.push(screen);
    setScreen(nextScreen);
  }

  function goBack() {
    setScreen(screenHistory.current.pop() ?? 'home');
  }

  function goHome() {
    screenHistory.current = [];
    setScreen('home');
  }

  useEffect(() => {
    if (Platform.OS !== 'android' || screen === 'home') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (screen === 'setup' && screenHistory.current.length === 0) {
        onBack?.();
      } else {
        goBack();
      }
      return true;
    });
    return () => subscription.remove();
  }, [onBack, screen]);

  async function acceptNewRequest() {
    if (!newRequestPreview || quickResponseInFlight.current) return;
    if (new Date(newRequestPreview.expiresAt).getTime() <= Date.now()) {
      setError('This request has expired. Refresh requests to see current offers.');
      return;
    }
    quickResponseInFlight.current = true;
    setQuickResponding(true);
    setError('');
    try {
      const key = responseKey(newRequestPreview.request.id, 'accepted');
      await respondToRequest(newRequestPreview.request.id, userId, 'accepted', undefined, key);
      responseIdempotencyKeys.current.delete(`${newRequestPreview.request.id}:accepted:`);
      setNewRequestPreview(null);
      setNewRequestCount((count) => Math.max(0, count - 1));
      setDismissedRequestId(null);
    } catch (responseError) {
      setError(responseError instanceof Error ? responseError.message : 'Could not accept this request. Please try again.');
    } finally {
      quickResponseInFlight.current = false;
      setQuickResponding(false);
    }
  }

  async function declineNewRequest(reason: RequestDeclineReason) {
    if (!newRequestPreview || quickResponseInFlight.current) return;
    if (new Date(newRequestPreview.expiresAt).getTime() <= Date.now()) {
      setError('This request has expired. Refresh requests to see current offers.');
      return;
    }
    quickResponseInFlight.current = true;
    setQuickResponding(true);
    setError('');
    try {
      const key = responseKey(newRequestPreview.request.id, 'declined', reason);
      await respondToRequest(newRequestPreview.request.id, userId, 'declined', reason, key);
      responseIdempotencyKeys.current.delete(`${newRequestPreview.request.id}:declined:${reason}`);
      setQuickAction(null);
      setNewRequestPreview(null);
      setNewRequestCount((count) => Math.max(0, count - 1));
      setDismissedRequestId(null);
    } catch (responseError) {
      setError(responseError instanceof Error ? responseError.message : 'Could not decline this request. Please try again.');
    } finally {
      quickResponseInFlight.current = false;
      setQuickResponding(false);
    }
  }
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [error, setError] = useState('');
  const [setupErrors, setSetupErrors] = useState<Record<string, string | undefined>>({});
  function availabilityCapacity(date: string): number {
    // Turning group work off is a global safety switch. Older per-date values
    // must not make the UI look like a group is still available.
    if (!groupEnabled) return 1;
    const savedCapacity = availabilityPeopleByDate[date];
    if (typeof savedCapacity === 'number' && Number.isInteger(savedCapacity) && savedCapacity >= 1) return savedCapacity;
    return selectedDates.has(date) ? 1 : groupCapacity;
  }

  useEffect(() => {
    const updateTime = () => {
      const currentTime = new Date();
      setNow(currentTime);
      setSelectedDates((current) => {
        const next = [...current].filter((date) => isAvailabilityDateCurrent(date, currentTime));
        return next.length === current.size ? current : new Set(next);
      });
    };
    const interval = setInterval(updateTime, 30000);
    const subscription = AppState.addEventListener('change', updateTime);
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, []);
  async function refreshBookedDates(showLoading = true) {
    if (bookingsRefreshing.current) return;
    const generation = bookingsGeneration.current;
    bookingsRefreshing.current = true;
    if (showLoading) setBookingsLoading(true);
    try {
      const requests = await fetchWorkerRequests(userId, 'accepted');
      if (generation !== bookingsGeneration.current) return;
      const nextBookedDates = new Set<string>();
      for (const item of requests) {
        if (item.bookingStatus !== 'confirmed') continue;
        const end = new Date(`${item.request.endDate.slice(0, 10)}T00:00:00`);
        for (const date = new Date(`${item.request.startDate.slice(0, 10)}T00:00:00`); date <= end; date.setDate(date.getDate() + 1)) {
          nextBookedDates.add(dateKey(date));
        }
      }
      setBookedDates(nextBookedDates);
      setBookingsError('');
    } catch (loadError) {
      if (generation === bookingsGeneration.current) setBookingsError(loadError instanceof Error ? loadError.message : 'Could not load your confirmed bookings.');
    } finally {
      if (generation === bookingsGeneration.current) {
        if (showLoading) setBookingsLoading(false);
        bookingsRefreshing.current = false;
      }
    }
  }
  useEffect(() => {
    let active = true;
    fetchLabourGroup(userId)
      .then((group) => {
        if (active) {
          setGroupCapacity(group?.size ?? 1);
          setGroupMemberNames(group?.memberNames ?? []);
          setGroupEnabled(group?.workAsGroup !== false && Boolean(group?.memberNames?.length));
          setGroupError('');
        }
      })
      .catch((loadError) => {
        if (active) setGroupError(loadError instanceof Error ? loadError.message : 'Could not load your available group size.');
      })
      .finally(() => { if (active) setGroupLoading(false); });
    return () => { active = false; };
  }, [userId]);
  useEffect(() => {
    let active = true;
    const refresh = async (showLoading = false) => {
      if (!active) return;
      await refreshBookedDates(showLoading);
    };
    void refresh(true);
    const interval = setInterval(() => { void refresh(); }, 60000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refresh();
    });
    return () => {
      active = false;
      bookingsGeneration.current += 1;
      bookingsRefreshing.current = false;
      clearInterval(interval);
      subscription.remove();
    };
  }, [userId]);
  useEffect(() => {
    let active = true;
    let refreshing = false;
    const refreshNewRequestCount = async () => {
      if (!active || refreshing || AppState.currentState !== 'active') return;
      refreshing = true;
      try {
        const newRequests = await fetchWorkerRequests(userId, 'new');
        if (active) {
          const firstNewRequest = newRequests[0] ?? null;
          // This badge opens the Requests screen, whose default tab is New.
          // Keep it aligned with that tab instead of counting past feedback
          // reminders that are only visible from Bookings > Past.
          setNewRequestCount(newRequests.length);
          setNewRequestPreview(firstNewRequest);
          if (!firstNewRequest || dismissedRequestId !== firstNewRequest.request.id) {
            setDismissedRequestId(null);
          }
          setRequestCountError('');
        }
      } catch (requestError) {
        if (active) {
          setRequestCountError(requestError instanceof Error
            ? `Could not refresh requests and feedback: ${requestError.message}`
            : 'Could not refresh requests and feedback.');
        }
      } finally {
        refreshing = false;
      }
    };
    void refreshNewRequestCount();
    const interval = setInterval(() => { void refreshNewRequestCount(); }, 30000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshNewRequestCount();
    });
    return () => {
      active = false;
      clearInterval(interval);
      subscription.remove();
    };
  }, [userId, requestCountRetry, dismissedRequestId]);
  const weekDates = useMemo(() => {
    const firstDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(firstDay);
      date.setDate(firstDay.getDate() + index);
      return date;
    });
  }, [now]);
  const weeklyAvailableCount = weekDates.filter((date) => {
    const key = dateKey(date);
    return key >= dateKey(now)
      && selectedDates.has(key)
      && !bookedDates.has(key)
      && (key !== dateKey(now) || canSetSameDayAvailability(now));
  }).length;
  const calendarDays = useMemo(() => {
    const firstDay = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1);
    const dayCount = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0).getDate();
    const mondayOffset = (firstDay.getDay() + 6) % 7;
    return [
      ...Array.from({ length: mondayOffset }, () => null),
      ...Array.from({ length: dayCount }, (_, index) => new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), index + 1)),
    ];
  }, [calendarMonth]);

  async function saveProfile(input: Partial<ProfileDetails>, nextScreen?: Screen | 'setup') {
    setSaving(true);
    setError('');
    try {
      const saved = await updateProfile(userId, input);
      onProfileChange(saved);
      setName(`${saved.firstName} ${saved.lastName}`.trim());
      setArea(saved.labourArea);
      setTravelRadius(saved.labourTravelRadius?.toString() ?? '');
      const changedLocation = Object.prototype.hasOwnProperty.call(input, 'labourLatitude');
      if (changedLocation) {
        setLocationCoordinates(input.labourLatitude !== null && input.labourLatitude !== undefined
          && input.labourLongitude !== null && input.labourLongitude !== undefined
          ? { latitude: input.labourLatitude, longitude: input.labourLongitude }
          : null);
        setLocationDirty(false);
      }
      setSkills(saved.labourSkills);
      setSelectedDates(new Set(saved.labourAvailableDates.filter((date) => isAvailabilityDateCurrent(date, now))));
      setAvailabilityPeopleByDate(saved.labourAvailablePeopleByDate ?? {});
      setWorkPreferences(saved.labourWorkPreferencesByDate ?? {});
      if (nextScreen) {
        if (screenHistory.current[screenHistory.current.length - 1] === nextScreen) screenHistory.current.pop();
        if (nextScreen === 'home') screenHistory.current = [];
        setScreen(nextScreen);
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your worker profile. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  async function saveSetup() {
    const trimmedName = name.trim();
    const nameParts = trimmedName.split(/\s+/);
    const firstName = nameParts.shift() ?? '';
    const lastName = nameParts.join(' ') || profile.lastName;
    const radius = Number(travelRadius === 'other' ? customTravelRadius : travelRadius);

    const nextErrors: Record<string, string> = {};
    if (!firstName) nextErrors.name = 'Enter your name.';
    if (!area.trim() || (!locationCoordinates && (locationDirty || !profile.labourLocationSet))) {
      nextErrors.location = 'Select a village from the suggestions or use your current location.';
    }
    if (!skills.length) nextErrors.skills = 'Choose at least one skill.';
    if (firstName.length > 80 || lastName.length > 80 || area.trim().length > 120) {
      if (firstName.length > 80 || lastName.length > 80) nextErrors.name = 'Keep your name under 80 characters.';
      if (area.trim().length > 120) nextErrors.location = 'Keep your location under 120 characters.';
    }
    if (!Number.isInteger(radius) || radius < 1 || radius > 500) nextErrors.radius = 'Enter a travel distance from 1 to 500 km.';
    setSetupErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      // Each setup field already renders its own actionable message. Avoid a
      // second generic banner that stays visible after the user fixes a field.
      setError('');
      return;
    }

    await saveProfile({
      firstName,
      ...(lastName ? { lastName } : {}),
      roles: profile.roles.includes('labour') ? profile.roles : [...profile.roles, 'labour'],
      onboardingComplete: true,
      labourSkills: skills,
      labourArea: area.trim(),
      labourTravelRadius: radius,
      ...(locationDirty ? {
        labourLatitude: locationCoordinates?.latitude ?? null,
        labourLongitude: locationCoordinates?.longitude ?? null,
        homeAddress: area.trim(),
        homeAddressMapLink: locationMapLink,
        homeLatitude: locationCoordinates?.latitude ?? null,
        homeLongitude: locationCoordinates?.longitude ?? null,
      } : {}),
    }, 'home');
  }

  async function saveSkills() {
    if (!skills.length) {
      setError('Choose at least one skill before saving.');
      return;
    }
    await saveProfile({ labourSkills: skills }, 'profile');
  }

  function openAvailabilityChoice(date: Date) {
    const key = dateKey(date);
    if (!isAvailabilityDateCurrent(key, now) || bookedDates.has(key) || bookingsLoading || bookingsError) return;
    const isAvailable = selectedDates.has(key);
    if (!isAvailable && selectedDates.size >= 366) {
      setError('You can set availability for up to 366 dates.');
      return;
    }
    if (key === dateKey(now) && !canSetSameDayAvailability(now)) {
      setError('Same-day availability closes at 7:00 a.m. India time.');
      return;
    }
    setError('');
    const preference = workPreferences[key];
    setChoiceCapacity(isAvailable ? availabilityCapacity(key) : 1);
    setChoiceSkills(preference?.workTypes.filter((skill) => profile.labourSkills.includes(skill)) ?? [...profile.labourSkills]);
    const savedPay = preference?.expectedPay ?? null;
    const customPay = savedPay !== null && !EXPECTED_PAY_OPTIONS.includes(savedPay);
    setChoicePay(customPay ? 'other' : savedPay);
    setCustomChoicePay(customPay ? String(savedPay) : '');
    setChoiceError('');
    setOpenAvailabilitySelect(null);
    setAvailabilityChoiceDate(key);
  }

  function chooseAvailability(capacity: number | null) {
    if (!availabilityChoiceDate) return;
    const pay = choicePay === 'other' ? Number(customChoicePay) : choicePay;
    if (capacity !== null && (!choiceSkills.length || (pay !== null && (!Number.isInteger(pay) || pay < 1 || pay > 100000)))) {
      setChoiceError(!choiceSkills.length ? 'Choose at least one type of work.' : 'Enter pay from ₹1 to ₹100,000.');
      return;
    }
    const nextDates = new Set(selectedDates);
    const nextCapacities = { ...availabilityPeopleByDate };
    const nextPreferences = { ...workPreferences };
    if (capacity === null) {
      nextDates.delete(availabilityChoiceDate);
      delete nextCapacities[availabilityChoiceDate];
      delete nextPreferences[availabilityChoiceDate];
    } else {
      nextDates.add(availabilityChoiceDate);
      nextCapacities[availabilityChoiceDate] = capacity;
      nextPreferences[availabilityChoiceDate] = { workTypes: choiceSkills, expectedPay: pay };
    }
    setAvailabilityChoiceDate(null);
    if (screen === 'home') {
      const today = dateKey(now);
      void saveProfile({
        labourAvailableDates: [...nextDates].sort(),
        labourAvailablePeopleByDate: Object.fromEntries([...nextDates].map((date) => [date, nextCapacities[date] ?? 1])),
        labourWorkPreferencesByDate: nextPreferences,
        labourAvailable: canSetSameDayAvailability(now) && nextDates.has(today) && !bookedDates.has(today),
      });
      return;
    }
    setSelectedDates(nextDates);
    setAvailabilityPeopleByDate(nextCapacities);
    setWorkPreferences(nextPreferences);
  }

  async function saveAvailability() {
    const today = dateKey(now);
    const dates = [...selectedDates].filter((date) => isAvailabilityDateCurrent(date, now)).sort();
    await saveProfile({
      labourAvailableDates: dates,
      labourAvailablePeopleByDate: Object.fromEntries(dates.map((date) => [date, availabilityPeopleByDate[date] ?? 1])),
      labourWorkPreferencesByDate: Object.fromEntries(Object.entries(workPreferences).filter(([date]) => dates.includes(date))),
      labourAvailable: canSetSameDayAvailability(now) && selectedDates.has(today) && !bookedDates.has(today),
    }, 'home');
  }

  async function reloadGroupSize() {
    setGroupLoading(true);
    setGroupError('');
    try {
      const group = await fetchLabourGroup(userId);
      setGroupCapacity(group?.size ?? 1);
      setGroupMemberNames(group?.memberNames ?? []);
      setGroupEnabled(group?.workAsGroup !== false && Boolean(group?.memberNames?.length));
    } catch (loadError) {
      setGroupError(loadError instanceof Error ? loadError.message : 'Could not load your available group size.');
    } finally {
      setGroupLoading(false);
    }
  }

  function toggleWeekday(date: Date) {
    const key = dateKey(date);
    if (bookingsLoading || bookingsError || bookedDates.has(key)) return;
    if (!isAvailabilityDateCurrent(key, now)) return;
    if (key === dateKey(now) && !canSetSameDayAvailability(now)) {
      setError('Same-day availability closes at 7:00 a.m. India time.');
      return;
    }
    openAvailabilityChoice(date);
  }

  async function chooseProfileImage(source: 'camera' | 'library') {
    setError('');
    setPhotoSourceOpen(false);
    try {
      if (Platform.OS !== 'web') {
        const permission = source === 'camera'
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          setError(source === 'camera'
            ? 'Allow camera access to take a profile image. You can enable it in phone settings.'
            : 'Allow photo library access to choose a profile image.');
          return;
        }
      }
      const result = source === 'camera'
        ? await ImagePicker.launchCameraAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.8,
        })
        : await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsEditing: true,
          aspect: [1, 1],
          quality: 0.8,
        });
      if (result.canceled) return;

      setProfileImageSaving(true);
      const profileImageUrl = await uploadProfileImage(userId, result.assets[0]);
      const updated = await updateProfile(userId, { profileImageUrl });
      onProfileChange(updated);
    } catch (imageError) {
      setError(imageError instanceof Error ? imageError.message : 'Could not save your profile photo. Please try again.');
    } finally {
      setProfileImageSaving(false);
    }
  }

  async function savePreferredLanguage(language: 'en' | 'te') {
    if (language === 'te' || language === profile.preferredLanguage || saving) return;
    setSaving(true);
    setError('');
    try {
      const updated = await updateProfile(userId, { preferredLanguage: language });
      onProfileChange(updated);
      setLanguagePickerOpen(false);
    } catch (languageError) {
      setError(languageError instanceof Error ? languageError.message : 'Could not update your language preference.');
    } finally {
      setSaving(false);
    }
  }

  async function signOut() {
    setSigningOut(true);
    setError('');
    try {
      await onSignOut();
    } catch {
      setError('Could not sign out. Please try again.');
    } finally {
      setSigningOut(false);
    }
  }

  const editingExistingProfile = isProfileComplete(profile);
  const title = screen === 'setup'
    ? editingExistingProfile ? 'Edit work profile' : 'Set up your profile'
    : screen === 'skills'
      ? 'Edit skills'
      : screen === 'availability'
        ? 'My availability'
        : screen === 'profile'
          ? 'My profile'
          : 'Ready to work?';
  const todayAvailable = canSetSameDayAvailability(now) && profile.labourAvailable;
  const subtitle = screen === 'home'
    ? 'Choose your work days and mode.'
    : screen === 'availability'
      ? 'Choose the dates you can work.'
      : screen === 'skills'
        ? 'Choose the farm work you can do.'
        : screen === 'setup'
          ? editingExistingProfile ? 'Update your work profile.' : 'Add your details so nearby farmers can find you.'
          : 'Update your work profile.';
  return <View style={styles.page}>
    <ScrollView ref={screenScroll} contentContainerStyle={[styles.content, styles.footerSafeContent, screen === 'profile' && styles.profileContent]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      {screen === 'profile' ? <View style={styles.profileHeadingRow}>
        <Pressable style={styles.profileHeaderButton} onPress={goBack} accessibilityRole="button" accessibilityLabel="Back to worker home">
          <Icon name="chevron-back" size={22} color={colors.primary} />
        </Pressable>
        <Text style={styles.profilePageHeading}>My profile</Text>
        <Pressable style={({ pressed }) => [styles.profileHeaderEditButton, pressed && styles.pressed]} onPress={() => navigateScreen('setup')} accessibilityRole="button" accessibilityLabel="Edit work profile">
          <Icon name="pencil" size={18} color={colors.primary} />
          <Text style={styles.profileHeaderEditText}>Edit</Text>
        </Pressable>
      </View> : <View style={[styles.headingRow, screen === 'home' && styles.homeHeadingRow]}>
        {screen !== 'home' && (screen !== 'setup' || screenHistory.current.length > 0 || onBack) && <Pressable
          style={styles.profileBackButton}
          onPress={screen === 'setup' && screenHistory.current.length === 0 ? onBack : goBack}
          accessibilityRole="button"
          accessibilityLabel={`Back to ${screenHistory.current[screenHistory.current.length - 1] ?? 'worker home'}`}
        >
          <Icon name="chevron-back" size={22} color={colors.primary} />
        </Pressable>}
        <View style={styles.headingCopy}>
          <Text style={styles.heading}>{screen === 'home' ? <>Ready to <Text style={styles.headingAccent}>work?</Text></> : title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
      </View>}
      {screen === 'home' && !!requestCountError && <View style={styles.requestCountError}>
        <Text style={styles.requestCountErrorText} accessibilityRole="alert">{requestCountError}</Text>
        <Pressable onPress={() => setRequestCountRetry((attempt) => attempt + 1)} accessibilityRole="button" accessibilityLabel="Retry checking new requests">
          <Icon name="refresh-outline" size={18} color={colors.danger} />
        </Pressable>
      </View>}
      {screen === 'home' && newRequestPreview && dismissedRequestId !== newRequestPreview.request.id && <View style={styles.newRequestCard}>
        <View style={styles.newRequestIcon}><Icon name="notifications" size={21} color={colors.primary} /></View>
        <View style={styles.newRequestCopy}>
          <Text style={styles.newRequestEyebrow}>NEW WORK REQUEST</Text>
          <Text style={styles.newRequestTitle}>{newRequestPreview.farmer?.name ?? 'A farmer'} needs your help</Text>
          <Text style={styles.newRequestDetails}>{newRequestPreview.request.workType} · {newRequestPreview.request.crop}</Text>
          <Text style={styles.newRequestDetails}>{requestDateLabel(newRequestPreview.request.startDate, newRequestPreview.request.endDate)} · ₹{newRequestPreview.request.payPerDay.toLocaleString('en-IN')}/day</Text>
          <Text style={[styles.newRequestDistance, newRequestPreview.distanceKm == null && styles.newRequestDistanceUnavailable]}>
            {newRequestPreview.distanceKm == null
              ? 'Distance unavailable'
              : `${newRequestPreview.distanceKm.toFixed(1)} km ${newRequestPreview.distanceIsApproximate ? '(approx. straight-line)' : 'driving distance'}`}
          </Text>
          <Text style={styles.newRequestDeadline}>{countdown(newRequestPreview.expiresAt)}</Text>
        </View>
        <Pressable style={styles.newRequestClose} onPress={() => setDismissedRequestId(newRequestPreview.request.id)} accessibilityRole="button" accessibilityLabel="Dismiss new request reminder">
          <Icon name="close" size={18} color={colors.muted} />
        </Pressable>
        {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
        <View style={[styles.newRequestActions, compactProfileMetrics && styles.stackedRequestActions]}>
          <Pressable style={[styles.newRequestAccept, compactProfileMetrics && styles.fullRequestAction]} onPress={() => { void acceptNewRequest(); }} disabled={quickResponding} accessibilityRole="button">
            <Text style={styles.newRequestButtonText}>{quickResponding ? 'Saving…' : 'Accept'}</Text>
          </Pressable>
          <Pressable style={[styles.newRequestDecline, compactProfileMetrics && styles.fullRequestAction]} onPress={() => { setError(''); setQuickAction('decline'); }} disabled={quickResponding} accessibilityRole="button">
            <Text style={styles.newRequestDeclineText}>Decline</Text>
          </Pressable>
        </View>
        <Pressable style={styles.newRequestButton} onPress={onOpenRequests} disabled={quickResponding} accessibilityRole="button">
          <Text style={styles.newRequestButtonText}>Review request</Text>
          <Icon name="arrow-forward" size={16} color="#FFFFFF" />
        </Pressable>
      </View>}

      {screen === 'setup' && <>
        <Field label="Your name" value={name} onChangeText={(value) => { setName(value); setError(''); setSetupErrors((current) => ({ ...current, name: undefined })); }} placeholder="Enter your name" error={setupErrors.name} />
        <AvailabilitySelectField
          label="Farm work you can do"
          value={skills.length === 1 ? skills[0] : skills.length ? `${skills.length} work types selected` : 'Select work types'}
          open={skillSelectOpen}
          onToggle={() => setSkillSelectOpen((current) => !current)}
          options={FARM_WORK_SKILLS.map((skill) => ({ value: skill, label: skill }))}
          selected={skills}
          multiple
          onSelect={(skill) => {
            setError('');
            setSetupErrors((current) => ({ ...current, skills: undefined }));
            setSkills((current) => current.includes(skill) ? current.filter((item) => item !== skill) : [...current, skill]);
          }}
          onDone={() => setSkillSelectOpen(false)}
        />
        <FieldError>{setupErrors.skills}</FieldError>
        <PlaceAutocompleteField
          label="Your location"
          value={area}
          onChangeText={(value) => { setArea(value); setError(''); setLocationCoordinates(null); setLocationMapLink(null); setLocationDirty(true); setSetupErrors((current) => ({ ...current, location: undefined })); }}
          onSelect={(place) => {
            setError('');
            setArea(place.address);
            setLocationCoordinates({ latitude: place.latitude, longitude: place.longitude });
            setLocationMapLink(place.mapLink);
            setLocationDirty(true);
          }}
          hint="Search and select your location."
        />
        <FieldError>{setupErrors.location}</FieldError>
        <Text style={styles.fieldLabel}>How far can you travel?</Text>
        <View style={styles.optionGrid}>
          {TRAVEL_OPTIONS.map((option) => <OptionChip key={option} label={`${option} km`} selected={travelRadius === option} onPress={() => { setError(''); setTravelRadius(option); setSetupErrors((current) => ({ ...current, radius: undefined })); }} />)}
          <OptionChip label="Other distance" selected={travelRadius === 'other'} onPress={() => { setError(''); setTravelRadius('other'); setSetupErrors((current) => ({ ...current, radius: undefined })); }} />
        </View>
        {travelRadius === 'other' && <Field label="Travel distance (km)" value={customTravelRadius} onChangeText={(value) => { setError(''); setCustomTravelRadius(value); setSetupErrors((current) => ({ ...current, radius: undefined })); }} placeholder="For example: 15" keyboardType="number-pad" error={setupErrors.radius} />}
        {!!setupErrors.radius && travelRadius !== 'other' && <FieldError>{setupErrors.radius}</FieldError>}
      </>}

      {screen === 'skills' && <>
        <Text style={styles.pageTitle}>What work can you do?</Text>
        <Text style={styles.pageSubtitle}>Choose the farm work you can do. You can choose more than one.</Text>
        <AvailabilitySelectField
          label="Farm work you can do"
          value={skills.length === 1 ? skills[0] : skills.length ? `${skills.length} work types selected` : 'Select work types'}
          open={skillSelectOpen}
          onToggle={() => setSkillSelectOpen((current) => !current)}
          options={FARM_WORK_SKILLS.map((skill) => ({ value: skill, label: skill }))}
          selected={skills}
          multiple
          onSelect={(skill) => setSkills((current) => current.includes(skill) ? current.filter((item) => item !== skill) : [...current, skill])}
          onDone={() => setSkillSelectOpen(false)}
        />
      </>}

      {screen === 'availability' && <>
        <View style={styles.calendarDetails}>
          <Text style={styles.cardText}>
            {bookingsLoading
              ? 'Loading your confirmed bookings…'
              : bookingsError
                ? `Could not load booking details: ${bookingsError}`
                : groupLoading
                  ? 'Loading your available group size…'
                  : groupError
                    ? `Could not load your group availability: ${groupError}`
                    : 'Choose who is available for each date. You can change the choice or mark an available date unavailable. Booked and expired dates are locked.'}
          </Text>
          {!!bookingsError && <Pressable onPress={() => { void refreshBookedDates(); }} accessibilityRole="button">
            <Text style={styles.calendarLink}>Retry</Text>
          </Pressable>}
          {!!groupError && <Pressable onPress={() => { void reloadGroupSize(); }} disabled={groupLoading} accessibilityRole="button">
            <Text style={styles.calendarLink}>Retry group size</Text>
          </Pressable>}
          {!canSetSameDayAvailability(now) && <Text style={styles.cutoffNote}>Same-day availability closes at 7:00 a.m. India time.</Text>}
        </View>
        <View style={styles.monthHeader}>
          <Text style={styles.monthTitle}>{calendarMonth.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</Text>
          <View style={styles.monthControls}>
            <MonthButton label="Previous month" icon="chevron-back" onPress={() => setCalendarMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))} />
            <MonthButton label="Next month" icon="chevron-forward" onPress={() => setCalendarMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))} />
          </View>
        </View>
        <View style={styles.calendarGrid}>
          {!compactCalendar && ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => <Text key={`${day}-${index}`} style={styles.weekday}>{day}</Text>)}
          {calendarDays.map((date, index) => {
            if (!date) return compactCalendar ? null : <View key={`empty-${index}`} style={styles.calendarCell} />;
            const key = dateKey(date);
            const booked = bookedDates.has(key);
            const sameDayClosed = key === dateKey(now) && !canSetSameDayAvailability(now);
            const available = selectedDates.has(key) && isAvailabilityDateCurrent(key, now) && !booked;
            const capacity = availabilityCapacity(key);
            const past = key < dateKey(new Date());
            const disabled = past || booked || sameDayClosed || bookingsLoading || !!bookingsError || groupLoading || saving;
            return <View key={key} style={compactCalendar ? styles.calendarListCell : styles.calendarCell}>
              <Pressable
                style={[styles.calendarCellButton, compactCalendar && styles.calendarListButton, available && styles.calendarDayAvailable, booked && styles.calendarDayBooked, disabled && styles.calendarDayPast]}
                onPress={() => openAvailabilityChoice(date)}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={`${date.toLocaleDateString('en-IN', { dateStyle: 'full' })}${booked ? ', booked' : available ? `, ${capacity} ${capacity === 1 ? 'person' : 'people'} free` : ''}`}
                accessibilityHint={booked ? 'This date is booked and cannot be changed.' : available ? 'Select to change who is available or mark unavailable.' : 'Select to choose who is available.'}
                accessibilityState={{ selected: available, disabled }}
              >
                <Text style={[styles.calendarDayText, compactCalendar && styles.calendarListDate, available && styles.calendarDayTextAvailable, booked && styles.calendarDayTextBooked, disabled && styles.calendarDayTextPast]}>
                  {compactCalendar ? date.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }) : date.getDate()}
                </Text>
                {compactCalendar
                  ? <Text style={[styles.calendarListStatus, available && styles.calendarDayTextAvailable, booked && styles.calendarDayTextBooked]}>
                    {booked ? 'Booked' : available ? groupLoading || groupError ? 'Available' : `${capacity} free` : 'Not available'}
                  </Text>
                  : available && !groupLoading && !groupError && <Text numberOfLines={1} style={styles.calendarDayCapacity}>{capacity} free</Text>}
              </Pressable>
            </View>;
          })}
        </View>
        <View style={styles.legendRow}>
          <View style={styles.legendItem}><View style={styles.legendFree} /><Text style={styles.cardText}>Available</Text></View>
          <View style={styles.legendItem}><View style={styles.legendBooked} /><Text style={styles.cardText}>Booked</Text></View>
          <View style={styles.legendItem}><View style={styles.legendUnavailable} /><Text style={styles.cardText}>Not available</Text></View>
        </View>
        <View style={styles.quickActions}>
          <Pressable style={styles.outlineChip} onPress={() => {
            const next = new Set(selectedDates);
            const nextCapacities = { ...availabilityPeopleByDate };
            const year = calendarMonth.getFullYear();
            const month = calendarMonth.getMonth();
            const dayCount = new Date(year, month + 1, 0).getDate();
            for (let day = 1; day <= dayCount; day += 1) {
              const date = new Date(year, month, day);
              const key = dateKey(date);
              if (date.getDay() !== 0 && date.getDay() !== 6 && key >= dateKey(now) && !bookedDates.has(key)
                && (key !== dateKey(now) || canSetSameDayAvailability(now))) {
                next.add(key);
                if (!nextCapacities[key]) nextCapacities[key] = groupCapacity;
              }
            }
            if (next.size > 366) {
              setError('You can set availability for up to 366 dates.');
              return;
            }
            setError('');
            setSelectedDates(next);
            setAvailabilityPeopleByDate(nextCapacities);
          }} disabled={bookingsLoading || !!bookingsError || groupLoading} accessibilityRole="button"><Text style={styles.outlineChipText}>Every weekday</Text></Pressable>
          <Pressable style={styles.outlineChip} onPress={() => {
            const nextDates = new Set([...selectedDates].filter((date) => isAvailabilityDateCurrent(date, now) && bookedDates.has(date)));
            setSelectedDates(nextDates);
            setAvailabilityPeopleByDate(Object.fromEntries([...nextDates].map((date) => [date, availabilityPeopleByDate[date] ?? 1])));
            setWorkPreferences((current) => Object.fromEntries(Object.entries(current).filter(([date]) => nextDates.has(date))));
            setError('');
          }} disabled={bookingsLoading || !!bookingsError} accessibilityRole="button"><Text style={styles.outlineChipText}>Clear all</Text></Pressable>
        </View>
        <Text style={styles.helperText}>Tap a date. Booked dates are locked.</Text>
      </>}

      {screen === 'home' && <>
        {!profile.labourLocationSet && <View style={styles.infoCard}>
          <Text style={styles.cardHeading}>Add your location</Text>
          <Text style={styles.cardText}>Farmers use this location to find nearby workers.</Text>
          <Pressable onPress={() => navigateScreen('setup')} accessibilityRole="button">
            <Text style={styles.calendarLink}>Set location</Text>
          </Pressable>
        </View>}
        <View style={styles.weeklySection}>
          <View style={styles.weeklyHeading}>
            <View style={styles.availabilityCopy}>
              <Text style={styles.cardHeading}>Next 7 days</Text>
              <Text style={styles.cardText}>Tap a day to set your work.</Text>
            </View>
            <View style={styles.availabilityCount}>
              <Text style={styles.availabilityCountValue}>{weeklyAvailableCount} of 7</Text>
              <Text style={styles.availabilityCountLabel}>days free</Text>
            </View>
          </View>
          <View style={styles.weeklyProgressTrack} accessibilityLabel={`${weeklyAvailableCount} of 7 days scheduled`}>
            <View style={[styles.weeklyProgressFill, { width: `${Math.round((weeklyAvailableCount / 7) * 100)}%` }]} />
          </View>
          {!!bookingsError && <View style={styles.availabilityNotice}>
            <Text style={styles.cardText} accessibilityRole="alert">Could not check your booked dates. Retry before changing availability.</Text>
            <Pressable style={styles.noticeRetry} onPress={() => { void refreshBookedDates(); }} accessibilityRole="button">
              <Text style={styles.calendarLink}>Retry booking check</Text>
            </Pressable>
          </View>}
          {!!groupError && <View style={styles.availabilityNotice}>
            <Text style={styles.cardText} accessibilityRole="alert">Could not load your group size.</Text>
            <Pressable style={styles.noticeRetry} onPress={() => { void reloadGroupSize(); }} accessibilityRole="button">
              <Text style={styles.calendarLink}>Retry group size</Text>
            </Pressable>
          </View>}
          <View style={[styles.weekStrip, compactWeek && styles.weekStripCompact]}>
            {weekDates.map((date) => {
              const key = dateKey(date);
              const booked = bookedDates.has(key);
              const today = key === dateKey(now);
              const available = selectedDates.has(key) && (!today || canSetSameDayAvailability(now)) && !booked;
              const capacity = availabilityCapacity(key);
              const disabled = saving || bookingsLoading || !!bookingsError || groupLoading || booked || (today && !canSetSameDayAvailability(now));
              const status = booked ? 'Booked'
                  : available ? groupLoading ? '…' : `${capacity} ${capacity === 1 ? 'person' : 'people'}`
                  : 'Off';
              return <Pressable
                key={key}
                style={[
                  styles.weekDay,
                  compactWeek && (weekColumns === 2 ? styles.weekDayHalf : styles.weekDayQuarter),
                  available && styles.weekDayAvailable,
                  booked && styles.weekDayBooked,
                  today && styles.weekDayToday,
                  disabled && !booked && styles.weekDayDisabled,
                ]}
                onPress={() => toggleWeekday(date)}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={`${today ? 'Today' : date.toLocaleDateString('en-IN', { weekday: 'long' })} ${date.getDate()}, ${available ? `${capacity} ${capacity === 1 ? 'person' : 'people'} free` : status}${disabled ? '' : ', tap to choose who is available'}`}
                accessibilityState={{ selected: available, disabled }}
              >
                <Text style={[styles.weekDayName, compactWeek && styles.weekDayCompactName, available && styles.weekDayTextAvailable, booked && styles.weekDayTextBooked]}>
                  {today ? 'Today' : date.toLocaleDateString('en-IN', { weekday: 'short' })}
                </Text>
                <Text style={[styles.weekDayNumber, available && styles.weekDayTextAvailable, booked && styles.weekDayTextBooked]}>{date.getDate()}</Text>
                <Text style={[styles.weekDayStatus, compactWeek && styles.weekDayCompactStatus, available && styles.weekDayStatusAvailable, booked && styles.weekDayStatusBooked]}>{available ? `${capacity} free` : status}</Text>
              </Pressable>;
            })}
          </View>
          <View style={styles.weeklyFooter}>
            <Pressable style={styles.calendarLinkRow} onPress={() => navigateScreen('availability')} accessibilityRole="button" accessibilityLabel="Open full availability calendar">
              <Icon name="calendar-outline" size={17} color={colors.primary} />
              <Text style={styles.calendarLink}>All dates</Text>
            </Pressable>
          </View>
        </View>
        <View style={styles.shiftCard}>
          <View style={styles.weeklyHeading}>
            <View style={styles.availabilityCopy}>
              <Text style={styles.cardHeading}>Your work availability</Text>
              <Text style={styles.cardText}>Choose your days and work mode.</Text>
            </View>
            <View style={[styles.activeStatus, weeklyAvailableCount ? styles.activeStatusOn : styles.activeStatusOff]}>
              <Text style={[styles.activeStatusText, weeklyAvailableCount ? styles.activeStatusTextOn : styles.activeStatusTextOff]}>
                {weeklyAvailableCount ? 'Active' : 'Not scheduled'}
              </Text>
            </View>
          </View>
          <Pressable style={styles.workModeRow} onPress={onOpenGroup} accessibilityRole="button">
            <View style={styles.workModeIcon}><Icon name="people-outline" color={colors.primary} size={21} /></View>
            <View style={styles.availabilityCopy}>
              <Text style={styles.workModeTitle}>{groupEnabled ? 'Group work is on' : 'Working alone'}</Text>
              <Text style={styles.workModeText}>{groupEnabled ? `${groupCapacity} people ready` : 'Add workers if you want to work together'}</Text>
            </View>
            <Icon name="chevron-forward" color={colors.muted} />
          </Pressable>
        </View>
      </>}

      {screen === 'profile' && <>
        <ProfileIdentityCard name={`${profile.firstName} ${profile.lastName}`.trim()} role="FARM WORKER" createdAt={profile.createdAt}
          avatar={<Pressable style={styles.workerAvatarPressable} onPress={() => setPhotoSourceOpen(true)} disabled={profileImageSaving} accessibilityRole="button" accessibilityLabel="Change profile photo">
            <LinearGradient colors={['#2563EB', '#60A5FA', '#4F46E5']} style={styles.workerAvatarGradient}>
              <View style={styles.workerAvatarInner}>
                {profile.profileImageUrl
                  ? <Image source={{ uri: profile.profileImageUrl }} style={styles.workerAvatarImage} />
                  : <Text style={styles.workerAvatarText}>{profile.firstName.charAt(0).toUpperCase() || 'F'}</Text>}
              </View>
            </LinearGradient>
            <View style={styles.workerCameraBadge}>
              {profileImageSaving ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Icon name="camera-outline" size={14} color="#FFFFFF" />}
            </View>
          </Pressable>} />
        <View style={styles.workerHeroCard}>
          <View style={[styles.profileMetricRow, compactProfileMetrics && styles.profileMetricStack]}>
            <View style={styles.profileMetric}><Text style={styles.profileMetricValue}>{selectedDates.size}</Text><Text style={styles.profileMetricLabel}>available days</Text></View>
            {!compactProfileMetrics && <View style={styles.metricDot} />}
            <View style={styles.profileMetric}><Text style={styles.profileMetricValue}>{profile.labourSkills.length}</Text><Text style={styles.profileMetricLabel}>skills</Text></View>
            {!compactProfileMetrics && <View style={styles.metricDot} />}
            <View style={styles.profileMetric}><Text style={styles.profileMetricValue}>{groupLoading || groupError ? '—' : groupCapacity}</Text><Text style={styles.profileMetricLabel}>group size</Text></View>
          </View>
        </View>

        <View style={styles.profileSectionCard}>
          <View style={styles.sectionHeadingRow}>
            <Text style={styles.profileSectionTitle}>WORK CREDENTIALS</Text>
            <Icon name="checkmark-done-circle-outline" size={20} color={colors.primary} />
          </View>
          <View style={styles.credentialRow}>
            <View style={styles.credentialIcon}><Icon name="phone-portrait-outline" size={18} /></View>
            <View style={styles.credentialCopy}><Text style={styles.credentialLabel}>Mobile Phone</Text><Text style={styles.credentialValue}>{profile.phone}</Text></View>
            <View style={styles.verifiedTag}><Icon name="checkmark-circle-outline" size={13} color={colors.text} /><Text style={styles.verifiedTagText}>VERIFIED</Text></View>
          </View>
          <View style={[styles.profileLocationGrid, compactCalendar && styles.profileLocationStack]}>
            <Pressable style={styles.profileLocationCard} onPress={() => navigateScreen('setup')} accessibilityRole="button" accessibilityLabel="Edit location">
              <View style={styles.locationLabelRow}><Icon name="location-outline" size={16} color={colors.primary} /><Text style={styles.locationLabel}>Location</Text></View>
              <Text style={styles.locationValue}>{profile.labourArea || 'Add location'}</Text>
            </Pressable>
            <Pressable style={styles.profileLocationCard} onPress={() => navigateScreen('setup')} accessibilityRole="button" accessibilityLabel="Edit travel radius">
              <View style={styles.locationLabelRow}><Icon name="navigate-outline" size={16} color={colors.primary} /><Text style={styles.locationLabel}>Radius</Text><Icon name="search-outline" size={13} color={colors.muted} /></View>
              <Text style={styles.locationValue}>{profile.labourTravelRadius !== null ? `${profile.labourTravelRadius} km` : 'Not set'}</Text>
            </Pressable>
          </View>
          <View style={styles.availabilityStatusRow}>
            <View style={[styles.availabilityDot, selectedDates.size > 0 && styles.availabilityDotOn]} />
            <Text style={styles.availabilityStatusText}>{selectedDates.size > 0 ? `${selectedDates.size} upcoming days marked available` : 'No upcoming days marked available'}</Text>
          </View>
        </View>

        <View style={styles.profileSectionCard}>
          <View style={styles.sectionHeadingRow}>
            <Text style={styles.profileSectionTitle}>SKILLS &amp; EXPERTISE</Text>
            <Pressable onPress={() => { setSkills(profile.labourSkills); navigateScreen('skills'); }} accessibilityRole="button">
              <Text style={styles.addSkillText}>+ Add Skill</Text>
            </Pressable>
          </View>
          {profile.labourSkills.length
            ? <View style={styles.profileSkillList}>{profile.labourSkills.map((skill) => <View key={skill} style={styles.profileSkillChip}>
              <Icon name="leaf-outline" size={15} color={colors.primary} />
              <Text style={styles.profileSkillText}>{skill}</Text>
            </View>)}</View>
            : <Text style={styles.profileSectionHint}>Add skills so farmers can find you for suitable work.</Text>}
        </View>

        <View style={styles.profileSectionCard}>
          <View style={styles.groupHeader}>
            <View style={styles.groupTitleRow}>
              <Text style={styles.groupTitle}>{groupLoading ? 'Loading group…' : `Group of ${groupCapacity}`}</Text>
              <Text style={styles.groupOptional}>OPTIONAL</Text>
            </View>
            <View style={styles.groupIcon}><Icon name="people-outline" size={18} color={colors.primary} /></View>
          </View>
          <Text style={styles.groupNames}>
            {groupError
              ? `Could not load group details: ${groupError}`
              : groupMemberNames.length
                ? groupMemberNames.join(', ')
                : 'Work on your own or add trusted people to your group.'}
          </Text>
          <Pressable style={styles.manageGroupButton} onPress={onOpenGroup} accessibilityRole="button">
            <Icon name="people-outline" size={18} color={colors.primary} />
            <Text style={styles.manageGroupText}>Manage group</Text>
          </Pressable>
        </View>

        <Pressable style={styles.languageRow} onPress={() => setLanguagePickerOpen(true)} accessibilityRole="button" accessibilityLabel="Change preferred language">
          <View style={styles.languageIcon}><Icon name="language-outline" size={20} color={colors.primary} /></View>
          <View style={styles.languageCopy}>
            <Text style={styles.languageLabel}>Preferred Language</Text>
            <Text style={styles.languageValue}>{profile.preferredLanguage === 'en' ? 'English' : 'Telugu'}</Text>
          </View>
          <Icon name="chevron-forward" size={19} color={colors.muted} />
        </Pressable>

        <Pressable style={styles.languageRow} onPress={onOpenReviews} accessibilityRole="button" accessibilityLabel="Open my reviews">
          <View style={styles.languageIcon}><Icon name="star-outline" size={20} color={colors.primary} /></View>
          <View style={styles.languageCopy}><Text style={styles.languageLabel}>My reviews</Text><Text style={styles.languageValue}>See what farmers say about you</Text></View>
          <Icon name="chevron-forward" size={19} color={colors.muted} />
        </Pressable>

        {!!onSwitchRole && <Pressable style={styles.languageRow} onPress={onSwitchRole} accessibilityRole="button" accessibilityLabel={profile.roles.length > 1 ? 'Switch profile' : 'Add another profile'}>
          <View style={styles.languageIcon}><Icon name="swap-horizontal-outline" size={20} color={colors.primary} /></View>
          <View style={styles.languageCopy}><Text style={styles.languageLabel}>{profile.roles.length > 1 ? 'Switch profile' : 'Add another profile'}</Text><Text style={styles.languageValue}>{profile.roles.length > 1 ? 'Choose farmer or farm worker' : 'Add a farmer or farm worker profile'}</Text></View>
          <Icon name="chevron-forward" size={19} color={colors.muted} />
        </Pressable>}

        <Pressable style={styles.languageRow} onPress={onOpenHelpSupport} accessibilityRole="button" accessibilityLabel="Open help and support">
          <View style={styles.languageIcon}><Icon name="help-circle-outline" size={20} color={colors.primary} /></View>
          <View style={styles.languageCopy}><Text style={styles.languageLabel}>Help & support</Text><Text style={styles.languageValue}>Get answers or contact Farmhands</Text></View>
          <Icon name="chevron-forward" size={19} color={colors.muted} />
        </Pressable>

        <Pressable style={styles.languageRow} onPress={onOpenReportSupport} accessibilityRole="button" accessibilityLabel="Report a problem">
          <View style={styles.languageIcon}><Icon name="flag-outline" size={20} color={colors.danger} /></View>
          <View style={styles.languageCopy}><Text style={styles.languageLabel}>Report a problem</Text><Text style={styles.languageValue}>Tell us about an issue or unsafe experience</Text></View>
          <Icon name="chevron-forward" size={19} color={colors.muted} />
        </Pressable>

        <Pressable style={styles.languageRow} onPress={onOpenAccountSettings} accessibilityRole="button" accessibilityLabel="Open privacy and settings">
          <View style={styles.languageIcon}><Icon name="settings-outline" size={20} color={colors.primary} /></View>
          <View style={styles.languageCopy}><Text style={styles.languageLabel}>Privacy & settings</Text><Text style={styles.languageValue}>Notifications, policies, and account deletion</Text></View>
          <Icon name="chevron-forward" size={19} color={colors.muted} />
        </Pressable>

        <Pressable style={styles.logoutButton} onPress={() => setConfirmSignOut(true)} disabled={signingOut} accessibilityRole="button">
          <Icon name="log-out-outline" size={18} color={colors.primary} />
          <Text style={styles.signOutText}>{signingOut ? 'Signing out…' : 'Log out'}</Text>
        </Pressable>
      </>}

      {!!error && !(screen === 'home' && newRequestPreview && dismissedRequestId !== newRequestPreview.request.id)
        && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
    </ScrollView>

    {screen === 'setup' && <View style={styles.footer}>
      <PrimaryButton label={saving ? 'Saving profile…' : editingExistingProfile ? 'Save profile' : 'Continue'} onPress={() => { void saveSetup(); }} disabled={saving} />
    </View>}
    {screen === 'skills' && <View style={styles.footer}>
      <PrimaryButton label={saving ? 'Saving…' : 'Save skills'} onPress={() => { void saveSkills(); }} disabled={saving} />
    </View>}
    {screen === 'availability' && <View style={styles.footer}>
      <PrimaryButton label={saving ? 'Saving…' : 'Save availability'} onPress={() => { void saveAvailability(); }} disabled={saving || bookingsLoading || !!bookingsError} />
    </View>}
    {screen !== 'setup' && <View style={roleNavigationStyles.tabBar} accessibilityRole="tablist">
      <TabButton label="Home" icon="home-outline" selected={screen === 'home'} onPress={goHome} />
      <TabButton label="Requests" icon="notifications-outline" selected={false} badgeCount={newRequestCount} onPress={onOpenRequests} />
      <TabButton label="Bookings" icon="reader-outline" selected={false} onPress={onOpenBookings} />
      <TabButton label="Profile" icon="person-outline" selected={screen === 'profile'} onPress={() => navigateScreen('profile')} />
    </View>}
    <Modal visible={availabilityChoiceDate !== null} transparent animationType="slide" onRequestClose={() => setAvailabilityChoiceDate(null)}>
      <KeyboardAvoidingView style={styles.modalBackdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.availabilityChoiceSheet}>
          <View style={styles.choiceHeader}>
            <View style={styles.choiceHeaderCopy}>
              <Text style={styles.confirmTitle}>Set availability</Text>
              {!!availabilityChoiceDate && <Text style={styles.confirmCopy}>
                {new Date(`${availabilityChoiceDate}T00:00:00`).toLocaleDateString('en-IN', { dateStyle: 'full' })}
              </Text>}
            </View>
            <Pressable style={styles.choiceClose} onPress={() => setAvailabilityChoiceDate(null)} accessibilityRole="button" accessibilityLabel="Close availability">
              <Icon name="close" size={20} color={colors.muted} />
            </Pressable>
          </View>
          <ScrollView style={styles.choiceScroll} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            <AvailabilitySelectField
              label="Who’s available?"
              value={choiceCapacity === 1 ? 'Just me' : `Group · ${choiceCapacity} people`}
              open={openAvailabilitySelect === 'people'}
              onToggle={() => setOpenAvailabilitySelect((current) => current === 'people' ? null : 'people')}
              options={[
                { value: '1', label: 'Just me' },
                ...(groupEnabled && groupCapacity > 1 ? [{ value: String(groupCapacity), label: `Group · ${groupCapacity} people` }] : []),
              ]}
              selected={[String(choiceCapacity)]}
              onSelect={(value) => { setChoiceCapacity(Number(value)); setOpenAvailabilitySelect(null); }}
            />
            <AvailabilitySelectField
              label="Work you can do"
              value={choiceSkills.length === 1 ? choiceSkills[0] : choiceSkills.length ? `${choiceSkills.length} work types selected` : 'Select work types'}
              open={openAvailabilitySelect === 'work'}
              onToggle={() => setOpenAvailabilitySelect((current) => current === 'work' ? null : 'work')}
              options={profile.labourSkills.filter((skill) => FARM_WORK_SKILLS.includes(skill)).map((skill) => ({ value: skill, label: skill }))}
              selected={choiceSkills}
              multiple
              onSelect={(skill) => {
                setChoiceSkills((current) => current.includes(skill) ? current.filter((item) => item !== skill) : [...current, skill]);
                setChoiceError('');
              }}
              onDone={() => setOpenAvailabilitySelect(null)}
            />
            <AvailabilitySelectField
              label="Expected pay per person / day"
              value={choicePay === null ? 'Farmer can offer' : choicePay === 'other' ? 'Other amount' : `₹${choicePay}`}
              open={openAvailabilitySelect === 'pay'}
              onToggle={() => setOpenAvailabilitySelect((current) => current === 'pay' ? null : 'pay')}
              options={[
                { value: 'offer', label: 'Farmer can offer' },
                ...EXPECTED_PAY_OPTIONS.map((amount) => ({ value: String(amount), label: `₹${amount}` })),
                { value: 'other', label: 'Other amount' },
              ]}
              selected={[choicePay === null ? 'offer' : String(choicePay)]}
              onSelect={(value) => {
                setChoicePay(value === 'offer' ? null : value === 'other' ? 'other' : Number(value));
                setChoiceError('');
                setOpenAvailabilitySelect(null);
              }}
            />
            {choicePay === 'other' && <Field label="Expected pay (₹)" value={customChoicePay} onChangeText={(value) => { setCustomChoicePay(value); setChoiceError(''); }} placeholder="Enter amount" keyboardType="number-pad" />}
            <Text style={styles.choiceHelp}>The farmer sends the final offer. You can accept or decline.</Text>
            {!!choiceError && <FieldError>{choiceError}</FieldError>}
          <SharedPrimaryButton label="Save this date" onPress={() => chooseAvailability(choiceCapacity)} />
          {!!availabilityChoiceDate && selectedDates.has(availabilityChoiceDate) && <Pressable style={styles.unavailableChoice} onPress={() => chooseAvailability(null)} accessibilityRole="button">
            <Text style={styles.unavailableChoiceText}>Mark unavailable</Text>
          </Pressable>}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
    <Modal visible={languagePickerOpen} transparent animationType="fade" onRequestClose={() => setLanguagePickerOpen(false)}>
      <View style={styles.modalBackdrop}>
        <View style={styles.confirmCard}>
          <Text style={styles.confirmTitle}>Preferred language</Text>
          <Pressable style={styles.languageOption} onPress={() => { void savePreferredLanguage('en'); }} disabled={saving} accessibilityRole="radio" accessibilityState={{ selected: profile.preferredLanguage === 'en' }}>
            <Text style={styles.languageOptionText}>English</Text>
            {profile.preferredLanguage === 'en' && <Icon name="checkmark-circle" size={19} color={colors.primary} />}
          </Pressable>
          <View style={[styles.languageOption, styles.languageOptionDisabled]}>
            <View><Text style={styles.languageOptionText}>Telugu</Text><Text style={styles.languageComingSoon}>Coming soon</Text></View>
            {profile.preferredLanguage === 'te' && <Icon name="checkmark-circle" size={19} color={colors.primary} />}
          </View>
          <Pressable style={styles.confirmCancel} onPress={() => setLanguagePickerOpen(false)} accessibilityRole="button">
            <Text style={styles.confirmCancelText}>Close</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
    <LogoutConfirmModal
      visible={confirmSignOut}
      loading={signingOut}
      onCancel={() => setConfirmSignOut(false)}
      onConfirm={() => { setConfirmSignOut(false); void signOut(); }}
    />
    <Modal visible={quickAction === 'decline'} transparent animationType="slide" onRequestClose={() => setQuickAction(null)}>
      <View style={styles.modalBackdrop}>
        <ScrollView style={styles.quickDeclineScroll} contentContainerStyle={styles.confirmCard}>
          <Text style={styles.confirmTitle}>Why decline?</Text>
          <Text style={styles.confirmCopy}>Choose one reason so the farmer gets a clear answer.</Text>
          {QUICK_DECLINE_REASONS.map((reason) => <Pressable key={reason.value} style={styles.quickReason} onPress={() => { void declineNewRequest(reason.value); }} disabled={quickResponding} accessibilityRole="button">
            <Text style={styles.quickReasonText}>{reason.label}</Text>
            <Icon name="chevron-forward" color={colors.muted} size={18} />
          </Pressable>)}
          {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
          <Pressable style={styles.confirmCancel} onPress={() => setQuickAction(null)} disabled={quickResponding} accessibilityRole="button">
            <Text style={styles.confirmCancelText}>Go back</Text>
          </Pressable>
        </ScrollView>
      </View>
    </Modal>
    <PhotoSourceDialog
      visible={photoSourceOpen}
      onTakePhoto={() => { void chooseProfileImage('camera'); }}
      onChooseGallery={() => { void chooseProfileImage('library'); }}
      onCancel={() => setPhotoSourceOpen(false)}
    />
  </View>;
}

function Field({ label, value, onChangeText, placeholder, keyboardType, onSubmitEditing, error }: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'number-pad';
  onSubmitEditing?: () => void;
  error?: string;
}) {
  return <View style={styles.field}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <AppTextInput
      style={[styles.input, Boolean(error) && styles.inputError]}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={colors.muted}
      keyboardType={keyboardType}
      onSubmitEditing={onSubmitEditing}
      accessibilityLabel={label}
    />
    <FieldError>{error}</FieldError>
  </View>;
}

function SkillChips({ skills, onRemove }: { skills: string[]; onRemove: (skill: string) => void }) {
  if (!skills.length) return <Text style={styles.helperText}>Add one or more skills so farmers can find you.</Text>;
  return <View style={styles.chipRow}>
    {skills.map((skill) => <Pressable
      key={skill}
      style={styles.skillChip}
      onPress={() => onRemove(skill)}
      accessibilityRole="button"
      accessibilityLabel={`Remove ${skill}`}
    >
      <Text style={styles.skillChipText}>{skill}</Text>
      <Icon name="close" size={14} color={colors.primary} />
    </Pressable>)}
  </View>;
}

function AvailabilitySelectField({ label, value, open, onToggle, options, selected, onSelect, multiple = false, onDone }: {
  label: string;
  value: string;
  open: boolean;
  onToggle: () => void;
  options: Array<{ value: string; label: string }>;
  selected: string[];
  onSelect: (value: string) => void;
  multiple?: boolean;
  onDone?: () => void;
}) {
  return <View style={styles.choiceField}>
    <Text style={styles.choiceLabel}>{label}</Text>
    <Pressable style={[styles.choiceSelect, open && styles.choiceSelectOpen]} onPress={onToggle}
      accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} accessibilityState={{ expanded: open }}>
      <Text style={styles.choiceSelectValue}>{value}</Text>
      <Icon name={open ? 'chevron-up' : 'chevron-down'} size={19} color={colors.primary} />
    </Pressable>
    {open && <View style={styles.choiceOptions}>
      <ScrollView style={styles.choiceOptionsScroll} nestedScrollEnabled keyboardShouldPersistTaps="handled">
        {options.map((option) => {
          const checked = selected.includes(option.value);
          return <Pressable key={option.value} style={[styles.choiceOption, checked && styles.choiceOptionSelected]}
            onPress={() => onSelect(option.value)} accessibilityRole={multiple ? 'checkbox' : 'radio'}
            accessibilityState={{ checked }}>
            {!multiple && <Icon name={checked ? 'radio-button-on' : 'radio-button-off'} size={20} color={checked ? colors.primary : colors.muted} />}
            <Text style={styles.choiceOptionText}>{option.label}</Text>
            {multiple && checked && <Icon name="checkmark" size={20} color={colors.primary} />}
          </Pressable>;
        })}
      </ScrollView>
      {multiple && <Pressable style={styles.choiceDone} onPress={onDone} accessibilityRole="button">
        <Text style={styles.choiceDoneText}>Done</Text>
      </Pressable>}
    </View>}
  </View>;
}

function OptionChip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable
    style={[styles.optionChip, selected && styles.optionChipSelected]}
    onPress={onPress}
    accessibilityRole="radio"
    accessibilityState={{ checked: selected }}
  >
    <Icon name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={17} color={selected ? colors.primary : colors.muted} />
    <Text style={[styles.optionChipText, selected && styles.optionChipTextSelected]}>{label}</Text>
  </Pressable>;
}

function MonthButton({ label, icon, onPress }: { label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void }) {
  return <Pressable style={styles.monthButton} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}>
    <Icon name={icon} size={20} />
  </Pressable>;
}

function PrimaryButton({ label, onPress, disabled }: { label: string; onPress: () => void; disabled: boolean }) {
  return <SharedPrimaryButton label={label} onPress={onPress} disabled={disabled} loading={disabled} />;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: spacing.xl, paddingTop: 22, paddingBottom: 24 },
  footerSafeContent: { paddingBottom: 116 },
  profileContent: { maxWidth: 480, paddingHorizontal: 16, paddingTop: 7, paddingBottom: 20 },
  profileHeadingRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  profileHeaderButton: { ...appHeaderButton },
  profileHeaderEditButton: { ...appHeaderButton, minWidth: 84, height: undefined, minHeight: 48, flexDirection: 'row', gap: 6, paddingHorizontal: 12, backgroundColor: colors.primarySoft },
  profileHeaderEditText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  pressed: { transform: [{ scale: 0.98 }] },
  profilePageHeading: { flex: 1, color: colors.text, fontSize: 30, lineHeight: 37, fontWeight: '800', letterSpacing: -0.8, textAlign: 'center' },
  headingRow: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 },
  homeHeadingRow: { marginBottom: 20 },
  profileBackButton: { ...appHeaderButton, marginRight: 12 },
  headingCopy: { flex: 1 },
  heading: { color: colors.text, fontSize: 32, lineHeight: 39, fontWeight: '800', letterSpacing: -0.8 },
  headingAccent: { color: '#3477F6' },
  subtitle: { color: colors.muted, fontSize: 16, lineHeight: 23, marginTop: 3 },
  pageTitle: { color: colors.text, fontSize: 32, lineHeight: 38, fontWeight: '800', letterSpacing: -0.8, marginBottom: 5 },
  pageSubtitle: { color: colors.muted, fontSize: 16, lineHeight: 23, marginBottom: 24 },
  field: { marginBottom: 18 },
  fieldLabel: { color: colors.muted, fontSize: 15, fontWeight: '600', marginBottom: 8 },
  optionHint: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: -3, marginBottom: 10 },
  input: { minHeight: 56, borderWidth: 1, borderColor: colors.border, borderRadius: radii.lg, paddingHorizontal: 17, color: colors.text, backgroundColor: colors.surface, fontSize: 17 },
  inputError: { borderColor: colors.danger, backgroundColor: colors.dangerSoft },
  secondaryButton: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, marginBottom: 14, ...shadows.card },
  secondaryButtonText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 },
  optionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 18 },
  optionChip: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 13, borderWidth: 1, borderColor: colors.border, borderRadius: 22, backgroundColor: colors.surface },
  optionChipSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  optionChipText: { color: colors.text, fontSize: 13, fontWeight: '600' },
  optionChipTextSelected: { color: colors.primary, fontWeight: '700' },
  skillChip: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 22, borderWidth: 1, borderColor: '#CBD5E1', backgroundColor: colors.surface },
  skillChipText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  helperText: { color: colors.muted, fontSize: 14, lineHeight: 21, marginBottom: 18 },
  footer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 12, backgroundColor: 'transparent' },
  primaryButton: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: radii.xl, backgroundColor: colors.primary, paddingHorizontal: 18, ...shadows.card },
  primaryButtonText: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  buttonDisabled: { opacity: 0.75 },
  tabBar: { minHeight: 74, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  tab: { minWidth: 76, minHeight: 62, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 8 },
  tabIcon: { position: 'relative' },
  requestBadge: { position: 'absolute', top: -8, right: -5, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: 9, backgroundColor: colors.danger },
  requestBadgeText: { color: '#FFFFFF', fontSize: 10, lineHeight: 13, fontWeight: '800' },
  tabLabel: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  tabLabelSelected: { color: colors.primary },
  requestCountError: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 12, paddingVertical: 8, marginBottom: 12, borderRadius: 12, backgroundColor: '#FEF2F2' },
  requestCountErrorText: { flex: 1, color: colors.danger, fontSize: 13, lineHeight: 18 },
  newRequestCard: { position: 'relative', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-start', gap: 12, padding: 16, marginBottom: 14, borderWidth: 1, borderColor: '#BFD5FF', borderRadius: radii.xl, backgroundColor: colors.primarySoft, ...shadows.card },
  newRequestIcon: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21, backgroundColor: colors.surface },
  newRequestCopy: { flex: 1, minWidth: 0, paddingRight: 32 },
  newRequestEyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 0.8, marginBottom: 3 },
  newRequestTitle: { color: colors.text, fontSize: 16, lineHeight: 21, fontWeight: '800' },
  newRequestDetails: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  newRequestDistance: { color: colors.primary, fontSize: 13, lineHeight: 19, fontWeight: '700' },
  newRequestDistanceUnavailable: { color: colors.warning },
  newRequestDeadline: { color: colors.warning, fontSize: 12, lineHeight: 18, fontWeight: '700' },
  newRequestClose: { position: 'absolute', top: 4, right: 4, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  newRequestButton: { minHeight: 44, width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 22, backgroundColor: colors.primary },
  newRequestButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  newRequestActions: { width: '100%', flexDirection: 'row', gap: 8 },
  stackedRequestActions: { flexDirection: 'column' },
  fullRequestAction: { flex: 0 },
  newRequestAccept: { minHeight: 48, flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 21, backgroundColor: colors.primary },
  newRequestDecline: { minHeight: 48, flex: 1, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 21, backgroundColor: colors.surface },
  newRequestDeclineText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  quickReason: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 15, borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: colors.surface },
  quickReasonText: { color: colors.text, fontSize: 15, fontWeight: '700' },
  weeklySection: { padding: 17, marginBottom: 14, borderWidth: 1, borderColor: '#DFE8F5', borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  weeklyHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  availabilityCount: { minWidth: 82, alignItems: 'center', paddingHorizontal: 10, paddingVertical: 7, borderRadius: 13, backgroundColor: colors.primarySoft },
  availabilityCountValue: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  availabilityCountLabel: { color: colors.muted, fontSize: 10, fontWeight: '600' },
  weeklyProgressTrack: { height: 6, marginTop: 14, borderRadius: 3, backgroundColor: 'rgba(47, 107, 255, 0.14)', overflow: 'hidden' },
  weeklyProgressFill: { height: 6, borderRadius: 3, backgroundColor: colors.primary },
  weekStrip: { flexDirection: 'row', justifyContent: 'space-between', gap: 4, marginTop: 14, marginBottom: 12 },
  weekDay: { minHeight: 94, minWidth: 0, flex: 1, alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 1, borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: '#F8FAFD' },
  weekStripCompact: { flexWrap: 'wrap', justifyContent: 'flex-start', gap: 8 },
  weekDayQuarter: { flex: 0, width: '22%', minHeight: 76 },
  weekDayHalf: { flex: 0, width: '47%', minHeight: 76 },
  weekDayAvailable: { backgroundColor: colors.primary, borderColor: colors.primary },
  weekDayBooked: { backgroundColor: colors.warningSoft, borderColor: '#FDE68A' },
  weekDayToday: { borderWidth: 2, borderColor: colors.primary },
  weekDayDisabled: { opacity: 0.58 },
  weekDayCompactName: { fontSize: 13 },
  weekDayCompactStatus: { fontSize: 12 },
  weekDayName: { color: colors.text, fontSize: 10, fontWeight: '700', textTransform: 'uppercase' },
  weekDayNumber: { color: colors.text, fontSize: 18, fontWeight: '800' },
  weekDayTextAvailable: { color: '#FFFFFF' },
  weekDayTextBooked: { color: colors.warning },
  weekDayStatus: { width: '100%', textAlign: 'center', color: colors.muted, fontSize: 10, fontWeight: '700' },
  weekDayStatusAvailable: { color: '#FFFFFF' },
  weekDayStatusBooked: { color: colors.warning },
  weeklyFooter: { width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 12, marginTop: 2 },
  cutoffNote: { color: colors.warning, fontSize: 12, lineHeight: 18, marginTop: 6 },
  calendarLinkRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingHorizontal: 6, flexShrink: 0 },
  calendarLink: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  calendarDetails: { padding: 14, marginBottom: 16, borderRadius: 16, backgroundColor: colors.primarySoft },
  shiftCard: { padding: 18, marginBottom: 16, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  activeStatus: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1 },
  activeStatusOn: { backgroundColor: colors.successSoft, borderColor: '#A7F3D0' },
  activeStatusOff: { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
  activeStatusText: { fontSize: 11, fontWeight: '700' },
  activeStatusTextOn: { color: colors.success },
  activeStatusTextOff: { color: colors.muted },
  workModeRow: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 16, marginTop: 16, borderTopWidth: 1, borderTopColor: colors.border },
  workModeIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: colors.primarySoft },
  workModeTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  workModeText: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  infoCard: { minHeight: 94, alignItems: 'flex-start', gap: 8, padding: 18, marginBottom: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 22, backgroundColor: colors.surface },
  availabilityNotice: { marginTop: 10, paddingHorizontal: 12, borderRadius: 12, backgroundColor: colors.surfaceMuted },
  noticeRetry: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' },
  availabilityCopy: { flex: 1, gap: 5 },
  cardHeading: { color: colors.text, fontSize: 18, lineHeight: 24, fontWeight: '700' },
  cardText: { color: colors.muted, fontSize: 15, lineHeight: 21 },
  sectionTitle: { color: colors.text, fontSize: 21, fontWeight: '700', marginTop: 8, marginBottom: 12 },
  emptyCard: { alignItems: 'center', gap: 9, padding: 24, borderWidth: 1, borderColor: colors.border, borderRadius: 22, backgroundColor: colors.surface },
  errorText: { color: colors.danger, fontSize: 14, lineHeight: 20, marginVertical: 12 },
  monthHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24, gap: 8 },
  monthTitle: { color: colors.text, fontSize: 22, fontWeight: '700' },
  monthControls: { flexDirection: 'row', gap: 10 },
  monthButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  // Keep exactly seven non-shrinking columns. Without an explicit grid width and
  // flex basis, React Native Web can shrink selected Pressables to their text
  // width, which renders available dates as thin vertical bars on mobile.
  calendarGrid: { width: '100%', alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', marginBottom: 22 },
  weekday: { width: '14.285714%', flexBasis: '14.285714%', flexGrow: 0, flexShrink: 0, height: 36, textAlign: 'center', color: colors.muted, fontSize: 14, fontWeight: '700' },
  calendarCell: { width: '14.285714%', flexBasis: '14.285714%', flexGrow: 0, flexShrink: 0, minHeight: 56, alignItems: 'stretch', justifyContent: 'center' },
  calendarListCell: { width: '100%', marginBottom: 4 },
  calendarListButton: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, paddingHorizontal: 12, borderRadius: 14 },
  calendarListDate: { flex: 1 },
  calendarListStatus: { flexShrink: 1, color: colors.muted, fontSize: 14, fontWeight: '600' },
  calendarCellButton: { width: '100%', alignSelf: 'stretch', minHeight: 56, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  calendarDayAvailable: { backgroundColor: colors.primary },
  calendarDayBooked: { backgroundColor: colors.warningSoft, borderWidth: 1, borderColor: '#FDE68A' },
  calendarDayPast: { opacity: 0.4 },
  calendarDayText: { color: colors.text, fontSize: 16, fontWeight: '500' },
  calendarDayCapacity: { width: '100%', color: '#FFFFFF', fontSize: 10, lineHeight: 13, fontWeight: '700', textAlign: 'center' },
  calendarDayTextAvailable: { color: '#FFFFFF', fontWeight: '700' },
  calendarDayTextBooked: { color: colors.warning, fontWeight: '700' },
  calendarDayTextPast: { color: colors.muted },
  legendRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 20, marginBottom: 18 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  legendFree: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.primary },
  legendBooked: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.warningSoft, borderWidth: 1, borderColor: '#FDE68A' },
  legendUnavailable: { width: 18, height: 18, borderRadius: 9, backgroundColor: colors.surfaceMuted },
  quickActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  outlineChip: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 23, borderWidth: 1, borderColor: '#CBD5E1' },
  outlineChipText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  workerHeroCard: { alignItems: 'center', padding: 18, marginBottom: 14, borderRadius: 24, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, shadowColor: colors.primary, shadowOpacity: 0.06, shadowRadius: 16, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
  workerAvatarPressable: { width: 72, height: 72, position: 'relative' },
  workerAvatarGradient: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center', padding: 3, borderRadius: 36 },
  workerAvatarInner: { width: 66, height: 66, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: 33, borderWidth: 2, borderColor: colors.surface, backgroundColor: colors.primarySoft },
  workerAvatarImage: { width: '100%', height: '100%' },
  workerAvatarText: { color: colors.primary, fontSize: 34, fontWeight: '800' },
  workerCameraBadge: { position: 'absolute', right: 2, bottom: 1, width: 27, height: 27, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 2, borderColor: colors.surface, backgroundColor: colors.primary },
  workerIdentity: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 9 },
  profileName: { flexShrink: 1, maxWidth: '100%', color: colors.text, fontSize: 21, fontWeight: '700', textAlign: 'center' },
  roleBadge: { backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: '#DBEAFE', paddingHorizontal: 11, paddingVertical: 4, borderRadius: 13 },
  roleBadgeText: { color: colors.primary, fontSize: 10, fontWeight: '700', letterSpacing: 0.6 },
  profileMetricRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 13, marginTop: 12 },
  profileMetric: { alignItems: 'center' },
  profileMetricValue: { color: colors.primary, fontSize: 15, fontWeight: '800' },
  profileMetricLabel: { color: colors.muted, fontSize: 13, marginTop: 1 },
  profileMetricStack: { flexDirection: 'column', alignItems: 'stretch', gap: 8 },
  metricDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#CBD5E1' },
  profileSectionCard: { padding: 16, marginBottom: 14, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  sectionHeadingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 12 },
  profileSectionTitle: { color: '#64748B', fontSize: 12, fontWeight: '600', letterSpacing: 0.8 },
  credentialRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 11, padding: 10, marginBottom: 8, borderRadius: 15, backgroundColor: colors.screenTop },
  credentialIcon: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', borderRadius: 11, backgroundColor: colors.surface },
  credentialCopy: { flex: 1, minWidth: 0 },
  credentialLabel: { color: colors.muted, fontSize: 11 },
  credentialValue: { color: colors.text, fontSize: 13, fontWeight: '700', marginTop: 2 },
  verifiedTag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 13, borderWidth: 1, borderColor: '#BFDBFE', backgroundColor: colors.primarySoft },
  verifiedTagText: { color: colors.primary, fontSize: 8, fontWeight: '700' },
  profileLocationStack: { flexDirection: 'column' },
  profileLocationGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 9, marginTop: 2 },
  profileLocationCard: { flex: 1, minWidth: 0, minHeight: 74, justifyContent: 'center', padding: 11, borderRadius: 15, backgroundColor: colors.screenTop },
  locationLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 6 },
  locationLabel: { flex: 1, color: colors.muted, fontSize: 11 },
  locationValue: { color: colors.text, fontSize: 13, fontWeight: '700' },
  availabilityStatusRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 10, paddingHorizontal: 2 },
  availabilityDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.border },
  availabilityDotOn: { backgroundColor: colors.success },
  availabilityStatusText: { color: colors.muted, fontSize: 10 },
  addSkillText: { color: colors.primary, fontSize: 12, fontWeight: '600' },
  profileSkillList: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  profileSkillChip: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20, backgroundColor: colors.screenTop },
  profileSkillText: { color: colors.text, fontSize: 12, fontWeight: '500' },
  profileSectionHint: { color: colors.muted, fontSize: 12, lineHeight: 18 },
  groupHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 5 },
  groupTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  groupTitle: { color: colors.text, fontSize: 16, fontWeight: '600' },
  groupOptional: { color: colors.muted, fontSize: 10, fontWeight: '600', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: colors.surfaceMuted },
  groupIcon: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: colors.primarySoft },
  groupNames: { color: colors.muted, fontSize: 12, lineHeight: 19, marginVertical: 8 },
  manageGroupButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 14, backgroundColor: colors.primarySoft },
  manageGroupText: { color: colors.primary, fontSize: 13, fontWeight: '600' },
  languageRow: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 11, padding: 12, marginBottom: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 19, backgroundColor: colors.surface },
  languageIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: colors.primarySoft },
  languageCopy: { flex: 1 },
  languageLabel: { color: colors.muted, fontSize: 11 },
  languageValue: { color: colors.text, fontSize: 13, fontWeight: '600', marginTop: 2 },
  languageOption: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, marginTop: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 13 },
  languageOptionText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  languageOptionDisabled: { opacity: 0.55 },
  languageComingSoon: { color: colors.muted, fontSize: 10, marginTop: 2 },
  logoutButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginBottom: 16, borderWidth: 1, borderColor: '#FECDD3', borderRadius: 16, backgroundColor: colors.surface },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(20, 32, 23, 0.48)', justifyContent: 'center', padding: 22 },
  quickDeclineScroll: { flexGrow: 0, flexShrink: 1, width: '100%', maxWidth: 420, alignSelf: 'center' },
  confirmCard: { width: '100%', maxWidth: 420, alignSelf: 'center', backgroundColor: colors.surface, borderRadius: 18, padding: 20 },
  confirmTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  confirmCopy: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 8 },
  availabilityChoiceSheet: { width: '100%', maxWidth: 480, maxHeight: '92%', alignSelf: 'center', padding: 22, borderRadius: 24, backgroundColor: colors.surface },
  choiceHeader: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 8 },
  choiceHeaderCopy: { flex: 1 },
  choiceClose: { width: 48, height: 48, borderRadius: 20, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  choiceScroll: { flexGrow: 0, flexShrink: 1 },
  choiceField: { marginTop: 12 },
  choiceLabel: { color: colors.text, fontSize: 14, fontWeight: '700', marginBottom: 7 },
  choiceSelect: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, backgroundColor: colors.surface },
  choiceSelectOpen: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  choiceSelectValue: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  choiceOptions: { marginTop: 5, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, overflow: 'hidden', backgroundColor: colors.surface },
  choiceOptionsScroll: { maxHeight: 180, flexGrow: 0 },
  choiceOption: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, paddingVertical: 8 },
  choiceOptionSelected: { backgroundColor: colors.primarySoft },
  choiceOptionText: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '500' },
  choiceDone: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderTopWidth: 1, borderColor: colors.border },
  choiceDoneText: { color: colors.primary, fontSize: 14, fontWeight: '700' },
  choiceHelp: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 14, marginBottom: 14 },
  availabilityChoice: { minHeight: 70, justifyContent: 'center', paddingHorizontal: 15, paddingVertical: 11, marginTop: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 16, backgroundColor: colors.surface },
  availabilityChoiceTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  availabilityChoiceCopy: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 4 },
  unavailableChoice: { minHeight: 48, justifyContent: 'center', alignItems: 'center', marginTop: 12, borderRadius: 14, backgroundColor: '#FEF2F2' },
  unavailableChoiceText: { color: colors.danger, fontSize: 14, fontWeight: '700' },
  confirmActions: { flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: 8, marginTop: 18 },
  confirmCancel: { minHeight: 40, paddingHorizontal: 13, justifyContent: 'center', borderRadius: 9 },
  confirmCancelText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  confirmSignOut: { minHeight: 40, paddingHorizontal: 15, justifyContent: 'center', alignItems: 'center', borderRadius: 9, backgroundColor: colors.danger },
  confirmSignOutText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  profileRow: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  profileValue: { color: colors.text, fontSize: 15, fontWeight: '700', textAlign: 'right', flexShrink: 1 },
  rowDivider: { height: 1, backgroundColor: colors.border },
  signOutText: { color: colors.primary, fontSize: 15, fontWeight: '600' },
});
