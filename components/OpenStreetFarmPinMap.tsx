import { useEffect, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import Text from './AppText';
import { MotionPressable } from './ui';
import { colors } from '../theme';

import type { FarmPoint, FarmPinMapProps } from './FarmPinMap';

const INDIA: FarmPoint = { latitude: 20.6, longitude: 78.9 };
const TILE = 256;
function project(point: FarmPoint, zoom: number) {
  const size = TILE * 2 ** zoom;
  const lat = Math.max(-85.0511, Math.min(85.0511, point.latitude)) * Math.PI / 180;
  return { x: (point.longitude + 180) / 360 * size, y: (1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2 * size };
}
function unproject(x: number, y: number, zoom: number): FarmPoint {
  const size = TILE * 2 ** zoom;
  return {
    longitude: ((x / size * 360) % 360 + 360) % 360 - 180,
    latitude: Math.atan(Math.sinh(Math.PI * (1 - 2 * Math.max(0, Math.min(size, y)) / size))) * 180 / Math.PI,
  };
}

// Web map uses standard OpenStreetMap tiles, with attribution. Tiles are loaded
// only for the visible viewport. Native builds use FarmPinMap.native instead.
export default function OpenStreetFarmPinMap({ point, onPointChange }: FarmPinMapProps) {
  const element = useRef<HTMLDivElement>(null);
  const drag = useRef<{ x: number; y: number; center: { x: number; y: number }; moved: boolean } | null>(null);
  const [width, setWidth] = useState(320);
  const [center, setCenter] = useState<FarmPoint>(point ?? INDIA);
  const [zoom, setZoom] = useState(point ? 16 : 5);
  const [tileError, setTileError] = useState(false);
  const [tileLoaded, setTileLoaded] = useState(false);
  const [tileAttempt, setTileAttempt] = useState(0);
  const height = 260;
  useEffect(() => {
    if (!element.current) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element.current);
    return () => observer.disconnect();
  }, []);
  // Recenter when a search result is selected. Map taps and drags are handled
  // locally so moving the pin does not reset the viewport.
  useEffect(() => {
    if (point) { setCenter(point); setZoom((value) => Math.max(value, 16)); }
  }, [point?.latitude, point?.longitude]);
  const origin = project(center, zoom);
  const left = origin.x - width / 2;
  const top = origin.y - height / 2;
  const count = 2 ** zoom;
  const tiles = [];
  for (let x = Math.floor(left / TILE); x <= Math.floor((left + width) / TILE); x++) {
    for (let y = Math.floor(top / TILE); y <= Math.floor((top + height) / TILE); y++) {
      if (y < 0 || y >= count) continue;
      const wrappedX = ((x % count) + count) % count;
      tiles.push(<img key={`${tileAttempt}/${zoom}/${x}/${y}`} alt="" draggable={false}
        onError={() => setTileError(true)} onLoad={() => setTileLoaded(true)}
        src={`https://tile.openstreetmap.org/${zoom}/${wrappedX}/${y}.png`}
        style={{ position: 'absolute', width: TILE, height: TILE, left: x * TILE - left, top: y * TILE - top, pointerEvents: 'none' }} />);
    }
  }
  const pin = point ? project(point, zoom) : null;
  function down(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, y: event.clientY, center: origin, moved: false };
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    if (!start) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (Math.abs(dx) + Math.abs(dy) > 5) start.moved = true;
    if (start.moved) setCenter(unproject(start.center.x - dx, start.center.y - dy, zoom));
  }
  function up(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current;
    drag.current = null;
    if (!start || start.moved) return;
    const rect = event.currentTarget.getBoundingClientRect();
    onPointChange(unproject(left + event.clientX - rect.left, top + event.clientY - rect.top, zoom));
  }
  return <View style={styles.frame}>
    <div ref={element} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null; }}
      role="img" aria-label="Farm map. Search for a village, then tap the map to place the farm pin."
      style={{ position: 'relative', width: '100%', height, overflow: 'hidden', touchAction: 'none', cursor: 'crosshair', background: '#e6edf3' }}>
      {tiles}
      {pin && <div style={{ position: 'absolute', left: pin.x - left - 12, top: pin.y - top - 25, width: 24, height: 24, background: '#2563eb', border: '3px solid white', borderRadius: '50% 50% 50% 0', transform: 'rotate(-45deg)', boxShadow: '0 2px 5px #555', pointerEvents: 'none' }} />}
      <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer"
        onPointerDown={(event) => event.stopPropagation()} style={{ position: 'absolute', bottom: 0, right: 0, background: 'white', color: '#334155', fontSize: 10, padding: '2px 4px' }}>© OpenStreetMap contributors</a>
    </div>
    {tileError && !tileLoaded && <View style={styles.warning}>
      <Text style={styles.hint}>The map could not load. Check your connection and try again.</Text>
      <View style={styles.controls}>
        <MotionPressable accessibilityRole="button" onPress={() => { setTileError(false); setTileAttempt((attempt) => attempt + 1); }}>
          <Text style={styles.buttonText}>Retry map</Text>
        </MotionPressable>
        {point && <MotionPressable accessibilityRole="button" onPress={() => { void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${point.latitude},${point.longitude}`); }}>
          <Text style={styles.buttonText}>Open in Maps</Text>
        </MotionPressable>}
      </View>
    </View>}
    <View style={styles.controls}>
      <Text style={styles.hint}>Drag to move · Tap to place pin</Text>
      <MotionPressable accessibilityRole="button" accessibilityLabel="Zoom out" onPress={() => setZoom((z) => Math.max(3, z - 1))} style={styles.button}><Text style={styles.buttonText}>−</Text></MotionPressable>
      <MotionPressable accessibilityRole="button" accessibilityLabel="Zoom in" onPress={() => setZoom((z) => Math.min(19, z + 1))} style={styles.button}><Text style={styles.buttonText}>+</Text></MotionPressable>
    </View>
  </View>;
}
const styles = StyleSheet.create({
  frame: { borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, backgroundColor: colors.surface },
  hint: { flex: 1, color: colors.muted, fontSize: 12 },
  warning: { color: colors.muted, fontSize: 13, padding: 10, backgroundColor: colors.surface },
  button: { minWidth: 40, minHeight: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  buttonText: { color: colors.primary, fontSize: 22, fontWeight: '700' },
});
