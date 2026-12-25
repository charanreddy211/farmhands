import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as libre from 'maplibre-gl';
import type { Map as LibreMap, Marker as LibreMarker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import type { FarmPinMapProps, FarmPoint } from './FarmPinMap';
import Text from './AppText';
import { MotionPressable } from './ui';
import { colors } from '../theme';

const STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
const IMAGERY_TOKEN = process.env.EXPO_PUBLIC_ARCGIS_IMAGERY_TOKEN?.trim();
const IMAGERY_TILES = IMAGERY_TOKEN
  ? `https://ibasemaps-api.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}?token=${encodeURIComponent(IMAGERY_TOKEN)}`
  : 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg';
const IMAGERY_CREDIT = IMAGERY_TOKEN
  ? 'Esri, Maxar, Earthstar Geographics, and the GIS User Community'
  : 'Sentinel-2 cloudless 2016 by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)';
const INDIA: [number, number] = [78.9, 20.6];
const toLngLat = (point: FarmPoint): [number, number] => [point.longitude, point.latitude];

export default function MapLibreFarmPinMap({ point, onPointChange, onFailure }: FarmPinMapProps & { onFailure: () => void }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<LibreMap | null>(null);
  const marker = useRef<LibreMarker | null>(null);
  const markerClass = useRef<typeof import('maplibre-gl')['Marker'] | null>(null);
  const originalVisibility = useRef(new Map<string, 'visible' | 'none'>());
  const latest = useRef({ point, onPointChange, onFailure });
  latest.current = { point, onPointChange, onFailure };
  const emitted = useRef<FarmPoint | null>(null);
  const [ready, setReady] = useState(false);
  const [satellite, setSatellite] = useState(true);
  const [imageryError, setImageryError] = useState(false);

  function select(next: FarmPoint) {
    emitted.current = next;
    latest.current.onPointChange(next);
  }

  useEffect(() => {
    let cancelled = false;
    let loaded = false;
    let errors = 0;
    let imageryErrors = 0;
    const timeout = window.setTimeout(() => { if (!loaded && !cancelled) latest.current.onFailure(); }, 20000);
    function initialize() {
      try {
        if (cancelled || !container.current) return;
        markerClass.current = libre.Marker;
        const initial = latest.current.point;
        const instance = new libre.Map({
          container: container.current, style: STYLE_URL,
          center: initial ? toLngLat(initial) : INDIA, zoom: initial ? (IMAGERY_TOKEN ? 17 : 14) : 5,
          attributionControl: false,
        });
        map.current = instance;
        instance.addControl(new libre.NavigationControl({ showCompass: false }), 'top-right');
        instance.on('error', (event) => {
          console.warn('[Farmhands] Map resource failed', { source: 'sourceId' in event ? event.sourceId : 'map', message: event.error?.name ?? 'Map error' });
          if ('sourceId' in event && event.sourceId === 'farm-imagery') {
            if (++imageryErrors >= 3 && !cancelled) { setSatellite(false); setImageryError(true); }
          } else if (++errors >= 4 && !cancelled) latest.current.onFailure();
        });
        instance.on('click', (event) => select({ latitude: event.lngLat.lat, longitude: event.lngLat.lng }));
        instance.on('load', () => {
          loaded = true;
          window.clearTimeout(timeout);
          if (cancelled) return;
          // Give agricultural land and vegetation a softer, readable green.
          for (const layer of instance.getStyle().layers) {
            if (layer.type === 'background') instance.setPaintProperty(layer.id, 'background-color', '#dcebcf');
            if (layer.type === 'fill' && 'source-layer' in layer && layer['source-layer'] && ['landuse', 'landcover'].includes(layer['source-layer'])) {
              const filter = JSON.stringify(layer.filter ?? '').toLowerCase();
              if (/farmland|agriculture|grass|meadow|forest|wood/.test(filter)) {
                instance.setPaintProperty(layer.id, 'fill-color', /forest|wood/.test(filter) ? '#b2d6a0' : '#d0e5b4');
              }
            }
          }
          setReady(true);
        });
      } catch (error) {
        if (!cancelled) {
          console.warn('[Farmhands] Map initialization failed', error instanceof Error ? error.message.replace(/token=[^&\s]+/g, 'token=[redacted]') : 'Unknown error');
          latest.current.onFailure();
        }
      }
    }
    initialize();
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      marker.current?.remove();
      marker.current = null;
      map.current?.remove();
      map.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready || !map.current || !markerClass.current) return;
    const instance = map.current;
    if (!point) { marker.current?.remove(); marker.current = null; return; }
    if (!marker.current) {
      const pin = new markerClass.current({ color: '#2563eb', draggable: true }).setLngLat(toLngLat(point)).addTo(instance);
      pin.on('dragend', () => {
        const location = pin.getLngLat();
        select({ latitude: location.lat, longitude: location.lng });
      });
      marker.current = pin;
    } else marker.current.setLngLat(toLngLat(point));
    const fromMap = emitted.current && emitted.current.latitude === point.latitude && emitted.current.longitude === point.longitude;
    emitted.current = null;
    if (!fromMap) instance.easeTo({ center: toLngLat(point), zoom: Math.max(instance.getZoom(), IMAGERY_TOKEN ? 17 : 14), duration: 250 });
  }, [ready, point?.latitude, point?.longitude]);

  useEffect(() => {
    const instance = map.current;
    if (!ready || !instance) return;
    const layers = instance.getStyle().layers.filter((layer) => layer.id !== 'farm-imagery');
    if (!instance.getSource('farm-imagery')) {
      instance.addSource('farm-imagery', {
        type: 'raster', tileSize: 256,
        tiles: [IMAGERY_TILES],
        ...(IMAGERY_TOKEN ? {} : { maxzoom: 14 }),
        attribution: IMAGERY_CREDIT,
      });
      instance.addLayer({ id: 'farm-imagery', type: 'raster', source: 'farm-imagery', layout: { visibility: 'none' } }, layers.find((layer) => layer.type === 'symbol')?.id);
    }
    instance.setLayoutProperty('farm-imagery', 'visibility', satellite ? 'visible' : 'none');
    // Keep place labels above the imagery and restore the original map when switching back.
    for (const layer of layers) {
      if (layer.type === 'symbol' && 'text-field' in (layer.layout ?? {})) {
        instance.setPaintProperty(layer.id, 'text-color', satellite ? '#ffffff' : '#34433c');
        instance.setPaintProperty(layer.id, 'text-halo-color', satellite ? '#243528' : '#ffffff');
        instance.setPaintProperty(layer.id, 'text-halo-width', 1.5);
      }
      if (layer.type === 'background' || layer.type === 'symbol') continue;
      const original = originalVisibility.current.get(layer.id);
      if (!originalVisibility.current.has(layer.id)) originalVisibility.current.set(layer.id, instance.getLayoutProperty(layer.id, 'visibility') === 'none' ? 'none' : 'visible');
      instance.setLayoutProperty(layer.id, 'visibility', satellite ? 'none' : original ?? originalVisibility.current.get(layer.id));
    }
  }, [ready, satellite]);

  return <View style={styles.frame}>
    <div ref={container} style={{ width: '100%', height: 300, background: '#dcebcf' }} aria-label="Farm map" />
    {!ready && <Text style={styles.hint}>Loading map…</Text>}
    {ready && <View style={styles.footer}>
      <Text style={styles.hint}>Tap the field or drag the pin.</Text>
      <View style={styles.switcher}>
        {(['Map', 'Satellite'] as const).map((mode) => <MotionPressable key={mode} accessibilityRole="button"
          accessibilityState={{ selected: satellite === (mode === 'Satellite') }}
          style={[styles.mode, satellite === (mode === 'Satellite') && styles.selected]}
          onPress={() => { setImageryError(false); setSatellite(mode === 'Satellite'); }}>
          <Text style={styles.modeText}>{mode}</Text>
        </MotionPressable>)}
      </View>
    </View>}
    {ready && satellite && !IMAGERY_TOKEN && <Text style={styles.hint}>2016 satellite imagery · Detail is limited at high zoom.</Text>}
    {imageryError && <Text style={styles.hint}>Satellite images could not load. Showing the map.</Text>}
    <div style={{ background: '#fff', fontSize: 11, padding: '3px 8px', color: '#334155' }}>
      <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> · OpenMapTiles
      {satellite && (IMAGERY_TOKEN ? ` · ${IMAGERY_CREDIT}` : <span> · <a href="https://cloudless.eox.at/" target="_blank" rel="noreferrer">Sentinel-2 cloudless</a> by EOX IT Services GmbH · Contains modified Copernicus Sentinel data 2016 · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a></span>)}
    </div>
  </View>;
}

const styles = StyleSheet.create({
  frame: { borderRadius: 18, overflow: 'hidden', borderWidth: 1, borderColor: colors.border },
  footer: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, padding: 8, backgroundColor: colors.surface },
  hint: { color: colors.muted, fontSize: 13, padding: 8 },
  switcher: { flexDirection: 'row', gap: 4 },
  mode: { minHeight: 40, paddingHorizontal: 12, borderRadius: 20, justifyContent: 'center', backgroundColor: colors.primarySoft },
  selected: { backgroundColor: '#cce0ff' },
  modeText: { color: colors.primary, fontWeight: '700', fontSize: 13 },
});
