import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { addTractorManualBlock, removeTractorManualBlock, type TractorManualBlock, type UserProfile } from '../api/profile';
import { colors } from '../theme';

function indiaDate() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}
function shiftDate(date: string, days: number) {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
function dateLabel(date: string) {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
}
function nextStartSlot(now = new Date()) {
  const step = 30 * 60 * 1000;
  const rounded = new Date(Math.ceil((now.getTime() + 60000) / step) * step);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(rounded);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '00';
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' });
  const dateParts = date.formatToParts(rounded);
  const datePart = (type: string) => dateParts.find((item) => item.type === type)?.value ?? '';
  return { date: `${datePart('year')}-${datePart('month')}-${datePart('day')}`, time: `${part('hour')}:${part('minute')}` };
}
function blockLabel(block: TractorManualBlock) {
  return new Date(block.startAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}
const timeOptions = Array.from({ length: 48 }, (_, index) => {
  const hour = Math.floor(index / 2);
  const minute = index % 2 ? '30' : '00';
  return { value: `${String(hour).padStart(2, '0')}:${minute}`, label: `${hour % 12 || 12}:${minute} ${hour < 12 ? 'AM' : 'PM'}` };
});
const durationOptions = Array.from({ length: 24 }, (_, index) => ({ value: String(index + 1), label: `${index + 1} ${index === 0 ? 'hour' : 'hours'}` }));

function SelectionField({ label, value, options, onChange }: { label: string; value: string; options: Array<{ value: string; label: string }>; onChange: (value: string) => void }) {
  const [expanded, setExpanded] = useState(false);
  return <View style={styles.form}>
    <Text style={styles.label}>{label}</Text>
    <Pressable style={styles.select} onPress={() => setExpanded(!expanded)} accessibilityRole="button" accessibilityState={{ expanded }} accessibilityLabel={label}>
      <Text style={styles.date}>{options.find((option) => option.value === value)?.label ?? 'Select'}</Text>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={19} color={colors.primary} />
    </Pressable>
    {expanded && <ScrollView nestedScrollEnabled style={styles.optionList} keyboardShouldPersistTaps="handled">
      {options.map((option) => <Pressable key={option.value} style={[styles.option, value === option.value && styles.optionSelected]}
        onPress={() => { onChange(option.value); setExpanded(false); }} accessibilityRole="button" accessibilityState={{ selected: value === option.value }}>
        <Text style={[styles.optionText, value === option.value && styles.optionTextSelected]}>{option.label}</Text>{value === option.value && <Ionicons name="checkmark-circle" size={19} color={colors.primary} />}
      </Pressable>)}
    </ScrollView>}
  </View>;
}

export default function TractorManualSchedule({ profile, onChange, openOnMount = false, onClose }: {
  profile: UserProfile;
  onChange: (blocks: TractorManualBlock[]) => void;
  openOnMount?: boolean;
  onClose?: () => void;
}) {
  const [initialSlot] = useState(nextStartSlot);
  const [open, setOpen] = useState(openOnMount);
  const [date, setDate] = useState(initialSlot.date);
  const [time, setTime] = useState(initialSlot.time);
  const [hours, setHours] = useState('1');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [dateHint, setDateHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const inFlight = useRef(false);
  const blocks = (profile.tractorManualBlocks ?? []).filter((block) =>
    Date.parse(block.startAt) + block.durationHours * 3600000 > Date.now()).sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));

  function selectTime(value: string) {
    setTime(value);
    setError('');
    const selectedStart = new Date(`${date}T${value}:00+05:30`).getTime();
    if (date === indiaDate() && selectedStart < Date.now()) {
      setDate(shiftDate(date, 1));
      setDateHint('That time has passed today, so the date was moved to tomorrow.');
    } else {
      setDateHint('');
    }
  }

  function openForm() {
    const next = nextStartSlot();
    setDate(next.date); setTime(next.time); setHours('1');
    setDateHint(''); setError(''); setOpen(true);
  }

  async function save() {
    if (inFlight.current) return;
    const start = new Date(`${date}T${time}:00+05:30`);
    const duration = Number(hours);
    if (!name.trim() || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time) || !Number.isFinite(start.getTime())
      || start.getTime() < Date.now() - 60000 || !Number.isInteger(duration) || duration < 1 || duration > 24) {
      setError('Enter the farmer name, a future start time (HH:mm), and 1–24 hours.');
      return;
    }
    inFlight.current = true; setBusy(true); setError('');
    try {
      onChange(await addTractorManualBlock(profile.id, { farmerName: name.trim(), startAt: start.toISOString(), durationHours: duration }));
      setOpen(false); setName(''); onClose?.();
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not reserve this time.'); }
    finally { inFlight.current = false; setBusy(false); }
  }
  async function remove(id: string) {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError('');
    try { onChange(await removeTractorManualBlock(profile.id, id)); setRemoveId(null); }
    catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not release this time.'); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <View style={styles.card}>
    <Text style={styles.title}>Phone bookings</Text>
    <Text style={styles.copy}>Farmer called you? Reserve the time so it won’t be offered in the app.</Text>
    {!open && <Pressable style={styles.primary} onPress={openForm} accessibilityRole="button"><Text style={styles.primaryText}>Add phone booking</Text></Pressable>}
    {open && <View style={styles.formSection}>
      <Text style={styles.label}>Farmer name</Text>
      <AppTextInput style={styles.input} value={name} onChangeText={setName} maxLength={80} placeholder="Farmer name" accessibilityLabel="Farmer name" />
      <Text style={styles.label}>Work date</Text>
      <View style={styles.dateRow}>
        <Pressable style={styles.small} disabled={date <= indiaDate() || busy} onPress={() => { setDate(shiftDate(date, -1)); setDateHint(''); }} accessibilityRole="button" accessibilityLabel="Previous date" accessibilityState={{ disabled: date <= indiaDate() || busy }}><Ionicons name="chevron-back" size={20} color={date <= indiaDate() || busy ? colors.muted : colors.primary} /></Pressable>
        <Text style={styles.date}>{dateLabel(date)}</Text>
        <Pressable style={styles.small} disabled={busy} onPress={() => { setDate(shiftDate(date, 1)); setDateHint(''); }} accessibilityRole="button" accessibilityLabel="Next date" accessibilityState={{ disabled: busy }}><Ionicons name="chevron-forward" size={20} color={colors.primary} /></Pressable>
      </View>
      <SelectionField label="Start time (India)" value={time} options={timeOptions} onChange={selectTime} />
      {!!dateHint && <Text style={styles.copy} accessibilityRole="alert">{dateHint}</Text>}
      <SelectionField label="Duration" value={hours} options={durationOptions} onChange={setHours} />
      {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
      <Pressable style={styles.primary} disabled={busy} onPress={() => { void save(); }} accessibilityRole="button">{busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryText}>Reserve time</Text>}</Pressable>
      <Pressable style={styles.small} disabled={busy} onPress={() => { setOpen(false); setError(''); onClose?.(); }} accessibilityRole="button"><Text style={styles.link}>Cancel</Text></Pressable>
    </View>}
    {blocks.map((block) => <View key={block.id} style={styles.block}>
      <Text style={styles.blockTitle}>{block.farmerName}</Text>
      <Text style={styles.blockType}>Phone booking</Text>
      <Text style={styles.copy}>{blockLabel(block)} · {block.durationHours} h</Text>
      {removeId === block.id ? <View style={styles.row}>
        <Pressable style={styles.small} disabled={busy} accessibilityRole="button" onPress={() => { void remove(block.id); }}><Text style={styles.link}>Confirm release</Text></Pressable>
        <Pressable style={styles.small} disabled={busy} accessibilityRole="button" onPress={() => setRemoveId(null)}><Text style={styles.link}>Cancel</Text></Pressable>
      </View> : <Pressable style={styles.small} onPress={() => setRemoveId(block.id)} accessibilityRole="button"><Text style={styles.link}>Release time</Text></Pressable>}
    </View>)}
    {!open && !!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  card: { padding: 14, gap: 6, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, marginBottom: 12 },
  title: { color: colors.text, fontSize: 19, fontWeight: '800' },
  copy: { color: colors.muted, fontSize: 13, lineHeight: 19 }, label: { color: colors.text, fontSize: 13, fontWeight: '700' },
  form: { gap: 5 },
  formSection: { gap: 8, marginTop: 6, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.border },
  input: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 12, color: colors.text },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 }, date: { flex: 1, textAlign: 'center', color: colors.text, fontWeight: '700' },
  dateRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, borderRadius: 12 },
  primary: { minHeight: 46, marginTop: 4, borderRadius: 23, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center' },
  primaryText: { color: '#fff', fontWeight: '800' }, small: { minHeight: 44, minWidth: 44, paddingHorizontal: 10, justifyContent: 'center', alignItems: 'center' },
  select: { minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderColor: colors.border, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 8 },
  optionList: { maxHeight: 210, borderWidth: 1, borderColor: colors.border, borderRadius: 12 },
  option: { minHeight: 42, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  optionSelected: { backgroundColor: colors.primarySoft },
  optionText: { color: colors.text, fontSize: 14 },
  optionTextSelected: { color: colors.primaryDark, fontWeight: '700' },
  link: { color: colors.primary, fontWeight: '700', fontSize: 16 },
  block: { borderTopWidth: 1, borderColor: colors.border, paddingTop: 10, marginTop: 4, gap: 2 },
  blockTitle: { color: colors.text, fontSize: 16, fontWeight: '800' },
  blockType: { color: colors.primaryDark, fontSize: 12, fontWeight: '700' },
  error: { color: '#B42318', fontSize: 14 },
});
