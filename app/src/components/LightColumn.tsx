import React, { useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withSpring, withTiming } from 'react-native-reanimated';
import Svg, { Circle, Defs, RadialGradient, Stop } from 'react-native-svg';
import * as Haptics from 'expo-haptics';

type Props = {
  value: number;            // 1..100
  onChange: (v: number) => void;
  color: string;
  on: boolean;
  width?: number;
  height: number;
  caption?: string;         // small text under the number
  icon?: React.ReactNode;
  pulse?: number;           // 0..1 live music level (overrides fill visually)
  beat?: number;            // increments per beat
};

/**
 * Big vertical brightness control. Drag anywhere on it (relative, so it never
 * jumps under your finger). Glows in the bulb's colour.
 */
export function LightColumn({ value, onChange, color, on, width = 136, height, caption, icon, pulse, beat = 0 }: Props) {
  const start = useRef(value);
  const lastStep = useRef(Math.floor(value / 10));
  const kick = useSharedValue(1);

  useEffect(() => {
    if (beat) kick.value = withSequence(withTiming(1.06, { duration: 60 }), withSpring(1, { damping: 10 }));
  }, [beat, kick]);
  const kickStyle = useAnimatedStyle(() => ({ transform: [{ scale: kick.value }] }));

  const pan = Gesture.Pan()
    .runOnJS(true)
    .minDistance(0)
    .onBegin(() => { start.current = value; })
    .onUpdate(e => {
      const v = Math.round(Math.max(1, Math.min(100, start.current - (e.translationY / height) * 100)));
      const step = Math.floor(v / 10);
      if (step !== lastStep.current) { lastStep.current = step; Haptics.selectionAsync().catch(() => {}); }
      if (v !== value) onChange(v);
    });

  const shown = pulse !== undefined ? Math.max(0.04, pulse) : value / 100;
  const fillH = Math.max(width * 0.42, shown * height);
  const glow = on ? 0.25 + 0.75 * shown : 0;
  const halo = Math.max(width, height) * 1.5;

  return (
    <View style={{ width: halo, height: height + 16, alignItems: 'center', justifyContent: 'center' }}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: 'center', justifyContent: 'center', opacity: glow }]}>
        <Svg width={halo} height={halo}>
          <Defs>
            <RadialGradient id="halo" cx="50%" cy="50%" r="50%">
              <Stop offset="0%" stopColor={color} stopOpacity={0.55} />
              <Stop offset="55%" stopColor={color} stopOpacity={0.12} />
              <Stop offset="100%" stopColor={color} stopOpacity={0} />
            </RadialGradient>
          </Defs>
          <Circle cx={halo / 2} cy={halo / 2} r={halo / 2} fill="url(#halo)" />
        </Svg>
      </View>

      <GestureDetector gesture={pan}>
        <Animated.View style={[styles.track, kickStyle, { width, height, borderRadius: width * 0.36 }]}>
          <LinearGradient
            colors={on ? [lighten(color), color] : ['#3a3a42', '#2a2a30']}
            style={[styles.fill, { height: fillH, borderRadius: width * 0.36 }]}
          />
          <View pointerEvents="none" style={styles.content}>
            <Text style={[styles.num, { color: on && shown > 0.55 ? 'rgba(0,0,0,0.78)' : '#fff' }]}>
              {on ? value : 'Off'}
              {on && <Text style={styles.pct}>%</Text>}
            </Text>
            {caption ? <Text style={[styles.caption, { color: on && shown > 0.6 ? 'rgba(0,0,0,0.55)' : 'rgba(255,255,255,0.6)' }]}>{caption}</Text> : null}
          </View>
          <View pointerEvents="none" style={styles.iconWrap}>{icon}</View>
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

function lighten(hex: string) {
  const n = hex.replace('#', '');
  const c = [0, 2, 4].map(i => parseInt(n.slice(i, i + 2), 16));
  return '#' + c.map(v => Math.round(v + (255 - v) * 0.35).toString(16).padStart(2, '0')).join('');
}

const styles = StyleSheet.create({
  track: { backgroundColor: 'rgba(255,255,255,0.08)', overflow: 'hidden', justifyContent: 'flex-end',
           borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)' },
  fill: { position: 'absolute', left: 0, right: 0, bottom: 0 },
  content: { position: 'absolute', top: 22, left: 0, right: 0, alignItems: 'center' },
  num: { fontSize: 40, fontWeight: '800', letterSpacing: -1, fontVariant: ['tabular-nums'] },
  pct: { fontSize: 18, fontWeight: '700' },
  caption: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  iconWrap: { position: 'absolute', bottom: 20, left: 0, right: 0, alignItems: 'center' },
});
