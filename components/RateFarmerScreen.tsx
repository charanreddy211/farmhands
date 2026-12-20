import { useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import AppTextInput from './AppTextInput';
import { FarmerPaymentStatus, FarmerReviewInput, FarmerReviewTag, submitFarmerReview } from '../api/workers';
import { appHeader, appHeaderButton, colors } from '../theme';
import { FieldError, MotionPressable } from './ui';

const Pressable = MotionPressable;

const paymentOptions: Array<{ value: FarmerPaymentStatus; label: string }> = [
  { value: 'paid', label: 'Yes, paid' },
  { value: 'not_paid', label: 'Not paid' },
];

const reviewTagOptions: Array<{ value: FarmerReviewTag; label: string }> = [
  { value: 'clear_instructions', label: 'Clear instructions' },
  { value: 'good_farm', label: 'Good farm' },
  { value: 'late_payment', label: 'Late payment' },
];

type Props = {
  requestId: string;
  workerId: string;
  farmerId: string;
  farmerName: string;
  dateRange: string;
  workType: string;
  onBack: () => void;
  onSubmitted: () => void;
};

export default function RateFarmerScreen({
  requestId,
  workerId,
  farmerId,
  farmerName,
  dateRange,
  workType,
  onBack,
  onSubmitted,
}: Props) {
  const [rating, setRating] = useState(0);
  const [paymentStatus, setPaymentStatus] = useState<FarmerPaymentStatus | null>(null);
  const [tags, setTags] = useState<FarmerReviewTag[]>([]);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ rating?: string; payment?: string }>({});

  async function submit() {
    const nextErrors: { rating?: string; payment?: string } = {};
    if (!rating) {
      nextErrors.rating = 'Choose a star rating.';
    }
    if (!paymentStatus) {
      nextErrors.payment = 'Tell us whether you were paid.';
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setError('');
      return;
    }
    if (!paymentStatus) return;
    setSaving(true);
    setError('');
    try {
      const input: FarmerReviewInput = {
        requestId,
        workerId,
        farmerId,
        rating,
        comment: comment.trim(),
        paymentStatus,
        tags,
      };
      await submitFarmerReview(input);
      onSubmitted();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not submit your feedback.');
    } finally {
      setSaving(false);
    }
  }

  function toggleTag(tag: FarmerReviewTag) {
    setTags((current) => current.includes(tag)
      ? current.filter((value) => value !== tag)
      : [...current, tag]);
  }

  return <View style={styles.page}>
    <View style={styles.header}>
      <Pressable onPress={onBack} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back to booking">
        <Ionicons name="chevron-back" size={23} color={colors.primary} />
      </Pressable>
      <Text style={styles.headerTitle}>Rate farmer</Text>
    </View>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.bookingCard}>
        <View style={styles.avatar}><Text style={styles.avatarText}>{farmerName.charAt(0).toUpperCase() || '?'}</Text></View>
        <View style={styles.bookingCopy}>
          <Text style={styles.bookingTitle}>Rate {farmerName}</Text>
          <Text style={styles.subtitle}>{dateRange} · {workType}</Text>
        </View>
      </View>
      <Text style={styles.title}>How was the job?</Text>
      <View style={styles.stars} accessibilityRole="radiogroup" accessibilityLabel="Farmer rating">
        {[1, 2, 3, 4, 5].map((value) => <Pressable
          key={value}
          style={({ pressed }) => [styles.starButton, pressed && styles.pressed]}
          onPress={() => { setRating(value); setFieldErrors((current) => ({ ...current, rating: undefined })); }}
          accessibilityRole="radio"
          accessibilityLabel={`${value} ${value === 1 ? 'star' : 'stars'}`}
          accessibilityState={{ selected: rating === value }}
        >
          <Ionicons name={value <= rating ? 'star' : 'star-outline'} size={43} color={value <= rating ? '#F5A11A' : colors.border} />
        </Pressable>)}
      </View>
      <FieldError>{fieldErrors.rating}</FieldError>
      <View style={styles.formSection}>
        <Text style={styles.sectionTitle}>Did the farmer pay you?</Text>
        <View style={styles.paymentOptions} accessibilityRole="radiogroup" accessibilityLabel="Payment status">
          {paymentOptions.map((option) => {
            const selected = paymentStatus === option.value;
            return <Pressable
              key={option.value}
              style={({ pressed }) => [styles.paymentOption, selected && styles.paymentOptionSelected, pressed && styles.pressed]}
              onPress={() => { setPaymentStatus(option.value); setFieldErrors((current) => ({ ...current, payment: undefined })); }}
              accessibilityRole="radio"
              accessibilityLabel={option.label}
              accessibilityState={{ selected }}
            >
              <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={20} color={selected ? colors.primary : colors.muted} />
              <Text style={[styles.paymentOptionText, selected && styles.optionTextSelected]}>{option.label}</Text>
            </Pressable>;
          })}
        </View>
        <FieldError>{fieldErrors.payment}</FieldError>
      </View>
      <View style={styles.formSection}>
        <Text style={styles.sectionTitle}>Anything else?</Text>
        <View style={styles.tagOptions}>
          {reviewTagOptions.map((option) => {
            const selected = tags.includes(option.value);
            return <Pressable
              key={option.value}
              style={({ pressed }) => [styles.tagOption, selected && styles.tagOptionSelected, pressed && styles.pressed]}
              onPress={() => toggleTag(option.value)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: selected }}
            >
              {selected && <Ionicons name="checkmark" size={15} color="#FFFFFF" />}
              <Text style={[styles.tagOptionText, selected && styles.tagOptionTextSelected]}>{option.label}</Text>
            </Pressable>;
          })}
        </View>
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
        <Text style={styles.submitButtonText}>{saving ? 'Submitting…' : 'Submit rating'}</Text>
      </Pressable>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: 'transparent' },
  header: { ...appHeader },
  backButton: { ...appHeaderButton },
  headerTitle: { color: colors.text, fontSize: 22, fontWeight: '800' },
  content: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 36 },
  bookingCard: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderWidth: 1, borderColor: colors.border, borderRadius: 20, backgroundColor: colors.surface },
  avatar: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceMuted },
  avatarText: { color: colors.text, fontSize: 26, fontWeight: '700' },
  bookingCopy: { flex: 1 },
  bookingTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  subtitle: { color: colors.muted, fontSize: 14, lineHeight: 20, marginTop: 4 },
  title: { color: colors.text, fontSize: 26, fontWeight: '800', textAlign: 'left', marginTop: 24 },
  stars: { flexDirection: 'row', justifyContent: 'flex-start', gap: 5, marginTop: 14, marginBottom: 26 },
  starButton: { minWidth: 48, minHeight: 52, alignItems: 'center', justifyContent: 'center' },
  formSection: { marginBottom: 23 },
  sectionTitle: { width: '100%', color: colors.text, fontSize: 17, fontWeight: '800', marginTop: 8, marginBottom: 12 },
  paymentOptions: { flexDirection: 'row', gap: 10 },
  paymentOption: { flex: 1, minHeight: 52, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 9, borderWidth: 1, borderColor: colors.border, borderRadius: 15, backgroundColor: colors.surface },
  paymentOptionSelected: { borderColor: colors.primary, backgroundColor: colors.surfaceMuted },
  paymentOptionText: { color: colors.text, fontSize: 14, fontWeight: '700' },
  optionTextSelected: { color: colors.primary },
  tagOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: 9 },
  tagOption: { minHeight: 42, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 13, borderWidth: 1, borderColor: colors.border, borderRadius: 22, backgroundColor: colors.surface },
  tagOptionSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  tagOptionText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  tagOptionTextSelected: { color: '#FFFFFF' },
  commentInput: { width: '100%', minHeight: 120, borderWidth: 1, borderColor: colors.border, borderRadius: 20, paddingHorizontal: 16, paddingVertical: 14, color: colors.text, backgroundColor: colors.surface, fontSize: 16 },
  error: { width: '100%', color: colors.danger, fontSize: 14, marginTop: 14 },
  footer: { paddingHorizontal: 20, paddingTop: 10, paddingBottom: 18, borderTopWidth: 1, borderTopColor: colors.border },
  submitButton: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, borderRadius: 30, backgroundColor: colors.primary, paddingHorizontal: 20 },
  submitButtonText: { color: '#FFFFFF', fontSize: 18, fontWeight: '800' },
  disabled: { opacity: 0.65 },
  pressed: { transform: [{ scale: 0.98 }] },
});
