import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { colors } from '../theme';

type ButtonProps = {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  danger?: boolean;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
};

export function ScreenContainer({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const horizontalPadding = width < 360 ? 16 : 20;
  return <ScrollView
    style={styles.screen}
    contentContainerStyle={[styles.content, { paddingHorizontal: horizontalPadding }]}
    keyboardShouldPersistTaps="handled"
    showsVerticalScrollIndicator={false}
  >{children}</ScrollView>;
}

export function ScreenHeader({ title, subtitle, onBack, backLabel = 'Back' }: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
}) {
  return <View style={styles.header}>
    {onBack && <BackButton onPress={onBack} label={backLabel} />}
    <Text style={styles.title}>{title}</Text>
    {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
  </View>;
}

export function BackButton({ onPress, label = 'Back' }: { onPress: () => void; label?: string }) {
  return <Pressable
    style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
    hitSlop={6}
  >
    <Ionicons name="chevron-back" size={21} color={colors.primary} />
    <Text style={styles.backText}>{label}</Text>
  </Pressable>;
}

export function PrimaryButton({ label, icon, onPress, disabled = false, loading = false, accessibilityLabel }: ButtonProps) {
  const unavailable = disabled || loading;
  return <Pressable
    style={({ pressed }) => [styles.primaryButton, unavailable && styles.disabled, pressed && !unavailable && styles.pressed]}
    onPress={onPress}
    disabled={unavailable}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel ?? label}
  >
    {loading ? <ActivityIndicator color="#FFFFFF" /> : <>{icon && <Ionicons name={icon} size={18} color="#FFFFFF" />}<Text style={styles.primaryButtonText}>{label}</Text></>}
  </Pressable>;
}

export function SecondaryButton({ label, icon, danger = false, onPress, disabled = false, loading = false, accessibilityLabel }: ButtonProps) {
  const unavailable = disabled || loading;
  return <Pressable
    style={({ pressed }) => [styles.secondaryButton, unavailable && styles.disabled, pressed && !unavailable && styles.pressed]}
    onPress={onPress}
    disabled={unavailable}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel ?? label}
  >
    {loading ? <ActivityIndicator color={colors.primary} /> : <>{icon && <Ionicons name={icon} size={18} color={danger ? colors.danger : colors.text} />}<Text style={[styles.secondaryButtonText, danger && styles.dangerText]}>{label}</Text></>}
  </Pressable>;
}

export function FieldLabel({ children }: { children: ReactNode }) {
  return <Text style={styles.fieldLabel}>{children}</Text>;
}

export function TextField({ value, onChangeText, placeholder, keyboardType = 'default' }: Pick<ComponentProps<typeof AppTextInput>, 'value' | 'onChangeText' | 'placeholder' | 'keyboardType'>) {
  return <AppTextInput
    value={value}
    onChangeText={onChangeText}
    placeholder={placeholder}
    keyboardType={keyboardType}
    placeholderTextColor={colors.muted}
    style={styles.textField}
  />;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: 'transparent' },
  content: { width: '100%', maxWidth: 760, alignSelf: 'center', paddingTop: 20, paddingBottom: 32 },
  header: { marginBottom: 18 },
  title: { color: colors.text, fontSize: 27, lineHeight: 34, fontWeight: '800', letterSpacing: -0.4 },
  subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 4 },
  backButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 3, marginBottom: 12, paddingHorizontal: 2 },
  backText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  primaryButton: { minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, borderRadius: 27, backgroundColor: colors.primary },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontWeight: '800', textAlign: 'center' },
  secondaryButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, borderRadius: 26, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  secondaryButtonText: { color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '700', textAlign: 'center' },
  dangerText: { color: colors.danger },
  textField: { minHeight: 50, width: '100%', paddingHorizontal: 15, borderRadius: 16, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, fontSize: 15 },
  fieldLabel: { color: colors.muted, fontSize: 11, lineHeight: 16, fontWeight: '800', letterSpacing: 0.7, marginBottom: 7 },
  disabled: { opacity: 0.55 },
  pressed: { opacity: 0.82 },
});
