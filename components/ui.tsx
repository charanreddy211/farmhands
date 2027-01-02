import { AccessibilityInfo, ActivityIndicator, Animated, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { appHeader, appHeaderButton, colors, controls, radii, shadows, spacing } from '../theme';

type ButtonProps = {
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  danger?: boolean;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  accessibilityLabel?: string;
  testID?: string;
};

export function ScreenContainer({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const horizontalPadding = width < 360 ? 16 : 20;
  return <ScrollView
    style={styles.screen}
    contentContainerStyle={[styles.content, { paddingHorizontal: horizontalPadding }]}
    keyboardShouldPersistTaps="handled"
    showsVerticalScrollIndicator={false}
  >
    <ScreenReveal>{children}</ScreenReveal>
  </ScrollView>;
}

// Keep one motion preference subscription for all controls on a screen.
let reducedMotion = false;
const motionListeners = new Set<() => void>();
let stopMotionSubscription: (() => void) | undefined;
function updateReducedMotion(value: boolean) {
  if (reducedMotion === value) return;
  reducedMotion = value;
  motionListeners.forEach((listener) => listener());
}
function subscribeReducedMotion(listener: () => void) {
  motionListeners.add(listener);
  if (motionListeners.size === 1) {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.matchMedia) {
      const media = window.matchMedia('(prefers-reduced-motion: reduce)');
      const change = () => updateReducedMotion(media.matches);
      change();
      media.addEventListener('change', change);
      stopMotionSubscription = () => media.removeEventListener('change', change);
    } else {
      let active = true;
      void AccessibilityInfo.isReduceMotionEnabled().then((value) => { if (active) updateReducedMotion(value); });
      const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', updateReducedMotion);
      stopMotionSubscription = () => { active = false; subscription.remove(); };
    }
  }
  return () => {
    motionListeners.delete(listener);
    if (!motionListeners.size) { stopMotionSubscription?.(); stopMotionSubscription = undefined; }
  };
}
function useReducedMotion() {
  return useSyncExternalStore(subscribeReducedMotion, () => reducedMotion, () => false);
}

/** Screen content stays in its final position while data loads. */
export function ScreenReveal({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={style}>{children}</View>;
}

export function ScreenHeader({ title, subtitle, onBack, backLabel = 'Back' }: {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  backLabel?: string;
}) {
  return <View style={styles.header}>
    {onBack && <BackButton onPress={onBack} label={backLabel} />}
    <View style={styles.headerCopy}>
      <Text style={styles.title}>{title.includes(' ')
        ? <>{title.slice(0, title.lastIndexOf(' ') + 1)}<Text style={styles.titleAccent}>{title.slice(title.lastIndexOf(' ') + 1)}</Text></>
        : title}</Text>
      {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
    </View>
  </View>;
}

/** A large, labelled selection target shared by role and service setup. */
export function ChoiceCard({ title, description, icon, selected, onPress, testID }: {
  title: string;
  description: string;
  icon: ReactNode;
  selected: boolean;
  onPress: () => void;
  testID?: string;
}) {
  return <MotionPressable
    testID={testID}
    accessibilityRole="radio"
    accessibilityLabel={title}
    accessibilityState={{ selected }}
    onPress={onPress}
    style={({ pressed }) => [styles.choice, selected && styles.choiceSelected, pressed && styles.pressed]}
  >
    <View style={styles.choiceIcon}>{icon}</View>
    <View style={styles.choiceCopy}>
      <Text style={styles.choiceTitle}>{title}</Text>
      <Text style={styles.choiceDescription}>{description}</Text>
    </View>
    <View style={[styles.choiceCheck, selected && styles.choiceCheckSelected]}>
      {selected && <Ionicons name="checkmark" size={17} color="#FFFFFF" />}
    </View>
  </MotionPressable>;
}

export function BackButton({ onPress, label = 'Back' }: { onPress: () => void; label?: string }) {
  return <MotionPressable
    style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={label}
    hitSlop={6}
  >
    <Ionicons name="chevron-back" size={21} color={colors.primary} />
  </MotionPressable>;
}

export function PrimaryButton({ label, icon, onPress, disabled = false, loading = false, accessibilityLabel, testID }: ButtonProps) {
  const unavailable = disabled || loading;
  return <MotionPressable
    style={({ pressed }) => [styles.primaryButton, unavailable && styles.disabled, pressed && !unavailable && styles.pressed]}
    onPress={onPress}
    disabled={unavailable}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel ?? label}
    testID={testID}
  >
    <LinearGradient pointerEvents="none" colors={[colors.primary, '#3B82F6']}
      start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.buttonGradient} />
    {loading ? <ActivityIndicator color="#FFFFFF" /> : <>{icon && <Ionicons name={icon} size={18} color="#FFFFFF" />}<Text style={styles.primaryButtonText}>{label}</Text></>}
  </MotionPressable>;
}

export function SecondaryButton({ label, icon, danger = false, onPress, disabled = false, loading = false, accessibilityLabel, testID }: ButtonProps) {
  const unavailable = disabled || loading;
  return <MotionPressable
    style={({ pressed }) => [styles.secondaryButton, unavailable && styles.disabled, pressed && !unavailable && styles.pressed]}
    onPress={onPress}
    disabled={unavailable}
    accessibilityRole="button"
    accessibilityLabel={accessibilityLabel ?? label}
    testID={testID}
  >
    {loading ? <ActivityIndicator color={colors.primary} /> : <>{icon && <Ionicons name={icon} size={18} color={danger ? colors.danger : colors.text} />}<Text style={[styles.secondaryButtonText, danger && styles.dangerText]}>{label}</Text></>}
  </MotionPressable>;
}

export function FieldLabel({ children }: { children: ReactNode }) {
  return <Text style={styles.fieldLabel}>{children}</Text>;
}

export function FieldError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return <Text style={styles.fieldError} accessibilityRole="alert">{children}</Text>;
}

export function FormField({ label, hint, error, children }: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return <View style={styles.formField}>
    <FieldLabel>{label}</FieldLabel>
    {children}
    {!!error && <FieldError>{error}</FieldError>}
    {!!hint && !error && <Text style={styles.fieldHint}>{hint}</Text>}
  </View>;
}

export function InlineNotice({ children, tone = 'info', style }: {
  children: ReactNode;
  tone?: 'info' | 'success' | 'warning' | 'danger';
  style?: StyleProp<ViewStyle>;
}) {
  const toneStyle = tone === 'success'
    ? styles.noticeSuccess
    : tone === 'warning'
      ? styles.noticeWarning
      : tone === 'danger'
        ? styles.noticeDanger
        : styles.noticeInfo;
  return <View style={[styles.notice, toneStyle, style]}>{children}</View>;
}

export function EmptyState({ icon = 'sparkles-outline', title, message, actionLabel, onAction, loading = false }: {
  icon?: keyof typeof Ionicons.glyphMap;
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  loading?: boolean;
}) {
  return <View style={styles.emptyState}>
    <View style={styles.emptyIcon}><Ionicons name={loading ? 'hourglass-outline' : icon} size={30} color={colors.primary} /></View>
    <Text style={styles.emptyTitle}>{loading ? 'Loading…' : title}</Text>
    <Text style={styles.emptyMessage}>{message}</Text>
    {!!actionLabel && !!onAction && <SecondaryButton label={actionLabel} onPress={onAction} disabled={loading} />}
  </View>;
}

export function IconButton({ icon, label, onPress, tone = 'default', disabled = false }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  tone?: 'default' | 'primary' | 'danger';
  disabled?: boolean;
}) {
  return <MotionPressable
    style={({ pressed }) => [styles.iconButton, tone === 'primary' && styles.iconButtonPrimary, tone === 'danger' && styles.iconButtonDanger, disabled && styles.disabled, pressed && !disabled && styles.pressed]}
    onPress={onPress}
    disabled={disabled}
    accessibilityRole="button"
    accessibilityLabel={label}
    hitSlop={6}
  >
    <Ionicons name={icon} size={20} color={tone === 'danger' ? colors.danger : tone === 'primary' ? colors.primary : colors.text} />
  </MotionPressable>;
}

const motionLayoutKeys = [
  'alignSelf', 'flex', 'flexGrow', 'flexShrink', 'flexBasis',
  'width', 'height', 'minWidth', 'minHeight', 'maxWidth', 'maxHeight', 'aspectRatio',
  'position', 'top', 'right', 'bottom', 'left', 'zIndex',
  'margin', 'marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'marginHorizontal', 'marginVertical',
] as const;

function getMotionLayoutStyle(style: ComponentProps<typeof Pressable>['style']): ViewStyle | undefined {
  const resolved = typeof style === 'function' ? style({ pressed: false }) : style;
  const flattened = StyleSheet.flatten(resolved) as Record<string, unknown> | undefined;
  if (!flattened) return undefined;
  const layout = {} as ViewStyle;
  for (const key of motionLayoutKeys) {
    if (flattened[key] !== undefined) (layout as Record<string, unknown>)[key] = flattened[key];
  }
  return layout;
}

function getMotionContentStyle(style: ComponentProps<typeof Pressable>['style'], state: { pressed: boolean }): ViewStyle | undefined {
  const resolved = typeof style === 'function' ? style(state) : style;
  const flattened = StyleSheet.flatten(resolved) as Record<string, unknown> | undefined;
  if (!flattened) return undefined;
  const content = { ...flattened };
  for (const key of motionLayoutKeys) delete content[key];
  return content as ViewStyle;
}

export function MotionPressable({ disabled = false, onPressIn, onPressOut, style, ...props }: ComponentProps<typeof Pressable>) {
  const scale = useRef(new Animated.Value(1)).current;
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (reduceMotion) { scale.stopAnimation(); scale.setValue(1); }
    return () => scale.stopAnimation();
  }, [reduceMotion, scale]);
  const animateTo = (value: number) => {
    if (reduceMotion) return;
    Animated.spring(scale, { toValue: value, friction: 8, tension: 180, useNativeDriver: Platform.OS !== 'web' }).start();
  };
  return <Animated.View style={[getMotionLayoutStyle(style), { transform: [{ scale }] }]}>
    <Pressable
      {...props}
      disabled={disabled}
      style={(state) => [getMotionContentStyle(style, state), styles.motionPressableChild]}
      onPressIn={(event) => {
        if (!disabled) animateTo(0.97);
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        if (!disabled) animateTo(1);
        onPressOut?.(event);
      }}
    />
  </Animated.View>;
}

export type StatusTone = 'info' | 'success' | 'warning' | 'danger';

export function statusToneFor(value: string): StatusTone {
  const normalized = value.toLowerCase();
  if (/pending|waiting|open|reply|review/.test(normalized)) return 'warning';
  if (/accepted|confirmed|completed|done|sent|free|online|resolved/.test(normalized)) return 'success';
  if (/declined|cancelled|canceled|expired|unavailable|failed|offline|repair/.test(normalized)) return 'danger';
  if (/progress|working|arrived|way|filled|new|active/.test(normalized)) return 'info';
  return 'info';
}

export function StatusBadge({ label, tone, icon }: {
  label: string;
  tone?: StatusTone;
  icon?: keyof typeof Ionicons.glyphMap;
}) {
  const resolvedTone = tone ?? statusToneFor(label);
  const toneStyle = resolvedTone === 'success'
    ? styles.statusSuccess
    : resolvedTone === 'warning'
      ? styles.statusWarning
      : resolvedTone === 'danger'
        ? styles.statusDanger
        : styles.statusInfo;
  const textStyle = resolvedTone === 'success'
    ? styles.statusSuccessText
    : resolvedTone === 'warning'
      ? styles.statusWarningText
      : resolvedTone === 'danger'
        ? styles.statusDangerText
        : styles.statusInfoText;
  const iconColor = resolvedTone === 'success'
    ? colors.success
    : resolvedTone === 'warning'
      ? colors.warning
      : resolvedTone === 'danger'
        ? colors.danger
        : colors.primary;
  return <View style={[styles.statusBadge, toneStyle]} accessibilityRole="text">
    {icon && <Ionicons name={icon} size={13} color={iconColor} />}
    <Text style={[styles.statusBadgeText, textStyle]}>{label}</Text>
  </View>;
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

export function SurfaceCard({ children, style }: { children: ReactNode; style?: object }) {
  return <View style={[styles.surfaceCard, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: 'transparent' },
  content: { width: '100%', maxWidth: controls.screenMaxWidth, alignSelf: 'center', paddingTop: spacing.lg, paddingBottom: 32 },
  header: { ...appHeader, paddingHorizontal: 0, marginBottom: spacing.lg },
  headerCopy: { flex: 1 },
  choice: { minHeight: 88, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  choiceSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  choiceIcon: { width: 46, height: 46, flexShrink: 0, borderRadius: radii.md, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  choiceCopy: { flex: 1, minWidth: 0 },
  choiceTitle: { color: colors.text, fontSize: 18, lineHeight: 24, fontWeight: '800' },
  choiceDescription: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 3 },
  choiceCheck: { width: 24, height: 24, flexShrink: 0, borderRadius: radii.pill, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  choiceCheckSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  title: { color: colors.text, fontSize: 29, lineHeight: 36, fontWeight: '800', letterSpacing: -0.6 },
  titleAccent: { color: colors.primary },
  subtitle: { color: colors.muted, fontSize: 14, lineHeight: 21, marginTop: 6 },
  backButton: { ...appHeaderButton },
  primaryButton: { minHeight: controls.buttonHeight, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 20, borderRadius: radii.pill, backgroundColor: colors.primary, ...shadows.card },
  buttonGradient: { ...StyleSheet.absoluteFillObject, borderRadius: radii.pill },
  primaryButtonText: { color: '#FFFFFF', fontSize: 15, lineHeight: 20, fontWeight: '800', textAlign: 'center' },
  secondaryButton: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 18, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  secondaryButtonText: { color: colors.text, fontSize: 15, lineHeight: 20, fontWeight: '700', textAlign: 'center' },
  dangerText: { color: colors.danger },
  textField: { minHeight: controls.inputHeight, width: '100%', paddingHorizontal: 16, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, color: colors.text, fontSize: 15 },
  fieldLabel: { color: colors.muted, fontSize: 11, lineHeight: 16, fontWeight: '800', letterSpacing: 0.7, marginBottom: 7 },
  formField: { marginBottom: spacing.lg },
  fieldError: { color: colors.danger, fontSize: 12, lineHeight: 18, fontWeight: '600', marginTop: 6 },
  fieldHint: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 6 },
  surfaceCard: { borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  notice: { flexDirection: 'row', alignItems: 'flex-start', padding: spacing.md, borderRadius: radii.md, borderWidth: 1 },
  noticeInfo: { borderColor: colors.primarySoft, backgroundColor: colors.primarySoft },
  noticeSuccess: { borderColor: colors.successSoft, backgroundColor: colors.successSoft },
  noticeWarning: { borderColor: colors.warningSoft, backgroundColor: colors.warningSoft },
  noticeDanger: { borderColor: colors.dangerSoft, backgroundColor: colors.dangerSoft },
  emptyState: { alignItems: 'center', paddingHorizontal: spacing.xl, paddingVertical: spacing.xxxl, gap: spacing.sm },
  emptyIcon: { width: 64, height: 64, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1.5, borderColor: colors.primary, backgroundColor: colors.primarySoft },
  emptyTitle: { color: colors.text, fontSize: 19, lineHeight: 25, fontWeight: '800', textAlign: 'center' },
  emptyMessage: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  iconButton: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  iconButtonPrimary: { borderColor: colors.primarySoft, backgroundColor: colors.primarySoft },
  iconButtonDanger: { borderColor: colors.dangerSoft, backgroundColor: colors.dangerSoft },
  disabled: { opacity: 0.55 },
  pressed: { transform: [{ scale: 0.98 }] },
  motionPressableChild: { alignSelf: 'stretch', flexGrow: 1 },
  statusBadge: { minHeight: 28, maxWidth: '100%', flexShrink: 1, flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 5, paddingHorizontal: 9, paddingVertical: 5, borderRadius: radii.pill, borderWidth: 1 },
  statusBadgeText: { flexShrink: 1, fontSize: 11, lineHeight: 15, fontWeight: '800' },
  statusInfo: { borderColor: colors.primarySoft, backgroundColor: colors.primarySoft },
  statusInfoText: { color: colors.primary },
  statusSuccess: { borderColor: colors.successSoft, backgroundColor: colors.successSoft },
  statusSuccessText: { color: colors.success },
  statusWarning: { borderColor: colors.warningSoft, backgroundColor: colors.warningSoft },
  statusWarningText: { color: colors.warning },
  statusDanger: { borderColor: colors.dangerSoft, backgroundColor: colors.dangerSoft },
  statusDangerText: { color: colors.danger },
});
