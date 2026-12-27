import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Look } from './wiz';

export type SavedBulb = { mac: string; ip: string; name: string };
export type Favourite = { id: string; name: string; look: Look; level: number };

const KEYS = { bulbs: 'bulbs.v1', selected: 'selected.v1', favs: 'favs.v1' };

async function read<T>(key: string, fallback: T): Promise<T> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
const write = (key: string, value: unknown) => AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});

export const DEFAULT_FAVS: Favourite[] = [
  { id: 'dark-green', name: 'Dark green', look: { kind: 'rgb', r: 0, g: 20, b: 0 }, level: 10 },
  { id: 'candle', name: 'Candle', look: { kind: 'temp', temp: 2200 }, level: 30 },
  { id: 'ocean', name: 'Ocean', look: { kind: 'scene', sceneId: 1 }, level: 60 },
];

export const loadBulbs = () => read<SavedBulb[]>(KEYS.bulbs, []);
export const saveBulbs = (b: SavedBulb[]) => write(KEYS.bulbs, b);
export const loadSelected = () => read<string | null>(KEYS.selected, null);
export const saveSelected = (mac: string) => write(KEYS.selected, mac);
export type SleepState = { end: number; total: number; mac: string };
export const loadSleep = () => read<SleepState | null>('sleep.v1', null);
export const saveSleep = (s: SleepState | null) => write('sleep.v1', s);
export const loadFavs = () => read<Favourite[]>(KEYS.favs, DEFAULT_FAVS);
export const saveFavs = (f: Favourite[]) => write(KEYS.favs, f);
