import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { colors } from '../theme';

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
          <Pressable style={[styles.confirmButton, loading && styles.disabled]} onPress={onConfirm} disabled={loading} accessibilityRole="button" accessibilityLabel="Log out of Farmhands">
            <Text style={styles.confirmText}>{loading ? 'Logging out…' : 'Log out'}</Text>
          </Pressable>
          <Pressable style={styles.cancelButton} onPress={onCancel} disabled={loading} accessibilityRole="button">
            <Text style={styles.cancelText}>Stay signed in</Text>
          </Pressable>
        </View>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'center', padding: 22, backgroundColor: 'rgba(15, 23, 42, 0.48)' },
  card: { width: '100%', maxWidth: 420, alignSelf: 'center', padding: 22, borderRadius: 26, backgroundColor: colors.surface },
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginBottom: 12, borderRadius: 16, backgroundColor: colors.primarySoft },
  title: { color: colors.text, fontSize: 22, lineHeight: 28, fontWeight: '800' },
  copy: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 8 },
  actions: { gap: 9, marginTop: 20 },
  confirmButton: { minHeight: 52, width: '100%', alignItems: 'center', justifyContent: 'center', borderRadius: 26, backgroundColor: colors.primary },
  confirmText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  cancelButton: { minHeight: 48, width: '100%', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 24, backgroundColor: colors.surface },
  cancelText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.6 },
});
