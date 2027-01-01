import { useState } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Text from './AppText';
import { colors, radii } from '../theme';
import type { TractorBookingProgress } from '../api/requests';

const stages = [
  { label: 'Confirmed', icon: 'checkmark-circle-outline' },
  { label: 'On the way', icon: 'navigate-outline' },
  { label: 'Reached', icon: 'location-outline' },
  { label: 'Completed', icon: 'checkmark-done-outline' },
] as const;

export function tractorJourneyIndex(progress: TractorBookingProgress | null | undefined): number {
  switch (progress) {
    case 'on_the_way': return 1;
    case 'arrived':
    case 'working': return 2;
    case 'done': return 3;
    default: return 0;
  }
}

export function tractorJourneyLabel(progress: TractorBookingProgress | null | undefined): string {
  return stages[tractorJourneyIndex(progress)].label;
}

export default function TractorJourneyCard({ progress, updatedAt, viewer, compact = false }: {
  progress: TractorBookingProgress | null | undefined;
  updatedAt?: string | null;
  viewer: 'farmer' | 'driver';
  compact?: boolean;
}) {
  const index = tractorJourneyIndex(progress);
  const { fontScale } = useWindowDimensions();
  const [stepsWidth, setStepsWidth] = useState(0);
  const vertical = stepsWidth > 0 && stepsWidth < 280 * Math.max(1, fontScale);
  const titles = viewer === 'farmer'
    ? ['Booking confirmed', 'Tractor is on the way', 'Driver reached your farm', 'Work completed']
    : ['Ready to leave?', 'Journey started', 'At the farm', 'Job completed'];
  const descriptions = viewer === 'farmer'
    ? ['Your driver will update you when they leave.', 'The driver has started the journey to your farm.', 'The driver has marked arrival at your farm.', 'The driver has marked this job complete.']
    : ['Start your journey when you leave for the farm.', 'Mark arrival when you reach the farm.', 'Complete the job after finishing the work.', 'The farmer can see the completion.'];
  if (progress === 'working') {
    titles[2] = viewer === 'farmer' ? 'Work is in progress' : 'Work in progress';
    descriptions[2] = viewer === 'farmer' ? 'The driver has started work at your farm.' : 'Complete the job after finishing the work.';
  }
  const date = updatedAt ? new Date(updatedAt) : null;
  const time = date && Number.isFinite(date.getTime()) ? date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
  }) : null;
  const finished = index === 3;
  if (compact) return <View style={[styles.compact, finished && styles.successIcon]}>
    <Ionicons name={stages[index].icon} size={19} color={finished ? colors.success : colors.primary} />
    <Text style={styles.compactText}>{titles[index]}</Text>
  </View>;
  return <View style={styles.card}>
    <View style={[styles.hero, finished && styles.finishedHero]}>
      <View style={styles.heading}>
        <View style={[styles.icon, finished && styles.successIcon]}>
          <Ionicons name={stages[index].icon} size={24} color={finished ? colors.success : colors.primary} />
        </View>
        <View style={styles.copy}>
          <Text style={styles.eyebrow}>TRACTOR JOURNEY</Text>
          <Text style={styles.title}>{titles[index]}</Text>
        </View>
      </View>
      <Text style={styles.description}>{descriptions[index]}</Text>
    </View>
    <View style={[styles.steps, vertical && styles.verticalSteps]} onLayout={(event) => setStepsWidth(event.nativeEvent.layout.width)} accessibilityLabel="Journey timeline">
      {stages.map((stage, i) => <View key={stage.label} style={[styles.step, vertical && styles.verticalStep]}>
        <View style={styles.markerColumn}>
          {!vertical && i < stages.length - 1 && <View style={[styles.connector, i < index && styles.pastConnector]} />}
          <View style={[styles.dot, i < index && styles.pastDot, i === index && styles.currentDot, finished && i === index && styles.finishedDot]}>
            <Text allowFontScaling={false} style={[styles.dotText, i < index && styles.pastText, i === index && styles.currentDotText]}>{i < index ? '✓' : i + 1}</Text>
          </View>
        </View>
        <Text style={[styles.stepText, vertical && styles.verticalStepText, i === index && styles.currentText]} accessibilityLabel={`${stage.label}${i === index ? ', current stage' : ''}`}>{stage.label}</Text>
      </View>)}
    </View>
    {time && <Text style={styles.updated}>Updated {time}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  card: { padding: 12, gap: 12, borderWidth: 1, borderColor: colors.border, borderRadius: radii.xl, backgroundColor: colors.surface },
  hero: { padding: 14, gap: 9, borderWidth: 1, borderColor: '#C9DAFF', borderRadius: 17, backgroundColor: colors.primarySoft },
  finishedHero: { borderColor: colors.success, backgroundColor: colors.successSoft },
  compact: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 14, backgroundColor: colors.primarySoft },
  compactText: { flex: 1, color: colors.text, fontSize: 14, fontWeight: '700' },
  heading: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 44, height: 44, borderRadius: 15, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  successIcon: { backgroundColor: colors.successSoft },
  copy: { flex: 1, minWidth: 0, gap: 2 },
  eyebrow: { color: colors.primaryDark, fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  title: { color: colors.text, fontSize: 19, fontWeight: '800' },
  description: { color: colors.muted, fontSize: 13, lineHeight: 19 },
  steps: { flexDirection: 'row', alignItems: 'flex-start' },
  verticalSteps: { flexDirection: 'column', gap: 8 },
  step: { flex: 1, gap: 5, alignItems: 'center' },
  verticalStep: { flex: 0, alignSelf: 'stretch', flexDirection: 'row', gap: 10, alignItems: 'center' },
  markerColumn: { height: 24, alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center' },
  connector: { position: 'absolute', top: 11, left: '50%', width: '100%', height: 2, backgroundColor: colors.border },
  pastConnector: { backgroundColor: '#91CEBC' },
  dot: { width: 24, height: 24, borderRadius: 12, backgroundColor: colors.surfaceMuted, alignItems: 'center', justifyContent: 'center' },
  pastDot: { backgroundColor: colors.successSoft },
  currentDot: { backgroundColor: colors.primary },
  finishedDot: { backgroundColor: colors.success },
  dotText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
  pastText: { color: colors.success },
  currentDotText: { color: '#FFFFFF' },
  stepText: { color: colors.muted, fontSize: 11, lineHeight: 15, textAlign: 'center' },
  verticalStepText: { flex: 1, textAlign: 'left' },
  currentText: { color: colors.text, fontWeight: '800' },
  updated: { color: colors.muted, fontSize: 11 },
});
