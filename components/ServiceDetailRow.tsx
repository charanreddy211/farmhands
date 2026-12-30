import { View } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import Text from './AppText';
import { colors } from '../theme';
import { serviceHomeStyles as styles } from './servicePresentation';

export default function ServiceDetailRow({ icon, label, value }: {
  icon: keyof typeof MaterialCommunityIcons.glyphMap;
  label: string;
  value: string;
}) {
  return <View style={styles.detailRow}>
    <MaterialCommunityIcons name={icon} size={20} color={colors.primary} />
    <Text style={styles.cardText}>{label}</Text>
    <Text style={styles.detailValue}>{value}</Text>
  </View>;
}
