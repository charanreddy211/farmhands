import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { MotionPressable, PrimaryButton, SecondaryButton, ScreenContainer } from './ui';
import { colors, radii, shadows, spacing } from '../theme';

const Pressable = MotionPressable;

export type ActiveRole = 'farmer' | 'labour';

type Props = {
  roles: ActiveRole[];
  onChoose: (role: ActiveRole) => void;
  onSignOut: () => void;
};

const ROLE_OPTIONS: Array<{
  role: ActiveRole;
  title: string;
  subtitle: string;
  detail: string;
  icon: keyof typeof Ionicons.glyphMap;
}> = [
  {
    role: 'farmer',
    title: 'Farmer',
    subtitle: 'Find people for your farm',
    detail: 'Search nearby farm workers and tractor services, then send a work request.',
    icon: 'leaf-outline',
  },
  {
    role: 'labour',
    title: 'Farm worker',
    subtitle: 'Find work near you',
    detail: 'Set your availability, receive requests, and manage your confirmed work.',
    icon: 'people-outline',
  },
];

export default function RoleChooserScreen({ roles, onChoose, onSignOut }: Props) {
  const availableOptions = ROLE_OPTIONS.filter((option) => roles.includes(option.role));
  const [selectedRole, setSelectedRole] = useState<ActiveRole>(availableOptions[0]?.role ?? 'farmer');

  return <ScreenContainer>
    <View style={styles.hero}>
      <View style={styles.heroIcon}>
        <Ionicons name="swap-horizontal-outline" size={25} color={colors.primary} />
      </View>
      <Text style={styles.eyebrow}>WELCOME BACK</Text>
      <Text style={styles.title}>How will you use Farmhands?</Text>
      <Text style={styles.subtitle}>Choose the profile you want to use today. Your other profile and its data stay safe.</Text>
    </View>

    <View style={styles.options}>
      {availableOptions.map((option) => {
        const selected = selectedRole === option.role;
        return <Pressable
          key={option.role}
          testID={`role-chooser-${option.role}`}
          style={({ pressed }) => [styles.option, selected && styles.optionSelected, pressed && styles.pressed]}
          onPress={() => setSelectedRole(option.role)}
          accessibilityRole="radio"
          accessibilityState={{ selected }}
          accessibilityLabel={`Continue as ${option.title}`}
        >
          <View style={[styles.optionIcon, selected && styles.optionIconSelected]}>
            <Ionicons name={option.icon} size={24} color={selected ? '#FFFFFF' : colors.primary} />
          </View>
          <View style={styles.optionCopy}>
            <Text style={styles.optionTitle}>{option.title}</Text>
            <Text style={styles.optionSubtitle}>{option.subtitle}</Text>
            <Text style={styles.optionDetail}>{option.detail}</Text>
          </View>
          <View style={[styles.radio, selected && styles.radioSelected]}>
            {selected && <View style={styles.radioDot} />}
          </View>
        </Pressable>;
      })}
    </View>

    <View style={styles.footer}>
      <PrimaryButton
        testID="role-chooser-continue"
        label={`Continue as ${selectedRole === 'labour' ? 'farm worker' : 'farmer'}`}
        icon="arrow-forward"
        onPress={() => onChoose(selectedRole)}
      />
      <SecondaryButton label="Sign out" icon="log-out-outline" onPress={onSignOut} />
      <Text style={styles.footerHint}>You can choose a different profile the next time you sign in.</Text>
    </View>
  </ScreenContainer>;
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingTop: spacing.xxxl, paddingBottom: spacing.xxl },
  heroIcon: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.lg, borderRadius: radii.pill, backgroundColor: colors.primarySoft },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  title: { maxWidth: 320, marginTop: spacing.sm, color: colors.text, fontSize: 27, lineHeight: 34, fontWeight: '800', textAlign: 'center', letterSpacing: -0.5 },
  subtitle: { maxWidth: 340, marginTop: spacing.sm, color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center' },
  options: { gap: spacing.md },
  option: { minHeight: 132, flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, padding: spacing.lg, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  optionSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  optionIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', flexShrink: 0, borderRadius: radii.md, backgroundColor: colors.primarySoft },
  optionIconSelected: { backgroundColor: colors.primary },
  optionCopy: { flex: 1, minWidth: 0 },
  optionTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  optionSubtitle: { marginTop: 2, color: colors.text, fontSize: 13, fontWeight: '600' },
  optionDetail: { marginTop: 6, color: colors.muted, fontSize: 12, lineHeight: 17 },
  radio: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center', marginTop: 2, borderWidth: 2, borderColor: '#B8C5D8', borderRadius: radii.pill },
  radioSelected: { borderColor: colors.primary },
  radioDot: { width: 10, height: 10, borderRadius: radii.pill, backgroundColor: colors.primary },
  footer: { gap: spacing.md, paddingTop: spacing.xxxl, paddingBottom: spacing.xxl },
  footerHint: { color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: 'center' },
  pressed: { opacity: 0.94 },
});
