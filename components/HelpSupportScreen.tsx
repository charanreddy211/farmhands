import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import AppDialog from './AppDialog';
import { createSupportTicket, fetchSupportTickets, SupportTicket } from '../api/support';
import { FieldError, MotionPressable } from './ui';

const Pressable = MotionPressable;
import { appHeader, appHeaderButton, colors, radii, shadows } from '../theme';

type Props = { userId: string; onBack: () => void };

const topics = [
  { icon: 'search-outline' as const, title: 'Finding workers', copy: 'Choose a date, farm location, distance, work, and crop. Then select workers and send a request.' },
  { icon: 'calendar-outline' as const, title: 'Availability', copy: 'Workers can mark each day as solo work, group work, or unavailable.' },
  { icon: 'notifications-outline' as const, title: 'Requests and updates', copy: 'New requests and booking answers appear in Bookings or Updates.' },
  { icon: 'chatbubble-ellipses-outline' as const, title: 'After acceptance', copy: 'Use the booking chat to share arrival time or ask for the exact farm location.' },
];

export default function HelpSupportScreen({ userId, onBack }: Props) {
  const [contactError, setContactError] = useState('');
  const [ticketOpen, setTicketOpen] = useState(false);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [subjectError, setSubjectError] = useState('');
  const [messageError, setMessageError] = useState('');
  const [ticketError, setTicketError] = useState('');
  const [ticketSaving, setTicketSaving] = useState(false);
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [ticketsLoading, setTicketsLoading] = useState(true);
  const [ticketsError, setTicketsError] = useState('');
  const [ticketSuccess, setTicketSuccess] = useState(false);

  async function loadTickets() {
    setTicketsLoading(true);
    setTicketsError('');
    try {
      setTickets(await fetchSupportTickets(userId));
    } catch (error) {
      setTicketsError(error instanceof Error ? error.message : 'Could not load support requests.');
    } finally {
      setTicketsLoading(false);
    }
  }

  useEffect(() => { void loadTickets(); }, [userId]);

  async function contactSupport() {
    setContactError('');
    try {
      const opened = await Linking.openURL('mailto:support@farmhands.app?subject=Farmhands%20help');
      if (opened === false) throw new Error('No email app is available on this phone.');
    } catch (error) {
      setContactError(error instanceof Error ? error.message : 'No email app is available on this phone.');
    }
  }

  async function submitTicket() {
    const nextSubjectError = subject.trim().length < 3 ? 'Add a short subject.' : '';
    const nextMessageError = message.trim().length < 10 ? 'Tell us a little more so we can help.' : '';
    setSubjectError(nextSubjectError);
    setMessageError(nextMessageError);
    if (nextSubjectError || nextMessageError) return;
    setTicketSaving(true);
    setTicketError('');
    try {
      await createSupportTicket({ requesterId: userId, subject: subject.trim(), message: message.trim() });
      setSubject('');
      setMessage('');
      setTicketOpen(false);
      setTicketSuccess(true);
      await loadTickets();
    } catch (error) {
      setTicketError(error instanceof Error ? error.message : 'Could not send your support request.');
    } finally {
      setTicketSaving(false);
    }
  }

  return <View style={styles.page}>
    <View style={[styles.header, appHeader]}>
      <Pressable style={[styles.iconButton, appHeaderButton]} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back">
        <Ionicons name="chevron-back" size={23} color={colors.primary} />
      </Pressable>
      <View style={styles.headerCopy}><Text style={styles.title}>Help & Support</Text></View>
      <View style={[styles.headerSpace, { width: 44, height: 44 }]} />
    </View>
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.hero}><View style={styles.heroIcon}><Ionicons name="help-circle-outline" size={30} color={colors.primary} /></View><Text style={styles.heroTitle}>Need help?</Text><Text style={styles.heroCopy}>Find quick answers below or contact the Farmhands team.</Text></View>
      <Text style={styles.sectionTitle}>Common questions</Text>
      {topics.map((topic) => <View style={styles.topic} key={topic.title}><View style={styles.topicIcon}><Ionicons name={topic.icon} size={20} color={colors.primary} /></View><View style={styles.topicCopy}><Text style={styles.topicTitle}>{topic.title}</Text><Text style={styles.topicText}>{topic.copy}</Text></View></View>)}
      <Text style={styles.sectionTitle}>Contact us</Text>
      <Pressable style={styles.contactCard} onPress={() => { setTicketError(''); setTicketOpen(true); }} accessibilityRole="button" accessibilityLabel="Open support ticket form"><View style={styles.contactIcon}><Ionicons name="chatbox-ellipses-outline" size={20} color={colors.primary} /></View><View style={styles.topicCopy}><Text style={styles.topicTitle}>Message support</Text><Text style={styles.topicText}>Send a support request and track its status here.</Text></View><Ionicons name="chevron-forward" size={19} color={colors.muted} /></Pressable>
      {ticketOpen && <View style={styles.ticketCard}>
        <Text style={styles.ticketTitle}>New support request</Text>
        <Text style={styles.ticketCopy}>Include the screen, action, and error you saw. Do not include an OTP or password.</Text>
        <AppTextInput value={subject} onChangeText={(value) => { setSubject(value); setSubjectError(''); }} placeholder="What do you need help with?" placeholderTextColor={colors.muted} style={styles.ticketInput} maxLength={120} accessibilityLabel="Support request subject" />
        <FieldError>{subjectError}</FieldError>
        <AppTextInput value={message} onChangeText={(value) => { setMessage(value); setMessageError(''); }} placeholder="Tell us what happened" placeholderTextColor={colors.muted} style={[styles.ticketInput, styles.ticketMessage]} multiline numberOfLines={4} maxLength={2000} accessibilityLabel="Support request message" />
        <FieldError>{messageError}</FieldError>
        {!!ticketError && <Text style={styles.error} accessibilityRole="alert">{ticketError}</Text>}
        <View style={styles.ticketActions}><Pressable style={styles.secondaryButton} onPress={() => setTicketOpen(false)} disabled={ticketSaving} accessibilityRole="button"><Text style={styles.secondaryButtonText}>Cancel</Text></Pressable><Pressable style={[styles.primaryButton, ticketSaving && styles.disabled]} onPress={() => { void submitTicket(); }} disabled={ticketSaving} accessibilityRole="button">{ticketSaving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>Send request</Text>}</Pressable></View>
      </View>}
      <Pressable style={styles.contactCard} onPress={() => { void contactSupport(); }} accessibilityRole="button" accessibilityLabel="Email Farmhands support"><View style={styles.contactIcon}><Ionicons name="mail-outline" size={20} color={colors.primary} /></View><View style={styles.topicCopy}><Text style={styles.topicTitle}>Email support</Text><Text style={styles.topicText}>Use email if you prefer to contact us outside the app.</Text></View><Ionicons name="chevron-forward" size={19} color={colors.muted} /></Pressable>
      <Text style={styles.sectionTitle}>Your support requests</Text>
      {ticketsLoading ? <View style={styles.ticketLoading}><ActivityIndicator color={colors.primary} /><Text style={styles.topicText}>Loading your requests…</Text></View>
        : ticketsError ? <View style={styles.ticketHistoryError}><Text style={styles.error}>{ticketsError}</Text><Pressable onPress={() => { void loadTickets(); }} accessibilityRole="button"><Text style={styles.retryText}>Try again</Text></Pressable></View>
          : tickets.length === 0 ? <Text style={styles.emptyCopy}>No support requests yet.</Text>
            : <View style={styles.ticketList}>{tickets.map((ticket) => <View key={ticket.id} style={styles.ticketRow}><View style={styles.ticketRowCopy}><Text style={styles.ticketRowTitle}>{ticket.subject}</Text><Text style={styles.ticketRowMessage} numberOfLines={2}>{ticket.message}</Text><Text style={styles.ticketDate}>{new Date(ticket.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</Text></View><Text style={[styles.status, ticket.status === 'resolved' && styles.statusResolved]}>{ticket.status === 'in_progress' ? 'In progress' : ticket.status === 'resolved' ? 'Resolved' : 'Open'}</Text></View>)}</View>}
      <AppDialog visible={Boolean(contactError)} title="Email support" message="We could not open your email app. Copy support@farmhands.app into any email app and tell us what happened." error={contactError} confirmLabel="Okay" onConfirm={() => setContactError('')} />
      <AppDialog visible={ticketSuccess} title="Support request sent" message="Your request is saved. You can check its status from this screen." confirmLabel="Okay" onConfirm={() => setTicketSuccess(false)} />
      <Text style={styles.note}>For safety, never share OTPs, passwords, or payment details with anyone.</Text>
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' }, header: { minHeight: 86, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20 }, iconButton: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.surface, ...shadows.card }, headerCopy: { flex: 1 }, headerSpace: { width: 46 }, title: { color: colors.text, fontSize: 27, fontWeight: '800' }, content: { padding: 20, paddingTop: 4, paddingBottom: 36 }, hero: { alignItems: 'center', padding: 24, marginBottom: 22, borderRadius: radii.xl, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, ...shadows.card }, heroIcon: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primarySoft, marginBottom: 12 }, heroTitle: { color: colors.text, fontSize: 22, fontWeight: '800' }, heroCopy: { color: colors.muted, fontSize: 14, lineHeight: 20, textAlign: 'center', marginTop: 5 }, sectionTitle: { color: colors.text, fontSize: 16, fontWeight: '800', marginBottom: 10, marginTop: 18 }, topic: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 15, marginBottom: 10, borderRadius: radii.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, ...shadows.card }, topicIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: radii.sm, backgroundColor: colors.primarySoft }, topicCopy: { flex: 1 }, topicTitle: { color: colors.text, fontSize: 14, fontWeight: '800' }, topicText: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 3 }, contactCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 15, marginBottom: 10, borderRadius: radii.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, ...shadows.card }, contactIcon: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: radii.sm, backgroundColor: colors.primarySoft }, ticketCard: { padding: 16, marginBottom: 12, borderRadius: radii.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.primarySoft, ...shadows.card }, ticketTitle: { color: colors.text, fontSize: 16, fontWeight: '800' }, ticketCopy: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 4, marginBottom: 12 }, ticketInput: { minHeight: 50, paddingHorizontal: 14, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, color: colors.text, backgroundColor: colors.surfaceMuted, marginTop: 8 }, ticketMessage: { minHeight: 104, paddingTop: 13, textAlignVertical: 'top' }, ticketActions: { flexDirection: 'row', gap: 10, marginTop: 14 }, secondaryButton: { flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }, secondaryButtonText: { color: colors.text, fontSize: 14, fontWeight: '800' }, primaryButton: { flex: 1, minHeight: 50, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primary }, primaryButtonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' }, ticketLoading: { alignItems: 'center', gap: 8, paddingVertical: 18 }, ticketHistoryError: { padding: 14, borderRadius: radii.md, backgroundColor: colors.dangerSoft }, error: { color: colors.danger, fontSize: 13, lineHeight: 18 }, retryText: { color: colors.primary, fontSize: 13, fontWeight: '800', marginTop: 8 }, emptyCopy: { color: colors.muted, fontSize: 13, lineHeight: 19, paddingVertical: 8 }, ticketList: { gap: 10 }, ticketRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, padding: 14, borderRadius: radii.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border }, ticketRowCopy: { flex: 1 }, ticketRowTitle: { color: colors.text, fontSize: 14, fontWeight: '800' }, ticketRowMessage: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 3 }, ticketDate: { color: colors.muted, fontSize: 11, marginTop: 5 }, status: { color: colors.warning, fontSize: 11, fontWeight: '800', backgroundColor: colors.warningSoft, borderRadius: radii.pill, paddingHorizontal: 9, paddingVertical: 5 }, statusResolved: { color: colors.success, backgroundColor: colors.successSoft }, disabled: { opacity: 0.55 }, note: { color: colors.muted, fontSize: 11, lineHeight: 17, textAlign: 'center', marginTop: 16 }, pressed: { opacity: 0.8 },
});
