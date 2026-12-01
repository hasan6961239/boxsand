import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, useColorScheme } from 'react-native';

import { withAccent, type AccentId } from './accents';
import { palettes, shadows, type Palette, type Scheme } from './palette';

export type ThemePreference = 'system' | Scheme;

const KEY = 'farahna.theme';

const isPreference = (v: unknown): v is ThemePreference => v === 'system' || v === 'light' || v === 'dark';

type Ctx = {
  scheme: Scheme;
  /** The colours on screen: the scheme's palette, or that palette in a hall's colour. */
  palette: Palette;
  preference: ThemePreference;
  setPreference: (p: ThemePreference) => void;
  ready: boolean;
};

const ThemeCtx = createContext<Ctx>({ scheme: 'light', palette: palettes.light, preference: 'system', setPreference: () => {}, ready: true });

export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [preference, setChoice] = useState<ThemePreference>('system');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let live = true;
    AsyncStorage.getItem(KEY)
      .then((v) => {
        if (live && isPreference(v)) setChoice(v);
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

  const scheme: Scheme = preference === 'system' ? (system === 'dark' ? 'dark' : 'light') : preference;
  const value = useMemo(() => ({ scheme, palette: palettes[scheme], preference, setPreference, ready }), [scheme, preference, setPreference, ready]);

  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

/**
 * Everything inside takes a hall's own colour in place of the app's: buttons,
 * the selected day, links. Used on a hall's page, its booking screens and the
 * hall's side of the app.
 */
export function AccentScope({ accent, children }: { accent: AccentId | undefined; children: ReactNode }) {
  const parent = useContext(ThemeCtx);
  const palette = withAccent(palettes[parent.scheme], parent.scheme, accent);
  const value = useMemo(() => ({ ...parent, palette }), [parent, palette]);
  return <ThemeCtx.Provider value={value}>{children}</ThemeCtx.Provider>;
}

/** The palette on screen right now. */
export const useColors = (): Palette => useContext(ThemeCtx).palette;

/** For the few things that take 'light' / 'dark' rather than a colour (status bar, keyboard). */
export const useScheme = (): Scheme => useContext(ThemeCtx).scheme;

export const useShadow = () => shadows[useContext(ThemeCtx).scheme];

/**
 * The user's choice of appearance. `ready` turns true once the stored choice
 * has been read; until then the phone's own setting is assumed.
 */
export function useThemePreference() {
  const { preference, setPreference, ready } = useContext(ThemeCtx);
  return { preference, setPreference, ready };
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
