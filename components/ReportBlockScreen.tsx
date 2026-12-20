import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { submitUserReport } from '../api/support';
import { appHeader, appHeaderButton, colors, radii, shadows } from '../theme';
import type { ReportTarget } from './supportTypes';
import { FieldError, MotionPressable } from './ui';

const Pressable = MotionPressable;

type Props = { reporterId: string; target: ReportTarget; onBack: () => void };
const reasons = [{ value: 'unsafe', label: 'I felt unsafe' }, { value: 'no_show', label: 'Did not show up' }, { value: 'wrong_details', label: 'Details were not correct' }, { value: 'inappropriate', label: 'Inappropriate behavior or message' }, { value: 'other', label: 'Other reason' }] as const;

export default function ReportBlockScreen({ reporterId, target, onBack }: Props) {
  const canBlock = Boolean(target.userId);
  const [action, setAction] = useState<'report' | 'block'>('report');
  const [reason, setReason] = useState<typeof reasons[number]['value'] | null>(null);
  const [details, setDetails] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [done, setDone] = useState(false);

  async function submit() {
    if (saving) return;
    if (!reason) {
      setReasonError('Choose a reason before sending.');
      return;
    }
    setReasonError('');
    setSaving(true); setError('');
    try { await submitUserReport({ reporterId, reportedUserId: target.userId, action: canBlock ? action : 'report', reason, details: details.trim() }); setDone(true); }
    catch (submitError) { setError(submitError instanceof Error ? submitError.message : 'Could not send your report. Please try again.'); }
    finally { setSaving(false); }
  }

  const isSupportReport = !target.userId;
  return <View style={styles.page}>
    <View style={[styles.header, appHeader]}><Pressable style={[styles.iconButton, appHeaderButton]} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back"><Ionicons name="chevron-back" size={23} color={colors.primary} /></Pressable><View style={styles.headerCopy}><Text style={styles.title}>{isSupportReport ? 'Report a problem' : 'Report or block'}</Text><Text style={styles.subtitle}>{isSupportReport ? 'Tell us what went wrong' : 'Help keep Farmhands safe'}</Text></View><View style={[styles.headerSpace, { width: 44, height: 44 }]} /></View>
    {done ? <View style={styles.done}><View style={styles.doneIcon}><Ionicons name="checkmark" size={32} color={colors.success} /></View><Text style={styles.doneTitle}>{canBlock && action === 'block' ? `${target.name} is blocked` : 'Report sent'}</Text><Text style={styles.doneCopy}>{canBlock && action === 'block' ? 'You will not see new requests from this person.' : 'Thank you. Our team will review this and keep your account safe.'}</Text><Pressable style={styles.primaryButton} onPress={onBack} accessibilityRole="button"><Text style={styles.primaryButtonText}>Done</Text></Pressable></View> : <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <View style={styles.person}><View style={[styles.avatar, isSupportReport && styles.supportAvatar]}><Ionicons name={isSupportReport ? 'shield-checkmark-outline' : 'person-outline'} size={24} color={colors.primary} /></View><View style={styles.personCopy}><Text style={styles.personLabel}>{isSupportReport ? 'Private message to' : (target.role === 'farmer' ? 'Farmer' : 'Worker')}</Text><Text style={styles.personName}>{target.name}</Text>{isSupportReport && <Text style={styles.personHint}>Our support team will review your message.</Text>}</View></View>
      {canBlock ? <><Text style={styles.question}>What would you like to do?</Text><View style={styles.modeRow}><Pressable style={[styles.mode, action === 'report' && styles.modeSelected]} onPress={() => setAction('report')} accessibilityRole="radio" accessibilityState={{ selected: action === 'report' }}><Ionicons name="flag-outline" size={18} color={action === 'report' ? colors.primary : colors.muted} /><Text style={styles.modeText}>Report</Text></Pressable><Pressable style={[styles.mode, action === 'block' && styles.modeSelected]} onPress={() => setAction('block')} accessibilityRole="radio" accessibilityState={{ selected: action === 'block' }}><Ionicons name="ban-outline" size={18} color={action === 'block' ? colors.primary : colors.muted} /><Text style={styles.modeText}>Block</Text></Pressable></View></> : <Text style={styles.question}>What happened?</Text>}
      <Text style={styles.question}>Why?</Text>{reasons.map((item) => <Pressable key={item.value} style={[styles.reason, reason === item.value && styles.reasonSelected]} onPress={() => { setReason(item.value); setReasonError(''); }} accessibilityRole="radio" accessibilityState={{ selected: reason === item.value }}><Text style={styles.reasonText}>{item.label}</Text><View style={[styles.radio, reason === item.value && styles.radioSelected]}>{reason === item.value && <View style={styles.radioDot} />}</View></Pressable>)}
      <FieldError>{reasonError}</FieldError>
      <Text style={styles.question}>Anything else? <Text style={styles.optional}>(optional)</Text></Text><AppTextInput value={details} onChangeText={setDetails} multiline numberOfLines={4} placeholder="Tell us what happened" placeholderTextColor={colors.muted} style={styles.input} />
      {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}<Pressable style={[styles.primaryButton, saving && styles.disabled]} onPress={() => { void submit(); }} disabled={saving} accessibilityRole="button">{saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>{canBlock && action === 'block' ? 'Block person' : 'Send report'}</Text>}</Pressable><Text style={styles.footerNote}>{canBlock ? `We will not share your report with ${target.name}.` : 'Your message will be sent privately to Farmhands support.'}</Text>
    </ScrollView>}
  </View>;
}

const styles = StyleSheet.create({ page: { flex: 1, backgroundColor: 'transparent' }, header: { minHeight: 86, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20 }, iconButton: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.surface, ...shadows.card }, headerCopy: { flex: 1 }, headerSpace: { width: 46 }, title: { color: colors.text, fontSize: 27, fontWeight: '800' }, subtitle: { color: colors.muted, fontSize: 13, marginTop: 2 }, content: { padding: 20, paddingTop: 4, paddingBottom: 36 }, person: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, marginBottom: 22, borderRadius: radii.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, ...shadows.card }, avatar: { width: 52, height: 52, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primarySoft }, supportAvatar: { backgroundColor: colors.successSoft }, personCopy: { flex: 1 }, personLabel: { color: colors.muted, fontSize: 11 }, personName: { color: colors.text, fontSize: 18, fontWeight: '800', marginTop: 2 }, personHint: { color: colors.muted, fontSize: 12, lineHeight: 17, marginTop: 3 }, question: { color: colors.text, fontSize: 16, fontWeight: '800', marginBottom: 10, marginTop: 5 }, optional: { color: colors.muted, fontSize: 12, fontWeight: '500' }, modeRow: { flexDirection: 'row', gap: 10, marginBottom: 18 }, mode: { flex: 1, minHeight: 54, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, backgroundColor: colors.surface }, modeSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft }, modeText: { color: colors.text, fontSize: 14, fontWeight: '700' }, reason: { minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 15, marginBottom: 8, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }, reasonSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft }, reasonText: { color: colors.text, fontSize: 14, fontWeight: '600' }, radio: { width: 22, height: 22, alignItems: 'center', justifyContent: 'center', borderRadius: 11, borderWidth: 1.5, borderColor: colors.border }, radioSelected: { borderColor: colors.primary }, radioDot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.primary }, input: { minHeight: 104, padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, color: colors.text, backgroundColor: colors.surface, textAlignVertical: 'top', marginBottom: 14 }, error: { color: colors.danger, fontSize: 13, lineHeight: 18, marginBottom: 12 }, primaryButton: { minHeight: 58, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primary, marginTop: 8 }, primaryButtonText: { color: '#FFFFFF', fontSize: 16, fontWeight: '800' }, disabled: { opacity: 0.55 }, pressed: { opacity: 0.78 }, footerNote: { color: colors.muted, fontSize: 11, textAlign: 'center', marginTop: 14 }, done: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28 }, doneIcon: { width: 72, height: 72, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.successSoft, marginBottom: 16 }, doneTitle: { color: colors.text, fontSize: 24, fontWeight: '800', textAlign: 'center' }, doneCopy: { color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 8, marginBottom: 24 },
});
