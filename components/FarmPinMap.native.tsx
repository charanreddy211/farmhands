import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';
import type { FarmPinMapProps } from './FarmPinMap';
import Text from './AppText';
import { colors } from '../theme';
import { MotionPressable } from './ui';

export default function FarmPinMap({ point, onPointChange }: FarmPinMapProps) {
  const map = useRef<MapView>(null);
  const [satellite, setSatellite] = useState(true);
  const [mapReady, setMapReady] = useState(false);
  useEffect(() => {
    if (mapReady && point) map.current?.animateCamera({ center: point, zoom: 16 }, { duration: 250 });
  }, [mapReady, point?.latitude, point?.longitude]);
  return <View style={styles.frame}>
    <MapView ref={map} provider={PROVIDER_GOOGLE} style={styles.map} mapType={satellite ? 'hybrid' : 'standard'} onMapReady={() => setMapReady(true)}
      initialRegion={{ ...(point ?? { latitude: 20.6, longitude: 78.9 }), latitudeDelta: point ? 0.02 : 18, longitudeDelta: point ? 0.02 : 18 }}
      onPress={(event) => onPointChange(event.nativeEvent.coordinate)}>
      {point && <Marker coordinate={point} title="Farm pin" draggable
        onDragEnd={(event) => onPointChange(event.nativeEvent.coordinate)} />}
    </MapView>
    <Text style={styles.hint}>Tap the map or drag the pin to your field.</Text>
    <View style={styles.modes}>
      {(['Map', 'Satellite'] as const).map((mode) => <MotionPressable key={mode} accessibilityRole="button"
        accessibilityState={{ selected: satellite === (mode === 'Satellite') }}
        style={[styles.mode, satellite === (mode === 'Satellite') && styles.selected]}
        onPress={() => setSatellite(mode === 'Satellite')}><Text style={styles.modeText}>{mode}</Text></MotionPressable>)}
    </View>
  </View>;
}
const styles = StyleSheet.create({
  frame: { borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  map: { width: '100%', height: 260 },
  hint: { color: colors.muted, fontSize: 12, padding: 10, backgroundColor: colors.surface },
  modes: { flexDirection: 'row', gap: 8, padding: 8, backgroundColor: colors.surface },
  mode: { paddingHorizontal: 14, minHeight: 40, justifyContent: 'center', borderRadius: 20, backgroundColor: colors.primarySoft },
  selected: { backgroundColor: '#cce0ff' },
  modeText: { color: colors.primary, fontWeight: '700', fontSize: 13 },
});
