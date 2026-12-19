import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { BookingDetails, fetchBookingDetails } from '../api/requests';
import { BookingWorkerReview, fetchBookingWorkerReview } from '../api/workers';
import { colors } from '../theme';
import RateWorkerScreen from './RateWorkerScreen';

type Props = {
  requestId: string;
  workerId: string;
  farmerId: string;
  onBack: () => void;
  onSubmitted: () => void;
};

type RatingContext = {
  booking: BookingDetails;
  review: BookingWorkerReview;
};

export default function RateWorkerFlowScreen({ requestId, workerId, farmerId, onBack, onSubmitted }: Props) {
  const [context, setContext] = useState<RatingContext | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setContext(null);
    Promise.all([
      fetchBookingDetails(requestId, workerId, farmerId),
      fetchBookingWorkerReview(requestId, workerId, farmerId),
    ])
      .then(([booking, review]) => {
        if (booking.booking.status !== 'completed') {
          throw new Error('Feedback is available after the booking is completed.');
        }
        if (review.review) throw new Error('You have already rated this booking.');
        if (!review.canRate) throw new Error('Feedback is not available for this booking yet.');
        if (active) setContext({ booking, review });
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Could not open worker feedback.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [requestId, workerId, farmerId, retry]);

  if (context?.review.canRate && !context.review.review) {
    return <RateWorkerScreen
      requestId={requestId}
      workerId={workerId}
      farmerId={farmerId}
      workerName={context.booking.worker.name}
      workerImageUrl={context.booking.worker.profileImageUrl}
      requestTitle={context.booking.request.workType}
      startDate={context.booking.request.startDate}
      endDate={context.booking.request.endDate}
      peopleNeeded={context.booking.booking.peopleCount ?? context.booking.request.peopleNeeded}
      onBack={onBack}
      onSubmitted={onSubmitted}
    />;
  }

  return <View style={styles.page}>
    <View style={styles.header}>
      <Pressable style={styles.backButton} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back to alerts">
        <Ionicons name="chevron-back" size={23} color={colors.text} />
      </Pressable>
      <Text style={styles.headerTitle}>Worker feedback</Text>
    </View>
    <View style={styles.state}>
      {loading ? <ActivityIndicator size="large" color={colors.primary} /> : <Ionicons name="alert-circle-outline" size={34} color={colors.warning} />}
      <Text style={styles.stateText}>{loading ? 'Opening feedback…' : error}</Text>
      {!loading && <Pressable style={styles.retryButton} onPress={() => setRetry((attempt) => attempt + 1)} accessibilityRole="button">
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>}
    </View>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  header: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20 },
  backButton: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { color: colors.text, fontSize: 22, fontWeight: '800' },
  state: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, paddingHorizontal: 28 },
  stateText: { color: colors.muted, fontSize: 16, lineHeight: 24, textAlign: 'center' },
  retryButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, borderRadius: 24, backgroundColor: colors.primary },
  retryText: { color: '#FFFFFF', fontSize: 16, fontWeight: '700' },
});
