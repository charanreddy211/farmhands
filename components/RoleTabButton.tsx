import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { colors } from '../theme';

export const roleNavigationStyles = StyleSheet.create({
  tabBar: { width: '100%', minHeight: 74, flexShrink: 0, flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  tabButton: { flex: 1, flexBasis: 0, minWidth: 0, minHeight: 56, alignItems: 'center', justifyContent: 'center', gap: 4 },
  tabIconWrap: { position: 'relative' },
  tabBadge: { position: 'absolute', top: -8, right: -5, minWidth: 17, height: 17, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: 9, backgroundColor: colors.danger, borderWidth: 2, borderColor: colors.surface },
  tabBadgeText: { color: colors.surface, fontSize: 9, lineHeight: 11, fontWeight: '800' },
  tabLabel: { color: colors.muted, fontSize: 12, fontWeight: '600', textAlign: 'center', flexShrink: 1, paddingHorizontal: 2 },
  tabLabelSelected: { color: colors.primary },
});

export default function RoleTabButton({ label, icon, selected, onPress, badgeCount = 0, disabled = false }: {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  selected: boolean;
  onPress: () => void;
  badgeCount?: number;
  disabled?: boolean;
}) {
  const styles = roleNavigationStyles;
  const { fontScale } = useWindowDimensions();
  return <Pressable style={styles.tabButton} onPress={onPress} disabled={disabled} accessibilityRole="tab"
    accessibilityLabel={badgeCount > 0 ? `${label}, ${badgeCount} new` : label} accessibilityState={{ selected, disabled }}
    aria-selected={selected} aria-disabled={disabled}>
    <View style={styles.tabIconWrap}>
      <Ionicons name={icon} size={22} color={selected ? colors.primary : colors.muted} />
      {badgeCount > 0 && <View style={styles.tabBadge}><Text style={styles.tabBadgeText}>{badgeCount > 9 ? '9+' : badgeCount}</Text></View>}
    </View>
    <Text numberOfLines={fontScale > 1.2 ? 2 : 1} style={[styles.tabLabel, selected && styles.tabLabelSelected]}>{label}</Text>
  </Pressable>;
}
