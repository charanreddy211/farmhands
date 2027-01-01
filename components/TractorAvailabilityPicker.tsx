import { useEffect, useState } from 'react';
import { Modal, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import TractorTimeSlots from './TractorTimeSlots';
import { MotionPressable, PrimaryButton } from './ui';
import { colors } from '../theme';
import { tractorBookingConfig } from '../api/tractor-booking-config';
import { formatTractorDuration } from '../api/tractor-duration';
import type { WorkerProfile } from '../api/workers';

export default function TractorAvailabilityPicker({ worker, date, initialDuration, onClose, onContinue }: {
  worker: WorkerProfile;
  date: string;
  initialDuration: number;
  onClose: () => void;
  onContinue: (time: string, duration: number) => void;
}) {
  const [duration, setDuration] = useState(initialDuration);
  const [custom, setCustom] = useState(!tractorBookingConfig.durationHours.some((value) => value === initialDuration));
  const [selection, setSelection] = useState<{ driverId: string; date: string; duration: number; time: string }>();
  useEffect(() => { setSelection(undefined); }, [worker.id, date]);
  const time = selection?.driverId === worker.id && selection.date === date && selection.duration === duration
    ? selection.time : undefined;
  function setTime(value: string | undefined) {
    setSelection(value ? { driverId: worker.id, date, duration, time: value } : undefined);
  }
  const day = new Date(date + 'T00:00:00Z').toLocaleDateString('en-IN', {
    timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short',
  });
  const durations = [...tractorBookingConfig.durationHours].sort((a, b) => a - b);
  return <Modal visible transparent animationType="slide" onRequestClose={onClose}>
    <View style={styles.backdrop}>
      <MotionPressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close free times" />
      <View style={styles.sheet}>
        <View style={styles.header}>
          <View style={styles.headingCopy}>
            <Text style={styles.eyebrow}>TRACTOR AVAILABILITY</Text>
            <Text style={styles.title}>Free times</Text>
            <Text style={styles.meta}>{worker.name} · {day}</Text>
          </View>
          <MotionPressable style={styles.close} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={22} color={colors.text} />
          </MotionPressable>
        </View>
        <ScrollView style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
          <Text style={styles.label}>How long is the work?</Text>
          <View style={styles.durations}>{durations.map((value) => <MotionPressable key={value}
            style={[styles.duration, !custom && duration === value && styles.durationSelected]}
            onPress={() => { setDuration(value); setCustom(false); setTime(undefined); }}
            accessibilityRole="button" accessibilityState={{ selected: !custom && duration === value }}>
            <Text style={[styles.durationText, !custom && duration === value && styles.selectedText]}>{formatTractorDuration(value)}</Text>
          </MotionPressable>)}
            <MotionPressable style={[styles.duration, custom && styles.durationSelected]} onPress={() => { setCustom(true); setTime(undefined); }}
              accessibilityRole="button" accessibilityState={{ selected: custom }}>
              <Text style={[styles.durationText, custom && styles.selectedText]}>Custom</Text>
            </MotionPressable>
          </View>
          {custom && <View style={styles.adjust}>
            <View style={styles.adjustGroup}><MotionPressable style={styles.adjustButton} onPress={() => { setDuration(Math.max(1, Math.round(duration * 60) - 15) / 60); setTime(undefined); }}
              accessibilityRole="button" accessibilityLabel="Subtract 15 minutes"><Text style={styles.selectedText}>−15m</Text></MotionPressable>
            <MotionPressable style={styles.adjustButton} onPress={() => { setDuration(Math.max(1, Math.round(duration * 60) - 1) / 60); setTime(undefined); }}
              accessibilityRole="button" accessibilityLabel="Subtract one minute"><Text style={styles.selectedText}>−1m</Text></MotionPressable>
            </View><Text style={styles.adjustValue}>{formatTractorDuration(duration)}</Text><View style={styles.adjustGroup}>
            <MotionPressable style={styles.adjustButton} onPress={() => { setDuration(Math.min(1440, Math.round(duration * 60) + 1) / 60); setTime(undefined); }}
              accessibilityRole="button" accessibilityLabel="Add one minute"><Text style={styles.selectedText}>+1m</Text></MotionPressable>
            <MotionPressable style={styles.adjustButton} onPress={() => { setDuration(Math.min(1440, Math.round(duration * 60) + 15) / 60); setTime(undefined); }}
              accessibilityRole="button" accessibilityLabel="Add 15 minutes"><Text style={styles.selectedText}>+15m</Text></MotionPressable></View>
          </View>}
          <TractorTimeSlots driverId={worker.id} date={date} durationHours={duration} selectedTime={time} onSelect={setTime} />
          <Text style={styles.note}>Booked time and travel buffers cannot be selected. The driver must accept your request.</Text>
        </ScrollView>
        <PrimaryButton label="Continue to request" disabled={!time} onPress={() => { if (time) onContinue(time, duration); }} />
      </View>
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(17,26,46,0.5)' },
  sheet: { maxHeight: '90%', backgroundColor: colors.background, borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  headingCopy: { flex: 1, minWidth: 0 },
  eyebrow: { color: colors.primary, fontSize: 11, fontWeight: '800', letterSpacing: 1 },
  title: { color: colors.text, fontSize: 26, fontWeight: '800' },
  meta: { color: colors.muted, fontSize: 14 },
  close: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  scroll: { flexShrink: 1 },
  body: { gap: 12, paddingBottom: 8 },
  label: { color: colors.text, fontWeight: '800', fontSize: 16 },
  durations: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  duration: { paddingHorizontal: 13, minHeight: 44, justifyContent: 'center', borderRadius: 20, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  durationSelected: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  durationText: { color: colors.text, fontWeight: '700', fontSize: 13 },
  selectedText: { color: colors.primary },
  adjust: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 7 },
  adjustGroup: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  adjustValue: { color: colors.text, fontWeight: '700', textAlign: 'center' },
  adjustButton: { minHeight: 44, minWidth: 44, paddingHorizontal: 8, borderRadius: 12, backgroundColor: colors.primarySoft, justifyContent: 'center', alignItems: 'center' },
  note: { color: colors.muted, fontSize: 13, lineHeight: 19 },
});
