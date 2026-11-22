import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { FarmerReviewInput, submitFarmerReview } from '../api/workers';
import { colors } from '../theme';

type Props = {
  requestId: string;
  workerId: string;
  farmerId: string;
  farmerName: string;
  workType: string;
  onBack: () => void;
  onSubmitted: () => void;
};

export default function RateFarmerScreen({
  requestId,
  workerId,
  farmerId,
  farmerName,
  workType,
  onBack,
  onSubmitted,
}: Props) {
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    if (!rating) {
      setError('Choose a star rating before submitting.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const input: FarmerReviewInput = {
        requestId,
        workerId,
        farmerId,
        rating,
        comment: comment.trim(),
      };
      await submitFarmerReview(input);
      onSubmitted();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not submit your feedback.');
    } finally {
      setSaving(false);
    }
  }

  return <View style={styles.page}>
    <View style={styles.header}>
      <Pressable onPress={onBack} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back to booking">
        <Ionicons name="chevron-back" size={23} color={colors.text} />
      </Pressable>
      <Text style={styles.headerTitle}>Rate your booking</Text>
    </View>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.avatar}><Text style={styles.avatarText}>{farmerName.charAt(0).toUpperCase() || '?'}</Text></View>
      <Text style={styles.title}>How was working with {farmerName}?</Text>
      <Text style={styles.subtitle}>{workType}</Text>
      <View style={styles.stars} accessibilityRole="radiogroup" accessibilityLabel="Farmer rating">
        {[1, 2, 3, 4, 5].map((value) => <Pressable
          key={value}
          style={styles.starButton}
          onPress={() => setRating(value)}
          accessibilityRole="radio"
          accessibilityLabel={`${value} ${value === 1 ? 'star' : 'stars'}`}
          accessibilityState={{ selected: rating === value }}
        >
          <Ionicons name={value <= rating ? 'star' : 'star-outline'} size={43} color={value <= rating ? '#F5A11A' : colors.border} />
        </Pressable>)}
      </View>
      <Text style={styles.sectionTitle}>Share a comment (optional)</Text>
      <AppTextInput
        style={styles.commentInput}
        value={comment}
        onChangeText={setComment}
        placeholder="How was the work experience?"
        placeholderTextColor={colors.muted}
        multiline
        maxLength={500}
        textAlignVertical="top"
        accessibilityLabel="Optional feedback comment"
      />
      {!!error && <Text style={styles.error} accessibilityRole="alert">{error}</Text>}
    </ScrollView>
    <View style={styles.footer}>
      <Pressable style={[styles.submitButton, saving && styles.disabled]} onPress={() => { void submit(); }} disabled={saving} accessibilityRole="button">
        {saving && <ActivityIndicator color="#FFFFFF" />}
        <Text style={styles.submitButtonText}>{saving ? 'Submitting…' : 'Submit feedback'}</Text>
      </Pressable>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  header: { minHeight: 76, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20 },
  backButton: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { color: colors.text, fontSize: 22, fontWeight: '800' },
  content: { alignItems: 'center', paddingHorizontal: 20, paddingTop: 16, paddingBottom: 36 },
  avatar: { width: 90, height: 90, borderRadius: 45, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceMuted, marginBottom: 18 },
  avatarText: { color: colors.text, fontSize: 38, fontWeight: '700' },
  title: { color: colors.text, fontSize: 26, fontWeight: '800', textAlign: 'center', marginTop: 8 },
  subtitle: { color: colors.muted, fontSize: 16, lineHeight: 23, textAlign: 'center', marginTop: 8 },
  stars: { flexDirection: 'row', justifyContent: 'center', gap: 5, marginTop: 24, marginBottom: 28 },
  starButton: { minWidth: 48, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { width: '100%', color: colors.text, fontSize: 18, fontWeight: '800', marginTop: 8, marginBottom: 12 },
  commentInput: { width: '100%', minHeight: 120, borderWidth: 1, borderColor: colors.border, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 14, color: colors.text, backgroundColor: colors.surface, fontSize: 16 },
  error: { width: '100%', color: colors.danger, fontSize: 14, marginTop: 14 },
  footer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 18, borderTopWidth: 1, borderTopColor: colors.border },
  submitButton: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, borderRadius: 30, backgroundColor: colors.primary, paddingHorizontal: 20 },
  submitButtonText: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  disabled: { opacity: 0.65 },
});
