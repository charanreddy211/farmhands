import { Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { deleteAccount } from '../api/profile';
import { colors } from '../theme';

type Props = { userId: string; onBack: () => void; onDeleted: () => Promise<void> };

function Icon({ name, size = 20 }: { name: keyof typeof Ionicons.glyphMap; size?: number }) {
  return <Ionicons name={name} size={size} color={colors.primary} />;
}

export default function AccountSettingsScreen({ userId, onBack, onDeleted }: Props) {
  async function performDelete() {
    try {
      await deleteAccount(userId);
      await onDeleted();
    } catch {
      Alert.alert('Could not delete account', 'Your account was not deleted. Check your connection and try again.');
    }
  }

  function removeAccount() {
    if (Platform.OS === 'web') {
      if (globalThis.confirm('Delete your Farmhands account? This cannot be undone.')) void performDelete();
      return;
    }
    Alert.alert('Delete your account?', 'This cannot be undone. Your profile will be removed from Farmhands.', [
      { text: 'Keep account', style: 'cancel' },
      { text: 'Delete account', style: 'destructive', onPress: () => { void performDelete(); } },
    ]);
  }

  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <View style={styles.header}>
      <Pressable style={styles.back} onPress={onBack} accessibilityRole="button" accessibilityLabel="Go back"><Ionicons name="arrow-back" size={20} color={colors.text} /></Pressable>
      <View><Text style={styles.eyebrow}>ACCOUNT</Text><Text style={styles.title}>Privacy & settings</Text></View>
    </View>

    <Text style={styles.intro}>Manage your account, notifications, and Farmhands information.</Text>

    <View style={styles.card}>
      <Text style={styles.cardTitle}>Notifications</Text>
      <Text style={styles.copy}>Allow notifications so you do not miss a worker request or booking answer.</Text>
      <Pressable style={styles.action} onPress={() => { void Linking.openSettings(); }} accessibilityRole="button">
        <View style={styles.icon}><Icon name="notifications-outline" /></View><Text style={styles.actionText}>Open phone notification settings</Text><Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
    </View>

    <View style={styles.card}>
      <Text style={styles.cardTitle}>Privacy Policy</Text>
      <Text style={styles.copy}>We use your phone number, location, and profile details only to connect farmers and workers, manage bookings, and keep the service safe.</Text>
      <Text style={styles.small}>Your phone number is shared only after a booking is accepted.</Text>
    </View>

    <View style={styles.card}>
      <Text style={styles.cardTitle}>Terms of use</Text>
      <Text style={styles.copy}>Use Farmhands honestly, provide correct details, respect other users, and confirm work, pay, and location before starting.</Text>
    </View>

    <View style={styles.dangerCard}>
      <Text style={styles.cardTitle}>Delete account</Text>
      <Text style={styles.copy}>This permanently removes your profile and sign-in account. Active booking records may be retained where required for safety and legal records.</Text>
      <Pressable style={styles.deleteButton} onPress={removeAccount} accessibilityRole="button"><Text style={styles.deleteText}>Delete my account</Text></Pressable>
    </View>
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: 22, paddingBottom: 40, maxWidth: 760, width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 13, marginBottom: 18 },
  back: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  title: { color: colors.text, fontSize: 27, fontWeight: '800', marginTop: 3 },
  intro: { color: colors.muted, fontSize: 15, lineHeight: 22, marginBottom: 18 },
  card: { backgroundColor: colors.surface, borderRadius: 20, padding: 18, marginBottom: 14 },
  dangerCard: { backgroundColor: colors.surface, borderColor: '#FECACA', borderWidth: 1, borderRadius: 20, padding: 18, marginTop: 4 },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 8 },
  copy: { color: colors.muted, fontSize: 14, lineHeight: 21 },
  small: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 10 },
  action: { minHeight: 50, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14, padding: 10, borderRadius: 14, backgroundColor: colors.primarySoft },
  icon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  actionText: { flex: 1, color: colors.primary, fontSize: 13, fontWeight: '800' },
  deleteButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, borderWidth: 1, borderColor: '#FCA5A5', marginTop: 15 },
  deleteText: { color: colors.danger, fontSize: 14, fontWeight: '800' },
});
