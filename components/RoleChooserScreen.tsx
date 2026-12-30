import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Text from './AppText';
import { ChoiceCard, PrimaryButton, SecondaryButton, ScreenContainer } from './ui';
import { colors, radii, spacing } from '../theme';

export type ActiveRole = 'farmer' | 'labour' | 'sprayer';

type Props = {
  roles: ActiveRole[];
  onChoose: (role: ActiveRole) => void;
  onSignOut: () => void;
  onAdd?: () => void;
};

const ROLE_OPTIONS: Array<{
  role: ActiveRole;
  title: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap | 'quadcopter';
}> = [
  {
    role: 'farmer',
    title: 'Farmer',
    subtitle: 'Find people for your farm',
    icon: 'leaf-outline',
  },
  {
    role: 'labour',
    title: 'Farm worker',
    subtitle: 'Find work near you',
    icon: 'people-outline',
  },
  {
    role: 'sprayer',
    title: 'Spraying operator',
    subtitle: 'Offer drone or pump spraying',
    icon: 'quadcopter',
  },
];

export default function RoleChooserScreen({ roles, onChoose, onSignOut, onAdd }: Props) {
  const availableOptions = ROLE_OPTIONS.filter((option) => roles.includes(option.role));
  const [selectedRole, setSelectedRole] = useState<ActiveRole>(availableOptions[0]?.role ?? 'farmer');

  return <ScreenContainer>
    <View style={styles.hero}>
      <View style={styles.heroIcon}>
        <Ionicons name="swap-horizontal-outline" size={25} color={colors.primary} />
      </View>
      <Text style={styles.eyebrow}>WELCOME BACK</Text>
      <Text style={styles.title} accessibilityRole="header">Choose a profile</Text>
      <Text style={styles.subtitle}>Select the profile you want to use today. Your other profile and its data stay safe.</Text>
    </View>

    <View style={styles.options}>
      {availableOptions.map((option) => {
        const selected = selectedRole === option.role;
        return <ChoiceCard
          key={option.role}
          testID={`role-chooser-${option.role}`}
          title={option.title}
          description={option.subtitle}
          icon={option.icon === 'quadcopter'
            ? <MaterialCommunityIcons name="quadcopter" size={24} color={colors.primary} />
            : <Ionicons name={option.icon} size={24} color={colors.primary} />}
          selected={selected}
          onPress={() => setSelectedRole(option.role)}
        />;
      })}
    </View>

    <View style={styles.footer}>
      {onAdd && <SecondaryButton label="Add another profile" onPress={onAdd} />}
      <PrimaryButton
        testID="role-chooser-continue"
        label={`Continue as ${selectedRole === 'labour' ? 'farm worker' : selectedRole === 'sprayer' ? 'spraying operator' : 'farmer'}`}
        icon="arrow-forward"
        onPress={() => onChoose(selectedRole)}
      />
      <SecondaryButton label="Sign out" icon="log-out-outline" onPress={onSignOut} />
      <Text style={styles.footerHint}>You can choose a different profile the next time you sign in.</Text>
    </View>
  </ScreenContainer>;
}

const styles = StyleSheet.create({
  hero: { alignItems: 'flex-start', paddingTop: spacing.lg, paddingBottom: spacing.xl },
  heroIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginBottom: spacing.md, borderRadius: radii.md, backgroundColor: colors.primarySoft },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  title: { marginTop: 4, color: colors.text, fontSize: 27, lineHeight: 34, fontWeight: '800', letterSpacing: -0.5 },
  subtitle: { marginTop: spacing.sm, color: colors.muted, fontSize: 15, lineHeight: 22 },
  options: { gap: spacing.md },
  footer: { gap: spacing.sm, paddingTop: spacing.xl, paddingBottom: spacing.lg },
  footerHint: { color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: 'center' },
});
