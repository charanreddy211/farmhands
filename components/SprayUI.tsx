import { useEffect, useState, type ReactNode } from 'react';
import { AppState, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Text from './AppText';
import { colors, radii } from '../theme';
import { StatusBadge } from './ui';
import type { SprayBooking } from '../api/spray';
import { serviceBookingStyles as bookingStyles } from './servicePresentation';

export function SprayIcon({ name, size = 22, compact = false }: { name?: keyof typeof Ionicons.glyphMap; size?: number; compact?: boolean }) {
  return <View style={[styles.icon, compact && styles.compactIcon]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    {name ? <Ionicons name={name} size={size} color={colors.primary} /> : <MaterialCommunityIcons name="quadcopter" size={size} color={colors.primary} />}
  </View>;
}

export function SprayCard({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
  return <View style={[bookingStyles.bookingCard, compact && styles.compactCard]}>{children}</View>;
}

export function SprayHeading({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
  return <Text accessibilityRole="header" style={[styles.heading, compact && styles.compactHeading]}>{children}</Text>;
}

export function SprayMuted({ children }: { children: ReactNode }) {
  return <Text style={styles.muted}>{children}</Text>;
}

export function SprayRow({ label, value }: { label: string; value: string }) {
  const { width, fontScale } = useWindowDimensions();
  const stacked = fontScale > 1.3 || (width < 420 && value.length > 36);
  const icons: Record<string, keyof typeof Ionicons.glyphMap> = {
    Date: 'calendar-outline', Time: 'time-outline', Farm: 'location-outline',
    Crop: 'leaf-outline', Area: 'resize-outline', Total: 'cash-outline',
    Rate: 'wallet-outline', Equipment: 'construct-outline', Operator: 'person-outline',
    'Service radius': 'navigate-outline', 'Profile location': 'location-outline',
  };
  return <View style={[bookingStyles.detailRow, stacked && styles.stackedRow]}>
    <View style={[styles.rowLabel, !stacked && styles.inlineLabel]}>
      <Ionicons name={icons[label] ?? 'document-text-outline'} size={20} color={colors.text} />
      <Text style={stacked ? styles.stackedLabel : styles.rowLabelText}>{label}</Text>
    </View>
    <Text style={stacked ? styles.stackedValue : bookingStyles.detailValue}>{value}</Text>
  </View>;
}

export function sprayToday(): string {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const part = (name: string) => parts.find((item) => item.type === name)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

export function addSprayDays(date: string, days: number): string {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
}

export function sprayDateLabel(date: string): string {
  return new Date(`${date}T00:00:00Z`).toLocaleDateString('en-IN', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
}

export function sprayTimeLabel(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
}

export function sprayMoney(value: number): string {
  return `₹${value.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

export function useSprayForeground(): number {
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setRevision((value) => value + 1);
    });
    return () => subscription.remove();
  }, []);
  return revision;
}

export function useSprayPendingTick(hasPending: boolean): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!hasPending) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') setTick((value) => value + 1);
    }, 15000);
    return () => clearInterval(timer);
  }, [hasPending]);
  return tick;
}

export function SprayBookingBadge({ booking, operatorView = false }: { booking: SprayBooking; operatorView?: boolean }) {
  const labels = { pending: 'Awaiting operator', confirmed: 'Confirmed', declined: 'Declined', expired: 'Expired', cancelled: 'Cancelled' };
  const tone = booking.status === 'pending' ? 'warning' : booking.status === 'confirmed' ? 'success' : 'danger';
  return <StatusBadge label={booking.status === 'pending' && operatorView ? 'New request' : labels[booking.status] ?? booking.status} tone={tone} />;
}

export function SprayRequestExpiry({ booking }: { booking: SprayBooking }) {
  if (booking.status !== 'pending' || !booking.expiresAt) return null;
  const date = new Date(booking.expiresAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short' });
  return <SprayMuted>Response window ends {date} at {sprayTimeLabel(booking.expiresAt)} IST.</SprayMuted>;
}

const styles = StyleSheet.create({
  rowLabel: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  inlineLabel: { flex: 1 },
  rowLabelText: { color: colors.muted, fontSize: 16, flexShrink: 1 },
  stackedRow: { flexDirection: 'column', alignItems: 'stretch', justifyContent: 'center', gap: 4, paddingVertical: 10 },
  stackedLabel: { color: colors.muted, fontSize: 15 },
  stackedValue: { color: colors.text, fontSize: 16, fontWeight: '700', paddingLeft: 28 },
  compactCard: { borderRadius: radii.lg, padding: 12, gap: 8 },
  icon: { width: 46, height: 46, borderRadius: radii.md, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  compactIcon: { width: 36, height: 36, borderRadius: radii.sm },
  heading: { color: colors.text, fontSize: 19, lineHeight: 26, fontWeight: '800' },
  compactHeading: { fontSize: 16, lineHeight: 22 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 21 },
});
