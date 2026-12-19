import type { ComponentProps } from 'react';
import { StyleSheet, Text as NativeText, useWindowDimensions } from 'react-native';
import type { TextStyle } from 'react-native';

const fontByWeight = {
  '400': 'PlusJakartaSans_400Regular',
  '500': 'PlusJakartaSans_500Medium',
  '600': 'PlusJakartaSans_600SemiBold',
  '700': 'PlusJakartaSans_700Bold',
  '800': 'PlusJakartaSans_800ExtraBold',
} as const;

export function appFontFamily(fontWeight: TextStyle['fontWeight'] | undefined): string {
  const weight = fontWeight ?? '400';
  return weight in fontByWeight
    ? fontByWeight[weight as keyof typeof fontByWeight]
    : fontByWeight['400'];
}

export default function AppText(props: ComponentProps<typeof NativeText>) {
  const { width } = useWindowDimensions();
  const flattenedStyle = StyleSheet.flatten(props.style);
  const fontWeight = flattenedStyle?.fontWeight;
  const fontSize = flattenedStyle?.fontSize;
  const responsiveFontSize = typeof fontSize === 'number' && width < 360
    ? Math.max(11, Math.round(fontSize * 0.9))
    : fontSize;

  return <NativeText {...props} style={[props.style, { fontFamily: appFontFamily(fontWeight), ...(responsiveFontSize ? { fontSize: responsiveFontSize } : {}) }]} />;
}
