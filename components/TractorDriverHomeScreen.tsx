import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import PlaceAutocompleteField from './PlaceAutocompleteField';
import { updateProfile, updateTractorLocation, type UpdateProfileInput, type UserProfile } from '../api/profile';
import { fetchBookings, fetchWorkerRequests, respondToRequest, type BookingListItem, type WorkerRequest } from '../api/requests';
import { colors } from '../theme';
import LogoutConfirmModal from './LogoutConfirmModal';

type DriverScreen = 'home' | 'schedule' | 'profile' | 'earnings' | 'edit';

type Props = {
  profile: UserProfile;
  initialScreen?: 'home' | 'profile';
  onProfileChange: (profile: UserProfile) => void;
  onOpenBookings: (requestId?: string) => void;
  onOpenRequests: () => void;
  onOpenHelpSupport?: () => void;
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

export default function TractorDriverHomeScreen({ profile, initialScreen = 'home', onProfileChange, onOpenBookings, onOpenRequests, onOpenHelpSupport, onSignOut }: Props) {
  const [screen, setScreen] = useState<DriverScreen>(initialScreen);
  const [tractorBookings, setTractorBookings] = useState<BookingListItem[]>([]);
  const [bookingsError, setBookingsError] = useState('');
  const [earningsBookings, setEarningsBookings] = useState<BookingListItem[]>([]);
  const [earningsLoading, setEarningsLoading] = useState(false);
  const [earningsError, setEarningsError] = useState('');
  const [tractorOffers, setTractorOffers] = useState<WorkerRequest[]>([]);
  const [offersLoading, setOffersLoading] = useState(true);
  const [offersError, setOffersError] = useState('');
  const [respondingOfferId, setRespondingOfferId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [logoutVisible, setLogoutVisible] = useState(false);
  const refreshingOffers = useRef(false);
  const rateLabel = profile.tractorRate && profile.tractorRateType
    ? `₹${profile.tractorRate.toLocaleString('en-IN')} per ${profile.tractorRateType}`
    : 'Rate not set';

  async function loadTractorOffers() {
    if (refreshingOffers.current) return;
    refreshingOffers.current = true;
    try {
      const requests = await fetchWorkerRequests(profile.id, 'new');
      setTractorOffers(requests.filter((request) =>
        request.request.serviceType === 'tractor'
        && request.request.status === 'open'
        && request.responseStatus === 'pending'
        && Date.parse(request.expiresAt) > Date.now()));
      setOffersError('');
    } catch (loadError) {
      setOffersError(loadError instanceof Error ? loadError.message : 'Could not load tractor offers.');
    } finally {
      setOffersLoading(false);
      refreshingOffers.current = false;
    }
  }

  async function respondToTractorOffer(offer: WorkerRequest, status: 'accepted' | 'declined') {
    setRespondingOfferId(offer.request.id);
    setOffersError('');
    try {
      const response = await respondToRequest(
        offer.request.id,
        profile.id,
        status,
        status === 'declined' ? 'not_available' : undefined,
      );
      setTractorOffers((current) => current.filter((item) => item.request.id !== offer.request.id));
      if (status === 'accepted') onOpenBookings(response.requestId);
    } catch (responseError) {
      setOffersError(responseError instanceof Error ? responseError.message : 'Could not save your response. Please try again.');
    } finally {
      setRespondingOfferId(null);
    }
  }

  async function toggleOnline() {
    if (profile.tractorInRepair) {
      setError('Turn off repair mode before going online.');
      return;
    }
    if (!profile.tractorOnline && !profile.tractorServiceMode) {
      setError('Complete your tractor service profile before going online.');
      return;
    }
    setSaving(true);
    setError('');
    let wentOnline = false;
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
        const saved = await updateProfile(profile.id, { tractorOnline: true });
        wentOnline = true;
        await updateTractorLocation(profile.id, current.coords.latitude, current.coords.longitude);
        onProfileChange(saved);
      }
    } catch (saveError) {
      let message = saveError instanceof Error ? saveError.message : 'Could not update your online status. Please try again.';
      if (wentOnline) {
        try {
          const saved = await updateProfile(profile.id, { tractorOnline: false });
          onProfileChange(saved);
        } catch (rollbackError) {
          message = `${message} Online status could not be reset: ${rollbackError instanceof Error ? rollbackError.message : 'please try again.'}`;
        }
      }
      setError(message);
    } finally {
      setSaving(false);
    }
  }

  async function saveSchedule(input: Pick<UpdateProfileInput, 'tractorOnlineStartTime' | 'tractorOnlineEndTime' | 'tractorTravelBufferMinutes' | 'tractorInRepair'>) {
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
    void loadTractorOffers();
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void loadTractorOffers();
    }, 10000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void loadTractorOffers();
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [profile.id]);

  useEffect(() => {
    setScreen(initialScreen);
  }, [initialScreen]);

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
          ? 'Edit profile'
          : null;

  return <View style={styles.page}>
    <ScrollView contentContainerStyle={[styles.content, styles.centeredContent]} showsVerticalScrollIndicator={false}>
      <View style={styles.header}>
        {screen !== 'home' && <Pressable style={styles.headerBack} onPress={() => setScreen('home')} accessibilityRole="button" accessibilityLabel="Back to home"><Ionicons name="chevron-back" size={22} color={colors.primary} /></Pressable>}
        <View style={styles.headerCopy}>
          <Text style={styles.eyebrow}>TRACTOR DRIVER</Text>
          <Text style={styles.title}>{screenTitle ?? <>Ready to <Text style={styles.titleAccent}>work?</Text></>}</Text>
          <Text style={styles.subtitle}>{screen === 'home' ? 'పని చేయడానికి సిద్ధమా?' : screen === 'schedule' ? 'Your bookings and availability.' : screen === 'earnings' ? 'Completed tractor jobs.' : screen === 'edit' ? 'Keep your service details up to date.' : 'Your tractor service details.'}</Text>
        </View>
        {screen === 'profile' && <Pressable style={styles.profileEditButton} onPress={() => setScreen('edit')} accessibilityRole="button" accessibilityLabel="Edit profile">
          <Ionicons name="pencil" size={18} color={colors.primary} />
        </Pressable>}
      </View>

      {screen === 'home' && <HomeContent
        profile={profile}
        todayBookings={todayBookings}
        bookingsError={bookingsError}
        onOpenSchedule={() => setScreen('schedule')}
        onOpenBookings={onOpenBookings}
        tractorOffers={tractorOffers}
        offersLoading={offersLoading}
        offersError={offersError}
        respondingOfferId={respondingOfferId}
        rateLabel={rateLabel}
        saving={saving}
        error={error}
        onRespondToOffer={(offer, status) => { void respondToTractorOffer(offer, status); }}
        onToggleOnline={() => { void toggleOnline(); }}
        onOpenRequests={onOpenRequests}
        onOpenProfile={() => setScreen('profile')}
      />}
      {screen === 'schedule' && <ScheduleContent
        profile={profile}
        bookings={tractorBookings}
        saving={saving}
        error={error}
        onCancel={() => { setError(''); setScreen('home'); }}
        onSave={(settings) => { void saveSchedule(settings); }}
      />}
      {screen === 'profile' && <ProfileContent profile={profile} rateLabel={rateLabel} onEdit={() => setScreen('edit')} onOpenHelpSupport={onOpenHelpSupport} onOpenLogout={() => setLogoutVisible(true)} />}
      {screen === 'earnings' && <EarningsContent bookings={earningsBookings} loading={earningsLoading} error={earningsError} onOpenBookings={onOpenBookings} />}
      {screen === 'edit' && <EditProfileContent profile={profile} onCancel={() => setScreen('profile')} onSaved={(saved) => { onProfileChange(saved); setScreen('profile'); }} />}
    </ScrollView>
    <View style={styles.tabBar} accessibilityRole="tablist">
      <TabButton label="Home" icon="home-outline" selected={screen === 'home'} onPress={() => setScreen('home')} />
      <TabButton label="Requests" icon="notifications-outline" selected={false} onPress={onOpenRequests} />
      <TabButton label="Earnings" icon="cash-outline" selected={screen === 'earnings'} onPress={() => setScreen('earnings')} />
      <TabButton label="Profile" icon="person-outline" selected={screen === 'profile'} onPress={() => setScreen('profile')} />
    </View>
    <LogoutConfirmModal visible={logoutVisible} onCancel={() => setLogoutVisible(false)} onConfirm={() => { setLogoutVisible(false); onSignOut(); }} />
  </View>;
}

function HomeContent({ profile, todayBookings, bookingsError, onOpenSchedule, onOpenBookings, tractorOffers, offersLoading, offersError, respondingOfferId, rateLabel, saving, error, onRespondToOffer, onToggleOnline, onOpenRequests, onOpenProfile }: {
  profile: UserProfile;
  todayBookings: BookingListItem[];
  bookingsError: string;
  onOpenSchedule: () => void;
  onOpenBookings: (requestId?: string) => void;
  tractorOffers: WorkerRequest[];
  offersLoading: boolean;
  offersError: string;
  respondingOfferId: string | null;
  rateLabel: string;
  saving: boolean;
  error: string;
  onRespondToOffer: (offer: WorkerRequest, status: 'accepted' | 'declined') => void;
  onToggleOnline: () => void;
  onOpenRequests: () => void;
  onOpenProfile: () => void;
}) {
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
    <View style={styles.serviceCard}>
      <View style={styles.serviceIcon}><MaterialCommunityIcons name="tractor-variant" size={30} color={colors.primary} /></View>
      <View style={styles.serviceCopy}><Text style={styles.cardTitle}>{profile.tractorBrand || 'Your tractor'}</Text><Text style={styles.cardText}>{profile.tractorModel || 'Tractor service'} · {profile.tractorHorsepower || 'HP not set'}</Text><Text style={styles.cardText}>{rateLabel}</Text></View>
      {profile.tractorLicenceStatus === 'approved' && <View style={styles.verifiedPill}><Text style={styles.verifiedText}>LICENCE VERIFIED</Text></View>}
    </View>
    <Pressable style={[styles.availabilityCard, profile.tractorOnline && styles.onlineCard, profile.tractorInRepair && styles.repairAvailabilityCard]} onPress={onToggleOnline} disabled={saving || profile.tractorInRepair} accessibilityRole="switch" accessibilityState={{ checked: profile.tractorOnline, disabled: saving || profile.tractorInRepair }}>
      <View style={styles.serviceCopy}><Text style={styles.sectionTitle}>{profile.tractorInRepair ? 'Tractor in repair' : profile.tractorOnline ? 'You are online' : 'Go online for offers'}</Text><Text style={styles.cardText}>{profile.tractorInRepair ? 'You are hidden from farmer search until the repair is finished.' : profile.tractorOnline ? 'Farmers can send you nearby offers. Only booked hours block your schedule.' : 'Turn this on when you are ready to receive jobs.'}</Text></View>
      <View style={[styles.switch, profile.tractorOnline && styles.switchOn, profile.tractorInRepair && styles.switchDisabled]}><View style={[styles.switchThumb, profile.tractorOnline && styles.switchThumbOn]} /></View>
    </Pressable>
    {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
    <View style={styles.statsCard}>
      <View style={styles.statItem}><Text style={styles.statValue}>{todayBookings.length}</Text><Text style={styles.statLabel}>jobs today</Text></View>
      <View style={styles.statItem}><Text style={styles.statValue}>₹{bookedToday.toLocaleString('en-IN')}</Text><Text style={styles.statLabel}>booked today</Text></View>
      <View style={styles.statItem}><Text style={styles.statValue}>{nextJobTime}</Text><Text style={styles.statLabel}>next job</Text></View>
      <Pressable style={styles.scheduleShortcut} onPress={onOpenSchedule} accessibilityRole="button">
        <Text style={styles.profileLinkText}>Open schedule</Text><Ionicons name="chevron-forward" size={17} color={colors.primary} />
      </Pressable>
    </View>
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>New tractor offers</Text>
      {!!tractorOffers.length && <Text style={styles.offerCount}>{tractorOffers.length} waiting</Text>}
    </View>
    {offersLoading && !tractorOffers.length
      ? <View style={styles.scheduleEmpty}><ActivityIndicator color={colors.primary} /></View>
      : tractorOffers.length
        ? tractorOffers.map((offer) => <TractorOfferCard
          key={offer.request.id}
          offer={offer}
          online={profile.tractorOnline}
          responding={respondingOfferId === offer.request.id}
          disabled={respondingOfferId !== null}
          onAccept={() => onRespondToOffer(offer, 'accepted')}
          onDecline={() => onRespondToOffer(offer, 'declined')}
        />)
        : <View style={styles.scheduleEmpty}>
          <Text style={styles.cardText}>{offersError || 'New offers will appear here while you are online.'}</Text>
        </View>}
    {!!offersError && !!tractorOffers.length && <Text style={styles.errorText} accessibilityRole="alert">{offersError}</Text>}
    <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>Today’s booked hours</Text><Text style={styles.sectionMeta}>Only these hours are blocked</Text></View>
    {todayBookings.map((item) => item.request.startAt && <View key={item.request.id} style={styles.scheduleCard}>
      <View style={styles.scheduleIcon}><Ionicons name="time-outline" size={19} color={colors.primary} /></View>
      <View style={styles.scheduleCopy}><Text style={styles.cardTitle}>{item.request.workType}</Text><Text style={styles.cardText}>{tractorTimeLabel(item.request.startAt, item.request.durationHours ?? 0)} · {item.request.durationHours} hours</Text></View>
      <Text style={styles.scheduleOffer}>₹{item.request.payPerDay.toLocaleString('en-IN')}</Text>
    </View>)}
    {!todayBookings.length && <View style={styles.scheduleEmpty}>
      <Text style={styles.cardText}>{bookingsError || 'No tractor hours booked today. Stay online to receive offers.'}</Text>
    </View>}
    <Pressable style={styles.profileLink} onPress={onOpenRequests} accessibilityRole="button"><Text style={styles.profileLinkText}>View all requests</Text><Ionicons name="arrow-forward" size={18} color={colors.primary} /></Pressable>
    <Pressable style={styles.profileLink} onPress={() => onOpenBookings()} accessibilityRole="button"><Text style={styles.profileLinkText}>View bookings</Text><Ionicons name="arrow-forward" size={18} color={colors.primary} /></Pressable>
    <Pressable style={styles.profileLink} onPress={onOpenProfile} accessibilityRole="button"><Text style={styles.profileLinkText}>View my tractor profile</Text><Ionicons name="arrow-forward" size={18} color={colors.primary} /></Pressable>
  </>;
}

function ScheduleContent({ profile, bookings, saving, error, onCancel, onSave }: {
  profile: UserProfile;
  bookings: BookingListItem[];
  saving: boolean;
  error: string;
  onCancel: () => void;
  onSave: (settings: Pick<UpdateProfileInput, 'tractorOnlineStartTime' | 'tractorOnlineEndTime' | 'tractorTravelBufferMinutes' | 'tractorInRepair'>) => void;
}) {
  const [selectedDate, setSelectedDate] = useState(farmDateKey(new Date()));
  const [startTime, setStartTime] = useState(profile.tractorOnlineStartTime);
  const [endTime, setEndTime] = useState(profile.tractorOnlineEndTime);
  const [travelBufferMinutes, setTravelBufferMinutes] = useState(profile.tractorTravelBufferMinutes);
  const [inRepair, setInRepair] = useState(profile.tractorInRepair);
  const [validationError, setValidationError] = useState('');
  const today = farmDateKey(new Date());
  const dates = [today, addDaysToFarmDate(today, 1), addDaysToFarmDate(today, 2)];
  const dayBookings = bookings
    .filter((item) => item.request.startAt && farmDateKey(new Date(item.request.startAt)) === selectedDate)
    .sort((left, right) => Date.parse(left.request.startAt ?? '') - Date.parse(right.request.startAt ?? ''));
  const lastBooking = dayBookings[dayBookings.length - 1];
  const freeFrom = lastBooking?.request.startAt && lastBooking.request.durationHours
    ? new Date(new Date(lastBooking.request.startAt).getTime()
      + (lastBooking.request.durationHours * 60 + travelBufferMinutes) * 60 * 1000)
    : null;

  function save() {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime)
      || !/^([01]\d|2[0-3]):[0-5]\d$/.test(endTime)
      || startTime >= endTime) {
      setValidationError('Enter valid same-day hours, such as 06:00 to 18:00.');
      return;
    }
    setValidationError('');
    onSave({
      tractorOnlineStartTime: startTime,
      tractorOnlineEndTime: endTime,
      tractorTravelBufferMinutes: travelBufferMinutes,
      tractorInRepair: inRepair,
    });
  }

  return <>
    <View style={styles.dayTabs} accessibilityRole="tablist">
      {dates.map((date, index) => <Pressable
        key={date}
        style={[styles.dayTab, selectedDate === date && styles.dayTabSelected]}
        onPress={() => setSelectedDate(date)}
        accessibilityRole="tab"
        accessibilityState={{ selected: selectedDate === date }}
      >
        <Text style={[styles.dayTabText, selectedDate === date && styles.dayTabTextSelected]}>
          {index === 0 ? 'Today' : index === 1 ? 'Tomorrow' : scheduleDayLabel(date)}
        </Text>
      </Pressable>)}
    </View>
    <View style={styles.timelineCard}>
      <View style={styles.timelineHeading}>
        <Text style={styles.sectionTitle}>{selectedDate === today ? 'Today’s jobs' : scheduleDayLabel(selectedDate)}</Text>
        <Text style={styles.sectionMeta}>{dayBookings.length} booked</Text>
      </View>
      {dayBookings.map((item, index) => <View key={item.request.id}>
        <View style={styles.timelineRow}>
          <View style={styles.timelineRail}><View style={styles.timelineDot} /><View style={styles.timelineLine} /></View>
          <View style={styles.timelineBooking}>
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
      {freeFrom && <View style={styles.freeSlot}>
        <Text style={styles.freeSlotTitle}>Free from {freeFrom.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' })}</Text>
        <Text style={styles.cardText}>Farmers can send you an offer during your online hours.</Text>
      </View>}
      {!dayBookings.length && <View style={styles.freeSlot}>
        <Text style={styles.freeSlotTitle}>No bookings yet</Text>
        <Text style={styles.cardText}>You are free during your online hours.</Text>
      </View>}
    </View>
    <View style={styles.settingsCard}>
      <Text style={styles.sectionTitle}>Online hours</Text>
      <Text style={styles.cardText}>Choose when farmers can send you tractor offers.</Text>
      <View style={styles.timeInputs}>
        <View style={styles.timeInput}>
          <Text style={styles.fieldLabel}>From</Text>
          <AppTextInput style={styles.timeField} value={startTime} onChangeText={setStartTime} placeholder="06:00" accessibilityLabel="Online start time" />
        </View>
        <View style={styles.timeInput}>
          <Text style={styles.fieldLabel}>Until</Text>
          <AppTextInput style={styles.timeField} value={endTime} onChangeText={setEndTime} placeholder="18:00" accessibilityLabel="Online end time" />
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
        <Text style={styles.cardTitle}>Tractor in repair</Text>
        <Text style={styles.cardText}>Hide me from farmer search until it is ready.</Text>
      </View>
      <View style={[styles.switch, inRepair && styles.switchOn]}><View style={[styles.switchThumb, inRepair && styles.switchThumbOn]} /></View>
    </Pressable>
    {!!validationError && <Text style={styles.errorText} accessibilityRole="alert">{validationError}</Text>}
    {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
    <View style={styles.editActions}>
      <Pressable style={styles.cancelButton} onPress={onCancel} disabled={saving}><Text style={styles.cancelButtonText}>Cancel</Text></Pressable>
      <Pressable style={[styles.saveScheduleButton, saving && styles.disabled]} onPress={save} disabled={saving}>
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
      <Text style={styles.scheduleOffer}>₹{item.request.payPerDay.toLocaleString('en-IN')}</Text>
    </View>)}
    <Pressable style={styles.profileLink} onPress={() => onOpenBookings()} accessibilityRole="button"><Text style={styles.profileLinkText}>View all bookings</Text><Ionicons name="arrow-forward" size={18} color={colors.primary} /></Pressable>
  </>;
}

function TractorOfferCard({ offer, online, responding, disabled, onAccept, onDecline }: {
  offer: WorkerRequest;
  online: boolean;
  responding: boolean;
  disabled: boolean;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const [now, setNow] = useState(Date.now());
  const farmerName = offer.farmer?.name || 'Farmer';
  const distance = typeof offer.distanceKm === 'number'
    ? `${offer.distanceKm.toFixed(1)} km${offer.distanceIsApproximate ? ' (approx. straight-line)' : ''}`
    : 'Distance unavailable';
  const remainingSeconds = Math.max(0, Math.ceil((Date.parse(offer.expiresAt) - now) / 1000));

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, []);

  return <View style={styles.offerCard}>
    <View style={styles.offerBadge}><Ionicons name="flash-outline" size={14} color={colors.primary} /><Text style={styles.offerBadgeText}>NEW JOB · {Math.floor(remainingSeconds / 60)}:{String(remainingSeconds % 60).padStart(2, '0')}</Text></View>
    <View style={styles.offerFarmer}>
      <View style={styles.offerAvatar}><Text style={styles.offerAvatarText}>{farmerName.charAt(0).toUpperCase()}</Text></View>
      <View style={styles.offerFarmerCopy}>
        <Text style={styles.offerFarmerName}>{farmerName}</Text>
        <Text style={styles.cardText}>{offer.request.workType} · Tractor work</Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={colors.muted} />
    </View>
    <Text style={styles.offerTime}>{formatOfferDate(offer.request.startAt)} · {offer.request.durationHours ?? 0} {offer.request.durationHours === 1 ? 'hour' : 'hours'} · <Text style={styles.offerPrice}>₹{offer.request.payPerDay.toLocaleString('en-IN')} total</Text></Text>
    <View style={styles.offerMeta}><Ionicons name="navigate-outline" size={15} color={colors.primary} /><Text style={styles.offerDistance}>{distance}</Text></View>
    <Text style={[styles.offerExpiry, remainingSeconds <= 15 && styles.offerExpiryUrgent]}>
      {remainingSeconds > 0 ? 'You have 60 seconds to respond' : 'This request may have expired'}
    </Text>
    <Text style={styles.offerHelp}>Accept to confirm this job. Booked hours start when you accept.</Text>
    <View style={styles.offerActions}>
      <Pressable
        style={[styles.offerAccept, (!online || disabled) && styles.disabled]}
        onPress={onAccept}
        disabled={!online || disabled}
        accessibilityRole="button"
      >
        {responding ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.offerAcceptText}>{online ? 'Accept' : 'Go online to accept'}</Text>}
      </Pressable>
      <Pressable
        style={[styles.offerDecline, disabled && styles.disabled]}
        onPress={onDecline}
        disabled={disabled}
        accessibilityRole="button"
      >
        <Text style={styles.offerDeclineText}>Skip</Text>
      </Pressable>
    </View>
  </View>;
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

function ProfileContent({ profile, rateLabel, onEdit, onOpenHelpSupport, onOpenLogout }: { profile: UserProfile; rateLabel: string; onEdit: () => void; onOpenHelpSupport?: () => void; onOpenLogout: () => void }) {
  return <>
    <View style={styles.profileHero}><View style={styles.avatar}><Text style={styles.avatarText}>{profile.firstName.charAt(0).toUpperCase() || 'D'}</Text></View><Text style={styles.profileName}>{`${profile.firstName} ${profile.lastName}`.trim() || 'Driver'}</Text><View style={styles.verifiedPill}><Text style={styles.verifiedText}>{profile.tractorLicenceStatus === 'approved' ? 'LICENCE VERIFIED' : 'LICENCE CHECKING'}</Text></View></View>
    <View style={styles.detailCard}><DetailRow icon="account-outline" label="Service mode" value={profile.tractorServiceMode === 'driver_only' ? 'Driver only' : 'Tractor + driver'} /><DetailRow icon="tractor-variant" label="Tractor" value={`${profile.tractorBrand || 'Not set'}${profile.tractorModel ? ` ${profile.tractorModel}` : ''}${profile.tractorHorsepower ? ` · ${profile.tractorHorsepower}` : ''}`} /><DetailRow icon="tools" label="Attachments" value={profile.tractorAttachments.join(', ') || 'None added'} /><DetailRow icon="wallet-outline" label="Rate" value={rateLabel} /><DetailRow icon="map-marker-outline" label="Work location" value={profile.homeAddress || 'Not set'} /><DetailRow icon="map-marker-outline" label="Travel up to" value={`${profile.tractorTravelRadius ?? '—'} km`} /></View>
    <Pressable style={styles.editServiceButton} onPress={onEdit} accessibilityRole="button"><Text style={styles.editServiceText}>Edit tractor and rates</Text></Pressable>
    {onOpenHelpSupport && <Pressable style={styles.availabilityCard} onPress={onOpenHelpSupport} accessibilityRole="button"><Text style={styles.sectionTitle}>Help and support</Text><Ionicons name="chevron-forward" size={21} color={colors.muted} /></Pressable>}
    <Pressable style={styles.logoutButton} onPress={onOpenLogout} accessibilityRole="button" accessibilityLabel="Log out"><Ionicons name="log-out-outline" size={19} color={colors.primary} /><Text style={styles.logoutText}>Log out</Text></Pressable>
  </>;
}

function EditProfileContent({ profile, onCancel, onSaved }: { profile: UserProfile; onCancel: () => void; onSaved: (profile: UserProfile) => void }) {
  const [firstName, setFirstName] = useState(profile.firstName);
  const [lastName, setLastName] = useState(profile.lastName);
  const [address, setAddress] = useState(profile.homeAddress);
  const [mapLink, setMapLink] = useState(profile.homeAddressMapLink);
  const [coordinates, setCoordinates] = useState<{ latitude: number; longitude: number } | null>(profile.homeLatitude !== null && profile.homeLongitude !== null ? { latitude: profile.homeLatitude, longitude: profile.homeLongitude } : null);
  const [tractorBrand, setTractorBrand] = useState(profile.tractorBrand);
  const [tractorModel, setTractorModel] = useState(profile.tractorModel);
  const [tractorHorsepower, setTractorHorsepower] = useState(profile.tractorHorsepower);
  const [attachments, setAttachments] = useState(profile.tractorAttachments.join(', '));
  const [rateType, setRateType] = useState<'hour' | 'acre' | 'day'>(profile.tractorRateType ?? 'day');
  const [rate, setRate] = useState(profile.tractorRate?.toString() ?? '');
  const [travelRadius, setTravelRadius] = useState(profile.tractorTravelRadius?.toString() ?? '10');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    if (!firstName.trim() || !address.trim() || !coordinates || !Number(rate) || !Number(travelRadius)) {
      setError('Enter your name, work location, rate, and travel distance.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = await updateProfile(profile.id, {
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        homeAddress: address.trim(),
        homeAddressMapLink: mapLink,
        homeLatitude: coordinates.latitude,
        homeLongitude: coordinates.longitude,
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
    <EditField label="First name" value={firstName} onChangeText={setFirstName} placeholder="Enter your first name" />
    <EditField label="Last name" value={lastName} onChangeText={setLastName} placeholder="Enter your last name" />
    <PlaceAutocompleteField
      label="Work location"
      value={address}
      onChangeText={(value) => {
        setAddress(value);
        setMapLink(null);
        setCoordinates(null);
      }}
      onSelect={(place) => {
        setAddress(place.address);
        setMapLink(place.mapLink);
        setCoordinates({ latitude: place.latitude, longitude: place.longitude });
      }}
      hint={coordinates ? 'Location selected.' : 'Search and select your work location.'}
    />
    <EditField label="Tractor brand" value={tractorBrand} onChangeText={setTractorBrand} placeholder="For example: Mahindra" />
    <EditField label="Tractor model" value={tractorModel} onChangeText={setTractorModel} placeholder="For example: 575 DI" />
    <EditField label="Horsepower" value={tractorHorsepower} onChangeText={setTractorHorsepower} placeholder="For example: 45 HP" />
    <EditField label="Attachments" value={attachments} onChangeText={setAttachments} placeholder="Comma-separated, e.g. Plough, Rotavator" />
    <Text style={styles.fieldLabel}>Rate unit</Text>
    <View style={styles.bufferOptions}>
      {(['hour', 'acre', 'day'] as const).map((value) => <Pressable key={value} style={[styles.bufferOption, rateType === value && styles.bufferOptionSelected]} onPress={() => setRateType(value)} accessibilityRole="radio" accessibilityState={{ checked: rateType === value }}>
        <Text style={[styles.bufferText, rateType === value && styles.bufferTextSelected]}>Per {value}</Text>
      </Pressable>)}
    </View>
    <EditField label={`Rate (₹ / ${rateType})`} value={rate} onChangeText={setRate} placeholder="For example: 700" keyboardType="number-pad" />
    <EditField
      label="Travel distance (km)"
      value={travelRadius}
      onChangeText={setTravelRadius}
      placeholder="For example: 10"
      keyboardType="number-pad"
    />
    {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
    <View style={styles.editActions}>
      <Pressable style={styles.cancelButton} onPress={onCancel} disabled={saving}>
        <Text style={styles.cancelButtonText}>Cancel</Text>
      </Pressable>
      <Pressable style={[styles.editSaveButton, saving && styles.disabled]} onPress={() => { void save(); }} disabled={saving}>
        {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.editSaveText}>Save changes</Text>}
      </Pressable>
    </View>
  </View>;
}

function EditField({ label, value, onChangeText, placeholder, keyboardType = 'default' }: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'number-pad';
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
  </View>;
}

function DetailRow({ icon, label, value }: { icon: keyof typeof MaterialCommunityIcons.glyphMap; label: string; value: string }) { return <View style={styles.detailRow}><MaterialCommunityIcons name={icon} size={20} color={colors.primary} /><Text style={styles.cardText}>{label}</Text><Text style={styles.detailValue}>{value}</Text></View>; }
function TabButton({ label, icon, selected, onPress }: { label: string; icon: keyof typeof Ionicons.glyphMap; selected: boolean; onPress: () => void }) { return <Pressable style={styles.tabButton} onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected }}><Ionicons name={icon} size={22} color={selected ? colors.primary : colors.muted} /><Text style={[styles.tabLabel, selected && styles.tabLabelSelected]}>{label}</Text></Pressable>; }

const styles = StyleSheet.create({
  centeredContent: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 8, paddingBottom: 28 },
  page: { flex: 1, backgroundColor: 'transparent' },
  content: { padding: 20, paddingBottom: 28 },
  header: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, marginBottom: 20 },
  headerBack: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.surface },
  profileEditButton: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, shadowColor: colors.text, shadowOpacity: 0.04, shadowRadius: 7, shadowOffset: { width: 0, height: 2 }, elevation: 1 },
  headerCopy: { flex: 1 },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1, marginTop: 3 },
  title: { color: colors.text, fontSize: 32, lineHeight: 39, fontWeight: '800', letterSpacing: -0.8 },
  titleAccent: { color: colors.primary },
  subtitle: { color: colors.muted, fontSize: 15, lineHeight: 22, marginTop: 4 },
  serviceCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, marginBottom: 14, borderRadius: 22, backgroundColor: colors.surface },
  serviceIcon: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: colors.primarySoft },
  serviceCopy: { flex: 1 },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
  cardText: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 3 },
  availabilityCard: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 17, marginBottom: 14, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  onlineCard: { borderColor: colors.success, backgroundColor: colors.successSoft },
  repairAvailabilityCard: { borderColor: colors.warning, backgroundColor: colors.warningSoft },
  switch: { width: 46, height: 26, justifyContent: 'center', padding: 3, borderRadius: 14, backgroundColor: colors.border },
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
  offerCount: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  offerCard: { padding: 16, marginBottom: 12, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  offerBadge: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, marginBottom: 13, borderRadius: 14, backgroundColor: colors.primarySoft },
  offerBadgeText: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  offerFarmer: { flexDirection: 'row', alignItems: 'center', gap: 11, marginBottom: 12 },
  offerAvatar: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: colors.primarySoft },
  offerAvatarText: { color: colors.primary, fontSize: 19, fontWeight: '800' },
  offerFarmerCopy: { flex: 1 },
  offerFarmerName: { color: colors.text, fontSize: 16, fontWeight: '800' },
  offerTime: { color: colors.muted, fontSize: 13, lineHeight: 20 },
  offerPrice: { color: colors.text, fontWeight: '800' },
  offerMeta: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 9 },
  offerDistance: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  offerExpiry: { color: colors.warning, fontSize: 12, fontWeight: '700', marginTop: 8 },
  offerExpiryUrgent: { color: colors.danger },
  offerHelp: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 8 },
  offerActions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  offerAccept: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderRadius: 24, backgroundColor: colors.primary },
  offerAcceptText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800', textAlign: 'center' },
  offerDecline: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  offerDeclineText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  scheduleCard: { flexDirection: 'row', alignItems: 'center', gap: 11, padding: 13, marginBottom: 8, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  scheduleIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: colors.primarySoft },
  scheduleCopy: { flex: 1, minWidth: 0 },
  scheduleOffer: { color: colors.text, fontSize: 13, fontWeight: '800' },
  scheduleEmpty: { padding: 13, marginBottom: 12, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  dayTabs: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  dayTab: { minHeight: 36, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 13, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  dayTabSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  dayTabText: { color: colors.text, fontSize: 12, fontWeight: '700' },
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
  timeInputs: { flexDirection: 'row', gap: 12, marginTop: 12, marginBottom: 14 },
  timeInput: { flex: 1 },
  timeField: { minHeight: 44, paddingHorizontal: 12, borderRadius: 13, borderWidth: 1, borderColor: colors.border, color: colors.text, backgroundColor: colors.surface, fontSize: 14 },
  bufferOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 8 },
  bufferOption: { minHeight: 34, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 10, borderRadius: 17, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  bufferOptionSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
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
  editServiceButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 14, borderRadius: 24, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  editServiceText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  primaryButton: { minHeight: 56, alignItems: 'center', justifyContent: 'center', borderRadius: 28, backgroundColor: colors.primary },
  primaryButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  disabled: { opacity: 0.6 },
  profileHero: { alignItems: 'center', padding: 20, marginBottom: 14, borderRadius: 28, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, shadowColor: colors.primary, shadowOpacity: 0.06, shadowRadius: 18, shadowOffset: { width: 0, height: 4 }, elevation: 2 },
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
  tabLabel: { color: colors.muted, fontSize: 12 },
  tabLabelSelected: { color: colors.primary, fontWeight: '800' },
  errorText: { color: colors.danger, fontSize: 13, marginBottom: 12 },
  logoutButton: { minHeight: 50, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 2, borderRadius: 25, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }, logoutText: { color: colors.primary, fontSize: 15, fontWeight: '700' },
  editCard: { padding: 15, marginBottom: 14, borderRadius: 25, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, shadowColor: colors.text, shadowOpacity: 0.035, shadowRadius: 14, shadowOffset: { width: 0, height: 3 }, elevation: 1 },
  editField: { marginBottom: 14 },
  fieldLabel: { color: colors.muted, fontSize: 12, fontWeight: '700', marginBottom: 7 },
  editInput: { minHeight: 52, borderWidth: 1, borderColor: colors.border, borderRadius: 17, paddingHorizontal: 14, color: colors.text, backgroundColor: colors.surface, fontSize: 15 },
  editActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8, marginTop: 8 },
  cancelButton: { minHeight: 46, paddingHorizontal: 15, justifyContent: 'center', borderRadius: 23 },
  cancelButtonText: { color: colors.muted, fontSize: 13, fontWeight: '700' },
  editSaveButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, borderRadius: 24, backgroundColor: colors.primary },
  editSaveText: { color: '#FFFFFF', fontSize: 13, fontWeight: '800' },
});

