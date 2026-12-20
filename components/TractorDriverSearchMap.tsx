import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import type { WorkerProfile } from '../api/workers';
import { colors, radii, shadows, spacing } from '../theme';
import { MotionPressable } from './ui';

const Pressable = MotionPressable;

type MapDriver = Pick<WorkerProfile, 'id' | 'name' | 'distanceKm' | 'mapPosition' | 'tractorServiceMode'>;

type Props = {
  farmName: string;
  drivers: MapDriver[];
  onSelectDriver: (driverId: string) => void;
};

function percentage(value: number): `${number}%` {
  return `${value}%`;
}

export default function TractorDriverSearchMap({ farmName, drivers, onSelectDriver }: Props) {
  return <View style={styles.card}>
    <View style={styles.map} accessibilityLabel="Approximate map of nearby tractor drivers">
      {Array.from({ length: 5 }, (_, index) => <View key={`vertical-${index}`} style={[styles.verticalRoad, { left: percentage(index * 25) }]} />)}
      {Array.from({ length: 4 }, (_, index) => <View key={`horizontal-${index}`} style={[styles.horizontalRoad, { top: percentage(index * 33) }]} />)}
      <View style={[styles.marker, styles.farmMarker, { left: '50%', top: '50%' }]} accessible accessibilityLabel={`Farm location: ${farmName}`}>
        <Ionicons name="location" size={27} color={colors.primary} />
      </View>
      {drivers.map((driver) => driver.mapPosition ? <Pressable
        key={driver.id}
        style={[styles.marker, styles.driverMarker, {
          left: percentage(driver.mapPosition.x),
          top: percentage(driver.mapPosition.y),
        }]}
        onPress={() => onSelectDriver(driver.id)}
        accessibilityRole="button"
        accessibilityLabel={`${driver.name}, ${driver.distanceKm === null ? 'distance unavailable' : `${driver.distanceKm} kilometres away`}`}
      >
        <Text style={styles.distancePill}>{driver.distanceKm === null ? 'Nearby' : `${driver.distanceKm} km`}</Text>
        <View style={styles.tractorPin}>
          <Ionicons name="construct-outline" size={22} color={colors.warning} />
        </View>
      </Pressable> : null)}
    </View>
    <View style={styles.footer}>
      <View style={styles.legend}>
        <Ionicons name="location" size={16} color={colors.primary} />
        <Text style={styles.legendText}>Your farm</Text>
        <View style={styles.legendTractor}><Ionicons name="construct-outline" size={13} color={colors.warning} /></View>
        <Text style={styles.legendText}>Drivers</Text>
      </View>
      <Text style={styles.privacy}>Approximate areas only</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  card: { marginBottom: spacing.md, overflow: 'hidden', borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surfaceMuted, ...shadows.card },
  map: { height: 224, overflow: 'hidden', position: 'relative', backgroundColor: colors.surfaceMuted },
  verticalRoad: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: 'rgba(255,255,255,0.9)' },
  horizontalRoad: { position: 'absolute', left: 0, right: 0, height: 2, backgroundColor: 'rgba(255,255,255,0.9)' },
  marker: { position: 'absolute', alignItems: 'center', transform: [{ translateX: -22 }, { translateY: -20 }] },
  farmMarker: { zIndex: 2 },
  driverMarker: { zIndex: 1 },
  distancePill: { paddingHorizontal: 9, paddingVertical: 4, marginBottom: 4, borderRadius: radii.pill, overflow: 'hidden', backgroundColor: colors.text, color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  tractorPin: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radii.md, borderWidth: 2, borderColor: colors.surface, backgroundColor: colors.warningSoft, ...shadows.card },
  footer: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.md, backgroundColor: colors.surface },
  legend: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  legendText: { color: colors.muted, fontSize: 10, fontWeight: '700' },
  legendTractor: { width: 19, height: 19, alignItems: 'center', justifyContent: 'center', marginLeft: 7, borderRadius: radii.sm, backgroundColor: colors.warningSoft },
  privacy: { color: colors.muted, fontSize: 10 },
});
