import React, { useEffect } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Defs, RadialGradient, Stop, Circle } from 'react-native-svg';

type Props = {
  color: string;
  on: boolean;
  brightness: number;    // 0..1
  beat?: number;         // changes on every music beat
  musicLevel?: number;   // 0..1 live mic level
  onPress: () => void;
  size?: number;
};

/** The big glowing "bulb". Tap to toggle power. */
export function Orb({ color, on, brightness, beat = 0, musicLevel, onPress, size = 220 }: Props) {
  const breathe = useSharedValue(1);
  const kick = useSharedValue(1);
  const press = useSharedValue(1);

  useEffect(() => {
    breathe.value = withRepeat(withTiming(1.06, { duration: 2600, easing: Easing.inOut(Easing.sin) }), -1, true);
  }, [breathe]);

  useEffect(() => {
    if (beat) kick.value = withSequence(withTiming(1.12, { duration: 70 }), withSpring(1, { damping: 9 }));
  }, [beat, kick]);

  const glow = on ? 0.35 + 0.65 * Math.max(brightness, musicLevel ?? 0) : 0;

  const haloStyle = useAnimatedStyle(() => ({
    transform: [{ scale: breathe.value * kick.value }],
  }));
  const coreStyle = useAnimatedStyle(() => ({
    transform: [{ scale: press.value * kick.value }],
  }));

  const halo = size * 1.75;
  return (
    <View style={{ width: halo, height: halo, alignItems: 'center', justifyContent: 'center' }}>
      <Animated.View style={[StyleSheet.absoluteFill, haloStyle, { opacity: glow }]} pointerEvents="none">
        <Svg width={halo} height={halo}>
          <Defs>
            <RadialGradient id="g" cx="50%" cy="50%" r="50%">
              <Stop offset="0%" stopColor={color} stopOpacity={0.9} />
              <Stop offset="45%" stopColor={color} stopOpacity={0.35} />
              <Stop offset="100%" stopColor={color} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={halo / 2} cy={halo / 2} r={halo / 2} fill="url(#g)" />
        </Svg>
      </Animated.View>
      <Pressable
        onPress={onPress}
        onPressIn={() => { press.value = withTiming(0.94, { duration: 90 }); }}
        onPressOut={() => { press.value = withSpring(1, { damping: 10 }); }}
      >
        <Animated.View style={[coreStyle, { width: size, height: size, borderRadius: size / 2, overflow: 'hidden' }]}>
          <Svg width={size} height={size}>
            <Defs>
              <RadialGradient id="core" cx="40%" cy="35%" r="70%">
                <Stop offset="0%" stopColor="#ffffff" stopOpacity={on ? 0.85 : 0.08} />
                <Stop offset="35%" stopColor={on ? color : '#2a2a2e'} stopOpacity={1} />
                <Stop offset="100%" stopColor={on ? color : '#141416'} stopOpacity={on ? 0.75 : 1} />
              </RadialGradient>
            </Defs>
            <Circle cx={size / 2} cy={size / 2} r={size / 2} fill="url(#core)" />
          </Svg>
        </Animated.View>
      </Pressable>
    </View>
  );
}
