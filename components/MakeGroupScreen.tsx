import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Switch, View } from 'react-native';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { Ionicons } from '@expo/vector-icons';
import { fetchLabourGroup, fetchSuggestedLabourGroupName, saveLabourGroup } from '../api/groups';
import { appHeaderButton, colors, radii, shadows, spacing } from '../theme';
import { MotionPressable } from './ui';

const Pressable = MotionPressable;

type Props = {
  leaderId: string;
  leaderName: string;
  leaderArea?: string;
  onBack: () => void;
};

function defaultGroupName(leaderName: string, leaderArea: string | undefined, leaderId: string): string {
  const locality = leaderArea
    ?.split(',')
    .map((part) => part.trim())
    .find((part) => part.length >= 2 && !/[0-9+]/.test(part));
  const firstName = leaderName.trim().split(/\s+/)[0] || 'my';
  const source = locality || firstName;
  const slug = source
    .toLocaleLowerCase()
    .replace(/[^\p{Letter}\p{Number}]+/gu, '-')
    .replace(/^-+|-+$/g, '');
  // Keep the first render useful even when the API is waking up. The server
  // replaces this with the next guaranteed-free number when it responds.
  let seed = 0;
  for (const character of leaderId) seed = (seed * 31 + character.charCodeAt(0)) >>> 0;
  const localNumber = (seed % 9) + 1;
  return `${slug || 'my'}-group-${localNumber}`;
}

export default function MakeGroupScreen({ leaderId, leaderName, leaderArea, onBack }: Props) {
  const suggestedGroupName = defaultGroupName(leaderName, leaderArea, leaderId);
  const [name, setName] = useState(suggestedGroupName);
  const [members, setMembers] = useState<string[]>([]);
  const [availableMembers, setAvailableMembers] = useState<boolean[]>([]);
  // A worker is solo until at least one crew member has been added.
  const [groupEnabled, setGroupEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const [hasSavedGroup, setHasSavedGroup] = useState(false);
  const [loadWarning, setLoadWarning] = useState('');

  useEffect(() => {
    let active = true;
    fetchLabourGroup(leaderId)
      .then((group) => {
        if (!active) return;
        if (group) {
          setHasSavedGroup(true);
          setName(group.name || suggestedGroupName);
          setMembers(group.memberNames);
          setGroupEnabled(group.workAsGroup !== false && group.memberNames.length > 0);
          const availableNames = new Set((group.availableMemberNames ?? group.memberNames).map((member) => member.toLocaleLowerCase()));
          setAvailableMembers(group.memberNames.map((member) => availableNames.has(member.toLocaleLowerCase())));
        } else {
          // The server checks existing groups so two workers from the same
          // village receive different defaults, such as hyd-group-1.
          fetchSuggestedLabourGroupName(leaderId)
            .then((suggestedName) => { if (active) setName(suggestedName); })
            .catch(() => { /* Keep the local village/name fallback. */ });
        }
      })
      .catch(() => {
        // Keep the safe solo defaults, but tell the worker that the saved group
        // could not be restored so they do not unknowingly overwrite it.
        if (active) setLoadWarning('Your saved group could not be loaded. You can continue with a new group or try again later.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [leaderId, suggestedGroupName]);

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
    if (groupEnabled && !availableMembers.some(Boolean)) {
      setError('Turn on at least one group member who is ready to work.');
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
      setName(group.name);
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
          <Ionicons name="chevron-back" size={21} color={colors.primary} />
        </Pressable>
        <Text style={styles.title}>Make this a group</Text>
      </View>

      {loading ? <View style={styles.loading}><ActivityIndicator color={colors.primary} /><Text style={styles.hint}>Loading your saved group…</Text></View> : <>
        {!!loadWarning && <View style={styles.warning}><Ionicons name="warning-outline" size={18} color={colors.warning} /><Text style={styles.warningText}>{loadWarning}</Text></View>}
        <View style={styles.question}>
          <Text style={styles.heading}>How many people are in your <Text style={styles.headingAccent}>group?</Text></Text>
        </View>
        <View style={styles.countCard}>
          <Pressable
            style={({ pressed }) => [styles.countButton, members.length === 0 && styles.countButtonDisabled, pressed && styles.pressed]}
            onPress={() => {
              if (!members.length) return;
              setMembers((current) => current.slice(0, -1));
              setAvailableMembers((current) => current.slice(0, -1));
              if (members.length === 1) setGroupEnabled(false);
              setError('');
              setSaved(false);
            }}
            disabled={members.length === 0 || saving}
            accessibilityRole="button"
            accessibilityLabel="Remove one group member"
          >
            <Ionicons name="remove" size={25} color={members.length === 0 ? colors.muted : colors.text} />
          </Pressable>
          <Text style={styles.memberCount}>{members.length + 1}</Text>
          <Pressable
            style={({ pressed }) => [styles.countButton, members.length >= 29 && styles.countButtonDisabled, pressed && styles.pressed]}
            onPress={() => {
              if (members.length >= 29) return;
              setMembers((current) => [...current, `Person ${current.length + 2}`]);
              // New members must opt in explicitly. A placeholder name should
              // never silently make somebody appear available to farmers when
              // the worker is in solo mode. Group mode intentionally starts
              // new members on, with the option to turn an individual off.
              setAvailableMembers((current) => [...current, groupEnabled]);
              setError('');
              setSaved(false);
            }}
            disabled={members.length >= 29 || saving}
            accessibilityRole="button"
            accessibilityLabel="Add one group member"
          >
            <Ionicons name="add" size={25} color={members.length >= 29 ? colors.muted : colors.text} />
          </Pressable>
        </View>

        <View style={styles.groupNameSection}>
          <Text style={styles.label}>GROUP NAME</Text>
          <AppTextInput
            style={styles.input}
            value={name}
            onChangeText={(value) => { setName(value); setError(''); setSaved(false); }}
            placeholder="For example, Green Field Crew"
            placeholderTextColor={colors.muted}
            maxLength={100}
            accessibilityLabel="Group name"
          />
          <Text style={styles.fieldHint}>You can change this name anytime.</Text>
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
              setError('');
              setSaved(false);
            }} placeholder={`Person ${index + 2}`} maxLength={80} accessibilityLabel={`Group member ${index + 2} name`} />
            <Switch
              value={groupEnabled && (availableMembers[index] ?? true)}
              onValueChange={(value) => {
                setAvailableMembers((current) => current.map((enabled, itemIndex) => itemIndex === index ? value : enabled));
                setError('');
                setSaved(false);
              }}
              disabled={!groupEnabled || saving}
              trackColor={{ false: colors.border, true: colors.primarySoft }}
              thumbColor={(availableMembers[index] ?? true) ? colors.primary : colors.surfaceMuted}
              ios_backgroundColor={colors.border}
              accessibilityLabel={`${member || `Person ${index + 2}`} ready to work`}
            />
            <Pressable
              style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]}
              onPress={() => {
                setMembers((current) => current.filter((_, itemIndex) => itemIndex !== index));
                setAvailableMembers((current) => current.filter((_, itemIndex) => itemIndex !== index));
                if (members.length === 1) setGroupEnabled(false);
                setError('');
                setSaved(false);
              }}
              disabled={saving}
              accessibilityRole="button"
              accessibilityLabel={`Remove group member ${index + 2}`}
            >
              <Ionicons name="close-circle-outline" size={21} color={colors.muted} />
            </Pressable>
          </View>)}
        </View>

        <View style={styles.modeCard}>
          <View style={styles.modeCopy}><Text style={styles.modeTitle}>{groupEnabled ? 'Group work is on' : 'Work alone'}</Text><Text style={styles.hint}>{members.length === 0 ? 'Add at least one member to turn on group work.' : groupEnabled ? 'Everyone is on. Turn off anyone who should not work today.' : 'Only you will be shown as available.'}</Text></View>
          <Switch
            value={groupEnabled}
            onValueChange={(value) => {
              if (value && members.length === 0) return;
              setGroupEnabled(value);
              // The main switch is the quick “everyone” control. Individual
              // switches remain available while group mode is on so the
              // worker can exclude one person without leaving group mode.
              setAvailableMembers((current) => current.map(() => value));
              setError('');
              setSaved(false);
            }}
            disabled={members.length === 0 || saving}
            trackColor={{ false: colors.border, true: colors.primarySoft }}
            thumbColor={groupEnabled ? colors.primary : colors.surfaceMuted}
            ios_backgroundColor={colors.border}
            accessibilityLabel="Work as a group. Turn all members on or off"
          />
        </View>
        <View style={styles.signInNote}>
          <Ionicons name="lock-closed-outline" size={17} color={colors.muted} />
          <Text style={styles.hint}>Only you sign in. Others do not need the app.</Text>
        </View>
      </>}
    </ScrollView>
    {!loading && <View style={styles.footer}>
      {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
      {saved && <Text style={styles.success} accessibilityRole="alert">Your group has been saved.</Text>}
      <Pressable style={({ pressed }) => [styles.saveButton, saving && styles.disabled, pressed && !saving && styles.pressed]} onPress={() => { void save(); }} disabled={saving} accessibilityRole="button">
        {saving ? <ActivityIndicator color={colors.surface} /> : <Text style={styles.saveText}>{hasSavedGroup ? 'Save changes' : 'Create group'}</Text>}
      </Pressable>
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  scroll: { flex: 1 },
  content: { width: '100%', maxWidth: 700, alignSelf: 'center', paddingHorizontal: spacing.xl, paddingTop: spacing.xl, paddingBottom: spacing.lg },
  header: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.xxl },
  back: { ...appHeaderButton },
  title: { flex: 1, color: colors.text, fontSize: 24, lineHeight: 30, fontWeight: '800' },
  question: { marginBottom: spacing.xxl },
  heading: { color: colors.text, fontSize: 28, lineHeight: 35, fontWeight: '800', letterSpacing: -0.5 },
  headingAccent: { color: colors.primary },
  loading: { minHeight: 220, alignItems: 'center', justifyContent: 'center', gap: 10 },
  warning: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.md, marginBottom: spacing.lg, borderWidth: 1, borderColor: colors.warningSoft, borderRadius: radii.md, backgroundColor: colors.warningSoft },
  warningText: { flex: 1, color: colors.warning, fontSize: 13, lineHeight: 19 },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  fieldHint: { color: colors.muted, fontSize: 12, lineHeight: 18, marginTop: 7 },
  countCard: { minHeight: 122, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xxxl, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, backgroundColor: colors.surface, padding: spacing.lg, marginBottom: spacing.xl, ...shadows.card },
  countButton: { width: 56, height: 56, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: radii.pill, backgroundColor: colors.surface },
  countButtonDisabled: { backgroundColor: colors.surfaceMuted },
  memberCount: { minWidth: 44, color: colors.text, fontSize: 48, lineHeight: 58, fontWeight: '800', textAlign: 'center' },
  groupNameSection: { padding: spacing.lg, marginBottom: spacing.lg, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  modeCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md, marginTop: spacing.lg, marginBottom: spacing.md, borderRadius: radii.lg, borderWidth: 1, borderColor: colors.primarySoft, backgroundColor: colors.primarySoft },
  modeCopy: { flex: 1 },
  modeTitle: { color: colors.text, fontSize: 15, fontWeight: '800' },
  label: { color: colors.muted, fontSize: 12, fontWeight: '800', letterSpacing: 0.6, marginBottom: 7 },
  input: { minHeight: 50, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, backgroundColor: colors.surface, paddingHorizontal: spacing.md, color: colors.text, fontSize: 16 },
  rosterCard: { paddingHorizontal: spacing.lg, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  rosterRow: { minHeight: 70, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  memberRow: { borderTopWidth: 1, borderTopColor: colors.surfaceMuted },
  numberBadge: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.surfaceMuted },
  numberText: { color: colors.text, fontSize: 15, fontWeight: '800' },
  memberName: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '600' },
  youBadge: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: radii.sm, backgroundColor: colors.successSoft },
  youText: { color: colors.success, fontSize: 11, fontWeight: '800' },
  memberInput: { flex: 1, minWidth: 0, minHeight: 48, color: colors.text, fontSize: 15, paddingHorizontal: 0 },
  removeButton: { width: 32, height: 40, alignItems: 'center', justifyContent: 'center' },
  signInNote: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 16, marginBottom: 4 },
  footer: { width: '100%', maxWidth: 700, alignSelf: 'center', paddingHorizontal: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing.md, backgroundColor: colors.surface },
  error: { color: colors.danger, fontSize: 13, lineHeight: 18, marginBottom: spacing.sm },
  success: { color: colors.success, fontSize: 13, marginBottom: spacing.sm },
  saveButton: { minHeight: 58, borderRadius: radii.pill, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center', marginTop: spacing.xs, ...shadows.card },
  saveText: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  disabled: { opacity: 0.65 },
  pressed: { transform: [{ scale: 0.98 }] },
});
