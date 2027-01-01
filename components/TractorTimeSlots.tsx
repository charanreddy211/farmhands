import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import Text from './AppText';
import { fetchTractorAvailability, type TractorTimeSlot } from '../api/workers';
import { colors } from '../theme';
import { formatTractorDuration } from '../api/tractor-duration';

const labels = { available: 'Free', booked: 'Booked', travel: 'Travel buffer', unavailable: 'Unavailable' };

function displayTime(time: string): string {
  const [hours, minutes] = time.split(':').map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'am' : 'pm'}`;
}

function finishTime(time: string, hours: number): string {
  const [h, m] = time.split(':').map(Number);
  const end = h * 60 + m + Math.round(hours * 60);
  const minute = end % 1440;
  return `${displayTime(`${Math.floor(minute / 60)}:${minute % 60}`)}${end >= 1440 ? ' next day' : ''}`;
}

export default function TractorTimeSlots({ driverId, date, durationHours, selectedTime, onSelect }: {
  driverId: string;
  date: string;
  durationHours: number;
  selectedTime?: string;
  onSelect?: (time: string) => void;
}) {
  const [loadedSlots, setSlots] = useState<TractorTimeSlot[]>([]);
  const [fetching, setLoading] = useState(true);
  const [loadedKey, setLoadedKey] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const [gridWidth, setGridWidth] = useState(0);
  // Measure the card's usable width, since it may be nested in a sheet.
  const availableWidth = gridWidth || Math.max(0, width - 72);
  const minTileWidth = (onSelect ? 112 : 68) * Math.max(1, fontScale);
  const columns = Math.max(1, Math.min(onSelect ? 2 : 4, Math.floor((availableWidth + 7) / (minTileWidth + 7))));
  const tileWidth = Math.max(0, (availableWidth - (columns - 1) * 7) / columns);
  const queryKey = `${driverId}:${date}:${durationHours}:${retry}`;
  const loading = fetching || loadedKey !== queryKey;
  const slots = loadedKey === queryKey ? loadedSlots : [];
  useEffect(() => {
    if (!Number.isFinite(durationHours) || durationHours < 1 / 60 || durationHours > 24) {
      setSlots([]); setLoadedKey(queryKey); setLoading(false); setError('Choose a valid work duration first.');
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setSlots([]);
    setShowAll(false);
    fetchTractorAvailability(driverId, date, durationHours, controller.signal)
      .then((result) => { if (!controller.signal.aborted) { setSlots(result.slots); setLoadedKey(queryKey); } })
      .catch((failure: unknown) => {
        if (!controller.signal.aborted) { setError(failure instanceof Error ? failure.message : 'Could not load time slots.'); setLoadedKey(queryKey); }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [driverId, date, durationHours, queryKey]);

  return <View style={styles.card}>
    <Text style={styles.heading}>{onSelect ? 'Choose a free time' : 'Hourly availability'}</Text>
    <Text style={styles.help}>{onSelect ? `Each time is checked for the full ${formatTractorDuration(durationHours)} job.` : 'Times show when a one-hour job can start.'}</Text>
    {!onSelect && <View style={styles.legend}>
      {(['available', 'booked', 'travel'] as const).map((status) => <View key={status} style={styles.legendItem}>
        <View style={[styles.dot, styles[status]]} /><Text style={styles.help}>{labels[status]}</Text>
      </View>)}
    </View>}
    {loading && <Text style={styles.help}>Checking availability…</Text>}
    {!loading && !!error && <><Text style={styles.error} accessibilityRole="alert">{error}</Text><Pressable style={styles.retryButton} onPress={() => setRetry((value) => value + 1)} accessibilityRole="button"><Text style={styles.retry}>Try again</Text></Pressable></>}
    {!loading && !error && !slots.length && <Text style={styles.help}>No working hours set for this date.</Text>}
    {!loading && !error && onSelect && slots.some((slot) => slot.status === 'available') && <Text style={styles.help}>
      {slots.filter((slot) => slot.status === 'available').length} free start times · IST
    </Text>}
    {!loading && !error && onSelect && slots.length > 0 && !slots.some((slot) => slot.status === 'available') &&
      <Text style={styles.help}>No free times for this duration. Try another date or duration.</Text>}
    {!loading && !error && <View style={styles.grid} onLayout={(event) => setGridWidth(event.nativeEvent.layout.width)}>{(onSelect
      ? slots.filter((slot) => slot.status === 'available').slice(0, showAll ? undefined : 6)
      : slots).map((slot) => {
      const selectable = Boolean(onSelect && slot.status === 'available');
      return <Pressable key={slot.time}
        style={[onSelect ? styles.freeSlot : styles.slot, { width: tileWidth }, !onSelect && styles[slot.status], selectedTime === slot.time && selectable && styles.selected]}
        disabled={!selectable} onPress={() => onSelect?.(slot.time)}
        accessibilityRole={onSelect ? 'button' : 'text'}
        accessibilityLabel={onSelect ? `${displayTime(slot.time)} until ${finishTime(slot.time, durationHours)}` : `${displayTime(slot.time)}, ${labels[slot.status]}`}
        accessibilityState={{ disabled: !selectable, selected: selectedTime === slot.time }}>
        <Text style={styles.time}>{displayTime(slot.time)}</Text><Text style={styles.help}>
          {onSelect ? `Until ${finishTime(slot.time, durationHours)}` : labels[slot.status]}</Text>
      </Pressable>;
    })}</View>}
    {!loading && !error && onSelect && slots.filter((slot) => slot.status === 'available').length > 6 &&
      <Pressable style={styles.retryButton} onPress={() => setShowAll(!showAll)} accessibilityRole="button" accessibilityState={{ expanded: showAll }}>
        <Text style={styles.retry}>{showAll ? 'Show fewer times' : 'Show all free times'}</Text>
      </Pressable>}
  </View>;
}

const styles = StyleSheet.create({
  card: { padding: 14, borderRadius: 18, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, gap: 9 },
  heading: { color: colors.text, fontSize: 17, fontWeight: '800' },
  help: { color: colors.muted, fontSize: 12 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  slot: { minHeight: 49, borderRadius: 10, borderWidth: 1, alignItems: 'center', justifyContent: 'center', padding: 4 },
  freeSlot: { minHeight: 60, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface, justifyContent: 'center', padding: 10, gap: 2 },
  time: { color: colors.text, fontWeight: '800', fontSize: 13 },
  available: { backgroundColor: '#E4F5EB', borderColor: '#77B795' },
  booked: { backgroundColor: '#FCE8E5', borderColor: '#DB8C80' },
  travel: { backgroundColor: '#FFF1D9', borderColor: '#D9A34B' },
  unavailable: { backgroundColor: '#EDF0F4', borderColor: '#D6DDE5' },
  selected: { backgroundColor: colors.primarySoft, borderColor: colors.primary },
  retry: { color: colors.primary, fontWeight: '800' },
  retryButton: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: 8 },
  error: { color: colors.danger, fontSize: 13, lineHeight: 19 },
});
