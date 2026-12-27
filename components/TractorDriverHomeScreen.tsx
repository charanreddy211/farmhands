import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Modal, Platform, Pressable as NativePressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import PlaceAutocompleteField from './PlaceAutocompleteField';
import { updateProfile, updateTractorLocation, type UpdateProfileInput, type UserProfile } from '../api/profile';
import { createIdempotencyKey, fetchBookings, fetchWorkerRequests, respondToRequest, type BookingListItem, type RequestDeclineReason, type WorkerRequest } from '../api/requests';
import { appHeaderButton, colors, radii, shadows, spacing } from '../theme';
import LogoutConfirmModal from './LogoutConfirmModal';
import { MotionPressable, StatusBadge } from './ui';
import TractorTimeSlots from './TractorTimeSlots';

const Pressable = MotionPressable;

type DriverScreen = 'home' | 'schedule' | 'profile' | 'earnings' | 'edit';
type TractorServiceMode = 'tractor_driver' | 'driver_only';

const tractorDeclineReasons: Array<{ value: RequestDeclineReason; label: string }> = [
  { value: 'already_booked', label: 'Already booked' },
  { value: 'too_far', label: 'Too far' },
  { value: 'tractor_needs_repair', label: 'Tractor needs repair' },
  { value: 'field_not_suitable', label: 'Field not suitable' },
];

type Props = {
  profile: UserProfile;
  initialScreen?: 'home' | 'profile';
  onProfileChange: (profile: UserProfile) => void;
  onOpenBookings: (requestId?: string) => void;
  onOpenRequests: () => void;
  onOpenHelpSupport?: () => void;
  onSwitchRole?: () => void;
  onSignOut: () => void;
};

function tractorTimeLabel(startAt: string, durationHours: number): string {
  const start = new Date(startAt);
  const end = new Date(start.getTime() + durationHours * 60 * 60 * 1000);
  const format = (date: Date) => date.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
  });
  return `${format(start)}–${format(end)}`;
}

function farmDateKey(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(date);
}

function addDaysToFarmDate(dateKey: string, days: number): string {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function scheduleDayLabel(dateKey: string): string {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  return date.toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric' });
}

export default function TractorDriverHomeScreen({ profile, initialScreen = 'home', onProfileChange, onOpenBookings, onOpenRequests, onOpenHelpSupport, onSwitchRole, onSignOut }: Props) {
  const [screen, setScreen] = useState<DriverScreen>(initialScreen);
  const [tractorBookings, setTractorBookings] = useState<BookingListItem[]>([]);
  const [bookingsError, setBookingsError] = useState('');
  const [earningsBookings, setEarningsBookings] = useState<BookingListItem[]>([]);
  const [earningsLoading, setEarningsLoading] = useState(false);
  const [earningsError, setEarningsError] = useState('');
  const [saving, setSaving] = useState(false);
  const onlineChangeInFlight = useRef(false);
  const [error, setError] = useState('');
  const [logoutVisible, setLogoutVisible] = useState(false);
  const [editFromHome, setEditFromHome] = useState(false);
  const [newRequestCount, setNewRequestCount] = useState(0);
  const [newRequestPreview, setNewRequestPreview] = useState<WorkerRequest | null>(null);
  const [quickAction, setQuickAction] = useState<{ request: WorkerRequest; action: 'accept' | 'decline' } | null>(null);
  const [responseSaving, setResponseSaving] = useState(false);
  const [responseError, setResponseError] = useState('');
  const [requestRefresh, setRequestRefresh] = useState(0);
  const responseInFlight = useRef(false);
  const responseKeys = useRef(new Map<string, string>());
  const rateLabel = profile.tractorRate && profile.tractorRateType
    ? `₹${profile.tractorRate.toLocaleString('en-IN')} per ${profile.tractorRateType}`
    : 'Rate not set';

  function openQuickAction(request: WorkerRequest, action: 'accept' | 'decline') {
    setResponseError('');
    setQuickAction({ request, action });
  }

  async function submitQuickResponse(reason?: RequestDeclineReason) {
    if (!quickAction || responseInFlight.current) return;
    const { request, action } = quickAction;
    if (action === 'decline' && !reason) return;
    const status = action === 'accept' ? 'accepted' : 'declined';
    const keyId = `${request.request.id}:${status}:${reason ?? ''}`;
    const key = responseKeys.current.get(keyId) ?? createIdempotencyKey(`request-${status}`);
    responseKeys.current.set(keyId, key);
    responseInFlight.current = true;
    setResponseSaving(true);
    setResponseError('');
    try {
      await respondToRequest(request.request.id, profile.id, status, reason, key);
      responseKeys.current.delete(keyId);
      setQuickAction(null);
      setNewRequestPreview(null);
      setNewRequestCount((count) => Math.max(0, count - 1));
      setRequestRefresh((value) => value + 1);
    } catch (responseError) {
      setResponseError(responseError instanceof Error ? responseError.message : 'Could not save your response. Please try again.');
    } finally {
      responseInFlight.current = false;
      setResponseSaving(false);
    }
  }

  async function toggleOnline() {
    if (onlineChangeInFlight.current) return;
    if (profile.tractorInRepair) {
      setError('Turn off unavailable mode before going online.');
      return;
    }
    if (!profile.tractorOnline && !profile.tractorServiceMode) {
      setError('Complete your service profile before going online.');
      return;
    }
    onlineChangeInFlight.current = true;
    setSaving(true);
    setError('');
    try {
      if (profile.tractorOnline) {
        const saved = await updateProfile(profile.id, { tractorOnline: false });
        onProfileChange(saved);
      } else {
        const permission = await Location.requestForegroundPermissionsAsync();
        if (!permission.granted) {
          throw new Error('Allow location access to go online and receive nearby tractor offers.');
        }
        const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        await updateTractorLocation(profile.id, current.coords.latitude, current.coords.longitude);
        const saved = await updateProfile(profile.id, { tractorOnline: true });
        onProfileChange(saved);
      }
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not update your online status. Please try again.');
    } finally {
      onlineChangeInFlight.current = false;
      setSaving(false);
    }
  }

  async function saveSchedule(input: Pick<UpdateProfileInput, 'tractorOnlineStartTime' | 'tractorOnlineEndTime' | 'tractorAvailableDates' | 'tractorTravelBufferMinutes' | 'tractorInRepair'>) {
    setSaving(true);
    setError('');
    try {
      const saved = await updateProfile(profile.id, {
        ...input,
        ...(input.tractorInRepair ? { tractorOnline: false } : {}),
      });
      onProfileChange(saved);
      setScreen('home');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your schedule. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  useEffect(() => {
    let active = true;
    let loadingBookings = false;
    const loadTractorBookings = async () => {
      if (loadingBookings) return;
      loadingBookings = true;
      try {
        const bookings = await fetchBookings(profile.id, 'labour', 'upcoming');
        const upcomingTractorBookings = bookings.filter((item) =>
          item.type === 'booking'
          && item.booking?.status === 'confirmed'
          && item.request.serviceType === 'tractor'
          && item.request.startAt !== null
          && item.request.startAt !== undefined
          && item.request.durationHours !== null
          && item.request.durationHours !== undefined);
        if (active) {
          setTractorBookings(upcomingTractorBookings);
          setBookingsError('');
        }
      } catch (loadError) {
        if (active) setBookingsError(loadError instanceof Error ? loadError.message : 'Could not load today’s bookings.');
      } finally {
        loadingBookings = false;
      }
    };
    void loadTractorBookings();
    const interval = setInterval(() => { void loadTractorBookings(); }, 30000);
    return () => { active = false; clearInterval(interval); };
  }, [profile.id]);

  useEffect(() => {
    let active = true;
    let refreshing = false;
    const refreshRequests = async () => {
      if (!active || refreshing || AppState.currentState !== 'active') return;
      refreshing = true;
      try {
        const requests = (await fetchWorkerRequests(profile.id, 'new')).filter((item) => item.request.serviceType === 'tractor');
        if (active) {
          setNewRequestCount(requests.length);
          setNewRequestPreview(requests[0] ?? null);
        }
      } catch {
        // The Requests screen owns the full error state. Keep the home screen
        // quiet when a background badge refresh is temporarily unavailable.
      } finally {
        refreshing = false;
      }
    };
    void refreshRequests();
    const interval = setInterval(() => { void refreshRequests(); }, 30000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshRequests();
    });
    return () => {
      active = false;
      clearInterval(interval);
      subscription.remove();
    };
  }, [profile.id, requestRefresh]);

  useEffect(() => {
    if (screen !== 'earnings') return undefined;
    let active = true;
    setEarningsLoading(true);
    setEarningsError('');
    fetchBookings(profile.id, 'labour', 'past')
      .then((bookings) => {
        if (active) setEarningsBookings(bookings.filter((item) =>
          item.type === 'booking'
          && item.booking?.status === 'completed'
          && item.request.serviceType === 'tractor'));
      })
      .catch((loadError: unknown) => {
        if (active) setEarningsError(loadError instanceof Error ? loadError.message : 'Could not load earnings.');
      })
      .finally(() => {
        if (active) setEarningsLoading(false);
      });
    return () => { active = false; };
  }, [profile.id, screen]);

  useEffect(() => {
    setScreen(initialScreen);
  }, [initialScreen]);

  useEffect(() => {
    if (Platform.OS !== 'android' || screen === 'home') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setScreen(screen === 'edit' && !editFromHome ? 'profile' : 'home');
      setEditFromHome(false);
      setError('');
      return true;
    });
    return () => subscription.remove();
  }, [editFromHome, screen]);

  const todayKey = farmDateKey(new Date());
  const todayBookings = tractorBookings.filter((item) =>
    item.request.startAt && farmDateKey(new Date(item.request.startAt)) === todayKey);
  const screenTitle = screen === 'profile'
    ? 'My profile'
    : screen === 'schedule'
      ? 'My schedule'
      : screen === 'earnings'
        ? 'Earnings'
        : screen === 'edit'
          ? (editFromHome ? 'Change service' : 'Edit profile')
          : null;
  const subtitle = screen === 'home'
    ? 'Manage your availability and jobs.'
    : screen === 'schedule'
      ? 'Your bookings and availability.'
      : screen === 'earnings'
        ? 'Completed tractor jobs.'
        : screen === 'edit'
          ? (editFromHome ? 'Choose how to work and set your rate.' : 'Keep your service details up to date.')
          : '';

  return <View style={styles.page}>
    <ScrollView contentContainerStyle={[styles.content, styles.centeredContent]} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        {screen !== 'home' && <Pressable style={styles.headerBack} onPress={() => setScreen('home')} accessibilityRole="button" accessibilityLabel="Back to tractor home"><Ionicons name="chevron-back" size={22} color={colors.primary} /></Pressable>}
        <View style={[styles.headerCopy, screen === 'profile' && styles.profileHeaderCopy]}>
          <Text style={[styles.title, screen === 'profile' && styles.profileTitle]}>{screenTitle ?? <>Ready to <Text style={styles.titleAccent}>work?</Text></>}</Text>
          {!!subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
        </View>
        {screen === 'profile' && <Pressable style={({ pressed }) => [styles.profileEditButton, pressed && styles.pressed]} onPress={() => { setEditFromHome(false); setScreen('edit'); }} accessibilityRole="button" accessibilityLabel="Edit profile">
          <Ionicons name="pencil" size={18} color={colors.primary} />
          <Text style={styles.profileEditText}>Edit</Text>
        </Pressable>}
      </View>

      {screen === 'home' && <HomeContent
        profile={profile}
        todayBookings={todayBookings}
        newRequest={newRequestPreview}
        newRequestCount={newRequestCount}
        bookingsError={bookingsError}
        onOpenSchedule={() => setScreen('schedule')}
        saving={saving}
        error={error}
        onToggleOnline={() => { void toggleOnline(); }}
        onChangeService={() => { setEditFromHome(true); setScreen('edit'); }}
        onOpenRequests={onOpenRequests}
        onReviewRequest={openQuickAction}
      />}
      {screen === 'schedule' && <ScheduleContent
        profile={profile}
        bookings={tractorBookings}
        saving={saving}
        error={error}
        onCancel={() => { setError(''); setScreen('home'); }}
        onSave={(settings) => { void saveSchedule(settings); }}
      />}
      {screen === 'profile' && <ProfileContent profile={profile} rateLabel={rateLabel} onOpenSchedule={() => setScreen('schedule')} onOpenEarnings={() => setScreen('earnings')} onOpenHelpSupport={onOpenHelpSupport} onSwitchRole={onSwitchRole} onOpenLogout={() => setLogoutVisible(true)} />}
      {screen === 'earnings' && <EarningsContent bookings={earningsBookings} loading={earningsLoading} error={earningsError} onOpenBookings={onOpenBookings} />}
      {screen === 'edit' && <EditProfileContent profile={profile} serviceOnly={editFromHome} onCancel={() => { setScreen(editFromHome ? 'home' : 'profile'); setEditFromHome(false); }} onSaved={(saved) => { onProfileChange(saved); setScreen(editFromHome ? 'home' : 'profile'); setEditFromHome(false); }} />}
            </ScrollView>
    <Modal transparent animationType="slide" visible={quickAction !== null} onRequestClose={() => { if (!responseSaving) setQuickAction(null); }}>
      <View style={styles.quickBackdrop}>
        <View style={styles.quickSheet}>
          <Text style={styles.cardTitle}>{quickAction?.action === 'accept' ? 'Accept this offer?' : 'Why decline?'}</Text>
          {quickAction?.action === 'accept' && <>
            <Text style={styles.cardText}>{quickAction.request.farmer?.name ?? 'Farmer'} · {quickAction.request.request.workType}</Text>
            <Text style={styles.cardText}>{quickAction.request.request.startAt
              ? new Date(quickAction.request.request.startAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
              : quickAction.request.request.startDate} · {quickAction.request.request.durationHours ?? '—'} hours</Text>
            <Text style={styles.cardText}>{quickAction.request.request.area}</Text>
            <Text style={styles.cardTitle}>₹{quickAction.request.request.payPerDay.toLocaleString('en-IN')} total</Text>
            <NativePressable style={styles.primaryButton} disabled={responseSaving} onPress={() => { void submitQuickResponse(); }} accessibilityRole="button">
              {responseSaving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Accept offer</Text>}
            </NativePressable>
          </>}
          {quickAction?.action === 'decline' && (quickAction.request.request.tractorServiceMode === 'driver_only'
            ? tractorDeclineReasons.filter((reason) => reason.value !== 'tractor_needs_repair')
            : tractorDeclineReasons).map((reason) => <NativePressable
            key={reason.value} style={styles.quickReason} disabled={responseSaving} onPress={() => { void submitQuickResponse(reason.value); }} accessibilityRole="button"
          ><Text style={styles.cardTitle}>{reason.label}</Text><Ionicons name="chevron-forward" size={18} color={colors.muted} /></NativePressable>)}
          {!!responseError && <Text style={styles.errorText} accessibilityRole="alert">{responseError}</Text>}
          <NativePressable style={styles.quickCancel} disabled={responseSaving} onPress={() => setQuickAction(null)} accessibilityRole="button"><Text style={styles.profileLinkText}>Go back</Text></NativePressable>
        </View>
      </View>
    </Modal>
    <View style={styles.tabBar} accessibilityRole="tablist">
      <TabButton label="Home" icon="home-outline" selected={screen === 'home'} onPress={() => setScreen('home')} />
      <TabButton label="Requests" icon="notifications-outline" selected={false} badgeCount={newRequestCount} onPress={onOpenRequests} />
      <TabButton label="Bookings" icon="reader-outline" selected={false} onPress={() => onOpenBookings()} />
      <TabButton label="Profile" icon="person-outline" selected={screen === 'profile'} onPress={() => setScreen('profile')} />
    </View>
    <LogoutConfirmModal visible={logoutVisible} onCancel={() => setLogoutVisible(false)} onConfirm={() => { setLogoutVisible(false); onSignOut(); }} />
  </View>;
}

function HomeContent({ profile, todayBookings, newRequest, newRequestCount, bookingsError, onOpenSchedule, saving, error, onToggleOnline, onChangeService, onOpenRequests, onReviewRequest }: {
  profile: UserProfile;
  todayBookings: BookingListItem[];
  newRequest: WorkerRequest | null;
  newRequestCount: number;
  bookingsError: string;
  onOpenSchedule: () => void;
  saving: boolean;
  error: string;
  onToggleOnline: () => void;
  onChangeService: () => void;
  onOpenRequests: () => void;
  onReviewRequest: (request: WorkerRequest, action: 'accept' | 'decline') => void;
}) {
  const bringsTractor = profile.tractorServiceMode === 'tractor_driver';
  const bookedToday = todayBookings.reduce((total, item) => total + item.request.payPerDay, 0);
  const nextBooking = todayBookings
    .filter((item) => item.request.startAt && Date.parse(item.request.startAt) > Date.now())
    .sort((left, right) => Date.parse(left.request.startAt ?? '') - Date.parse(right.request.startAt ?? ''))[0];
  const nextJobTime = nextBooking?.request.startAt
    ? new Date(nextBooking.request.startAt).toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: 'numeric',
      minute: '2-digit',
    })
    : '—';

  return <>
    {newRequest && <View style={styles.newRequestCard}>
      <NativePressable style={styles.newRequestHeading} onPress={onOpenRequests} accessibilityRole="button" accessibilityLabel="View all farmer requests">
        <View style={styles.newRequestIcon}><Ionicons name="notifications" size={21} color={colors.primary} /></View>
        <View style={styles.newRequestCopy}>
          <View style={styles.newRequestTitleRow}><Text style={styles.newRequestTitle}>{newRequestCount} new request{newRequestCount === 1 ? '' : 's'}</Text><StatusBadge label="New" icon="sparkles-outline" /></View>
          <Text style={styles.cardText}>{newRequest.farmer?.name || 'Farmer'} · {newRequest.request.workType}</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={colors.primary} />
      </NativePressable>
      <Text style={styles.cardText}>{newRequest.request.startAt
        ? new Date(newRequest.request.startAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', dateStyle: 'medium', timeStyle: 'short' })
        : newRequest.request.startDate} · {newRequest.request.durationHours ?? '—'} h · ₹{newRequest.request.payPerDay.toLocaleString('en-IN')} total</Text>
      <Text style={styles.cardText}>{typeof newRequest.distanceKm === 'number'
        ? `${newRequest.distanceKm.toFixed(1)} km${newRequest.distanceIsApproximate ? ' approx.' : ' driving'}` : newRequest.request.area}</Text>
      <View style={styles.quickActions}>
        <NativePressable style={styles.quickAccept} onPress={() => onReviewRequest(newRequest, 'accept')} accessibilityRole="button"><Text style={styles.primaryButtonText}>Accept</Text></NativePressable>
        <NativePressable style={styles.quickDecline} onPress={() => onReviewRequest(newRequest, 'decline')} accessibilityRole="button"><Text style={styles.profileLinkText}>Decline</Text></NativePressable>
      </View>
    </View>}
    <NativePressable style={[styles.availabilityCard, styles.serviceModeCard]} onPress={onChangeService} disabled={profile.tractorOnline || saving} accessibilityRole="button" accessibilityState={{ disabled: profile.tractorOnline || saving }}><View style={styles.serviceCopy}><Text style={styles.sectionTitle}>{bringsTractor ? 'Tractor + driver' : 'Driver only'}</Text><Text style={styles.cardText}>Change service while offline</Text></View><Ionicons name="chevron-forward" size={21} color={colors.muted} /></NativePressable>
    <NativePressable testID="tractor-online-toggle" style={[styles.availabilityCard, styles.onlineToggleCard, profile.tractorOnline && styles.onlineCard, profile.tractorInRepair && styles.repairAvailabilityCard]} onPress={onToggleOnline} disabled={saving || profile.tractorInRepair} accessibilityRole="switch" accessibilityLabel="Online for offers" accessibilityState={{ checked: profile.tractorOnline, disabled: saving || profile.tractorInRepair, busy: saving }}>
      <View style={styles.serviceCopy}><Text style={styles.sectionTitle}>{profile.tractorInRepair ? bringsTractor ? 'Tractor in repair' : 'Temporarily unavailable' : profile.tractorOnline ? 'You are online' : 'You are offline'}</Text><Text style={styles.cardText}>{profile.tractorInRepair ? 'Hidden from farmer search until ready.' : `Receive nearby ${bringsTractor ? 'tractor' : 'driver'} offers.`}</Text></View>
      <View style={[styles.switch, profile.tractorOnline && styles.switchOn, profile.tractorInRepair && styles.switchDisabled]}><View style={[styles.switchThumb, profile.tractorOnline && styles.switchThumbOn]} /></View>
    </NativePressable>
    {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
    <View style={styles.statsCard}>
      <View style={styles.statItem}><Text style={styles.statValue}>{todayBookings.length}</Text><Text style={styles.statLabel}>jobs today</Text></View>
      <View style={styles.statItem}><Text style={styles.statValue}>₹{bookedToday.toLocaleString('en-IN')}</Text><Text style={styles.statLabel}>booked today</Text></View>
      <View style={styles.statItem}><Text style={styles.statValue}>{nextJobTime}</Text><Text style={styles.statLabel}>next job</Text></View>
      <Pressable style={styles.scheduleShortcut} onPress={onOpenSchedule} accessibilityRole="button">
        <Text style={styles.profileLinkText}>Open schedule</Text><Ionicons name="chevron-forward" size={17} color={colors.primary} />
      </Pressable>
    </View>
    <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>Today’s booked hours</Text><Text style={styles.sectionMeta}>Only these hours are blocked</Text></View>
    {todayBookings.map((item) => item.request.startAt && <View key={item.request.id} style={styles.scheduleCard}>
      <View style={styles.scheduleIcon}><Ionicons name="time-outline" size={19} color={colors.primary} /></View>
      <View style={styles.scheduleCopy}><Text style={styles.cardTitle}>{item.request.workType}</Text><Text style={styles.cardText}>{tractorTimeLabel(item.request.startAt, item.request.durationHours ?? 0)} · {item.request.durationHours} hours</Text></View>
      <View style={styles.scheduleMeta}><StatusBadge label="Confirmed" icon="checkmark-circle-outline" /><Text style={styles.scheduleOffer}>₹{item.request.payPerDay.toLocaleString('en-IN')}</Text></View>
    </View>)}
    {!todayBookings.length && <View style={styles.scheduleEmpty}>
      <Text style={styles.cardText}>{bookingsError || `No ${bringsTractor ? 'tractor' : 'driver'} hours booked today. Future bookings are shown in Schedule.`}</Text>
    </View>}
  </>;
}

function ScheduleContent({ profile, bookings, saving, error, onCancel, onSave }: {
  profile: UserProfile;
  bookings: BookingListItem[];
  saving: boolean;
  error: string;
  onCancel: () => void;
  onSave: (settings: Pick<UpdateProfileInput, 'tractorOnlineStartTime' | 'tractorOnlineEndTime' | 'tractorAvailableDates' | 'tractorTravelBufferMinutes' | 'tractorInRepair'>) => void;
}) {
  const bringsTractor = profile.tractorServiceMode === 'tractor_driver';
  const [selectedDate, setSelectedDate] = useState(farmDateKey(new Date()));
  const [startTime, setStartTime] = useState(profile.tractorOnlineStartTime);
  const [endTime, setEndTime] = useState(profile.tractorOnlineEndTime);
  const [travelBufferMinutes, setTravelBufferMinutes] = useState(profile.tractorTravelBufferMinutes);
  const [inRepair, setInRepair] = useState(profile.tractorInRepair);
  const [validationError, setValidationError] = useState('');
  const [availableDates, setAvailableDates] = useState<string[]>(profile.tractorAvailableDates ?? []);
  const today = farmDateKey(new Date());
  const dates = Array.from({ length: 7 }, (_, index) => addDaysToFarmDate(today, index));
  const dayBookings = bookings
    .filter((item) => item.request.startAt && farmDateKey(new Date(item.request.startAt)) === selectedDate)
    .sort((left, right) => Date.parse(left.request.startAt ?? '') - Date.parse(right.request.startAt ?? ''));

  function save() {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)
      || !/^(([01]\d|2[0-3]):[0-5]\d|24:00)$/.test(endTime)
      || startTime >= endTime) {
      setValidationError('Enter valid hours, such as 00:00 to 24:00 for the full day.');
      return;
    }
    setValidationError('');
    onSave({
      tractorOnlineStartTime: startTime,
      tractorOnlineEndTime: endTime,
      tractorAvailableDates: availableDates.filter((date) => date > today),
      tractorTravelBufferMinutes: travelBufferMinutes,
      tractorInRepair: inRepair,
    });
  }

  return <>
    <View style={styles.dayTabs}>
      {dates.map((date, index) => <Pressable
        key={date}
        style={[styles.dayTab, availableDates.includes(date) && styles.dayTabAvailable, selectedDate === date && styles.dayTabSelected]}
        onPress={() => {
          setSelectedDate(date);
          if (date > today) {
            setAvailableDates((current) => current.includes(date) ? current.filter((value) => value !== date) : [...current, date].sort());
          }
        }}
        accessibilityRole="checkbox"
        accessibilityLabel={`${scheduleDayLabel(date)}, ${date === today ? 'today' : availableDates.includes(date) ? 'available' : 'off'}`}
        accessibilityState={{ checked: availableDates.includes(date) }}
      >
        <Text style={[styles.dayTabText, selectedDate === date && styles.dayTabTextSelected]}>
          {index === 0 ? 'Today' : new Date(`${date}T00:00:00.000Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short' })}
        </Text>
        <Text style={[styles.dayTabNumber, selectedDate === date && styles.dayTabTextSelected]}>{Number(date.slice(-2))}</Text>
        <Text style={[styles.dayTabStatus, availableDates.includes(date) && styles.dayTabStatusAvailable, selectedDate === date && styles.dayTabTextSelected]}>{date === today ? (profile.tractorOnline ? 'Live' : 'Off') : availableDates.includes(date) ? 'Free' : 'Off'}</Text>
      </Pressable>)}
    </View>
    <View style={styles.futureAvailabilityHint}>
      <Ionicons name="calendar-outline" size={18} color={colors.primary} />
      <Text style={[styles.cardText, styles.futureAvailabilityHintText]}>Tap a future date to mark yourself available. Farmers can send requests for that date even when you are offline now.</Text>
    </View>
    <View style={styles.timelineCard}>
      <View style={styles.timelineHeading}>
        <Text style={styles.sectionTitle}>{selectedDate === today ? 'Today’s jobs' : scheduleDayLabel(selectedDate)}</Text>
        <Text style={styles.sectionMeta}>{dayBookings.length} booked</Text>
      </View>
      {dayBookings.map((item, index) => <View key={item.request.id}>
        <View style={styles.timelineRow}>
          <View style={styles.timelineRail}><View style={styles.timelineDot} /><View style={styles.timelineLine} /></View>
          <View style={[styles.timelineBooking, { backgroundColor: '#FCE8E5', borderRadius: 12, padding: 10 }]}>
            <Text style={styles.timelineTime}>{tractorTimeLabel(item.request.startAt ?? '', item.request.durationHours ?? 0)}</Text>
            <Text style={styles.cardText}>{item.farmer?.name || 'Farmer'} · {item.request.workType}</Text>
            <Text style={styles.timelinePay}>₹{item.request.payPerDay.toLocaleString('en-IN')}</Text>
          </View>
        </View>
        {index < dayBookings.length - 1 && travelBufferMinutes > 0 && <View style={styles.travelGap}>
          <Ionicons name="navigate-outline" size={14} color={colors.muted} />
          <Text style={styles.sectionMeta}>Travel · {travelBufferMinutes} min</Text>
        </View>}
      </View>)}
      {!dayBookings.length && <View style={styles.freeSlot}>
        <Text style={styles.freeSlotTitle}>No bookings yet</Text>
        <Text style={styles.cardText}>You are free during your online hours.</Text>
      </View>}
    </View>
    <TractorTimeSlots driverId={profile.id} date={selectedDate} durationHours={1} />
    <View style={styles.settingsCard}>
      <Text style={styles.sectionTitle}>Online hours</Text>
      <Text style={styles.cardText}>When online, you can receive live offers any time. These hours apply to scheduled jobs. Use 00:00 to 24:00 for the full day.</Text>
      <View style={styles.timeInputs}>
        <View style={styles.timeInput}>
          <Text style={styles.fieldLabel}>From</Text>
          <AppTextInput style={styles.timeField} value={startTime} onChangeText={setStartTime} placeholder="00:00" accessibilityLabel="Online start time" />
        </View>
        <View style={styles.timeInput}>
          <Text style={styles.fieldLabel}>Until</Text>
          <AppTextInput style={styles.timeField} value={endTime} onChangeText={setEndTime} placeholder="24:00" accessibilityLabel="Online end time" />
        </View>
      </View>
      <Text style={styles.fieldLabel}>Travel time between jobs</Text>
      <View style={styles.bufferOptions}>
        {[0, 15, 30, 45, 60].map((minutes) => <Pressable
          key={minutes}
          style={[styles.bufferOption, travelBufferMinutes === minutes && styles.bufferOptionSelected]}
          onPress={() => setTravelBufferMinutes(minutes)}
          accessibilityRole="radio"
          accessibilityState={{ checked: travelBufferMinutes === minutes }}
        >
          <Text style={[styles.bufferText, travelBufferMinutes === minutes && styles.bufferTextSelected]}>{minutes === 0 ? 'None' : `${minutes} min`}</Text>
        </Pressable>)}
      </View>
    </View>
    <Pressable style={[styles.repairCard, inRepair && styles.repairCardSelected]} onPress={() => setInRepair((value) => !value)} accessibilityRole="switch" accessibilityState={{ checked: inRepair }}>
      <View style={styles.serviceCopy}>
        <Text style={styles.cardTitle}>{bringsTractor ? 'Tractor in repair' : 'Temporarily unavailable'}</Text>
        <Text style={styles.cardText}>Hide me from farmer search until I am ready.</Text>
      </View>
      <View style={[styles.switch, inRepair && styles.switchOn]}><View style={[styles.switchThumb, inRepair && styles.switchThumbOn]} /></View>
    </Pressable>
    {!!validationError && <Text style={styles.errorText} accessibilityRole="alert">{validationError}</Text>}
    {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
    <View style={styles.editActions}>
      <Pressable
        style={styles.cancelButton}
        onPress={onCancel}
        disabled={saving}
        accessibilityRole="button"
        accessibilityLabel="Cancel schedule changes"
        accessibilityState={{ disabled: saving }}
      ><Text style={styles.cancelButtonText}>Cancel</Text></Pressable>
      <Pressable
        style={[styles.saveScheduleButton, saving && styles.disabled]}
        onPress={save}
        disabled={saving}
        accessibilityRole="button"
        accessibilityLabel="Save schedule"
        accessibilityState={{ disabled: saving, busy: saving }}
      >
        {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Save schedule</Text>}
      </Pressable>
    </View>
  </>;
}

function EarningsContent({ bookings, loading, error, onOpenBookings }: {
  bookings: BookingListItem[];
  loading: boolean;
  error: string;
  onOpenBookings: () => void;
}) {
  const completedValue = bookings.reduce((total, item) => total + item.request.payPerDay, 0);
  return <>
    <View style={styles.earningsCard}>
      <Text style={styles.sectionMeta}>COMPLETED JOB VALUE</Text>
      <Text style={styles.earningsValue}>₹{completedValue.toLocaleString('en-IN')}</Text>
      <Text style={styles.cardText}>Payment collection is not tracked in the app.</Text>
    </View>
    <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>Completed tractor jobs</Text></View>
    {loading && <View style={styles.scheduleEmpty}><ActivityIndicator color={colors.primary} /></View>}
    {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
    {!loading && !error && !bookings.length && <View style={styles.scheduleEmpty}><Text style={styles.cardText}>Completed tractor jobs will appear here.</Text></View>}
    {bookings.map((item) => <View key={item.request.id} style={styles.scheduleCard}>
      <View style={styles.scheduleIcon}><Ionicons name="checkmark-circle-outline" size={19} color={colors.success} /></View>
      <View style={styles.scheduleCopy}><Text style={styles.cardTitle}>{item.request.workType}</Text><Text style={styles.cardText}>{formatOfferDate(item.request.startAt)} · {item.farmer?.name || 'Farmer'}</Text></View>
      <View style={styles.scheduleMeta}><StatusBadge label="Completed" icon="checkmark-circle-outline" /><Text style={styles.scheduleOffer}>₹{item.request.payPerDay.toLocaleString('en-IN')}</Text></View>
    </View>)}
    <Pressable style={styles.profileLink} onPress={() => onOpenBookings()} accessibilityRole="button"><Text style={styles.profileLinkText}>View all bookings</Text><Ionicons name="arrow-forward" size={18} color={colors.primary} /></Pressable>
  </>;
}

function formatOfferDate(startAt: string | null): string {
  return startAt
    ? new Date(startAt).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
    : 'Start time unavailable';
}

function ProfileContent({ profile, rateLabel, onOpenSchedule, onOpenEarnings, onOpenHelpSupport, onSwitchRole, onOpenLogout }: { profile: UserProfile; rateLabel: string; onOpenSchedule: () => void; onOpenEarnings: () => void; onOpenHelpSupport?: () => void; onSwitchRole?: () => void; onOpenLogout: () => void }) {
  const bringsTractor = profile.tractorServiceMode === 'tractor_driver';
  const today = farmDateKey(new Date());
  const [calendarDate, setCalendarDate] = useState(today);
  return <>
    <View style={styles.profileHero}><View style={styles.avatar}><Text style={styles.avatarText}>{profile.firstName.charAt(0).toUpperCase() || 'D'}</Text></View><Text style={styles.profileName}>{`${profile.firstName} ${profile.lastName}`.trim() || 'Driver'}</Text></View>
    <View style={styles.detailCard}><DetailRow icon="account-outline" label="Service mode" value={bringsTractor ? 'Tractor + driver' : 'Driver only'} />{bringsTractor && <><DetailRow icon="tractor-variant" label="Tractor" value={`${profile.tractorBrand || 'Not set'}${profile.tractorModel ? ` ${profile.tractorModel}` : ''}${profile.tractorHorsepower ? ` · ${profile.tractorHorsepower}` : ''}`} /><DetailRow icon="tools" label="Attachments" value={profile.tractorAttachments.join(', ') || 'None added'} /></>}<DetailRow icon="wallet-outline" label="Rate" value={rateLabel} /><DetailRow icon="map-marker-outline" label="Work location" value={profile.homeAddress || 'Not set'} /><DetailRow icon="map-marker-outline" label="Travel up to" value={`${profile.tractorTravelRadius ?? '—'} km`} /></View>
    <View style={styles.timelineCard}>
      <View style={styles.timelineHeading}><Text style={styles.sectionTitle}>My calendar</Text>
        <Pressable onPress={onOpenSchedule} accessibilityRole="button"><Text style={styles.profileLinkText}>Manage dates</Text></Pressable>
      </View>
      <View style={styles.dayTabs}>{Array.from({ length: 7 }, (_, index) => addDaysToFarmDate(today, index)).map((date, index) =>
        <Pressable key={date} style={[styles.dayTab, calendarDate === date && styles.dayTabSelected]}
          onPress={() => setCalendarDate(date)} accessibilityRole="button" accessibilityState={{ selected: calendarDate === date }}>
          <Text style={[styles.dayTabText, calendarDate === date && styles.dayTabTextSelected]}>{index === 0 ? 'Today' : new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short' })}</Text>
          <Text style={[styles.dayTabNumber, calendarDate === date && styles.dayTabTextSelected]}>{Number(date.slice(-2))}</Text>
        </Pressable>)}</View>
      <TractorTimeSlots driverId={profile.id} date={calendarDate} durationHours={1} />
    </View>
    <Pressable style={styles.availabilityCard} onPress={onOpenEarnings} accessibilityRole="button"><Text style={styles.sectionTitle}>Earnings</Text><Ionicons name="chevron-forward" size={21} color={colors.muted} /></Pressable>
    {!!onSwitchRole && <Pressable style={styles.availabilityCard} onPress={onSwitchRole} accessibilityRole="button"><View style={styles.serviceCopy}><Text style={styles.sectionTitle}>{profile.roles.length > 1 ? 'Switch profile' : 'Add another profile'}</Text><Text style={styles.cardText}>{profile.roles.length > 1 ? 'Choose farmer or farm worker' : 'Add a farmer or farm worker profile'}</Text></View><Ionicons name="chevron-forward" size={21} color={colors.muted} /></Pressable>}
    {onOpenHelpSupport && <Pressable style={styles.availabilityCard} onPress={onOpenHelpSupport} accessibilityRole="button"><Text style={styles.sectionTitle}>Help and support</Text><Ionicons name="chevron-forward" size={21} color={colors.muted} /></Pressable>}
    <Pressable style={styles.logoutButton} onPress={onOpenLogout} accessibilityRole="button" accessibilityLabel="Log out"><Ionicons name="log-out-outline" size={19} color={colors.primary} /><Text style={styles.logoutText}>Log out</Text></Pressable>
  </>;
}

function EditProfileContent({ profile, serviceOnly, onCancel, onSaved }: { profile: UserProfile; serviceOnly: boolean; onCancel: () => void; onSaved: (profile: UserProfile) => void }) {
  const [firstName, setFirstName] = useState(profile.firstName);
  const [lastName, setLastName] = useState(profile.lastName);
  const [address, setAddress] = useState(profile.homeAddress);
  const [mapLink, setMapLink] = useState(profile.homeAddressMapLink);
  const [coordinates, setCoordinates] = useState<{ latitude: number; longitude: number } | null>(profile.homeLatitude !== null && profile.homeLongitude !== null ? { latitude: profile.homeLatitude, longitude: profile.homeLongitude } : null);
  const [tractorBrand, setTractorBrand] = useState(profile.tractorBrand);
  const [tractorModel, setTractorModel] = useState(profile.tractorModel);
  const [tractorHorsepower, setTractorHorsepower] = useState(profile.tractorHorsepower);
  const [attachments, setAttachments] = useState(profile.tractorAttachments.join(', '));
  const [serviceMode, setServiceMode] = useState<TractorServiceMode>(profile.tractorServiceMode ?? 'tractor_driver');
  const [rateType, setRateType] = useState<'hour' | 'acre' | 'day'>(profile.tractorRateType ?? 'hour');
  const [rate, setRate] = useState(profile.tractorRate?.toString() ?? '');
  const [travelRadius, setTravelRadius] = useState(profile.tractorTravelRadius?.toString() ?? '10');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null);
  const compactService = serviceOnly && !!profile.firstName.trim() && !!profile.homeAddress.trim() && profile.homeLatitude != null && profile.homeLongitude != null && !!profile.tractorTravelRadius;

  function clearFieldError(field: string) {
    if (fieldError?.field === field) setFieldError(null);
  }

  function showFieldError(field: string, message: string) {
    setError('');
    setFieldError({ field, message });
  }

  function chooseServiceMode(next: TractorServiceMode) {
    if (next !== serviceMode) {
      setRate(next === profile.tractorServiceMode ? profile.tractorRate?.toString() ?? '' : '');
      setServiceMode(next);
      if (next === profile.tractorServiceMode) setRateType(profile.tractorRateType ?? 'hour');
      clearFieldError('serviceMode');
      setError('');
    }
  }

  async function save() {
    if (!firstName.trim()) { showFieldError('firstName', 'Enter your first name.'); return; }
    if (!lastName.trim()) { showFieldError('lastName', 'Enter your last name.'); return; }
    if (!address.trim() || !coordinates) { showFieldError('address', 'Search and select your work location.'); return; }
    const rateAmount = Number(rate);
    if (!rate.trim() || !Number.isFinite(rateAmount) || rateAmount <= 0) { showFieldError('rate', 'Enter a rate greater than ₹0.'); return; }
    const radius = Number(travelRadius);
    if (!travelRadius.trim() || !Number.isFinite(radius) || radius <= 0) { showFieldError('travelRadius', 'Enter a travel distance greater than 0 km.'); return; }
    if (serviceMode === 'tractor_driver' && !tractorBrand.trim()) {
      showFieldError('tractorBrand', 'Add your tractor company before choosing Tractor + driver.');
      return;
    }
    if (profile.tractorOnline && serviceMode !== profile.tractorServiceMode) {
      showFieldError('serviceMode', 'Go offline before changing your service mode.');
      return;
    }
    setSaving(true);
    setError('');
    setFieldError(null);
    try {
      const saved = await updateProfile(profile.id, {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        homeAddress: address.trim(),
        homeAddressMapLink: mapLink,
        homeLatitude: coordinates.latitude,
        homeLongitude: coordinates.longitude,
        tractorServiceMode: serviceMode,
        tractorBrand: tractorBrand.trim(),
        tractorModel: tractorModel.trim(),
        tractorHorsepower: tractorHorsepower.trim(),
        tractorAttachments: [...new Set(attachments.split(',').map((attachment) => attachment.trim()).filter(Boolean))].slice(0, 10),
        tractorRateType: rateType,
        tractorRate: Number(rate),
        tractorTravelRadius: Number(travelRadius),
      });
      onSaved(saved);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your profile. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return <View style={styles.editCard}>
    {!compactService && <EditField label="First name" value={firstName} onChangeText={(value) => { clearFieldError('firstName'); setFirstName(value); }} placeholder="Enter your first name" error={fieldError?.field === 'firstName' ? fieldError.message : undefined} />}
    {!compactService && <EditField label="Last name" value={lastName} onChangeText={(value) => { clearFieldError('lastName'); setLastName(value); }} placeholder="Enter your last name" error={fieldError?.field === 'lastName' ? fieldError.message : undefined} />}
    <Text style={styles.fieldLabel}>Service mode</Text>
    <View style={styles.serviceModeOptions} accessibilityRole="radiogroup">
      <ServiceModeOption selected={serviceMode === 'tractor_driver'} onPress={() => chooseServiceMode('tractor_driver')} title="Tractor + driver" description="I bring my tractor and drive it." icon="tractor-variant" />
      <ServiceModeOption selected={serviceMode === 'driver_only'} onPress={() => chooseServiceMode('driver_only')} title="Driver only" description="I drive the farmer’s tractor." icon="account-outline" />
    </View>
    {fieldError?.field === 'serviceMode' && <Text style={styles.fieldError} accessibilityRole="alert">{fieldError.message}</Text>}
    {serviceMode !== profile.tractorServiceMode && <Text style={styles.modeWarning}>Enter the rate and check the unit for this service.</Text>}
    {profile.tractorOnline && serviceMode !== profile.tractorServiceMode && <Text style={styles.modeWarning}>Go offline from Home before saving a different service mode.</Text>}
    {!compactService && <PlaceAutocompleteField
      label="Work location"
      value={address}
      onChangeText={(value) => {
        clearFieldError('address');
        setAddress(value);
        setMapLink(null);
        setCoordinates(null);
      }}
      onSelect={(place) => {
        clearFieldError('address');
        setAddress(place.address);
        setMapLink(place.mapLink);
        setCoordinates({ latitude: place.latitude, longitude: place.longitude });
      }}
      hint={coordinates ? 'Location selected.' : 'Search and select your work location.'}
    />}
    {fieldError?.field === 'address' && <Text style={styles.fieldError} accessibilityRole="alert">{fieldError.message}</Text>}
    {serviceMode === 'tractor_driver' && (!compactService || !tractorBrand.trim()) && <>
      <EditField label="Tractor brand" value={tractorBrand} onChangeText={(value) => { clearFieldError('tractorBrand'); setTractorBrand(value); }} placeholder="For example: Mahindra" error={fieldError?.field === 'tractorBrand' ? fieldError.message : undefined} />
      <EditField label="Tractor model" value={tractorModel} onChangeText={setTractorModel} placeholder="For example: 575 DI" />
      <EditField label="Horsepower" value={tractorHorsepower} onChangeText={setTractorHorsepower} placeholder="For example: 45 HP" />
      <EditField label="Attachments" value={attachments} onChangeText={setAttachments} placeholder="Comma-separated, e.g. Plough, Rotavator" />
    </>}
    <Text style={styles.fieldLabel}>Rate unit</Text>
    <View style={styles.rateTabs} accessibilityRole="tablist">
      {(['hour', 'acre', 'day'] as const).map((value) => <Pressable key={value} style={[styles.rateTab, rateType === value && styles.rateTabSelected]} onPress={() => setRateType(value)} accessibilityRole="tab" accessibilityState={{ selected: rateType === value }}>
        <Text style={[styles.rateTabText, rateType === value && styles.rateTabTextSelected]}>Per {value}</Text>
      </Pressable>)}
    </View>
    <EditField label={`Rate (₹ / ${rateType})`} value={rate} onChangeText={(value) => { clearFieldError('rate'); setRate(value); }} placeholder="For example: 700" keyboardType="number-pad" error={fieldError?.field === 'rate' ? fieldError.message : undefined} />
    {!compactService && <EditField
      label="Travel distance (km)"
      value={travelRadius}
      onChangeText={(value) => { clearFieldError('travelRadius'); setTravelRadius(value); }}
      placeholder="For example: 10"
      keyboardType="number-pad"
      error={fieldError?.field === 'travelRadius' ? fieldError.message : undefined}
    />}
    {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
    <View style={styles.editActions}>
      <Pressable
        style={styles.cancelButton}
        onPress={onCancel}
        disabled={saving}
        accessibilityRole="button"
        accessibilityLabel="Cancel profile changes"
        accessibilityState={{ disabled: saving }}
      >
        <Text style={styles.cancelButtonText}>Cancel</Text>
      </Pressable>
      <Pressable
        style={[styles.editSaveButton, saving && styles.disabled]}
        onPress={() => { void save(); }}
        disabled={saving}
        accessibilityRole="button"
        accessibilityLabel="Save profile changes"
        accessibilityState={{ disabled: saving, busy: saving }}
      >
        {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.editSaveText}>Save changes</Text>}
      </Pressable>
    </View>
  </View>;
}

function EditField({ label, value, onChangeText, placeholder, keyboardType = 'default', error }: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'number-pad';
  error?: string;
}) {
  return <View style={styles.editField}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <AppTextInput
      style={styles.editInput}
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={colors.muted}
      keyboardType={keyboardType}
      accessibilityLabel={label}
    />
    {!!error && <Text style={styles.fieldError} accessibilityRole="alert">{error}</Text>}
  </View>;
}

function ServiceModeOption({ selected, onPress, title, description, icon }: { selected: boolean; onPress: () => void; title: string; description: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }) {
  return <Pressable style={[styles.serviceModeOption, selected && styles.serviceModeOptionSelected]} onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected }} accessibilityLabel={`${title}: ${description}`}>
    <View style={[styles.serviceModeIcon, selected && styles.serviceModeIconSelected]}><MaterialCommunityIcons name={icon} size={21} color={selected ? colors.primary : colors.muted} /></View>
    <View style={styles.serviceModeCopy}><Text style={styles.serviceModeTitle}>{title}</Text><Text style={styles.serviceModeDescription}>{description}</Text></View>
    <View style={[styles.serviceModeRadio, selected && styles.serviceModeRadioSelected]}>{selected && <View style={styles.serviceModeRadioDot} />}</View>
  </Pressable>;
}

function DetailRow({ icon, label, value }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; value: string }) { return <View style={styles.detailRow}><MaterialCommunityIcons name={icon} size={20} color={colors.primary} /><Text style={styles.cardText}>{label}</Text><Text style={styles.detailValue}>{value}</Text></View>; }
function TabButton({ label, icon, selected, onPress, badgeCount = 0 }: { label: string; icon: keyof typeof Ionicons.glyphMap; selected: boolean; onPress: () => void; badgeCount?: number }) { return <Pressable style={styles.tabButton} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected }}><View style={styles.tabIconWrap}><Ionicons name={icon} size={22} color={selected ? colors.primary : colors.muted} />{badgeCount > 0 && <View style={styles.tabBadge}><Text style={styles.tabBadgeText}>{badgeCount > 9 ? '9+' : badgeCount}</Text></View>}</View><Text style={[styles.tabLabel, selected && styles.tabLabelSelected]}>{label}</Text></Pressable>; }

const styles = StyleSheet.create({
  centeredContent: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 28 },
  page: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: spacing.xl, paddingBottom: 28 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 20 },
  headerBack: { ...appHeaderButton },
  profileEditButton: { ...appHeaderButton, minWidth: 84, height: 42, flexDirection: 'row', gap: 6, paddingHorizontal: 12, backgroundColor: colors.primarySoft },
  profileEditText: { color: colors.primary, fontSize: 13, fontWeight: '800' },
  pressed: { transform: [{ scale: 0.98 }] },
  headerCopy: { flex: 1 },
  title: { color: colors.text, fontSize: 32, lineHeight: 39, fontWeight: '800', letterSpacing: -0.8 },
  profileHeaderCopy: { alignItems: 'center' },
  profileTitle: { fontSize: 30, lineHeight: 37, textAlign: 'center' },
  titleAccent: { color: colors.primary },
  subtitle: { color: colors.muted, fontSize: 15, lineHeight: 22, marginTop: 4 },
  newRequestCard: { gap: 5, padding: 14, marginBottom: 14, borderRadius: radii.xl, borderWidth: 1, borderColor: '#BFD5FF', backgroundColor: colors.primarySoft, ...shadows.card },
  newRequestHeading: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  quickActions: { flexDirection: 'row', gap: 10, marginTop: 8 },
  quickAccept: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, borderRadius: 24 },
  quickDecline: { flex: 1, minHeight: 46, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderRadius: 24, borderWidth: 1, borderColor: colors.border },
  quickBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(20, 35, 55, 0.45)' },
  quickSheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 22, paddingBottom: 28, gap: 10 },
  quickReason: { minHeight: 48, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderWidth: 1, borderColor: colors.border, borderRadius: 14 },
  quickCancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  newRequestIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 15, backgroundColor: colors.surface },
  newRequestCopy: { flex: 1, minWidth: 0 },
  newRequestTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  newRequestTitle: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '800' },
  serviceCopy: { flex: 1, minWidth: 0 },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  cardText: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 3 },
  availabilityCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 17, marginBottom: 14, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  serviceModeCard: { minHeight: 82 },
  onlineToggleCard: { minHeight: 100 },
  onlineCard: { borderColor: colors.success, backgroundColor: colors.successSoft },
  repairAvailabilityCard: { borderColor: colors.warning, backgroundColor: colors.warningSoft },
  switch: { width: 46, height: 26, flexShrink: 0, justifyContent: 'center', padding: 3, borderRadius: 14, backgroundColor: colors.border },
  switchOn: { backgroundColor: colors.primary },
  switchDisabled: { backgroundColor: colors.warning },
  switchThumb: { width: 20, height: 20, borderRadius: 10, backgroundColor: colors.surface },
  switchThumbOn: { alignSelf: 'flex-end' },
  statsCard: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', padding: 14, marginBottom: 14, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  statItem: { flex: 1, minWidth: 82, alignItems: 'center', paddingVertical: 5 },
  statValue: { color: colors.text, fontSize: 16, fontWeight: '800' },
  statLabel: { color: colors.muted, fontSize: 10, marginTop: 3 },
  scheduleShortcut: { width: '100%', minHeight: 36, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: 8, borderTopWidth: 1, borderTopColor: colors.border },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginTop: 8, marginBottom: 10 },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  sectionMeta: { color: colors.muted, fontSize: 11 },
  scheduleCard: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 13, marginBottom: 8, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  scheduleIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: colors.primarySoft },
  scheduleCopy: { flex: 1, minWidth: 0 },
  scheduleMeta: { alignItems: 'flex-end', gap: 6 },
  scheduleOffer: { color: colors.text, fontSize: 13, fontWeight: '800' },
  scheduleEmpty: { padding: 13, marginBottom: 12, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  dayTabs: { flexDirection: 'row', gap: 4, marginBottom: 12 },
  dayTab: { flex: 1, minWidth: 0, minHeight: 72, alignItems: 'center', justifyContent: 'center', paddingVertical: 7, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  dayTabAvailable: { borderColor: colors.success, backgroundColor: colors.successSoft },
  dayTabSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  dayTabText: { color: colors.text, fontSize: 12, fontWeight: '700' },
  dayTabNumber: { color: colors.text, fontSize: 18, lineHeight: 23, fontWeight: '800' },
  dayTabStatus: { color: colors.muted, fontSize: 9, marginTop: 2 },
  dayTabStatusAvailable: { color: colors.success, fontWeight: '800' },
  dayTabTextSelected: { color: '#FFFFFF' },
  timelineCard: { padding: 15, marginBottom: 14, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  timelineHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  timelineRow: { flexDirection: 'row', gap: 10, minHeight: 62 },
  timelineRail: { width: 12, alignItems: 'center' },
  timelineDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: colors.primary, marginTop: 5 },
  timelineLine: { width: 2, flex: 1, marginTop: 3, backgroundColor: colors.border },
  timelineBooking: { flex: 1, minHeight: 60, padding: 11, marginBottom: 7, borderRadius: 14, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primarySoft },
  timelineTime: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  timelinePay: { color: colors.text, fontSize: 12, fontWeight: '800', marginTop: 4 },
  travelGap: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 21, marginBottom: 9 },
  freeSlot: { padding: 13, marginTop: 5, borderRadius: 14, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.success, backgroundColor: colors.successSoft },
  freeSlotTitle: { color: colors.success, fontSize: 13, fontWeight: '800' },
  settingsCard: { padding: 16, marginBottom: 12, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  futureAvailabilityHint: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 12, marginBottom: 12, borderRadius: 16, backgroundColor: colors.primarySoft },
  futureAvailabilityHintText: { flex: 1, minWidth: 0 },
  timeInputs: { flexDirection: 'row', gap: 12, marginTop: 12, marginBottom: 14 },
  timeInput: { flex: 1 },
  timeField: { minHeight: 44, paddingHorizontal: 12, borderRadius: 13, borderWidth: 1, borderColor: colors.border, color: colors.text, backgroundColor: colors.surface, fontSize: 14 },
  bufferOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 8 },
  rateTabs: { flexDirection: 'row', backgroundColor: colors.primarySoft, borderRadius: 12, padding: 4, gap: 4, marginTop: 8 },
  rateTab: { flex: 1, minHeight: 44, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  rateTabSelected: { backgroundColor: colors.primary },
  rateTabText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  rateTabTextSelected: { color: '#FFFFFF' },
  bufferOption: { minHeight: 34, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderRadius: 17, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  bufferOptionSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  serviceModeOptions: { gap: 8, marginBottom: 8 },
  serviceModeOption: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 17, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  serviceModeOptionSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  serviceModeIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: colors.surfaceMuted },
  serviceModeIconSelected: { backgroundColor: colors.surface },
  serviceModeCopy: { flex: 1, minWidth: 0 },
  serviceModeTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  serviceModeDescription: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  serviceModeRadio: { width: 20, height: 20, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 2, borderColor: colors.border },
  serviceModeRadioSelected: { borderColor: colors.primary },
  serviceModeRadioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  modeWarning: { color: colors.warning, fontSize: 12, lineHeight: 17, marginBottom: 8 },
  bufferText: { color: colors.muted, fontSize: 11, fontWeight: '700' },
  bufferTextSelected: { color: colors.primary },
  repairCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 16, marginBottom: 12, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  repairCardSelected: { borderColor: colors.warning, backgroundColor: colors.warningSoft },
  saveScheduleButton: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: colors.primary },
  earningsCard: { alignItems: 'center', padding: 22, marginBottom: 16, borderRadius: 22, backgroundColor: colors.primarySoft },
  earningsValue: { color: colors.text, fontSize: 32, fontWeight: '800', marginTop: 6 },
  emptyCard: { alignItems: 'center', padding: 25, marginBottom: 14, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  profileLink: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  profileLinkText: { color: colors.primary, fontWeight: '800' },
  primaryButton: { minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 28, backgroundColor: colors.primary },
  primaryButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  disabled: { opacity: 0.6 },
  profileHero: { alignItems: 'center', padding: 20, marginBottom: 14, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  avatar: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center', borderRadius: 36, backgroundColor: colors.primarySoft },
  avatarText: { color: colors.primary, fontSize: 28, fontWeight: '800' },
  profileName: { color: colors.text, fontSize: 22, fontWeight: '800', marginTop: 10 },
  verifiedPill: { paddingHorizontal: 10, paddingVertical: 5, marginTop: 7, borderRadius: 12, backgroundColor: colors.successSoft },
  verifiedText: { color: colors.success, fontSize: 10, fontWeight: '800' },
  detailCard: { paddingHorizontal: 14, marginBottom: 14, borderRadius: 25, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, shadowColor: colors.text, shadowOpacity: 0.035, shadowRadius: 14, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  detailRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  detailValue: { flex: 1, color: colors.text, fontSize: 13, fontWeight: '800', textAlign: 'right' },
  tabBar: { minHeight: 74, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  tabButton: { alignItems: 'center', gap: 4 },
  tabIconWrap: { position: 'relative' },
  tabBadge: { position: 'absolute', top: -8, right: -5, minWidth: 17, height: 17, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: 9, backgroundColor: colors.danger, borderWidth: 2, borderColor: colors.surface },
  tabBadgeText: { color: colors.surface, fontSize: 9, lineHeight: 11, fontWeight: '800' },
  tabLabel: { color: colors.muted, fontSize: 12 },
  tabLabelSelected: { color: colors.primary, fontWeight: '800' },
  errorText: { color: colors.danger, fontSize: 13, marginBottom: 12 },
  logoutButton: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 2, borderRadius: 25, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }, logoutText: { color: colors.primary, fontSize: 15, fontWeight: '700' },
  editCard: { padding: 15, marginBottom: 14, borderRadius: 25, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, shadowColor: colors.text, shadowOpacity: 0.035, shadowRadius: 14, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  editField: { marginBottom: 14 },
  fieldLabel: { color: colors.muted, fontSize: 12, fontWeight: '700', marginBottom: 7 },
  fieldError: { color: colors.danger, fontSize: 12, lineHeight: 17, marginTop: 5 },
  editInput: { minHeight: 52, borderWidth: 1, borderColor: colors.border, borderRadius: 17, paddingHorizontal: 14, color: colors.text, backgroundColor: colors.surface, fontSize: 15 },
  editActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 8 },
  cancelButton: { minHeight: 46, paddingHorizontal: 15, justifyContent: 'center', borderRadius: 23 },
  cancelButtonText: { color: colors.muted, fontSize: 13, fontWeight: '700' },
  editSaveButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, borderRadius: 24, backgroundColor: colors.primary },
  editSaveText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});

