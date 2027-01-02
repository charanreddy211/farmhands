import { Image, StyleSheet, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Text from './AppText';
import { colors, radii, shadows, spacing } from '../theme';

export function memberSince(value?: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toLocaleDateString('en-IN', { month: 'short', year: 'numeric' });
}

export default function ProfileIdentityCard({ name, role, imageUrl, createdAt, avatar }: {
  name: string;
  role: string;
  imageUrl?: string | null;
  createdAt?: string | null;
  avatar?: React.ReactNode;
}) {
  const joined = memberSince(createdAt);
  return <View style={styles.card}>
    {avatar ?? <LinearGradient colors={['#2563EB', '#38BDF8', '#4F46E5']} style={styles.gradient}>
      <View style={styles.inner}>
        {imageUrl ? <Image source={{ uri: imageUrl }} style={styles.image} />
          : <Text style={styles.letter}>{name.charAt(0).toUpperCase() || 'S'}</Text>}
      </View>
    </LinearGradient>}
    <View style={styles.copy}>
      <Text style={styles.name} accessibilityRole="header">{name || 'Your name'}</Text>
      <View style={styles.badge}><Text style={styles.role}>{role}</Text></View>
      {joined && <Text style={styles.meta}>Member since {joined}</Text>}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', gap: spacing.lg, backgroundColor: colors.surface, borderRadius: radii.lg, padding: spacing.lg, borderWidth: 1, borderColor: colors.border, marginBottom: spacing.md, ...shadows.card },
  gradient: { width: 72, height: 72, padding: 3, borderRadius: 36, alignItems: 'center', justifyContent: 'center' },
  inner: { width: 66, height: 66, borderRadius: 33, overflow: 'hidden', borderWidth: 2, borderColor: colors.surface, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  image: { width: '100%', height: '100%' },
  letter: { color: colors.primary, fontSize: 29, fontWeight: '800' },
  copy: { flex: 1, minWidth: 0, alignItems: 'flex-start', gap: 4 },
  name: { color: colors.text, fontSize: 21, fontWeight: '800', letterSpacing: -0.3 },
  badge: { backgroundColor: colors.primarySoft, borderWidth: 1, borderColor: '#D6E4FF', borderRadius: radii.pill, paddingHorizontal: 10, paddingVertical: 4 },
  role: { color: colors.primary, fontSize: 10, fontWeight: '700', letterSpacing: 0.3 },
  meta: { color: colors.muted, fontSize: 13 },
});
