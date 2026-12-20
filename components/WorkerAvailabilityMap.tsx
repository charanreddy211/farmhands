import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import type { WorkerProfile } from '../api/workers';
import { colors, radii, shadows, spacing } from '../theme';
import { MotionPressable } from './ui';

const Pressable = MotionPressable;

type Props = {
  locationLabel: string;
  workers: Array<Pick<WorkerProfile, 'id' | 'name' | 'distanceKm' | 'mapPosition'>>;
  onSelectWorker: (workerId: string) => void;
};

function percentage(value: number): `${number}%` {
  return `${value}%`;
}

export default function WorkerAvailabilityMap({ locationLabel, workers, onSelectWorker }: Props) {
  const locatedWorkers = workers.filter((worker) => worker.mapPosition);
  if (!locatedWorkers.length) return null;
  return <View style={styles.card}>
    <View style={styles.header}>
      <View style={styles.headerCopy}>
        <Text style={styles.title}>Available nearby</Text>
        <Text style={styles.subtitle}>Approximate areas around {locationLabel}</Text>
      </View>
      <View style={styles.liveBadge}><View style={styles.liveDot} /><Text style={styles.liveText}>FREE NOW</Text></View>
    </View>
    <View style={styles.map} accessibilityLabel="Approximate map of available workers">
      {Array.from({ length: 5 }, (_, index) => <View key={`vertical-${index}`} style={[styles.verticalRoad, { left: percentage(index * 25) }]} />)}
      {Array.from({ length: 4 }, (_, index) => <View key={`horizontal-${index}`} style={[styles.horizontalRoad, { top: percentage(index * 33) }]} />)}
      <View style={[styles.marker, styles.farmMarker, { left: '50%', top: '50%' }]} accessible accessibilityLabel={`Farm location: ${locationLabel}`}>
        <Ionicons name="location" size={29} color={colors.primary} />
      </View>
      {locatedWorkers.map((worker) => <Pressable
        key={worker.id}
        style={({ pressed }) => [styles.marker, styles.workerMarker, pressed && styles.pressed, { left: percentage(worker.mapPosition!.x), top: percentage(worker.mapPosition!.y) }]}
        onPress={() => onSelectWorker(worker.id)}
        accessibilityRole="button"
        accessibilityLabel={`${worker.name}, ${worker.distanceKm === null ? 'distance unavailable' : `${worker.distanceKm} kilometres away`}`}
      >
        <Text style={styles.distancePill}>{worker.distanceKm === null ? 'Nearby' : `${worker.distanceKm} km`}</Text>
        <View style={styles.workerPin}><Ionicons name="people-outline" size={20} color={colors.primary} /></View>
      </Pressable>)}
    </View>
    <View style={styles.footer}>
      <View style={styles.legend}><Ionicons name="location" size={16} color={colors.primary} /><Text style={styles.legendText}>Your farm</Text><View style={styles.legendWorker}><Ionicons name="people-outline" size={13} color={colors.primary} /></View><Text style={styles.legendText}>Workers</Text></View>
      <Text style={styles.privacy}>Approximate only</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  card: { marginBottom: spacing.lg, overflow: 'hidden', borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.lg },
  headerCopy: { flex: 1 },
  title: { color: colors.text, fontSize: 16, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 11, lineHeight: 16, marginTop: 2 },
  liveBadge: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 8, paddingVertical: 5, borderRadius: radii.pill, backgroundColor: colors.successSoft },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.success },
  liveText: { color: colors.success, fontSize: 9, fontWeight: '800' },
  map: { height: 224, overflow: 'hidden', position: 'relative', backgroundColor: '#E8EEF8' },
  verticalRoad: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: 'rgba(255,255,255,0.9)' },
  horizontalRoad: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: 'rgba(255,255,255,0.9)' },
  marker: { position: 'absolute', alignItems: 'center', transform: [{ translateX: -22 }, { translateY: -20 }] },
  farmMarker: { zIndex: 2 },
  workerMarker: { zIndex: 1 },
  distancePill: { paddingHorizontal: 9, paddingVertical: 4, marginBottom: 4, borderRadius: radii.pill, overflow: 'hidden', backgroundColor: colors.text, color: '#FFFFFF', fontSize: 10, fontWeight: '800' },
  workerPin: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: radii.md, borderWidth: 2, borderColor: colors.surface, backgroundColor: colors.primarySoft, ...shadows.card },
  footer: { minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, backgroundColor: colors.surface },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendText: { color: colors.muted, fontSize: 10, fontWeight: '700' },
  legendWorker: { width: 19, height: 19, alignItems: 'center', justifyContent: 'center', marginLeft: 7, borderRadius: 7, backgroundColor: colors.primarySoft },
  privacy: { color: colors.muted, fontSize: 10 },
  pressed: { transform: [{ scale: 0.98 }] },
});
