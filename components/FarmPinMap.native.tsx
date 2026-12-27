import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Linking, PanResponder, StyleSheet, View } from 'react-native';
import type { FarmPoint, FarmPinMapProps } from './FarmPinMap';
import Text from './AppText';
import { MotionPressable } from './ui';
import { colors } from '../theme';

const TILE = 256;
const HEIGHT = 260;
const INDIA: FarmPoint = { latitude: 20.6, longitude: 78.9 };
type Pixel = { x: number; y: number };

function project(point: FarmPoint, zoom: number): Pixel {
  const size = TILE * 2 ** zoom;
  const lat = Math.max(-85.0511, Math.min(85.0511, point.latitude)) * Math.PI / 180;
  return { x: (point.longitude + 180) / 360 * size, y: (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2 * size };
}

function unproject(pixel: Pixel, zoom: number): FarmPoint {
  const size = TILE * 2 ** zoom;
  const y = Math.max(0, Math.min(size, pixel.y));
  return {
    longitude: ((pixel.x / size * 360) % 360 + 360) % 360 - 180,
    latitude: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))) * 180 / Math.PI,
  };
}

// Avoid mounting the Android Google Maps SDK without a native API key. A missing
// key can terminate the process before React can display an error. Only the
// visible OpenStreetMap tiles are requested here.
export default function FarmPinMap({ point, onPointChange }: FarmPinMapProps) {
  const [width, setWidth] = useState(320);
  const [center, setCenter] = useState<FarmPoint>(point ?? INDIA);
  const [zoom, setZoom] = useState(point ? 16 : 5);
  const [tileError, setTileError] = useState(false);
  const [tileAttempt, setTileAttempt] = useState(0);
  const emitted = useRef<FarmPoint | null>(null);
  const dragOrigin = useRef<Pixel>({ x: 0, y: 0 });
  const latest = useRef({ center, zoom, width, onPointChange });
  latest.current = { center, zoom, width, onPointChange };

  useEffect(() => {
    if (!point) return;
    if (emitted.current?.latitude === point.latitude && emitted.current.longitude === point.longitude) {
      emitted.current = null;
      return;
    }
    setCenter(point);
    setZoom(16);
    setTileError(false);
  }, [point?.latitude, point?.longitude]);

  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onPanResponderGrant: () => {
      dragOrigin.current = project(latest.current.center, latest.current.zoom);
    },
    onPanResponderMove: (_, gesture) => {
      const { zoom: currentZoom } = latest.current;
      setCenter(unproject({ x: dragOrigin.current.x - gesture.dx, y: dragOrigin.current.y - gesture.dy }, currentZoom));
    },
    onPanResponderRelease: (event, gesture) => {
      if (Math.abs(gesture.dx) + Math.abs(gesture.dy) > 6) return;
      const { zoom: currentZoom, width: currentWidth, onPointChange: change } = latest.current;
      const next = unproject({
        x: dragOrigin.current.x - currentWidth / 2 + event.nativeEvent.locationX,
        y: dragOrigin.current.y - HEIGHT / 2 + event.nativeEvent.locationY,
      }, currentZoom);
      emitted.current = next;
      change(next);
    },
  }), []);

  const origin = project(center, zoom);
  const left = origin.x - width / 2;
  const top = origin.y - HEIGHT / 2;
  const count = 2 ** zoom;
  const tiles = [];
  for (let x = Math.floor(left / TILE); x <= Math.floor((left + width) / TILE); x++) {
    for (let y = Math.floor(top / TILE); y <= Math.floor((top + HEIGHT) / TILE); y++) {
      if (y < 0 || y >= count) continue;
      const wrappedX = ((x % count) + count) % count;
      const uri = `https://tile.openstreetmap.org/${zoom}/${wrappedX}/${y}.png`;
      tiles.push(<Image key={`${tileAttempt}/${zoom}/${x}/${y}`} resizeMode="stretch"
        source={{ uri, headers: { 'User-Agent': 'Farmhands/1.0 (farm pin map)' } }}
        onError={() => setTileError(true)}
        style={[styles.tile, { left: x * TILE - left, top: y * TILE - top }]} />);
    }
  }
  const pin = point ? project(point, zoom) : null;
  function changeZoom(delta: number) {
    setTileError(false);
    setZoom(value => Math.max(3, Math.min(19, value + delta)));
  }

  return <View style={styles.frame}>
    <View style={styles.viewport} onLayout={event => setWidth(event.nativeEvent.layout.width)} {...pan.panHandlers}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {tiles}
        {pin && <View style={[styles.pin, { left: pin.x - left - 11, top: pin.y - top - 22 }]} />}
      </View>
    </View>
    <View style={styles.controls}>
      <Text style={styles.hint}>Drag to move · Tap to place pin</Text>
      <MotionPressable accessibilityRole="button" accessibilityLabel="Zoom out" onPress={() => changeZoom(-1)} style={styles.button}><Text style={styles.buttonText}>−</Text></MotionPressable>
      <MotionPressable accessibilityRole="button" accessibilityLabel="Zoom in" onPress={() => changeZoom(1)} style={styles.button}><Text style={styles.buttonText}>+</Text></MotionPressable>
    </View>
    <MotionPressable accessibilityRole="link" onPress={() => { void Linking.openURL('https://www.openstreetmap.org/copyright').catch(() => {}); }}>
      <Text style={styles.credit}>© OpenStreetMap contributors</Text>
    </MotionPressable>
    {tileError && <View style={styles.controls}><Text style={styles.hint}>Map tiles could not load. Check your connection.</Text>
      <MotionPressable accessibilityRole="button" onPress={() => { setTileError(false); setTileAttempt(n => n + 1); }} style={styles.button}>
        <Text style={styles.retry}>Retry</Text></MotionPressable></View>}
  </View>;
}

const styles = StyleSheet.create({
  frame: { borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  viewport: { width: '100%', height: HEIGHT, overflow: 'hidden', backgroundColor: '#e6edf3' },
  tile: { position: 'absolute', width: TILE, height: TILE },
  pin: { position: 'absolute', width: 22, height: 22, borderRadius: 11, backgroundColor: colors.primary, borderColor: '#fff', borderWidth: 3 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, backgroundColor: colors.surface },
  hint: { flex: 1, color: colors.muted, fontSize: 12 },
  credit: { color: colors.muted, fontSize: 11, textAlign: 'right', paddingHorizontal: 8, paddingBottom: 6 },
  button: { minWidth: 40, minHeight: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  buttonText: { color: colors.primary, fontSize: 22, fontWeight: '700' },
  retry: { color: colors.primary, fontSize: 13, fontWeight: '700', paddingHorizontal: 8 },
});
