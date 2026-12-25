import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import MapLibreFarmPinMap from './MapLibreFarmPinMap';
import OpenStreetFarmPinMap from './OpenStreetFarmPinMap';
import Text from './AppText';
import { MotionPressable } from './ui';
import { colors } from '../theme';

export type FarmPoint = { latitude: number; longitude: number };
export type FarmPinMapProps = { point: FarmPoint | null; onPointChange: (point: FarmPoint) => void };

export default function FarmPinMap(props: FarmPinMapProps) {
  const [fallback, setFallback] = useState(false);
  const [attempt, setAttempt] = useState(0);
  if (fallback) return <View>
    <OpenStreetFarmPinMap {...props} />
    <MotionPressable accessibilityRole="button" style={styles.retry} onPress={() => { setAttempt((n) => n + 1); setFallback(false); }}>
      <Text style={styles.link}>Retry main map</Text>
    </MotionPressable>
  </View>;
  return <MapLibreFarmPinMap key={attempt} {...props} onFailure={() => setFallback(true)} />;
}

const styles = StyleSheet.create({
  retry: { padding: 12, alignItems: 'center' },
  link: { color: colors.primary, fontWeight: '700' },
});
