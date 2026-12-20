import React, { useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import MapView, { Marker, Polyline, PROVIDER_GOOGLE } from 'react-native-maps';
import { colors, radii, shadows } from '../theme';
import Text from './AppText';
import { MotionPressable } from './ui';

const Pressable = MotionPressable;

type Coordinate = { latitude: number; longitude: number };
type Props = { driver: Coordinate; farm: Coordinate; routePoints: Coordinate[] };

export default function NativeRouteMap({ driver, farm, routePoints }: Props) {
    const mapRef = useRef<MapView>(null);
    const fitRoute = () => mapRef.current?.fitToCoordinates([driver, farm, ...routePoints], { edgePadding: { top: 40, right: 40, bottom: 40, left: 40 }, animated: true });
    const initialRegion = { latitude: (driver.latitude + farm.latitude) / 2, longitude: (driver.longitude + farm.longitude) / 2, latitudeDelta: Math.max(Math.abs(driver.latitude - farm.latitude) * 1.5, 0.02), longitudeDelta: Math.max(Math.abs(driver.longitude - farm.longitude) * 1.5, 0.02) };
    return (
        <View style={styles.container}>
            <MapView ref={mapRef} provider={PROVIDER_GOOGLE} style={styles.map} initialRegion={initialRegion} onMapReady={fitRoute}>
                <Marker coordinate={driver} title="Tractor" pinColor={colors.danger} />
                <Marker coordinate={farm} title="Farmland" pinColor={colors.success} />
                {routePoints.length > 1 && <Polyline coordinates={routePoints} strokeColor={colors.primary} strokeWidth={5} />}
            </MapView>
            <Pressable accessibilityRole="button" accessibilityLabel="Show tractor and farmland" onPress={fitRoute} style={styles.recenter}>
                <Text style={styles.recenterText}>Show route</Text>
            </Pressable>
        </View>
    );
}

const styles = StyleSheet.create({
    container: { width: '100%', height: 260, borderRadius: 16, overflow: 'hidden' },
    map: { ...StyleSheet.absoluteFillObject },
    recenter: { position: 'absolute', right: 10, bottom: 10, minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', backgroundColor: colors.surface, borderRadius: radii.sm, ...shadows.card },
    recenterText: { color: colors.text, fontSize: 13, fontWeight: '700' },
});
