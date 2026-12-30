import { View } from 'react-native';
import Text from './AppText';
import { serviceProgressStyles as styles } from './servicePresentation';

export default function ServiceProgress({ label, step, total }: { label: string; step: number; total: number }) {
  return <View style={styles.progressBlock} accessibilityLabel={`Step ${step} of ${total}`}>
    <View style={styles.progressHeader}>
      <Text style={styles.progressLabel}>{label}</Text>
      <Text style={styles.progressCount}>Step {step} of {total}</Text>
    </View>
    <View style={styles.progressTrack}>
      {Array.from({ length: total }, (_, index) => <View key={index}
        style={[styles.progressSegment, index < step && styles.progressSegmentActive]} />)}
    </View>
  </View>;
}
