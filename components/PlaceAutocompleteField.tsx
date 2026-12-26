import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Linking, Platform, StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { autocompletePlaces, fetchPlaceDetails, PlaceDetails, PlacePrediction, reverseGeocode } from '../api/places';
import { userFacingError } from '../api/http';
import { colors } from '../theme';
import { MotionPressable } from './ui';

const Pressable = MotionPressable;

type Props = {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  onSelect: (place: PlaceDetails) => void | Promise<void>;
  placeholder?: string;
  hint?: string;
  showCurrentLocation?: boolean;
  inputStyle?: StyleProp<TextStyle>;
  containerStyle?: StyleProp<ViewStyle>;
};

function Icon({ name, size = 18, color = colors.primary }: {
  name: keyof typeof Ionicons.glyphMap;
  size?: number;
  color?: string;
}) {
  return <Ionicons name={name} size={size} color={color} />;
}

export default function PlaceAutocompleteField({
  label,
  value,
  onChangeText,
  onSelect,
  placeholder = 'Location, town or area',
  hint = 'Select a suggestion to save its map location.',
  showCurrentLocation = true,
  inputStyle,
  containerStyle,
}: Props) {
  const [focused, setFocused] = useState(false);
  const [predictions, setPredictions] = useState<PlacePrediction[]>([]);
  const [searching, setSearching] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [searchedQuery, setSearchedQuery] = useState('');
  const [locating, setLocating] = useState(false);
  const [permissionDenied, setPermissionDenied] = useState(false);
  const selectedValue = useRef<string | null>(null);

  useEffect(() => {
    const query = value.trim();
    if (!focused || query.length < 3 || selectedValue.current === query) {
      setPredictions([]);
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      setSearching(true);
      setSearchError('');
      autocompletePlaces(query, controller.signal)
        .then((results) => {
          if (!controller.signal.aborted) {
            setPredictions(results);
            setSearchedQuery(query);
          }
        })
        .catch((error: unknown) => {
          if (!controller.signal.aborted) {
            setPredictions([]);
            setSearchError(userFacingError(error, 'Could not search places. Try again.'));
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 300);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [focused, value]);

  async function choosePrediction(prediction: PlacePrediction) {
    setSelecting(true);
    setSearchError('');
    try {
      const place = await fetchPlaceDetails(prediction.placeId);
      const selectedText = place.address.trim();
      selectedValue.current = selectedText;
      await onSelect(place);
      setPredictions([]);
      setFocused(false);
      Keyboard.dismiss();
    } catch (error) {
      setSearchError(userFacingError(error, 'Could not load this location. Try again.'));
    } finally {
      setSelecting(false);
    }
  }

  async function useCurrentLocation() {
    if (locating) return;
    setLocating(true);
    setSearchError('');
    setPermissionDenied(false);
    try {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (permission.status !== Location.PermissionStatus.GRANTED) {
        setPermissionDenied(true);
        throw new Error('Allow location access to use your current location.');
      }
      const position = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const latitude = position.coords.latitude;
      const longitude = position.coords.longitude;
      let address = '';
      let area: string | undefined;
      if (Platform.OS === 'web') {
        const place = await reverseGeocode(latitude, longitude);
        address = place.address;
        area = place.area;
      } else {
        const [place] = await Location.reverseGeocodeAsync({ latitude, longitude });
        address = [...new Set([place?.name, place?.street, place?.district, place?.subregion, place?.city, place?.region, place?.country, place?.postalCode].filter(Boolean))].join(', ').trim();
        area = place?.district ?? place?.city ?? place?.region ?? undefined;
      }
      if (!address) throw new Error('Could not find the village name. Search for your village instead.');
      await onSelect({
        address,
        area,
        mapLink: `https://www.google.com/maps/search/?api=1&query=${latitude},${longitude}`,
        latitude,
        longitude,
      });
      selectedValue.current = address;
      setPredictions([]);
      setFocused(false);
      Keyboard.dismiss();
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : 'Could not get your location. Search for your village instead.');
    } finally {
      setLocating(false);
    }
  }

  return <View style={[styles.field, containerStyle]}>
    <Text style={styles.label}>{label}</Text>
    <AppTextInput
      style={[styles.input, inputStyle]}
      value={value}
      onChangeText={(nextValue) => {
        selectedValue.current = null;
        setPredictions([]);
        setSearchError('');
        setSearchedQuery('');
        onChangeText(nextValue);
      }}
      onFocus={() => setFocused(true)}
      placeholder={placeholder}
      placeholderTextColor={colors.muted}
      accessibilityLabel={label}
    />
    {showCurrentLocation && <Pressable style={styles.currentLocation} onPress={() => { void useCurrentLocation(); }} disabled={locating} accessibilityRole="button" accessibilityLabel="Use my current location">
      {locating ? <ActivityIndicator size="small" color={colors.primary} /> : <Icon name="navigate-outline" size={17} />}
      <Text style={styles.currentLocationText}>{locating ? 'Finding your location…' : 'Use my current location'}</Text>
    </Pressable>}
    {searching && <View style={styles.status}>
      <ActivityIndicator size="small" color={colors.primary} />
      <Text style={styles.hint}>Searching places…</Text>
    </View>}
    {predictions.length > 0 && <View style={styles.suggestions}>
      {predictions.map((prediction) => <Pressable
        key={prediction.placeId}
        style={styles.suggestion}
        onPress={() => { void choosePrediction(prediction); }}
        disabled={selecting}
        accessibilityRole="button"
      >
        {selecting ? <ActivityIndicator size="small" color={colors.primary} /> : <Icon name="location-outline" />}
        <Text style={styles.suggestionText} numberOfLines={2}>{prediction.text}</Text>
      </Pressable>)}
    </View>}
    {focused && !searching && value.trim().length >= 3 && searchedQuery === value.trim()
      && predictions.length === 0 && !searchError && <Text style={styles.hint}>No matching places.</Text>}
    {!!searchError && <Text style={styles.error} accessibilityRole="alert">{searchError}</Text>}
    {permissionDenied && <Pressable style={styles.settingsLink} onPress={() => { void Linking.openSettings(); }} accessibilityRole="button"><Icon name="settings-outline" size={15} /><Text style={styles.settingsLinkText}>Open phone location settings</Text></Pressable>}
    {!searchError && predictions.length === 0 && <Text style={styles.hint}>{hint}</Text>}
    {!searchError && predictions.length > 0 && <Text style={styles.hint}>Select a result to set the location.</Text>}
  </View>;
}

const styles = StyleSheet.create({
  field: { marginBottom: 18 },
  label: { color: colors.muted, fontSize: 14, fontWeight: '700', marginBottom: 8 },
  input: { minHeight: 54, borderWidth: 1, borderColor: colors.border, borderRadius: 18, paddingHorizontal: 15, color: colors.text, backgroundColor: colors.surface, fontSize: 15 },
  suggestions: { marginTop: 6, overflow: 'hidden', borderWidth: 1, borderColor: colors.border, borderRadius: 15, backgroundColor: colors.surface },
  suggestion: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 13, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border },
  suggestionText: { flex: 1, color: colors.text, fontSize: 13, lineHeight: 18 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 5, paddingTop: 8 },
  hint: { color: colors.muted, fontSize: 12, marginTop: 7 },
  currentLocation: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, marginTop: 8, borderWidth: 1, borderColor: '#BFDBFE', borderRadius: 14, backgroundColor: colors.primarySoft },
  currentLocationText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  settingsLink: { flexDirection: 'row', alignItems: 'center', gap: 7, marginTop: 8, paddingHorizontal: 5 },
  settingsLinkText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  error: { color: colors.danger, fontSize: 12, lineHeight: 18, marginTop: 7 },
});
