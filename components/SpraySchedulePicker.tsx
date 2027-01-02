import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { InlineNotice, SecondaryButton } from './ui';
import { SprayCard, sprayDateLabel, sprayTimeLabel } from './SprayUI';
import { colors, radii } from '../theme';
import type { SpraySlot } from '../api/spray';

type Duration = number | 'custom';
type Props = {
  children?: ReactNode;
  dates: string[];
  date: string;
  onDate: (date: string) => void;
  duration: Duration;
  customMinutes: string;
  onDuration: (duration: Duration) => void;
  onCustomMinutes: (value: string) => void;
  validDuration: boolean;
  slots: SpraySlot[];
  selected: SpraySlot | null;
  onSlot: (slot: SpraySlot) => void;
  loading: boolean;
  error: string;
  onRetry: () => void;
};

const durations: Duration[] = [15, 25, 30, 45, 60, 90, 120, 'custom'];

export default function SpraySchedulePicker(props: Props) {
  const { fontScale } = useWindowDimensions();
  const [showDates, setShowDates] = useState(false);
  const [showTimes, setShowTimes] = useState(false);
  const [showDurations, setShowDurations] = useState(false);
  const [editingTime, setEditingTime] = useState(false);
  const [stripWidth, setStripWidth] = useState(0);
  // Keep date targets usable on narrow phones and with larger accessibility text.
  const dayWidth = Math.max(44, 52 * fontScale);
  const visibleDays = Math.min(7, Math.max(1, Math.floor((stripWidth + 4) / (dayWidth + 4))));
  const wideTimes = fontScale > 1.3 || stripWidth < 300;
  const visibleDurations = showDurations ? durations : durations.filter((value) =>
    value === 25 || value === 45 || value === 60 || value === 'custom' || value === props.duration);
  const available = props.slots.filter((slot) => slot.available && Date.parse(slot.startAt) > Date.now());
  const selectedDateOutsideStrip = !props.dates.slice(0, visibleDays).includes(props.date);
  return <SprayCard>
    {props.children}
    <View style={props.children ? styles.sectionDivider : styles.section}>
      <View style={styles.headingRow}>
        <View style={styles.iconBox}><Ionicons name="calendar-outline" size={21} color={colors.primary} /></View>
        <View style={styles.copy}><Text style={styles.heading}>Choose a date</Text>
          <Text style={styles.hint}>{new Date(`${props.date}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })}</Text></View>
      </View>
      <View style={styles.dateStrip} onLayout={(event) => setStripWidth(event.nativeEvent.layout.width)}>{props.dates.slice(0, visibleDays).map((day, index) => {
        const d = new Date(`${day}T00:00:00Z`);
        const selected = day === props.date;
        return <Pressable key={day} accessibilityRole="radio" accessibilityLabel={sprayDateLabel(day)} aria-checked={selected} accessibilityState={{ checked: selected }}
          onPress={() => { props.onDate(day); setShowTimes(false); }} style={[styles.day, selected && styles.active]}>
          <Text style={[styles.dayName, selected && styles.white]}>{index === 0 ? 'Today' : d.toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' })}</Text>
          <Text style={[styles.dayNumber, selected && styles.white]}>{d.getUTCDate()}</Text>
        </Pressable>;
      })}</View>
      {selectedDateOutsideStrip && <Text style={styles.hint}>Selected · {sprayDateLabel(props.date)}</Text>}
      <Pressable style={styles.link} accessibilityRole="button" aria-expanded={showDates} accessibilityState={{ expanded: showDates }} onPress={() => setShowDates(!showDates)}>
        <Text style={styles.linkText}>{showDates ? 'Show fewer dates' : 'More dates'}</Text>
        <Ionicons name={showDates ? 'chevron-up' : 'chevron-down'} size={17} color={colors.primary} />
      </Pressable>
      {showDates && <View style={styles.wrap}>{props.dates.slice(visibleDays).map((day) => <Pressable key={day} accessibilityRole="radio"
        aria-checked={props.date === day} accessibilityState={{ checked: props.date === day }} onPress={() => { props.onDate(day); setShowTimes(false); }}
        style={[styles.extraDay, props.date === day && styles.active]}><Text style={[styles.smallText, props.date === day && styles.white]}>{sprayDateLabel(day)}</Text></Pressable>)}</View>}
    </View>
    <View style={styles.sectionDivider}>
      <View style={styles.headingRow}>
        <View style={styles.iconBox}><Ionicons name="time-outline" size={21} color={colors.primary} /></View>
        <View style={styles.copy}><Text style={styles.heading}>Work duration</Text><Text style={styles.hint}>How long will spraying take?</Text></View>
      </View>
      <View style={styles.wrap} accessibilityRole="radiogroup">{visibleDurations.map((value) => {
        const selected = props.duration === value;
        const label = value === 'custom' ? 'Custom' : value % 60 === 0 ? `${value / 60} hr` : `${value} min`;
        return <Pressable key={value} accessibilityRole="radio" aria-checked={selected} accessibilityState={{ checked: selected }}
          onPress={() => { props.onDuration(value); setShowTimes(false); }} style={[styles.duration, selected && styles.active]}>
          {selected && <Ionicons name="checkmark" size={16} color="#FFFFFF" />}
          <Text style={[styles.smallText, selected && styles.white]}>{label}</Text>
        </Pressable>;
      })}</View>
      <Pressable style={styles.link} accessibilityRole="button" aria-expanded={showDurations} accessibilityState={{ expanded: showDurations }} onPress={() => setShowDurations(!showDurations)}>
        <Text style={styles.linkText}>{showDurations ? 'Fewer durations' : 'More durations'}</Text>
        <Ionicons name={showDurations ? 'chevron-up' : 'chevron-down'} size={17} color={colors.primary} />
      </Pressable>
      {props.duration === 'custom' && <View style={styles.copy}>
        <Text style={styles.smallText}>Duration in minutes</Text>
        <AppTextInput accessibilityLabel="Duration in minutes" keyboardType="number-pad" maxLength={3} value={props.customMinutes}
          onChangeText={(value) => props.onCustomMinutes(value.replace(/\D/g, ''))} placeholder="e.g. 75" style={styles.input} />
        {!props.validDuration && <Text style={styles.hint}>Enter 5 to 720 minutes in 5 minute steps.</Text>}
      </View>}
    </View>
    <View style={styles.sectionDivider}>
      <View style={styles.headingRow}>
        <View style={styles.iconBox}><Ionicons name="calendar-clear-outline" size={21} color={colors.primary} /></View>
        <View style={styles.copy}><Text style={styles.heading}>Select a time</Text><Text style={styles.hint}>Free times · IST</Text></View>
      </View>
      {props.selected && !props.loading && !props.error && <View style={styles.summary} accessibilityLiveRegion="polite">
        <Ionicons name="checkmark-circle" size={22} color={colors.success} />
        <View style={styles.copy}><Text style={styles.summaryTitle}>Selected time</Text>
          <Text style={styles.summaryTime}>{sprayTimeLabel(props.selected.startAt)} – {sprayTimeLabel(props.selected.endAt)}</Text>
          <Text style={styles.hint}>{sprayDateLabel(props.date)}</Text>
          <Pressable style={styles.link} accessibilityRole="button" onPress={() => setEditingTime(!editingTime)}>
            <Text style={styles.linkText}>{editingTime ? 'Keep selected time' : 'Change time'}</Text>
          </Pressable></View>
      </View>}
      {(!props.selected || editingTime || props.loading || Boolean(props.error)) && (props.loading ? <Text style={styles.hint}>Checking available times…</Text> : props.error ? <>
        <InlineNotice tone="danger"><Text>{props.error}</Text></InlineNotice><SecondaryButton label="Retry times" onPress={props.onRetry} />
      </> : !props.validDuration ? <Text style={styles.hint}>Choose a valid duration to see times.</Text>
        : !available.length ? <Text style={styles.hint}>No free times on this date. Try another date or duration.</Text>
        : <>
          <Text style={styles.hint}>{available.length} free {available.length === 1 ? 'time' : 'times'}</Text>
          <View style={styles.wrap} accessibilityRole="radiogroup">{(showTimes ? available : available.slice(0, 4)).map((slot) => {
            const selected = props.selected?.id === slot.id;
            return <Pressable key={slot.id} accessibilityRole="radio" accessibilityLabel={`${sprayTimeLabel(slot.startAt)} to ${sprayTimeLabel(slot.endAt)} IST`} aria-checked={selected} accessibilityState={{ checked: selected }} onPress={() => { props.onSlot(slot); setEditingTime(false); }}
              style={[styles.time, wideTimes && styles.fullWidth, selected && styles.timeSelected]}>
              {selected && <Ionicons name="checkmark-circle" size={18} color={colors.primary} style={styles.check} />}
              <Text style={[styles.timeText, selected && styles.primary]}>{sprayTimeLabel(slot.startAt)}</Text>
              <Text style={[styles.hint, selected && styles.primary]}>Until {sprayTimeLabel(slot.endAt)}</Text>
            </Pressable>;
          })}</View>
          {available.length > 4 && <Pressable style={styles.link} accessibilityRole="button" aria-expanded={showTimes} accessibilityState={{ expanded: showTimes }} onPress={() => setShowTimes(!showTimes)}>
            <Text style={styles.linkText}>{showTimes ? 'Show fewer times' : 'Show all free times'}</Text>
            <Ionicons name={showTimes ? 'chevron-up' : 'chevron-down'} size={17} color={colors.primary} />
          </Pressable>}
        </>)}
    </View>
  </SprayCard>;
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  sectionDivider: { gap: 10, borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 16, marginTop: 4 },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: { width: 42, height: 42, borderRadius: 14, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  copy: { flex: 1, minWidth: 0, gap: 3 },
  heading: { color: colors.text, fontSize: 19, fontWeight: '800' },
  hint: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  dateStrip: { flexDirection: 'row', gap: 4, paddingVertical: 2 },
  day: { flex: 1, minWidth: 44, minHeight: 56, paddingVertical: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  dayName: { fontSize: 12, fontWeight: '700', color: colors.muted },
  dayNumber: { fontSize: 19, fontWeight: '800', color: colors.text },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  duration: { minHeight: 46, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  active: { backgroundColor: colors.primary, borderColor: colors.primary },
  white: { color: '#FFFFFF' },
  smallText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  extraDay: { minHeight: 46, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: colors.border },
  link: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5, alignSelf: 'flex-start' },
  linkText: { color: colors.primary, fontSize: 15, fontWeight: '700' },
  input: { minHeight: 48, borderWidth: 1, borderColor: colors.border, borderRadius: radii.md, paddingHorizontal: 12, color: colors.text, backgroundColor: colors.surface },
  time: { width: '48%', minHeight: 68, padding: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 15, justifyContent: 'center', backgroundColor: colors.surface },
  fullWidth: { width: '100%' },
  timeSelected: { borderColor: colors.primary, backgroundColor: colors.primarySoft, paddingRight: 30 },
  timeText: { color: colors.text, fontSize: 16, fontWeight: '800' },
  primary: { color: colors.primary },
  check: { position: 'absolute', top: 7, right: 7 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: 15, backgroundColor: colors.successSoft },
  summaryTitle: { color: colors.success, fontSize: 13, fontWeight: '700' },
  summaryTime: { color: colors.text, fontSize: 17, fontWeight: '800' },
});
