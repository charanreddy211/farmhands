import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Line, Path, Stop } from 'react-native-svg';
import Text from './AppText';

type Props = {
  title?: string;
  subtitle?: string;
  statusLabel?: string;
  slowTitle?: string;
  slowSubtitle?: string;
};

const AnimatedView = Animated.View;

export default function FullScreenLoader({
  title = 'Finding nearby farmhands…',
  subtitle = 'Checking availability across 25 km & syncing seasonal crop skills',
  statusLabel = 'AI Dispatch Active',
  slowTitle,
  slowSubtitle = 'The first connection can take up to a minute.',
}: Props) {
  const usesNativeDriver = Platform.OS !== 'web';
  const ringRotation = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const dotAnimations = useRef([new Animated.Value(0), new Animated.Value(0), new Animated.Value(0)]).current;
  const showingSlowMessage = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const ringAnimation = Animated.loop(Animated.timing(ringRotation, {
      toValue: 1,
      duration: 2600,
      easing: Easing.linear,
      useNativeDriver: usesNativeDriver,
    }));
    const pulseAnimation = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1100, useNativeDriver: usesNativeDriver }),
      Animated.timing(pulse, { toValue: 0, duration: 1100, useNativeDriver: usesNativeDriver }),
    ]));
    const dotAnimationsLoop = Animated.loop(Animated.stagger(180, dotAnimations.map((dot) => Animated.sequence([
      Animated.timing(dot, { toValue: 1, duration: 300, useNativeDriver: usesNativeDriver }),
      Animated.timing(dot, { toValue: 0, duration: 450, useNativeDriver: usesNativeDriver }),
    ]))));
    ringAnimation.start();
    pulseAnimation.start();
    dotAnimationsLoop.start();

    const slowTimer = slowTitle ? setTimeout(() => {
      Animated.timing(showingSlowMessage, { toValue: 1, duration: 220, useNativeDriver: usesNativeDriver }).start();
    }, 2500) : null;

    return () => {
      ringAnimation.stop();
      pulseAnimation.stop();
      dotAnimationsLoop.stop();
      if (slowTimer) clearTimeout(slowTimer);
    };
  }, [dotAnimations, pulse, ringRotation, showingSlowMessage, slowTitle]);

  const rotation = ringRotation.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const glowOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.2, 0.65] });
  const glowScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.88, 1.18] });
  const primaryTitleOpacity = showingSlowMessage.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const slowTitleOpacity = showingSlowMessage;

  return <View style={styles.page} accessibilityRole="progressbar" accessibilityLabel={slowTitle ? `${title}. ${slowTitle}` : title}>
    <View style={styles.content}>
      <View style={styles.illustration}>
        <AnimatedView style={[styles.glow, { opacity: glowOpacity, transform: [{ scale: glowScale }] }]} />
        <AnimatedView style={[styles.ring, { transform: [{ rotate: rotation }] }]}>
          <View style={styles.ringArc} />
        </AnimatedView>
        <Svg width={136} height={136} viewBox="0 0 120 120">
          <Defs>
            <LinearGradient id="loaderLeaf" x1="0%" y1="100%" x2="100%" y2="0%">
              <Stop offset="0%" stopColor="#15803D" />
              <Stop offset="100%" stopColor="#4ADE80" />
            </LinearGradient>
            <LinearGradient id="loaderSeed" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor="#FEF08A" />
              <Stop offset="60%" stopColor="#EAB308" />
              <Stop offset="100%" stopColor="#92400E" />
            </LinearGradient>
          </Defs>
          <Circle cx="60" cy="60" r="52" fill="none" stroke="#DAE2FD" strokeWidth="3.5" opacity=".8" />
          <Line x1="34" y1="65" x2="86" y2="65" stroke="#854D0E" strokeWidth="2.5" strokeLinecap="round" />
          <Path d="M60 65 C60 75 59.5 88 60 103 M60 69 C54 73 46 77 29 78 M60 69 C66 73 74 77 91 78 M54 74 C50 80 46 82 41 83 M66 74 C70 80 74 82 79 83 M60 84 C57 90 54 93 51 96 M60 90 C63 94 66 97 69 99" fill="none" stroke="#B45309" strokeWidth="1.2" strokeLinecap="round" />
          <Path d="M60 65 C60 54 60.5 44 60 32" fill="none" stroke="#15803D" strokeWidth="2.3" strokeLinecap="round" />
          <Path d="M60 57 C52 55 44 53 40 58 C44 62 52 59 60 57 Z" fill="url(#loaderLeaf)" stroke="#15803D" strokeWidth=".5" />
          <Path d="M60 56 C68 54 76 52 80 57 C76 61 68 58 60 56 Z" fill="url(#loaderLeaf)" stroke="#15803D" strokeWidth=".5" />
          <Path d="M60 46 C52 43 44 37 40 42 C43 47 52 45 60 46 Z" fill="url(#loaderLeaf)" stroke="#15803D" strokeWidth=".5" />
          <Path d="M60 45 C68 42 76 36 80 41 C77 46 68 44 60 45 Z" fill="url(#loaderLeaf)" stroke="#15803D" strokeWidth=".5" />
          <Path d="M60 36 C57 30 58 24 62 20 C66 16 71 16 71 20 C70 25 65 32 60 36 Z" fill="url(#loaderLeaf)" stroke="#15803D" strokeWidth=".6" />
          <Path d="M60 34 C62 29 65 24 69 20" fill="none" stroke="#14532D" strokeWidth=".6" strokeLinecap="round" />
          <Circle cx="25" cy="28" r="7" fill="#F59E0B" opacity=".12" />
          <Path d="M25 24 C28 27 28 31 26.5 33 C25.5 34 24.5 34 23.5 33 C22 31 22 27 25 24 Z" fill="url(#loaderSeed)" stroke="#92400E" strokeWidth=".6" />
          <Circle cx="112" cy="60" r="2.2" fill="#2563EB" />
        </Svg>
      </View>

      <View style={styles.copy}>
        <View style={styles.statusPill}>
          <AnimatedView style={[styles.statusDot, { opacity: glowOpacity }]} />
          <Text style={styles.statusText}>{statusLabel}</Text>
        </View>
        <View style={styles.titleArea}>
          <AnimatedView style={[styles.messageLayer, { opacity: primaryTitleOpacity }]}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.subtitle}>{subtitle}</Text>
          </AnimatedView>
          {!!slowTitle && <AnimatedView style={[styles.messageLayer, styles.slowMessage, { opacity: slowTitleOpacity }]} pointerEvents="none">
            <Text style={styles.title}>{slowTitle}</Text>
            <Text style={styles.subtitle}>{slowSubtitle}</Text>
          </AnimatedView>}
        </View>
        <View style={styles.dots}>
          {dotAnimations.map((dot, index) => <AnimatedView
            key={index}
            style={[styles.progressDot, {
              opacity: dot.interpolate({ inputRange: [0, 1], outputRange: [0.45, 1] }),
              transform: [{ translateY: dot.interpolate({ inputRange: [0, 1], outputRange: [0, -4] }) }],
            }]}
          />)}
        </View>
      </View>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, backgroundColor: 'transparent' },
  content: { width: '100%', maxWidth: 420, alignItems: 'center', justifyContent: 'center', gap: 42 },
  illustration: { width: 160, height: 160, alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', width: 138, height: 138, borderRadius: 70, backgroundColor: '#60A5FA', shadowColor: '#3B82F6', shadowOpacity: 0.38, shadowRadius: 26, shadowOffset: { width: 0, height: 0 }, elevation: 5 },
  ring: { position: 'absolute', width: 136, height: 136, alignItems: 'center', justifyContent: 'center', borderWidth: 4, borderColor: '#E2E8F0', borderRadius: 68 },
  ringArc: { position: 'absolute', top: -4, left: 60, width: 8, height: 8, borderRadius: 4, backgroundColor: '#2563EB', shadowColor: '#2563EB', shadowOpacity: 0.8, shadowRadius: 5, elevation: 3 },
  copy: { width: '100%', alignItems: 'center', gap: 16 },
  statusPill: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 15, borderWidth: 1, borderColor: '#DBEAFE', borderRadius: 20, backgroundColor: '#EFF6FF' },
  statusDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#2563EB' },
  statusText: { color: '#2563EB', fontSize: 11, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
  titleArea: { width: '100%', minHeight: 80, alignItems: 'center', justifyContent: 'flex-start' },
  messageLayer: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center', gap: 10 },
  slowMessage: { position: 'absolute' },
  title: { color: '#131B2E', fontSize: 23, lineHeight: 30, fontWeight: '800', textAlign: 'center', letterSpacing: -0.5 },
  subtitle: { maxWidth: 310, color: '#64748B', fontSize: 15, lineHeight: 23, fontWeight: '400', textAlign: 'center' },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 1 },
  progressDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: '#2563EB' },
});
