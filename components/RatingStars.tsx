import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { MotionPressable } from './ui';
import { colors, radii } from '../theme';

const labels = ['Poor', 'Fair', 'Good', 'Very good', 'Excellent'];

export default function RatingStars({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  return <View style={styles.card}>
    <Text style={styles.prompt}>Tap a star to rate</Text>
    <View style={styles.stars} accessibilityRole="radiogroup" accessibilityLabel="Rating">
      {labels.map((label, index) => <MotionPressable key={label} style={styles.star}
        onPress={() => onChange(index + 1)} accessibilityRole="radio"
        accessibilityLabel={`${index + 1} ${index === 0 ? 'star' : 'stars'}, ${label}`}
        accessibilityState={{ selected: value === index + 1 }}>
        <Ionicons name={index < value ? 'star' : 'star-outline'} size={32} color={index < value ? '#B86B00' : colors.muted} />
      </MotionPressable>)}
    </View>
    <Text style={styles.caption} accessibilityLiveRegion="polite">{value ? `${value} / 5 · ${labels[value - 1]}` : 'Choose 1 to 5 stars'}</Text>
  </View>;
}

const styles = StyleSheet.create({
  card: { alignSelf: 'stretch', alignItems: 'center', gap: 6, padding: 12, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, marginVertical: 12 },
  prompt: { color: colors.text, fontSize: 16, fontWeight: '800' },
  stars: { flexDirection: 'row', justifyContent: 'center', gap: 2 },
  star: { minWidth: 44, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  caption: { color: colors.muted, fontSize: 13, fontWeight: '600' },
});
