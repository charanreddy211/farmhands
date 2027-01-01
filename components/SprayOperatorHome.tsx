import { useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Pressable as TabPressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppDialog from './AppDialog';
import SprayOperatorSetup from './SprayOperatorSetup';
import LogoutConfirmModal from './LogoutConfirmModal';
import { EmptyState, InlineNotice, MotionPressable, PrimaryButton, SecondaryButton } from './ui';
import { SprayBookingBadge, SprayCard, SprayHeading, SprayIcon, SprayMuted, SprayRequestExpiry, SprayRow, sprayMoney, sprayTimeLabel, useSprayForeground, useSprayPendingTick } from './SprayUI';
import { fetchSprayOperatorHome, respondToSprayBooking, saveSprayOperatorProfile, type SprayBooking, type SprayOperator, type SprayOperatorHomeData } from '../api/spray';
import { ApiError, userFacingError } from '../api/http';
import { createIdempotencyKey } from '../api/requests';
import { colors } from '../theme';
import { serviceHomeStyles as home, serviceBookingStyles as bookingStyles } from './servicePresentation';
import RoleTabButton, { roleNavigationStyles } from './RoleTabButton';
import SprayBookingContact from './SprayBookingContact';

export type SprayOperatorHomeProps = {
  profile?: SprayOperator | null;
  onProfileChange?: (profile: SprayOperator) => void;
  onBack?: () => void;
  onOpenSetup?: () => void;
  onSwitchRole?: () => void;
  onAddProfile?: () => void;
  onSignOut?: () => void;
  initialTab?: SprayOperatorTab;
};

export type SprayOperatorTab = 'home' | 'requests' | 'bookings' | 'profile';

export default function SprayOperatorHome({ profile, onProfileChange, onOpenSetup, onSwitchRole, onAddProfile, onSignOut, initialTab = 'home' }: SprayOperatorHomeProps) {
  const { fontScale, width } = useWindowDimensions();
  const scroll = useRef<ScrollView>(null);
  const [tab, setTab] = useState<SprayOperatorTab>(initialTab);
  const [bookingBucket, setBookingBucket] = useState<'upcoming' | 'pending' | 'past'>('upcoming');
  const [requestBucket, setRequestBucket] = useState<'awaiting' | 'past'>('awaiting');
  const [data, setData] = useState<SprayOperatorHomeData | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [setup, setSetup] = useState(false);
  const [logoutVisible, setLogoutVisible] = useState(false);
  const [decision, setDecision] = useState<{ booking: SprayBooking; status: 'accepted' | 'declined' } | null>(null);
  const [decisionError, setDecisionError] = useState('');
  const [responding, setResponding] = useState(false);
  const [availabilitySaving, setAvailabilitySaving] = useState(false);
  const [availabilityError, setAvailabilityError] = useState('');
  const responseLock = useRef(false);
  const availabilityLock = useRef(false);
  const mutationRevision = useRef(0);
  const responseKeys = useRef(new Map<string, string>());
  const availabilityKey = useRef<{ value: boolean; key: string } | null>(null);
  const hasLoaded = useRef(false);
  const foreground = useSprayForeground();
  const pendingTick = useSprayPendingTick(!setup && Boolean(data?.bookings.some((booking) => booking.status === 'pending')));
  useEffect(() => { scroll.current?.scrollTo({ y: 0, animated: false }); }, [tab, bookingBucket, requestBucket]);
  useEffect(() => {
    if (setup || tab === 'home') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setTab('home');
      return true;
    });
    return () => subscription.remove();
  }, [setup, tab]);
  useEffect(() => {
    if (setup) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') setRetry((n) => n + 1);
    }, 30000);
    return () => clearInterval(timer);
  }, [setup]);
  useEffect(() => {
    if (setup) return;
    const controller = new AbortController();
    const revision = mutationRevision.current;
    setLoading(!hasLoaded.current);
    setError('');
    fetchSprayOperatorHome(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted && revision === mutationRevision.current && !responseLock.current && !availabilityLock.current) {
          hasLoaded.current = true;
          setData(result);
        }
      })
      .catch((err: unknown) => { if (!controller.signal.aborted) setError(userFacingError(err, 'Could not load your spray dashboard.')); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [retry, foreground, setup, pendingTick, tab]);

  async function respond() {
    if (!decision || responseLock.current) return;
    const { booking, status } = decision;
    if (!responseOpen(booking)) {
      setDecisionError('This response window has ended. Refresh to see the latest status.');
      setRetry((n) => n + 1);
      return;
    }
    const action = `${booking.id}:${status}`;
    const key = responseKeys.current.get(action) ?? createIdempotencyKey('spray.respond');
    responseKeys.current.set(action, key);
    responseLock.current = true;
    mutationRevision.current += 1;
    setResponding(true);
    setDecisionError('');
    try {
      const updated = await respondToSprayBooking(booking.id, status, key);
      setData((previous) => previous && ({ ...previous, bookings: previous.bookings.map((item) => item.id === updated.id ? updated : item) }));
      setDecision(null);
    } catch (err: unknown) {
      setDecisionError(userFacingError(err, 'Could not save your response. Please try again.'));
      if (err instanceof ApiError && err.status === 409) setRetry((n) => n + 1);
    } finally {
      responseLock.current = false;
      mutationRevision.current += 1;
      setResponding(false);
      setRetry((n) => n + 1);
    }
  }

  async function changeAvailability(available: boolean) {
    const operator = data?.profile;
    if (!operator || availabilityLock.current) return;
    if (availabilityKey.current?.value !== available) {
      availabilityKey.current = { value: available, key: createIdempotencyKey('spray.availability') };
    }
    availabilityLock.current = true;
    mutationRevision.current += 1;
    setAvailabilitySaving(true);
    setAvailabilityError('');
    try {
      const updated = await saveSprayOperatorProfile({
        serviceRadiusKm: operator.serviceRadiusKm, ratePerAcre: operator.ratePerAcre,
        equipment: operator.equipment, available,
        ...(operator.area ? { area: operator.area.trim().slice(0, 160) } : {}),
      }, availabilityKey.current.key);
      setData((previous) => previous && ({ ...previous, profile: updated }));
      onProfileChange?.(updated);
      availabilityKey.current = null;
    } catch (err: unknown) {
      setAvailabilityError(userFacingError(err, 'Could not update availability. Please refresh and try again.'));
    } finally {
      availabilityLock.current = false;
      mutationRevision.current += 1;
      setAvailabilitySaving(false);
      setRetry((n) => n + 1);
    }
  }

  function openSetup() {
    if (onOpenSetup) onOpenSetup();
    else setSetup(true);
  }
  if (setup) return <SprayOperatorSetup profile={data?.profile ?? profile ?? null} onProfileChange={onProfileChange}
    onBack={() => setSetup(false)} onComplete={() => { setSetup(false); setRetry((n) => n + 1); }} />;

  const operator = data?.profile ?? null;
  const bookings = [...(data?.bookings ?? [])].sort((a, b) =>
    Number(b.status === 'pending') - Number(a.status === 'pending') || Date.parse(a.startAt) - Date.parse(b.startAt));
  const pending = bookings.filter((booking) => booking.status === 'pending');
  function responseOpen(booking: SprayBooking) {
    return booking.status === 'pending' && (!booking.expiresAt || Date.parse(booking.expiresAt) > Date.now());
  }
  const openRequests = pending.filter(responseOpen);
  const otherBookings = bookings.filter((booking) => booking.status !== 'pending');
  function bookingCard(booking: SprayBooking) {
    return <View key={booking.id} style={bookingStyles.bookingCard}>
      <View style={bookingStyles.cardMain}>
        <View style={bookingStyles.avatar}><Text style={bookingStyles.avatarText}>{(booking.farmerName || 'F').charAt(0).toUpperCase()}</Text></View>
        <View style={bookingStyles.cardCopy}>
          <Text style={bookingStyles.personName}>{booking.farmerName ?? 'Farm booking'}</Text>
          <SprayBookingBadge booking={booking} operatorView />
          <Text style={bookingStyles.cardMeta}>{booking.crop} · {booking.areaAcres} acres</Text>
        </View>
      </View>
      <SprayRequestExpiry booking={booking} />
      <SprayRow label="Date" value={new Date(booking.startAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric' })} />
      <SprayRow label="Time" value={`${sprayTimeLabel(booking.startAt)} – ${sprayTimeLabel(booking.endAt)}`} />
      <SprayRow label="Farm" value={booking.location.address} />
      <SprayRow label="Crop" value={booking.crop} />
      <SprayRow label="Area" value={`${booking.areaAcres} acres`} />
      {booking.notes ? <SprayRow label="Notes" value={booking.notes} /> : null}
      <SprayBookingContact booking={booking} viewer="operator" />
      {booking.status === 'pending' && <View style={styles.actions}>
        <PrimaryButton label="Accept request" disabled={!responseOpen(booking)}
          onPress={() => { setDecisionError(''); setDecision({ booking, status: 'accepted' }); }} />
        <SecondaryButton label="Decline request" danger disabled={!responseOpen(booking)}
          onPress={() => { setDecisionError(''); setDecision({ booking, status: 'declined' }); }} />
      </View>}
      <Text style={styles.reference}>Reference {booking.id}</Text>
    </View>;
  }
  function homeBookingCard(booking: SprayBooking) {
    const pendingRequest = booking.status === 'pending';
    return <SprayCard key={booking.id}>
      <View style={styles.header}>
        <SprayIcon name={pendingRequest ? 'notifications-outline' : 'calendar-outline'} />
        <View style={styles.copy}>
          <SprayHeading>{booking.crop} spraying</SprayHeading>
          <SprayMuted>{new Date(booking.startAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short' })} · {sprayTimeLabel(booking.startAt)} – {sprayTimeLabel(booking.endAt)}</SprayMuted>
        </View>
      </View>
      <SprayMuted>{booking.farmerName || 'Farmer'} · {booking.areaAcres} acres</SprayMuted>
      <Text style={styles.homeAmount}>{sprayMoney(booking.areaAcres * (booking.ratePerAcre ?? 0))} estimated</Text>
      {pendingRequest && <>
        <SprayRequestExpiry booking={booking} />
        <View style={styles.actions}>
          <PrimaryButton label="Accept request" disabled={!responseOpen(booking)}
            onPress={() => { setDecisionError(''); setDecision({ booking, status: 'accepted' }); }} />
          <SecondaryButton label="Decline request" danger disabled={!responseOpen(booking)}
            onPress={() => { setDecisionError(''); setDecision({ booking, status: 'declined' }); }} />
        </View>
      </>}
    </SprayCard>;
  }
  const upcoming = otherBookings.filter((booking) => booking.status === 'confirmed' && Date.parse(booking.endAt) > Date.now());
  const pastBookings = otherBookings.filter((booking) => !upcoming.some((item) => item.id === booking.id)
    && (booking.status === 'confirmed' || booking.status === 'cancelled'));
  const closedRequests = otherBookings.filter((booking) => booking.status === 'declined' || booking.status === 'expired');
  const titles = { home: 'Ready to work?', requests: 'Requests', bookings: 'Bookings', profile: 'My profile' };
  const nextJob = upcoming[0];
  return <View style={home.page}>
    <ScrollView ref={scroll} contentContainerStyle={[home.content, home.centeredContent]} showsVerticalScrollIndicator={false}>
      <View style={home.header}>
        {tab !== 'home' && <MotionPressable style={home.headerBack} onPress={() => setTab('home')} accessibilityRole="button" accessibilityLabel="Back to home">
          <Ionicons name="chevron-back" size={22} color={colors.primary} />
        </MotionPressable>}
        <View style={[home.headerCopy, tab === 'profile' && home.profileHeaderCopy]}>
          <Text style={[home.title, tab === 'profile' && home.profileTitle]}>{tab === 'home'
            ? <>Ready to <Text style={home.titleAccent}>work?</Text></> : titles[tab]}</Text>
          {tab === 'home' && <Text style={home.subtitle}>Spraying operator</Text>}
          {tab === 'requests' && <Text style={home.subtitle}>Work requests from farmers.</Text>}
          {tab === 'bookings' && <Text style={home.subtitle}>Your confirmed and past work.</Text>}
          {tab === 'profile' && <Text style={home.subtitle}>Your spray service details.</Text>}
        </View>
        {tab === 'profile' && operator && <MotionPressable style={home.profileEditButton} onPress={openSetup} accessibilityRole="button">
          <Ionicons name="pencil" size={18} color={colors.primary} /><Text style={home.profileEditText}>Edit</Text>
        </MotionPressable>}
      </View>
      {loading && <EmptyState loading title="Loading" message="Checking your latest bookings." />}
      {!!error && (hasLoaded.current ? <InlineNotice tone="danger"><Text>Updates unavailable. Showing the last loaded information.</Text>
        <SecondaryButton label="Try again" onPress={() => setRetry((n) => n + 1)} /></InlineNotice>
        : <EmptyState title="Unable to load dashboard" message={error} actionLabel="Try again" onAction={() => setRetry((n) => n + 1)} />)}
      {!loading && !error && !operator && <SprayCard>
        <SprayIcon /><SprayHeading>Set up your spray service</SprayHeading>
        <SprayMuted>Add your equipment, service radius and rate to receive bookings.</SprayMuted>
        <PrimaryButton label="Set up service" onPress={openSetup} />
      </SprayCard>}
      {!loading && operator && tab === 'home' && <>
        <View style={[home.nextJobCard, !nextJob && home.nextJobEmpty]}>
          <View style={home.heroHeading}>
            <View style={home.heroIcon}><Ionicons name={nextJob ? 'calendar-outline' : 'time-outline'} size={23} color={colors.primary} /></View>
            <View style={home.serviceCopy}>
              <Text style={home.heroEyebrow}>{nextJob ? (Date.parse(nextJob.startAt) <= Date.now() ? 'CURRENT BOOKING' : 'UP NEXT') : 'BOOKINGS'}</Text>
              <Text style={[home.heroTitle, !nextJob && home.heroEmptyTitle]}>{nextJob ? `${nextJob.crop} spraying` : 'No upcoming jobs'}</Text>
            </View>
          </View>
          {nextJob ? <View style={home.heroDetails}>
            <Text style={home.heroDetail}><Ionicons name="time-outline" size={16} color={colors.primary} />{'  '}
              {new Date(nextJob.startAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</Text>
            <Text style={home.heroDetail}>{nextJob.farmerName || 'Farmer'} · {nextJob.areaAcres} acres</Text>
            {nextJob.ratePerAcre != null && <Text style={home.heroPay}>{sprayMoney(nextJob.ratePerAcre * nextJob.areaAcres)} total</Text>}
          </View> : <Text style={home.cardText}>Accepted spray bookings will appear here.</Text>}
          <MotionPressable style={home.heroSecondary} onPress={() => setTab('bookings')} accessibilityRole="button">
            <Text style={home.profileEditText}>View bookings</Text><Ionicons name="chevron-forward" size={17} color={colors.primary} />
          </MotionPressable>
        </View>
        {openRequests.length > 0 && <View style={home.newRequestCard}>
          <MotionPressable style={home.newRequestHeading} onPress={() => setTab('requests')} accessibilityRole="button">
            <View style={home.newRequestIcon}><Ionicons name="notifications" size={21} color={colors.primary} /></View>
            <View style={home.newRequestCopy}>
              <Text style={home.newRequestTitle}>{openRequests.length} new request{openRequests.length === 1 ? '' : 's'}</Text>
              <Text style={home.cardText}>{openRequests[0].farmerName || 'Farmer'} · {openRequests[0].crop} spraying</Text>
            </View>
            <Ionicons name="chevron-forward" size={20} color={colors.primary} />
          </MotionPressable>
          <View style={[home.quickActions, (fontScale > 1.3 || width < 350) && styles.verticalActions]}>
            <MotionPressable style={[home.quickAccept, (fontScale > 1.3 || width < 350) && styles.fullAction]} disabled={!responseOpen(openRequests[0])}
              onPress={() => { setDecisionError(''); setDecision({ booking: openRequests[0], status: 'accepted' }); }} accessibilityRole="button">
              <Text style={{ color: '#FFFFFF', fontWeight: '800' }}>Accept</Text></MotionPressable>
            <MotionPressable style={[home.quickDecline, (fontScale > 1.3 || width < 350) && styles.fullAction]} disabled={!responseOpen(openRequests[0])}
              onPress={() => { setDecisionError(''); setDecision({ booking: openRequests[0], status: 'declined' }); }} accessibilityRole="button">
              <Text style={home.newRequestTitle}>Decline</Text></MotionPressable>
          </View>
        </View>}
        <View style={[home.availabilityCard, home.onlineToggleCard, operator.available && home.onlineCard]}>
          <View style={home.serviceCopy}>
            <Text style={home.cardTitle}>{operator.available ? 'You are online' : 'You are offline'}</Text>
            <Text style={home.cardText}>{operator.available ? 'Receiving nearby spray requests' : 'Go online to receive requests'}</Text>
          </View>
          <MotionPressable accessibilityRole="switch" accessibilityLabel="Accept spray requests" accessibilityState={{ checked: operator.available, disabled: availabilitySaving }}
            disabled={availabilitySaving} onPress={() => { void changeAvailability(!operator.available); }} style={styles.switchTarget}>
            <View style={[home.switch, operator.available && home.switchOn]}>
              <View style={[home.switchThumb, operator.available && home.switchThumbOn]} />
            </View>
          </MotionPressable>
        </View>
        {!!availabilityError && <InlineNotice tone="danger"><Text>{availabilityError}</Text></InlineNotice>}
        <View style={home.sectionHeader}><Text style={home.sectionTitle}>Upcoming work</Text></View>
        {upcoming.slice(1).map(homeBookingCard)}
        {!upcoming.length && <SprayMuted>No upcoming confirmed bookings.</SprayMuted>}
        {!openRequests.length && <View style={home.sectionHeader}><Text style={home.sectionTitle}>Requests</Text><Text style={home.sectionMeta}>No new requests</Text></View>}
      </>}
      {!loading && operator && tab === 'requests' && <>
        <View style={[bookingStyles.tabs, { marginHorizontal: 0 }, (fontScale > 1.3 || width < 350) && styles.verticalTabs]} accessibilityRole="tablist">
          {(['awaiting', 'past'] as const).map((value) => <TabPressable key={value} accessibilityRole="tab"
            accessibilityState={{ selected: requestBucket === value }} onPress={() => setRequestBucket(value)}
            style={[bookingStyles.tab, (fontScale > 1.3 || width < 350) && styles.verticalTab, requestBucket === value && bookingStyles.tabSelected]}>
            <Text style={requestBucket === value ? bookingStyles.tabTextSelected : bookingStyles.tabText}>{value === 'awaiting' ? 'Awaiting' : 'Past'}</Text>
            <Text style={bookingStyles.tabCount}>{value === 'awaiting' ? pending.length : closedRequests.length}</Text>
          </TabPressable>)}
        </View>
        {!(requestBucket === 'awaiting' ? pending : closedRequests).length && <EmptyState icon="notifications-outline"
          title={requestBucket === 'awaiting' ? 'No new requests' : 'No past requests'}
          message={requestBucket === 'awaiting' ? 'Farmer requests will appear here when they arrive.' : 'Declined and expired requests appear here.'} />}
        {(requestBucket === 'awaiting' ? pending : closedRequests).map(bookingCard)}
      </>}
      {!loading && operator && tab === 'bookings' && <>
        <View style={[bookingStyles.tabs, { marginHorizontal: 0 }, (fontScale > 1.3 || width < 360) && styles.verticalTabs]} accessibilityRole="tablist">
          {(['upcoming', 'pending', 'past'] as const).map((value) => <TabPressable key={value} accessibilityRole="tab"
            accessibilityState={{ selected: bookingBucket === value }} onPress={() => setBookingBucket(value)}
            style={[bookingStyles.tab, (fontScale > 1.3 || width < 360) && styles.verticalTab, bookingBucket === value && bookingStyles.tabSelected]}>
            <Text style={bookingBucket === value ? bookingStyles.tabTextSelected : bookingStyles.tabText}>{value === 'upcoming' ? 'Upcoming' : value === 'pending' ? 'Pending' : 'Past'}</Text>
            <Text style={bookingStyles.tabCount}>{value === 'upcoming' ? upcoming.length : value === 'pending' ? pending.length : pastBookings.length}</Text>
          </TabPressable>)}
        </View>
        {!(bookingBucket === 'upcoming' ? upcoming : bookingBucket === 'pending' ? pending : pastBookings).length && <EmptyState icon={bookingBucket === 'upcoming' ? 'reader-outline' : 'time-outline'}
          title={`No ${bookingBucket} bookings`}
          message={bookingBucket === 'upcoming' ? 'Accepted spray jobs will appear here.' : bookingBucket === 'pending' ? 'Requests awaiting your response appear here.' : 'Previous bookings will appear here.'} />}
        {(bookingBucket === 'upcoming' ? upcoming : bookingBucket === 'pending' ? pending : pastBookings).map(bookingCard)}
      </>}
      {!loading && operator && tab === 'profile' && <>
        <View style={home.profileHero}>
          <View style={home.avatar}><Text style={home.avatarText}>{operator.name.charAt(0).toUpperCase()}</Text></View>
          <Text style={home.profileName}>{operator.name}</Text>
        </View>
        <View style={home.detailCard}>
          <SprayRow label="Equipment" value={operator.equipment} />
          <SprayRow label="Rate" value={`${sprayMoney(operator.ratePerAcre)} / acre`} />
          <SprayRow label="Profile location" value={operator.area || 'Not set'} />
          <SprayRow label="Service radius" value={`${operator.serviceRadiusKm} km`} />
        </View>
      </>}
      {tab === 'profile' && (onSwitchRole || onAddProfile || onSignOut) && <SprayCard>
        <SprayHeading>Account</SprayHeading>
        {onSwitchRole && <SecondaryButton label="Switch role" icon="swap-horizontal-outline" onPress={onSwitchRole} />}
        {onAddProfile && <SecondaryButton label="Add profile" icon="person-add-outline" onPress={onAddProfile} />}
      </SprayCard>}
      {tab === 'profile' && onSignOut && <MotionPressable style={home.logoutButton} onPress={() => setLogoutVisible(true)} accessibilityRole="button">
        <Ionicons name="log-out-outline" size={19} color={colors.primary} /><Text style={home.logoutText}>Log out</Text>
      </MotionPressable>}
    </ScrollView>
    <View style={roleNavigationStyles.tabBar} accessibilityRole="tablist">
      {([
        ['home', 'Home', 'home-outline'], ['requests', 'Requests', 'notifications-outline'],
        ['bookings', 'Bookings', 'reader-outline'], ['profile', 'Profile', 'person-outline'],
      ] as const).map(([id, label, icon]) => <RoleTabButton key={id} label={label} icon={icon} selected={tab === id}
        badgeCount={id === 'requests' ? openRequests.length : 0} onPress={() => setTab(id)} />)}
    </View>
    {onSignOut && <LogoutConfirmModal visible={logoutVisible} onCancel={() => setLogoutVisible(false)}
      onConfirm={() => { setLogoutVisible(false); onSignOut(); }} />}
    <AppDialog visible={Boolean(decision)} title={decision?.status === 'accepted' ? 'Accept spray request?' : 'Decline spray request?'}
      message={decision?.status === 'accepted' ? 'This confirms the booking for the farmer.' : 'This releases the time for other requests.'}
      confirmLabel={decision?.status === 'accepted' ? 'Accept request' : 'Decline request'} cancelLabel="Go back"
      tone={decision?.status === 'accepted' ? 'primary' : 'danger'} loading={responding} error={decisionError}
      onConfirm={() => { void respond(); }} onCancel={() => { if (!responseLock.current) setDecision(null); }} />
  </View>;
}

const styles = StyleSheet.create({
  verticalActions: { flexDirection: 'column' },
  fullAction: { flex: 0, minHeight: 46 },
  switchTarget: { minHeight: 44, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
  verticalTabs: { flexDirection: 'column' },
  verticalTab: { flex: 0, flexBasis: 'auto', minHeight: 44, paddingHorizontal: 12 },
  page: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  copy: { flex: 1 },
  actions: { gap: 8 },
  homeAmount: { color: colors.text, fontSize: 16, fontWeight: '700' },
  reference: { fontSize: 12, color: colors.muted },
  tabBar: { minHeight: 74, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  tabButton: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', gap: 4 },
  tabIcon: { position: 'relative' },
  tabLabel: { color: colors.muted, fontSize: 11, fontWeight: '700' },
  tabSelected: { color: colors.primary },
  tabBadge: { position: 'absolute', top: -5, right: -9, minWidth: 17, height: 17, borderRadius: 9, backgroundColor: colors.danger, alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: colors.surface, fontSize: 10, fontWeight: '800' },
});
