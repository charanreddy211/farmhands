import { ActivityIndicator, Modal, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { colors, radii, shadows, spacing } from '../theme';
import { MotionPressable } from './ui';

type DialogTone = 'primary' | 'danger' | 'warning';

type Props = {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: DialogTone;
  loading?: boolean;
  error?: string;
  onConfirm: () => void;
  onCancel?: () => void;
};

const iconByTone: Record<DialogTone, keyof typeof Ionicons.glyphMap> = {
  primary: 'information-circle-outline',
  danger: 'trash-outline',
  warning: 'warning-outline',
};

export default function AppDialog({
  visible,
  title,
  message,
  confirmLabel = 'Okay',
  cancelLabel,
  tone = 'primary',
  loading = false,
  error,
  onConfirm,
  onCancel,
}: Props) {
  const accent = tone === 'danger' ? colors.danger : tone === 'warning' ? colors.warning : colors.primary;
  return <Modal
    visible={visible}
    transparent
    animationType="fade"
    onRequestClose={onCancel ?? onConfirm}
    accessibilityViewIsModal
  >
    <View style={styles.backdrop}>
      <View style={styles.card}>
        <View style={[styles.icon, { backgroundColor: tone === 'danger' ? colors.dangerSoft : tone === 'warning' ? colors.warningSoft : colors.primarySoft }]}>
          <Ionicons name={iconByTone[tone]} size={24} color={accent} />
        </View>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.message}>{message}</Text>
        {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
        <View style={styles.actions}>
          <MotionPressable
            style={({ pressed }) => [styles.confirmButton, tone === 'danger' && styles.dangerButton, loading && styles.disabled, pressed && !loading && styles.pressed]}
            onPress={onConfirm}
            disabled={loading}
            accessibilityRole="button"
            accessibilityLabel={confirmLabel}
          >
            {loading ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.confirmText}>{confirmLabel}</Text>}
          </MotionPressable>
          {!!cancelLabel && !!onCancel && <MotionPressable
            style={({ pressed }) => [styles.cancelButton, loading && styles.disabled, pressed && !loading && styles.pressed]}
            onPress={onCancel}
            disabled={loading}
            accessibilityRole="button"
            accessibilityLabel={cancelLabel}
          >
            <Text style={styles.cancelText}>{cancelLabel}</Text>
          </MotionPressable>}
        </View>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, backgroundColor: 'rgba(15, 23, 42, 0.48)' },
  card: { width: '100%', maxWidth: 420, padding: spacing.xl, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  icon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md, borderRadius: radii.sm },
  title: { color: colors.text, fontSize: 21, lineHeight: 27, fontWeight: '800' },
  message: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: spacing.sm },
  error: { color: colors.danger, fontSize: 12, lineHeight: 18, marginTop: spacing.sm },
  actions: { gap: spacing.sm, marginTop: spacing.xl },
  confirmButton: { minHeight: 52, width: '100%', alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primary, ...shadows.card },
  dangerButton: { backgroundColor: colors.danger },
  confirmText: { color: '#FFFFFF', fontSize: 15, fontWeight: '800' },
  cancelButton: { minHeight: 48, width: '100%', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radii.pill, backgroundColor: colors.surface },
  cancelText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  disabled: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }] },
});
