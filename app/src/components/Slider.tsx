import React, { useRef, useState } from 'react';
import { LayoutChangeEvent, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';

type Props = {
  value: number;          // min..max
  min?: number;
  max?: number;
  onChange: (v: number) => void;
  onEnd?: (v: number) => void;
  colors?: [string, string];
  icon?: React.ReactNode;
  label?: string;
  height?: number;
};

/** Big pill-shaped "fill" slider (like iOS Control Centre, but horizontal). */
export function FillSlider({ value, min = 0, max = 100, onChange, onEnd, colors = ['#444', '#fff'], icon, label, height = 64 }: Props) {
  const [width, setWidth] = useState(1);
  const startVal = useRef(value);
  const lastHapticStep = useRef(-1);

  const toValue = (x: number) => Math.round(min + Math.max(0, Math.min(1, x / width)) * (max - min));
  const haptic = (v: number) => {
    const step = Math.floor(v / 10);
    if (step !== lastHapticStep.current) {
      lastHapticStep.current = step;
      Haptics.selectionAsync().catch(() => {});
    }
  };

  const pan = Gesture.Pan()
    .runOnJS(true)
    .minDistance(0)
    .onBegin(e => {
      startVal.current = value;
      const v = toValue(e.x);
      haptic(v);
      onChange(v);
    })
    .onUpdate(e => {
      const v = toValue(e.x);
      haptic(v);
      onChange(v);
    })
    .onFinalize(e => onEnd?.(toValue(e.x)));

  const pct = (value - min) / (max - min);
  return (
    <GestureDetector gesture={pan}>
      <View style={[styles.track, { height, borderRadius: height / 2 }]} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
        <LinearGradient
          colors={colors}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 0 }}
          style={[styles.fill, { width: Math.max(height, pct * width), borderRadius: height / 2 }]}
        />
        <View style={styles.labelRow} pointerEvents="none">
          {icon}
          <Text style={styles.label}>{label}</Text>
        </View>
      </View>
    </GestureDetector>
  );
}

const styles = StyleSheet.create({
  track: { backgroundColor: 'rgba(255,255,255,0.07)', overflow: 'hidden', justifyContent: 'center',
           borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)' },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  labelRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 22, gap: 10 },
  icon: { fontSize: 20 },
  label: { color: '#fff', fontSize: 17, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 6 },
});

type TrackProps = {
  value: number;
  min?: number;
  max?: number;
  colors: string[];       // gradient drawn across the whole track
  thumbColor: string;
  label: string;
  readout: string;
  onChange: (v: number) => void;
};

/** Thin full-gradient track with a round thumb, for picking a channel (hue / saturation / brightness). */
export function TrackSlider({ value, min = 0, max = 100, colors, thumbColor, label, readout, onChange }: TrackProps) {
  const [width, setWidth] = useState(1);
  const THUMB = 30;
  const toValue = (x: number) =>
    Math.round(min + Math.max(0, Math.min(1, (x - THUMB / 2) / Math.max(1, width - THUMB))) * (max - min));
  const pan = Gesture.Pan()
    .runOnJS(true)
    .minDistance(0)
    .onBegin(e => onChange(toValue(e.x)))
    .onUpdate(e => onChange(toValue(e.x)))
    .onFinalize(() => { Haptics.selectionAsync().catch(() => {}); });
  const pct = (value - min) / (max - min);
  return (
    <View style={{ marginTop: 14 }}>
      <View style={tStyles.head}>
        <Text style={tStyles.label}>{label}</Text>
        <Text style={tStyles.readout}>{readout}</Text>
      </View>
      <GestureDetector gesture={pan}>
        <View style={tStyles.hit} onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)}>
          <LinearGradient colors={colors as [string, string, ...string[]]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={tStyles.track} />
          <View pointerEvents="none"
            style={[tStyles.thumb, { width: THUMB, height: THUMB, borderRadius: THUMB / 2, left: pct * (width - THUMB), backgroundColor: thumbColor }]} />
        </View>
      </GestureDetector>
    </View>
  );
}

const tStyles = StyleSheet.create({
  head: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6, paddingHorizontal: 2 },
  label: { color: 'rgba(255,255,255,0.75)', fontSize: 14, fontWeight: '600' },
  readout: { color: 'rgba(255,255,255,0.5)', fontSize: 14, fontVariant: ['tabular-nums'] },
  hit: { height: 36, justifyContent: 'center' },
  track: { height: 14, borderRadius: 7, marginHorizontal: 4 },
  thumb: { position: 'absolute', top: 3, borderWidth: 3, borderColor: '#fff',
           shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 4, elevation: 4 },
});
