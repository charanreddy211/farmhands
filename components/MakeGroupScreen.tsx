import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { Ionicons } from '@expo/vector-icons';
import { fetchLabourGroup, saveLabourGroup } from '../api/groups';
import { colors } from '../theme';

type Props = {
  leaderId: string;
  leaderName: string;
  onBack: () => void;
};

export default function MakeGroupScreen({ leaderId, leaderName, onBack }: Props) {
  const [name, setName] = useState('');
  const [members, setMembers] = useState<string[]>([]);
  const [availableMembers, setAvailableMembers] = useState<boolean[]>([]);
  // A worker is solo until at least one crew member has been added.
  const [groupEnabled, setGroupEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let active = true;
    fetchLabourGroup(leaderId)
      .then((group) => {
        if (!active) return;
        if (group) {
          setName(group.name || `${leaderName || 'My'}'s group`);
          setMembers(group.memberNames);
          setGroupEnabled(group.workAsGroup !== false && group.memberNames.length > 0);
          const availableNames = new Set((group.availableMemberNames ?? group.memberNames).map((member) => member.toLocaleLowerCase()));
          setAvailableMembers(group.memberNames.map((member) => availableNames.has(member.toLocaleLowerCase())));
        }
      })
      .catch(() => {
        // Loading an optional group must not look like a form failure. Keep the
        // safe solo defaults and let the worker create/save a group normally.
        if (active) setError('');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [leaderId]);

  async function save() {
    const groupName = name.trim() || `${leaderName || 'My'}'s group`;
    if (!name.trim()) setName(groupName);
    if (members.some((member) => !member.trim())) {
      setError('Fill in or remove every blank member name.');
      return;
    }
    const cleanNames = members.map((member) => member.trim());
    if (new Set(cleanNames.map((member) => member.toLocaleLowerCase())).size !== cleanNames.length) {
      setError('Each member name must be unique.');
      return;
    }
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      const group = await saveLabourGroup(leaderId, {
        name: groupName,
        memberNames: cleanNames,
        availableMemberNames: groupEnabled ? cleanNames.filter((_, index) => availableMembers[index]) : [],
        workAsGroup: groupEnabled,
      });
      setMembers(group.memberNames);
      setGroupEnabled(group.workAsGroup !== false && group.memberNames.length > 0);
      setAvailableMembers(group.memberNames.map((member) =>
        group.availableMemberNames.some((available) => available.toLocaleLowerCase() === member.toLocaleLowerCase())));
      setSaved(true);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your group. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return <View style={styles.page}>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <Pressable style={styles.back} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back to worker home">
          <Ionicons name="chevron-back" size={21} color="#2563EB" />
        </Pressable>
        <View style={styles.headerCopy}><Text style={styles.kicker}>YOUR CREW</Text><Text style={styles.title}>My work group</Text></View>
      </View>
      <Text style={styles.subtitle}>Work alone or add trusted workers to work together.</Text>

      {loading ? <View style={styles.loading}><ActivityIndicator color="#2563EB" /><Text style={styles.hint}>Loading your saved group…</Text></View> : <>
        <View style={styles.summaryCard}>
          <View style={styles.summaryIcon}><Ionicons name="people" size={22} color="#2563EB" /></View>
          <View style={styles.summaryCopy}><Text style={styles.summaryTitle}>{name.trim() || 'Your group'}</Text><Text style={styles.summaryMeta}>{groupEnabled ? `${availableMembers.filter(Boolean).length + 1} ${availableMembers.filter(Boolean).length ? 'people' : 'person'} available including you` : 'You are working alone'}</Text></View>
        </View>
        <Text style={styles.label}>GROUP NAME</Text>
        <AppTextInput style={styles.input} value={name} onChangeText={(value) => { setName(value); setSaved(false); }} placeholder="For example, Green Field Crew" maxLength={100} accessibilityLabel="Group name" />
        <Text style={styles.label}>GROUP LEADER</Text>
        <View style={styles.memberRow}>
          <View style={styles.personIcon}><Ionicons name="person" size={17} color="#2563EB" /></View>
          <Text style={styles.memberName}>{leaderName || 'You'} (you)</Text>
          <Ionicons name="checkmark-circle" size={19} color="#46764D" />
        </View>
        <View style={styles.modeCard}>
          <View style={styles.modeCopy}><Text style={styles.modeTitle}>{groupEnabled ? 'Group work is on' : 'Work alone'}</Text><Text style={styles.hint}>{members.length === 0 ? 'Add at least one member to turn on group work.' : groupEnabled ? 'You and ready members can work together.' : 'Only you will be shown as available.'}</Text></View>
          <Switch
            value={groupEnabled}
            onValueChange={(value) => { if (value && members.length === 0) return; setGroupEnabled(value); setSaved(false); }}
            disabled={members.length === 0}
            trackColor={{ false: colors.border, true: '#93C5FD' }}
            thumbColor={groupEnabled ? colors.primary : colors.surfaceMuted}
            ios_backgroundColor={colors.border}
            accessibilityLabel="Work as a group"
          />
        </View>
        <View style={styles.membersHeader}>
          <View><Text style={styles.label}>CREW MEMBERS</Text><Text style={styles.hint}>Add workers, then switch on the ones ready today.</Text></View>
          <Text style={styles.count}>{members.length}/29</Text>
        </View>
        {members.map((member, index) => <View style={styles.memberRow} key={`member-${index}`}>
          <View style={styles.personIcon}><Ionicons name="person-outline" size={17} color="#2563EB" /></View>
          <AppTextInput style={styles.memberInput} value={member} onChangeText={(value) => {
            setMembers((current) => current.map((item, itemIndex) => itemIndex === index ? value : item));
            setSaved(false);
          }} placeholder={`Member ${index + 1} name`} maxLength={80} accessibilityLabel={`Member ${index + 1} name`} />
          <Switch
            value={groupEnabled && (availableMembers[index] ?? true)}
            onValueChange={(value) => {
              setAvailableMembers((current) => current.map((enabled, itemIndex) => itemIndex === index ? value : enabled));
              setSaved(false);
            }}
            disabled={!groupEnabled}
            trackColor={{ false: colors.border, true: '#93C5FD' }}
            thumbColor={(availableMembers[index] ?? true) ? colors.primary : colors.surfaceMuted}
            ios_backgroundColor={colors.border}
            accessibilityLabel={`${member || `Member ${index + 1}`} ready to work`}
          />
          <Pressable onPress={() => {
            setMembers((current) => current.filter((_, itemIndex) => itemIndex !== index));
            setAvailableMembers((current) => current.filter((_, itemIndex) => itemIndex !== index));
            setSaved(false);
          }} accessibilityRole="button" accessibilityLabel={`Remove member ${index + 1}`}>
            <Ionicons name="close-circle-outline" size={21} color="#64748B" />
          </Pressable>
        </View>)}
        <Pressable style={styles.addButton} onPress={() => {
          setMembers((current) => current.length < 29 ? [...current, ''] : current);
          setAvailableMembers((current) => current.length < 29 ? [...current, true] : current);
          setSaved(false);
        }} disabled={members.length >= 29} accessibilityRole="button">
          <Ionicons name="add-circle-outline" size={19} color="#2563EB" />
          <Text style={styles.addText}>{members.length >= 29 ? 'Group is at the 30-person limit' : 'Add a group member'}</Text>
        </Pressable>
        {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
        {saved && <Text style={styles.success} accessibilityRole="alert">Your group has been saved.</Text>}
        <Pressable style={[styles.saveButton, saving && styles.disabled]} onPress={() => { void save(); }} disabled={saving} accessibilityRole="button">
          {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveText}>Save group</Text>}
        </Pressable>
      </>}
    </ScrollView>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  content: { width: '100%', maxWidth: 700, alignSelf: 'center', padding: 20, paddingTop: 26, paddingBottom: 36 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 15 },
  back: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  headerCopy: { flex: 1 },
  kicker: { color: '#2563EB', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  title: { color: '#0F172A', fontSize: 27, fontWeight: '800', marginTop: 2 },
  subtitle: { color: '#64748B', fontSize: 15, lineHeight: 22, marginBottom: 20 },
  loading: { minHeight: 160, alignItems: 'center', justifyContent: 'center', gap: 10 },
  summaryCard: { flexDirection: 'row', alignItems: 'center', gap: 12, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 24, backgroundColor: '#EFF6FF', padding: 16, marginBottom: 20 },
  summaryIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  summaryCopy: { flex: 1 },
  summaryTitle: { color: '#0F172A', fontSize: 18, fontWeight: '800' },
  summaryMeta: { color: '#64748B', fontSize: 14, marginTop: 4 },
  modeCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginBottom: 18, borderRadius: 18, borderWidth: 1, borderColor: '#BFDBFE', backgroundColor: '#EFF6FF' },
  modeCopy: { flex: 1 },
  modeTitle: { color: '#0F172A', fontSize: 15, fontWeight: '800' },
  label: { color: '#64748B', fontSize: 12, fontWeight: '800', letterSpacing: 0.6, marginBottom: 7 },
  input: { minHeight: 54, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 22, backgroundColor: '#FFFFFF', paddingHorizontal: 16, color: '#0F172A', fontSize: 16, marginBottom: 18 },
  memberRow: { minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 22, backgroundColor: '#FFFFFF', paddingHorizontal: 14, marginBottom: 10 },
  personIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#EFF6FF', alignItems: 'center', justifyContent: 'center' },
  memberName: { flex: 1, color: '#0F172A', fontSize: 16, fontWeight: '600' },
  membersHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 3, marginBottom: 11 },
  hint: { color: '#64748B', fontSize: 12, lineHeight: 17 },
  count: { color: '#64748B', fontSize: 13, fontWeight: '700' },
  memberInput: { flex: 1, minHeight: 50, color: '#0F172A', fontSize: 15 },
  addButton: { minHeight: 54, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  addText: { color: '#2563EB', fontSize: 15, fontWeight: '700' },
  error: { color: '#A0443D', fontSize: 13, lineHeight: 18, marginVertical: 8 },
  success: { color: '#32653D', fontSize: 13, marginVertical: 8 },
  saveButton: { minHeight: 58, borderRadius: 30, backgroundColor: '#2563EB', alignItems: 'center', justifyContent: 'center', marginTop: 15 },
  saveText: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  disabled: { opacity: 0.65 },
});
