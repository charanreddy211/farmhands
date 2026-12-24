import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { createIdempotencyKey, fetchBookingMessages, sendBookingMessage, type BookingMessage } from '../api/requests';
import { colors, radii, shadows } from '../theme';
import { MotionPressable } from './ui';

const Pressable = MotionPressable;

type Props = {
  requestId: string;
  workerId: string;
  userId: string;
  otherName: string;
  phone?: string | null;
  onCall?: () => void;
  quickMessages?: readonly string[];
  disabled?: boolean;
};

const DEFAULT_QUICK_MESSAGES = ['Please share your arrival time.', 'Please share the exact farm location.', 'I will call before the work starts.'];

function timeLabel(value: string): string {
  return new Date(value).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

export default function BookingChat({ requestId, workerId, userId, otherName, phone, onCall, quickMessages = DEFAULT_QUICK_MESSAGES, disabled = false }: Props) {
  const [messages, setMessages] = useState<BookingMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);
  const sendIdempotencyKey = useRef<string | null>(null);
  const canCall = Boolean(phone && onCall && !disabled);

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
      const idempotencyKey = sendIdempotencyKey.current
        ?? (sendIdempotencyKey.current = createIdempotencyKey('booking-message'));
      const next = await sendBookingMessage(requestId, workerId, userId, value, idempotencyKey);
      setMessages((current) => [...current, { ...next, senderName: 'You' }]);
      setDraft('');
      sendIdempotencyKey.current = null;
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Could not send your message.');
    } finally {
      setSending(false);
    }
  }

  const renderMessage = (item: BookingMessage) => <View key={item.id} style={[styles.message, item.senderId === userId && styles.myMessage]}>
    <Text style={styles.messageText}>{item.message}</Text>
    <Text style={styles.time}>{item.senderId === userId ? 'You' : item.senderName} · {timeLabel(item.createdAt)}</Text>
  </View>;

  const renderQuickMessages = (fullScreen = false) => {
    const quickMessageButtons = quickMessages.map((message) => <Pressable
      key={message}
      style={({ pressed }) => [styles.quickChip, fullScreen && styles.fullQuickChip, (sending || disabled) && styles.disabled, pressed && !(sending || disabled) && styles.pressed]}
      onPress={() => setDraft(message)}
      disabled={sending || disabled}
      accessibilityRole="button"
      accessibilityLabel={`Use quick message: ${message}`}
    >
      <Text style={styles.quickText}>{message}</Text>
    </Pressable>);
    return fullScreen
      ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.fullQuickRow} keyboardShouldPersistTaps="handled">{quickMessageButtons}</ScrollView>
      : <View style={styles.quickRow}>{quickMessageButtons}</View>;
  };

  const renderComposer = (fullScreen = false) => <>
    {renderQuickMessages(fullScreen)}
    <View style={[styles.composeRow, fullScreen && styles.fullComposeRow]}>
      <AppTextInput
        value={draft}
        onChangeText={setDraft}
        placeholder="Write a message"
        placeholderTextColor={colors.muted}
        style={[styles.input, fullScreen && styles.fullInput]}
        maxLength={500}
        editable={!disabled && !sending}
        returnKeyType="send"
        onSubmitEditing={() => { void send(); }}
        accessibilityLabel="Write a booking message"
      />
      <Pressable
        style={({ pressed }) => [styles.sendButton, fullScreen && styles.fullSendButton, (!draft.trim() || sending || disabled) && styles.disabled, pressed && Boolean(draft.trim()) && !sending && !disabled && styles.pressed]}
        onPress={() => { void send(); }}
        disabled={!draft.trim() || sending || disabled}
        accessibilityRole="button"
        accessibilityLabel="Send message"
      >
        <Ionicons name="send" size={18} color="#FFFFFF" />
      </Pressable>
    </View>
  </>;

  const renderError = () => !!error && <View style={styles.errorRow}>
    <Text style={styles.error} accessibilityRole="alert">{error}</Text>
    <Pressable style={({ pressed }) => [styles.retryButton, pressed && styles.pressed]} onPress={() => { void loadMessages(); }} disabled={loading || sending} accessibilityRole="button">
      <Text style={styles.retryText}>Retry</Text>
    </Pressable>
  </View>;

  return <>
    <View style={styles.card}>
      <View style={styles.headingRow}>
        <View style={styles.icon}><Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.primary} /></View>
        <View style={styles.headingCopy}>
          <Text style={styles.heading}>Chat with {otherName}</Text>
          <Text style={styles.hint}>Share arrival time or farm directions.</Text>
        </View>
        <View style={styles.chatActions}>
          <Pressable style={({ pressed }) => [styles.callButton, !canCall && styles.disabled, pressed && canCall && styles.pressed]} onPress={onCall} disabled={!canCall} accessibilityRole="button" accessibilityLabel={canCall ? `Call ${otherName}` : `Phone number unavailable for ${otherName}`}>
            <Ionicons name="call-outline" size={18} color={canCall ? colors.primary : colors.muted} />
          </Pressable>
          <Pressable style={({ pressed }) => [styles.openButton, pressed && styles.pressed]} onPress={() => setExpanded(true)} disabled={disabled} accessibilityRole="button" accessibilityLabel={`Open chat with ${otherName}`}>
            <Text style={styles.openButtonText}>Open chat</Text>
            <Ionicons name="chevron-forward" size={17} color={colors.primary} />
          </Pressable>
        </View>
      </View>
      {!loading && messages.length > 0 && <Text style={styles.preview} numberOfLines={2}>{messages[messages.length - 1].message}</Text>}
      {loading && <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.hint}>Loading chat…</Text></View>}
      {!loading && messages.length === 0 && <Text style={styles.empty}>No messages yet. Open chat to send an update.</Text>}
      {renderError()}
    </View>

    <Modal visible={expanded} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => setExpanded(false)}>
      <KeyboardAvoidingView style={styles.fullScreen} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={styles.fullHeader}>
          <Pressable style={({ pressed }) => [styles.backButton, pressed && styles.pressed]} onPress={() => setExpanded(false)} accessibilityRole="button" accessibilityLabel="Back to booking details">
            <Ionicons name="chevron-back" size={23} color={colors.text} />
          </Pressable>
          <View style={styles.fullHeaderCopy}>
            <Text style={styles.fullTitle}>Chat with {otherName}</Text>
            <Text style={styles.fullSubtitle}>Booking messages</Text>
          </View>
          <View style={styles.fullHeaderActions}>
            <Pressable style={({ pressed }) => [styles.fullCallButton, !canCall && styles.disabled, pressed && canCall && styles.pressed]} onPress={onCall} disabled={!canCall} accessibilityRole="button" accessibilityLabel={canCall ? `Call ${otherName}` : `Phone number unavailable for ${otherName}`}>
              <Ionicons name="call-outline" size={19} color={canCall ? colors.primary : colors.muted} />
            </Pressable>
            <View style={styles.fullHeaderIcon}><Ionicons name="chatbubble-ellipses-outline" size={20} color={colors.primary} /></View>
          </View>
        </View>
        <View style={styles.conversationNotice}>
          <Ionicons name="shield-checkmark-outline" size={17} color={colors.primary} />
          <Text style={styles.conversationNoticeText}>Use chat to confirm arrival time and farm directions.</Text>
        </View>
        <ScrollView style={styles.fullMessages} contentContainerStyle={styles.fullMessagesContent} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {loading ? <View style={styles.fullLoading}><ActivityIndicator color={colors.primary} /><Text style={styles.hint}>Loading messages…</Text></View>
            : messages.length === 0 ? <View style={styles.fullEmpty}><View style={styles.fullEmptyIcon}><Ionicons name="chatbubble-ellipses-outline" size={26} color={colors.primary} /></View><Text style={styles.fullEmptyTitle}>Start the conversation</Text><Text style={styles.fullEmptyText}>Send a quick message below so both of you know the plan.</Text></View>
              : <View style={styles.fullMessageList}>{messages.map(renderMessage)}</View>}
        </ScrollView>
        <View style={styles.fullComposer}>
          {renderComposer(true)}
          {renderError()}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  card: { marginTop: 16, padding: 16, borderRadius: radii.xl, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, ...shadows.card },
  headingRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  icon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primarySoft },
  headingCopy: { flex: 1, minWidth: 0 },
  heading: { flexShrink: 1, color: colors.text, fontSize: 16, lineHeight: 21, fontWeight: '800' },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  chatActions: { flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 7 },
  callButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.surface },
  openButton: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 10, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.primarySoft },
  openButtonText: { color: colors.primary, fontSize: 12, fontWeight: '800' },
  preview: { color: colors.text, fontSize: 13, lineHeight: 19, marginTop: 13, padding: 11, borderRadius: radii.md, backgroundColor: colors.surfaceMuted },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 14 },
  empty: { color: colors.muted, fontSize: 13, lineHeight: 19, paddingVertical: 14, paddingHorizontal: 12, borderRadius: radii.md, backgroundColor: colors.surfaceMuted },
  messageList: { gap: 8, paddingVertical: 14 },
  message: { alignSelf: 'flex-start', maxWidth: '88%', padding: 10, borderRadius: 14, backgroundColor: colors.surfaceMuted },
  myMessage: { alignSelf: 'flex-end', backgroundColor: colors.primarySoft },
  messageText: { color: colors.text, fontSize: 14, lineHeight: 19 },
  time: { color: colors.muted, fontSize: 10, marginTop: 3 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10 },
  fullQuickRow: { gap: 6, paddingRight: 4, marginBottom: 9 },
  quickChip: { borderRadius: 14, paddingHorizontal: 9, paddingVertical: 7, backgroundColor: colors.surfaceMuted },
  fullQuickChip: { paddingHorizontal: 10, paddingVertical: 8, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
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
  fullScreen: { flex: 1, backgroundColor: colors.background },
  fullHeader: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: colors.border, backgroundColor: colors.surface },
  backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.surfaceMuted },
  fullHeaderCopy: { flex: 1, minWidth: 0 },
  fullTitle: { color: colors.text, fontSize: 19, fontWeight: '800' },
  fullSubtitle: { color: colors.muted, fontSize: 12, marginTop: 2 },
  fullHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fullCallButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, borderWidth: 1, borderColor: colors.primary, backgroundColor: colors.surface },
  fullHeaderIcon: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primarySoft },
  conversationNotice: { flexDirection: 'row', alignItems: 'center', gap: 8, margin: 16, padding: 12, borderRadius: radii.md, backgroundColor: colors.primarySoft },
  conversationNoticeText: { flex: 1, color: colors.muted, fontSize: 12, lineHeight: 17 },
  fullMessages: { flex: 1, paddingHorizontal: 16 },
  fullMessagesContent: { flexGrow: 1, paddingBottom: 12 },
  fullMessageList: { gap: 10, paddingVertical: 4 },
  fullLoading: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 9 },
  fullEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 26 },
  fullEmptyIcon: { width: 58, height: 58, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primarySoft, marginBottom: 12 },
  fullEmptyTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  fullEmptyText: { color: colors.muted, fontSize: 13, lineHeight: 19, textAlign: 'center', marginTop: 5 },
  fullComposer: { paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface },
  fullComposeRow: { gap: 9 },
  fullInput: { minHeight: 48, borderRadius: radii.pill, backgroundColor: colors.surfaceMuted },
  fullSendButton: { width: 48, height: 48 },
});
