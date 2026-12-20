import { forwardRef, useState } from 'react';
import { StyleSheet, TextInput as NativeTextInput, useWindowDimensions } from 'react-native';
import type { TextInputProps } from 'react-native';
import { appFontFamily } from './AppText';
import { colors } from '../theme';

const AppTextInput = forwardRef<NativeTextInput, TextInputProps>((props, ref) => {
  const [focused, setFocused] = useState(false);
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
    onFocus={(event) => {
      setFocused(true);
      props.onFocus?.(event);
    }}
    onBlur={(event) => {
      setFocused(false);
      props.onBlur?.(event);
    }}
    selectionColor={props.selectionColor ?? colors.primary}
    style={[props.style, focused && styles.focused, { fontFamily: appFontFamily(fontWeight), ...(responsiveFontSize ? { fontSize: responsiveFontSize } : {}) }]}
  />;
});

const styles = StyleSheet.create({
  focused: {
    borderColor: colors.primary,
    borderWidth: 1.5,
  },
});

export default AppTextInput;
