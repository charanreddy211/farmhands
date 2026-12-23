import { Modal, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { colors, radii, shadows, spacing } from '../theme';
import { MotionPressable } from './ui';

type Props = {
  visible: boolean;
  onTakePhoto: () => void;
  onChooseGallery: () => void;
  onCancel: () => void;
};

export default function PhotoSourceDialog({ visible, onTakePhoto, onChooseGallery, onCancel }: Props) {
  return <Modal
    visible={visible}
    transparent
    animationType="fade"
    onRequestClose={onCancel}
    accessibilityViewIsModal
  >
    <View style={styles.backdrop}>
      <View style={styles.card}>
        <View style={styles.iconWrap}>
          <Ionicons name="camera-outline" size={25} color={colors.primary} />
        </View>
        <Text style={styles.title}>Add profile photo</Text>
        <Text style={styles.message}>Choose how you want to add your photo.</Text>
        <MotionPressable
          style={({ pressed }) => [styles.option, pressed && styles.pressed]}
          onPress={onTakePhoto}
          accessibilityRole="button"
          accessibilityLabel="Take a photo with camera"
        >
          <View style={styles.optionIcon}><Ionicons name="camera-outline" size={21} color={colors.primary} /></View>
          <View style={styles.optionCopy}>
            <Text style={styles.optionTitle}>Take a photo</Text>
            <Text style={styles.optionText}>Use your phone camera now</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </MotionPressable>
        <MotionPressable
          style={({ pressed }) => [styles.option, pressed && styles.pressed]}
          onPress={onChooseGallery}
          accessibilityRole="button"
          accessibilityLabel="Choose a photo from gallery"
        >
          <View style={styles.optionIcon}><Ionicons name="images-outline" size={21} color={colors.primary} /></View>
          <View style={styles.optionCopy}>
            <Text style={styles.optionTitle}>Choose from gallery</Text>
            <Text style={styles.optionText}>Select an existing photo</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.muted} />
        </MotionPressable>
        <MotionPressable
          style={({ pressed }) => [styles.cancel, pressed && styles.pressed]}
          onPress={onCancel}
          accessibilityRole="button"
          accessibilityLabel="Cancel photo selection"
        >
          <Text style={styles.cancelText}>Cancel</Text>
        </MotionPressable>
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, backgroundColor: 'rgba(15, 23, 42, 0.48)' },
  card: { width: '100%', maxWidth: 420, padding: spacing.xl, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  iconWrap: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md, borderRadius: radii.md, backgroundColor: colors.primarySoft },
  title: { color: colors.text, fontSize: 21, lineHeight: 27, fontWeight: '800' },
  message: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: spacing.sm, marginBottom: spacing.lg },
  option: { minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, marginTop: spacing.sm, borderWidth: 1, borderColor: colors.border, borderRadius: radii.lg, backgroundColor: colors.surfaceMuted },
  optionIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radii.md, backgroundColor: colors.primarySoft },
  optionCopy: { flex: 1 },
  optionTitle: { color: colors.text, fontSize: 14, fontWeight: '800' },
  optionText: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  cancel: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: spacing.md, borderWidth: 1, borderColor: colors.border, borderRadius: radii.pill, backgroundColor: colors.surface },
  cancelText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  pressed: { opacity: 0.86, transform: [{ scale: 0.98 }] },
});
