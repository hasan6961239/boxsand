import { Platform, type TextStyle } from 'react-native';

export const colors = {
  bg: '#FAF7F2',
  surface: '#FFFFFF',
  sand: '#F3EDE3',
  sandDeep: '#E8DFD1',
  line: '#E7DFD3',
  ink: '#1F1A17',
  ink2: '#5E5650',
  ink3: '#9B9087',
  primary: '#8C2F45',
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
} as const;

export type ColorName = keyof typeof colors;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28, xxxl: 40 } as const;

export const radius = { sm: 10, md: 14, lg: 20, xl: 28, pill: 999 } as const;

export const fonts = {
  display: 'Alexandria_700Bold',
  displaySemi: 'Alexandria_600SemiBold',
  displayMed: 'Alexandria_500Medium',
  text: 'IBMPlexSansArabic_400Regular',
  textMed: 'IBMPlexSansArabic_500Medium',
  textSemi: 'IBMPlexSansArabic_600SemiBold',
} as const;

/**
 * Arabic glyphs need more vertical room than Latin ones, so every style
 * carries an explicit, generous line height.
 */
export const type = {
  display: { fontFamily: fonts.display, fontSize: 30, lineHeight: 44 },
  h1: { fontFamily: fonts.display, fontSize: 23, lineHeight: 36 },
  h2: { fontFamily: fonts.displaySemi, fontSize: 18, lineHeight: 30 },
  h3: { fontFamily: fonts.displaySemi, fontSize: 15, lineHeight: 26 },
  body: { fontFamily: fonts.text, fontSize: 15, lineHeight: 25 },
  bodyM: { fontFamily: fonts.textMed, fontSize: 15, lineHeight: 25 },
  small: { fontFamily: fonts.text, fontSize: 13, lineHeight: 21 },
  smallM: { fontFamily: fonts.textMed, fontSize: 13, lineHeight: 21 },
  caption: { fontFamily: fonts.textMed, fontSize: 11.5, lineHeight: 18 },
  btn: { fontFamily: fonts.displaySemi, fontSize: 15, lineHeight: 24 },
  num: { fontFamily: fonts.displaySemi, fontSize: 15, lineHeight: 24 },
} satisfies Record<string, TextStyle>;

export type TypeName = keyof typeof type;

export const shadow = {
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
};

/** Minimum comfortable touch target. */
export const HIT = 44;
