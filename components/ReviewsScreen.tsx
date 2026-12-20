import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { fetchReceivedReviews, ReceivedReviews } from '../api/workers';
import { appHeader, appHeaderButton, colors, radii, shadows } from '../theme';
import { MotionPressable } from './ui';

const Pressable = MotionPressable;

type Props = { userId: string; role: 'farmer' | 'labour'; onBack: () => void };

function dateLabel(value: string) {
  return new Date(value).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

export default function ReviewsScreen({ userId, role, onBack }: Props) {
  const [data, setData] = useState<ReceivedReviews | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  async function load() {
    setLoading(true);
    setError('');
    try {
      setData(await fetchReceivedReviews(userId, role));
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load your reviews.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, [userId, role]);

  return <View style={styles.page}>
    <View style={styles.header}>
      <Pressable style={({ pressed }) => [styles.back, pressed && styles.pressed]} onPress={onBack} accessibilityRole="button" accessibilityLabel="Back to profile">
        <Ionicons name="chevron-back" size={22} color={colors.primary} />
      </Pressable>
      <View style={styles.headerCopy}><Text style={styles.title}>Your reviews</Text></View>
      <View style={styles.headerSpace} />
    </View>
    {loading ? <View style={styles.center}><ActivityIndicator color={colors.primary} /><Text style={styles.muted}>Loading reviews…</Text></View>
        : error ? <View style={styles.center}><Ionicons name="cloud-offline-outline" size={35} color={colors.warning} /><Text style={styles.muted}>{error}</Text><Pressable style={({ pressed }) => [styles.retry, pressed && styles.pressed]} onPress={() => { void load(); }}><Text style={styles.retryText}>Try again</Text></Pressable></View>
        : <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.summary}>
            <Text style={styles.rating}>{data?.averageRating?.toFixed(1) ?? '—'}</Text>
            <View><View style={styles.stars}>{[1, 2, 3, 4, 5].map((star) => <Ionicons key={star} name={data?.averageRating && star <= Math.round(data.averageRating) ? 'star' : 'star-outline'} size={17} color="#F5A11A" />)}</View><Text style={styles.summaryText}>{data?.reviewCount ?? 0} {data?.reviewCount === 1 ? 'review' : 'reviews'}</Text></View>
          </View>
          {!data?.reviews.length ? <View style={styles.empty}><Ionicons name="star-outline" size={38} color={colors.primary} /><Text style={styles.emptyTitle}>No reviews yet</Text><Text style={styles.muted}>Reviews will appear here after completed work.</Text></View>
            : data.reviews.map((review) => <View style={styles.card} key={review.id}>
              <View style={styles.cardTop}><View style={styles.avatar}><Text style={styles.avatarText}>{review.reviewerName?.charAt(0).toUpperCase() || '?'}</Text></View><View style={styles.cardCopy}><Text style={styles.reviewer}>{review.reviewerName || 'Farmhands user'}</Text><Text style={styles.date}>{dateLabel(review.createdAt)}</Text></View><Text style={styles.cardRating}>★ {review.rating}</Text></View>
              {!!review.comment && <Text style={styles.comment}>{review.comment}</Text>}
              {!!review.tags?.length && <View style={styles.tags}>{review.tags.map((tag) => <View style={styles.tag} key={tag}><Text style={styles.tagText}>{tag.replaceAll('_', ' ')}</Text></View>)}</View>}
            </View>)}
        </ScrollView>}
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  header: { ...appHeader },
  back: { ...appHeaderButton },
  headerCopy: { flex: 1 }, headerSpace: { width: 46 },
  title: { color: colors.text, fontSize: 28, fontWeight: '800' },
  content: { padding: 20, paddingTop: 4, paddingBottom: 30 },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 18, padding: 20, marginBottom: 14, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  rating: { color: colors.text, fontSize: 38, fontWeight: '800' }, stars: { flexDirection: 'row', gap: 2 }, summaryText: { color: colors.muted, fontSize: 13, marginTop: 5 },
  card: { padding: 16, marginBottom: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radii.lg, backgroundColor: colors.surface, ...shadows.card },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 11 }, avatar: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center', borderRadius: 21, backgroundColor: colors.surfaceMuted }, avatarText: { color: colors.text, fontSize: 18, fontWeight: '800' }, cardCopy: { flex: 1 }, reviewer: { color: colors.text, fontSize: 15, fontWeight: '800' }, date: { color: colors.muted, fontSize: 12, marginTop: 2 }, cardRating: { color: '#B86B00', fontSize: 15, fontWeight: '800' },
  comment: { color: colors.text, fontSize: 14, lineHeight: 20, marginTop: 12 }, tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 11 }, tag: { paddingHorizontal: 9, paddingVertical: 5, borderRadius: 12, backgroundColor: colors.primarySoft }, tagText: { color: colors.primary, fontSize: 11, fontWeight: '700', textTransform: 'capitalize' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 28 }, muted: { color: colors.muted, fontSize: 14, lineHeight: 20, textAlign: 'center' }, retry: { minHeight: 46, paddingHorizontal: 22, alignItems: 'center', justifyContent: 'center', borderRadius: radii.pill, backgroundColor: colors.primary }, retryText: { color: '#FFFFFF', fontWeight: '800' }, empty: { alignItems: 'center', gap: 9, padding: 30, marginTop: 12, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card }, emptyTitle: { color: colors.text, fontSize: 18, fontWeight: '800' }, pressed: { transform: [{ scale: 0.98 }] },
});
