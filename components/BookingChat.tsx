import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { fetchBookingMessages, sendBookingMessage, type BookingMessage } from '../api/requests';
import { colors, radii, shadows } from '../theme';
import { MotionPressable } from './ui';

const Pressable = MotionPressable;

type Props = {
  requestId: string;
  workerId: string;
  userId: string;
  otherName: string;
  disabled?: boolean;
};

const QUICK_MESSAGES = ['I will reach at 9 AM.', 'Please share the exact farm location.', 'I will call before I come.'];

function timeLabel(value: string): string {
  return new Date(value).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

export default function BookingChat({ requestId, workerId, userId, otherName, disabled = false }: Props) {
  const [messages, setMessages] = useState<BookingMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');

  const loadMessages = useCallback(async () => {
    try {
      const next = await fetchBookingMessages(requestId, workerId, userId);
      setMessages(next);
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load messages.');
    } finally {
      setLoading(false);
    }
  }, [requestId, userId, workerId]);

  useEffect(() => {
    void loadMessages();
    const interval = setInterval(() => { void loadMessages(); }, 15000);
    return () => clearInterval(interval);
  }, [loadMessages]);

  async function send(message = draft) {
    const value = message.trim();
    if (!value || sending || disabled) return;
    setSending(true);
    setError('');
    try {
      const next = await sendBookingMessage(requestId, workerId, userId, value);
      setMessages((current) => [...current, { ...next, senderName: 'You' }]);
      setDraft('');
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Could not send your message.');
    } finally {
      setSending(false);
    }
  }

  return <View style={styles.card}>
    <View style={styles.headingRow}>
      <View style={styles.icon}><Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.primary} /></View>
      <View style={styles.headingCopy}><Text style={styles.heading}>Message {otherName}</Text><Text style={styles.hint}>Keep plans clear before the workday.</Text></View>
    </View>
    {loading ? <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.hint}>Loading messages…</Text></View>
      : messages.length === 0 ? <Text style={styles.empty}>No messages yet. Send a quick update below.</Text>
        : <View style={styles.messageList}>{messages.slice(-5).map((item) => <View key={item.id} style={[styles.message, item.senderId === userId && styles.myMessage]}>
          <Text style={styles.messageText}>{item.message}</Text><Text style={styles.time}>{item.senderId === userId ? 'You' : item.senderName} · {timeLabel(item.createdAt)}</Text>
        </View>)}</View>}
    <View style={styles.quickRow}>{QUICK_MESSAGES.map((message) => <Pressable key={message} style={({ pressed }) => [styles.quickChip, (sending || disabled) && styles.disabled, pressed && !(sending || disabled) && styles.pressed]} onPress={() => setDraft(message)} disabled={sending || disabled} accessibilityRole="button" accessibilityLabel={`Use quick message: ${message}`}><Text style={styles.quickText}>{message}</Text></Pressable>)}</View>
    <View style={styles.composeRow}>
      <AppTextInput value={draft} onChangeText={setDraft} placeholder="Write a message" placeholderTextColor={colors.muted} style={styles.input} maxLength={500} editable={!disabled && !sending} accessibilityLabel="Write a booking message" />
      <Pressable style={({ pressed }) => [styles.sendButton, (!draft.trim() || sending || disabled) && styles.disabled, pressed && Boolean(draft.trim()) && !sending && !disabled && styles.pressed]} onPress={() => { void send(); }} disabled={!draft.trim() || sending || disabled} accessibilityRole="button" accessibilityLabel="Send message"><Ionicons name="send" size={18} color="#FFFFFF" /></Pressable>
    </View>
    {!!error && <View style={styles.errorRow}>
      <Text style={styles.error} accessibilityRole="alert">{error}</Text>
      <Pressable style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]} onPress={() => { void loadMessages(); }} disabled={loading || sending} accessibilityRole="button">
        <Text style={styles.retryText}>Retry</Text>
      </Pressable>
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  card: { marginTop: 16, padding: 16, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  headingCopy: { flex: 1 },
  heading: { color: colors.text, fontSize: 16, fontWeight: '800' },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 14 },
  empty: { color: colors.muted, fontSize: 13, lineHeight: 19, paddingVertical: 14, paddingHorizontal: 12, borderRadius: radii.md, backgroundColor: colors.surfaceMuted },
  messageList: { gap: 8, paddingVertical: 14 },
  message: { alignSelf: 'flex-start', maxWidth: '88%', padding: 10, borderRadius: 14, backgroundColor: colors.surfaceMuted },
  myMessage: { alignSelf: 'flex-end', backgroundColor: colors.primarySoft },
  messageText: { color: colors.text, fontSize: 14, lineHeight: 19 },
  time: { color: colors.muted, fontSize: 10, marginTop: 3 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  quickChip: { borderRadius: 14, paddingHorizontal: 9, paddingVertical: 7, backgroundColor: colors.surfaceMuted },
  quickText: { color: colors.primary, fontSize: 11, fontWeight: '700' },
  composeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { flex: 1, minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: radii.lg, paddingHorizontal: 13, color: colors.text, fontSize: 14, backgroundColor: colors.surface },
  sendButton: { width: 44, height: 44, borderRadius: radii.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary },
  disabled: { opacity: 0.5 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 },
  error: { flex: 1, color: colors.danger, fontSize: 12, lineHeight: 17 },
  retryButton: { minHeight: 34, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderRadius: 17, backgroundColor: colors.dangerSoft },
  retryText: { color: colors.danger, fontSize: 12, fontWeight: '800' },
  pressed: { transform: [{ scale: 0.98 }] },
});
