import { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import Svg, { Circle, Defs, Ellipse, LinearGradient, Line, Path, Stop } from 'react-native-svg';
import Text from './AppText';
import { colors, radii, shadows } from '../theme';

type Props = {
  title?: string;
  subtitle?: string;
  statusLabel?: string;
  slowTitle?: string;
  slowSubtitle?: string;
};

const AnimatedView = Animated.View;
const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const AnimatedPath = Animated.createAnimatedComponent(Path);

export default function FullScreenLoader({
  title = 'Finding nearby farmhands…',
  subtitle = 'Checking availability across 25 km & syncing seasonal crop skills',
  statusLabel = 'AI Dispatch Active',
  slowTitle,
  slowSubtitle = 'The first connection can take up to a minute.',
}: Props) {
  const usesNativeDriver = Platform.OS !== 'web';
  const lifecycle = useRef(new Animated.Value(0)).current;
  const ringRotation = useRef(new Animated.Value(0)).current;
  const pulse = useRef(new Animated.Value(0)).current;
  const dotAnimations = useRef([new Animated.Value(0), new Animated.Value(0), new Animated.Value(0)]).current;
  const showingSlowMessage = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const lifecycleAnimation = Animated.loop(Animated.timing(lifecycle, {
      toValue: 1,
      duration: 4800,
      easing: Easing.linear,
      useNativeDriver: false,
    }));
    const ringAnimation = Animated.loop(Animated.timing(ringRotation, {
      toValue: 1,
      duration: 7200,
      easing: Easing.linear,
      useNativeDriver: usesNativeDriver,
    }));
    const pulseAnimation = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 1400, useNativeDriver: usesNativeDriver }),
      Animated.timing(pulse, { toValue: 0, duration: 1400, useNativeDriver: usesNativeDriver }),
    ]));
    const dotAnimationsLoop = Animated.loop(Animated.stagger(180, dotAnimations.map((dot) => Animated.sequence([
      Animated.timing(dot, { toValue: 1, duration: 300, useNativeDriver: usesNativeDriver }),
      Animated.timing(dot, { toValue: 0, duration: 450, useNativeDriver: usesNativeDriver }),
    ]))));
    lifecycleAnimation.start();
    ringAnimation.start();
    pulseAnimation.start();
    dotAnimationsLoop.start();

    const slowTimer = slowTitle ? setTimeout(() => {
      Animated.timing(showingSlowMessage, { toValue: 1, duration: 220, useNativeDriver: usesNativeDriver }).start();
    }, 2500) : null;

    return () => {
      lifecycleAnimation.stop();
      ringAnimation.stop();
      pulseAnimation.stop();
      dotAnimationsLoop.stop();
      if (slowTimer) clearTimeout(slowTimer);
    };
  }, [dotAnimations, lifecycle, pulse, ringRotation, showingSlowMessage, slowTitle, usesNativeDriver]);

  const rotation = ringRotation.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const glowOpacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.06, 0.14] });
  const glowScale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.92, 1.12] });
  const ringDashOffset = lifecycle.interpolate({ inputRange: [0, 0.5, 1], outputRange: [325, 45, 325] });
  const seedOpacity = lifecycle.interpolate({ inputRange: [0, 0.05, 0.22, 0.85, 0.92, 1], outputRange: [0, 1, 1, 1, 0, 0] });
  const seedDropY = lifecycle.interpolate({ inputRange: [0, 0.14, 0.18, 0.22, 0.85, 1], outputRange: [14, 75, 73, 74, 74, 14] });
  const rootOpacity = lifecycle.interpolate({ inputRange: [0, 0.15, 0.18, 0.85, 0.92, 1], outputRange: [0, 0, 1, 1, 0, 0] });
  const rootOffset = lifecycle.interpolate({ inputRange: [0, 0.15, 0.35, 0.85, 1], outputRange: [65, 65, 0, 0, 0] });
  const rootletOpacity = lifecycle.interpolate({ inputRange: [0, 0.23, 0.26, 0.4, 0.85, 0.92, 1], outputRange: [0, 0, 1, 1, 1, 0, 0] });
  const rootletOffset = lifecycle.interpolate({ inputRange: [0, 0.23, 0.4, 0.85, 1], outputRange: [35, 35, 0, 0, 0] });
  const stemOpacity = lifecycle.interpolate({ inputRange: [0, 0.32, 0.35, 0.52, 0.85, 0.92, 1], outputRange: [0, 0, 1, 1, 1, 0, 0] });
  const stemOffset = lifecycle.interpolate({ inputRange: [0, 0.32, 0.52, 0.85, 1], outputRange: [40, 40, 0, 0, 0] });
  const leaf1Opacity = lifecycle.interpolate({ inputRange: [0, 0.38, 0.4, 0.58, 0.85, 0.92, 1], outputRange: [0, 0, 1, 1, 1, 0, 0] });
  const leaf2Opacity = lifecycle.interpolate({ inputRange: [0, 0.41, 0.43, 0.6, 0.85, 0.92, 1], outputRange: [0, 0, 1, 1, 1, 0, 0] });
  const leaf3Opacity = lifecycle.interpolate({ inputRange: [0, 0.46, 0.48, 0.64, 0.85, 0.92, 1], outputRange: [0, 0, 1, 1, 1, 0, 0] });
  const leaf4Opacity = lifecycle.interpolate({ inputRange: [0, 0.49, 0.51, 0.66, 0.85, 0.92, 1], outputRange: [0, 0, 1, 1, 1, 0, 0] });
  const leaf5Opacity = lifecycle.interpolate({ inputRange: [0, 0.53, 0.56, 0.68, 0.85, 0.92, 1], outputRange: [0, 0, 1, 1, 1, 0, 0] });
  const primaryTitleOpacity = showingSlowMessage.interpolate({ inputRange: [0, 1], outputRange: [1, 0] });
  const slowTitleOpacity = showingSlowMessage;

  return <View style={styles.page} accessibilityRole="progressbar" accessibilityLabel={slowTitle ? `${title}. ${slowTitle}` : title}>
    <View style={styles.content}>
      <View style={styles.illustration}>
        <AnimatedView style={[styles.glow, { opacity: glowOpacity, transform: [{ scale: glowScale }] }]} />
        <Svg width={136} height={136} viewBox="0 0 120 120">
          <Defs>
            <LinearGradient id="loaderBlueArc" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor="#93C5FD" />
              <Stop offset="45%" stopColor="#3B82F6" />
              <Stop offset="100%" stopColor="#1D4ED8" />
            </LinearGradient>
            <LinearGradient id="loaderLeafSide" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor="#16A34A" />
              <Stop offset="100%" stopColor="#15803D" />
            </LinearGradient>
            <LinearGradient id="loaderLeafTop" x1="0%" y1="100%" x2="0%" y2="0%">
              <Stop offset="0%" stopColor="#15803D" />
              <Stop offset="60%" stopColor="#22C55E" />
              <Stop offset="100%" stopColor="#4ADE80" />
            </LinearGradient>
            <LinearGradient id="loaderSeed" x1="0%" y1="0%" x2="100%" y2="100%">
              <Stop offset="0%" stopColor="#FEF08A" />
              <Stop offset="45%" stopColor="#EAB308" />
              <Stop offset="85%" stopColor="#CA8A04" />
              <Stop offset="100%" stopColor="#92400E" />
            </LinearGradient>
          </Defs>
          <Circle cx="60" cy="60" r="52" fill="none" stroke="#DAE2FD" strokeWidth="3.5" opacity=".45" />
          <AnimatedCircle
            cx="60"
            cy="60"
            r="52"
            fill="none"
            stroke="url(#loaderBlueArc)"
            strokeDasharray="327"
            strokeDashoffset={ringDashOffset}
            strokeLinecap="round"
            strokeWidth="3.8"
          />
          <Line x1="34" y1="65" x2="86" y2="65" stroke="#854D0E" strokeWidth="2.5" strokeLinecap="round" />
          <Line x1="38" y1="67.5" x2="82" y2="67.5" stroke="#A16207" strokeWidth="1" strokeDasharray="2 3" strokeLinecap="round" opacity=".45" />
          <AnimatedPath d="M60 65 C60 72 59.5 81 60 91 C60.3 96 59.2 100 59.5 103" fill="none" stroke="#B45309" strokeWidth="1.4" strokeDasharray="65" strokeDashoffset={rootOffset} strokeLinecap="round" opacity={rootOpacity} />
          <AnimatedPath d="M60 65.5 C54.5 69 47.5 72.5 41.5 75 C37 77 33 78.5 28.5 78" fill="none" stroke="#92400E" strokeWidth="1.2" strokeDasharray="65" strokeDashoffset={rootOffset} strokeLinecap="round" opacity={rootOpacity} />
          <AnimatedPath d="M60 65.5 C65.5 69 72.5 72.5 78.5 75 C83 77 87 78.5 91.5 78" fill="none" stroke="#92400E" strokeWidth="1.2" strokeDasharray="65" strokeDashoffset={rootOffset} strokeLinecap="round" opacity={rootOpacity} />
          <AnimatedPath d="M59.8 75 C57 79 54 82 50.5 84 M60 78 C62.5 82 66 84.5 69 86 M59.9 87 C57.5 91 54.5 94 52 96 M60 92 C62 95 64.5 98 66 99.5" fill="none" stroke="#D97706" strokeWidth=".8" strokeDasharray="35" strokeDashoffset={rootletOffset} strokeLinecap="round" opacity={rootletOpacity} />
          <AnimatedPath d="M48 72 C45 76 41.5 80 37 82.5 M42 75 C40 79 37 82.5 33.5 84 M34 77.5 C31.5 80.5 28 82 25 82.5 M72 72 C75 76 78.5 80 83 82.5 M78 75 C80 79 83 82.5 86.5 84 M86 77.5 C88.5 80.5 92 82 95 82.5" fill="none" stroke="#B45309" strokeWidth=".7" strokeDasharray="35" strokeDashoffset={rootletOffset} strokeLinecap="round" opacity={rootletOpacity} />
          <AnimatedPath d="M60 65 C60 55 60.5 45 60 32" fill="none" stroke="#15803D" strokeWidth="2.3" strokeDasharray="40" strokeDashoffset={stemOffset} strokeLinecap="round" opacity={stemOpacity} />
          <AnimatedPath d="M60 57 C53 58 45 61 40 59 C38.5 54.5 46 52 60 54.5 Z M60 55.5 C53 56.5 46 58 42 58.5" fill="url(#loaderLeafSide)" stroke="#15803D" strokeWidth=".5" strokeLinecap="round" opacity={leaf1Opacity} />
          <AnimatedPath d="M60 56.5 C67 57.5 75 60.5 80 58.5 C81.5 54 74 51.5 60 54 Z M60 55 C67 56 74 57.5 78 58" fill="url(#loaderLeafSide)" stroke="#15803D" strokeWidth=".5" strokeLinecap="round" opacity={leaf2Opacity} />
          <AnimatedPath d="M60 46 C52 44 43 45.5 40 41.5 C42 36.5 52 38.5 60 43.5 Z M60 44.5 C53 43 46 42 41.5 41" fill="url(#loaderLeafSide)" stroke="#15803D" strokeWidth=".5" strokeLinecap="round" opacity={leaf3Opacity} />
          <AnimatedPath d="M60 45 C68 43 77 44.5 80 40.5 C78 35.5 68 37.5 60 42.5 Z M60 43.5 C67 42 74 41 78.5 40" fill="url(#loaderLeafSide)" stroke="#15803D" strokeWidth=".5" strokeLinecap="round" opacity={leaf4Opacity} />
          <AnimatedPath d="M60 36 C57 30 57.5 24 61.5 19.5 C65.5 15.5 70.5 16 70.5 19 C70 24 65.5 30.5 60 36 Z" fill="url(#loaderLeafTop)" stroke="#15803D" strokeWidth=".6" opacity={leaf5Opacity} />
          <AnimatedPath d="M60 34.5 C61.5 30 64 25.5 68.5 19.5 M61.8 30 C59.8 28.8 58.8 27.5 58 26 M63.5 27.5 C65.5 26.5 67.5 25.5 69 24.5" fill="none" stroke="#14532D" strokeWidth=".5" strokeLinecap="round" opacity={leaf5Opacity.interpolate({ inputRange: [0, 1], outputRange: [0, 0.7] })} />
        </Svg>
        <AnimatedView style={[styles.seed, { opacity: seedOpacity, transform: [{ translateY: seedDropY }] }]}>
          <Svg width={12} height={12} viewBox="-8 -8 16 16">
            <Defs>
              <LinearGradient id="loaderSeedPip" x1="0%" y1="0%" x2="100%" y2="100%">
                <Stop offset="0%" stopColor="#FEF08A" />
                <Stop offset="45%" stopColor="#EAB308" />
                <Stop offset="85%" stopColor="#CA8A04" />
                <Stop offset="100%" stopColor="#92400E" />
              </LinearGradient>
            </Defs>
            <Path d="M0 -4 C2.2 -1.8 2.5 1.5 1.4 3.4 C0.6 4.6 -0.6 4.6 -1.4 3.4 C-2.5 1.5 -2.2 -1.8 0 -4 Z" fill="url(#loaderSeedPip)" stroke="#92400E" strokeWidth=".65" />
            <Ellipse cx="-.5" cy="-.6" rx=".5" ry="1.2" fill="#FFFFFF" opacity=".75" transform="rotate(-15 -.5 -.6)" />
          </Svg>
        </AnimatedView>
        <AnimatedView style={[styles.orbit, { transform: [{ rotate: rotation }] }]}>
          <View style={styles.orbitDot} />
        </AnimatedView>
      </View>

      <View style={styles.copy}>
        <View style={styles.statusPill}>
          <AnimatedView style={[styles.statusDot, { opacity: glowOpacity.interpolate({ inputRange: [0.06, 0.14], outputRange: [0.55, 1] }) }]} />
          <Text style={styles.statusText}>{statusLabel}</Text>
        </View>
        <View style={styles.titleArea}>
          <AnimatedView style={[styles.messageLayer, { opacity: primaryTitleOpacity }]}>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.subtitle}>{subtitle}</Text>
          </AnimatedView>
          {!!slowTitle && <AnimatedView style={[styles.messageLayer, styles.slowMessage, { opacity: slowTitleOpacity, pointerEvents: 'none' }]}>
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
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24, backgroundColor: colors.background },
  content: { width: '100%', maxWidth: 420, alignItems: 'center', justifyContent: 'center', gap: 30, padding: 28, borderRadius: radii.xl, backgroundColor: colors.surface, ...shadows.card },
  illustration: { width: 160, height: 160, alignItems: 'center', justifyContent: 'center' },
  glow: { position: 'absolute', width: 110, height: 110, borderRadius: 55, backgroundColor: colors.primary, shadowColor: colors.primary, shadowOpacity: 0.4, shadowRadius: 28, shadowOffset: { width: 0, height: 0 }, elevation: 5 },
  seed: { position: 'absolute', top: 12, left: 74, width: 12, height: 12 },
  orbit: { position: 'absolute', width: 136, height: 136, alignItems: 'center' },
  orbitDot: { width: 5, height: 5, borderRadius: 3, marginTop: -2, backgroundColor: colors.primary, shadowColor: colors.primary, shadowOpacity: 0.8, shadowRadius: 5, elevation: 3 },
  copy: { width: '100%', alignItems: 'center', gap: 16 },
  statusPill: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 15, borderWidth: 1, borderColor: colors.border, borderRadius: radii.pill, backgroundColor: colors.primarySoft },
  statusDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  statusText: { color: colors.primary, fontSize: 11, fontWeight: '700', letterSpacing: 0.6, textTransform: 'uppercase' },
  titleArea: { width: '100%', minHeight: 80, alignItems: 'center', justifyContent: 'flex-start' },
  messageLayer: { position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center', gap: 10 },
  slowMessage: { position: 'absolute' },
  title: { color: colors.text, fontSize: 23, lineHeight: 30, fontWeight: '800', textAlign: 'center', letterSpacing: -0.5 },
  subtitle: { maxWidth: 310, color: colors.muted, fontSize: 15, lineHeight: 23, fontWeight: '400', textAlign: 'center' },
  dots: { flexDirection: 'row', alignItems: 'center', gap: 9, marginTop: 1 },
  progressDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primary },
});
