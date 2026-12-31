import { useState } from 'react';
import { Linking, View } from 'react-native';
import Text from './AppText';
import { SecondaryButton } from './ui';
import type { SprayBooking } from '../api/spray';
import { colors } from '../theme';

export default function SprayBookingContact({ booking, viewer }: {
  booking: SprayBooking;
  viewer: 'farmer' | 'operator';
}) {
  const [error, setError] = useState('');
  if (booking.status !== 'confirmed') return null;
  const phone = viewer === 'farmer' ? booking.operatorPhone : booking.farmerPhone;
  const person = viewer === 'farmer' ? 'spray operator' : 'farmer';
  async function call() {
    if (!phone) return;
    setError('');
    try { await Linking.openURL(`tel:${phone.replace(/[^+\d]/g, '')}`); }
    catch { setError('Could not open the dialer. Please dial the number shown above.'); }
  }
  return <View style={{ gap: 6 }}>
    <Text style={{ color: colors.muted, fontSize: 14 }}>{phone ? `${viewer === 'farmer' ? 'Operator' : 'Farmer'} phone · ${phone}` : `${person.charAt(0).toUpperCase()}${person.slice(1)} phone unavailable`}</Text>
    {phone && <SecondaryButton label={`Call ${person}`} icon="call-outline" onPress={() => { void call(); }} />}
    {!!error && <Text style={{ color: colors.danger }}>{error}</Text>}
  </View>;
}
