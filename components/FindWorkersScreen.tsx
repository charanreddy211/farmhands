import { serviceAvailabilityStyles } from './servicePresentation';
import { serviceResultStyles } from './servicePresentation';
import { useEffect, useMemo, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ActivityIndicator, Animated, AppState, Easing, Modal, Platform, Pressable as NativePressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import Text from './AppText';
import RoleTabButton, { roleNavigationStyles } from './RoleTabButton';
import AppTextInput from './AppTextInput';
import FullScreenLoader from './FullScreenLoader';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import PlaceAutocompleteField from './PlaceAutocompleteField';
import { FarmLocation, hasFarmPin, updateProfile } from '../api/profile';
import WorkRequestForm from './WorkRequestForm';
import TractorAvailabilityPicker from './TractorAvailabilityPicker';
import SprayOperatorList from './SprayOperatorList';
import type { SprayFlowSelection } from './SprayFarmerFlow';
import { autocompletePlaces, fetchPlaceDetails, PlaceDetails } from '../api/places';
import { fetchWorkers, saveWorkerSearchAlert, FarmerAlert, WorkerProfile, WorkerSearchParams, WorkerSearchResponse } from '../api/workers';
import { tractorBookingConfig } from '../api/tractor-booking-config';
import { formatTractorDuration } from '../api/tractor-duration';
import { appHeaderButton, colors, shadows } from '../theme';
import { MotionPressable, PrimaryButton as SharedPrimaryButton } from './ui';
import { RequestErrorState } from './RequestState';

const Pressable = MotionPressable;

type Props = {
  farmerId: string;
  farms: FarmLocation[];
  homeLocation: { address: string; latitude: number | null; longitude: number | null };
  onFarmsChange: (farms: FarmLocation[]) => void;
  alertCount: number;
  alertCountError: string;
  onOpenProfile: () => void;
  onOpenBookings: (bucket?: 'upcoming' | 'pending' | 'past') => void;
  onOpenAlerts: () => void;
  onOpenSprayFlow: (selection: SprayFlowSelection) => void;
  onOpenTractorFlow: (selection: {
    initialWorkerId?: string;
    initialWorkerName?: string;
    scheduledDate: string;
    scheduledTime?: string;
    tractorMode: 'with_tractor' | 'driver_only';
    durationHours: number;
    farmId: string | null;
    location: { address: string; latitude: number; longitude: number; areaName?: string } | null;
  }) => void;
  latestAlert?: FarmerAlert | null;
  initialSearchDates?: { from: string; to: string } | null;
  initialWorkerToRequest?: WorkerProfile | null;
  onInitialWorkerRequestConsumed?: () => void;
};

const DISTANCE_RANGES = [3, 5, 7, 10, 15, 20] as const;
const QUICK_DISTANCE_RANGES = [3, 5] as const;
const DEFAULT_DISTANCE = 10;
const DISTANCE_PREFERENCE_KEY = 'farmhands.worker-distance';
const SERVICE_TAB_PREFERENCE_KEY = 'farmhands.find-service-tab.v1';
const SPRAY_FARM_PREFERENCE_KEY = 'farmhands.spray-farm.v1';
type SearchServiceType = 'labour' | 'tractor' | 'spray';

type LocatedFarm = FarmLocation & { latitude: number; longitude: number };

function Icon({ name, size = 20, color = colors.text }: { name: keyof typeof Ionicons.glyphMap; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} />;
}

function dateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function farmToday(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function canSearchSameDay(now: Date): boolean {
  const hour = Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(now));
  return hour < 7;
}

function normalizeAddress(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ');
}

function dateFromKey(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day);
}

function dateLabel(value: string, includeYear = false): string {
  return dateFromKey(value).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    ...(includeYear ? { year: 'numeric' } : {}),
  });
}

function displaySlotTime(value: string): string {
  const [hour, minute] = value.split(':').map(Number);
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour < 12 ? 'am' : 'pm'}`;
}

function suggestedDuration(worker: WorkerProfile): number {
  const interval = worker.availableIntervals?.[0];
  const minutes = interval ? Math.floor((Date.parse(interval.endAt) - Date.parse(interval.startAt)) / 60000) : 60;
  return Math.max(1, Math.min(60, Number.isFinite(minutes) ? minutes : 60)) / 60;
}

function dateChipLabel(value: string, relativeTo?: string): string {
  if (value === relativeTo) return 'Today';
  if (relativeTo && dateFromKey(value).getTime() === dateFromKey(relativeTo).getTime() + 86400000) return 'Tomorrow';
  return dateFromKey(value).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric' });
}

function rangeLabel(from: string, to: string): string {
  return from === to ? dateLabel(from) : `${dateLabel(from)} – ${dateLabel(to)}`;
}

function initials(name: string): string {
  return name.trim().charAt(0).toUpperCase() || '?';
}

function daysBetween(from: string, to: string): number {
  return Math.round((dateFromKey(to).getTime() - dateFromKey(from).getTime()) / 86400000) + 1;
}

function workerSearchCacheKey(params: WorkerSearchParams): string {
  return `farmhands.worker-search.${params.farmerId ?? 'anonymous'}`;
}

function makeSearchParams(input: {
  from: string;
  to: string;
  location: { latitude: number; longitude: number } | null;
  distance: number | null;
  rating: number | null;
  skill: string | null;
  query: string;
  farmerId: string;
  workedWithMe: boolean;
  serviceType: 'labour' | 'tractor';
  tractorMode: 'with_tractor' | 'driver_only' | 'all';
  tractorDurationHours: number;
}): WorkerSearchParams {
  return {
    from: input.from,
    to: input.to,
    ...(input.location ? { latitude: input.location.latitude, longitude: input.location.longitude } : {}),
    maxDistanceKm: input.distance,
    minRating: input.rating,
    skill: input.skill,
    query: input.query,
    farmerId: input.farmerId,
    workedWithMe: input.workedWithMe,
    serviceType: input.serviceType,
    ...(input.serviceType === 'tractor' ? { tractorMode: input.tractorMode } : {}),
    ...(input.serviceType === 'tractor' && input.tractorDurationHours > 0 ? { durationHours: input.tractorDurationHours } : {}),
  };
}

export default function FindWorkersScreen({
  farmerId,
  farms,
  homeLocation,
  onFarmsChange,
  alertCount,
  alertCountError,
  onOpenProfile,
  onOpenBookings,
  onOpenAlerts,
  onOpenSprayFlow,
  onOpenTractorFlow,
  latestAlert,
  initialSearchDates,
  initialWorkerToRequest,
  onInitialWorkerRequestConsumed,
}: Props) {
  const { width, fontScale } = useWindowDimensions();
  const calendarList = width < 380 || fontScale > 1.2;
  const compactRadius = width >= 360 && fontScale <= 1.2;
  const stackServiceTabs = width < 340 || fontScale > 1.3;
  const showServiceIcons = width >= 400 && fontScale <= 1.2;
  const [serviceType, setServiceType] = useState<SearchServiceType>('labour');
  const [serviceTabLoadedFor, setServiceTabLoadedFor] = useState<string | null>(null);
  const [serviceTabWarning, setServiceTabWarning] = useState('');
  const serviceTabWrites = useRef<Promise<void>>(Promise.resolve());
  const requestedLabourFor = useRef<string | null>(null);
  const restoredSprayFarmFor = useRef<string | null>(null);
  const sprayFarmWrites = useRef<Promise<void>>(Promise.resolve());
  const [sprayFarmWarning, setSprayFarmWarning] = useState('');
  const [clockTick, setClockTick] = useState(() => Date.now());
  useEffect(() => {
    const interval = setInterval(() => setClockTick(Date.now()), 60_000);
    return () => clearInterval(interval);
  }, []);
  const now = new Date(clockTick);
  const today = farmToday(now);
  // Tractor availability is a live signal, so farmers may search Today at any
  // time. The 7 a.m. same-day cutoff applies to labour availability only.
  const sameDaySearchAvailable = serviceType !== 'labour' || canSearchSameDay(now);
  const tomorrowDate = dateFromKey(today);
  tomorrowDate.setDate(tomorrowDate.getDate() + 1);
  const tomorrow = dateKey(tomorrowDate);
  const defaultDate = initialSearchDates?.from ?? (sameDaySearchAvailable ? today : tomorrow);
  const homeLocationCoordinates = typeof homeLocation.latitude === 'number' && typeof homeLocation.longitude === 'number'
    ? { latitude: homeLocation.latitude, longitude: homeLocation.longitude }
    : null;
  const initialLocation = homeLocationCoordinates;
  const [from, setFrom] = useState(defaultDate);
  const [to, setTo] = useState(initialSearchDates?.to ?? defaultDate);
  const isCustomDateRange = !(from === today && to === today) && !(from === tomorrow && to === tomorrow);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const date = dateFromKey(defaultDate);
    return new Date(date.getFullYear(), date.getMonth(), 1);
  });
  const [pickingDates, setPickingDates] = useState(false);
  const [selectingEndDate, setSelectingEndDate] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [slotWorker, setSlotWorker] = useState<WorkerProfile | null>(null);
  const [moreDistancesOpen, setMoreDistancesOpen] = useState(false);
  const [distance, setDistance] = useState<typeof DISTANCE_RANGES[number]>(DEFAULT_DISTANCE);
  const [distanceReady, setDistanceReady] = useState(false);
  const [rating, setRating] = useState<number | null>(null);
  const [skill, setSkill] = useState<string | null>(null);
  const [workedWithMe, setWorkedWithMe] = useState(false);
  const [query, setQuery] = useState('');
  const [sprayQuery, setSprayQuery] = useState('');
  const [sprayRating, setSprayRating] = useState<number | null>(null);
  const [location, setLocation] = useState<{ latitude: number; longitude: number } | null>(() => initialLocation);
  const [originLabel, setOriginLabel] = useState(homeLocation.address || '');
  const [originAreaName, setOriginAreaName] = useState<string | undefined>(undefined);
  const [originFarmId, setOriginFarmId] = useState<string | null>(null);
  const [originQuery, setOriginQuery] = useState('');
  const [originPickerOpen, setOriginPickerOpen] = useState(false);
  const [originError, setOriginError] = useState('');
  const [locationResolving, setLocationResolving] = useState(() => !initialLocation && !!homeLocation.address.trim());
  const [locationError, setLocationError] = useState('');
  const [distanceStorageWarning, setDistanceStorageWarning] = useState('');
  const [result, setResult] = useState<WorkerSearchResponse | null>(null);
  const resultRef = useRef<WorkerSearchResponse | null>(null);
  useEffect(() => { resultRef.current = result; }, [result]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [slowNetwork, setSlowNetwork] = useState(false);
  const [slowWarningDismissed, setSlowWarningDismissed] = useState(false);
  const [error, setError] = useState('');
  const [offlineResults, setOfflineResults] = useState(false);
  const [cacheWarning, setCacheWarning] = useState('');
  const [retryAttempt, setRetryAttempt] = useState(0);
  const [selectedWorkersById, setSelectedWorkersById] = useState<Record<string, WorkerProfile>>({});
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [tractorMode, setTractorMode] = useState<'with_tractor' | 'driver_only' | 'all'>('with_tractor');
  const [tractorDurationHours, setTractorDurationHours] = useState<number>(0);
  const [workRequestOpen, setWorkRequestOpen] = useState(false);
  const [savingAlert, setSavingAlert] = useState(false);
  const [alertSaved, setAlertSaved] = useState(false);
  const [alertError, setAlertError] = useState('');

  useEffect(() => {
    let active = true;
    setServiceTabLoadedFor(null);
    AsyncStorage.getItem(`${SERVICE_TAB_PREFERENCE_KEY}.${farmerId}`)
      .then((saved) => {
        if (!active) return;
        const restored = requestedLabourFor.current === farmerId ? 'labour'
          : saved === 'tractor' || saved === 'spray' ? saved : 'labour';
        setServiceType(restored);
        if (restored !== 'labour' && !initialSearchDates) {
          setFrom(today);
          setTo(today);
        }
      })
      .catch(() => { if (active) setServiceType('labour'); })
      .finally(() => { if (active) setServiceTabLoadedFor(farmerId); });
    return () => { active = false; };
    // Restore once per account. Date changes must not reset the selected tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [farmerId]);

  useEffect(() => {
    if (!initialWorkerToRequest) return;
    requestedLabourFor.current = farmerId;
    setServiceType('labour');
    setSelectedWorkersById((current) => ({ ...(serviceType === 'labour' ? current : {}), [initialWorkerToRequest.id]: initialWorkerToRequest }));
    setSelectedWorkerId(null);
    onInitialWorkerRequestConsumed?.();
    // An explicit worker request takes precedence over the restored service tab.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialWorkerToRequest, onInitialWorkerRequestConsumed, farmerId]);

  useEffect(() => {
    if (serviceType !== 'spray' || locationResolving || restoredSprayFarmFor.current === farmerId) return;
    let active = true;
    AsyncStorage.getItem(`${SPRAY_FARM_PREFERENCE_KEY}.${farmerId}`).then((id) => {
      if (!active || restoredSprayFarmFor.current === farmerId) return;
      restoredSprayFarmFor.current = farmerId;
      const farm = farms.find((item) => item.id === id && hasFarmPin(item));
      if (farm && typeof farm.latitude === 'number' && typeof farm.longitude === 'number') {
        setLocation({ latitude: farm.latitude, longitude: farm.longitude });
        setOriginLabel(farm.address);
        setOriginAreaName(farm.areaName ?? undefined);
        setOriginFarmId(farm.id);
        setOriginQuery(farm.address);
      }
    }).catch(() => {
      if (active) {
        restoredSprayFarmFor.current = farmerId;
        setSprayFarmWarning('Could not restore your saved spraying farm on this device.');
      }
    });
    return () => { active = false; };
  }, [serviceType, farmerId, farms, locationResolving]);

  function rememberSprayFarm(id: string | null) {
    restoredSprayFarmFor.current = farmerId;
    const key = `${SPRAY_FARM_PREFERENCE_KEY}.${farmerId}`;
    sprayFarmWrites.current = sprayFarmWrites.current.catch(() => undefined).then(() =>
      id ? AsyncStorage.setItem(key, id) : AsyncStorage.removeItem(key));
    void sprayFarmWrites.current.then(() => setSprayFarmWarning('')).catch(() => {
      setSprayFarmWarning('Could not save your spraying farm preference on this device.');
    });
  }

  function chooseSprayFarm(farm: LocatedFarm) {
    setLocation({ latitude: farm.latitude, longitude: farm.longitude });
    setOriginLabel(farm.address);
    setOriginAreaName(farm.areaName ?? undefined);
    setOriginFarmId(farm.id);
    setOriginQuery(farm.address);
    setOriginPickerOpen(false);
    setOriginError('');
    rememberSprayFarm(farm.id);
  }

  useEffect(() => {
    if (serviceType === 'labour' && !sameDaySearchAvailable && from <= today && to >= today) {
      setFrom(tomorrow);
      setTo(tomorrow);
      const nextDate = dateFromKey(tomorrow);
      setCalendarMonth(new Date(nextDate.getFullYear(), nextDate.getMonth(), 1));
    }
  }, [from, sameDaySearchAvailable, serviceType, to, today, tomorrow]);

  useEffect(() => {
    if (initialLocation || !homeLocation.address.trim()) return;
    let active = true;
    const controller = new AbortController();
    const cacheKey = `farmhands.profile-location.${farmerId}`;
    setLocationResolving(true);
    setLocationError('');

    async function resolveProfileLocation() {
      const cachedValue = await AsyncStorage.getItem(cacheKey);
      if (cachedValue) {
        const cached = JSON.parse(cachedValue) as {
          address?: string;
          latitude?: number;
          longitude?: number;
        };
        if (cached.address === homeLocation.address
          && typeof cached.latitude === 'number'
          && typeof cached.longitude === 'number'
          && Number.isFinite(cached.latitude)
          && Number.isFinite(cached.longitude)
          && Math.abs(cached.latitude) <= 90
          && Math.abs(cached.longitude) <= 180) {
          if (active) {
            setLocation({ latitude: cached.latitude, longitude: cached.longitude });
            setOriginLabel(homeLocation.address);
            setOriginAreaName(undefined);
            setOriginQuery(homeLocation.address);
          }
          return;
        }
      }

      const addressKey = normalizeAddress(homeLocation.address);
      if (!addressKey) {
        throw new Error('The saved profile location does not contain a searchable address.');
      }
      const predictions = await autocompletePlaces(homeLocation.address, controller.signal);
      const prediction = predictions.find((item) => normalizeAddress(item.text) === addressKey)
        ?? predictions.find((item) => normalizeAddress(item.text).includes(addressKey));
      if (!prediction) {
        throw new Error('Could not resolve the saved profile location. Select the location once to continue.');
      }

      const place = await fetchPlaceDetails(prediction.placeId);
      if (!Number.isFinite(place.latitude) || Math.abs(place.latitude) > 90
        || !Number.isFinite(place.longitude) || Math.abs(place.longitude) > 180) {
        throw new Error('The saved profile location did not return valid coordinates.');
      }
      const coordinates = { latitude: place.latitude, longitude: place.longitude };
      if (active) {
        setLocation(coordinates);
        setOriginLabel(homeLocation.address);
        setOriginAreaName(place.area);
        setOriginQuery(homeLocation.address);
      }
      const warnings: string[] = [];
      try {
        await AsyncStorage.setItem(cacheKey, JSON.stringify({
          address: homeLocation.address,
          ...coordinates,
        }));
      } catch (storageError) {
        warnings.push(storageError instanceof Error
          ? `The location was found, but could not be saved on this phone: ${storageError.message}`
          : 'The location was found, but could not be saved on this phone.');
      }
      try {
        await updateProfile(farmerId, {
          homeLatitude: place.latitude,
          homeLongitude: place.longitude,
        });
      } catch (syncError) {
        warnings.push(syncError instanceof Error
          ? `The coordinates could not be synced to your profile: ${syncError.message}`
          : 'The coordinates could not be synced to your profile.');
      }

      if (active) setLocationError(warnings.join(' '));
    }

    void resolveProfileLocation()
      .catch((resolveError: unknown) => {
        if (active) setLocationError(resolveError instanceof Error
          ? resolveError.message
          : 'Could not resolve the saved profile location.');
      })
      .finally(() => {
        if (active) setLocationResolving(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [farmerId, homeLocation.address, initialLocation]);

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(`${DISTANCE_PREFERENCE_KEY}.${farmerId}`)
      .then((saved) => {
        if (saved === null) return;
        const preferred = DISTANCE_RANGES.find((range) => range === Number(saved));
        if (preferred === undefined) {
          throw new Error('Saved distance range is invalid.');
        }
        if (active) setDistance(preferred);
      })
      .catch((storageError) => {
        if (active) setDistanceStorageWarning(storageError instanceof Error
          ? `Could not load your saved distance range: ${storageError.message}`
          : 'Could not load your saved distance range.');
      })
      .finally(() => { if (active) setDistanceReady(true); });
    return () => { active = false; };
  }, [farmerId]);

  const searchParams = useMemo(() => makeSearchParams({
    from, to, location, distance, rating, skill, query, farmerId, workedWithMe,
    serviceType: serviceType === 'spray' ? 'labour' : serviceType, tractorMode, tractorDurationHours,
  }), [from, to, location, distance, rating, skill, query, farmerId, workedWithMe, serviceType, tractorMode, tractorDurationHours]);

  useEffect(() => {
    let active = true;
    let slowTimer: ReturnType<typeof setTimeout> | null = null;
    const controller = new AbortController();
    if (serviceType === 'spray' || serviceTabLoadedFor !== farmerId || !distanceReady || !location) {
      setLoading(false);
      setSlowNetwork(false);
      setResult(null);
      setError('');
      return () => { active = false; };
    }
    setLoading(true);
    setSlowNetwork(false);
    setSlowWarningDismissed(false);
    setError('');
    setOfflineResults(false);
    setCacheWarning('');
    setAlertSaved(false);
    const timer = setTimeout(() => {
      slowTimer = setTimeout(() => {
        if (active) setSlowNetwork(true);
      }, 10000);
      fetchWorkers(searchParams, controller.signal)
        .then(async (response) => {
          if (slowTimer) clearTimeout(slowTimer);
          if (active) setResult(response);
          try {
            await AsyncStorage.setItem(workerSearchCacheKey(searchParams), JSON.stringify({ params: searchParams, result: response }));
          } catch (cacheError) {
            if (active) setCacheWarning(cacheError instanceof Error
              ? `Search loaded, but offline results could not be saved: ${cacheError.message}`
              : 'Search loaded, but offline results could not be saved.');
          }
        })
        .catch(async (loadError) => {
          if (!active) return;
          try {
            const cached = await AsyncStorage.getItem(workerSearchCacheKey(searchParams));
            if (cached) {
              const saved = JSON.parse(cached) as { params?: WorkerSearchParams; result?: WorkerSearchResponse };
              if (JSON.stringify(saved.params) === JSON.stringify(searchParams)
                && Array.isArray(saved.result?.workers) && typeof saved.result.availableCount === 'number') {
                if (!active) return;
                setResult(saved.result);
                setOfflineResults(true);
                return;
              }
            }
          } catch (cacheError) {
            if (active) setError(cacheError instanceof Error
              ? `Could not read saved worker results: ${cacheError.message}`
              : 'Could not read saved worker results.');
            return;
          }
          if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load worker profiles.');
        })
        .finally(() => {
          if (slowTimer) clearTimeout(slowTimer);
          if (active) {
            setLoading(false);
            setSlowNetwork(false);
          }
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
      if (slowTimer) clearTimeout(slowTimer);
      controller.abort();
    };
  }, [searchParams, retryAttempt, distanceReady, location, serviceTabLoadedFor, farmerId, serviceType]);

  useEffect(() => {
    if (serviceType !== 'tractor' || !location || !distanceReady || serviceTabLoadedFor !== farmerId) return;
    let active = true;
    let refreshing = false;
    const controller = new AbortController();
    const refreshAvailability = async () => {
      if (!active || refreshing || AppState.currentState !== 'active') return;
      refreshing = true;
      try {
        const previous = resultRef.current;
        const pageCount = Math.max(1, previous?.page ?? 1);
        const pages = await Promise.all(Array.from({ length: pageCount }, (_, index) =>
          fetchWorkers({ ...searchParams, page: index + 1, ...(previous ? { pageSize: previous.pageSize } : {}) }, controller.signal)
        ));
        if (!active) return;
        const lastPage = pages[pages.length - 1];
        const workers = [...new Map(pages.flatMap((page) => page.workers).map((worker) => [worker.id, worker])).values()];
        setResult((current) => (current?.page ?? 1) > pageCount ? current : { ...lastPage, workers });
        setOfflineResults(false);
      } catch {
        // Keep the last result visible during a temporary network interruption.
      } finally {
        refreshing = false;
      }
    };
    const interval = setInterval(() => { void refreshAvailability(); }, 30000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshAvailability();
    });
    return () => { active = false; controller.abort(); clearInterval(interval); subscription.remove(); };
  }, [serviceType, searchParams, location, distanceReady, serviceTabLoadedFor, farmerId]);

  async function loadMoreWorkers() {
    if (!result?.hasMore || loadingMore || loading || offlineResults) return;
    setLoadingMore(true);
    try {
      const nextPage = await fetchWorkers({
        ...searchParams,
        page: result.nextPage ?? result.page + 1,
        pageSize: result.pageSize,
      });
      setResult((current) => current
        ? { ...nextPage, workers: [...current.workers, ...nextPage.workers] }
        : nextPage);
    } catch (loadMoreError) {
      setError(loadMoreError instanceof Error ? loadMoreError.message : 'Could not load more worker profiles.');
    } finally {
      setLoadingMore(false);
    }
  }

  const calendarDays = useMemo(() => {
    const first = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1);
    const count = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0).getDate();
    const mondayOffset = (first.getDay() + 6) % 7;
    return [
      ...Array.from({ length: mondayOffset }, () => null),
      ...Array.from({ length: count }, (_, index) => new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), index + 1)),
    ];
  }, [calendarMonth]);

  // The API filters confirmed bookings and active invitations. Local sent
  // history can outlive a decline or cancellation and must not hide workers.
  const visibleWorkers = useMemo(
    () => result?.workers.filter((worker) => worker.id !== farmerId) ?? [],
    [farmerId, result],
  );
  const selectedWorker = visibleWorkers.find((worker) => worker.id === selectedWorkerId) ?? null;
  const selectedWorkerIds = Object.keys(selectedWorkersById);
  const selectedPeopleCount = Object.values(selectedWorkersById)
    .reduce((total, worker) => total + (worker.groupSize ?? 1), 0);
  const availableWorkers = visibleWorkers.filter((worker) => worker.available);
  const allAvailableWorkersSelected = availableWorkers.length > 0
    && availableWorkers.every((worker) => Boolean(selectedWorkersById[worker.id]));
  const isRangeAvailable = availableWorkers.length > 0;
  const availabilityByDate = useMemo(() => {
    if (result?.availabilityByDate) {
      return new Map(result.availabilityByDate.map((availability) => [availability.date, availability]));
    }
    const derived = new Map<string, { date: string; workerCount: number; peopleCount: number }>();
    for (const worker of visibleWorkers) {
      for (const date of worker.availableDates) {
        const availability = derived.get(date) ?? { date, workerCount: 0, peopleCount: 0 };
        availability.workerCount += 1;
        availability.peopleCount += worker.groupSize ?? 1;
        derived.set(date, availability);
      }
    }
    return derived;
  }, [result, visibleWorkers]);
  const availablePeopleCount = result?.availablePeopleCount ?? 0;
  const countForRange = (range: typeof DISTANCE_RANGES[number]) => result?.rangeCounts?.[range] ?? 0;
  const selectedRangeCount = countForRange(distance);
  const widerRange = DISTANCE_RANGES.find((range) => range > distance && countForRange(range) > selectedRangeCount);

  useEffect(() => {
    if (!result) return;
    const visibleWorkers = new Map(result.workers.map((worker) => [worker.id, worker]));
    const bookedWorkerIds = new Set(result.bookedWorkerIds);
    setSelectedWorkersById((current) => Object.fromEntries(
      Object.entries(current)
        .filter(([id]) => !bookedWorkerIds.has(id) && (!visibleWorkers.has(id) || visibleWorkers.get(id)?.available))
        .map(([id, worker]) => [id, visibleWorkers.get(id) ?? worker]),
    ));
  }, [result]);

  function toggleWorker(worker: WorkerProfile) {
    if (!worker.available || offlineResults || loading) return;
    setSelectedWorkersById((current) => {
      if (current[worker.id]) {
        const next = { ...current };
        delete next[worker.id];
        return next;
      }
      if (serviceType === 'tractor') return { [worker.id]: worker };
      return { ...current, [worker.id]: worker };
    });
  }

  function chooseServiceType(nextServiceType: SearchServiceType) {
    const storageKey = `${SERVICE_TAB_PREFERENCE_KEY}.${farmerId}`;
    serviceTabWrites.current = serviceTabWrites.current
      .catch(() => undefined)
      .then(() => AsyncStorage.setItem(storageKey, nextServiceType));
    void serviceTabWrites.current.then(() => setServiceTabWarning('')).catch(() => {
      setServiceTabWarning('Could not save your selected tab on this device. Tap the tab again to retry.');
    });
    if (nextServiceType === serviceType) return;
    setServiceType(nextServiceType);
    setSelectedWorkersById({});
    setSelectedWorkerId(null);
    setResult(null);
    setError('');
    setOfflineResults(false);
    setAlertSaved(false);
    setFiltersOpen(false);
    setPickingDates(false);
    if (nextServiceType !== 'labour') {
      setFrom(today);
      setTo(today);
      setSelectingEndDate(false);
      setTractorMode('with_tractor');
      setTractorDurationHours(0);
    }
  }

  function toggleAllAvailableWorkers() {
    if (offlineResults || loading || !availableWorkers.length) return;
    setSelectedWorkersById((current) => {
      const next = { ...current };
      if (allAvailableWorkersSelected) {
        availableWorkers.forEach((worker) => { delete next[worker.id]; });
      } else {
        availableWorkers.forEach((worker) => { next[worker.id] = worker; });
      }
      return next;
    });
  }

  async function selectDistance(value: typeof DISTANCE_RANGES[number]) {
    setDistance(value);
    setAlertSaved(false);
    try {
      await AsyncStorage.setItem(`${DISTANCE_PREFERENCE_KEY}.${farmerId}`, String(value));
      setDistanceStorageWarning('');
    } catch (storageError) {
      setDistanceStorageWarning(storageError instanceof Error
        ? `Distance changed, but could not be saved on this phone: ${storageError.message}`
        : 'Distance changed, but could not be saved on this phone.');
    }
    if (!location) {
      setOriginPickerOpen(true);
      setOriginQuery(homeLocation.address);
      setOriginError('');
    }
  }

  async function chooseSearchedLocation(place: PlaceDetails) {
    setSelectedWorkersById({});
    const coordinates = { latitude: place.latitude, longitude: place.longitude };
    const selectedLabel = place.address;
    setLocation(coordinates);
    setOriginLabel(selectedLabel);
    setOriginAreaName(place.area);
    setOriginQuery(selectedLabel);
    setOriginFarmId(null);
    if (serviceType === 'spray') rememberSprayFarm(null);
    setLocationError('');
    setOriginPickerOpen(false);
    setOriginError('');
  }

  function chooseCalendarDate(date: Date) {
    const key = dateKey(date);
    if (key < today || (key === today && !sameDaySearchAvailable)) return;
    if (serviceType !== 'labour') {
      setFrom(key);
      setTo(key);
      setSelectingEndDate(false);
      setError('');
      setAlertSaved(false);
      return;
    }
    if (!selectingEndDate || key < from) {
      setFrom(key);
      setTo(key);
      setSelectingEndDate(true);
    } else {
      if (daysBetween(from, key) > 31) {
        setError('Choose a date range of 31 days or fewer.');
        return;
      }
      setTo(key);
      setSelectingEndDate(false);
    }
    setError('');
    setAlertSaved(false);
  }

  function setQuickDateRange(kind: 'tomorrow' | 'weekend') {
    const start = new Date();
    start.setDate(start.getDate() + 1);
    if (kind === 'weekend') {
      const daysUntilSaturday = (6 - start.getDay() + 7) % 7;
      start.setDate(start.getDate() + daysUntilSaturday);
    }
    const end = new Date(start);
    if (kind === 'weekend') end.setDate(end.getDate() + 1);
    setFrom(dateKey(start));
    setTo(dateKey(end));
    setCalendarMonth(new Date(start.getFullYear(), start.getMonth(), 1));
    setSelectingEndDate(false);
    setAlertSaved(false);
  }

  function resetFilters() {
    void selectDistance(DEFAULT_DISTANCE);
    if (serviceType === 'spray') {
      setSprayRating(null);
      setSprayQuery('');
      return;
    }
    setRating(null);
    setSkill(null);
    setWorkedWithMe(false);
    setQuery('');
    if (serviceType === 'tractor') {
      setTractorMode('with_tractor');
      setTractorDurationHours(0);
    }
    setAlertSaved(false);
  }

  async function saveAlert() {
    setSavingAlert(true);
    setAlertError('');
    try {
      await saveWorkerSearchAlert({ ...searchParams, farmerId });
      setAlertSaved(true);
    } catch (saveError) {
      setAlertError(saveError instanceof Error ? saveError.message : 'Could not save your search alert.');
    } finally {
      setSavingAlert(false);
    }
  }

  function openSuggestedDate(value: string) {
    setFrom(value);
    setTo(value);
    setCalendarMonth(new Date(dateFromKey(value).getFullYear(), dateFromKey(value).getMonth(), 1));
  }

  function chooseQuickDate(value: string) {
    if (value === today && !sameDaySearchAvailable) return;
    setFrom(value);
    setTo(value);
    const date = dateFromKey(value);
    setCalendarMonth(new Date(date.getFullYear(), date.getMonth(), 1));
    setSelectingEndDate(false);
    setAlertSaved(false);
  }

  const monthTitle = calendarMonth.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

  if (serviceTabLoadedFor !== farmerId) return <FullScreenLoader title="Loading your search…" />;

  if (!location && locationResolving) {
    return <FullScreenLoader
      title="Using your saved farm location…"
      subtitle="Preparing workers near your farm."
      statusLabel="Profile location"
      slowTitle="Still checking your saved address"
      slowSubtitle="The first location lookup can take a moment."
    />;
  }
  if (pickingDates) {
    return <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.pageTitleRow}>
          <Pressable style={styles.backButton} onPress={() => setPickingDates(false)} accessibilityRole="button" accessibilityLabel="Back to worker search">
            <Icon name="chevron-back" size={22} color={colors.primary} />
          </Pressable>
          <Text style={styles.pageTitle}>Pick dates</Text>
        </View>
        <View style={styles.monthHeader}>
          <Text style={styles.monthTitle}>{monthTitle}</Text>
          <View style={styles.monthControls}>
            <MonthButton label="Previous month" icon="chevron-back" onPress={() => setCalendarMonth((month) => new Date(month.getFullYear(), month.getMonth() - 1, 1))} />
            <MonthButton label="Next month" icon="chevron-forward" onPress={() => setCalendarMonth((month) => new Date(month.getFullYear(), month.getMonth() + 1, 1))} />
          </View>
        </View>
        <View style={calendarList ? styles.calendarList : styles.calendarGrid}>
          {!calendarList && ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, index) => <Text key={`${day}-${index}`} style={styles.weekday}>{day}</Text>)}
          {calendarDays.map((date, index) => {
            if (calendarList && !date) return null;
            if (!date) return <View key={`empty-${index}`} style={styles.calendarCell} />;
            const key = dateKey(date);
            if (calendarList && key < today && key.slice(0, 7) === today.slice(0, 7)) return null;
            const disabled = key < today || (key === today && !sameDaySearchAvailable);
            const selected = key >= from && key <= to;
            const availability = availabilityByDate.get(key);
            return <View key={key} style={calendarList ? styles.calendarListCell : styles.calendarCell}>
              <Pressable
                style={[styles.calendarCellButton, calendarList && styles.calendarListButton, selected && styles.calendarDaySelected, disabled && styles.calendarDayPast]}
                onPress={() => chooseCalendarDate(date)}
                disabled={disabled}
                accessibilityRole="button"
                accessibilityLabel={`${date.toLocaleDateString('en-IN', { dateStyle: 'full' })}${serviceType === 'spray' ? '' : availability ? `, ${availability.peopleCount} people free` : ', no available workers'}`}
                accessibilityState={{ selected, disabled }}
              >
                <Text style={[styles.calendarDayText, selected && styles.calendarDayTextSelected, disabled && styles.calendarDayTextPast]}>{calendarList ? date.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short' }) : date.getDate()}</Text>
                {serviceType !== 'spray' && !!availability && <Text numberOfLines={calendarList ? undefined : 1} style={[styles.calendarDayCapacity, calendarList && styles.calendarListCapacity, selected && styles.calendarDayCapacitySelected]}>
                  {availability.peopleCount} {availability.peopleCount === 1 ? 'person' : 'people'}
                </Text>}
              </Pressable>
            </View>;
          })}
        </View>
        <View style={styles.quickActions}>
          <Pill label="Tomorrow" onPress={() => setQuickDateRange('tomorrow')} />
          {serviceType === 'labour' && <Pill label="This weekend" onPress={() => setQuickDateRange('weekend')} />}
        </View>
        <View style={styles.summaryCard}>
          <Text style={styles.summaryTitle}>{rangeLabel(from, to)} · {daysBetween(from, to)} {daysBetween(from, to) === 1 ? 'day' : 'days'}</Text>
          <Text style={styles.summaryText}>{serviceType === 'spray' ? 'Availability is checked for the selected date.' : loading ? 'Checking availability…' : `${result?.availableCount ?? 0} ${result?.availableCount === 1 ? 'worker group' : 'worker groups'} · ${availablePeopleCount} ${availablePeopleCount === 1 ? 'person' : 'people'} free for all selected days`}</Text>
        </View>
        {!!error && <Text style={styles.errorText} accessibilityRole="alert">{error}</Text>}
      </ScrollView>
      <View style={styles.stickyFooter}>
        <PrimaryButton label={serviceType === 'spray' ? 'Use selected date' : loading ? 'Checking availability…' : `Show ${result?.availableCount ?? 0} ${result?.availableCount === 1 ? 'group' : 'groups'} · ${availablePeopleCount} ${availablePeopleCount === 1 ? 'person' : 'people'}`} onPress={() => setPickingDates(false)} disabled={serviceType !== 'spray' && loading} />
      </View>

      {latestAlert?.type === 'accepted' && <Pressable style={styles.acceptedBanner} onPress={() => onOpenBookings('upcoming')} accessibilityRole="button">
        <View style={styles.acceptedIcon}><Icon name="checkmark" size={19} color={colors.success} /></View>
        <View style={styles.acceptedCopy}>
          <Text style={styles.acceptedTitle}>{latestAlert.title}</Text>
          <Text style={styles.acceptedMessage} numberOfLines={1}>{latestAlert.message}</Text>
        </View>
        <Text style={styles.acceptedAction}>Booking</Text>
        <Icon name="chevron-forward" size={17} color={colors.primary} />
      </Pressable>}
    </View>;
  }

  if (selectedWorker) {
    return <View style={styles.page}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.pageTitleRow}>
          <Pressable style={styles.backButton} onPress={() => setSelectedWorkerId(null)} accessibilityRole="button" accessibilityLabel="Back to search results">
            <Icon name="chevron-back" size={22} color={colors.primary} />
          </Pressable>
          <Text style={styles.pageTitle}>{serviceType === 'tractor' ? 'Tractor driver profile' : 'Worker profile'}</Text>
        </View>
        <View style={styles.profileHero}>
          <View style={styles.profileAvatar}><Text style={styles.profileAvatarText}>{initials(selectedWorker.name)}</Text></View>
          <View style={styles.profileHeaderCopy}>
            <Text style={styles.profileName}>{selectedWorker.name}</Text>
            <Text style={styles.profileMeta}><Icon name="location-outline" size={17} color={colors.muted} /> {selectedWorker.distanceKm === null ? selectedWorker.area || 'Location not set' : `About ${selectedWorker.distanceKm.toFixed(1)} km away${selectedWorker.distanceIsApproximate ? ' (straight-line estimate)' : ''} · ${selectedWorker.area}`}</Text>
          </View>
        </View>
        <View style={styles.statsRow}>
          <Stat value={selectedWorker.reviewCount ? String(selectedWorker.reviewCount) : '—'} label="reviews" />
          <Stat value={selectedWorker.rating === null ? '—' : selectedWorker.rating.toFixed(1)} label="average rating" />
          <Stat value={selectedWorker.travelRadius === null ? '—' : `${selectedWorker.travelRadius} km`} label="travel radius" />
        </View>
        {serviceType === 'tractor' ? <View style={styles.infoCard}>
          <ProfileRow label="Service" value={selectedWorker.tractorServiceMode === 'driver_only' ? 'Driver only' : 'Tractor + driver'} />
          {selectedWorker.tractorServiceMode === 'tractor_driver' && <>
            <View style={styles.divider} />
            <ProfileRow label="Tractor" value={[selectedWorker.tractorBrand, selectedWorker.tractorModel, selectedWorker.tractorHorsepower?.replace(/\s*HP$/i, '')].filter(Boolean).join(' · ') + (selectedWorker.tractorHorsepower ? ' HP' : '') || 'Not listed'} />
            {!!selectedWorker.tractorAttachments?.length && <>
              <View style={styles.divider} />
              <ProfileRow label="Attachments" value={selectedWorker.tractorAttachments.join(', ')} />
            </>}
          </>}
          <View style={styles.divider} />
          <ProfileRow label="Listed rate" value={selectedWorker.tractorRate != null && selectedWorker.tractorRateType ? `₹${selectedWorker.tractorRate.toLocaleString('en-IN')} / ${selectedWorker.tractorRateType}` : 'Not listed'} />
        </View> : <View style={styles.chipRow}>
          {selectedWorker.skills.map((item) => <View key={item} style={styles.outlineChip}><Text style={styles.outlineChipText}>{item}</Text></View>)}
          {!selectedWorker.skills.length && <Text style={styles.mutedText}>No skills added yet.</Text>}
        </View>}
        {serviceType !== 'tractor' && <View style={styles.infoCard}>
          {(selectedWorker.groupSize ?? 1) > 1 && <>
            <ProfileRow label={selectedWorker.groupName || 'Work group'} value={`${selectedWorker.groupSize} people free`} />
            <View style={styles.divider} />
          </>}
          <ProfileRow label="Your reviews" value={selectedWorker.myReviewCount ? `${selectedWorker.myReviewCount} submitted` : 'None yet'} />
        </View>}
        {serviceType !== 'tractor' && Object.keys(selectedWorker.labourWorkPreferencesByDate ?? {}).length > 0 && <View style={styles.infoCard}>
          <Text style={styles.sectionTitle}>Availability preferences</Text>
          {Object.entries(selectedWorker.labourWorkPreferencesByDate ?? {}).sort(([a], [b]) => a.localeCompare(b)).map(([date, preference], index) => <View key={date}>
            {index > 0 && <View style={styles.divider} />}
            <ProfileRow label={dateFromKey(date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })} value={preference.workTypes.join(', ')} />
            <Text style={styles.mutedText}>{preference.expectedPay === null ? 'Farmer can offer pay' : `Expected ₹${preference.expectedPay.toLocaleString('en-IN')} / person / day`}</Text>
          </View>)}
        </View>}
        <Text style={styles.sectionTitle}>Availability</Text>
        <View style={styles.weekStrip}>
          {Array.from({ length: 7 }, (_, index) => {
            const date = dateFromKey(from);
            date.setDate(date.getDate() + index);
            const key = dateKey(date);
            const available = selectedWorker.availableDates.includes(key);
            return <View key={key} style={[styles.weekDay, available && styles.weekDayAvailable]}>
              <Text style={[styles.weekDayName, available && styles.weekDayTextAvailable]}>{date.toLocaleDateString('en-IN', { weekday: 'short' }).charAt(0)}</Text>
              <Text style={[styles.weekDayNumber, available && styles.weekDayTextAvailable]}>{date.getDate()}</Text>
            </View>;
          })}
        </View>
        <View style={styles.reviewCard}>
          {selectedWorker.latestReview
            ? <>
              <Text style={styles.reviewHeading}>★ {selectedWorker.latestReview.rating.toFixed(1)}  {selectedWorker.latestReview.farmerName || 'Farmer'}</Text>
              <Text style={styles.reviewText}>{selectedWorker.latestReview.comment || 'No written comment.'}</Text>
              <Text style={styles.reviewMeta}>{selectedWorker.reviewCount} reviews on record</Text>
            </>
            : <>
              <Text style={styles.reviewHeading}>No ratings yet</Text>
              <Text style={styles.reviewText}>Worker reviews will appear here after farmers submit them.</Text>
            </>}
        </View>
        {!selectedWorker.available && <Text style={styles.lockHint}>This worker is not free for {rangeLabel(from, to)}.</Text>}
      </ScrollView>
      <View style={styles.selectionFooter}>
        <SharedPrimaryButton
          label={selectedWorkersById[selectedWorker.id] ? 'Remove from request' : 'Add to request'}
          disabled={!selectedWorker.available || offlineResults || loading}
          onPress={() => { toggleWorker(selectedWorker); setSelectedWorkerId(null); }}
        />
      </View>
    </View>;
  }

  if (loading && !result && !!location && !slowNetwork) {
    return <FullScreenLoader
      slowTitle="Waking up the server, one moment…"
      slowSubtitle="The first connection can take up to a minute."
    />;
  }

  const noWorkers = !!location && !loading && !error && result !== null && visibleWorkers.length === 0;
  const noOneFree = !loading && !error && result !== null && visibleWorkers.length > 0 && !isRangeAvailable;

  if (workRequestOpen) {
    return <WorkRequestForm
      farmerId={farmerId}
      initialSearchLocation={location ? { address: originLabel, ...location, areaName: originAreaName } : null}
      onChangeSearchLocation={(next) => {
        setLocation({ latitude: next.latitude, longitude: next.longitude });
        setOriginLabel(next.address);
        setOriginAreaName(next.areaName);
        setOriginQuery(next.address);
        setOriginFarmId(null);
        setSelectedWorkersById({});
        setWorkRequestOpen(false);
      }}
      selectedWorkers={Object.values(selectedWorkersById)}
      initialDates={{ from, to }}
      onBackToSearch={() => setWorkRequestOpen(false)}
      onRequestCreated={() => {
        setSelectedWorkersById({});
        setRetryAttempt((attempt) => attempt + 1);
      }}
      onViewRequests={() => onOpenBookings('pending')}
    />;
  }

  return <View style={styles.page}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <View style={styles.headingRow}>
        <View style={styles.headingCopy}>
          <Text style={styles.heading}>Find <Text style={styles.headingAccent}>{serviceType === 'spray' ? 'spray operators' : serviceType === 'tractor' ? 'tractors' : 'workers'}</Text></Text>
        </View>
        <View style={styles.headingActions}>
          <Pressable style={styles.iconFilterButton} onPress={() => setFiltersOpen(true)} accessibilityRole="button" accessibilityLabel={serviceType === 'spray' ? 'Open spraying filters' : serviceType === 'tractor' ? 'Open tractor filters' : 'Open filters'} accessibilityHint="Choose search filters">
            <Icon name="options-outline" size={20} />
          </Pressable>
        </View>
      </View>
      {!!serviceTabWarning && <Text style={styles.errorText} accessibilityRole="alert">{serviceTabWarning}</Text>}
      {serviceType === 'spray' && !!sprayFarmWarning && <Text style={styles.errorText} accessibilityRole="alert">{sprayFarmWarning}</Text>}

      <View style={styles.filterGroup}>
        <View style={[styles.serviceOptions, stackServiceTabs && styles.serviceOptionsStacked]} accessibilityRole="tablist">
          <NativePressable
            style={[styles.serviceOption, serviceType === 'labour' && styles.serviceOptionSelected]}
            onPress={() => chooseServiceType('labour')}
            testID="find-service-labour"
            accessibilityRole="tab"
            accessibilityLabel="Farm workers"
            aria-selected={serviceType === 'labour'}
            accessibilityState={{ selected: serviceType === 'labour' }}
          >
            {showServiceIcons && <Icon name="people-outline" size={18} color={serviceType === 'labour' ? colors.primary : colors.muted} />}
            <Text style={[styles.serviceOptionText, serviceType === 'labour' && styles.serviceOptionTextSelected]}>Farm workers</Text>
          </NativePressable>
          <NativePressable
            style={[styles.serviceOption, serviceType === 'tractor' && styles.serviceOptionSelected]}
            onPress={() => chooseServiceType('tractor')}
            testID="find-service-tractor"
            accessibilityRole="tab"
            accessibilityLabel="Tractors"
            aria-selected={serviceType === 'tractor'}
            accessibilityState={{ selected: serviceType === 'tractor' }}
          >
            {showServiceIcons && <MaterialCommunityIcons name="tractor" size={19} color={serviceType === 'tractor' ? colors.primary : colors.muted} />}
            <Text style={[styles.serviceOptionText, serviceType === 'tractor' && styles.serviceOptionTextSelected]}>Tractor</Text>
          </NativePressable>
          <NativePressable
            style={[styles.serviceOption, serviceType === 'spray' && styles.serviceOptionSelected]}
            onPress={() => chooseServiceType('spray')}
            testID="find-service-spray"
            accessibilityRole="tab"
            accessibilityLabel="Spraying"
            aria-selected={serviceType === 'spray'}
            accessibilityState={{ selected: serviceType === 'spray' }}
          >
            {showServiceIcons && <MaterialCommunityIcons name="quadcopter" size={19} color={serviceType === 'spray' ? colors.primary : colors.muted} />}
            <Text style={[styles.serviceOptionText, serviceType === 'spray' && styles.serviceOptionTextSelected]}>Spraying</Text>
          </NativePressable>
        </View>
      </View>

      <View style={styles.filterGroup}>
        <View style={[styles.dateOptions, (width < 340 || fontScale > 1.3) && styles.dateOptionsStacked]}>
          <Pressable
            style={[styles.pill, styles.dateOption, from === today && to === today && styles.pillActive, !sameDaySearchAvailable && styles.pillDisabled]}
            onPress={() => chooseQuickDate(today)}
            testID="find-date-today"
            disabled={!sameDaySearchAvailable}
            accessibilityRole="radio"
            aria-checked={from === today && to === today}
            accessibilityState={{ checked: from === today && to === today, disabled: !sameDaySearchAvailable }}
          >
            <Text style={[styles.pillText, from === today && to === today && styles.pillActiveText]}>Today</Text>
          </Pressable>
          <Pressable
            style={[styles.pill, styles.dateOption, from === tomorrow && to === tomorrow && styles.pillActive]}
            onPress={() => chooseQuickDate(tomorrow)}
            testID="find-date-tomorrow"
            accessibilityRole="radio"
            aria-checked={from === tomorrow && to === tomorrow}
            accessibilityState={{ checked: from === tomorrow && to === tomorrow }}
          >
            <Text style={[styles.pillText, from === tomorrow && to === tomorrow && styles.pillActiveText]}>Tomorrow</Text>
          </Pressable>
          <Pressable
            style={[styles.pill, styles.dateOption, isCustomDateRange && styles.pillActive]}
            onPress={() => { setSelectingEndDate(false); setPickingDates(true); }}
            testID="find-date-custom"
            accessibilityRole="button"
            accessibilityState={{ selected: isCustomDateRange }}
          >
            <Icon name="calendar-outline" size={17} color={isCustomDateRange ? '#FFFFFF' : colors.text} />
            <Text style={[styles.pillText, isCustomDateRange && styles.pillActiveText]}>Dates</Text>
          </Pressable>
        </View>
        {isCustomDateRange && <Text style={styles.selectedDateLabel} accessibilityLiveRegion="polite">Selected dates · {rangeLabel(from, to)}</Text>}
      </View>

      <View style={styles.distancePanel}>
        <View style={styles.distancePanelHeading}>
            <Text style={styles.distancePanelTitle}>Search radius</Text>
            <Pressable style={styles.originButton} onPress={() => {
              setOriginQuery(originLabel);
              setOriginPickerOpen(true);
              setOriginError('');
            }} accessibilityRole="button" accessibilityLabel={location ? `Search location: ${originLabel || 'selected location'}` : 'Choose a farm or location'}>
              <Icon name="location-outline" size={16} color={colors.primary} />
              <Text style={styles.originButtonText}>{location ? `From ${originLabel || 'selected location'}` : 'Choose a farm or location'}</Text>
              <Icon name="chevron-down" size={15} color={colors.muted} />
            </Pressable>
        </View>
        <View style={[styles.distanceChips, !compactRadius && styles.distanceChipsWrap]}>
          {QUICK_DISTANCE_RANGES.map((range) => (
            <Pressable
              key={range}
              style={[styles.distanceChip, !compactRadius && styles.distanceChipWrap, distance === range && styles.distanceChipSelected]}
              onPress={() => { void selectDistance(range); }}
              testID={`find-radius-${range}`}
              accessibilityRole="radio"
              aria-checked={distance === range}
              accessibilityState={{ checked: distance === range }}
              accessibilityLabel={serviceType === 'spray' ? `${range} kilometres` : `${range} kilometres, ${countForRange(range)} ${serviceType === 'tractor' ? 'tractor services' : 'workers'} available`}
            >
              <Text style={[styles.distanceChipTitle, distance === range && styles.distanceChipTextSelected]}>{range} km</Text>
              {serviceType !== 'spray' && <Text style={[styles.distanceChipCount, distance === range && styles.distanceChipTextSelected]}>{countForRange(range)} {serviceType === 'tractor' ? 'available' : 'free'}</Text>}
            </Pressable>
          ))}
          <Pressable
            style={[styles.distanceChip, !compactRadius && styles.distanceChipWrap, distance > 5 && styles.distanceChipSelected]}
            onPress={() => setMoreDistancesOpen(true)}
            accessibilityRole="button"
            accessibilityState={{ selected: distance > 5, expanded: moreDistancesOpen }}
            accessibilityLabel={distance > 5 ? `More distances, ${distance} kilometres selected` : 'More distance options'}
          >
            <Text style={[styles.distanceChipTitle, distance > 5 && styles.distanceChipTextSelected]}>More ▾</Text>
            <Text style={[styles.distanceChipCount, distance > 5 && styles.distanceChipTextSelected]}>{distance > 5 ? `${distance} km selected` : '7–20 km'}</Text>
          </Pressable>
        </View>
      </View>

      {serviceType === 'tractor' && (tractorMode !== 'with_tractor' || tractorDurationHours !== 0) && <View style={styles.activeTractorFilters}>
        {tractorMode !== 'with_tractor' && <Pressable
          style={styles.activeTractorFilter}
          onPress={() => { setTractorMode('with_tractor'); setSelectedWorkersById({}); setResult(null); setAlertSaved(false); }}
          accessibilityRole="button"
          accessibilityLabel="Remove service filter and return to tractor plus driver"
        >
          <Text style={styles.activeTractorFilterText}>{tractorMode === 'driver_only' ? 'Driver only' : 'All services'}</Text>
          <Icon name="close-circle" size={16} color={colors.primary} />
        </Pressable>}
        {tractorDurationHours !== 0 && <Pressable
          style={styles.activeTractorFilter}
          onPress={() => { setTractorDurationHours(0); setSelectedWorkersById({}); setResult(null); setAlertSaved(false); }}
          accessibilityRole="button"
          accessibilityLabel="Remove duration filter and return to default duration"
        >
          <Text style={styles.activeTractorFilterText}>{formatTractorDuration(tractorDurationHours)}</Text>
          <Icon name="close-circle" size={16} color={colors.primary} />
        </Pressable>}
      </View>}

      {serviceType === 'spray' ? (location && distanceReady ? <SprayOperatorList
        location={{ address: originLabel, ...location, areaName: originAreaName }}
        radiusKm={distance}
        scheduledDate={from}
        query={sprayQuery}
        minRating={sprayRating}
        onSelect={(operator, target) => onOpenSprayFlow({
          initialWorkerId: operator.id, initialWorkerName: operator.name,
          initialStep: target === 'time' ? 'time' : 'profile',
          scheduledDate: from, farmId: originFarmId, radiusKm: distance,
          location: { address: originLabel, ...location, areaName: originAreaName },
        })}
      /> : <View style={styles.locationRequiredCard}>
        <View style={styles.emptyIcon}><Icon name="navigate-outline" size={30} color={colors.primary} /></View>
        <Text style={styles.emptyTitle}>Choose where to search from</Text>
        <Text style={styles.emptyText}>Choose a farm or search for the location where spraying will happen.</Text>
        <Pressable style={styles.notifyButton} onPress={() => {
          setOriginQuery(homeLocation.address);
          setOriginPickerOpen(true);
          setOriginError('');
        }} accessibilityRole="button">
          <Icon name="location-outline" color="#FFFFFF" size={20} />
          <Text style={styles.notifyButtonText}>Choose search location</Text>
        </Pressable>
      </View>) : <>
      {!loading && !error && result && <Text style={styles.availabilitySummary}>
        <Text style={styles.summaryEmphasis}>{serviceType === 'tractor' ? availableWorkers.length : availablePeopleCount} {serviceType === 'tractor'
          ? (availableWorkers.length === 1 ? 'tractor service' : 'tractor services')
          : (availablePeopleCount === 1 ? 'worker' : 'workers')} available</Text>
        {' '}· {serviceType === 'tractor'
          ? `${availableWorkers.length} ${availableWorkers.length === 1 ? 'provider' : 'providers'}`
          : `${availableWorkers.length} ${availableWorkers.length === 1 ? 'group' : 'groups'}`} · {rangeLabel(from, to)}
      </Text>}
      {offlineResults && !loading && <View style={styles.offlineBanner} accessibilityRole="alert">
        <Icon name="cloud-offline-outline" size={18} color={colors.text} />
        <Text style={styles.offlineText}>You’re offline. Showing saved results for these exact filters; availability may have changed.</Text>
      </View>}
      {!!cacheWarning && <Text style={styles.errorText} accessibilityRole="alert">{cacheWarning}</Text>}
      {!!distanceStorageWarning && <Text style={styles.errorText} accessibilityRole="alert">{distanceStorageWarning}</Text>}
      {!!locationError && <Text style={styles.errorText} accessibilityRole="alert">{locationError}</Text>}

      {slowNetwork && !slowWarningDismissed && <View style={styles.slowNetworkCard} accessibilityRole="alert">
        <View style={styles.slowNetworkHeading}>
          <ActivityIndicator size="small" color={colors.primary} />
          <Text style={styles.slowNetworkTitle}>{result ? 'This is taking longer than usual' : 'Waking up the server, one moment…'}</Text>
        </View>
        <Text style={styles.slowNetworkText}>The connection may be slow. You can try again or keep waiting.</Text>
        <View style={styles.slowNetworkActions}>
          <Pressable onPress={() => setRetryAttempt((attempt) => attempt + 1)} accessibilityRole="button">
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
          <Pressable onPress={() => setSlowWarningDismissed(true)} accessibilityRole="button">
            <Text style={styles.retryText}>Keep waiting</Text>
          </Pressable>
        </View>
      </View>}
      {loading && !result && !!location && <WorkerSearchSkeleton />}
      {loading && !!result && <View style={styles.updatingIndicator} accessibilityLiveRegion="polite">
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={styles.updatingText}>Updating results for {distance} km…</Text>
      </View>}
      {!location && !loading && <View style={styles.locationRequiredCard}>
        <View style={styles.emptyIcon}><Icon name="navigate-outline" size={30} color={colors.primary} /></View>
        <Text style={styles.emptyTitle}>Choose where to search from</Text>
        <Text style={styles.emptyText}>{homeLocation.address
          ? 'Your saved profile location could not be matched. Choose a farm or search for the location once.'
          : 'Choose a farm or search for a location. Driving distances are estimates; exact worker locations stay private.'}</Text>
        <Pressable style={styles.notifyButton} onPress={() => {
          setOriginQuery(homeLocation.address);
          setOriginPickerOpen(true);
          setOriginError('');
        }} accessibilityRole="button">
          <Icon name="location-outline" color="#FFFFFF" size={20} />
          <Text style={styles.notifyButtonText}>Choose search location</Text>
        </Pressable>
      </View>}
      {!!error && !loading && <RequestErrorState message={error} onRetry={() => setRetryAttempt((attempt) => attempt + 1)} compact />}

      {noWorkers && <View style={styles.emptyState}>
        <View style={styles.emptyIcon}><Icon name={serviceType === 'tractor' ? 'construct-outline' : 'people-outline'} size={32} color={colors.primary} /></View>
        <Text style={styles.emptyTitle}>No {serviceType === 'tractor' ? 'tractor services' : 'one'} free within {distance} km</Text>
        <Text style={styles.emptyText}>{widerRange
          ? `${countForRange(widerRange) - selectedRangeCount} more within ${widerRange} km. Widen your search.`
          : 'Try different dates or filters.'}</Text>
        {serviceType === 'labour' && <Text style={styles.emptyText}>
          Workers appear when they have saved a work location and selected available dates.
        </Text>}
        {widerRange && <Pressable style={styles.widenButton} onPress={() => { void selectDistance(widerRange); }} accessibilityRole="button">
          <Text style={styles.widenButtonText}>Widen to {widerRange} km</Text>
          <Icon name="arrow-forward" size={17} color={colors.primary} />
        </Pressable>}
        {serviceType === 'tractor' && <Pressable onPress={() => setRetryAttempt((attempt) => attempt + 1)} accessibilityRole="button"><Text style={styles.retryText}>Refresh availability</Text></Pressable>}
        <Pressable onPress={resetFilters} accessibilityRole="button"><Text style={styles.retryText}>Clear filters</Text></Pressable>
      </View>}

      {noOneFree && <View style={styles.noFreeState}>
        <View style={styles.emptyIcon}><Icon name={serviceType === 'tractor' ? 'construct-outline' : 'calendar-outline'} size={32} color={colors.primary} /></View>
        <Text style={styles.emptyTitle}>No {serviceType === 'tractor' ? 'tractor services' : 'one'} free within {distance} km on {rangeLabel(from, to)}</Text>
        <Text style={styles.emptyText}>{widerRange
          ? `${countForRange(widerRange) - selectedRangeCount} more available within ${widerRange} km. Widen your search or save this search for later.`
          : 'Try nearby dates or save this search for later.'}</Text>
        {widerRange && <Pressable style={styles.widenButton} onPress={() => { void selectDistance(widerRange); }} accessibilityRole="button">
          <Text style={styles.widenButtonText}>Widen to {widerRange} km</Text>
          <Icon name="arrow-forward" size={17} color={colors.primary} />
        </Pressable>}
        <Pressable style={styles.notifyButton} onPress={() => { void saveAlert(); }} disabled={savingAlert || offlineResults} accessibilityRole="button">
          {savingAlert ? <ActivityIndicator color="#FFFFFF" /> : <Icon name={alertSaved ? 'checkmark-circle-outline' : 'notifications-outline'} color="#FFFFFF" size={21} />}
          <Text style={styles.notifyButtonText}>{savingAlert ? 'Saving alert…' : alertSaved ? 'Search saved' : 'Save search alert'}</Text>
        </Pressable>
        {!!alertError && <Text style={styles.errorText} accessibilityRole="alert">{alertError}</Text>}
        {offlineResults && <Text style={styles.errorText}>Reconnect to save this search alert.</Text>}
        {alertSaved && <Text style={styles.savedAlertText}>Search saved. Native push updates will appear when matching availability is found. SMS is not enabled yet.</Text>}
        {!!result?.suggestions.length && <View style={styles.suggestionsCard}>
          <Text style={styles.sectionTitle}>Nearby dates</Text>
          {result.suggestions.map((suggestion) => <Pressable key={suggestion.date} style={styles.suggestionRow} onPress={() => openSuggestedDate(suggestion.date)} accessibilityRole="button">
            <View><Text style={styles.suggestionTitle}>{dateLabel(suggestion.date, true)}</Text><Text style={styles.mutedText}>{suggestion.workerCount} {suggestion.workerCount === 1 ? 'group' : 'groups'} · {suggestion.peopleCount} {suggestion.peopleCount === 1 ? 'person' : 'people'} free</Text></View>
            <Icon name="chevron-forward" size={21} color={colors.text} />
          </Pressable>)}
        </View>}
      </View>}

      {!!result && !error && !noWorkers && !noOneFree && <View style={[styles.workerList, loading && styles.workerListUpdating]}>
        {!!availableWorkers.length && serviceType === 'labour' && <Pressable
          style={styles.selectAllRow}
          onPress={toggleAllAvailableWorkers}
          disabled={offlineResults || loading}
          accessibilityRole="checkbox"
          accessibilityLabel="Select all available groups"
          aria-checked={allAvailableWorkersSelected} accessibilityState={{ checked: allAvailableWorkersSelected, disabled: offlineResults || loading }}
        >
          <Text style={styles.selectAllText}>Select all available groups</Text>
          <View style={[styles.selectionBox, allAvailableWorkersSelected && styles.selectionBoxSelected, (offlineResults || loading) && styles.selectionBoxDisabled]}>
            {allAvailableWorkersSelected && <Icon name="checkmark" size={20} color="#FFFFFF" />}
          </View>
        </Pressable>}
        {selectedWorkerIds.length > 0 && <View style={styles.selectionSummary}>
          <Text style={styles.selectionSummaryText}>{selectedWorkerIds.length} {selectedWorkerIds.length === 1 ? 'group' : 'groups'} selected · {selectedPeopleCount} {selectedPeopleCount === 1 ? 'person' : 'people'}</Text>
          <Pressable onPress={() => setSelectedWorkersById({})} accessibilityRole="button" accessibilityLabel="Clear selected workers">
            <Text style={styles.clearSelectionText}>Clear</Text>
          </Pressable>
        </View>}
        {availableWorkers.map((worker) => {
          const selected = Boolean(selectedWorkersById[worker.id]);
          const selectionDisabled = offlineResults || loading;
          return <View key={worker.id} style={[styles.workerCard, serviceType === 'tractor' && styles.tractorCard, selected && styles.workerCardSelected]}>
            <Pressable
              style={styles.workerInfo}
              onPress={() => setSelectedWorkerId(worker.id)}
              accessibilityRole="button"
              accessibilityLabel={`View ${worker.name}'s profile`}
            >
              <View style={styles.avatar}><Text style={styles.avatarText}>{initials(worker.name)}</Text></View>
              <View style={styles.workerCopy}>
              <View style={styles.nameAndBadge}>
                <Text style={styles.workerName}>{worker.name}</Text>
                <View style={styles.availableBadge}><Text style={styles.availableBadgeText}>{serviceType === 'tractor'
                  ? 'FREE TIMES'
                  : `${worker.groupSize ?? 1} ${(worker.groupSize ?? 1) === 1 ? 'PERSON' : 'PEOPLE'} FREE`}</Text></View>
              </View>
              {serviceType === 'tractor' && worker.nextAvailableDate && worker.nextAvailableTime && <View style={styles.nextFreeCard}>
                <View style={styles.nextFreeIcon}><Icon name="time-outline" size={21} color={colors.success} /></View>
                <View style={styles.nextFreeCopy}>
                  <Text style={styles.nextFreeLabel}>{worker.currentJobInProgress ? 'Expected next free' : 'Next free slot'} · {dateChipLabel(worker.nextAvailableDate, today)}</Text>
                  <Text style={styles.nextFreeTime}>{displaySlotTime(worker.nextAvailableTime)}</Text>
                  {worker.currentJobInProgress && <Text style={styles.workerMeta}>Working on another farm</Text>}
                </View>
              </View>}
              <Text style={styles.workerMeta}>
                {worker.rating === null ? 'No ratings yet' : `★ ${worker.rating.toFixed(1)} · ${worker.reviewCount} reviews`}
                {worker.distanceKm === null ? '' : ` · About ${worker.distanceKm.toFixed(1)} km away${worker.distanceIsApproximate ? ' (straight-line estimate)' : ''}`}
              </Text>
              <Text style={styles.workerRate}>
                {serviceType === 'tractor'
                  ? (worker.tractorRate && worker.tractorRateType
                    ? `₹${worker.tractorRate.toLocaleString('en-IN')} / ${worker.tractorRateType}`
                    : 'Rate not listed')
                  : worker.area || ''}
                {serviceType === 'tractor'
                  ? ` · ${worker.tractorServiceMode === 'driver_only' ? 'Driver only' : 'Tractor + driver'}`
                  : ''}
              </Text>
              {serviceType === 'tractor' && <Text style={styles.workerMeta} numberOfLines={1}>
                {worker.tractorServiceMode === 'tractor_driver'
                  ? `${worker.tractorBrand || 'Tractor'}${worker.tractorModel ? ` ${worker.tractorModel}` : ''}${worker.tractorHorsepower ? ` · ${worker.tractorHorsepower.replace(/\s*HP$/i, '')} HP` : ''}`
                  : 'Farmer provides the tractor'}
              </Text>}
                <View style={styles.workerProfileHintRow}>
                  <Text style={styles.workerProfileHint}>View profile</Text>
                  <Icon name="arrow-forward" size={12} color={colors.primary} />
                </View>
              </View>
            </Pressable>
            {serviceType !== 'tractor' && <Pressable
              style={styles.selectionTarget}
              onPress={() => toggleWorker(worker)}
              testID={`find-worker-select-${worker.id}`}
              disabled={selectionDisabled}
              accessibilityRole="checkbox"
              accessibilityLabel={`Select ${worker.name}`}
              aria-checked={selected} accessibilityState={{ checked: selected, disabled: selectionDisabled }}
            >
              <View style={[styles.selectionBox, selected && styles.selectionBoxSelected, selectionDisabled && styles.selectionBoxDisabled]}>
                {selected && <Icon name="checkmark" size={20} color="#FFFFFF" />}
              </View>
            </Pressable>}
            {serviceType === 'tractor' && <Pressable style={styles.tractorTimesButton} disabled={selectionDisabled}
              onPress={() => setSlotWorker(worker)} accessibilityRole="button" accessibilityLabel={`View free times for ${worker.name}`}>
              <Icon name="calendar-outline" size={17} color={colors.primary} />
              <Text style={styles.workerProfileHint}>View free times</Text>
              <Icon name="arrow-forward" size={16} color={colors.primary} />
            </Pressable>}
          </View>;
        })}
        {result.hasMore && <Pressable
          style={styles.loadMoreButton}
          onPress={() => { void loadMoreWorkers(); }}
          disabled={loadingMore || offlineResults}
          accessibilityRole="button"
          accessibilityLabel="Load more worker profiles"
        >
          {loadingMore && <ActivityIndicator size="small" color={colors.primary} />}
          <Text style={styles.loadMoreText}>{loadingMore ? 'Loading more…' : `Show more · ${result.total - result.workers.length} remaining`}</Text>
        </Pressable>}
      </View>}
      </>}

    </ScrollView>

    {serviceType !== 'spray' && selectedWorkerIds.length > 0 && <View style={styles.selectionFooter}>
      <PrimaryButton
        label={serviceType === 'tractor'
          ? 'Continue to tractor booking'
          : `Send request · ${selectedWorkerIds.length} selected · ${selectedPeopleCount} ${selectedPeopleCount === 1 ? 'person' : 'people'}`}
        onPress={() => {
          if (serviceType === 'tractor') onOpenTractorFlow({
            initialWorkerId: selectedWorkerIds[0],
            initialWorkerName: selectedWorkersById[selectedWorkerIds[0]]?.name,
            scheduledDate: from,
            tractorMode: tractorMode === 'driver_only' ? 'driver_only' : 'with_tractor',
            durationHours: tractorDurationHours || tractorBookingConfig.durationHours[0],
            farmId: originFarmId,
          location: location ? { address: originLabel, ...location, areaName: originAreaName } : null,
          });
          else setWorkRequestOpen(true);
        }}
        testID="find-send-request"
        disabled={loading || offlineResults}
      />
    </View>}
    {!!alertCountError && <Text style={styles.alertCountError} accessibilityRole="alert">{alertCountError}</Text>}
    <View style={roleNavigationStyles.tabBar} accessibilityRole="tablist">
      <BottomTab label="Find" icon="search-outline" selected onPress={() => undefined} />
      <BottomTab label="Bookings" icon="reader-outline" onPress={onOpenBookings} />
      <BottomTab label="Updates" icon="notifications-outline" badgeCount={alertCount} onPress={onOpenAlerts} />
      <BottomTab label="Profile" icon="person-outline" onPress={onOpenProfile} />
    </View>

    {slotWorker && <TractorAvailabilityPicker key={slotWorker.id} worker={slotWorker} date={from}
      initialDuration={tractorDurationHours || suggestedDuration(slotWorker)} onClose={() => setSlotWorker(null)}
      onContinue={(scheduledTime, durationHours) => {
        const worker = slotWorker;
        setSlotWorker(null);
        onOpenTractorFlow({
          initialWorkerId: worker.id, initialWorkerName: worker.name, scheduledDate: from, scheduledTime,
          tractorMode: worker.tractorServiceMode === 'driver_only' ? 'driver_only' : 'with_tractor',
          durationHours, farmId: originFarmId,
          location: location ? { address: originLabel, ...location, areaName: originAreaName } : null,
        });
      }} />}
    <Modal visible={filtersOpen} transparent animationType="slide" onRequestClose={() => setFiltersOpen(false)}>
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setFiltersOpen(false)} accessibilityRole="button" accessibilityLabel="Dismiss filters by tapping outside" />
        <View style={styles.filterSheet}>
          <View style={styles.filterHeading}>
            <Text style={styles.filterTitle}>{serviceType === 'spray' ? 'Spraying filters' : serviceType === 'tractor' ? 'Tractor filters' : 'Filters'}</Text>
            <View style={styles.filterHeaderActions}>
              <Pressable onPress={resetFilters} accessibilityRole="button"><Text style={styles.resetText}>Reset</Text></Pressable>
              <Pressable style={styles.modalCloseButton} onPress={() => setFiltersOpen(false)} accessibilityRole="button" accessibilityLabel="Close filters">
                <Icon name="close" size={19} color={colors.text} />
              </Pressable>
            </View>
          </View>
          <ScrollView showsVerticalScrollIndicator={false}>
            <FilterSection title="Search">
              <View style={styles.searchBox}>
                <Icon name="search-outline" size={20} color={colors.muted} />
                <AppTextInput
                  style={styles.searchInput}
                  value={serviceType === 'spray' ? sprayQuery : query}
                  onChangeText={serviceType === 'spray' ? setSprayQuery : setQuery}
                placeholder={serviceType === 'spray' ? 'Operator, equipment, or location' : serviceType === 'tractor' ? 'Tractor brand, model, or location' : 'Worker, skill, or location'}
                  placeholderTextColor={colors.muted}
              accessibilityLabel={serviceType === 'spray' ? 'Search operators, equipment, or locations' : serviceType === 'tractor' ? 'Search tractor brands, models, or locations' : 'Search workers, skills, or locations'}
                  returnKeyType="search"
                />
                {!!(serviceType === 'spray' ? sprayQuery : query) && <Pressable onPress={() => serviceType === 'spray' ? setSprayQuery('') : setQuery('')} accessibilityRole="button" accessibilityLabel="Clear search">
                  <Icon name="close-circle" size={19} color={colors.muted} />
                </Pressable>}
              </View>
            </FilterSection>
            {serviceType === 'tractor' && <>
              <FilterSection title="Service needed">
                <FilterPill label="Tractor + driver" selected={tractorMode === 'with_tractor'} onPress={() => { setTractorMode('with_tractor'); setSelectedWorkersById({}); setResult(null); setAlertSaved(false); }} />
                <FilterPill label="Driver only" selected={tractorMode === 'driver_only'} onPress={() => { setTractorMode('driver_only'); setSelectedWorkersById({}); setResult(null); setAlertSaved(false); }} />
              </FilterSection>
              <FilterSection title="Work duration">
                <FilterPill label="Any free time" selected={tractorDurationHours === 0}
                  onPress={() => { setTractorDurationHours(0); setSelectedWorkersById({}); setResult(null); setAlertSaved(false); }} />
                {[...tractorBookingConfig.durationHours].sort((a, b) => a - b).map((hours) => <FilterPill
                  key={hours}
                  label={formatTractorDuration(hours)}
                  selected={tractorDurationHours === hours}
                  onPress={() => { setTractorDurationHours(hours); setSelectedWorkersById({}); setResult(null); setAlertSaved(false); }}
                />)}
              </FilterSection>
            </>}
            <FilterSection title="Rating">
              <FilterPill label="Any" selected={(serviceType === 'spray' ? sprayRating : rating) === null} onPress={() => serviceType === 'spray' ? setSprayRating(null) : setRating(null)} />
              {[4, 4.5].map((value) => <FilterPill key={value} label={`${value.toFixed(1)}+`} selected={(serviceType === 'spray' ? sprayRating : rating) === value} onPress={() => serviceType === 'spray' ? setSprayRating(value) : setRating(value)} />)}
            </FilterSection>
            {serviceType === 'labour' && <FilterSection title="Skills">
              <FilterPill label="All skills" selected={skill === null} onPress={() => setSkill(null)} />
              {(result?.skills ?? []).map((value) => <FilterPill key={value} label={value} selected={skill === value} onPress={() => setSkill(skill === value ? null : value)} />)}
            </FilterSection>}
            {serviceType === 'labour' && <Pressable
              style={styles.workedWithRow}
              onPress={() => setWorkedWithMe((current) => !current)}
              accessibilityRole="switch"
              accessibilityLabel="Only workers I have reviewed"
              aria-checked={workedWithMe} accessibilityState={{ checked: workedWithMe }}
            >
              <Text style={styles.workedWithText}>Only workers I have reviewed</Text>
              <View style={[styles.switchTrack, workedWithMe && styles.switchTrackOn]}>
                <View style={[styles.switchThumb, workedWithMe && styles.switchThumbOn]} />
              </View>
            </Pressable>}
          </ScrollView>
          <PrimaryButton label={serviceType === 'spray' ? 'Show operators' : `Show ${result?.total ?? 0} ${serviceType === 'tractor' ? 'tractor services' : 'workers'}`} onPress={() => setFiltersOpen(false)} disabled={serviceType !== 'spray' && loading} />
        </View>
      </View>
    </Modal>
    <Modal visible={moreDistancesOpen} transparent animationType="slide" onRequestClose={() => setMoreDistancesOpen(false)}>
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setMoreDistancesOpen(false)} accessibilityRole="button" accessibilityLabel="Close distance options" />
        <View style={styles.filterSheet}>
          <View style={styles.filterHeading}>
            <Text style={styles.filterTitle}>More distance options</Text>
            <Pressable onPress={() => setMoreDistancesOpen(false)} accessibilityRole="button" accessibilityLabel="Close">
              <Icon name="close" size={23} color={colors.muted} />
            </Pressable>
          </View>
          <Text style={styles.originHelp}>Choose the maximum driving distance from your search location.</Text>
          <View style={styles.moreDistanceOptions}>
            {DISTANCE_RANGES.filter((range) => range > 5).map((range) => (
              <Pressable
                key={range}
                style={[styles.moreDistanceOption, distance === range && styles.distanceChipSelected]}
                onPress={() => {
                  setMoreDistancesOpen(false);
                  void selectDistance(range);
                }}
                accessibilityRole="radio"
                aria-checked={distance === range}
                accessibilityState={{ checked: distance === range }}
              >
                <Text style={[styles.distanceChipTitle, distance === range && styles.distanceChipTextSelected]}>{range} km</Text>
                <Text style={[styles.distanceChipCount, distance === range && styles.distanceChipTextSelected]}>{countForRange(range)} {serviceType === 'tractor' ? 'available' : 'free'}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </Modal>
    <Modal visible={originPickerOpen} transparent animationType="slide" onRequestClose={() => setOriginPickerOpen(false)}>
      <View style={styles.modalBackdrop}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setOriginPickerOpen(false)} accessibilityRole="button" accessibilityLabel="Close location picker" />
        <View style={styles.filterSheet}>
          <View style={styles.filterHeading}>
            <Text style={styles.filterTitle}>Choose location</Text>
            <Pressable onPress={() => setOriginPickerOpen(false)} accessibilityRole="button" accessibilityLabel="Close">
              <Icon name="close" size={23} color={colors.muted} />
            </Pressable>
          </View>
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
            {serviceType === 'spray' && farms.filter(hasFarmPin).map((farm) => {
              if (typeof farm.latitude !== 'number' || typeof farm.longitude !== 'number') return null;
              const selected = originFarmId === farm.id;
              return <Pressable key={farm.id} style={[styles.originFarmOption, selected && styles.distanceChipSelected]}
                onPress={() => chooseSprayFarm({ ...farm, latitude: farm.latitude as number, longitude: farm.longitude as number })}
                accessibilityRole="radio" accessibilityLabel={`${farm.name}, ${farm.address}`} aria-checked={selected} accessibilityState={{ checked: selected }}>
                <View style={styles.originFarmCopy}>
                  <Text style={styles.originFarmName}>{farm.name}</Text>
                  <Text style={styles.mutedText}>{farm.address}</Text>
                </View>
                <Icon name={selected ? 'checkmark-circle' : 'ellipse-outline'} color={selected ? colors.primary : colors.muted} />
              </Pressable>;
            })}
            <PlaceAutocompleteField
              label="Search location"
              value={originQuery}
              onChangeText={(value) => { setOriginQuery(value); setOriginError(''); }}
              onSelect={chooseSearchedLocation}
              hint="Search and select a location."
            />
            <Text style={styles.originHelp}>Search for the location where work will happen.</Text>
            {!!originError && <Text style={styles.errorText} accessibilityRole="alert">{originError}</Text>}
          </ScrollView>
        </View>
      </View>
    </Modal>
  </View>;
}

function WorkerSearchSkeleton() {
  const usesNativeDriver = Platform.OS !== 'web';
  const opacity = useRef(new Animated.Value(0.72)).current;

  useEffect(() => {
    const pulse = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 0.38, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: usesNativeDriver }),
      Animated.timing(opacity, { toValue: 0.72, duration: 650, easing: Easing.inOut(Easing.ease), useNativeDriver: usesNativeDriver }),
    ]));
    pulse.start();
    return () => pulse.stop();
  }, [opacity, usesNativeDriver]);

  return <View style={styles.workerList} accessibilityRole="progressbar" accessibilityLabel="Loading workers">
    {[0, 1, 2].map((item) => <Animated.View key={item} style={[styles.skeletonCard, { opacity }]}>
      <View style={styles.skeletonAvatar} />
      <View style={styles.skeletonCopy}>
        <View style={styles.skeletonHeading}>
          <View style={[styles.skeletonLine, styles.skeletonName]} />
          <View style={[styles.skeletonLine, styles.skeletonBadge]} />
        </View>
        <View style={[styles.skeletonLine, styles.skeletonMeta]} />
        <View style={[styles.skeletonLine, styles.skeletonRate]} />
      </View>
      <View style={styles.skeletonCheckbox} />
    </Animated.View>)}
  </View>;
}

function MonthButton({ label, icon, onPress }: { label: string; icon: keyof typeof Ionicons.glyphMap; onPress: () => void }) {
  return <Pressable style={styles.monthButton} onPress={onPress} accessibilityRole="button" accessibilityLabel={label}><Icon name={icon} size={21} /></Pressable>;
}

function Pill({ label, onPress }: { label: string; onPress: () => void }) {
  return <Pressable style={styles.pill} onPress={onPress} accessibilityRole="button"><Text style={styles.pillText}>{label}</Text></Pressable>;
}

function PrimaryButton({ label, onPress, disabled, testID }: { label: string; onPress: () => void; disabled: boolean; testID?: string }) {
  return <SharedPrimaryButton label={label} onPress={onPress} disabled={disabled} loading={disabled} testID={testID} />;
}

function FilterSection({ title, children }: { title: string; children: React.ReactNode }) {
  return <View style={styles.filterSection}><Text style={styles.filterSectionTitle}>{title}</Text><View style={styles.filterPills}>{children}</View></View>;
}

function FilterPill({ label, selected, disabled, onPress }: { label: string; selected: boolean; disabled?: boolean; onPress: () => void }) {
  return <Pressable style={[styles.filterPill, selected && styles.filterPillSelected, disabled && styles.filterPillDisabled]} onPress={onPress} disabled={disabled} accessibilityRole="radio" aria-checked={selected} accessibilityState={{ checked: selected, disabled }}>
    <Text style={[styles.filterPillText, selected && styles.filterPillTextSelected, disabled && styles.filterPillTextDisabled]}>{label}</Text>
  </Pressable>;
}

function Stat({ value, label }: { value: string; label: string }) {
  return <View style={styles.stat}><Text style={styles.statValue}>{value}</Text><Text style={styles.statLabel}>{label}</Text></View>;
}

function ProfileRow({ label, value }: { label: string; value: string }) {
  return <View style={styles.profileRow}><Text style={styles.profileRowLabel}>{label}</Text><Text style={styles.profileRowValue}>{value}</Text></View>;
}

function BottomTab({ label, icon, selected, disabled, badgeCount = 0, onPress }: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  selected?: boolean;
  disabled?: boolean;
  badgeCount?: number;
  onPress?: () => void;
}) {
  return <RoleTabButton label={label} icon={icon} selected={Boolean(selected)} badgeCount={badgeCount}
    disabled={disabled} onPress={onPress ?? (() => undefined)} />;
}

const styles = StyleSheet.create({
  ...serviceAvailabilityStyles,
  ...serviceResultStyles,
  page: { flex: 1, backgroundColor: 'transparent' },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 12, paddingBottom: 14 },
  headingRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, marginBottom: 8 },
  headingActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  headingCopy: { flex: 1, minWidth: 0 },
  heading: { color: colors.text, fontSize: 30, lineHeight: 36, fontWeight: '800', letterSpacing: -0.8 },
  headingAccent: { color: colors.primary },
  acceptedBanner: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, marginBottom: 14, borderWidth: 1, borderColor: '#A7F3D0', borderRadius: 18, backgroundColor: colors.successSoft },
  acceptedIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: '#FFFFFF' },
  acceptedCopy: { flex: 1, gap: 2 },
  acceptedTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  acceptedMessage: { color: colors.muted, fontSize: 12 },
  acceptedAction: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  avatarButton: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 26, backgroundColor: colors.surfaceMuted },
  filterGroup: { marginBottom: 8 },
  serviceOptions: { width: '100%', flexDirection: 'row', gap: 4, padding: 4, borderRadius: 26, backgroundColor: colors.surfaceMuted },
  serviceOptionsStacked: { flexDirection: 'column', borderRadius: 20 },
  serviceOption: { flex: 1, flexBasis: 0, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 4, borderRadius: 22, backgroundColor: 'transparent' },
  serviceOptionSelected: { backgroundColor: colors.surface },
  serviceOptionText: { color: colors.text, fontSize: 13, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  serviceOptionTextSelected: { color: colors.primary },
  dateOptions: { flexDirection: 'row', gap: 8 },
  dateOptionsStacked: { flexDirection: 'column' },
  dateOption: { flex: 1, paddingHorizontal: 8 },
  selectedDateLabel: { color: colors.muted, fontSize: 14, marginTop: 8 },
  distancePanel: { padding: 10, marginBottom: 9, borderRadius: 18, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, shadowColor: '#193B70', shadowOpacity: 0.05, shadowRadius: 14, shadowOffset: { width: 0, height: 5 }, elevation: 2 },
  distancePanelHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8, marginBottom: 4 },
  distancePanelTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  originButton: { flexShrink: 1, maxWidth: '100%', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 4 },
  originButtonText: { flexShrink: 1, color: colors.muted, fontSize: 13, fontWeight: '600' },
  distanceChips: { flexDirection: 'row', gap: 6 },
  distanceChipsWrap: { flexWrap: 'wrap' },
  distanceChip: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: 12, backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border },
  distanceChipWrap: { flex: 0, flexGrow: 1, flexShrink: 1, flexBasis: 76 },
  distanceChipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  distanceChipTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  distanceChipCount: { color: colors.muted, fontSize: 11, marginTop: 1 },
  distanceChipTextSelected: { color: '#FFFFFF' },
  activeTractorFilters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10 },
  activeTractorFilter: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, borderRadius: 20, backgroundColor: colors.primarySoft },
  activeTractorFilterText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  iconFilterButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, borderWidth: 1, borderColor: colors.primarySoft, backgroundColor: colors.primarySoft },
  pill: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 14, borderRadius: 25, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  pillActive: { backgroundColor: colors.primary, borderColor: colors.primary },
  pillDisabled: { opacity: 0.45 },
  pillText: { color: colors.text, fontSize: 15, fontWeight: '600' },
  pillActiveText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  searchBox: { width: '100%', minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 17, backgroundColor: colors.surface, paddingHorizontal: 15, marginBottom: 17 },
  searchInput: { flex: 1, minHeight: 49, color: colors.text, fontSize: 15 },
  availabilitySummary: { color: colors.muted, fontSize: 14, lineHeight: 20, marginHorizontal: 2, marginBottom: 9 },
  offlineBanner: { backgroundColor: '#FFF1D6', borderColor: '#E6C98B', borderWidth: 1, borderRadius: 12, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  offlineText: { color: '#4D4434', fontSize: 12, lineHeight: 17, flex: 1 },
  summaryEmphasis: { color: colors.text, fontWeight: '800' },
  workerList: { gap: 7 },
  workerListUpdating: { opacity: 0.48 },
  loadMoreButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 2, borderWidth: 1, borderColor: colors.primary, borderRadius: 24, backgroundColor: colors.surface },
  loadMoreText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  selectAllRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 13, borderRadius: 13, backgroundColor: colors.surface },
  selectAllText: { color: colors.text, fontSize: 13, fontWeight: '700' },
  selectionSummary: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 13, borderRadius: 13, backgroundColor: colors.primarySoft },
  selectionSummaryText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  clearSelectionText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  skeletonCard: { minHeight: 96, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13, borderRadius: 21, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  skeletonAvatar: { width: 46, height: 46, borderRadius: 28, backgroundColor: colors.border },
  skeletonCopy: { flex: 1, gap: 8 },
  skeletonHeading: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  skeletonLine: { height: 11, borderRadius: 6, backgroundColor: colors.border },
  skeletonName: { width: '43%', height: 15 },
  skeletonBadge: { width: 66, height: 17 },
  skeletonMeta: { width: '72%' },
  skeletonRate: { width: '54%' },
  skeletonCheckbox: { width: 27, height: 27, borderRadius: 7, backgroundColor: colors.surfaceMuted },
  slowNetworkCard: { padding: 15, marginBottom: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 18, backgroundColor: colors.surface },
  slowNetworkHeading: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  slowNetworkTitle: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700' },
  slowNetworkText: { color: colors.muted, fontSize: 13, lineHeight: 19, marginTop: 8 },
  slowNetworkActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 14, marginTop: 4 },
  updatingIndicator: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 10 },
  updatingText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  workerCardSelected: { borderWidth: 1.5, borderColor: colors.primary },
  selectionTarget: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  selectionBox: { width: 27, height: 27, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#B9C7D9', borderRadius: 7 },
  selectionBoxSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  selectionBoxDisabled: { backgroundColor: colors.surfaceMuted, opacity: 0.6 },
  stickyFooter: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  selectionFooter: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  bottomTabs: { minHeight: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingHorizontal: 10, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  bottomTab: { minWidth: 62, minHeight: 58, alignItems: 'center', justifyContent: 'center', gap: 3 },
  bottomTabIcon: { position: 'relative' },
  alertBadge: { position: 'absolute', top: -8, right: -5, minWidth: 18, height: 18, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: 9, backgroundColor: colors.danger },
  alertBadgeText: { color: '#FFFFFF', fontSize: 10, lineHeight: 13, fontWeight: '800' },
  bottomTabLabel: { color: colors.muted, fontSize: 12, fontWeight: '600' },
  bottomTabLabelSelected: { color: colors.primary },
  alertCountError: { color: colors.danger, fontSize: 12, textAlign: 'center', paddingHorizontal: 12, paddingVertical: 5 },
  primaryButton: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, paddingHorizontal: 18, borderRadius: 30, backgroundColor: colors.primary },
  primaryButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800', textAlign: 'center', flexShrink: 1 },
  buttonDisabled: { opacity: 0.62 },
  messageCard: { minHeight: 120, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 22, borderWidth: 1, borderColor: colors.border, borderRadius: 20, backgroundColor: colors.surface },
  messageText: { color: colors.muted, fontSize: 15, textAlign: 'center' },
  errorText: { color: colors.danger, fontSize: 14, lineHeight: 20, textAlign: 'center', marginVertical: 8 },
  savedAlertText: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  retryText: { color: colors.primary, fontSize: 15, fontWeight: '700', padding: 8 },
  locationRequiredCard: { alignItems: 'center', padding: 22, gap: 9, borderRadius: 22, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  emptyState: { alignItems: 'center', paddingHorizontal: 20, paddingTop: 24, paddingBottom: 10, gap: 9 },
  noFreeState: { alignItems: 'center', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 8, gap: 10 },
  emptyIcon: { width: 78, height: 78, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.primary, borderRadius: 40, marginBottom: 9 },
  emptyTitle: { color: colors.text, fontSize: 21, lineHeight: 28, fontWeight: '800', textAlign: 'center' },
  emptyText: { color: colors.muted, fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: 8 },
  notifyButton: { minHeight: 56, width: '100%', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, borderRadius: 30, backgroundColor: colors.primary, marginVertical: 5 },
  notifyButtonText: { color: '#FFFFFF', fontSize: 17, fontWeight: '800' },
  widenButton: { minHeight: 46, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 16, borderRadius: 23, backgroundColor: colors.surfaceMuted },
  widenButtonText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  suggestionsCard: { width: '100%', padding: 16, marginTop: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 20, backgroundColor: colors.surface },
  suggestionRow: { minHeight: 61, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: colors.border },
  suggestionTitle: { color: colors.text, fontSize: 16, fontWeight: '700' },
  mutedText: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  pageTitleRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 24 },
  backButton: { ...appHeaderButton },
  pageTitle: { color: colors.text, fontSize: 22, fontWeight: '700' },
  monthHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  monthTitle: { color: colors.text, fontSize: 23, fontWeight: '800' },
  monthControls: { flexDirection: 'row', gap: 10 },
  monthButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: colors.surface },
  // Keep seven fixed columns. Percentage-only flex items can shrink on
  // React Native Web, making selected calendar cells collapse to narrow bars.
  calendarGrid: { width: '100%', alignSelf: 'stretch', flexDirection: 'row', flexWrap: 'wrap', marginBottom: 20 },
  calendarList: { gap: 6, marginBottom: 20 },
  calendarListCell: { width: '100%' },
  calendarListButton: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 6, borderRadius: 14, backgroundColor: colors.surfaceMuted },
  calendarListCapacity: { width: 'auto', fontSize: 13, lineHeight: 19 },
  weekday: { width: '14.285714%', flexBasis: '14.285714%', flexGrow: 0, flexShrink: 0, height: 40, color: colors.muted, fontSize: 14, fontWeight: '700', textAlign: 'center', textAlignVertical: 'center' },
  calendarCell: { width: '14.285714%', flexBasis: '14.285714%', flexGrow: 0, flexShrink: 0, minHeight: 58, alignItems: 'stretch', justifyContent: 'center' },
  calendarCellButton: { width: '100%', alignSelf: 'stretch', minHeight: 58, paddingHorizontal: 2, alignItems: 'center', justifyContent: 'center', borderRadius: 25 },
  calendarDaySelected: { backgroundColor: colors.primary },
  calendarDayPast: { opacity: 0.42 },
  calendarDayText: { color: colors.text, fontSize: 16, fontWeight: '600' },
  calendarDayTextSelected: { color: '#FFFFFF' },
  calendarDayTextPast: { color: colors.muted },
  calendarDayCapacity: { width: '100%', color: colors.success, fontSize: 9, lineHeight: 11, fontWeight: '700', textAlign: 'center' },
  calendarDayCapacitySelected: { color: '#FFFFFF' },
  quickActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 },
  summaryCard: { padding: 18, borderWidth: 1, borderColor: colors.border, borderRadius: 20, backgroundColor: colors.surface },
  summaryTitle: { color: colors.text, fontSize: 19, fontWeight: '800' },
  summaryText: { color: colors.muted, fontSize: 15, marginTop: 5 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 17 },
  outlineChip: { minHeight: 41, justifyContent: 'center', paddingHorizontal: 14, borderWidth: 1, borderColor: colors.border, borderRadius: 23, backgroundColor: colors.surface },
  outlineChipText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  sectionTitle: { color: colors.text, fontSize: 19, fontWeight: '800', marginBottom: 11 },
  lockHint: { color: colors.muted, fontSize: 14, textAlign: 'center', paddingBottom: 12 },
  modalBackdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(17, 26, 46, 0.5)' },
  filterSheet: { maxHeight: '88%', paddingHorizontal: 20, paddingTop: 22, paddingBottom: 26, borderTopLeftRadius: 30, borderTopRightRadius: 30, backgroundColor: colors.background },
  filterHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 20 },
  filterHeaderActions: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  modalCloseButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: colors.surfaceMuted },
  filterTitle: { flex: 1, color: colors.text, fontSize: 24, fontWeight: '800' },
  originHelp: { color: colors.muted, fontSize: 13, lineHeight: 19, marginBottom: 12 },
  moreDistanceOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  moreDistanceOption: { width: '48%', minHeight: 70, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border },
  originFarmOption: { minHeight: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: 13, marginBottom: 8, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  originFarmCopy: { flex: 1 },
  originFarmName: { color: colors.text, fontSize: 15, fontWeight: '700' },
  originFarmStatus: { color: colors.primary, fontSize: 11, fontWeight: '700', marginTop: 4 },
  resetText: { color: colors.muted, fontSize: 16, fontWeight: '600' },
  filterSection: { marginBottom: 12 },
  filterSectionTitle: { color: colors.muted, fontSize: 14, fontWeight: '700', marginBottom: 6 },
  filterPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  filterPill: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 15, borderWidth: 1, borderColor: colors.border, borderRadius: 23, backgroundColor: colors.surface },
  filterPillSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  filterPillDisabled: { opacity: 0.55 },
  filterPillText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  filterPillTextSelected: { color: '#FFFFFF' },
  filterPillTextDisabled: { color: colors.muted },
  workedWithRow: { minHeight: 72, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 16, marginBottom: 20, borderWidth: 1, borderColor: colors.border, borderRadius: 19, backgroundColor: colors.surface },
  workedWithText: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '700' },
  switchTrack: { width: 51, height: 30, justifyContent: 'center', padding: 3, borderRadius: 16, backgroundColor: '#CAD4E1' },
  switchTrackOn: { backgroundColor: colors.primary },
  switchThumb: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#FFFFFF' },
  switchThumbOn: { alignSelf: 'flex-end' },
});
