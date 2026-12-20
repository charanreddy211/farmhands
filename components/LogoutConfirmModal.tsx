import { Modal, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { colors, radii, shadows, spacing } from '../theme';
import { MotionPressable } from './ui';

const Pressable = MotionPressable;

type Props = {
  visible: boolean;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export default function LogoutConfirmModal({ visible, loading = false, onCancel, onConfirm }: Props) {
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
    <View style={styles.backdrop}>
      <View style={styles.card}>
        <View style={styles.icon}><Ionicons name="log-out-outline" size={24} color={colors.primary} /></View>
        <Text style={styles.title}>Log out of Farmhands?</Text>
        <Text style={styles.copy}>You will return to the sign-in screen. Your profile, farm details, and bookings will stay safe.</Text>
        <View style={styles.actions}>
          <Pressable style={({ pressed }) => [styles.confirmButton, loading && styles.disabled, pressed && !loading && styles.pressed]} onPress={onConfirm} disabled={loading} accessibilityRole="button" accessibilityLabel="Log out of Farmhands">
            <Text style={styles.confirmText}>{loading ? 'Logging out…' : 'Log out'}</Text>
          </Pressable>
          <Pressable style={({ pressed }) => [styles.cancelButton, loading && styles.disabled, pressed && !loading && styles.pressed]} onPress={onCancel} disabled={loading} accessibilityRole="button" accessibilityLabel="Stay signed in">
            <Text style={styles.cancelText}>Stay signed in</Text>
          </Pressable>
        </View>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: spacing.xl, backgroundColor: 'rgba(15, 23, 42, 0.48)' },
  card: { width: '100%', maxWidth: 420, alignSelf: 'center', padding: spacing.xl, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md, borderRadius: radii.sm, backgroundColor: colors.primarySoft },
  title: { color: colors.text, fontSize: 22, lineHeight: 28, fontWeight: '800' },
  copy: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: spacing.sm },
  actions: { gap: spacing.sm, marginTop: spacing.xl },
  confirmButton: { minHeight: 52, width: '100%', alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primary, ...shadows.card },
  confirmText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  cancelButton: { minHeight: 48, width: '100%', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radii.pill, backgroundColor: colors.surface },
  cancelText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }] },
});
