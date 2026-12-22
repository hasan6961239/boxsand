import type { TextStyle } from 'react-native';

export { ACCENT_IDS, accents, type AccentId } from './accents';
export { brand, type ColorName, type Palette, type Scheme } from './palette';
export { DEFAULT_FAMILY, FAMILIES, FAMILY_IDS, familyById, type Family, type FamilyId } from './families';
export {
  AccentScope,
  makeStyles,
  ThemeProvider,
  useColors,
  useScheme,
  useShadow,
  useThemePreference,
  type ThemePreference,
} from './ThemeProvider';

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

/** Minimum comfortable touch target. */
export const HIT = 44;
