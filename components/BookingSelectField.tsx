import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { MotionPressable } from './ui';
import { colors, radii } from '../theme';

export default function BookingSelectField({ label, value, options, formatLabel = (item) => item, onSelect, error }: {
  label: string;
  value: string;
  options: string[];
  formatLabel?: (item: string) => string;
  onSelect: (item: string) => void;
  error?: string;
}) {
  const [open, setOpen] = useState(false);
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <MotionPressable style={[styles.trigger, open && styles.active, !!error && styles.invalid]}
      onPress={() => setOpen((current) => !current)} accessibilityRole="button"
      accessibilityLabel={`${label}: ${value ? formatLabel(value) : 'Select'}`} accessibilityState={{ expanded: open }}>
      <Text style={[styles.value, !value && styles.placeholder]} numberOfLines={1}>{value ? formatLabel(value) : 'Select an option'}</Text>
      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={20} color={colors.primary} />
    </MotionPressable>
    {open && <View style={styles.menu}>
      <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={styles.options}>
        {options.map((option) => <MotionPressable key={option} style={[styles.option, value === option && styles.active]}
          accessibilityRole="radio" accessibilityState={{ checked: value === option }}
          onPress={() => { onSelect(option); setOpen(false); }}>
          <Text style={styles.optionText}>{formatLabel(option)}</Text>
          {value === option && <Ionicons name="checkmark-circle" size={20} color={colors.primary} />}
        </MotionPressable>)}
      </ScrollView>
    </View>}
    {!!error && <Text style={styles.error}>{error}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  field: { marginTop: 12, marginBottom: 4 },
  label: { color: colors.text, fontSize: 15, fontWeight: '700', marginBottom: 7 },
  trigger: { minHeight: 52, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  active: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  value: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '600' },
  placeholder: { color: colors.muted, fontWeight: '400' },
  menu: { marginTop: 5, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, overflow: 'hidden' },
  options: { maxHeight: 220, flexGrow: 0 },
  option: { minHeight: 46, paddingHorizontal: 14, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  optionText: { flex: 1, color: colors.text, fontSize: 15 },
  invalid: { borderColor: colors.danger },
  error: { color: colors.danger, fontSize: 13, marginTop: 5 },
});
