import { Linking, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { colors } from '../theme';

type Props = { onBack: () => void };

const topics = [
  { icon: 'search-outline' as const, title: 'Finding workers', copy: 'Choose a date, farm location, distance, work, and crop. Then select workers and send a request.' },
  { icon: 'calendar-outline' as const, title: 'Availability', copy: 'Workers can mark each day as solo work, group work, or unavailable.' },
  { icon: 'notifications-outline' as const, title: 'Requests and updates', copy: 'New requests and booking answers appear in Requests, Bookings, or Updates.' },
  { icon: 'chatbubble-ellipses-outline' as const, title: 'After acceptance', copy: 'Use the booking chat to share arrival time or ask for the exact farm location.' },
];

export default function HelpSupportScreen({ onBack }: Props) {
  return <View style={styles.page}>
    <View style={styles.header}>
      <Pressable style={styles.iconButton} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back">
        <Ionicons name="chevron-back" size={23} color={colors.primary} />
      </Pressable>
      <View style={styles.headerCopy}><Text style={styles.title}>Help & Support</Text><Text style={styles.subtitle}>We are here to help</Text></View>
      <View style={styles.headerSpace} />
    </View>
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.hero}><View style={styles.heroIcon}><Ionicons name="help-circle-outline" size={30} color={colors.primary} /></View><Text style={styles.heroTitle}>Need help?</Text><Text style={styles.heroCopy}>Find quick answers below or contact the Farmhands team.</Text></View>
      <Text style={styles.sectionTitle}>Common questions</Text>
      {topics.map((topic) => <View style={styles.topic} key={topic.title}><View style={styles.topicIcon}><Ionicons name={topic.icon} size={20} color={colors.primary} /></View><View style={styles.topicCopy}><Text style={styles.topicTitle}>{topic.title}</Text><Text style={styles.topicText}>{topic.copy}</Text></View></View>)}
      <Text style={styles.sectionTitle}>Contact us</Text>
      <Pressable style={styles.contactCard} onPress={() => { void Linking.openURL('mailto:support@farmhands.app?subject=Farmhands%20help'); }} accessibilityRole="button"><View style={styles.contactIcon}><Ionicons name="mail-outline" size={20} color={colors.primary} /></View><View style={styles.topicCopy}><Text style={styles.topicTitle}>Email support</Text><Text style={styles.topicText}>Tell us what happened and we will help.</Text></View><Ionicons name="chevron-forward" size={19} color={colors.muted} /></Pressable>
      <Pressable style={styles.contactCard} onPress={() => { void Linking.openURL('tel:+919999999999'); }} accessibilityRole="button"><View style={styles.contactIcon}><Ionicons name="call-outline" size={20} color={colors.primary} /></View><View style={styles.topicCopy}><Text style={styles.topicTitle}>Call support</Text><Text style={styles.topicText}>Available during working hours.</Text></View><Ionicons name="chevron-forward" size={19} color={colors.muted} /></Pressable>
      <Text style={styles.note}>For safety, never share OTPs, passwords, or payment details with anyone.</Text>
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' }, header: { minHeight: 86, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20 }, iconButton: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: 23, backgroundColor: colors.surface }, headerCopy: { flex: 1 }, headerSpace: { width: 46 }, title: { color: colors.text, fontSize: 27, fontWeight: '800' }, subtitle: { color: colors.muted, fontSize: 13, marginTop: 2 }, content: { padding: 20, paddingTop: 4, paddingBottom: 36 }, hero: { alignItems: 'center', padding: 24, marginBottom: 22, borderRadius: 24, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }, heroIcon: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center', borderRadius: 29, backgroundColor: colors.primarySoft, marginBottom: 12 }, heroTitle: { color: colors.text, fontSize: 22, fontWeight: '800' }, heroCopy: { color: colors.muted, fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 5 }, sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginBottom: 10, marginTop: 4 }, topic: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 15, marginBottom: 10, borderRadius: 19, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }, topicIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: colors.primarySoft }, topicCopy: { flex: 1 }, topicTitle: { color: colors.text, fontSize: 14, fontWeight: '800' }, topicText: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 3 }, contactCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 15, marginBottom: 10, borderRadius: 19, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }, contactIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 13, backgroundColor: colors.primarySoft }, note: { color: colors.muted, fontSize: 11, lineHeight: 17, textAlign: 'center', marginTop: 16 },
});
