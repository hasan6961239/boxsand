import { Platform } from 'react-native';

const light = {
  bg: '#FAF7F2',
  surface: '#FFFFFF',
  sand: '#F3EDE3',
  sandDeep: '#E8DFD1',
  line: '#E7DFD3',
  ink: '#1F1A17',
  ink2: '#5E5650',
  ink3: '#9B9087',
  /** The brand colour as a FILL (buttons, selected tiles, borders). For text and icons use `primaryText`. */
  primary: '#8C2F45',
  /** The brand colour as text or an icon on the page, a card, or `primarySoft`. */
  primaryText: '#8C2F45',
  primaryDeep: '#6B1F33',
  primarySoft: '#F6E8EB',
  brass: '#B0812F',
  brassSoft: '#F6EDD9',
  green: '#2B7654',
  greenSoft: '#E2F0E8',
  amber: '#A96D09',
  amberSoft: '#FBEED2',
  red: '#B03A34',
  redSoft: '#F9E5E2',
  white: '#FFFFFF',
  overlay: 'rgba(31,26,23,0.5)',
  /** Text and icons on an `ink`-filled surface, which flips with the theme. */
  onInk: '#FFFFFF',
  /** Text and icons on the white discs and tags that float over photos; those stay white in both themes. */
  fixedInk: '#1F1A17',
  /** The lifted part of a control on a `sand` track. Lifted means whiter on paper, but lighter than the track at night. */
  raised: '#FFFFFF',
  /** Second line of text on a `primary` fill. */
  onPrimaryMuted: '#F1D9DE',
};

export type Palette = typeof light;

export type ColorName = keyof Palette;

const dark: Palette = {
  bg: '#171311',
  surface: '#211C19',
  sand: '#2B2521',
  sandDeep: '#3A322C',
  line: '#3A322C',
  ink: '#F4EEE6',
  ink2: '#B9AEA4',
  ink3: '#857A70',
  // At night one value cannot do both jobs: a fill has to stay dark enough for
  // white text, and text has to be light enough for a dark page.
  primary: '#B03F5A',
  primaryText: '#E58FA4',
  primaryDeep: '#A63A55',
  primarySoft: '#3A1F27',
  brass: '#D2A458',
  brassSoft: '#33291A',
  green: '#5FBF93',
  greenSoft: '#1C3329',
  amber: '#E0A63C',
  amberSoft: '#3A2C12',
  red: '#E5766E',
  redSoft: '#3B1F1C',
  white: '#FFFFFF',
  overlay: 'rgba(0,0,0,0.62)',
  onInk: '#171311',
  fixedInk: '#1F1A17',
  raised: '#3A322C',
  onPrimaryMuted: '#FFFFFF',
};

export type Scheme = 'light' | 'dark';

export const palettes: Record<Scheme, Palette> = { light, dark };

/**
 * The splash screen and the app icon are baked into the build and do not
 * follow the theme, so what continues them on screen keeps their colours.
 */
export const brand = { wine: '#8C2F45', cream: '#FBF3E4', gold: '#E0B565' } as const;

type Shadows = { float: object; soft: object };

// A warm brown reads as depth on paper. On the dark surfaces only black
// shows at all, and it takes more of it.
export const shadows: Record<Scheme, Shadows> = {
  light: {
    float: Platform.select({
      ios: {
        shadowColor: '#3B2A1E',
        shadowOpacity: 0.12,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: 6 },
      },
      android: { elevation: 8 },
      default: { boxShadow: '0 6px 24px rgba(59,42,30,0.14)' },
    }) as object,
    soft: Platform.select({
      ios: {
        shadowColor: '#3B2A1E',
        shadowOpacity: 0.06,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 3 },
      },
      android: { elevation: 2 },
      default: { boxShadow: '0 3px 12px rgba(59,42,30,0.07)' },
    }) as object,
  },
  dark: {
    float: Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOpacity: 0.4,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: 6 },
      },
      android: { elevation: 8 },
      default: { boxShadow: '0 6px 24px rgba(0,0,0,0.45)' },
    }) as object,
    soft: Platform.select({
      ios: {
        shadowColor: '#000000',
        shadowOpacity: 0.25,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 3 },
      },
      android: { elevation: 2 },
      default: { boxShadow: '0 3px 12px rgba(0,0,0,0.3)' },
    }) as object,
  },
};
