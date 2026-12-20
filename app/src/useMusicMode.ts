// Music / mic mode: turns the phone's microphone level into bulb brightness and colour.
import { useCallback, useEffect, useRef, useState } from 'react';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import WizUdp from '../modules/wiz-udp';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { hsvToRgb, lookParams, pushPilot, type Look } from './wiz';

export type MusicStyle = 'pulse' | 'shift';

type Options = {
  ip: string | null;
  base: Look | null;      // colour to pulse in "pulse" style
  maxLevel: number;       // user's brightness = the loudest peak
  style: MusicStyle;
  sensitivity: number;    // 0..1
};

const TICK_MS = 80;       // mic sampling
const SEND_MS = 100;      // bulb updates (~10/s is what WiZ handles comfortably)

export function useMusicMode(opts: Options) {
  const [active, setActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);     // 0..1, for the on-screen meter
  const [beat, setBeat] = useState(0);       // increments on each detected beat
  const optsRef = useRef(opts);
  optsRef.current = opts;

  const st = useRef({ floor: -60, ceil: -20, env: 0, avg: 0, lastBeat: 0, hue: 0, lastSend: 0, lastKey: '' });

  const stop = useCallback(async () => {
    setActive(false);
    deactivateKeepAwake('music');
    try { await WizUdp.micStop(); } catch {}
  }, []);

  const start = useCallback(async () => {
    setError(null);
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) {
      setError('Microphone permission is needed for music mode.');
      return;
    }
    try {
      const err = await WizUdp.micStart();
      if (err) { setError(err); return; }
      await activateKeepAwakeAsync('music');
      st.current = { floor: NaN, ceil: NaN, env: 0, avg: 0, lastBeat: 0, hue: Math.random() * 360, lastSend: 0, lastKey: '' };
      setActive(true);
    } catch (e) {
      setError('Could not start the microphone.');
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => {
      const o = optsRef.current;
      const raw = WizUdp.micLevel();
      if (!o.ip) return;
      const s = st.current;
      const now = Date.now();
      const db = Math.max(-80, raw); // digital silence would wreck the auto-gain

      if (Number.isNaN(s.floor)) { s.floor = db - 3; s.ceil = db + 15; }
      // Auto-gain: floor/ceil chase the quietest/loudest recent levels
      // (floor creeps up ~3 dB/s, ceiling relaxes ~2 dB/s, so it adapts in seconds).
      s.floor = db < s.floor ? s.floor * 0.7 + db * 0.3 : s.floor + 0.25;
      s.ceil = db > s.ceil ? db : s.ceil - 0.16;
      if (s.ceil < s.floor + 10) s.ceil = s.floor + 10;
      const range = Math.max(6, (s.ceil - s.floor) * (1.2 - o.sensitivity)); // more sensitive = narrower range
      let n = Math.max(0, Math.min(1, (db - s.floor) / range));
      n = Math.pow(n, 1.4 - o.sensitivity * 0.8); // sensitivity also lifts quiet parts

      // Envelope: instant attack, smooth release.
      s.env = n > s.env ? n : s.env * 0.82 + n * 0.18;
      s.avg = s.avg * 0.95 + n * 0.05;

      const threshold = 0.32 - o.sensitivity * 0.2;
      const isBeat = n - s.avg > threshold && now - s.lastBeat > 180;
      if (isBeat) {
        s.lastBeat = now;
        setBeat(b => b + 1);
      }
      setLevel(s.env);

      if (now - s.lastSend < SEND_MS) return;
      s.lastSend = now;

      const lv = Math.max(1, Math.round(1 + s.env * (Math.max(10, o.maxLevel) - 1)));
      let params: Record<string, unknown>;
      if (o.style === 'shift') {
        s.hue = (s.hue + 1.5 + (isBeat ? 45 : 0)) % 360;
        params = lookParams({ kind: 'rgb', ...hsvToRgb(s.hue, 1, 1) }, lv);
      } else {
        const base: Look = o.base && o.base.kind === 'rgb' ? o.base : { kind: 'rgb', r: 0, g: 255, b: 120 };
        params = lookParams(base, lv);
      }
      const key = JSON.stringify(params);
      if (key !== s.lastKey) {
        s.lastKey = key;
        pushPilot(o.ip, params);
      }
    }, TICK_MS);
    return () => clearInterval(id);
  }, [active]);

  useEffect(() => () => { deactivateKeepAwake('music'); WizUdp.micStop().catch(() => {}); }, []);

  return { active, start, stop, level, beat, error };
}
