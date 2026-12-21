import type { Palette, Scheme } from './palette';

/** The colour a hall chose for its own page. `wine` is the app's own colour. */
export type AccentId = 'wine' | 'emerald' | 'navy' | 'plum' | 'terracotta' | 'teal' | 'charcoal' | 'gold';

/** The palette entries a hall's colour replaces while its page is on screen. */
type Tones = Pick<Palette, 'primary' | 'primaryText' | 'primaryDeep' | 'primarySoft' | 'onPrimaryMuted'>;

// Every fill carries white text at 4.5:1 or better, and every text tone reads
// at 4.5:1 or better on the page, on a card and on its own soft tint
// (checked by tools/check-contrast.js).
export const accents: Record<AccentId, { label: string; light: Tones; dark: Tones }> = {
  wine: {
    label: 'نبيذي',
    light: { primary: '#8C2F45', primaryText: '#8C2F45', primaryDeep: '#6B1F33', primarySoft: '#F6E8EB', onPrimaryMuted: '#F1D9DE' },
    dark: { primary: '#B03F5A', primaryText: '#E58FA4', primaryDeep: '#A63A55', primarySoft: '#3A1F27', onPrimaryMuted: '#FFFFFF' },
  },
  emerald: {
    label: 'زمردي',
    light: { primary: '#1F6B4F', primaryText: '#1F6B4F', primaryDeep: '#154D38', primarySoft: '#E3F0EA', onPrimaryMuted: '#D3E8DE' },
    dark: { primary: '#2A7F5F', primaryText: '#7FD3AE', primaryDeep: '#236B50', primarySoft: '#17332A', onPrimaryMuted: '#FFFFFF' },
  },
  navy: {
    label: 'كحلي',
    light: { primary: '#24406B', primaryText: '#24406B', primaryDeep: '#182C4C', primarySoft: '#E6ECF5', onPrimaryMuted: '#D5DEEE' },
    dark: { primary: '#3A5F9E', primaryText: '#9DB8E8', primaryDeep: '#2F4E84', primarySoft: '#1B2740', onPrimaryMuted: '#FFFFFF' },
  },
  plum: {
    label: 'برقوقي',
    light: { primary: '#6A3572', primaryText: '#6A3572', primaryDeep: '#4D2553', primarySoft: '#F1E7F3', onPrimaryMuted: '#E6D6E9' },
    dark: { primary: '#8A4A94', primaryText: '#D7A6DE', primaryDeep: '#733D7B', primarySoft: '#33203A', onPrimaryMuted: '#FFFFFF' },
  },
  terracotta: {
    label: 'طيني',
    light: { primary: '#A8482C', primaryText: '#A14429', primaryDeep: '#7F3520', primarySoft: '#F8E9E3', onPrimaryMuted: '#F2D9CF' },
    dark: { primary: '#B8553A', primaryText: '#F0A089', primaryDeep: '#9C4630', primarySoft: '#3B2119', onPrimaryMuted: '#FFFFFF' },
  },
  teal: {
    label: 'فيروزي',
    light: { primary: '#1B6A72', primaryText: '#1B6A72', primaryDeep: '#124C52', primarySoft: '#E1F0F1', onPrimaryMuted: '#CFE6E8' },
    dark: { primary: '#1F7680', primaryText: '#7FD0D8', primaryDeep: '#19626A', primarySoft: '#16302F', onPrimaryMuted: '#FFFFFF' },
  },
  charcoal: {
    label: 'فحمي',
    light: { primary: '#3A3633', primaryText: '#3A3633', primaryDeep: '#262321', primarySoft: '#EDEBE8', onPrimaryMuted: '#DAD6D2' },
    dark: { primary: '#6B645F', primaryText: '#D9D2CB', primaryDeep: '#58524E', primarySoft: '#2E2A27', onPrimaryMuted: '#FFFFFF' },
  },
  gold: {
    label: 'ذهبي',
    light: { primary: '#8A6417', primaryText: '#7F5C14', primaryDeep: '#6A4C10', primarySoft: '#F7EED8', onPrimaryMuted: '#EFE0BD' },
    dark: { primary: '#8F6A1C', primaryText: '#E3BD6A', primaryDeep: '#7A5A17', primarySoft: '#33291A', onPrimaryMuted: '#FFFFFF' },
  },
};

export const ACCENT_IDS = Object.keys(accents) as AccentId[];

const derived = new WeakMap<Palette, Map<AccentId, Palette>>();

/**
 * The look's palette with a hall's colour in place of its own. One object per
 * look and colour, so styles are built once.
 */
export function withAccent(base: Palette, scheme: Scheme, accent: AccentId | undefined): Palette {
  if (!accent || accent === 'wine' || !accents[accent]) return base;
  let byAccent = derived.get(base);
  if (!byAccent) {
    byAccent = new Map();
    derived.set(base, byAccent);
  }
  let p = byAccent.get(accent);
  if (!p) {
    p = { ...base, ...accents[accent][scheme] };
    byAccent.set(accent, p);
  }
  return p;
}
