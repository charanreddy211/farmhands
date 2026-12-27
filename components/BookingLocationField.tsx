import { useState } from 'react';
import { View } from 'react-native';
import PlaceAutocompleteField from './PlaceAutocompleteField';
import { FieldError } from './ui';

export type BookingLocation = { address: string; latitude: number; longitude: number; mapLink?: string | null; areaName?: string };

export default function BookingLocationField({ location, onChange, error }: {
  location: BookingLocation | null;
  onChange: (location: BookingLocation | null) => void;
  error?: string;
}) {
  const [query, setQuery] = useState(location?.address ?? '');
  return <View>
    <PlaceAutocompleteField label="Farm location" value={query}
      onChangeText={(value) => { setQuery(value); onChange(null); }}
      onSelect={(place) => {
        setQuery(place.address);
        onChange({ address: place.address, latitude: place.latitude, longitude: place.longitude, mapLink: place.mapLink, areaName: place.area });
      }}
      hint={location ? 'Check that this is the field where work will happen.' : 'Search your village or use your current location.'}
    />
    <FieldError>{error}</FieldError>
  </View>;
}
