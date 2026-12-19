import { forwardRef } from 'react';
import { StyleSheet, TextInput as NativeTextInput, useWindowDimensions } from 'react-native';
import type { TextInputProps } from 'react-native';
import { appFontFamily } from './AppText';

const AppTextInput = forwardRef<NativeTextInput, TextInputProps>((props, ref) => {
  const { width } = useWindowDimensions();
  const flattenedStyle = StyleSheet.flatten(props.style);
  const fontWeight = flattenedStyle?.fontWeight;
  const fontSize = flattenedStyle?.fontSize;
  const responsiveFontSize = typeof fontSize === 'number' && width < 360
    ? Math.max(12, Math.round(fontSize * 0.92))
    : fontSize;
  return <NativeTextInput
    {...props}
    ref={ref}
    selectionColor={props.selectionColor ?? '#2563EB'}
    style={[props.style, { fontFamily: appFontFamily(fontWeight), ...(responsiveFontSize ? { fontSize: responsiveFontSize } : {}) }]}
  />;
});

export default AppTextInput;
