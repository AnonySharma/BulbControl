import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, AppState, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import ColorPicker, { Panel3 } from 'reanimated-color-picker';
import Animated, { FadeIn, LinearTransition, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import Svg, { Circle } from 'react-native-svg';
import * as Haptics from 'expo-haptics';
import {
  Activity, BedDouble, Info, Check, ChevronRight, Cog, Disc3, Droplet, Eye, Fish, Flame, Flower2, Ghost, Gift,
  GlassWater, Heart, LayoutGrid, Lamp, Leaf, Lightbulb, Mic, Moon, MoonStar, Music, Palette, PartyPopper, Plus, Power,
  Rainbow, RefreshCw, Sofa, Snowflake, Sparkles, Sprout, Sun, SunDim, SunMedium, Sunrise, Sunset, Target,
  Thermometer, Trees, TreePalm, Tv, Waves, Wifi, WifiOff, type LucideIcon,
} from 'lucide-react-native';

import {
  SCENES, WHITES, cancelSleepFade, describeModel, discover, getPilot, getSystemConfig, hex, hsvToRgb,
  lookColor, lookParams, parseHex, pilotToLook, rgbToHsv, setPilot, signalQuality, startSleepFade,
  type Look, type Pilot, type SystemConfig,
} from './src/wiz';
import {
  loadBulbs, loadFavs, loadSelected, loadSleep, saveBulbs, saveSleep, saveFavs, saveSelected, type Favourite, type SavedBulb,
} from './src/storage';
import { useMusicMode, type MusicStyle } from './src/useMusicMode';
import { TrackSlider } from './src/components/Slider';
import { LightColumn } from './src/components/LightColumn';
import { ConfirmModal, NameModal } from './src/components/NameModal';
import { FavSheet } from './src/components/FavSheet';
import { AddBulbGuide } from './src/components/AddBulbGuide';
import { AboutSheet } from './src/components/AboutSheet';
import { UpdateSheet } from './src/components/UpdateSheet';
import { checkForUpdate, type UpdateInfo } from './src/update';
import WizUdp from './modules/wiz-udp/src';

type Tab = 'colour' | 'white' | 'scenes' | 'music' | 'sleep';
const TABS: { id: Tab; icon: LucideIcon; label: string }[] = [
  { id: 'colour', icon: Palette, label: 'Colour' },
  { id: 'white', icon: Lamp, label: 'White' },
  { id: 'scenes', icon: Sparkles, label: 'Scenes' },
  { id: 'music', icon: Music, label: 'Music' },
  { id: 'sleep', icon: Moon, label: 'Sleep' },
];
const PRESETS = ['#001400', '#003c00', '#00ff40', '#00e5ff', '#2962ff', '#8000ff', '#ff00aa', '#ff1744', '#ff6a00', '#ffd000', '#ffffff'];
const SCENE_ICONS: Record<number, LucideIcon> = {
  1: Waves, 2: Heart, 3: Sunset, 4: PartyPopper, 5: Flame, 6: Sofa, 7: Trees, 8: Palette, 9: Sunrise,
  10: BedDouble, 11: Lamp, 12: Sun, 13: Snowflake, 14: MoonStar, 15: Target, 16: Leaf, 17: Eye, 18: Tv,
  19: Sprout, 20: Flower2, 21: SunMedium, 22: Leaf, 23: Fish, 24: TreePalm, 25: GlassWater, 26: Disc3,
  27: Gift, 28: Ghost, 29: Flame, 30: Sparkles, 31: Activity, 32: Cog,
};
const WHITE_ICONS: LucideIcon[] = [Flame, Lamp, SunMedium, Sun];
const SLEEP_MINUTES = [15, 30, 45, 60];

const tap = () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

/** Approximate on-screen colour of a white temperature. */
function kelvinColor(k: number): string {
  const stops: [number, number[]][] = [
    [2200, [255, 169, 77]], [2700, [255, 200, 135]], [4000, [255, 232, 204]], [5000, [255, 244, 234]], [6500, [223, 233, 255]],
  ];
  for (let i = 1; i < stops.length; i++) {
    const [k1, c1] = stops[i];
    const [k0, c0] = stops[i - 1];
    if (k <= k1) {
      const t = Math.max(0, (k - k0) / (k1 - k0));
      return hex(...(c0.map((v, j) => v + (c1[j] - v) * t) as [number, number, number]));
    }
  }
  return '#dfe9ff';
}

/** Human name for an RGB colour, e.g. "Deep green", "Bright magenta". */
function colourName(r: number, g: number, b: number): string {
  const { h, s, v } = rgbToHsv(r, g, b);
  if (s < 0.12) return v > 0.85 ? 'White' : v < 0.2 ? 'Black' : 'Grey';
  const hues: [number, string][] = [
    [12, 'Red'], [35, 'Orange'], [52, 'Amber'], [68, 'Yellow'], [95, 'Lime'], [150, 'Green'], [172, 'Teal'],
    [195, 'Cyan'], [222, 'Sky blue'], [252, 'Blue'], [280, 'Violet'], [310, 'Purple'], [338, 'Magenta'], [352, 'Pink'], [361, 'Red'],
  ];
  const base = hues.find(([lim]) => h < lim)![1];
  const tone = v < 0.25 ? 'Deep ' : v < 0.55 ? 'Dark ' : s < 0.45 ? 'Soft ' : v > 0.9 && s > 0.85 ? 'Bright ' : '';
  return tone ? tone + base.toLowerCase() : base;
}

function describe(look: Look | null): string {
  if (!look) return '';
  if (look.kind === 'scene') return SCENES.find(s => s.id === look.sceneId)?.name ?? 'Scene';
  if (look.kind === 'temp') return `${WHITES.find(w => w.temp === look.temp)?.name ?? look.temp + ' K'} white`;
  return colourName(look.r, look.g, look.b);
}

function displayColor(look: Look | null): string {
  if (look?.kind === 'temp') return kelvinColor(look.temp);
  return lookColor(look);
}

function swatchColors(l: Look): [string, string] {
  if (l.kind === 'scene') return SCENES.find(s => s.id === l.sceneId)?.colors ?? ['#888888', '#444444'];
  const c = displayColor(l);
  return [c, c + '99'];
}

function sameLook(a: Look | null, b: Look | null) {
  if (!a || !b || a.kind !== b.kind) return false;
  if (a.kind === 'scene' && b.kind === 'scene') return a.sceneId === b.sceneId;
  if (a.kind === 'temp' && b.kind === 'temp') return a.temp === b.temp;
  if (a.kind === 'rgb' && b.kind === 'rgb') return a.r === b.r && a.g === b.g && a.b === b.b;
  return false;
}

export default function App() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <Main />
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Main() {
  const { height: winH, width: winW } = useWindowDimensions();
  const GAP = 10;
  const inner = winW - 40 - 2 - 2; // dock: 20px padding + 1px border each side, plus rounding slack
  const tile3 = Math.floor((inner - GAP * 2) / 3);
  const tile2 = Math.floor((inner - GAP) / 2);
  const insets = useSafeAreaInsets();

  const [bulbs, setBulbs] = useState<SavedBulb[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [reachable, setReachable] = useState(true);
  const [info, setInfo] = useState<{ rssi?: number; ping?: number; checked?: number; sys?: SystemConfig | null }>({});

  const [on, setOn] = useState(true);
  const [look, setLook] = useState<Look | null>(null);
  const [level, setLevel] = useState(50);
  const [pickerValue, setPickerValue] = useState('#00ff40');
  const [hsv, setHsv] = useState({ h: 140, s: 100, v: 100 }); // custom sliders: 0-360, 0-100, 0-100
  const [colourMode, setColourMode] = useState<'wheel' | 'sliders'>('wheel');
  const [kelvin, setKelvin] = useState(2700);

  const [favs, setFavs] = useState<Favourite[]>([]);
  const [tab, setTab] = useState<Tab>('colour');
  const [savingFav, setSavingFav] = useState(false);
  const [picker, setPicker] = useState(false);
  const [about, setAbout] = useState(false);
  const [update, setUpdate] = useState<UpdateInfo | null>(null);
  const [renaming, setRenaming] = useState<SavedBulb | null>(null);
  const [editingFav, setEditingFav] = useState<string | null>(null);
  const [addingBulb, setAddingBulb] = useState(false);
  const [renamingFav, setRenamingFav] = useState<Favourite | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; message?: string; label: string; safe?: boolean; run: () => void } | null>(null);

  const [style, setStyle] = useState<MusicStyle>('shift');
  const [sensitivity, setSensitivity] = useState(55);
  const [sleepEnd, setSleepEnd] = useState<number | null>(null);
  const [sleepTotal, setSleepTotal] = useState(1);
  const [customSleep, setCustomSleep] = useState(false);
  const [now, setNow] = useState(Date.now());

  const bulb = bulbs.find(b => b.mac === selected) ?? null;
  const ip = bulb?.ip ?? null;

  const music = useMusicMode({ ip, base: look, maxLevel: level, style, sensitivity: sensitivity / 100 });

  // ---------------------------------------------------------------- sending
  // Coalesces rapid updates (dragging) so the bulb gets at most one in-flight request.
  const touchingWheel = useRef(false); // only user drags on the wheel change the bulb
  const pending = useRef<Record<string, unknown> | null>(null);
  const inflight = useRef(false);
  const send = useCallback((params: Record<string, unknown>) => {
    if (!ip) return;
    pending.current = params;
    if (inflight.current) return;
    inflight.current = true;
    (async () => {
      while (pending.current) {
        const p = pending.current;
        pending.current = null;
        const ok = await setPilot(ip, p);
        setReachable(ok);
      }
      inflight.current = false;
    })();
  }, [ip]);

  const stopExtras = useCallback(() => {
    // Always cancel the native fade: it can still be running after the app was reopened and the timer state is gone.
    cancelSleepFade();
    if (sleepEnd) setSleepEnd(null);
    saveSleep(null);
  }, [sleepEnd]);

  const apply = useCallback((l: Look, lv = level) => {
    if (music.active) music.stop();
    stopExtras();
    setLook(l); setOn(true); setLevel(lv);
    if (l.kind === 'rgb') setPickerValue(hex(l.r, l.g, l.b));
    send(lookParams(l, lv));
  }, [level, music, send, stopExtras]);

  // ------------------------------------------------------------- bulb state
  const syncFrom = (p: Pilot) => {
    setOn(p.state);
    setInfo(i => ({ ...i, rssi: p.rssi, checked: Date.now() }));
    const l = pilotToLook(p);
    if (l) { setLook(l); if (l.kind === 'rgb') setPickerValue(hex(l.r, l.g, l.b)); }
    if (p.dimming) setLevel(p.dimming);
  };

  const scan = useCallback(async (current: SavedBulb[]) => {
    setScanning(true);
    try {
      const found = await discover();
      const next = current.map(b => ({ ...b }));
      for (const f of found) {
        const existing = next.find(b => b.mac === f.mac);
        if (existing) existing.ip = f.ip;
        else next.push({ mac: f.mac, ip: f.ip, name: `Bulb ${next.length + 1}` });
      }
      setBulbs(next);
      saveBulbs(next);
      return { next, found };
    } finally {
      setScanning(false);
    }
  }, []);

  const refresh = useCallback(async (b: SavedBulb | null, all: SavedBulb[]) => {
    if (!b) return;
    const t0 = Date.now();
    let p = await getPilot(b.ip);
    const ping = p ? Date.now() - t0 : undefined;
    let ip = b.ip;
    if (!p) {
      // IP may have changed (DHCP) or we're on another network: rediscover by MAC.
      const { found } = await scan(all);
      const f = found.find(x => x.mac === b.mac);
      p = f?.pilot ?? null;
      if (f) ip = f.ip;
    }
    setReachable(!!p);
    if (p) {
      syncFrom(p);
      const sys = await getSystemConfig(ip);
      setInfo(i => ({ ...i, ping: ping ?? i.ping, sys: sys ?? i.sys }));
    }
  }, [scan]);

  // Quietly ask GitHub for a newer release each time the app opens; stay silent if it fails.
  useEffect(() => { checkForUpdate().then(u => u && setUpdate(u)).catch(() => {}); }, []);

  useEffect(() => {
    (async () => {
      const [saved, sel, f] = await Promise.all([loadBulbs(), loadSelected(), loadFavs()]);
      setFavs(f);
      const sl = await loadSleep();
      if (sl && sl.end > Date.now()) { setSleepTotal(sl.total); setSleepEnd(sl.end); } else if (sl) saveSleep(null);
      let list = saved;
      if (!list.length) list = (await scan([])).next;
      setBulbs(list);
      const pick = list.find(b => b.mac === sel) ?? list[0] ?? null;
      if (pick) { setSelected(pick.mac); saveSelected(pick.mac); await refresh(pick, list); }
      setReady(true);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the home-screen widget in step with the app (address, power, first 3 favourites).
  useEffect(() => {
    if (!ready || !bulb) return;
    try {
      WizUdp.widgetSync(JSON.stringify({
        ip: bulb.ip, mac: bulb.mac, name: bulb.name,
        on: on && reachable, color: displayColor(look), label: describe(look),
        favs: favs.slice(0, 3).map(f => ({ name: f.name, color: lookColor(f.look), params: lookParams(f.look, f.level) })),
      }));
    } catch {}
  }, [ready, bulb, favs, on, reachable, look]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', s => {
      if (s === 'active' && !music.active) refresh(bulb, bulbs);
    });
    return () => sub.remove();
  }, [bulb, bulbs, music.active, refresh]);

  useEffect(() => {
    if (!sleepEnd) return;
    const id = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= sleepEnd) { setSleepEnd(null); setOn(false); saveSleep(null); }
    }, 1000);
    return () => clearInterval(id);
  }, [sleepEnd]);

  // Keep the custom sliders and the temperature slider in step with the current look.
  useEffect(() => {
    if (look?.kind === 'temp') { setKelvin(look.temp); return; }
    if (!look || look.kind !== 'rgb') return;
    const cur = hsvToRgb(hsv.h, hsv.s / 100, hsv.v / 100);
    if (cur.r === look.r && cur.g === look.g && cur.b === look.b) return;
    const n = rgbToHsv(look.r, look.g, look.b);
    setHsv(prev => ({
      h: n.s === 0 || n.v === 0 ? prev.h : Math.round(n.h), // keep hue when it's undefined (grey/black)
      s: Math.round(n.s * 100),
      v: Math.round(n.v * 100),
    }));
  }, [look]); // eslint-disable-line react-hooks/exhaustive-deps

  // ---------------------------------------------------------------- actions
  const togglePower = () => {
    tap();
    if (music.active) music.stop();
    stopExtras();
    const next = !on;
    setOn(next);
    send(next && look ? lookParams(look, level) : { state: next });
  };

  const onLevel = (v: number) => {
    setLevel(v);
    if (music.active) return; // in music mode it's the peak level
    stopExtras();
    setOn(true);
    send(look ? lookParams(look, v) : { dimming: Math.max(10, v) });
  };

  const onWheel = (h: string) => {
    const l: Look = { kind: 'rgb', ...parseHex(h) };
    setLook(l);
    if (music.active) return; // "pulse my colour" picks it up live
    stopExtras();
    setOn(true);
    send(lookParams(l, level));
  };

  const onCustom = (next: { h: number; s: number; v: number }) => {
    setHsv(next);
    const c = hsvToRgb(next.h, next.s / 100, next.v / 100);
    if (c.r + c.g + c.b === 0) c.g = 1; // all-zero RGB is rejected by the bulb
    const h = hex(c.r, c.g, c.b);
    setPickerValue(h);
    onWheel(h);
  };

  const onKelvin = (k: number) => {
    const t = Math.round(k / 50) * 50;
    setKelvin(t);
    apply({ kind: 'temp', temp: t }, Math.max(10, level));
  };

  const selectBulb = async (b: SavedBulb) => {
    if (music.active) await music.stop();
    setSelected(b.mac); saveSelected(b.mac); setPicker(false);
    refresh(b, bulbs);
  };

  const renameBulb = (name: string) => {
    if (!renaming) return;
    const next = bulbs.map(b => (b.mac === renaming.mac ? { ...b, name } : b));
    setBulbs(next); saveBulbs(next); setRenaming(null);
  };

  const forgetBulb = (b: SavedBulb) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setConfirm({ title: `Forget "${b.name}"?`, message: 'It will reappear next time you scan.', label: 'Forget', run: () => {
      const next = bulbs.filter(x => x.mac !== b.mac);
      setBulbs(next); saveBulbs(next);
      if (selected === b.mac && next[0]) selectBulb(next[0]);
    } });
  };

  /** Android drops a Modal that opens while another is still closing, so wait for it. */
  const afterModal = (fn: () => void) => setTimeout(fn, 350);

  /** Scan for bulbs; returns how many new ones were added. */
  const scanForNew = async () => {
    const before = new Set(bulbs.map(b => b.mac));
    const { next } = await scan(bulbs);
    const added = next.filter(b => !before.has(b.mac));
    if (!selected && next[0]) { setSelected(next[0].mac); saveSelected(next[0].mac); refresh(next[0], next); }
    return added.length;
  };

  const pinWidget = () => {
    tap();
    setPicker(false);
    let ok = false;
    try { ok = WizUdp.widgetPin(); } catch {}
    if (!ok) afterModal(() => setConfirm({ title: 'Add the widget', message: 'Long-press an empty spot on your home screen, tap Widgets, then find Glow.', label: 'OK', safe: true, run: () => {} }));
  };

  const addFav = (name: string) => {
    if (!look) return;
    const next = [...favs, { id: String(Date.now()), name, look, level }];
    setFavs(next); saveFavs(next); setSavingFav(false);
  };

  const updateFavs = (next: Favourite[]) => { setFavs(next); saveFavs(next); };

  const moveFav = (id: string, dir: -1 | 1) => {
    const i = favs.findIndex(x => x.id === id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= favs.length) return;
    tap();
    const next = [...favs];
    [next[i], next[j]] = [next[j], next[i]];
    updateFavs(next);
  };

  const renameFav = (name: string) => {
    if (!renamingFav) return;
    updateFavs(favs.map(x => (x.id === renamingFav.id ? { ...x, name } : x)));
    setRenamingFav(null);
  };

  const deleteFav = (f: Favourite) => {
    setConfirm({ title: `Delete "${f.name}"?`, message: 'This removes it from your favourites.', label: 'Delete', run: () => {
      const next = favs.filter(x => x.id !== f.id);
      setFavs(next); saveFavs(next);
    } });
  };

  const startSleep = async (minutes: number) => {
    if (!ip) return;
    tap();
    if (music.active) await music.stop();
    const lv = Math.max(10, level);
    const from = { mac: '', state: true, dimming: lv, ...(look ? lookParams(look, lv) : {}) } as Pilot;
    await startSleepFade(ip, from, minutes);
    const total = minutes * 60_000 + 10_000;
    const end = Date.now() + total;
    setSleepTotal(total);
    setSleepEnd(end);
    saveSleep({ end, total, mac: selected ?? '' });
  };
  const startCustomSleep = (text: string) => {
    setCustomSleep(false);
    const m = parseInt(text, 10);
    if (m >= 1 && m <= 600) startSleep(m);
  };

  const toggleMusic = async () => {
    tap();
    if (music.active) {
      await music.stop();
      if (look) send(lookParams(look, level));
    } else {
      stopExtras();
      setOn(true);
      await music.start();
    }
  };

  // ------------------------------------------------------------------- view
  const color = displayColor(look);
  const lit = on && reachable;

  if (!ready) {
    return (
      <View style={[styles.fill, styles.center]}>
        <StatusBar style="light" />
        <ActivityIndicator color="#fff" size="large" />
        <Text style={[styles.muted, { marginTop: 12 }]}>Looking for your bulb…</Text>
      </View>
    );
  }

  if (!bulbs.length) {
    return (
      <SafeAreaView style={[styles.fill, styles.center, { padding: 32 }]}>
        <StatusBar style="light" />
        <View style={styles.emptyIcon}><Lightbulb size={56} color="#c9c9d1" strokeWidth={1.4} /></View>
        <Text style={styles.h1}>No bulb found</Text>
        <Text style={[styles.muted, { textAlign: 'center', marginTop: 8 }]}>
          Make sure your phone is on the same Wi-Fi as the bulb, and that the bulb has been set up once in the WiZ app.
        </Text>
        <Pressable style={styles.primaryBtn} onPress={async () => {
          const { next } = await scan([]);
          if (next[0]) { setSelected(next[0].mac); saveSelected(next[0].mac); refresh(next[0], next); }
        }}>
          {scanning ? <ActivityIndicator color="#000" /> : <Text style={styles.primaryBtnText}>Search again</Text>}
        </Pressable>
        <Pressable hitSlop={10} style={{ marginTop: 18 }} onPress={() => setAddingBulb(true)}>
          <Text style={styles.link}>Setting up a brand-new bulb?</Text>
        </Pressable>
        <AddBulbGuide visible={addingBulb} bottomInset={insets.bottom} onClose={() => setAddingBulb(false)} onScan={scanForNew} />
      </SafeAreaView>
    );
  }

  const sleepLeft = sleepEnd ? Math.max(0, Math.round((sleepEnd - now) / 1000)) : 0;
  // The brightness column has a fixed size; the dock sizes itself to the current tab
  // and only scrolls when a tab (Scenes) is taller than the space left.
  const columnH = Math.round(Math.max(170, Math.min(320, winH * 0.27)));
  const layoutAnim = LinearTransition.duration(220);
  const sig = signalQuality(info.rssi);
  const statusText = !reachable ? 'Not reachable' : music.active ? 'Listening to music' : sleepEnd ? 'Sleep timer on' : on ? describe(look) : 'Off';
  const LevelIcon = level < 10 ? MoonStar : level < 50 ? SunDim : Sun;

  return (
    <View style={styles.fill}>
      <StatusBar style="light" />
      <LinearGradient
        colors={[lit ? color + '4d' : '#16161b', '#0b0b0f']}
        locations={[0, 0.7]}
        style={StyleSheet.absoluteFill}
      />
      <SafeAreaView style={{ flex: 1 }} edges={['top']}>
        {/* Top bar */}
        <View style={styles.topBar}>
          <Pressable style={{ flex: 1 }} onPress={() => { tap(); setPicker(true); }} hitSlop={8}>
            <View style={styles.row}>
              <Text style={styles.bulbTitle} numberOfLines={1}>{bulb?.name ?? 'Bulb'}</Text>
              <ChevronRight size={20} color="rgba(255,255,255,0.5)" />
            </View>
            <View style={[styles.row, { marginTop: 3, gap: 6 }]}>
              {reachable ? <Wifi size={13} color={sig.bars >= 3 ? '#3ddc84' : '#ffca28'} /> : <WifiOff size={13} color="#ff5252" />}
              <Text style={styles.statusText} numberOfLines={1}>{statusText}</Text>
            </View>
          </Pressable>
          <Pressable onPress={togglePower} style={[styles.power, lit && { backgroundColor: color, borderColor: color, shadowColor: color }]}>
            <Power size={24} color={lit ? '#000' : '#fff'} strokeWidth={2.6} />
          </Pressable>
        </View>

        {/* Hero: brightness column */}
        <Animated.View layout={layoutAnim} style={[styles.hero, { minHeight: columnH + 16 }]}>
            <LightColumn
              value={level}
              onChange={onLevel}
              color={color}
              on={lit}
              height={columnH}
              caption={music.active ? 'peak' : 'brightness'}
              icon={<LevelIcon size={24} color={lit ? 'rgba(0,0,0,0.6)' : '#fff'} strokeWidth={2.4} />}
              pulse={music.active ? music.level : undefined}
              beat={music.active ? music.beat : 0}
            />
        </Animated.View>

        {/* Favourites */}
        <Animated.ScrollView layout={layoutAnim} horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, flexShrink: 0 }}
          contentContainerStyle={styles.favRow}>
          {favs.map(f => {
            const sel = sameLook(f.look, look) && f.level === level;
            return (
              <Pressable key={f.id} style={styles.fav} onPress={() => { tap(); apply(f.look, f.level); }} onLongPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {}); setEditingFav(f.id); }}>
                <View style={[styles.favRing, sel && { borderColor: '#fff' }]}>
                  <LinearGradient colors={swatchColors(f.look)} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.favSwatch} />
                </View>
                <Text style={styles.favText} numberOfLines={1}>{f.name}</Text>
              </Pressable>
            );
          })}
          <Pressable style={styles.fav} onPress={() => { tap(); setSavingFav(true); }}>
            <View style={[styles.favRing, styles.favAdd]}><Plus size={22} color="#fff" /></View>
            <Text style={styles.favText}>Save</Text>
          </Pressable>
        </Animated.ScrollView>

        {/* Control dock */}
        <Animated.View layout={layoutAnim} style={styles.dock}>
          <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} contentContainerStyle={{ padding: 20, paddingBottom: 16 }} showsVerticalScrollIndicator={false}>
            <Animated.View key={tab} entering={FadeIn.duration(180)}>
              {tab === 'colour' && (
                <View>
                  <Segment
                    value={colourMode}
                    onChange={setColourMode}
                    options={[['wheel', 'Wheel'], ['sliders', 'Sliders']]}
                  />
                  {colourMode === 'wheel' ? (
                    <View
                      style={{ marginTop: 16 }}
                      onTouchStart={() => { touchingWheel.current = true; }}
                      onTouchEnd={() => { touchingWheel.current = false; }}
                      onTouchCancel={() => { touchingWheel.current = false; }}
                    >
                      <ColorPicker value={pickerValue} style={{ alignSelf: 'center', width: Math.min(180, winW - 140) }}
                        onChangeJS={c => { if (touchingWheel.current) onWheel(c.hex); }}
                        onCompleteJS={c => { if (touchingWheel.current) onWheel(c.hex); touchingWheel.current = false; }}>
                        <Panel3 centerChannel="saturation" thumbSize={32} />
                      </ColorPicker>
                    </View>
                  ) : (
                    <View style={{ marginTop: 6 }}>
                      {(() => {
                        const pure = hex(...(Object.values(hsvToRgb(hsv.h, 1, 1)) as [number, number, number]));
                        const sat = hex(...(Object.values(hsvToRgb(hsv.h, hsv.s / 100, 1)) as [number, number, number]));
                        const full = hex(...(Object.values(hsvToRgb(hsv.h, hsv.s / 100, hsv.v / 100)) as [number, number, number]));
                        return (
                          <>
                            <TrackSlider label="Hue" readout={`${hsv.h}°`} min={0} max={360} value={hsv.h} thumbColor={pure}
                              colors={['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ff0000']}
                              onChange={h => onCustom({ ...hsv, h })} />
                            <TrackSlider label="Saturation" readout={`${hsv.s}%`} value={hsv.s} thumbColor={sat}
                              colors={['#ffffff', pure]} onChange={v => onCustom({ ...hsv, s: v })} />
                            <TrackSlider label="Depth" readout={`${hsv.v}%`} value={hsv.v} thumbColor={full}
                              colors={['#000000', sat]} onChange={v => onCustom({ ...hsv, v })} />
                          </>
                        );
                      })()}
                    </View>
                  )}
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetRow}>
                    {PRESETS.map(p => {
                      const l: Look = { kind: 'rgb', ...parseHex(p) };
                      const sel = sameLook(l, look);
                      return (
                        <Pressable key={p} onPress={() => { tap(); apply(l); }} style={[styles.presetRing, sel && { borderColor: '#fff' }]}>
                          <View style={[styles.preset, { backgroundColor: lookColor(l) }]} />
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                </View>
              )}

              {tab === 'white' && (
                <View>
                  <View style={[styles.row, { gap: 10 }]}>
                    <Thermometer size={18} color="#ccc" />
                    <Text style={styles.panelTitle}>Colour temperature</Text>
                  </View>
                  <TrackSlider label="Warm" readout={`${kelvin} K · Cool`} min={2200} max={6500} value={kelvin}
                    thumbColor={kelvinColor(kelvin)}
                    colors={['#ffa94d', '#ffc887', '#ffe8cc', '#fff4ea', '#dfe9ff']}
                    onChange={onKelvin} />
                  <View style={[styles.grid, { marginTop: 18 }]}>
                    {WHITES.map((w, i) => {
                      const sel = look?.kind === 'temp' && look.temp === w.temp;
                      const Icon = WHITE_ICONS[i] ?? Sun;
                      return (
                        <Pressable key={w.temp} style={[styles.tileRing, { width: tile2 }, sel && styles.tileRingSel]} onPress={() => { tap(); apply({ kind: 'temp', temp: w.temp }, Math.max(10, level)); }}>
                          <LinearGradient colors={[w.color, w.color + '66']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.whiteTile}>
                            <Icon size={22} color="#3d2c12" strokeWidth={2.2} />
                            <View>
                              <Text style={styles.whiteName}>{w.name}</Text>
                              <Text style={styles.whiteK}>{w.temp} K</Text>
                            </View>
                          </LinearGradient>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}

              {tab === 'scenes' && (
                <View style={styles.grid}>
                  {SCENES.map(s => {
                    const sel = look?.kind === 'scene' && look.sceneId === s.id;
                    const Icon = SCENE_ICONS[s.id] ?? Sparkles;
                    return (
                      <Pressable key={s.id} style={[styles.tileRing, { width: tile3 }, sel && styles.tileRingSel]} onPress={() => { tap(); apply({ kind: 'scene', sceneId: s.id }, Math.max(10, level)); }}>
                        <LinearGradient colors={s.colors} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.scene}>
                          <View style={styles.sceneIcon}><Icon size={18} color="#fff" strokeWidth={2.2} /></View>
                          {sel && <View style={styles.sceneCheck}><Check size={14} color="#000" strokeWidth={3} /></View>}
                          <Text style={styles.sceneText} numberOfLines={1}>{s.name}</Text>
                        </LinearGradient>
                      </Pressable>
                    );
                  })}
                </View>
              )}

              {tab === 'music' && (
                <View style={{ alignItems: 'center' }}>
                  <MicButton active={music.active} level={music.level} color={color} onPress={toggleMusic} />
                  <Text style={[styles.panelTitle, { marginTop: 4 }]}>{music.active ? 'Listening…' : 'Tap to start'}</Text>
                  <Text style={[styles.muted, { textAlign: 'center' }]}>
                    {music.active ? 'Keep the app open and the phone near the speaker' : 'The light reacts to sound from your mic'}
                  </Text>
                  {music.error && <Text style={styles.error}>{music.error}</Text>}
                  <View style={{ alignSelf: 'stretch', marginTop: 14 }}>
                    <Segment
                      value={style}
                      onChange={setStyle}
                      options={[['shift', 'Pulse + colour', Rainbow], ['pulse', 'Pulse my colour', Droplet]]}
                    />
                    <TrackSlider label="Sensitivity" readout={`${sensitivity}%`} value={sensitivity} thumbColor="#b388ff"
                      colors={['#2a2340', '#7c4dff', '#b388ff']} onChange={setSensitivity} />
                  </View>
                </View>
              )}

              {tab === 'sleep' && (
                <View style={{ alignItems: 'center' }}>
                  {sleepEnd ? (
                    <>
                      <Ring size={190} progress={1 - (sleepEnd - now) / sleepTotal} color="#8c9eff">
                        <Text style={styles.countdown}>{Math.floor(sleepLeft / 60)}:{String(sleepLeft % 60).padStart(2, '0')}</Text>
                        <Text style={styles.muted}>until lights out</Text>
                      </Ring>
                      <Pressable style={[styles.secondaryBtn, { marginTop: 18 }]} onPress={() => { tap(); stopExtras(); }}>
                        <Text style={styles.secondaryBtnText}>Cancel timer</Text>
                      </Pressable>
                    </>
                  ) : (
                    <>
                      <View style={styles.sleepIcon}><BedDouble size={30} color="#c5cae9" /></View>
                      <Text style={[styles.panelTitle, { marginTop: 12 }]}>Fall asleep gently</Text>
                      <Text style={[styles.muted, { textAlign: 'center', marginBottom: 18 }]}>
                        Slowly fades to dark, then switches off. Touching any control cancels it.
                      </Text>
                      <View style={[styles.row, { gap: 10, alignSelf: 'stretch' }]}>
                        {SLEEP_MINUTES.map(m => (
                          <Pressable key={m} onPress={() => startSleep(m)} style={styles.sleepChip}>
                            <Text style={styles.sleepNum}>{m}</Text>
                            <Text style={styles.sleepUnit}>min</Text>
                          </Pressable>
                        ))}
                      </View>
                      <Pressable onPress={() => { tap(); setCustomSleep(true); }} accessibilityLabel="Custom sleep time"
                        style={[styles.sleepChip, { flex: 0, alignSelf: 'stretch', height: 52, marginTop: 10, flexDirection: 'row', gap: 8 }]}>
                        <Text style={styles.sleepUnit}>Custom time</Text>
                      </Pressable>
                    </>
                  )}
                </View>
              )}
            </Animated.View>
          </ScrollView>

          {/* Mode bar */}
          <View style={[styles.nav, { paddingBottom: Math.max(10, insets.bottom) }]}>
            {TABS.map(t => {
              const active = tab === t.id;
              const badge = (t.id === 'music' && music.active) || (t.id === 'sleep' && !!sleepEnd);
              return (
                <Pressable key={t.id} onPress={() => { tap(); setTab(t.id); }} style={styles.navItem}>
                  <View style={styles.navPill}>
                    {active && <Animated.View entering={FadeIn.duration(160)} style={styles.navPillOn} />}
                    <t.icon size={22} color={active ? '#fff' : '#7d7d88'} strokeWidth={active ? 2.4 : 2} />
                    {badge && <View style={[styles.badge, { backgroundColor: color }]} />}
                  </View>
                  <Text style={[styles.navText, active && { color: '#fff' }]}>{t.label}</Text>
                </Pressable>
              );
            })}
          </View>
        </Animated.View>
      </SafeAreaView>

      {/* Bulb details & picker */}
      <Modal visible={picker} transparent animationType="slide" onRequestClose={() => setPicker(false)}>
        <Pressable style={styles.sheetBackdrop} onPress={() => setPicker(false)} />
        <View style={[styles.sheet, { paddingBottom: 24 + insets.bottom }]}>
          <View style={styles.grabber} />
          {bulb && (
            <View style={styles.infoCard}>
              <View style={[styles.row, { gap: 10, marginBottom: 6 }]}>
                <View style={[styles.dot, { backgroundColor: reachable ? '#3ddc84' : '#ff5252' }]} />
                <Text style={styles.bulbName}>{reachable ? 'Connected' : 'Not reachable'}</Text>
                <View style={{ flex: 1 }} />
                <Pressable hitSlop={10} style={styles.row} onPress={() => { tap(); refresh(bulb, bulbs); }}>
                  <RefreshCw size={14} color="#82b1ff" />
                  <Text style={[styles.link, { marginLeft: 6 }]}>Refresh</Text>
                </Pressable>
              </View>
              {([
                ['Type', describeModel(info.sys?.moduleName)],
                ['IP address', bulb.ip],
                ['MAC', bulb.mac.toUpperCase().match(/.{2}/g)?.join(':') ?? bulb.mac],
                ['Wi-Fi signal', info.rssi !== undefined ? `${sig.label} (${info.rssi} dBm)` : '—'],
                ['Response time', info.ping !== undefined ? `${info.ping} ms` : '—'],
                ['Firmware', info.sys?.fwVersion ?? '—'],
                ['Module', info.sys?.moduleName ?? '—'],
                ['State', !reachable ? '—' : on ? `On · ${describe(look)} · ${level}%` : 'Off'],
                ['Last checked', info.checked ? new Date(info.checked).toLocaleTimeString() : '—'],
              ] as const).map(([k, v]) => (
                <View key={k} style={styles.infoRow}>
                  <Text style={styles.infoKey}>{k}</Text>
                  <Text style={styles.infoVal} numberOfLines={1}>{v}</Text>
                </View>
              ))}
            </View>
          )}
          <Text style={[styles.panelTitle, { marginTop: 18 }]}>Your bulbs</Text>
          {bulbs.map(b => (
            <Pressable key={b.mac} style={[styles.bulbRow, b.mac === selected && styles.bulbRowSel]}
              onPress={() => selectBulb(b)} onLongPress={() => forgetBulb(b)}>
              <Lightbulb size={22} color={b.mac === selected ? '#ffd54f' : '#8b8b95'} />
              <View style={{ flex: 1 }}>
                <Text style={styles.bulbName}>{b.name}</Text>
                <Text style={styles.muted}>{b.ip}</Text>
              </View>
              <Pressable hitSlop={10} onPress={() => setRenaming(b)}><Text style={styles.link}>Rename</Text></Pressable>
            </Pressable>
          ))}
          <Pressable style={[styles.primaryBtn, { alignSelf: 'stretch' }]} onPress={() => scan(bulbs)}>
            {scanning ? <ActivityIndicator color="#000" /> : <Text style={styles.primaryBtnText}>Scan for bulbs</Text>}
          </Pressable>
          <View style={[styles.row, { gap: 10, marginTop: 10 }]}>
            <Pressable style={styles.sheetBtn} onPress={() => { tap(); setPicker(false); afterModal(() => setAddingBulb(true)); }}>
              <Plus size={18} color="#fff" />
              <Text style={styles.sheetBtnText}>New bulb</Text>
            </Pressable>
            <Pressable style={styles.sheetBtn} onPress={pinWidget}>
              <LayoutGrid size={18} color="#fff" />
              <Text style={styles.sheetBtnText}>Add widget</Text>
            </Pressable>
          </View>
          <View style={[styles.row, { marginTop: 10 }]}>
            <Pressable style={styles.sheetBtn} onPress={() => { tap(); setPicker(false); afterModal(() => setAbout(true)); }}
              accessibilityRole="button" accessibilityLabel="About Glow">
              <Info size={18} color="#fff" />
              <Text style={styles.sheetBtnText}>About Glow</Text>
            </Pressable>
          </View>
          <Text style={[styles.hint, { textAlign: 'center', marginTop: 10 }]}>Long-press a bulb to forget it</Text>
        </View>
      </Modal>

      <AboutSheet visible={about} onClose={() => setAbout(false)} onUpdate={u => afterModal(() => setUpdate(u))} />
      <UpdateSheet info={update} onLater={() => setUpdate(null)} />
      <NameModal visible={customSleep} title="Sleep after how many minutes?" initial="" placeholder="Minutes (1 to 600)" numeric confirmLabel="Start" onCancel={() => setCustomSleep(false)} onSubmit={startCustomSleep} />
      <NameModal visible={savingFav} title="Save as favourite" initial={describe(look)} onCancel={() => setSavingFav(false)} onSubmit={addFav} />
      <ConfirmModal visible={!!confirm} title={confirm?.title ?? ''} message={confirm?.message} confirmLabel={confirm?.label ?? 'OK'} destructive={!confirm?.safe}
        onCancel={() => setConfirm(null)} onConfirm={() => { confirm?.run(); setConfirm(null); }} />
      <NameModal visible={!!renaming} title="Rename bulb" initial={renaming?.name} onCancel={() => setRenaming(null)} onSubmit={renameBulb} />
      <AddBulbGuide visible={addingBulb} bottomInset={insets.bottom} onClose={() => setAddingBulb(false)} onScan={scanForNew} />
      <NameModal visible={!!renamingFav} title="Rename favourite" initial={renamingFav?.name} onCancel={() => setRenamingFav(null)} onSubmit={renameFav} />
      {(() => {
        const i = favs.findIndex(x => x.id === editingFav);
        const f = favs[i];
        return (
          <FavSheet
            visible={!!f}
            name={f?.name ?? ''}
            colors={f ? swatchColors(f.look) : ['#000', '#000']}
            index={Math.max(0, i)}
            count={favs.length}
            bottomInset={insets.bottom}
            onClose={() => setEditingFav(null)}
            onRename={() => { setEditingFav(null); if (f) afterModal(() => setRenamingFav(f)); }}
            onMove={dir => f && moveFav(f.id, dir)}
            onDelete={() => { setEditingFav(null); if (f) afterModal(() => deleteFav(f)); }}
          />
        );
      })()}
    </View>
  );
}

/** Pill segmented control. */
function Segment<T extends string>({ value, onChange, options }: {
  value: T; onChange: (v: T) => void; options: readonly (readonly [T, string, LucideIcon?])[];
}) {
  return (
    <View style={styles.segment}>
      {options.map(([id, label, Icon]) => {
        const active = id === value;
        return (
          <Pressable key={id} onPress={() => { tap(); onChange(id); }} style={[styles.segBtn, active && styles.segActive]}>
            {Icon && <Icon size={15} color={active ? '#000' : '#ccc'} strokeWidth={2.4} />}
            <Text style={[styles.segText, active && { color: '#000' }]}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Round mic button with a ring that swells with the sound level. */
function MicButton({ active, level, color, onPress }: { active: boolean; level: number; color: string; onPress: () => void }) {
  const ring = useAnimatedStyle(() => ({
    transform: [{ scale: withTiming(active ? 1 + level * 0.45 : 1, { duration: 90 }) }],
    opacity: withTiming(active ? 0.35 + level * 0.5 : 0, { duration: 120 }),
  }), [active, level]);
  return (
    <View style={styles.micWrap}>
      <Animated.View style={[styles.micRing, { backgroundColor: color }, ring]} />
      <Pressable onPress={onPress} style={[styles.micBtn, active && { backgroundColor: '#ff5252' }]}>
        <Mic size={34} color={active ? '#fff' : '#000'} strokeWidth={2.2} />
      </Pressable>
    </View>
  );
}

/** Circular progress ring with content in the middle. */
function Ring({ size, progress, color, children }: { size: number; progress: number; color: string; children: React.ReactNode }) {
  const stroke = 10;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(1, progress));
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={StyleSheet.absoluteFill}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.08)" strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={color} strokeWidth={stroke} fill="none"
          strokeDasharray={`${c} ${c}`} strokeDashoffset={c * p} strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </Svg>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: '#0b0b0f' },
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center' },
  topBar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 22, paddingTop: 10, gap: 12 },
  bulbTitle: { color: '#fff', fontSize: 26, fontWeight: '800', letterSpacing: -0.5, maxWidth: '85%' },
  statusText: { color: 'rgba(255,255,255,0.62)', fontSize: 13, fontWeight: '600' },
  power: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center',
           backgroundColor: 'rgba(255,255,255,0.08)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)',
           shadowOpacity: 0.8, shadowRadius: 16, elevation: 8 },
  hero: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  favRow: { paddingHorizontal: 18, gap: 6, paddingBottom: 12 },
  fav: { width: 70, alignItems: 'center', gap: 6 },
  favRing: { width: 58, height: 58, borderRadius: 29, borderWidth: 2, borderColor: 'transparent',
             alignItems: 'center', justifyContent: 'center' },
  favSwatch: { width: 48, height: 48, borderRadius: 24 },
  favAdd: { borderStyle: 'dashed', borderColor: 'rgba(255,255,255,0.3)' },
  favText: { color: 'rgba(255,255,255,0.75)', fontSize: 11, fontWeight: '600' },
  dock: { flexShrink: 1, backgroundColor: '#131317', borderTopLeftRadius: 32, borderTopRightRadius: 32,
          borderWidth: 1, borderBottomWidth: 0, borderColor: 'rgba(255,255,255,0.07)', overflow: 'hidden' },
  nav: { flexDirection: 'row', paddingTop: 8, paddingHorizontal: 8, borderTopWidth: StyleSheet.hairlineWidth,
         borderTopColor: 'rgba(255,255,255,0.08)', backgroundColor: '#101013' },
  navItem: { flex: 1, alignItems: 'center', gap: 4 },
  navPill: { width: 64, height: 32, alignItems: 'center', justifyContent: 'center' },
  navPillOn: { position: 'absolute', top: 0, left: 0, width: 64, height: 32, borderRadius: 16,
               backgroundColor: 'rgba(255,255,255,0.15)' },
  navText: { color: '#7d7d88', fontSize: 11, fontWeight: '700' },
  badge: { position: 'absolute', top: 3, right: 16, width: 8, height: 8, borderRadius: 4 },
  panelTitle: { color: '#fff', fontSize: 17, fontWeight: '700' },
  segment: { flexDirection: 'row', backgroundColor: 'rgba(255,255,255,0.06)', borderRadius: 16, padding: 4, gap: 4 },
  segBtn: { flex: 1, flexDirection: 'row', gap: 6, paddingVertical: 10, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  segActive: { backgroundColor: '#fff' },
  segText: { color: '#ccc', fontWeight: '700', fontSize: 13 },
  presetRow: { gap: 4, paddingTop: 18 },
  presetRing: { width: 46, height: 46, borderRadius: 23, borderWidth: 2, borderColor: 'transparent', alignItems: 'center', justifyContent: 'center' },
  preset: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tileRing: { padding: 3, borderRadius: 24, borderWidth: 2, borderColor: 'transparent' },
  tileRingSel: { borderColor: '#fff' },
  whiteTile: { height: 74, borderRadius: 19, padding: 12, flexDirection: 'row', alignItems: 'center', gap: 12 },
  whiteName: { color: '#1a1206', fontSize: 16, fontWeight: '800' },
  whiteK: { color: '#5a4425', fontSize: 12, fontWeight: '600' },
  scene: { height: 84, borderRadius: 19, padding: 10, justifyContent: 'space-between' },
  sceneIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.22)', alignItems: 'center', justifyContent: 'center' },
  sceneCheck: { position: 'absolute', top: 10, right: 10, width: 22, height: 22, borderRadius: 11, backgroundColor: '#fff',
                alignItems: 'center', justifyContent: 'center' },
  sceneText: { color: '#fff', fontWeight: '800', fontSize: 13, textShadowColor: 'rgba(0,0,0,0.45)', textShadowRadius: 4 },
  micWrap: { width: 116, height: 116, alignItems: 'center', justifyContent: 'center' },
  micRing: { position: 'absolute', width: 96, height: 96, borderRadius: 48 },
  micBtn: { width: 88, height: 88, borderRadius: 44, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center',
            elevation: 6 },
  error: { color: '#ff8a80', marginTop: 10, textAlign: 'center', fontSize: 13 },
  countdown: { color: '#fff', fontSize: 46, fontWeight: '300', fontVariant: ['tabular-nums'] },
  sleepIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(140,158,255,0.14)', alignItems: 'center', justifyContent: 'center' },
  sleepChip: { flex: 1, height: 84, borderRadius: 22, backgroundColor: 'rgba(140,158,255,0.12)', alignItems: 'center',
               justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(140,158,255,0.28)' },
  sleepNum: { color: '#fff', fontSize: 26, fontWeight: '800' },
  sleepUnit: { color: '#9fa8da', fontSize: 12, fontWeight: '600' },
  emptyIcon: { width: 110, height: 110, borderRadius: 55, backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center', justifyContent: 'center' },
  muted: { color: '#8b8b95', fontSize: 13, marginTop: 4, lineHeight: 18 },
  hint: { color: '#5f5f68', fontSize: 12 },
  h1: { color: '#fff', fontSize: 22, fontWeight: '800', marginTop: 16, marginBottom: 6 },
  primaryBtn: { backgroundColor: '#fff', borderRadius: 18, paddingVertical: 15, paddingHorizontal: 28, alignItems: 'center', marginTop: 20 },
  primaryBtnText: { color: '#000', fontWeight: '800', fontSize: 16 },
  secondaryBtn: { alignSelf: 'stretch', backgroundColor: 'rgba(255,255,255,0.09)', borderRadius: 18, paddingVertical: 15, alignItems: 'center' },
  secondaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)' },
  sheet: { backgroundColor: '#17171b', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingTop: 10 },
  grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.2)', marginBottom: 14 },
  infoCard: { backgroundColor: 'rgba(255,255,255,0.05)', borderRadius: 18, padding: 16 },
  infoRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, gap: 16,
             borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.08)' },
  infoKey: { color: '#8b8b95', fontSize: 14 },
  infoVal: { color: '#fff', fontSize: 14, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  dot: { width: 8, height: 8, borderRadius: 4 },
  bulbRow: { flexDirection: 'row', alignItems: 'center', gap: 14, padding: 14, borderRadius: 18, marginTop: 10,
             backgroundColor: 'rgba(255,255,255,0.05)' },
  bulbRowSel: { backgroundColor: 'rgba(255,255,255,0.13)' },
  bulbName: { color: '#fff', fontSize: 16, fontWeight: '700' },
  link: { color: '#82b1ff', fontWeight: '600' },
  sheetBtn: { flex: 1, flexDirection: 'row', gap: 8, height: 50, borderRadius: 16, alignItems: 'center', justifyContent: 'center',
              backgroundColor: 'rgba(255,255,255,0.08)' },
  sheetBtnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});
