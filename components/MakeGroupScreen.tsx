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
  const [hasSavedGroup, setHasSavedGroup] = useState(false);

  useEffect(() => {
    let active = true;
    fetchLabourGroup(leaderId)
      .then((group) => {
        if (!active) return;
        if (group) {
          setHasSavedGroup(true);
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
    const groupName = name.trim();
    if (!groupName) {
      setError('Enter a group name.');
      return;
    }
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
      setHasSavedGroup(true);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your group. Please try again.');
    } finally {
      setSaving(false);
    }
  }

  return <View style={styles.page}>
    <ScrollView style={styles.scroll} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.header}>
        <Pressable style={styles.back} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back to worker home">
          <Ionicons name="chevron-back" size={21} color="#2563EB" />
        </Pressable>
        <Text style={styles.title}>Make this a group</Text>
      </View>

      {loading ? <View style={styles.loading}><ActivityIndicator color="#2563EB" /><Text style={styles.hint}>Loading your saved group…</Text></View> : <>
        <View style={styles.question}>
          <Text style={styles.heading}>How many <Text style={styles.headingAccent}>are you?</Text></Text>
          <Text style={styles.subtitle}>మీరు ఎంతమంది?</Text>
        </View>
        <View style={styles.countCard}>
          <Pressable
            style={[styles.countButton, members.length === 0 && styles.countButtonDisabled]}
            onPress={() => {
              if (!members.length) return;
              setMembers((current) => current.slice(0, -1));
              setAvailableMembers((current) => current.slice(0, -1));
              if (members.length === 1) setGroupEnabled(false);
              setSaved(false);
            }}
            disabled={members.length === 0 || saving}
            accessibilityRole="button"
            accessibilityLabel="Remove one group member"
          >
            <Ionicons name="remove" size={25} color={members.length === 0 ? '#94A3B8' : '#0F172A'} />
          </Pressable>
          <Text style={styles.memberCount}>{members.length + 1}</Text>
          <Pressable
            style={[styles.countButton, members.length >= 29 && styles.countButtonDisabled]}
            onPress={() => {
              if (members.length >= 29) return;
              setMembers((current) => [...current, `Person ${current.length + 2}`]);
              setAvailableMembers((current) => [...current, true]);
              setSaved(false);
            }}
            disabled={members.length >= 29 || saving}
            accessibilityRole="button"
            accessibilityLabel="Add one group member"
          >
            <Ionicons name="add" size={25} color={members.length >= 29 ? '#94A3B8' : '#0F172A'} />
          </Pressable>
        </View>

        <View style={styles.groupNameSection}>
          <Text style={styles.label}>GROUP NAME</Text>
          <AppTextInput
            style={styles.input}
            value={name}
            onChangeText={(value) => { setName(value); setSaved(false); }}
            placeholder="For example, Green Field Crew"
            placeholderTextColor={colors.muted}
            maxLength={100}
            accessibilityLabel="Group name"
          />
        </View>

        <View style={styles.rosterCard}>
          <View style={styles.rosterRow}>
            <View style={styles.numberBadge}><Text style={styles.numberText}>1</Text></View>
            <Text style={styles.memberName} numberOfLines={1}>{leaderName || 'You'} (you)</Text>
            <View style={styles.youBadge}><Text style={styles.youText}>YOU</Text></View>
          </View>
          {members.map((member, index) => <View style={[styles.rosterRow, styles.memberRow]} key={`member-${index}`}>
            <View style={styles.numberBadge}><Text style={styles.numberText}>{index + 2}</Text></View>
            <AppTextInput style={styles.memberInput} value={member} onChangeText={(value) => {
              setMembers((current) => current.map((item, itemIndex) => itemIndex === index ? value : item));
              setSaved(false);
            }} placeholder={`Person ${index + 2}`} maxLength={80} accessibilityLabel={`Group member ${index + 2} name`} />
            <Switch
              value={groupEnabled && (availableMembers[index] ?? true)}
              onValueChange={(value) => {
                setAvailableMembers((current) => current.map((enabled, itemIndex) => itemIndex === index ? value : enabled));
                setSaved(false);
              }}
              disabled={!groupEnabled || saving}
              trackColor={{ false: colors.border, true: '#93C5FD' }}
              thumbColor={(availableMembers[index] ?? true) ? colors.primary : colors.surfaceMuted}
              ios_backgroundColor={colors.border}
              accessibilityLabel={`${member || `Person ${index + 2}`} ready to work`}
            />
            <Pressable
              style={styles.removeButton}
              onPress={() => {
                setMembers((current) => current.filter((_, itemIndex) => itemIndex !== index));
                setAvailableMembers((current) => current.filter((_, itemIndex) => itemIndex !== index));
                if (members.length === 1) setGroupEnabled(false);
                setSaved(false);
              }}
              disabled={saving}
              accessibilityRole="button"
              accessibilityLabel={`Remove group member ${index + 2}`}
            >
              <Ionicons name="close-circle-outline" size={21} color="#64748B" />
            </Pressable>
          </View>)}
        </View>

        <View style={styles.modeCard}>
          <View style={styles.modeCopy}><Text style={styles.modeTitle}>{groupEnabled ? 'Group work is on' : 'Work alone'}</Text><Text style={styles.hint}>{members.length === 0 ? 'Add at least one member to turn on group work.' : groupEnabled ? 'Switch on members ready to work.' : 'Only you will be shown as available.'}</Text></View>
          <Switch
            value={groupEnabled}
            onValueChange={(value) => { if (value && members.length === 0) return; setGroupEnabled(value); setSaved(false); }}
            disabled={members.length === 0 || saving}
            trackColor={{ false: colors.border, true: '#93C5FD' }}
            thumbColor={groupEnabled ? colors.primary : colors.surfaceMuted}
            ios_backgroundColor={colors.border}
            accessibilityLabel="Work as a group"
          />
        </View>
        <View style={styles.signInNote}>
          <Ionicons name="lock-closed-outline" size={17} color="#64748B" />
          <Text style={styles.hint}>Only you sign in. Others do not need the app.</Text>
        </View>
      </>}
    </ScrollView>
    {!loading && <View style={styles.footer}>
      {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
      {saved && <Text style={styles.success} accessibilityRole="alert">Your group has been saved.</Text>}
      <Pressable style={[styles.saveButton, saving && styles.disabled]} onPress={() => { void save(); }} disabled={saving} accessibilityRole="button">
        {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveText}>{hasSavedGroup ? 'Save changes' : 'Create group'}</Text>}
      </Pressable>
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  scroll: { flex: 1 },
  content: { width: '100%', maxWidth: 700, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 18 },
  header: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 25 },
  back: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: '#E2E8F0', backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: '#0F172A', fontSize: 24, lineHeight: 30, fontWeight: '800' },
  question: { marginBottom: 22 },
  heading: { color: '#0F172A', fontSize: 28, lineHeight: 35, fontWeight: '800', letterSpacing: -0.5 },
  headingAccent: { color: '#3477F6' },
  subtitle: { color: '#64748B', fontSize: 16, lineHeight: 23, marginTop: 3 },
  loading: { minHeight: 220, alignItems: 'center', justifyContent: 'center', gap: 10 },
  hint: { color: '#64748B', fontSize: 13, lineHeight: 19 },
  countCard: { minHeight: 122, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 34, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 26, backgroundColor: '#FFFFFF', padding: 18, marginBottom: 20 },
  countButton: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 28, backgroundColor: '#FFFFFF' },
  countButtonDisabled: { backgroundColor: '#F8FAFC' },
  memberCount: { minWidth: 44, color: '#0F172A', fontSize: 48, lineHeight: 58, fontWeight: '800', textAlign: 'center' },
  groupNameSection: { padding: 16, marginBottom: 18, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 22, backgroundColor: '#FFFFFF' },
  modeCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, marginTop: 16, marginBottom: 14, borderRadius: 18, borderWidth: 1, borderColor: '#BFDBFE', backgroundColor: '#EFF6FF' },
  modeCopy: { flex: 1 },
  modeTitle: { color: '#0F172A', fontSize: 15, fontWeight: '800' },
  label: { color: '#64748B', fontSize: 12, fontWeight: '800', letterSpacing: 0.6, marginBottom: 7 },
  input: { minHeight: 50, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 16, backgroundColor: '#FFFFFF', paddingHorizontal: 14, color: '#0F172A', fontSize: 16 },
  rosterCard: { paddingHorizontal: 16, borderWidth: 1, borderColor: '#E2E8F0', borderRadius: 24, backgroundColor: '#FFFFFF' },
  rosterRow: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: 12 },
  memberRow: { borderTopWidth: 1, borderTopColor: '#F1F5F9' },
  numberBadge: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19, backgroundColor: '#F1F5F9' },
  numberText: { color: '#0F172A', fontSize: 15, fontWeight: '800' },
  memberName: { flex: 1, color: '#0F172A', fontSize: 16, fontWeight: '600' },
  youBadge: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 9, backgroundColor: '#E8F7EF' },
  youText: { color: '#257344', fontSize: 11, fontWeight: '800' },
  memberInput: { flex: 1, minWidth: 0, minHeight: 48, color: '#0F172A', fontSize: 15, paddingHorizontal: 0 },
  removeButton: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
  signInNote: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 16, marginBottom: 4 },
  footer: { width: '100%', maxWidth: 700, alignSelf: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 14, backgroundColor: '#FFFFFF' },
  error: { color: '#A0443D', fontSize: 13, lineHeight: 18, marginBottom: 8 },
  success: { color: '#32653D', fontSize: 13, marginBottom: 8 },
  saveButton: { minHeight: 58, borderRadius: 30, backgroundColor: '#2563EB', alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  saveText: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  disabled: { opacity: 0.65 },
});
