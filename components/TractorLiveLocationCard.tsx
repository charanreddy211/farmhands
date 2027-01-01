import { AppState, Platform } from 'react-native';
import NativeRouteMap from './NativeRouteMap';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Circle, Line, Path, Rect } from 'react-native-svg';
import Text from './AppText';
import { fetchBookingDetails } from '../api/requests';
import { colors } from '../theme';
import { MotionPressable } from './ui';

const Pressable = MotionPressable;

type Props = {
  requestId: string;
  workerId: string;
  userId: string;
};

function locationTime(value: string): string {
  return new Date(value).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function mapPoint(latitude: number, longitude: number, bounds: {
  minLatitude: number;
  maxLatitude: number;
  minLongitude: number;
  maxLongitude: number;
}) {
  const longitudeRange = Math.max(bounds.maxLongitude - bounds.minLongitude, 0.00001);
  const latitudeRange = Math.max(bounds.maxLatitude - bounds.minLatitude, 0.00001);
  return {
    x: 28 + ((longitude - bounds.minLongitude) / longitudeRange) * 264,
    y: 28 + ((bounds.maxLatitude - latitude) / latitudeRange) * 164,
  };
}

function decodePolyline(encoded: string): Array<{ latitude: number; longitude: number }> {
  const points: Array<{ latitude: number; longitude: number }> = [];
  let index = 0;
  let latitude = 0;
  let longitude = 0;
  while (index < encoded.length) {
    let shift = 0;
    let result = 0;
    let byte = 0;
    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    latitude += (result & 1) ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      if (index >= encoded.length) return points;
      byte = encoded.charCodeAt(index++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    longitude += (result & 1) ? ~(result >> 1) : result >> 1;
    points.push({ latitude: latitude / 1e5, longitude: longitude / 1e5 });
  }
  return points;
}

function RoutePreview({ driver, farm, routePolyline }: {
  driver: { latitude: number; longitude: number };
  farm: { latitude: number; longitude: number };
  routePolyline?: string | null;
}) {
  const routePoints = routePolyline ? decodePolyline(routePolyline) : [];
  if (Platform.OS !== 'web') return <NativeRouteMap driver={driver} farm={farm} routePoints={routePoints} />;
  const allPoints = [driver, farm, ...routePoints];
  const bounds = {
    minLatitude: Math.min(...allPoints.map((point) => point.latitude)),
    maxLatitude: Math.max(...allPoints.map((point) => point.latitude)),
    minLongitude: Math.min(...allPoints.map((point) => point.longitude)),
    maxLongitude: Math.max(...allPoints.map((point) => point.longitude)),
  };
  const driverPoint = mapPoint(driver.latitude, driver.longitude, bounds);
  const farmPoint = mapPoint(farm.latitude, farm.longitude, bounds);
  const pathPoints = routePoints.length > 1 ? routePoints : [driver, farm];
  const path = pathPoints.map((point, index) => {
    const mapped = mapPoint(point.latitude, point.longitude, bounds);
    return `${index === 0 ? 'M' : 'L'} ${mapped.x} ${mapped.y}`;
  }).join(' ');

  return <View style={styles.mapPreview} accessibilityLabel="Approximate live route from the tractor to the farm">
    <Svg width="100%" height="100%" viewBox="0 0 320 220">
      <Rect x="0" y="0" width="320" height="220" rx="18" fill="#E8EEF7" />
      {[40, 80, 120, 160, 200, 240, 280].map((x) => <Line key={`v-${x}`} x1={x} y1="0" x2={x} y2="220" stroke="#FFFFFF" strokeWidth="1.5" />)}
      {[40, 80, 120, 160, 200].map((y) => <Line key={`h-${y}`} x1="0" y1={y} x2="320" y2={y} stroke="#FFFFFF" strokeWidth="1.5" />)}
      <Path d={path} fill="none" stroke="#2864F0" strokeWidth="4" strokeLinecap="round" />
      <Circle cx={farmPoint.x} cy={farmPoint.y} r="11" fill="#FFFFFF" />
      <Circle cx={farmPoint.x} cy={farmPoint.y} r="7" fill="#2864F0" />
      <Circle cx={driverPoint.x} cy={driverPoint.y} r="13" fill="#FFFFFF" />
      <Circle cx={driverPoint.x} cy={driverPoint.y} r="9" fill="#2864F0" />
    </Svg>
    <View style={[styles.mapPinLabel, { left: `${(driverPoint.x / 320) * 100}%`, top: `${(driverPoint.y / 220) * 100}%` }]}>
      <Ionicons name="car-outline" size={14} color="#A64B00" />
    </View>
    <View style={[styles.farmPinLabel, { left: `${(farmPoint.x / 320) * 100}%`, top: `${(farmPoint.y / 220) * 100}%` }]}>
      <Ionicons name="location" size={16} color={colors.primary} />
    </View>
  </View>;
}

export default function TractorLiveLocationCard({ requestId, workerId, userId }: Props) {
  const [liveLocation, setLiveLocation] = useState<Awaited<ReturnType<typeof fetchBookingDetails>>['tractorLiveLocation']>(null);
  const [progress, setProgress] = useState<Awaited<ReturnType<typeof fetchBookingDetails>>['booking']['tractorProgress']>('accepted');
  const [bookingStatus, setBookingStatus] = useState<Awaited<ReturnType<typeof fetchBookingDetails>>['booking']['status'] | null>(null);
  const [driverName, setDriverName] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [mapError, setMapError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    let refreshing = false;
    let foreground = AppState.currentState !== 'background' && AppState.currentState !== 'inactive';
    let finished = false;
    setLoading(true);
    setLiveLocation(null);
    setBookingStatus(null);
    setError('');
    setMapError('');
    const refresh = async () => {
      if (refreshing || !active || !foreground || finished) return;
      refreshing = true;
      try {
        const details = await fetchBookingDetails(requestId, workerId, userId);
        if (active && foreground) {
          setLiveLocation(details.tractorLiveLocation);
          setProgress(details.booking.tractorProgress);
          setBookingStatus(details.booking.status);
          setDriverName(details.worker.name);
          setError('');
          finished = details.booking.status !== 'confirmed';
        }
      } catch (refreshError) {
        if (active && foreground) {
          setLiveLocation(null);
          setError(refreshError instanceof Error ? refreshError.message : 'Could not refresh the live location.');
        }
      } finally {
        refreshing = false;
        if (active && foreground) setLoading(false);
      }
    };
    void refresh();
    const interval = setInterval(() => { void refresh(); }, 10000);
    const subscription = AppState.addEventListener('change', (state) => {
      foreground = state === 'active';
      if (foreground) void refresh();
      else setLiveLocation(null);
    });
    return () => {
      active = false;
      clearInterval(interval);
      subscription.remove();
    };
  }, [requestId, userId, workerId, retry]);

  async function openMap() {
    if (!liveLocation?.driverLocation || !liveLocation.farmLocation) return;
    const { latitude: driverLatitude, longitude: driverLongitude } = liveLocation.driverLocation;
    const { latitude: farmLatitude, longitude: farmLongitude } = liveLocation.farmLocation;
    const url = `https://www.google.com/maps/dir/?api=1&origin=${driverLatitude},${driverLongitude}&destination=${farmLatitude},${farmLongitude}`;
    setMapError('');
    try {
      await Linking.openURL(url);
    } catch (openError) {
      setMapError(openError instanceof Error ? openError.message : 'Could not open the map.');
    }
  }

  const driverLocation = liveLocation?.trackingActive ? liveLocation.driverLocation : null;
  const farmLocation = liveLocation?.farmLocation;
  const canOpenMap = liveLocation?.trackingActive && driverLocation && farmLocation;
  const currentProgress = progress ?? 'accepted';
  const completed = bookingStatus === 'completed';
  const progressTitle = completed ? 'Job completed'
    : currentProgress === 'on_the_way' ? `${driverName || 'Your driver'} is on the way`
      : currentProgress === 'arrived' ? `${driverName || 'Your driver'} has arrived`
        : currentProgress === 'working' ? 'Work is in progress'
          : `${driverName || 'Tractor booking'} confirmed`;
  const isFarmer = userId !== workerId;
  const routeSeconds = liveLocation?.routeDurationSeconds;
  const routeMinutes = typeof routeSeconds === 'number' && Number.isFinite(routeSeconds) && routeSeconds >= 0 ? Math.max(1, Math.ceil(routeSeconds / 60)) : null;
  if (bookingStatus === 'cancelled') return null;
  if (!bookingStatus && loading) return <View style={styles.card}><View style={styles.loading}>
    <ActivityIndicator size="small" color={colors.primary} /><Text style={styles.info}>Getting the latest location…</Text>
  </View></View>;
  if (!bookingStatus && error) return <View style={styles.card}><View style={styles.errorRow}>
    <Text style={styles.error} accessibilityRole="alert">{error}</Text>
    <Pressable style={styles.retryButton} onPress={() => setRetry((value) => value + 1)} accessibilityRole="button">
      <Text style={styles.retryText}>Retry</Text>
    </Pressable>
  </View></View>;

  return <View style={styles.card}>
    <View style={styles.heading}>
      <View style={styles.icon}><Ionicons name="navigate-outline" size={18} color={colors.primary} /></View>
      <View style={styles.headingCopy}>
        <Text style={styles.title}>{progressTitle}</Text>
        <Text style={styles.subtitle}>{completed ? 'This booking is complete.' : isFarmer
          ? `Your farm location is shared with ${driverName || 'your driver'}`
          : 'Keep Farmhands open while travelling to share your location'}</Text>
      </View>
      {liveLocation?.trackingActive && driverLocation && !completed && <View style={styles.liveBadge}><View style={styles.liveDot} /><Text style={styles.liveText}>LIVE</Text></View>}
    </View>
    {!completed && driverLocation && farmLocation && <View style={styles.mapTapArea}><RoutePreview driver={driverLocation} farm={farmLocation} routePolyline={liveLocation?.routePolyline} /></View>}
    {!completed && Platform.OS !== 'web' && driverLocation && farmLocation && <Text style={styles.mapCaption}>Red pin: tractor   Green pin: farmland</Text>}
    {liveLocation?.trackingActive && !driverLocation && farmLocation && !completed && <View style={styles.waitingMap} accessibilityLabel="Waiting for the driver's live location">
      <Ionicons name="map-outline" size={28} color={colors.primary} />
      <Text style={styles.waitingMapTitle}>Live map is ready</Text>
      <Text style={styles.waitingMapText}>The driver’s location is not available yet.</Text>
    </View>}
    {loading && !driverLocation
      ? <View style={styles.loading}><ActivityIndicator size="small" color={colors.primary} /><Text style={styles.info}>Getting the latest location…</Text></View>
      : completed ? <Text style={styles.info}>Live tracking has ended.</Text> : liveLocation?.trackingActive
        ? <>
          <View style={styles.locationRow}>
            <Ionicons name="car-outline" size={18} color={colors.primary} />
            <Text style={styles.info}>{driverLocation
              ? `${liveLocation.trackingActive ? 'Driver location updated' : 'Last driver location'} ${locationTime(driverLocation.updatedAt)}`
              : 'Waiting for the driver’s GPS location…'}</Text>
          </View>
          <View style={styles.locationRow}>
            <Ionicons name="location-outline" size={18} color={colors.primary} />
            <Text style={styles.info}>{farmLocation ? 'Farmer’s selected farm pin is ready' : 'Add a farm map pin to show the destination'}</Text>
          </View>
          <Text style={styles.mapCaption}>{liveLocation?.routePolyline
            ? 'Google road route'
            : 'Road route unavailable'}</Text>
            {isFarmer && currentProgress === 'on_the_way' && <Text style={styles.info}>{routeMinutes !== null ? `Estimated driving time: ~${routeMinutes} min. Tractor may take longer.` : 'Estimated time unavailable'}</Text>}
          <Pressable style={[styles.mapButton, !canOpenMap && styles.disabled]} onPress={() => { void openMap(); }} disabled={!canOpenMap} accessibilityRole="button">
            <Ionicons name="map-outline" size={18} color={canOpenMap ? '#FFFFFF' : colors.muted} />
            <Text style={[styles.mapButtonText, !canOpenMap && styles.disabledText]}>View both locations on map</Text>
          </Pressable>
        </>
        : <Text style={styles.info}>Live location is available after the driver accepts and while the booked hours are active.</Text>}
    {!!error && <View style={styles.errorRow}>
      <Text style={styles.error} accessibilityRole="alert">{error}</Text>
      <Pressable style={styles.retryButton} onPress={() => setRetry((value) => value + 1)} disabled={loading} accessibilityRole="button">
        <Text style={styles.retryText}>Retry</Text>
      </Pressable>
    </View>}
    {!!mapError && <Text style={styles.error} accessibilityRole="alert">{mapError}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  card: { padding: 15, marginTop: 12, marginBottom: 12, borderRadius: 20, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  heading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, marginBottom: 10 },
  icon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: colors.primarySoft },
  mapTapArea: { padding: 3, marginBottom: 8, borderRadius: 20, borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.primarySoft },
  mapPreview: { width: '100%', height: 210, position: 'relative', overflow: 'hidden', borderRadius: 16, marginBottom: 0 },
  mapTapLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 36 },
  mapTapText: { color: colors.primary, fontSize: 11, fontWeight: '800' },
  waitingMap: { alignItems: 'center', justifyContent: 'center', minHeight: 150, padding: 18, marginBottom: 8, borderRadius: 18, borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.primarySoft },
  waitingMapTitle: { color: colors.text, fontSize: 15, fontWeight: '800', marginTop: 7 },
  waitingMapText: { maxWidth: 260, color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 4 },
  mapPinLabel: { position: 'absolute', width: 28, height: 28, alignItems: 'center', justifyContent: 'center', marginLeft: -14, marginTop: -14, borderRadius: 9, backgroundColor: '#FFF4D6', borderWidth: 1, borderColor: '#F6D48B' },
  farmPinLabel: { position: 'absolute', width: 28, height: 28, alignItems: 'center', justifyContent: 'center', marginLeft: -14, marginTop: -14, borderRadius: 14, backgroundColor: '#FFFFFF' },
  progressSteps: { flexDirection: 'row', gap: 5, marginTop: 3, marginBottom: 12 },
  progressStep: { flex: 1, gap: 5 },
  progressRail: { height: 5, borderRadius: 3, backgroundColor: colors.border },
  progressRailActive: { backgroundColor: colors.primary },
  progressLabel: { color: colors.muted, fontSize: 8, lineHeight: 11, textAlign: 'center' },
  progressLabelActive: { color: colors.text, fontWeight: '700' },
  headingCopy: { flex: 1, flexBasis: 120, minWidth: 0 },
  title: { color: colors.text, fontSize: 14, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 11, marginTop: 2 },
  liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 5, borderRadius: 12, backgroundColor: colors.successSoft },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.success },
  liveText: { color: colors.success, fontSize: 9, fontWeight: '800' },
  locationRow: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 7 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  info: { flex: 1, color: colors.muted, fontSize: 12, lineHeight: 18 },
  mapButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 8, borderRadius: 22, backgroundColor: colors.primary },
  mapButtonText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  mapCaption: { color: colors.muted, fontSize: 10, lineHeight: 15, marginTop: 7 },
  disabled: { backgroundColor: colors.border },
  disabledText: { color: colors.muted },
  errorRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 7 },
  error: { flex: 1, color: colors.danger, fontSize: 11, lineHeight: 16 },
  retryButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 11, borderRadius: 16, backgroundColor: colors.dangerSoft },
  retryText: { color: colors.danger, fontSize: 11, fontWeight: '800' },
});
