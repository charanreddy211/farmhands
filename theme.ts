export const colors = {
  background: '#FFFFFF',
  surface: '#FFFFFF',
  surfaceMuted: '#F1F5F9',
  border: '#E2E8F0',
  text: '#0F172A',
  muted: '#64748B',
  primary: '#2563EB',
  primarySoft: '#EFF6FF',
  success: '#047857',
  successSoft: '#ECFDF5',
  warning: '#92400E',
  warningSoft: '#FFFBEB',
  danger: '#B91C1C',
  screenTop: '#F8FAFC',
} as const;

export const screenBackgroundGradient = {
  colors: ['#DBEAFE', '#FFFFFF'] as const,
  start: { x: 1, y: 0 },
  end: { x: 0, y: 1 },
} as const;
