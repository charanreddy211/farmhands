import { useEffect, useState } from 'react';
import { Linking, ScrollView, StyleSheet, Switch, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppDialog from './AppDialog';
import { deleteAccount } from '../api/profile';
import { appHeaderButton, colors, radii, shadows } from '../theme';
import { MotionPressable } from './ui';

const Pressable = MotionPressable;

type Props = { userId: string; onBack: () => void; onDeleted: () => Promise<void> };

function Icon({ name, size = 20 }: { name: keyof typeof Ionicons.glyphMap; size?: number }) {
  return <Ionicons name={name} size={size} color={colors.primary} />;
}

export default function AccountSettingsScreen({ userId, onBack, onDeleted }: Props) {
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [settingsDialogOpen, setSettingsDialogOpen] = useState(false);
  const [requestNotifications, setRequestNotifications] = useState(true);
  const [availabilityNotifications, setAvailabilityNotifications] = useState(true);

  const notificationPreferenceKey = `farmhands.notification-preferences.${userId}`;

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(notificationPreferenceKey).then((value) => {
      if (!active || !value) return;
      try {
        const parsed = JSON.parse(value) as { requestNotifications?: boolean; availabilityNotifications?: boolean };
        if (typeof parsed.requestNotifications === 'boolean') setRequestNotifications(parsed.requestNotifications);
        if (typeof parsed.availabilityNotifications === 'boolean') setAvailabilityNotifications(parsed.availabilityNotifications);
      } catch {
        // A corrupt local preference must not block account settings.
      }
    }).catch(() => undefined);
    return () => { active = false; };
  }, [notificationPreferenceKey]);

  function saveNotificationPreferences(next: { requestNotifications?: boolean; availabilityNotifications?: boolean }) {
    const preferences = {
      requestNotifications: next.requestNotifications ?? requestNotifications,
      availabilityNotifications: next.availabilityNotifications ?? availabilityNotifications,
    };
    setRequestNotifications(preferences.requestNotifications);
    setAvailabilityNotifications(preferences.availabilityNotifications);
    void AsyncStorage.setItem(notificationPreferenceKey, JSON.stringify(preferences)).catch(() => {
      setSettingsError('Your notification preference could not be saved on this phone.');
      setSettingsDialogOpen(true);
    });
  }

  async function openNotificationSettings() {
    setSettingsError('');
    try {
      await Linking.openSettings();
    } catch (error) {
      setSettingsError(error instanceof Error ? error.message : 'The phone settings screen could not be opened.');
      setSettingsDialogOpen(true);
    }
  }

  async function performDelete() {
    if (deleting) return;
    setDeleting(true);
    setDeleteError('');
    try {
      await deleteAccount(userId);
      await onDeleted();
    } catch (deleteRequestError) {
      const message = deleteRequestError instanceof Error
        ? deleteRequestError.message
        : 'Your account was not deleted. Check your connection and try again.';
      setDeleteError(message);
    } finally {
      setDeleting(false);
    }
  }

  function removeAccount() {
    setDeleteError('');
    setDeleteDialogOpen(true);
  }

  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <View style={styles.header}>
      <Pressable style={styles.back} onPress={onBack} accessibilityRole="button" accessibilityLabel="Go back"><Ionicons name="chevron-back" size={21} color={colors.primary} /></Pressable>
      <View style={styles.headerCopy}><Text style={styles.eyebrow}>ACCOUNT</Text><Text style={styles.title} accessibilityRole="header">Privacy & settings</Text></View>
    </View>

    <Text style={styles.intro}>Manage your account, notifications, and Farmhands information.</Text>

    <View style={styles.card}>
      <Text style={styles.cardTitle} accessibilityRole="header">Notifications</Text>
      <Text style={styles.copy}>Choose which Farmhands updates should be allowed. Your phone permission still controls delivery.</Text>
      <View style={styles.preferenceRow}>
        <View style={styles.preferenceCopy}><Text style={styles.preferenceTitle}>Requests and booking answers</Text><Text style={styles.small}>New work requests, acceptances, and cancellations</Text></View>
        <Switch style={styles.switchControl} value={requestNotifications} onValueChange={(value) => saveNotificationPreferences({ requestNotifications: value })} trackColor={{ false: colors.border, true: colors.primarySoft }} thumbColor={requestNotifications ? colors.primary : colors.surfaceMuted} accessibilityLabel="Requests and booking answer notifications" />
      </View>
      <View style={styles.preferenceRow}>
        <View style={styles.preferenceCopy}><Text style={styles.preferenceTitle}>Availability updates</Text><Text style={styles.small}>Saved search and saved worker availability</Text></View>
        <Switch style={styles.switchControl} value={availabilityNotifications} onValueChange={(value) => saveNotificationPreferences({ availabilityNotifications: value })} trackColor={{ false: colors.border, true: colors.primarySoft }} thumbColor={availabilityNotifications ? colors.primary : colors.surfaceMuted} accessibilityLabel="Availability notifications" />
      </View>
      <Pressable style={({ pressed }) => [styles.action, pressed && styles.pressed]} onPress={() => { void openNotificationSettings(); }} accessibilityRole="button" accessibilityLabel="Open phone notification settings">
        <View style={styles.icon}><Icon name="notifications-outline" /></View><Text style={styles.actionText}>Open phone notification settings</Text><Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
    </View>

    <View style={styles.card}>
      <Text style={styles.cardTitle} accessibilityRole="header">Privacy Policy</Text>
      <Text style={styles.copy}>We use your phone number, location, and profile details only to connect farmers and workers, manage bookings, and keep the service safe.</Text>
      <Text style={styles.small}>Your phone number is shared only after a booking is accepted.</Text>
    </View>

    <View style={styles.card}>
      <Text style={styles.cardTitle} accessibilityRole="header">Terms of use</Text>
      <Text style={styles.copy}>Use Farmhands honestly, provide correct details, respect other users, and confirm work, pay, and location before starting.</Text>
    </View>

    <View style={styles.dangerCard}>
      <Text style={styles.cardTitle} accessibilityRole="header">Delete account</Text>
      <Text style={styles.copy}>This permanently removes your profile and sign-in account. Active booking records may be retained where required for safety and legal records.</Text>
      {!!deleteError && <Text style={styles.deleteError} accessibilityRole="alert">{deleteError}</Text>}
      <Pressable style={({ pressed }) => [styles.deleteButton, deleting && styles.disabled, pressed && !deleting && styles.pressed]} onPress={removeAccount} disabled={deleting} accessibilityRole="button">
        <Text style={styles.deleteText}>Delete my account</Text>
      </Pressable>
    </View>
    <AppDialog
      visible={deleteDialogOpen}
      title="Delete your account?"
      message="This permanently removes your Farmhands profile and sign-in account. Active booking records may be retained for safety and legal reasons."
      confirmLabel={deleting ? 'Deleting…' : 'Delete account'}
      cancelLabel="Keep account"
      tone="danger"
      loading={deleting}
      error={deleteError}
      onCancel={() => { if (!deleting) setDeleteDialogOpen(false); }}
      onConfirm={() => { void performDelete(); }}
    />
    <AppDialog
      visible={settingsDialogOpen}
      title="Notification settings"
      message="Farmhands could not complete that settings action. You can change notification permission from your phone settings."
      error={settingsError}
      confirmLabel="Okay"
      onConfirm={() => setSettingsDialogOpen(false)}
    />
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  content: { padding: 16, paddingBottom: 36, maxWidth: 560, width: '100%', alignSelf: 'center' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 },
  headerCopy: { flex: 1, minWidth: 0 },
  back: { ...appHeaderButton },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  title: { color: colors.text, fontSize: 25, fontWeight: '800', marginTop: 2 },
  intro: { color: colors.muted, fontSize: 14, lineHeight: 21, marginBottom: 14 },
  card: { backgroundColor: colors.surface, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, padding: 16, marginBottom: 12, ...shadows.card },
  dangerCard: { backgroundColor: colors.surface, borderColor: '#F2C7C4', borderWidth: 1, borderRadius: radii.lg, padding: 16, marginTop: 4, ...shadows.card },
  cardTitle: { color: colors.text, fontSize: 17, fontWeight: '800', marginBottom: 6 },
  copy: { color: colors.muted, fontSize: 14, lineHeight: 21 },
  small: { color: colors.muted, fontSize: 13, lineHeight: 18, marginTop: 4 },
  action: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12, padding: 8, borderRadius: radii.md, backgroundColor: colors.primarySoft },
  preferenceRow: { minHeight: 60, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border },
  preferenceCopy: { flex: 1, gap: 2 },
  switchControl: { minHeight: 44 },
  preferenceTitle: { color: colors.text, fontSize: 14, fontWeight: '700' },
  icon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  actionText: { flex: 1, color: colors.primaryDark, fontSize: 14, fontWeight: '700' },
  deleteButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1, borderColor: colors.danger, marginTop: 15 },
  deleteText: { color: colors.danger, fontSize: 14, fontWeight: '800' },
  deleteError: { color: colors.danger, fontSize: 13, lineHeight: 18, marginTop: 12 },
  disabled: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }] },
});
