import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { type FarmLocation, updateProfile } from '../api/profile';
import { reverseGeocode } from '../api/places';
import { colors } from '../theme';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import PlaceAutocompleteField from './PlaceAutocompleteField';
import FarmPinMap, { type FarmPoint } from './FarmPinMap';
import { hasFarmPin } from './FarmSelector';
import { MotionPressable, PrimaryButton, ScreenContainer, ScreenHeader } from './ui';

export default function MyFarmsScreen({ farmerId, farms, onFarmsChange, onBack, onSelect }: {
  farmerId: string;
  farms: FarmLocation[];
  onFarmsChange: (farms: FarmLocation[]) => void;
  onBack: () => void;
  onSelect?: (farm: FarmLocation) => void;
}) {
  const [editing, setEditing] = useState<FarmLocation | 'new' | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [areaName, setAreaName] = useState('');
  const [landmark, setLandmark] = useState('');
  const [point, setPoint] = useState<FarmPoint | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [locating, setLocating] = useState(false);
  const [locationMessage, setLocationMessage] = useState('');
  const locationRequest = useRef(0);
  useEffect(() => () => { locationRequest.current += 1; }, []);

  function stopLocating() {
    locationRequest.current += 1;
    setLocating(false);
    setLocationMessage('');
  }

  async function locateCurrentPosition() {
    const request = ++locationRequest.current;
    setLocating(true);
    setLocationMessage('');
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (request !== locationRequest.current) return;
      if (permission.status !== Location.PermissionStatus.GRANTED) {
        setLocationMessage('Location access is off. Search your village or allow location access to use GPS.');
        return;
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      if (request !== locationRequest.current) return;
      const next = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      setPoint(next);
      setConfirmed(false);
      setAddress('');
      setAreaName('');
      setLocationMessage('Map centered on your location. Move the pin to your field and confirm it.');
      try {
        const place = await reverseGeocode(next.latitude, next.longitude);
        if (request === locationRequest.current) {
          setAddress(place.address);
          setAreaName(place.area ?? '');
        }
      } catch {
        if (request === locationRequest.current) {
          setLocationMessage('Map centered on your location. Search your village to add its name.');
        }
      }
    } catch {
      if (request === locationRequest.current) {
        setLocationMessage('Could not get your location. Check location access or search your village.');
      }
    } finally {
      if (request === locationRequest.current) setLocating(false);
    }
  }

  function edit(farm: FarmLocation | 'new') {
    stopLocating();
    setEditing(farm);
    setName(farm === 'new' ? '' : farm.name);
    setAddress(farm === 'new' ? '' : farm.address);
    setAreaName(farm === 'new' ? '' : farm.areaName ?? '');
    setLandmark(farm === 'new' ? '' : farm.landmark ?? '');
    setPoint(farm !== 'new' && hasFarmPin(farm) ? { latitude: farm.latitude!, longitude: farm.longitude! } : null);
    setConfirmed(farm !== 'new' && hasFarmPin(farm));
    setError('');
    if (farm === 'new') void locateCurrentPosition();
  }
  async function save() {
    if (!name.trim() || !address.trim() || !point || !confirmed || !editing) {
      setError('Add a farm name and village, then confirm the field pin.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      let pinAddress = address.trim();
      let pinArea = areaName;
      // The village is a useful fallback when a rural field has no street address.
      try {
        const resolved = await reverseGeocode(point.latitude, point.longitude);
        pinAddress = resolved.address || pinAddress;
        pinArea = resolved.area || pinArea;
      } catch { /* Keep the selected village. */ }
      const farm: FarmLocation = {
        ...(editing === 'new' ? { id: `farm-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`, acres: null, crop: null } : editing),
        name: name.trim(), address: pinAddress.slice(0, 300), areaName: pinArea.trim().slice(0, 120) || null, landmark: landmark.trim() || null,
        ...point, mapLink: `https://www.google.com/maps/search/?api=1&query=${point.latitude},${point.longitude}`,
      };
      const next = editing === 'new' ? [...farms, farm] : farms.map((item) => item.id === farm.id ? farm : item);
      const profile = await updateProfile(farmerId, { farms: next });
      onFarmsChange(profile.farms);
      setEditing(null);
      if (onSelect) onSelect(profile.farms.find((item) => item.id === farm.id) ?? farm);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not save this farm. Try again.');
    } finally { setSaving(false); }
  }
  if (editing) return <ScreenContainer>
    <ScreenHeader title={editing === 'new' ? 'Add a farm' : 'Edit farm'} subtitle="Place the pin on your field so workers can find it." onBack={() => { stopLocating(); setEditing(null); setError(''); }} />
    <View style={styles.card}>
      <Text style={styles.label}>Farm name</Text>
      <AppTextInput style={styles.input} value={name} onChangeText={setName} maxLength={100} placeholder="e.g. Paddy field" accessibilityLabel="Farm name" />
      <PlaceAutocompleteField label="Village or nearby place" value={address} showCurrentLocation={false} onChangeText={(value) => {
        // Keep the GPS/map pin while the farmer enters a village name manually.
        stopLocating(); setAddress(value); setAreaName(''); setConfirmed(false);
      }} onSelect={(place) => {
        stopLocating();
        setAddress(place.address); setAreaName(place.area ?? ''); setPoint({ latitude: place.latitude, longitude: place.longitude }); setConfirmed(false);
      }} hint="Search your village or use GPS, then move the pin to your field." />
      <MotionPressable style={styles.confirm} onPress={() => { void locateCurrentPosition(); }} disabled={locating}
        accessibilityRole="button" accessibilityLabel="Use my current location">
        {locating ? <ActivityIndicator color={colors.primary} /> : <Ionicons name="navigate-outline" size={20} color={colors.primary} />}
        <Text style={styles.link}>{locating ? 'Finding your location…' : 'Use my current location'}</Text>
      </MotionPressable>
      {!!locationMessage && <Text style={styles.muted} accessibilityLiveRegion="polite">{locationMessage}</Text>}
      <FarmPinMap point={point} onPointChange={(next) => { stopLocating(); setPoint(next); setConfirmed(false); }} />
      <MotionPressable style={[styles.confirm, confirmed && styles.confirmed]} disabled={!point} onPress={() => setConfirmed(true)}
        accessibilityRole="button" accessibilityState={{ disabled: !point, selected: confirmed }}>
        <Ionicons name={confirmed ? 'checkmark-circle' : 'location-outline'} size={20} color={colors.primary} />
        <Text style={styles.link}>{confirmed ? 'Field pin confirmed' : 'Confirm field pin'}</Text>
      </MotionPressable>
      <Text style={styles.label}>Landmark (optional)</Text>
      <AppTextInput style={styles.input} value={landmark} onChangeText={setLandmark} maxLength={160} placeholder="e.g. Near canal bridge" accessibilityLabel="Landmark" />
      {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
      <PrimaryButton label="Save farm" onPress={() => { void save(); }} loading={saving} disabled={!confirmed || !point || !name.trim() || !address.trim()} />
    </View>
  </ScreenContainer>;
  return <ScreenContainer>
    <ScreenHeader title="My farms" subtitle="Save your field locations for future bookings." onBack={onBack} />
    {!farms.length && <View style={styles.card}><Text style={styles.title}>No farms saved yet</Text><Text style={styles.muted}>Add a field name and map pin to find nearby workers and tractors.</Text></View>}
    {farms.map((farm) => <View key={farm.id} style={styles.card}>
      <View style={styles.row}>
        <View style={styles.icon}><Ionicons name="location-outline" size={24} color={colors.primary} /></View>
        <View style={styles.copy}><Text style={styles.title}>{farm.name}</Text><Text style={styles.muted}>{farm.address}</Text>
          {!!farm.landmark && <Text style={styles.muted}>{farm.landmark}</Text>}
          <Text style={styles.link}>{hasFarmPin(farm) ? 'Map pin saved' : 'Map pin needed'}</Text>
        </View>
      </View>
      <View style={styles.row}>
        <MotionPressable style={styles.confirm} onPress={() => edit(farm)} accessibilityRole="button"><Text style={styles.link}>Edit farm</Text></MotionPressable>
        {onSelect && hasFarmPin(farm) && <MotionPressable style={styles.confirm} onPress={() => onSelect(farm)} accessibilityRole="button"><Text style={styles.link}>Select farm</Text></MotionPressable>}
      </View>
    </View>)}
    <PrimaryButton label="Add a farm" icon="add" onPress={() => edit('new')} />
  </ScreenContainer>;
}
const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 22, padding: 16, gap: 12, marginBottom: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  copy: { flex: 1, gap: 4 },
  icon: { width: 46, height: 46, borderRadius: 23, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontSize: 18, fontWeight: '800' },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  label: { color: colors.muted, fontWeight: '700', fontSize: 14 },
  input: { minHeight: 52, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.border, color: colors.text, backgroundColor: colors.surface },
  confirm: { minHeight: 44, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 7, borderWidth: 1, borderColor: colors.border, borderRadius: 16 },
  confirmed: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  link: { color: colors.primary, fontWeight: '700', fontSize: 14 },
  error: { color: colors.danger, fontSize: 13 },
});
