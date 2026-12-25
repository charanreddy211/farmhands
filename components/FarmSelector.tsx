import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type { FarmLocation } from '../api/profile';
import { colors } from '../theme';
import Text from './AppText';
import { MotionPressable } from './ui';

export function hasFarmPin(farm: FarmLocation): boolean {
  return typeof farm.latitude === 'number' && Number.isFinite(farm.latitude)
    && Math.abs(farm.latitude) <= 90 && typeof farm.longitude === 'number'
    && Number.isFinite(farm.longitude) && Math.abs(farm.longitude) <= 180;
}

export default function FarmSelector({ farms, selectedId, onSelect, onManage }: {
  farms: FarmLocation[];
  selectedId: string | null;
  onSelect: (farm: FarmLocation) => void;
  onManage: () => void;
}) {
  return <View style={styles.group}>
    <Text style={styles.heading}>Where is the work?</Text>
    {farms.map((farm) => {
      const selected = selectedId === farm.id && hasFarmPin(farm);
      return <MotionPressable key={farm.id} style={[styles.row, selected && styles.selected]}
        accessibilityRole="radio" accessibilityState={{ selected, disabled: !hasFarmPin(farm) }}
        disabled={!hasFarmPin(farm)} onPress={() => onSelect(farm)}>
        <Ionicons name="location-outline" size={22} color={colors.primary} />
        <View style={styles.copy}>
          <Text style={styles.name}>{farm.name}</Text>
          <Text style={styles.address}>{farm.address}</Text>
          {!hasFarmPin(farm) && <Text style={styles.address}>Map pin needed · Open My farms to edit</Text>}
        </View>
        <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={selected ? colors.primary : colors.muted} />
      </MotionPressable>;
    })}
    <MotionPressable style={styles.manage} accessibilityRole="button" onPress={onManage}>
      <Ionicons name="add-circle-outline" size={21} color={colors.primary} />
      <Text style={styles.link}>{farms.length ? 'Manage farms' : 'Add your first farm'}</Text>
    </MotionPressable>
  </View>;
}
const styles = StyleSheet.create({
  group: { gap: 9 },
  heading: { color: colors.text, fontSize: 17, fontWeight: '800' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 68, borderRadius: 17, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  selected: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  copy: { flex: 1, gap: 3 },
  name: { color: colors.text, fontSize: 15, fontWeight: '800' },
  address: { color: colors.muted, fontSize: 13 },
  manage: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  link: { color: colors.primary, fontSize: 15, fontWeight: '700' },
});
