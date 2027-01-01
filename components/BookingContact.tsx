import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import Text from './AppText';
import { SecondaryButton } from './ui';
import { colors } from '../theme';

export default function BookingContact({ person, phone, onCall, busy = false }: {
  person: string;
  phone?: string | null;
  onCall?: () => void;
  busy?: boolean;
}) {
  const [error, setError] = useState('');
  async function call() {
    setError('');
    if (onCall) { onCall(); return; }
    if (!phone) return;
    try { await Linking.openURL(`tel:${phone.replace(/[^+\d]/g, '')}`); }
    catch { setError('Could not open the dialer. Please dial the number shown above.'); }
  }
  return <View style={styles.contact}>
    <Text style={styles.number}>{phone ? `${person.charAt(0).toUpperCase()}${person.slice(1)} phone · ${phone}` : 'Phone number unavailable'}</Text>
    {(phone || onCall) && <SecondaryButton label={`Call ${person}`} icon="call-outline" disabled={busy} onPress={() => { void call(); }} />}
    {!!error && <Text style={styles.error}>{error}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  contact: { gap: 6 },
  number: { color: colors.muted, fontSize: 14 },
  error: { color: colors.danger, fontSize: 13 },
});
