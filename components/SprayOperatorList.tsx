import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { EmptyState, InlineNotice, MotionPressable, SecondaryButton } from './ui';
import { sprayDateLabel, sprayMoney, sprayTimeLabel, sprayToday, useSprayForeground } from './SprayUI';
import { fetchSprayOperators, fetchSpraySlots, type SprayLocation, type SprayOperator, type SpraySlot } from '../api/spray';
import { userFacingError } from '../api/http';
import { colors, spacing } from '../theme';
import { serviceResultStyles as cardStyles } from './servicePresentation';
import { sprayServiceLabel, sprayServiceRates } from './sprayServiceRates';

type SlotResult = { state: 'ready'; slots: SpraySlot[] } | { state: 'error' };
type SlotResults = { operators: SprayOperator[]; date: string; values: Record<string, SlotResult> };

export default function SprayOperatorList({ location, radiusKm, scheduledDate, query, minRating, onSelect }: {
  location?: SprayLocation | null;
  radiusKm?: number;
  scheduledDate?: string;
  query?: string;
  minRating?: number | null;
  onSelect: (operator: SprayOperator, target?: 'profile' | 'time') => void;
}) {
  const [operators, setOperators] = useState<SprayOperator[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [slotRetry, setSlotRetry] = useState(0);
  const [slotResults, setSlotResults] = useState<SlotResults | null>(null);
  const loadedQuery = useRef<string | null>(null);
  const foreground = useSprayForeground();
  const date = scheduledDate ?? sprayToday();
  const latitude = location?.latitude;
  const longitude = location?.longitude;
  useEffect(() => {
    const controller = new AbortController();
    const queryKey = JSON.stringify([latitude, longitude, radiusKm, scheduledDate]);
    const sameQuery = loadedQuery.current === queryKey;
    setLoading(!sameQuery);
    setError('');
    if (!sameQuery) { setOperators([]); loadedQuery.current = null; }
    const point = latitude !== undefined && longitude !== undefined
      ? { address: '', latitude, longitude } : null;
    fetchSprayOperators(point, radiusKm, scheduledDate, controller.signal)
      .then((result) => { if (!controller.signal.aborted) { loadedQuery.current = queryKey; setOperators(result.operators); } })
      .catch((err: unknown) => { if (!controller.signal.aborted) setError(userFacingError(err, 'Could not load spray operators.')); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [latitude, longitude, radiusKm, scheduledDate, retry, foreground]);

  useEffect(() => {
    if (!operators.length) return;
    const controller = new AbortController();
    setSlotResults((previous) => previous?.operators === operators && previous.date === date
      ? previous : { operators, date, values: {} });
    let next = 0;
    const loadNext = async () => {
      while (!controller.signal.aborted && next < operators.length) {
        const operator = operators[next++];
        let result: SlotResult;
        try {
          const response = await fetchSpraySlots(operator.id, date, controller.signal);
          result = { state: 'ready', slots: response.slots.filter((slot) => slot.available)
            .sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt)) };
        } catch {
          result = { state: 'error' };
        }
        if (!controller.signal.aborted) {
          setSlotResults((current) => current?.operators === operators && current.date === date
            ? { ...current, values: { ...current.values, [operator.id]: result } } : current);
        }
      }
    };
    void Promise.all(Array.from({ length: Math.min(4, operators.length) }, loadNext));
    return () => controller.abort();
  }, [operators, date, slotRetry, foreground]);

  const search = query?.trim().toLocaleLowerCase() ?? '';
  const filtered = operators.filter((operator) => (
    (!search || [operator.name, operator.area, operator.equipment,
      ...sprayServiceRates(operator).map((rate) => sprayServiceLabel(rate.serviceType))]
      .some((value) => value.toLocaleLowerCase().includes(search)))
    && (minRating == null || (operator.rating !== null && operator.rating >= minRating))
  ));
  if (loading) return <EmptyState loading title="Loading" message="Checking spray operators near your farm." />;
  if (error && loadedQuery.current === null) return <EmptyState icon="cloud-offline-outline" title="Unable to load operators" message={error} actionLabel="Try again" onAction={() => setRetry((n) => n + 1)} />;
  if (!filtered.length && !error) return <EmptyState icon="search-outline" title="No operators found" message={operators.length ? 'Try changing your search or rating filter.' : 'Try another date or a wider search area.'} actionLabel="Refresh" onAction={() => setRetry((n) => n + 1)} />;
  return <View style={styles.list}>
    {!!error && <InlineNotice tone="danger"><Text>Updates unavailable. Showing the last loaded operators.</Text>
      <SecondaryButton label="Try again" onPress={() => setRetry((n) => n + 1)} /></InlineNotice>}
    {!filtered.length && <Text style={styles.dateLabel}>No operators in the last loaded results.</Text>}
    <View style={styles.listHeading}>
      <Text style={styles.dateLabel}>{filtered.length} spray operator{filtered.length === 1 ? '' : 's'} · {sprayDateLabel(date)}</Text>
    </View>
    {filtered.map((operator) => {
      const rates = sprayServiceRates(operator);
      const times = slotResults?.operators === operators && slotResults.date === date ? slotResults.values[operator.id] : undefined;
      const firstSlot = times?.state === 'ready' ? times.slots[0] : undefined;
      return <View key={operator.id} style={[cardStyles.workerCard, cardStyles.tractorCard]}>
        <MotionPressable style={cardStyles.workerInfo} onPress={() => onSelect(operator)}
          accessibilityRole="button" accessibilityLabel={`View ${operator.name}'s profile`}>
          <View style={cardStyles.avatar}><Text style={cardStyles.avatarText}>{operator.name.trim().charAt(0).toUpperCase() || '?'}</Text></View>
          <View style={cardStyles.workerCopy}>
            <View style={cardStyles.nameAndBadge}>
              <Text style={cardStyles.workerName}>{operator.name}</Text>
              {firstSlot && <View style={cardStyles.availableBadge}><Text style={cardStyles.availableBadgeText}>FREE TIMES</Text></View>}
            </View>
            {firstSlot && <View style={cardStyles.nextFreeCard}>
              <View style={cardStyles.nextFreeIcon}><Ionicons name="time-outline" size={21} color={colors.success} /></View>
              <View style={cardStyles.nextFreeCopy}>
                <Text style={cardStyles.nextFreeLabel}>Next free slot · {sprayDateLabel(date)}</Text>
                <Text style={cardStyles.nextFreeTime}>{sprayTimeLabel(firstSlot.startAt)} – {sprayTimeLabel(firstSlot.endAt)}</Text>
                {times?.state === 'ready' && times.slots.length > 1 && <Text style={cardStyles.workerMeta}>+{times.slots.length - 1} more times</Text>}
              </View>
            </View>}
            {!times && <Text style={cardStyles.workerMeta} accessibilityLiveRegion="polite">Checking times…</Text>}
            {times?.state === 'ready' && !firstSlot && <Text style={cardStyles.workerMeta}>No free times on this date</Text>}
            {times?.state === 'error' && <Text style={cardStyles.workerMeta}>Times unavailable</Text>}
            <Text style={cardStyles.workerMeta}>{operator.rating === null ? 'No ratings yet' : `★ ${operator.rating.toFixed(1)} · ${operator.reviewCount} reviews`} · {operator.area}</Text>
            {rates.map((rate) => <Text key={rate.serviceType ?? 'legacy'} style={cardStyles.workerRate}>
              {sprayServiceLabel(rate.serviceType)} · {sprayMoney(rate.ratePerAcre)} / acre
            </Text>)}
            {!rates.length && <Text style={cardStyles.workerMeta}>Rates unavailable</Text>}
            <Text style={cardStyles.workerMeta}>{operator.equipment}</Text>
            <View style={cardStyles.workerProfileHintRow}><Text style={cardStyles.workerProfileHint}>View profile</Text>
              <Ionicons name="arrow-forward" size={12} color={colors.primary} /></View>
          </View>
        </MotionPressable>
        {times?.state === 'error' ? <MotionPressable style={cardStyles.tractorTimesButton} onPress={() => setSlotRetry((n) => n + 1)} accessibilityRole="button">
          <Ionicons name="refresh-outline" size={17} color={colors.primary} /><Text style={cardStyles.workerProfileHint}>Retry times</Text>
        </MotionPressable> : <MotionPressable style={cardStyles.tractorTimesButton} disabled={!rates.length || !operator.available}
          onPress={() => onSelect(operator, 'time')} accessibilityRole="button" accessibilityState={{ disabled: !rates.length || !operator.available }}
          accessibilityLabel={`View free times for ${operator.name}`}>
          <Ionicons name="calendar-outline" size={17} color={colors.primary} />
          <Text style={cardStyles.workerProfileHint}>View free times</Text><Ionicons name="arrow-forward" size={16} color={colors.primary} />
        </MotionPressable>}
      </View>;
    })}
  </View>;
}

const styles = StyleSheet.create({
  list: { gap: spacing.sm },
  listHeading: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', justifyContent: 'space-between' },
  dateLabel: { color: colors.muted, fontSize: 13, fontWeight: '600' },
});
