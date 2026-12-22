import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';

import { withAccent, type AccentId } from './accents';
import { DEFAULT_FAMILY, familyById, FAMILY_IDS, type Family, type FamilyId } from './families';
import { palettes, shadows, type Palette, type Scheme } from './palette';

export type ThemePreference = 'system' | Scheme;

const KEY = 'farahna.theme';
const LOOK_KEY = 'farahna.look';

const isPreference = (v: unknown): v is ThemePreference => v === 'system' || v === 'light' || v === 'dark';
const isFamily = (v: unknown): v is FamilyId => typeof v === 'string' && (FAMILY_IDS as string[]).includes(v);

/** The side of a look on screen: the one asked for, or the phone's, where the look has it. */
function sideOf(family: Family, preference: ThemePreference, system: Scheme): Scheme {
  const wanted: Scheme = preference === 'system' ? system : preference;
  if (family[wanted]) return wanted;
  return family.light ? 'light' : 'dark';
}

type Ctx = {
  scheme: Scheme;
  /** The colours on screen: the look's palette, or that palette in a hall's colour. */
  palette: Palette;
  /** The look's own palette, before any hall's colour. */
  base: Palette;
  family: FamilyId;
  setFamily: (f: FamilyId) => void;
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
  ready: boolean;
};

const ThemeCtx = createContext<Ctx>({
  scheme: 'light', palette: palettes.light, base: palettes.light, family: DEFAULT_FAMILY, setFamily: () => {}, preference: 'system', setPreference: () => {}, ready: true,
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [preference, setChoice] = useState<ThemePreference>('system');
  const [family, setLook] = useState<FamilyId>(DEFAULT_FAMILY);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    AsyncStorage.multiGet([KEY, LOOK_KEY])
      .then(([[, v], [, f]]) => {
        if (!live) return;
        if (isPreference(v)) setChoice(v);
        if (isFamily(f)) setLook(f);
      })
      // An unreadable store just means the phone's own setting is followed.
      .catch(() => {})
      .finally(() => {
        if (live) setReady(true);
      });
    return () => {
      live = false;
    };
  }, []);

  const setPreference = useCallback((p: ThemePreference) => {
    setChoice(p);
    AsyncStorage.setItem(KEY, p).catch(() => {});
  }, []);

  const setFamily = useCallback((f: FamilyId) => {
    setLook(f);
    AsyncStorage.setItem(LOOK_KEY, f).catch(() => {});
  }, []);

  const look = familyById(family);
  const scheme = sideOf(look, preference, system === 'dark' ? 'dark' : 'light');
  const palette = look[scheme] ?? palettes[scheme];
  const value = useMemo(
    () => ({ scheme, palette, base: palette, family, setFamily, preference, setPreference, ready }),
    [scheme, palette, family, setFamily, preference, setPreference, ready],
  );

  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

/**
 * Everything inside takes a hall's own colour in place of the app's: buttons,
 * the selected day, links. Used on a hall's page, its booking screens and the
 * hall's side of the app.
 */
export function AccentScope({ accent, children }: { accent: AccentId | undefined; children: ReactNode }) {
  const parent = useContext(ThemeCtx);
  const palette = withAccent(parent.base, parent.scheme, accent);
  const value = useMemo(() => ({ ...parent, palette }), [parent, palette]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

/** The palette on screen right now. */
export const useColors = (): Palette => useContext(ThemeCtx).palette;

/** For the few things that take 'light' / 'dark' rather than a colour (status bar, keyboard). */
export const useScheme = (): Scheme => useContext(ThemeCtx).scheme;

export const useShadow = () => shadows[useContext(ThemeCtx).scheme];

/**
 * The user's choice of appearance: the look (`family`) and its side
 * (`preference`). `ready` turns true once the stored choice has been read;
 * until then the first look (Soft Teal) and the phone's setting are assumed.
 */
export function useThemePreference() {
  const { preference, setPreference, family, setFamily, ready } = useContext(ThemeCtx);
  return { preference, setPreference, family, setFamily, ready };
}

/** What `StyleSheet.create` accepts; React Native does not export that type under a name. */
type Styles = Parameters<typeof StyleSheet.create>[0];

/**
 * Theme-aware `StyleSheet.create`: the factory runs once per palette and the
 * result is shared by every component that calls the returned hook.
 */
export function makeStyles<S extends Styles>(factory: (colors: Palette) => S & Styles) {
  const cache = new Map<Palette, Readonly<S>>();
  return function useStyles(): Readonly<S> {
    const colors = useColors();
    let styles = cache.get(colors);
    if (!styles) {
      styles = StyleSheet.create(factory(colors));
      cache.set(colors, styles);
    }
    return styles;
  };
}
