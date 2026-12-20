export const colors = {
  background: '#F7F9FC',
  surface: '#FFFFFF',
  surfaceMuted: '#F2F5FA',
  border: '#E4EAF2',
  text: '#12233F',
  muted: '#667085',
  primary: '#2F6BFF',
  primaryDark: '#1E4FD1',
  primarySoft: '#EEF4FF',
  success: '#14836C',
  successSoft: '#EAF8F3',
  warning: '#A15C00',
  warningSoft: '#FFF6E5',
  danger: '#C2413B',
  dangerSoft: '#FFF0EF',
  screenTop: '#F7F9FC',
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 28,
  xxxl: 36,
} as const;

export const controls = {
  minTouchTarget: 44,
  buttonHeight: 56,
  inputHeight: 54,
  screenMaxWidth: 760,
} as const;

export const radii = {
  sm: 12,
  md: 16,
  lg: 20,
  xl: 28,
  pill: 999,
} as const;

export const shadows = {
  card: {
    shadowColor: '#193B70',
    shadowOpacity: 0.06,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 2,
  },
} as const;

export const screenBackgroundGradient = {
  colors: ['#EEF5FF', '#F8FBFF', '#FFFFFF'] as const,
  start: { x: 1, y: 0 },
  end: { x: 0, y: 1 },
} as const;

// Shared navigation geometry for every role and screen.
export const appHeader = {
  minHeight: 92,
  flexDirection: 'row' as const,
  alignItems: 'center' as const,
  gap: 12,
  paddingHorizontal: spacing.xl,
  paddingTop: 8,
  paddingBottom: 12,
};

export const appHeaderButton = {
  width: 44,
  height: 44,
  alignItems: 'center' as const,
  justifyContent: 'center' as const,
  borderRadius: radii.pill,
  backgroundColor: colors.surfaceMuted,
};
