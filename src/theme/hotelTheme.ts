// Per-hotel brand colours. The theme is saved on the device after sign-in and applied to COLORS
// before any screen is loaded (see index.ts), because screen styles are created once at load.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { COLORS } from './colors';
import type { HotelTheme } from '../api/platformApi';

const KEY = 'directstay.hotelTheme';
const HEX = /^#[0-9a-f]{6}$/i;

function mix(hex: string, pct: number, other: 'white' | 'black'): string {
  const n = parseInt(hex.slice(1), 16);
  const t = other === 'white' ? 255 : 0;
  const ch = (v: number) => Math.round(v * (pct / 100) + t * (1 - pct / 100));
  const r = ch((n >> 16) & 255);
  const g = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1).toUpperCase()}`;
}

/** Changes the accent / active colours of COLORS to the hotel's theme (default theme = no change). */
export function applyThemeToColors(theme: HotelTheme | null): void {
  if (!theme || theme.preset === 'espresso' || !HEX.test(theme.accent) || !HEX.test(theme.primary)) return;
  const c = COLORS as Record<string, string>;
  c.gold = theme.accent;
  c.goldBright = mix(theme.accent, 80, 'black');
  c.goldDark = mix(theme.accent, 70, 'black');
  c.goldSoft = mix(theme.accent, 10, 'white');
  c.goldBorder = mix(theme.accent, 35, 'white');
  c.cream = mix(theme.accent, 10, 'white');
  c.activePillBg = mix(theme.accent, 22, 'white');
  c.activePillBorder = theme.accent;
  c.activePillText = mix(theme.primary, 85, 'black');
  c.espresso = theme.primary;
  c.espressoLight = mix(theme.primary, 8, 'white');
  c.espressoBorder = mix(theme.primary, 25, 'white');
}

export async function loadSavedTheme(): Promise<HotelTheme | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as HotelTheme) : null;
  } catch {
    return null;
  }
}

/** Saves the theme; returns true when it differs from what is on the device (takes effect on next app start). */
export async function saveTheme(theme: HotelTheme | null): Promise<boolean> {
  const before = await loadSavedTheme();
  const same = JSON.stringify(before) === JSON.stringify(theme);
  try {
    if (theme) await AsyncStorage.setItem(KEY, JSON.stringify(theme));
    else await AsyncStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
  return !same;
}
