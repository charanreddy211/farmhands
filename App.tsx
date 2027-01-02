import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Image, Platform, SafeAreaView, ScrollView, StyleSheet, TextInput as NativeTextInput, View, useWindowDimensions } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import * as Location from 'expo-location';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { LinearGradient } from 'expo-linear-gradient';
import { useFonts } from 'expo-font';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
} from '@expo-google-fonts/plus-jakarta-sans';
import FindWorkersScreen from './components/FindWorkersScreen';
import LabourExperienceScreen from './components/LabourExperienceScreen';
import LabourRequestsScreen from './components/LabourRequestsScreen';
import BookingsScreen from './components/BookingsScreen';
import AlertsScreen from './components/AlertsScreen';
import MyWorkersScreen from './components/MyWorkersScreen';
import ProfileScreen from './components/ProfileScreen';
import RoleTabButton, { roleNavigationStyles } from './components/RoleTabButton';
import RateWorkerFlowScreen from './components/RateWorkerFlowScreen';
import ReviewsScreen from './components/ReviewsScreen';
import OnboardingScreen from './components/OnboardingScreen';
import SprayOperatorSetup from './components/SprayOperatorSetup';
import SprayOperatorHome, { type SprayOperatorTab } from './components/SprayOperatorHome';
import SprayFarmerFlow, { type SprayFlowSelection } from './components/SprayFarmerFlow';
import SprayBookings from './components/SprayBookings';
import type { SprayBookingBucket } from './components/useFarmerSprayBookings';
import { fetchSprayOperatorProfile, saveSprayOperatorProfile } from './api/spray';
import TractorDriverHomeScreen from './components/TractorDriverHomeScreen';
import TractorOfferPrompt from './components/TractorOfferPrompt';
import TractorJobFlowScreen from './components/TractorJobFlowScreen';
import MakeGroupScreen from './components/MakeGroupScreen';
import FullScreenLoader from './components/FullScreenLoader';
import HelpSupportScreen from './components/HelpSupportScreen';
import ReportBlockScreen from './components/ReportBlockScreen';
import AccountSettingsScreen from './components/AccountSettingsScreen';
import AppDialog from './components/AppDialog';
import RoleChooserScreen, { type ActiveRole } from './components/RoleChooserScreen';
import NetworkStatusBanner from './components/NetworkStatusBanner';
import type { ReportTarget } from './components/supportTypes';
import BrandLogo from './components/BrandLogo';
import Text from './components/AppText';
import AppTextInput from './components/AppTextInput';
import { fetchProfile, FarmLocation, updateProfile, updateTractorLocation, UserProfile } from './api/profile';
import { API_URL, createIdempotencyKey } from './api/requests';
import { ApiError, clearApiAuthToken, fetchWithTimeout, setApiAuthToken, setUnauthorizedHandler, userFacingError } from './api/http';
import { getNetworkStatus, refreshNetworkStatus, subscribeNetworkStatus, type NetworkStatus } from './api/network';
import { fetchFarmerAlerts, type FarmerAlert, type WorkerProfile } from './api/workers';
import { registerExpoPushToken, unregisterExpoPushToken } from './api/push-notifications';
import { revokeSession } from './api/auth';
import { flushPendingMutations, subscribePendingMutations, type PendingMutation } from './api/offline-mutation-queue';
import { colors, radii, screenBackgroundGradient, shadows, spacing } from './theme';
import { MotionPressable } from './components/ui';

const Pressable = MotionPressable;

type NetworkTab = 'find' | 'bookings' | 'alerts' | 'workers' | 'reviews';
type StoredSession = { userId: string; phone: string; token: string; expiresAt: number };
type TractorFlowSelection = {
  initialWorkerId?: string;
  initialWorkerName?: string;
  scheduledDate: string;
  scheduledTime?: string;
  tractorMode: 'with_tractor' | 'driver_only';
  durationHours: number;
  farmId: string | null;
  location: { address: string; latitude: number; longitude: number; areaName?: string } | null;
};

function normalizePhoneInput(value: string): string {
  const digits = value.replace(/\D/g, '');
  return (digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits).slice(0, 10);
}

function generateDevelopmentOtp(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

const SESSION_STORAGE_KEY = 'farmhands.session';
const FARMER_ALERTS_SEEN_KEY = 'farmhands.alerts.seenAt';
const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;
// Free hosted environments can need a few seconds to wake from sleep. Keep
// the request bounded, but give the login handshake enough time to complete.
const AUTH_REQUEST_TIMEOUT_MS = 30000;
const NOTIFICATION_PREFERENCE_PREFIX = 'farmhands.notification-preferences.';

function authConnectionError(error: unknown, action: 'send' | 'verify'): string {
  const message = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  if (/abort|timeout|timed out/i.test(message)) {
    return 'The server is taking longer than expected. Check your connection and try again.';
  }
  if (/failed to fetch|network request failed|network error|connection refused|load failed/i.test(message)) {
    return 'Cannot connect to Farmhands. Check your internet connection and try again.';
  }
  return action === 'send'
    ? 'Could not send the code. Check the backend and try again.'
    : 'Could not verify your number. Check the backend and try again.';
}

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

function Icon({ name, size = 20, color = '#2563EB' }: { name: keyof typeof Ionicons.glyphMap; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} />;
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    ...Ionicons.font,
    ...MaterialCommunityIcons.font,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });
  const [networkTab, setNetworkTab] = useState<NetworkTab>('find');
  const networkHistory = useRef<NetworkTab[]>([]);
  const [farmerAlertCount, setFarmerAlertCount] = useState(0);
  const [latestFarmerAlert, setLatestFarmerAlert] = useState<FarmerAlert | null>(null);
  const [farmerAlertError, setFarmerAlertError] = useState('');
  const [farmerAlertReadError, setFarmerAlertReadError] = useState('');
  const [farmerAlertSeenAt, setFarmerAlertSeenAt] = useState<{ userId: string; timestamp: number } | null>(null);
  const [initialWorkerDates, setInitialWorkerDates] = useState<{ from: string; to: string } | null>(null);
  const [initialWorkerToRequest, setInitialWorkerToRequest] = useState<WorkerProfile | null>(null);
  const [initialBookingBucket, setInitialBookingBucket] = useState<'upcoming' | 'pending' | 'past'>('upcoming');
  const [initialBookingFocus, setInitialBookingFocus] = useState<{ requestId: string; workerId?: string } | undefined>();
  const [workerPushFocus, setWorkerPushFocus] = useState<string | undefined>();
  const [pushNavigationVersion, setPushNavigationVersion] = useState(0);
  const [roleSwitchPrompt, setRoleSwitchPrompt] = useState<{ role: ActiveRole; data: Record<string, unknown> } | null>(null);
  const [ratingTarget, setRatingTarget] = useState<{ requestId: string; workerId: string } | null>(null);
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const otpRefs = useRef<Array<NativeTextInput | null>>([]);
  const [otpRequested, setOtpRequested] = useState(false);
  const [userPhone, setUserPhone] = useState<string | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activeRole, setActiveRole] = useState<ActiveRole | null>(null);
  const [returningToWorkSelection, setReturningToWorkSelection] = useState(false);
  const [profileLoading, setProfileLoading] = useState(true);
  const [profileError, setProfileError] = useState('');
  const [profileLoadAttempt, setProfileLoadAttempt] = useState(0);
  const [profileOpen, setProfileOpen] = useState(false);
  const [labourRequestsOpen, setLabourRequestsOpen] = useState(false);
  const [labourBookingsOpen, setLabourBookingsOpen] = useState(false);
  const [tractorBookingsOpen, setTractorBookingsOpen] = useState(false);
  const [tractorBookingFocusId, setTractorBookingFocusId] = useState<string | null>(null);
  const [labourGroupOpen, setLabourGroupOpen] = useState(false);
  const [labourHomeScreen, setLabourHomeScreen] = useState<'home' | 'profile'>('home');
  const [tractorDriverInitialScreen, setTractorDriverInitialScreen] = useState<'home' | 'profile'>('home');
  const [tractorOfferFocusKey, setTractorOfferFocusKey] = useState(0);
  const [labourReviewsOpen, setLabourReviewsOpen] = useState(false);
  const [supportScreen, setSupportScreen] = useState<'help' | 'report' | null>(null);
  const [accountSettingsOpen, setAccountSettingsOpen] = useState(false);
  const [tractorFlowOpen, setTractorFlowOpen] = useState(false);
  const [spraySetupOpen, setSpraySetupOpen] = useState(false);
  const [sprayAccountEditOpen, setSprayAccountEditOpen] = useState(false);
  const [sprayFlowSelection, setSprayFlowSelection] = useState<SprayFlowSelection | null>(null);
  const [sprayBookingsOpen, setSprayBookingsOpen] = useState(false);
  const [sprayBookingSelection, setSprayBookingSelection] = useState<{ bucket: SprayBookingBucket; id?: string }>({ bucket: 'upcoming' });
  const [sprayInitialTab, setSprayInitialTab] = useState<SprayOperatorTab>('home');
  const [tractorFlowSelection, setTractorFlowSelection] = useState<TractorFlowSelection | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget>({ userId: null, name: 'Farmhands support', role: 'farmer' });
  const [pendingPushData, setPendingPushData] = useState<Record<string, unknown> | null>(null);
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);
  const [networkStatus, setNetworkStatus] = useState<NetworkStatus>(() => getNetworkStatus());
  const [networkRefreshing, setNetworkRefreshing] = useState(false);
  const [pendingMutationSummary, setPendingMutationSummary] = useState({ pending: 0, failed: 0 });
  const [dataRefreshNonce, setDataRefreshNonce] = useState(0);
  const previousOnlineRef = useRef(networkStatus.isOnline);
  const signOutRef = useRef<((options?: { skipRemote?: boolean; message?: string }) => Promise<void>) | null>(null);
  const { width } = useWindowDimensions();
  const isWide = width >= 800;
  const isNewWorkerSearch = networkTab === 'find' && !profileOpen;
  const isBookingsScreen = networkTab === 'bookings' && !profileOpen;
  const profileRolesKey = profile?.roles.join('|') ?? '';
  const hasMultipleRoles = (profile?.roles.length ?? 0) > 1;
  const selectedRole: ActiveRole | null = activeRole ?? (profile?.roles.length === 1 ? profile.roles[0] : null);
  const isFarmer = selectedRole === 'farmer';
  const isFullScreenFlow = Boolean(ratingTarget) || accountSettingsOpen || isNewWorkerSearch || isBookingsScreen
    || supportScreen !== null
    || ((networkTab === 'alerts' || networkTab === 'workers' || networkTab === 'reviews') && !profileOpen);

  useEffect(() => subscribeNetworkStatus(setNetworkStatus), []);

  useEffect(() => subscribePendingMutations((items) => {
    const scopedItems = items.filter((item: PendingMutation) => (!userId || !item.ownerId || item.ownerId === userId)
      && (item.status === 'pending' || item.status === 'failed'));
    setPendingMutationSummary({
      pending: scopedItems.filter((item) => item.status === 'pending').length,
      failed: scopedItems.filter((item) => item.status === 'failed').length,
    });
  }), [userId]);

  const retryNetworkStatus = useCallback(async () => {
    setNetworkRefreshing(true);
    try {
      const refreshed = await refreshNetworkStatus();
      if (refreshed.isOnline && userId) {
        await flushPendingMutations({ includeFailed: true, ownerId: userId });
        setDataRefreshNonce((nonce) => nonce + 1);
        setProfileLoadAttempt((attempt) => attempt + 1);
      }
    } catch {
      // Keep the offline banner visible when the reachability check itself
      // cannot complete. The next NetInfo event will update the state.
    } finally {
      setNetworkRefreshing(false);
    }
  }, [userId]);

  useEffect(() => {
    const wasOnline = previousOnlineRef.current;
    previousOnlineRef.current = networkStatus.isOnline;
    if (wasOnline || !networkStatus.isOnline || !userId) return;
    void flushPendingMutations({ ownerId: userId }).then(() => {
      setDataRefreshNonce((nonce) => nonce + 1);
      setProfileLoadAttempt((attempt) => attempt + 1);
    }).catch((error: unknown) => {
      if (__DEV__) console.warn('[Farmhands] Pending actions could not be replayed after reconnect.', error);
    });
  }, [networkStatus.isOnline, userId]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && networkStatus.isOnline && userId) {
        void flushPendingMutations({ ownerId: userId }).then(() => {
          setDataRefreshNonce((nonce) => nonce + 1);
        }).catch((error: unknown) => {
          if (__DEV__) console.warn('[Farmhands] Pending actions could not be replayed on app resume.', error);
        });
      }
    });
    return () => subscription.remove();
  }, [networkStatus.isOnline, userId]);

  useEffect(() => {
    if (!userId || !profile) {
      if (!userId) setActiveRole(null);
      return;
    }
    if (profile.roles.length === 1) {
      setActiveRole(profile.roles[0]);
      return;
    }
    if (!activeRole || !profile.roles.includes(activeRole)) setActiveRole(null);
  }, [userId, profile?.id, profileRolesKey]);

  useEffect(() => {
    if (!profile?.tractorOnline || !profile.tractorServiceMode) return;
    let active = true;
    let publishing = false;
    let subscription: Location.LocationSubscription | null = null;
    const publishCurrentLocation = async () => {
      if (!active || publishing || AppState.currentState !== 'active') return;
      publishing = true;
      try {
        const permission = await Location.getForegroundPermissionsAsync();
        if (!permission.granted || !active) return;
        const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (active) {
          await updateTractorLocation(profile.id, position.coords.latitude, position.coords.longitude);
        }
      } catch (locationError: unknown) {
        if (__DEV__) console.warn('[Farmhands] Could not publish the current tractor location.', locationError);
      } finally {
        publishing = false;
      }
    };
    void publishCurrentLocation();
    const refreshInterval = setInterval(() => { void publishCurrentLocation(); }, 30000);
    void Location.watchPositionAsync({
      accuracy: Location.Accuracy.Balanced,
      timeInterval: 10000,
      distanceInterval: 20,
    }, (position) => {
      if (!active || AppState.currentState !== 'active') return;
      void updateTractorLocation(profile.id, position.coords.latitude, position.coords.longitude)
        .catch((locationError: unknown) => {
          if (__DEV__) console.warn('[Farmhands] Could not update tractor location.', locationError);
        });
    }).then((watcher) => {
      if (active) subscription = watcher;
      else watcher.remove();
    }).catch((locationError: unknown) => {
      if (__DEV__) console.warn('[Farmhands] Tractor location tracking could not start.', locationError);
    });
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void publishCurrentLocation();
    });
    return () => {
      active = false;
      clearInterval(refreshInterval);
      appStateSubscription.remove();
      subscription?.remove();
    };
  }, [profile?.id, profile?.tractorOnline, profile?.tractorServiceMode]);

  function navigateNetworkTab(nextTab: NetworkTab, rememberCurrent = true) {
    if (nextTab === networkTab) return;
    if (rememberCurrent) networkHistory.current.push(networkTab);
    setNetworkTab(nextTab);
  }

  function goBackNetworkTab(defaultTab: NetworkTab = 'find') {
    setNetworkTab(networkHistory.current.pop() ?? defaultTab);
  }

  function resetNetworkTab(nextTab: NetworkTab) {
    setInitialBookingFocus(undefined);
    networkHistory.current = [];
    setNetworkTab(nextTab);
  }

  function startSavedWorkerRequest(worker: WorkerProfile) {
    setInitialWorkerToRequest(worker);
    setProfileOpen(false);
    resetNetworkTab('find');
  }

  function openTractorRequests() {
    setWorkerPushFocus(undefined);
    setTractorDriverInitialScreen('home');
    setTractorBookingsOpen(false);
    setLabourRequestsOpen(true);
  }

  function openLabourRequests() {
    setWorkerPushFocus(undefined);
    setLabourBookingsOpen(false);
    setLabourRequestsOpen(true);
    setLabourHomeScreen('home');
  }

  function openLabourBookings() {
    setWorkerPushFocus(undefined);
    setLabourRequestsOpen(false);
    setLabourBookingsOpen(true);
    setLabourHomeScreen('home');
  }

  function closeLabourList() {
    setWorkerPushFocus(undefined);
    setLabourRequestsOpen(false);
    setLabourBookingsOpen(false);
    setLabourHomeScreen('home');
  }

  function openTractorBookings(requestId?: string) {
    setWorkerPushFocus(undefined);
    setTractorBookingFocusId(requestId ?? null);
    setTractorDriverInitialScreen('home');
    setLabourRequestsOpen(false);
    setLabourBookingsOpen(false);
    setTractorBookingsOpen(true);
  }

  function openTractorProfile() {
    setLabourRequestsOpen(false);
    setTractorBookingsOpen(false);
    setTractorDriverInitialScreen('profile');
  }

  function closeTractorList() {
    setWorkerPushFocus(undefined);
    setLabourRequestsOpen(false);
    setTractorBookingsOpen(false);
    setTractorBookingFocusId(null);
    setTractorDriverInitialScreen('home');
  }

  function openFarmerProfile() {
    setSupportScreen(null);
    setRatingTarget(null);
    setTractorFlowOpen(false);
    setAccountSettingsOpen(false);
    resetNetworkTab('find');
    setProfileOpen(true);
  }

  function openRoleChooser() {
    if (!hasMultipleRoles) {
      setReturningToWorkSelection(true);
      return;
    }
    setReturningToWorkSelection(false);
    setActiveRole(null);
    setProfileOpen(false);
    setSupportScreen(null);
    setAccountSettingsOpen(false);
    setTractorFlowOpen(false);
    setTractorFlowSelection(null);
    setLabourRequestsOpen(false);
    setLabourBookingsOpen(false);
    setTractorBookingsOpen(false);
    setLabourGroupOpen(false);
    setLabourReviewsOpen(false);
    setLabourHomeScreen('home');
    setTractorDriverInitialScreen('home');
    resetNetworkTab('find');
  }

  function cancelAdditionalProfileSetup() {
    setReturningToWorkSelection(false);
    // The existing session and role remain active while adding a profile.
    if (selectedRole === 'farmer') setProfileOpen(true);
    else if (selectedRole === 'sprayer') { setSpraySetupOpen(false); setSprayInitialTab('profile'); }
    else if (profile?.tractorServiceMode) setTractorDriverInitialScreen('profile');
    else setLabourHomeScreen('profile');
  }

  function chooseActiveRole(role: ActiveRole) {
    if (!profile?.roles.includes(role)) return;
    setWorkerPushFocus(undefined);
    setActiveRole(role);
    setReturningToWorkSelection(false);
    setProfileOpen(false);
    setSupportScreen(null);
    setAccountSettingsOpen(false);
    setTractorFlowOpen(false);
    setSpraySetupOpen(false);
    setSprayFlowSelection(null);
    setSprayBookingsOpen(false);
    setSprayInitialTab('home');
    setSprayAccountEditOpen(false);
    setTractorFlowSelection(null);
    setLabourRequestsOpen(false);
    setLabourBookingsOpen(false);
    setTractorBookingsOpen(false);
    setLabourGroupOpen(false);
    setLabourReviewsOpen(false);
    setLabourHomeScreen('home');
    setTractorDriverInitialScreen('home');
    resetNetworkTab('find');
  }

  function openReport(target: ReportTarget) {
    setReportTarget(target);
    setSupportScreen('report');
  }

  function closeSupport() {
    setSupportScreen(null);
  }

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      // Onboarding handles back navigation while adding another profile.
      if (returningToWorkSelection) return false;
      if (supportScreen) {
        closeSupport();
        return true;
      }
      if (accountSettingsOpen) {
        setAccountSettingsOpen(false);
        return true;
      }
      if (sprayAccountEditOpen) { setSprayAccountEditOpen(false); setSprayInitialTab('profile'); return true; }
      if (sprayBookingsOpen) { setSprayBookingsOpen(false); return true; }
      if (spraySetupOpen) { setSpraySetupOpen(false); return true; }
      if (tractorFlowOpen) {
        setTractorFlowSelection(null);
        setTractorFlowOpen(false);
        return true;
      }
      if (ratingTarget) {
        setRatingTarget(null);
        return true;
      }
      if (profileOpen) {
        setProfileOpen(false);
        return true;
      }
      if (networkTab !== 'find') {
        goBackNetworkTab();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [accountSettingsOpen, networkTab, profileOpen, ratingTarget, returningToWorkSelection, supportScreen, tractorFlowOpen, sprayBookingsOpen, spraySetupOpen, sprayAccountEditOpen]);

  function openPushDestination(data: Record<string, unknown>, role: ActiveRole) {
    setPushNavigationVersion((version) => version + 1);
    const type = typeof data.type === 'string' ? data.type : '';
    const requestId = typeof data.requestId === 'string' ? data.requestId : '';
    const workerId = typeof data.workerId === 'string' ? data.workerId : '';
    setSupportScreen(null);
    setAccountSettingsOpen(false);
    setRatingTarget(null);
    if (type === 'spray_booking') {
      setProfileOpen(false);
      setSprayFlowSelection(null);
      setSpraySetupOpen(false);
      if (role === 'farmer') { resetNetworkTab('bookings'); setSprayBookingSelection({ bucket: 'upcoming' }); setSprayBookingsOpen(true); }
      else if (role === 'sprayer') setSprayInitialTab('requests');
      return;
    }
    if (role === 'labour') {
      setLabourGroupOpen(false);
      setLabourReviewsOpen(false);
      setLabourHomeScreen('home');
      setTractorDriverInitialScreen('home');
      if (type === 'booking_progress' || type === 'booking_message') {
        if (profile?.tractorServiceMode) openTractorBookings();
        else openLabourBookings();
      } else {
        setTractorBookingsOpen(false);
        setLabourBookingsOpen(false);
        setLabourRequestsOpen(true);
      }
      setWorkerPushFocus(requestId || undefined);
      return;
    }
    setProfileOpen(false);
    setTractorFlowOpen(false);
    if (type === 'review' && requestId && workerId) {
      setRatingTarget({ requestId, workerId });
    } else if (type === 'request_accepted' || type === 'booking_message' || type === 'booking_progress'
      || type === 'request_declined' || type === 'booking_cancelled' || type === 'review') {
      resetNetworkTab('bookings');
      setInitialBookingBucket(type === 'request_declined' || type === 'booking_cancelled' || type === 'review' ? 'past' : 'upcoming');
      if (requestId) setInitialBookingFocus({ requestId, workerId: workerId || undefined });
    } else if (type === 'availability') {
      const from = typeof data.from === 'string' ? data.from : '';
      const to = typeof data.to === 'string' ? data.to : '';
      if (from && to) setInitialWorkerDates({ from, to });
      resetNetworkTab('find');
    } else {
      resetNetworkTab('alerts');
    }
  }

  const routePushNotification = useCallback((data: Record<string, unknown>) => {
    if (!userId || !profile || !profile.onboardingComplete) {
      setPendingPushData(data);
      return;
    }
    setPendingPushData(null);
    if (typeof data.recipientUserId === 'string' && data.recipientUserId !== userId) {
      setRoleSwitchPrompt(null);
      return;
    }
    const type = typeof data.type === 'string' ? data.type : '';
    const target: ActiveRole | null = data.recipientRole === 'farmer' ? 'farmer'
      : data.recipientRole === 'sprayer' ? 'sprayer'
      : data.recipientRole === 'worker' ? 'labour'
      : type === 'request_created' ? 'labour'
      : ['request_accepted', 'request_declined', 'booking_progress', 'review', 'availability'].includes(type) ? 'farmer'
      : selectedRole;
    if (!target || !profile.roles.includes(target)) {
      setRoleSwitchPrompt(null);
      return;
    }
    if (selectedRole !== target) {
      setRoleSwitchPrompt({ role: target, data });
      return;
    }
    setRoleSwitchPrompt(null);
    openPushDestination(data, target);
  }, [profile, selectedRole, userId]);

  const pushHandlerRef = useRef(routePushNotification);
  pushHandlerRef.current = routePushNotification;

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const handled = new Set<string>();
    const handleResponse = (response: Notifications.NotificationResponse) => {
      const key = response.notification.request.identifier + ':' + response.actionIdentifier;
      if (handled.has(key)) return;
      handled.add(key);
      const data = response.notification.request.content.data;
      if (data && typeof data === 'object') pushHandlerRef.current(data as Record<string, unknown>);
      void Notifications.clearLastNotificationResponseAsync().catch(() => {});
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(handleResponse);
    void Notifications.getLastNotificationResponseAsync().then((response) => {
      if (response) handleResponse(response);
    }).catch((error: unknown) => {
      if (__DEV__) console.warn('[Farmhands] Push response is unavailable.', error);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (pendingPushData && userId && profile?.onboardingComplete) routePushNotification(pendingPushData);
  }, [pendingPushData, profile, routePushNotification, userId]);

  useEffect(() => {
    let active = true;
    setFarmerAlertSeenAt(null);
    setFarmerAlertReadError('');
    if (!userId || !isFarmer) return () => { active = false; };

    AsyncStorage.getItem(`${FARMER_ALERTS_SEEN_KEY}.${userId}`)
      .then((savedTimestamp) => {
        const timestamp = savedTimestamp === null ? 0 : Number(savedTimestamp);
        if (!Number.isFinite(timestamp) || timestamp < 0) {
          throw new Error('Saved alert read state is invalid.');
        }
        if (active) setFarmerAlertSeenAt({ userId, timestamp });
      })
      .catch((readError) => {
        if (active) {
          setFarmerAlertReadError(readError instanceof Error
            ? `Could not load alert read state: ${readError.message}`
            : 'Could not load alert read state.');
          setFarmerAlertSeenAt({ userId, timestamp: 0 });
        }
      });

    return () => { active = false; };
  }, [userId, isFarmer]);

  useEffect(() => {
    if (!userId || !isFarmer) {
      setFarmerAlertCount(0);
      setFarmerAlertError('');
      return;
    }
    if (!farmerAlertSeenAt || farmerAlertSeenAt.userId !== userId) {
      setFarmerAlertCount(0);
      return;
    }
    let active = true;
    let refreshing = false;
    const refreshFarmerAlerts = async () => {
      if (!active || refreshing || AppState.currentState !== 'active') return;
      refreshing = true;
      try {
        const alerts = await fetchFarmerAlerts(userId);
        if (active) {
          const unreadCount = alerts.filter((alert) => Date.parse(alert.createdAt) > farmerAlertSeenAt.timestamp).length;
          setLatestFarmerAlert(alerts.find((alert) => Date.parse(alert.createdAt) > farmerAlertSeenAt.timestamp) ?? null);
          setFarmerAlertCount(networkTab === 'alerts' ? 0 : unreadCount);
          setFarmerAlertError('');
        }
      } catch (alertError) {
        if (active) setFarmerAlertError(alertError instanceof Error
          ? `Could not check alerts: ${alertError.message}`
          : 'Could not check alerts.');
      } finally {
        refreshing = false;
      }
    };
    void refreshFarmerAlerts();
    const interval = setInterval(() => { void refreshFarmerAlerts(); }, 30000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshFarmerAlerts();
    });
    return () => {
      active = false;
      clearInterval(interval);
      subscription.remove();
    };
  }, [userId, isFarmer, networkTab, farmerAlertSeenAt]);

  useEffect(() => {
    // Expo push tokens are not supported by this app's web build. Native APKs
    // still register normally; web stays quiet until VAPID web push is added.
    if (Platform.OS === 'web' || !userId || !Device.isDevice) return;

    let active = true;
    let token: string | null = null;
    let registering = false;
    const register = async () => {
      if (!active || registering) return;
      registering = true;
      try {
        const savedPreferences = await AsyncStorage.getItem(`${NOTIFICATION_PREFERENCE_PREFIX}${userId}`);
        if (savedPreferences) {
          try {
            const preferences = JSON.parse(savedPreferences) as { requestNotifications?: boolean; availabilityNotifications?: boolean };
            if (preferences.requestNotifications === false && preferences.availabilityNotifications === false) return;
          } catch {
            // Ignore corrupt local preferences and continue registering normally.
          }
        }
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('default', {
            name: 'Default',
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#1B52BC',
          });
          await Notifications.setNotificationChannelAsync('tractor-offers', {
            name: 'Tractor offers',
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 500, 250, 500, 250, 750],
            lightColor: '#1B52BC',
            sound: 'default',
          });
        }

        let permission = await Notifications.getPermissionsAsync();
        if (permission.status !== 'granted') {
          permission = await Notifications.requestPermissionsAsync();
        }
        if (permission.status !== 'granted') return;

        const projectId = Constants.easConfig?.projectId ?? Constants.expoConfig?.extra?.eas?.projectId;
        if (!projectId) throw new Error('Expo project ID is missing from the app configuration.');

        const pushToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
        if (!active) return;
        token = pushToken;
        await registerExpoPushToken(userId, pushToken);
      } catch (error: unknown) {
        if (active) console.error('[Farmhands] Could not register push notifications.', error);
      } finally {
        registering = false;
      }
    };

    void register();
    const appStateSubscription = AppState.addEventListener('change', (state) => {
      // A user may grant notification permission from phone settings while the
      // app is backgrounded. Retry when it becomes active again.
      if (state === 'active') void register();
    });

    return () => {
      active = false;
      appStateSubscription.remove();
      const registeredToken = token;
      if (registeredToken) {
        void unregisterExpoPushToken(userId, registeredToken)
          .catch((error: unknown) => console.error('[Farmhands] Could not unregister push notifications.', error));
      }
    };
  }, [userId]);

  const markFarmerAlertsSeen = useCallback(async (alerts: FarmerAlert[]) => {
    if (!userId || !alerts.length) return;
    const timestamps = alerts.map((alert) => Date.parse(alert.createdAt));
    if (timestamps.some((timestamp) => !Number.isFinite(timestamp))) {
      throw new Error('An alert has an invalid creation date.');
    }
    const latestTimestamp = Math.max(...timestamps);
    const previousTimestamp = farmerAlertSeenAt?.userId === userId ? farmerAlertSeenAt.timestamp : 0;
    const timestamp = Math.max(previousTimestamp, latestTimestamp);
    await AsyncStorage.setItem(`${FARMER_ALERTS_SEEN_KEY}.${userId}`, String(timestamp));
    if (timestamp > previousTimestamp) setFarmerAlertSeenAt({ userId, timestamp });
    setFarmerAlertCount(0);
    setFarmerAlertReadError('');
  }, [farmerAlertSeenAt, userId]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(SESSION_STORAGE_KEY)
      .then(async (savedSession) => {
        if (!savedSession) return;
        const session = JSON.parse(savedSession) as Partial<StoredSession>;
        if (typeof session.userId !== 'string' || typeof session.phone !== 'string' || typeof session.token !== 'string' || typeof session.expiresAt !== 'number') {
          await AsyncStorage.removeItem(SESSION_STORAGE_KEY);
          return;
        }
        if (session.expiresAt <= Date.now()) {
          await AsyncStorage.removeItem(SESSION_STORAGE_KEY);
          return;
        }
        if (active) {
          setApiAuthToken(session.token);
          setProfileLoading(true);
          setUserId(session.userId);
          setUserPhone(session.phone);
          setPhone(session.phone);
        }
      })
      .catch(() => {
        if (active) setAuthError('Could not restore your saved sign-in. Please sign in again.');
      })
      .finally(() => {
        if (active) setAuthReady(true);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!userId) {
      setProfile(null);
    setSprayAccountEditOpen(false);
      setProfileError('');
      setProfileLoading(false);
      return;
    }
    let active = true;
    setProfileLoading(true);
    setProfileError('');
    fetchProfile(userId)
      .then((userProfile) => { if (active) setProfile(userProfile); })
      .catch(async (error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && ['offline', 'timeout', 'server'].includes(error.kind)) {
          setProfileError(userFacingError(error, 'Could not load your profile. Please try again.'));
          return;
        }
        if (error instanceof ApiError && error.kind === 'unauthorized') {
          // The shared HTTP layer already cleared the session and redirected
          // the app state. Do not overwrite its clearer session-expired copy.
          return;
        }
        // A saved session is only useful when its profile can be restored. If
        // the profile is gone (or the saved session belongs to another local
        // database), do not strand the user on a profile-error screen. Clear
        // the session and let the normal signed-out screen render.
        try {
          await AsyncStorage.removeItem(SESSION_STORAGE_KEY);
        } catch (storageError) {
          if (__DEV__) console.warn('[Farmhands] Could not clear the saved sign-in.', storageError);
        }
        if (!active) return;
        setOtp('');
        setOtpRequested(false);
        setUserId(null);
        setUserPhone(null);
        setProfile(null);
        setProfileError('');
        setAuthError(error instanceof Error && error.message === 'User profile not found'
          ? 'Your saved sign-in is no longer available. Please sign in again.'
          : 'Your saved sign-in could not be restored. Please sign in again.');
      })
      .finally(() => { if (active) setProfileLoading(false); });
    return () => { active = false; };
  }, [userId, profileLoadAttempt]);

  async function requestOtp() {
    const normalizedPhone = normalizePhoneInput(phone);
    if (!/^[6-9]\d{9}$/.test(normalizedPhone)) {
      setAuthError('Enter a valid 10-digit mobile number.');
      return;
    }
    setAuthError('');
    setAuthLoading(true);
    try {
      const response = await fetchWithTimeout(`${API_URL}/auth/request-otp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: normalizedPhone }) }, AUTH_REQUEST_TIMEOUT_MS);
      if (!response.ok) throw new Error(`OTP request failed with status ${response.status}`);
      setOtpRequested(true);
      if (__DEV__) {
        // Development has no SMS provider yet. Keep this branch compile-time
        // limited to development so a generated code is never exposed in a
        // production build.
        setOtp(generateDevelopmentOtp());
      } else {
        setOtp('');
      }
    } catch (error: unknown) {
      setAuthError(authConnectionError(error, 'send'));
    } finally {
      setAuthLoading(false);
    }
  }

  async function verifyOtp() {
    if (otp.length !== 6) {
      setAuthError('Enter all six digits to continue.');
      return;
    }
    setAuthError('');
    setAuthLoading(true);
    try {
      const normalizedPhone = normalizePhoneInput(phone);
      const response = await fetchWithTimeout(`${API_URL}/auth/verify-otp`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone: normalizedPhone, otp: otp.trim() }) }, AUTH_REQUEST_TIMEOUT_MS);
      if (!response.ok) throw new Error(`OTP verification failed with status ${response.status}`);
      const result = await response.json() as { user?: { id?: string; phone?: string } };
      if (!result.user?.id) throw new Error('The server did not return a user profile.');
      const token = (result as { token?: unknown }).token;
      if (typeof token !== 'string' || !token) throw new Error('The server did not return a sign-in session.');
      const verifiedPhone = result.user.phone ?? phone.trim();
      const session: StoredSession = {
        userId: result.user.id,
        phone: verifiedPhone,
        token,
        expiresAt: Date.now() + SESSION_DURATION_MS,
      };
      await AsyncStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
      setApiAuthToken(token);
      setProfileLoading(true);
      setUserId(result.user.id);
      setUserPhone(verifiedPhone);
    } catch (error: unknown) {
      setAuthError(authConnectionError(error, 'verify'));
    } finally {
      setAuthLoading(false);
    }
  }

  async function signOut(options: { skipRemote?: boolean; message?: string } = {}) {
    if (!options.skipRemote && profile?.roles.includes('sprayer')) {
      try {
        const sprayer = await fetchSprayOperatorProfile();
        if (sprayer?.available) {
          await saveSprayOperatorProfile({
            serviceRadiusKm: sprayer.serviceRadiusKm,
            ratePerAcre: sprayer.ratePerAcre, equipment: sprayer.equipment, available: false,
            ...(sprayer.serviceRates ? { serviceRates: sprayer.serviceRates } : {}),
          }, createIdempotencyKey('spray.logout'));
        }
      } catch (error: unknown) {
        if (__DEV__) console.warn('[Farmhands] Could not mark spray operator offline during sign out.', error);
      }
    }
    // Do not leave a tractor advertised as online after an explicit logout.
    // The location freshness window is only a crash/network safety net.
    if (!options.skipRemote && profile?.tractorOnline) {
      try {
        const savedProfile = await updateProfile(profile.id, { tractorOnline: false });
        setProfile(savedProfile);
      } catch (error: unknown) {
        if (__DEV__) console.warn('[Farmhands] Could not mark tractor offline during sign out.', error);
      }
    }
    if (!options.skipRemote && userId) {
      try {
        await revokeSession();
      } catch (error: unknown) {
        if (__DEV__) console.warn('[Farmhands] Could not revoke the server session.', error);
      }
    }
    await AsyncStorage.removeItem(SESSION_STORAGE_KEY);
    clearApiAuthToken();
    setUserId(null);
    setActiveRole(null);
    setReturningToWorkSelection(false);
    setUserPhone(null);
    setPhone('');
    setOtp('');
    setOtpRequested(false);
    setProfile(null);
    setPendingPushData(null);
    setRoleSwitchPrompt(null);
    setWorkerPushFocus(undefined);
    setProfileError('');
    setAuthError(options.message ?? '');
    setProfileOpen(false);
    setSpraySetupOpen(false);
    setSprayFlowSelection(null);
    setSprayBookingsOpen(false);
    setSprayInitialTab('home');
    resetNetworkTab('find');
    setInitialWorkerDates(null);
    setInitialWorkerToRequest(null);
    setLabourRequestsOpen(false);
    setLabourBookingsOpen(false);
    setTractorBookingsOpen(false);
    setTractorDriverInitialScreen('home');
    setLabourGroupOpen(false);
    setLabourHomeScreen('home');
    setLabourReviewsOpen(false);
  }

  signOutRef.current = signOut;

  useEffect(() => {
    setUnauthorizedHandler(() => {
      if (!userId) return;
      void signOutRef.current?.({
        skipRemote: true,
        message: 'Your sign-in session expired. Please sign in again.',
      });
    });
    return () => setUnauthorizedHandler(null);
  }, [userId]);

  if (fontError) throw fontError;
  if (!fontsLoaded) return <FullScreenLoader
    title="Preparing Farmhands…"
    subtitle="Getting your app ready."
    statusLabel="Farmhands is getting things ready"
  />;

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar style="dark" backgroundColor={colors.surface} translucent={false} />
      <NetworkStatusBanner
        status={networkStatus}
        onRetry={() => { void retryNetworkStatus(); }}
        refreshing={networkRefreshing}
        pendingCount={pendingMutationSummary.pending}
        failedCount={pendingMutationSummary.failed}
      />
      <LinearGradient
        {...screenBackgroundGradient}
        style={[StyleSheet.absoluteFill, { pointerEvents: 'none' }]}
      />
      {!authReady ? <FullScreenLoader
        title="Restoring your sign-in…"
        subtitle="Checking for your saved account."
        statusLabel="Farmhands is getting things ready"
      /> : !userPhone ? <ScrollView style={authStyles.authScroll} contentContainerStyle={authStyles.authScreen} keyboardShouldPersistTaps="handled">
        <View style={authStyles.authHeader}><BrandLogo /></View>
                <LinearGradient colors={[colors.primaryDark, colors.primary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={authStyles.authCopy}>
          <View style={[authStyles.heroArt, { pointerEvents: 'none' }]}><Icon name="sunny" size={17} color="#FDE68A" /><Icon name="leaf" size={32} color="#D1FAE5" /></View>
                    <View style={authStyles.authEyebrow}><Icon name="leaf-outline" size={17} color="#D1FAE5" /><Text style={authStyles.authEyebrowText}>FARMHANDS  ·  SIGN IN</Text></View>
          <Text style={authStyles.authHeading}>{otpRequested ? <>Enter the <Text style={authStyles.authAccent}>code</Text></> : <>Enter your <Text style={authStyles.authAccent}>mobile number</Text></>}</Text>
          {otpRequested
            ? <Text style={authStyles.authSubheading}>Sent to +91 {phone} · <Text style={authStyles.authLink} onPress={() => { setOtpRequested(false); setOtp(''); }}>Change</Text></Text>
            : <Text style={authStyles.authSubheading}>Use your mobile number to sign in.</Text>}
        </LinearGradient>
        <View style={authStyles.authForm}>
          <Text style={authStyles.formLabel}>{otpRequested ? 'VERIFICATION CODE' : 'MOBILE NUMBER'}</Text>
                    {!otpRequested ? <View style={authStyles.phoneInputRow}>
            <Text style={authStyles.countryCode}>+91</Text>
            <AppTextInput testID="auth-phone" style={authStyles.phoneInput} value={phone} onChangeText={(value) => { setPhone(normalizePhoneInput(value)); setAuthError(''); }} keyboardType="number-pad" maxLength={10} placeholder="10-digit mobile number" placeholderTextColor="#64748B" accessibilityLabel="10-digit mobile number" />
          </View> : <>
            <View style={authStyles.otpRow}>{Array.from({ length: 6 }, (_, index) => <AppTextInput key={index} testID={`auth-otp-${index + 1}`} ref={(ref) => { otpRefs.current[index] = ref; }} style={[authStyles.otpCell, !!otp[index] && authStyles.otpCellFilled, !!authError && authStyles.otpCellError]} value={otp[index] ?? ''} onChangeText={(value) => { const digit = value.replace(/\D/g, '').slice(-1); const nextOtp = otp.split(''); nextOtp[index] = digit; setOtp(nextOtp.join('').slice(0, 6)); setAuthError(''); if (digit && index < 5) otpRefs.current[index + 1]?.focus(); }} onKeyPress={({ nativeEvent }) => { if (nativeEvent.key === 'Backspace' && !otp[index] && index > 0) otpRefs.current[index - 1]?.focus(); }} keyboardType="number-pad" maxLength={1} autoFocus={index === 0} accessibilityLabel={`Code digit ${index + 1}`} />)}</View>
            <Pressable style={authStyles.resendRow} onPress={requestOtp} accessibilityRole="button"><Text style={authStyles.authLink}>Resend code</Text></Pressable>
          </>}
        </View>
        {!!authError && <Text style={authStyles.authError} accessibilityRole="alert">{authError}</Text>}
        <View style={authStyles.privacy}>
          <Icon name={otpRequested ? 'shield-checkmark-outline' : 'information-circle-outline'} size={20} color={colors.primary} />
          <Text style={authStyles.privacyCopy}>{otpRequested ? 'Development sign-in accepts any six-digit code.' : 'Find farm workers and drivers in one place. SMS verification is not enabled yet.'}</Text>
        </View>
        <View style={authStyles.authFooter}>
          <Pressable testID="auth-submit" style={[authStyles.publishButton, authLoading && authStyles.disabled]} onPress={otpRequested ? verifyOtp : requestOtp} disabled={authLoading} accessibilityRole="button">
            {authLoading && <ActivityIndicator color="#FFFFFF" />}
            <Text style={authStyles.publishText}>{authLoading ? 'Please wait…' : authError ? 'Try again' : otpRequested ? 'Verify' : 'Continue'}</Text>
          </Pressable>
        </View>
      </ScrollView> : profileLoading ? <FullScreenLoader
        title="Loading your profile…"
        subtitle="Getting your Farmhands account ready."
        statusLabel="Farmhands is getting things ready"
        slowTitle="Waking up the server, one moment…"
        slowSubtitle="The first connection can take up to a minute."
      /> : profileError ? <View style={authStyles.restoringSession}><Text style={styles.authError}>{profileError}</Text><Pressable style={authStyles.publishButton} onPress={() => setProfileLoadAttempt((attempt) => attempt + 1)} accessibilityRole="button"><Text style={authStyles.publishText}>Retry</Text></Pressable><Pressable style={authStyles.publishButton} onPress={() => { void signOut(); }} accessibilityRole="button"><Text style={authStyles.publishText}>Sign in again</Text></Pressable></View> : spraySetupOpen && profile && userId ? <SprayOperatorSetup
        accountLocation={profile.homeAddress}
        onBack={() => setSpraySetupOpen(false)}
        onComplete={() => { setSpraySetupOpen(false); setActiveRole('sprayer'); }}
      /> : profile && (returningToWorkSelection || (!profileOpen && (profile.roles.length === 0 || (profile.roles.includes('farmer') && !profile.onboardingComplete)))) && userId ? <OnboardingScreen
        key={`onboarding-${userId}`}
        userId={userId}
        profile={profile}
        onStartSprayer={(nextProfile) => {
          setProfile(nextProfile);
          setActiveRole('sprayer');
          setReturningToWorkSelection(false);
          setProfileOpen(false);
          setSpraySetupOpen(true);
        }}
        onProfileChange={(nextProfile) => {
          setProfile(nextProfile);
          setReturningToWorkSelection(false);
          setProfileOpen(false);
          setSupportScreen(null);
          setAccountSettingsOpen(false);
          setTractorFlowOpen(false);
          setTractorFlowSelection(null);
          setLabourRequestsOpen(false);
          setLabourBookingsOpen(false);
          setTractorBookingsOpen(false);
          setLabourGroupOpen(false);
          setLabourReviewsOpen(false);
          setLabourHomeScreen('home');
          setTractorDriverInitialScreen('home');
          // Tractor onboarding belongs to the worker-side experience. When
          // an existing farmer adds it, do not keep the old farmer tab (often
          // Updates) selected after the save completes.
          setActiveRole(nextProfile.tractorServiceMode
            ? 'labour'
            : nextProfile.roles.length === 1 ? nextProfile.roles[0] : null);
          resetNetworkTab('find');
        }}
        initialStep={returningToWorkSelection ? 'role' : undefined}
        onBack={returningToWorkSelection ? cancelAdditionalProfileSetup : () => { void signOut(); }}
        backLabel={returningToWorkSelection ? 'Back to profile' : 'Back to sign in'}
      /> : profile && profile.onboardingComplete && hasMultipleRoles && !activeRole && userId ? <RoleChooserScreen
        key={`role-chooser-${userId}`}
        roles={profile.roles}
        onChoose={chooseActiveRole}
        onAdd={profile.roles.length < 3 ? () => { setActiveRole(profile.roles[0]); setReturningToWorkSelection(true); } : undefined}
        onSignOut={() => { void signOut(); }}
      /> : accountSettingsOpen && userId ? <AccountSettingsScreen userId={userId} onBack={() => setAccountSettingsOpen(false)} onDeleted={signOut}             /> : selectedRole === 'sprayer' && userId ? supportScreen === 'help' ? <HelpSupportScreen userId={userId} onBack={closeSupport} /> : sprayAccountEditOpen ? <ProfileScreen
        userId={userId}
        phone={userPhone ?? ''}
        editOnly
        onBack={() => { setSprayAccountEditOpen(false); setSprayInitialTab('profile'); }}
        onProfileChange={setProfile}
        onSignOut={signOut}
      /> : <SprayOperatorHome
        key={`spray-home-${userId}-${pushNavigationVersion}`}
        initialTab={sprayInitialTab}
        accountProfile={profile}
        onEditAccount={() => { setSprayInitialTab('profile'); setSprayAccountEditOpen(true); }}
        onOpenHelpSupport={() => { setSprayInitialTab('profile'); setSupportScreen('help'); }}
        onOpenAccountSettings={() => { setSprayInitialTab('profile'); setAccountSettingsOpen(true); }}
        onSwitchRole={hasMultipleRoles ? openRoleChooser : undefined}
        onAddProfile={(profile?.roles.length ?? 0) < 3 ? () => { setSprayInitialTab('profile'); setReturningToWorkSelection(true); } : undefined}
        onSignOut={() => { void signOut(); }}
      /> : selectedRole === 'labour' && profile?.tractorServiceMode ? supportScreen === 'help' && userId ? <HelpSupportScreen userId={userId} onBack={closeSupport} /> : supportScreen === 'report' && userId ? <ReportBlockScreen reporterId={userId} target={reportTarget} onBack={closeSupport} /> : tractorBookingsOpen && userId ? <LabourRequestsScreen
        key={`tractor-bookings-${userId}-${dataRefreshNonce}-${pushNavigationVersion}`}
        workerId={userId}
        initialRequestId={tractorBookingFocusId ?? workerPushFocus}
        bookingsMode
        tractorMode
        showBookingTabs
        onBackToHome={closeTractorList}
        onOpenBookings={openTractorBookings}
        onOpenRequests={openTractorRequests}
        onOpenProfile={openTractorProfile}
        onReportUser={(target) => openReport(target)}
      /> : labourRequestsOpen && userId ? <LabourRequestsScreen
        key={`tractor-requests-${userId}-${dataRefreshNonce}-${pushNavigationVersion}`}
        workerId={userId}
        initialRequestId={workerPushFocus}
        tractorMode
        showBookingTabs
        onBackToHome={closeTractorList}
        onOpenBookings={openTractorBookings}
        onOpenRequests={openTractorRequests}
        onOpenProfile={openTractorProfile}
        onReportUser={(target) => openReport(target)}
      /> : <TractorDriverHomeScreen
        key={`tractor-home-${userId}-${tractorOfferFocusKey}-${dataRefreshNonce}`}
        profile={profile}
        initialScreen={tractorDriverInitialScreen}
        onProfileChange={setProfile}
        onOpenBookings={openTractorBookings}
        onOpenRequests={openTractorRequests}
        onOpenHelpSupport={() => setSupportScreen('help')}
        onSwitchRole={openRoleChooser}
        onSignOut={() => { void signOut(); }}
      /> : selectedRole === 'labour' && userId ? supportScreen === 'help' ? <HelpSupportScreen userId={userId} onBack={closeSupport} /> : supportScreen === 'report' ? <ReportBlockScreen reporterId={userId} target={reportTarget} onBack={closeSupport} /> : labourGroupOpen ? <MakeGroupScreen
        key={`group-${userId}-${dataRefreshNonce}`}
        leaderId={userId}
        leaderName={`${profile!.firstName} ${profile!.lastName}`.trim()}
        leaderArea={profile!.labourArea || profile!.homeAddress}
        onBack={() => {
          setLabourGroupOpen(false);
          setLabourHomeScreen('home');
        }}
      /> : labourReviewsOpen ? <ReviewsScreen
        key={`labour-reviews-${userId}-${dataRefreshNonce}`}
        userId={userId}
        role="labour"
        onBack={() => setLabourReviewsOpen(false)}
      /> : labourBookingsOpen ? <LabourRequestsScreen
        key={`bookings-${userId}-${dataRefreshNonce}-${pushNavigationVersion}`}
        workerId={userId}
        initialRequestId={workerPushFocus}
        bookingsMode
        showBookingTabs
        onBackToHome={closeLabourList}
        onOpenBookings={openLabourBookings}
        onOpenRequests={openLabourRequests}
        onOpenProfile={() => { closeLabourList(); setLabourHomeScreen('profile'); }}
        onReportUser={(target) => openReport(target)}
      /> : labourRequestsOpen ? <LabourRequestsScreen
        key={`requests-${userId}-${dataRefreshNonce}-${pushNavigationVersion}`}
        workerId={userId}
        initialRequestId={workerPushFocus}
        showBookingTabs
        onBackToHome={closeLabourList}
        onOpenBookings={openLabourBookings}
        onOpenRequests={openLabourRequests}
        onOpenProfile={() => { closeLabourList(); setLabourHomeScreen('profile'); }}
        onReportUser={(target) => openReport(target)}
      /> : <LabourExperienceScreen
        key={`${userId}-${labourHomeScreen}-${dataRefreshNonce}`}
        userId={userId}
        profile={profile!}
        initialScreen={labourHomeScreen}
        onBack={openRoleChooser}
        onProfileChange={setProfile}
        onOpenRequests={openLabourRequests}
        onOpenBookings={openLabourBookings}
        onOpenGroup={() => setLabourGroupOpen(true)}
        onOpenReviews={() => { setLabourHomeScreen('profile'); setLabourReviewsOpen(true); }}
        onOpenHelpSupport={() => setSupportScreen('help')}
        onOpenReportSupport={() => openReport({ userId: null, name: 'Farmhands support', role: 'labour' })}
        onOpenAccountSettings={() => setAccountSettingsOpen(true)}
        onSwitchRole={openRoleChooser}
        onSignOut={signOut}
      /> : <View style={[styles.shell, isWide && styles.shellWide]}>
        {!isFullScreenFlow && !profileOpen && <View style={styles.header}>
          <Pressable
            style={styles.brandRow}
            onPress={() => {
              setProfileOpen(false);
              resetNetworkTab('find');
            }}
            accessibilityRole="button"
            accessibilityLabel="Go to local network"
          >
            <BrandLogo />
          </Pressable>
          <Pressable style={styles.profileButton} accessibilityLabel="Open profile" onPress={openFarmerProfile}>
            {profile?.profileImageUrl
              ? <Image source={{ uri: profile.profileImageUrl }} style={styles.profileImage} />
              : <Text style={styles.profileInitial}>{profile?.firstName?.charAt(0).toUpperCase() || 'R'}</Text>}
          </Pressable>
        </View>}

        {supportScreen === 'help' && userId && <HelpSupportScreen userId={userId} onBack={closeSupport} />}
        {supportScreen === 'report' && userId && <ReportBlockScreen reporterId={userId} target={reportTarget} onBack={closeSupport} />}
        {supportScreen === null && accountSettingsOpen && userId && <AccountSettingsScreen userId={userId} onBack={() => setAccountSettingsOpen(false)} onDeleted={signOut} />}
        {supportScreen === null && sprayBookingsOpen && userId ? <SprayBookings
          initialBucket={sprayBookingSelection.bucket}
          initialBookingId={sprayBookingSelection.id}
          onBack={() => setSprayBookingsOpen(false)}
          onOpenFind={() => { setSprayBookingsOpen(false); setSprayFlowSelection({}); }}
        /> : supportScreen === null && sprayFlowSelection && userId ? <SprayFarmerFlow
          initialSelection={sprayFlowSelection}
          homeLocation={{ address: profile?.homeAddress ?? '', latitude: profile?.homeLatitude ?? null, longitude: profile?.homeLongitude ?? null }}
          onExit={() => setSprayFlowSelection(null)}
          onBooked={() => setDataRefreshNonce((nonce) => nonce + 1)}
        /> : supportScreen === null && tractorFlowOpen && userId ? <TractorJobFlowScreen
          farmerId={userId}
          farms={profile?.farms ?? []}
          onFarmsChange={(farms) => setProfile((current) => current ? { ...current, farms } : current)}
          homeLocation={{ address: profile?.homeAddress ?? '', latitude: profile?.homeLatitude ?? null, longitude: profile?.homeLongitude ?? null }}
          initialWorkerId={tractorFlowSelection?.initialWorkerId ?? null}
          initialWorkerName={tractorFlowSelection?.initialWorkerName}
          initialScheduledDate={tractorFlowSelection?.scheduledDate ?? null}
          initialScheduledTime={tractorFlowSelection?.scheduledTime}
          initialTractorMode={tractorFlowSelection?.tractorMode ?? 'with_tractor'}
          initialDurationHours={tractorFlowSelection?.durationHours}
          initialFarmId={tractorFlowSelection?.farmId}
          initialSearchLocation={tractorFlowSelection?.location}
          onBack={() => { setTractorFlowSelection(null); setTractorFlowOpen(false); }}
          onOpenBookings={() => { setTractorFlowSelection(null); setTractorFlowOpen(false); setInitialBookingBucket('pending'); resetNetworkTab('bookings'); }}
        /> : supportScreen === null && ratingTarget && userId ? <RateWorkerFlowScreen
          requestId={ratingTarget.requestId}
          workerId={ratingTarget.workerId}
          farmerId={userId}
          onBack={() => setRatingTarget(null)}
          onSubmitted={() => setRatingTarget(null)}
        /> : supportScreen === null && profileOpen && userId ? <View style={{ flex: 1 }}><ProfileScreen
          key={`farmer-profile-${userId}-${dataRefreshNonce}`}
          userId={userId}
          phone={userPhone ?? ''}
          onBack={() => setProfileOpen(false)}
          onProfileChange={setProfile}
          onSignOut={signOut}
          onOpenBookings={() => {
            setInitialBookingBucket('upcoming');
            setProfileOpen(false);
            navigateNetworkTab('bookings');
          }}
          onOpenSavedWorkers={() => {
            setProfileOpen(false);
            navigateNetworkTab('workers');
          }}
          onOpenReviews={() => {
            setProfileOpen(false);
            navigateNetworkTab('reviews');
          }}
          onOpenHelpSupport={() => setSupportScreen('help')}
          onOpenReportSupport={() => openReport({ userId: null, name: 'Farmhands support', role: 'farmer' })}
          onOpenAccountSettings={() => setAccountSettingsOpen(true)}
          onSwitchRole={openRoleChooser}
        />
          <View style={roleNavigationStyles.tabBar} accessibilityRole="tablist">
            <RoleTabButton label="Find" icon="search-outline" selected={false} onPress={() => { setProfileOpen(false); resetNetworkTab('find'); }} />
            <RoleTabButton label="Bookings" icon="reader-outline" selected={false} onPress={() => { setProfileOpen(false); setInitialBookingBucket('upcoming'); navigateNetworkTab('bookings'); }} />
            <RoleTabButton label="Updates" icon="notifications-outline" selected={false} badgeCount={farmerAlertCount} onPress={() => { setProfileOpen(false); navigateNetworkTab('alerts'); }} />
            <RoleTabButton label="Profile" icon="person-outline" selected onPress={() => undefined} />
          </View>
        </View> : supportScreen === null && !accountSettingsOpen ? <>
          {networkTab === 'find' && <FindWorkersScreen
            key={`find-${userId}-${dataRefreshNonce}`}
            farmerId={userId ?? ''}
            farms={profile?.farms ?? []}
            homeLocation={{
              address: profile?.homeAddress ?? '',
              latitude: profile?.homeLatitude ?? null,
              longitude: profile?.homeLongitude ?? null,
            }}
            onFarmsChange={(farms: FarmLocation[]) => setProfile((current) => current ? { ...current, farms } : current)}
            alertCount={farmerAlertCount}
            alertCountError={farmerAlertError || farmerAlertReadError}
            onOpenProfile={openFarmerProfile}
            onOpenBookings={(bucket = 'upcoming') => {
              setInitialBookingBucket(bucket);
              navigateNetworkTab('bookings');
            }}
            onOpenAlerts={() => navigateNetworkTab('alerts')}
            onOpenSprayFlow={setSprayFlowSelection}
            onOpenTractorFlow={(selection) => {
              setTractorFlowSelection(selection);
              setTractorFlowOpen(true);
            }}
            latestAlert={latestFarmerAlert}
            initialSearchDates={initialWorkerDates}
            initialWorkerToRequest={initialWorkerToRequest}
            onInitialWorkerRequestConsumed={() => setInitialWorkerToRequest(null)}
          />}
          {networkTab === 'bookings' && userId && <BookingsScreen
            key={`farmer-bookings-${userId}-${dataRefreshNonce}-${pushNavigationVersion}`}
            farmerId={userId}
            alertCount={farmerAlertCount}
            alertCountError={farmerAlertError || farmerAlertReadError}
            initialBucket={initialBookingBucket}
            initialFocus={initialBookingFocus}
            onFindWorkers={() => resetNetworkTab('find')}
            onBack={() => goBackNetworkTab()}
            onOpenAlerts={() => navigateNetworkTab('alerts')}
            onOpenProfile={openFarmerProfile}
            onReportUser={(target) => openReport(target)}
            onOpenSprayBookings={(bucket = 'upcoming', id) => { setSprayBookingSelection({ bucket, id }); setSprayBookingsOpen(true); }}
          />}
          {networkTab === 'alerts' && userId && <AlertsScreen
            key={`farmer-alerts-${userId}-${dataRefreshNonce}`}
            farmerId={userId}
            onAlertsViewed={markFarmerAlertsSeen}
            onBack={() => goBackNetworkTab()}
            onFindWorkers={(alert) => {
              if (alert?.from && alert.to) setInitialWorkerDates({ from: alert.from, to: alert.to });
              resetNetworkTab('find');
            }}
            onOpenBookings={(bucket = 'upcoming') => {
              setInitialBookingBucket(bucket);
              navigateNetworkTab('bookings');
            }}
            onRateWorker={(alert) => {
              if (!alert.requestId || !alert.workerId) {
                setInitialBookingBucket('past');
                navigateNetworkTab('bookings');
                return;
              }
              setRatingTarget({ requestId: alert.requestId, workerId: alert.workerId });
            }}
            onOpenProfile={openFarmerProfile}
          />}
          {networkTab === 'workers' && userId && <MyWorkersScreen
            key={`saved-workers-${userId}-${dataRefreshNonce}`}
            farmerId={userId}
            onBack={() => goBackNetworkTab()}
            onStartRequest={startSavedWorkerRequest}
          />}
          {networkTab === 'reviews' && userId && <ReviewsScreen
            key={`farmer-reviews-${userId}-${dataRefreshNonce}`}
            userId={userId}
            role="farmer"
            onBack={() => goBackNetworkTab()}
          />}
        </> : null}
      </View>}
      {authReady && userPhone && userId && profile?.onboardingComplete && selectedRole === 'labour' && profile.tractorServiceMode
        && !returningToWorkSelection && <TractorOfferPrompt key={userId} workerId={userId} onResponded={() => setDataRefreshNonce((value) => value + 1)} />}
      <AppDialog
        visible={Boolean(roleSwitchPrompt)}
        title={roleSwitchPrompt?.role === 'farmer' ? 'Switch to Farmer?' : profile?.tractorServiceMode ? 'Switch to Tractor Driver?' : 'Switch to Farm Worker?'}
        message="This update belongs to your other profile. Switch to it to review the details."
        confirmLabel="Switch & review"
        cancelLabel="Later"
        onCancel={() => setRoleSwitchPrompt(null)}
        onConfirm={() => {
          if (!roleSwitchPrompt) return;
          const { role, data } = roleSwitchPrompt;
          setRoleSwitchPrompt(null);
          chooseActiveRole(role);
          openPushDestination(data, role);
        }}
      />
    </SafeAreaView>
  );
}

const authStyles = StyleSheet.create({
  authEyebrow: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 7, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: radii.pill, paddingHorizontal: 12, paddingVertical: 7, marginBottom: 40 },
  heroArt: { position: 'absolute', top: 20, right: 20, width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(255,255,255,0.14)', flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  authEyebrowText: { color: '#E0F2FE', fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  formLabel: { color: colors.muted, fontSize: 11, fontWeight: '800', letterSpacing: 0.7, marginBottom: 10 },
  authScroll: { flex: 1, backgroundColor: 'transparent' },
  restoringSession: { flex: 1, backgroundColor: 'transparent', alignItems: 'center', justifyContent: 'center', gap: 10 },
  restoringText: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  authScreen: { width: '100%', maxWidth: 560, alignSelf: 'center', flexGrow: 1, paddingHorizontal: spacing.xl, paddingTop: 24, paddingBottom: spacing.xl },
  authHeader: { minHeight: 48, justifyContent: 'center', marginBottom: 28 },
  authCopy: { marginBottom: 24, borderRadius: radii.xl, padding: 22, borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)', overflow: 'hidden', ...shadows.card },
  authHeading: { color: '#FFFFFF', fontSize: 34, lineHeight: 42, fontWeight: '800', letterSpacing: -0.8 },
  authAccent: { color: '#FFFFFF' },
  authSubheading: { color: '#DBEAFE', fontSize: 16, lineHeight: 23, marginTop: 7 },
  authLink: { color: '#FFFFFF', fontWeight: '700', textDecorationLine: 'underline' },
  authForm: { backgroundColor: colors.surface, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, padding: spacing.lg, ...shadows.card },
  phoneInputRow: { minHeight: 56, backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 15, marginBottom: 16, ...shadows.card },
  countryCode: { color: colors.text, fontSize: 16, fontWeight: '700', paddingRight: 13, borderRightWidth: 1, borderRightColor: colors.border },
  phoneInput: { flex: 1, height: 54, paddingHorizontal: 13, color: colors.text, fontSize: 16, fontWeight: '600' },
  otpRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 7, marginTop: 2 },
  otpCell: { flex: 1, minWidth: 0, height: 56, textAlign: 'center', color: colors.text, fontSize: 22, fontWeight: '800', backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, ...shadows.card },
  otpCellFilled: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  otpCellError: { borderColor: colors.danger },
  resendRow: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingVertical: 8 },
  privacy: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: radii.md, backgroundColor: colors.primarySoft, marginTop: 16 },
  privacyCopy: { flex: 1, color: colors.text, fontSize: 13, lineHeight: 20 },
  authError: { color: colors.danger, fontSize: 14, lineHeight: 20, marginTop: 8 },
  authFooter: { marginTop: 'auto', paddingTop: 24 },
  publishButton: { minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: colors.primary, borderRadius: radii.xl, paddingHorizontal: 18, ...shadows.card },
  publishText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  disabled: { opacity: 0.65 },
});

const styles = StyleSheet.create({
  fontLoading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background },
  authError: { color: colors.danger, fontSize: 13, lineHeight: 18, textAlign: 'center', marginTop: 14 },
  safe: { flex: 1, backgroundColor: 'transparent' },
  shell: { flex: 1, backgroundColor: 'transparent' },
  shellWide: { maxWidth: 920, alignSelf: 'center', width: '100%' },
  header: { minHeight: 78, paddingHorizontal: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface },
  brandRow: { flexDirection: 'row', alignItems: 'center' },
  profileButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  profileImage: { width: 44, height: 44 },
  profileInitial: { color: colors.primaryDark, fontSize: 16, fontWeight: '800' },
  content: { paddingHorizontal: 24, paddingTop: 34, paddingBottom: 38 },
  greeting: { marginBottom: 24 },
  eyebrow: { color: colors.primary, fontSize: 12, letterSpacing: 1.5, fontWeight: '800', marginBottom: 8 },
  heading: { color: colors.text, fontSize: 32, lineHeight: 38, fontWeight: '800', letterSpacing: -0.8 },
  subheading: { color: colors.muted, fontSize: 15, lineHeight: 22, marginTop: 8, maxWidth: 560 },
  primaryCta: { backgroundColor: colors.primary, borderRadius: radii.xl, padding: spacing.xl, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.xxxl, ...shadows.card },
  ctaLabel: { color: '#FFFFFF', fontSize: 19, fontWeight: '800' },
  ctaSub: { color: colors.primarySoft, fontSize: 13, marginTop: 5 },
  ctaIcon: { width: 48, height: 48, borderRadius: radii.pill, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 14, marginTop: 4 },
  sectionTitle: { color: colors.text, fontSize: 19, fontWeight: '800' },
  sectionMeta: { color: colors.muted, fontSize: 13, marginTop: 4 },
  link: { color: colors.primary, fontWeight: '700', fontSize: 14, paddingBottom: 2 },
  requestCard: { backgroundColor: colors.surface, borderRadius: radii.xl, padding: spacing.lg, marginBottom: spacing.md, borderWidth: 1, borderColor: colors.border, ...shadows.card },
  requestTop: { flexDirection: 'row', alignItems: 'center' },
  cropMark: { width: 44, height: 44, borderRadius: radii.pill, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center', marginRight: spacing.md },
  requestTitle: { flex: 1 },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  cardMeta: { color: colors.muted, fontSize: 13, marginTop: 4 },
  openBadge: { backgroundColor: colors.successSoft, borderRadius: radii.sm, paddingVertical: 5, paddingHorizontal: 8 },
  openText: { color: colors.success, fontSize: 10, letterSpacing: 0.4, fontWeight: '800' },
  requestDetails: { flexDirection: 'row', gap: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, marginTop: 15, paddingTop: spacing.md, alignItems: 'center' },
  detail: { color: colors.muted, fontSize: 12 },
  detailStrong: { color: colors.text, fontSize: 12, fontWeight: '800', marginLeft: 'auto' },
  interest: { color: colors.primary, fontSize: 12, marginTop: spacing.md, fontWeight: '700' },
  groupScroll: { gap: 12, paddingBottom: 4 },
  groupCard: { backgroundColor: colors.surface, borderRadius: radii.xl, padding: spacing.lg, marginBottom: spacing.md, borderWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'flex-start', ...shadows.card },
  groupCardCompact: { width: 310, marginBottom: 0 },
  groupAvatar: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  groupBody: { flex: 1 },
  groupNameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  availabilityDot: { width: 8, height: 8, borderRadius: 4 },
  skills: { color: colors.primary, fontSize: 12, marginTop: 7 },
  availability: { color: colors.success, fontSize: 12, fontWeight: '700', marginTop: 8 },
  unavailable: { color: colors.muted },
  chevron: { padding: 4 },
  formCard: { backgroundColor: colors.surface, borderRadius: radii.xl, padding: spacing.xl, borderWidth: 1, borderColor: colors.border, ...shadows.card },
  formLabel: { color: colors.muted, fontSize: 13, fontWeight: '800', marginBottom: spacing.sm, marginTop: 6 },
  input: { minHeight: 54, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, paddingHorizontal: spacing.lg, color: colors.text, fontSize: 16, backgroundColor: colors.surface, marginBottom: spacing.md },
  formRow: { flexDirection: 'row', gap: 12 },
  formHalf: { flex: 1 },
  inputButton: { minHeight: 54, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, paddingHorizontal: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: spacing.lg, backgroundColor: colors.surface },
  inputButtonText: { flex: 1, color: colors.muted, fontSize: 15 },
  selectedDate: { color: colors.text, fontWeight: '700' },
  datePickerBackdrop: { flex: 1, backgroundColor: 'rgba(17, 26, 46, 0.38)', justifyContent: 'flex-end' },
  datePickerSheet: { backgroundColor: colors.surface, paddingHorizontal: spacing.xl, paddingTop: spacing.lg, paddingBottom: spacing.xxl, borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl },
  datePickerHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  datePickerAction: { color: colors.muted, fontSize: 15, fontWeight: '700' },
  datePickerActionText: { color: colors.primary },
  publishButton: { backgroundColor: colors.primary, minHeight: 58, borderRadius: radii.pill, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 4, ...shadows.card },
  publishText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' },
  formHint: { color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 13 },
  filterRow: { minHeight: 54, borderTopWidth: 1, borderBottomWidth: 1, borderColor: colors.border, flexDirection: 'row', alignItems: 'center', marginBottom: spacing.lg },
  checkbox: { width: 22, height: 22, borderRadius: radii.sm, borderWidth: 1.5, borderColor: colors.muted, alignItems: 'center', justifyContent: 'center', marginRight: spacing.sm },
  checkboxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  filterText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  filterCount: { color: colors.muted, fontSize: 13, marginLeft: 'auto' },
  tabBar: { minHeight: 78, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, flexDirection: 'row', justifyContent: 'space-around', paddingTop: spacing.sm },
  tab: { alignItems: 'center', minWidth: 78 },
  tabLabel: { color: colors.muted, fontSize: 12, fontWeight: '700', marginTop: 5 },
  tabLabelActive: { color: colors.primary }
});
