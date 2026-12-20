// WiZ bulb protocol: JSON over UDP port 38899.
import * as Network from 'expo-network';
import WizUdp from '../modules/wiz-udp/src';

export type Pilot = {
  mac: string;
  state: boolean;
  sceneId?: number;
  r?: number; g?: number; b?: number;
  c?: number; w?: number;
  temp?: number;
  dimming?: number;
  speed?: number;
  rssi?: number;
};

export type Look =
  | { kind: 'rgb'; r: number; g: number; b: number }
  | { kind: 'temp'; temp: number }
  | { kind: 'scene'; sceneId: number };

export type FoundBulb = { ip: string; mac: string; pilot: Pilot };

export const SCENES: { id: number; name: string; colors: [string, string] }[] = [
  { id: 1, name: 'Ocean', colors: ['#0a4fd8', '#19c3d6'] },
  { id: 2, name: 'Romance', colors: ['#d6246e', '#7b1fa2'] },
  { id: 3, name: 'Sunset', colors: ['#ff6a3d', '#c2185b'] },
  { id: 4, name: 'Party', colors: ['#ff2fbf', '#3d5afe'] },
  { id: 5, name: 'Fireplace', colors: ['#ff7b00', '#b71c1c'] },
  { id: 6, name: 'Cozy', colors: ['#ffb35c', '#d9822b'] },
  { id: 7, name: 'Forest', colors: ['#1b8a3a', '#0f4d2a'] },
  { id: 8, name: 'Pastel', colors: ['#f6a6ff', '#9ad0ff'] },
  { id: 9, name: 'Wake up', colors: ['#ffd27a', '#ff9e57'] },
  { id: 10, name: 'Bedtime', colors: ['#ff9a5a', '#6a2c1a'] },
  { id: 11, name: 'Warm white', colors: ['#ffc887', '#ffad5c'] },
  { id: 12, name: 'Daylight', colors: ['#fff6e6', '#dfe9ff'] },
  { id: 13, name: 'Cool white', colors: ['#eef3ff', '#bcd2ff'] },
  { id: 14, name: 'Night light', colors: ['#ff8a3d', '#3a1a08'] },
  { id: 15, name: 'Focus', colors: ['#f4f8ff', '#a9c4ff'] },
  { id: 16, name: 'Relax', colors: ['#ffb46b', '#e07a3f'] },
  { id: 17, name: 'True colours', colors: ['#fff1dc', '#ffd7a6'] },
  { id: 18, name: 'TV time', colors: ['#5c6bc0', '#1a237e'] },
  { id: 19, name: 'Plant growth', colors: ['#d500f9', '#ff1744'] },
  { id: 20, name: 'Spring', colors: ['#9be15d', '#00e3ae'] },
  { id: 21, name: 'Summer', colors: ['#ffd200', '#ff7a00'] },
  { id: 22, name: 'Fall', colors: ['#e65100', '#8d3b00'] },
  { id: 23, name: 'Deep dive', colors: ['#00897b', '#0d47a1'] },
  { id: 24, name: 'Jungle', colors: ['#2e7d32', '#00bfa5'] },
  { id: 25, name: 'Mojito', colors: ['#76ff03', '#00c853'] },
  { id: 26, name: 'Club', colors: ['#d500f9', '#2979ff'] },
  { id: 27, name: 'Christmas', colors: ['#d50000', '#1b5e20'] },
  { id: 28, name: 'Halloween', colors: ['#ff6d00', '#4a148c'] },
  { id: 29, name: 'Candlelight', colors: ['#ff9e40', '#bf360c'] },
  { id: 30, name: 'Golden white', colors: ['#ffd180', '#ffab40'] },
  { id: 31, name: 'Pulse', colors: ['#ff4081', '#7c4dff'] },
  { id: 32, name: 'Steampunk', colors: ['#bf8040', '#5d4037'] },
];

export const WHITES = [
  { temp: 2200, name: 'Candle', color: '#ffb35c' },
  { temp: 2700, name: 'Warm', color: '#ffc887' },
  { temp: 4000, name: 'Neutral', color: '#ffe8cc' },
  { temp: 6500, name: 'Daylight', color: '#eef3ff' },
];

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(v)));

/**
 * Map a 1–100 level to bulb params. The bulb's dimming floor is 10%, so below
 * that we keep dimming at 10 and scale the colour down instead (this bulb does
 * not renormalise RGB, so lower values really are darker).
 */
export function lookParams(look: Look, level: number): Record<string, unknown> {
  const lv = clamp(level, 1, 100);
  if (look.kind === 'scene') return { state: true, sceneId: look.sceneId, dimming: Math.max(10, lv) };
  if (look.kind === 'temp') return { state: true, temp: clamp(look.temp, 2200, 6500), dimming: Math.max(10, lv) };
  let { r, g, b } = look;
  if (lv >= 10) return { state: true, r, g, b, dimming: lv };
  const f = lv / 10;
  r = Math.round(r * f); g = Math.round(g * f); b = Math.round(b * f);
  if (r === 0 && g === 0 && b === 0) g = 1; // bulb rejects all-zero RGB
  return { state: true, r, g, b, dimming: 10 };
}

const msg = (method: string, params: Record<string, unknown> = {}) => JSON.stringify({ method, params });

export async function getPilot(ip: string): Promise<Pilot | null> {
  const reply = await WizUdp.request(ip, msg('getPilot'), 700, 3);
  if (!reply) return null;
  try { return JSON.parse(reply).result ?? null; } catch { return null; }
}

export type SystemConfig = { mac: string; moduleName?: string; fwVersion?: string; rgn?: string; homeId?: number; roomId?: number };

export async function getSystemConfig(ip: string): Promise<SystemConfig | null> {
  const reply = await WizUdp.request(ip, msg('getSystemConfig'), 700, 2);
  if (!reply) return null;
  try { return JSON.parse(reply).result ?? null; } catch { return null; }
}

/** Friendly name for a WiZ module string such as "ESP01_SHRGB1C_31". */
export function describeModel(moduleName?: string): string {
  if (!moduleName) return 'WiZ bulb';
  const m = moduleName.toUpperCase();
  const kind = m.includes('RGB') ? 'Full-colour + tunable white'
    : m.includes('TW') ? 'Tunable white'
    : m.includes('DW') ? 'Dimmable white'
    : m.includes('SOCKET') ? 'Smart plug' : 'WiZ device';
  const shape = m.includes('_SHRGB') || m.includes('_SHTW') || m.includes('_SHDW') ? 'bulb'
    : m.includes('_LSRGB') || m.includes('_LS') ? 'light strip' : '';
  return shape ? `${kind} ${shape}` : kind;
}

export function signalQuality(rssi?: number): { label: string; bars: number } {
  if (rssi === undefined) return { label: 'Unknown', bars: 0 };
  if (rssi >= -55) return { label: 'Excellent', bars: 4 };
  if (rssi >= -67) return { label: 'Good', bars: 3 };
  if (rssi >= -75) return { label: 'Fair', bars: 2 };
  return { label: 'Weak', bars: 1 };
}

export async function setPilot(ip: string, params: Record<string, unknown>): Promise<boolean> {
  const reply = await WizUdp.request(ip, msg('setPilot', params), 700, 3);
  if (!reply) return false;
  try { return !JSON.parse(reply).error; } catch { return false; }
}

/** Fire-and-forget, for high-rate updates (music mode). */
export function pushPilot(ip: string, params: Record<string, unknown>) {
  WizUdp.send(ip, msg('setPilot', params)).catch(() => {});
}

/** Find WiZ bulbs on the phone's current Wi-Fi via broadcast + a /24 unicast sweep. */
export async function discover(): Promise<FoundBulb[]> {
  const targets = ['255.255.255.255'];
  try {
    const ip = await Network.getIpAddressAsync();
    const m = ip.match(/^(\d+\.\d+\.\d+)\.\d+$/);
    if (m && ip !== '0.0.0.0') {
      targets.push(`${m[1]}.255`);
      for (let i = 1; i < 255; i++) targets.push(`${m[1]}.${i}`);
    }
  } catch {}
  const replies = await WizUdp.sweep(targets, msg('getPilot'), 2500);
  const out: FoundBulb[] = [];
  for (const { ip, data } of replies) {
    try {
      const pilot = JSON.parse(data).result as Pilot;
      if (pilot?.mac && !out.some(b => b.mac === pilot.mac)) out.push({ ip, mac: pilot.mac, pilot });
    } catch {}
  }
  return out;
}

/** Native-thread fade to near-dark over `minutes`, then off. */
export async function startSleepFade(ip: string, from: Pilot, minutes: number) {
  const stepMs = 10_000;
  const steps = Math.max(1, Math.round((minutes * 60_000) / stepMs));
  const dim0 = from.dimming ?? 100;
  const isRgb = !from.sceneId && !from.temp && from.r !== undefined;
  const messages: string[] = [];
  for (let i = 1; i <= steps; i++) {
    const level = Math.max(1, Math.round(dim0 * Math.pow(1 / dim0, i / steps)));
    const p = isRgb
      ? lookParams({ kind: 'rgb', r: from.r!, g: from.g!, b: from.b! }, level)
      : { dimming: Math.max(10, level) };
    messages.push(msg('setPilot', p));
  }
  messages.push(msg('setPilot', { state: false }));
  await WizUdp.startFade(ip, messages, stepMs);
}

export const cancelSleepFade = () => WizUdp.cancelFade();

export function pilotToLook(p: Pilot): Look | null {
  if (p.sceneId) return { kind: 'scene', sceneId: p.sceneId };
  if (p.temp) return { kind: 'temp', temp: p.temp };
  if (p.r !== undefined) return { kind: 'rgb', r: p.r, g: p.g ?? 0, b: p.b ?? 0 };
  return null;
}

export const hex = (r: number, g: number, b: number) =>
  '#' + [r, g, b].map(v => clamp(v, 0, 255).toString(16).padStart(2, '0')).join('');

export function parseHex(h: string): { r: number; g: number; b: number } {
  const s = h.replace('#', '').slice(0, 6);
  return { r: parseInt(s.slice(0, 2), 16), g: parseInt(s.slice(2, 4), 16), b: parseInt(s.slice(4, 6), 16) };
}

export function lookColor(look: Look | null): string {
  if (!look) return '#3a3a3a';
  if (look.kind === 'rgb') {
    // Brighten very dark colours for on-screen preview so the glow stays visible.
    const max = Math.max(look.r, look.g, look.b, 1);
    const k = max < 90 ? 90 / max : 1;
    return hex(look.r * k, look.g * k, look.b * k);
  }
  if (look.kind === 'temp') return WHITES.find(w => w.temp === look.temp)?.color ?? '#ffe8cc';
  return SCENES.find(s => s.id === look.sceneId)?.colors[0] ?? '#b088ff';
}

export function hsvToRgb(h: number, s: number, v: number) {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return { r: Math.round(f(5) * 255), g: Math.round(f(3) * 255), b: Math.round(f(1) * 255) };
}

export function rgbToHsv(r: number, g: number, b: number) {
  const R = r / 255, G = g / 255, B = b / 255;
  const max = Math.max(R, G, B), d = max - Math.min(R, G, B);
  let h = 0;
  if (d > 0) {
    if (max === R) h = 60 * (((G - B) / d) % 6);
    else if (max === G) h = 60 * ((B - R) / d + 2);
    else h = 60 * ((R - G) / d + 4);
  }
  return { h: (h + 360) % 360, s: max === 0 ? 0 : d / max, v: max };
}
