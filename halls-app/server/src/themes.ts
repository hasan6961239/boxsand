/**
 * The looks of the web pages (a hall's page and the developers' dashboard) and
 * of the app. A family is one design; most have a light and a dark side. What
 * an account keeps is one side's id; the developers can switch a whole family
 * off for everyone, and Soft Teal, the first look, is always there.
 */
export const THEME_FAMILIES = [
  { id: 'teal', light: 'teal', dark: null },
  { id: 'calm', light: 'calm', dark: 'calm-dark' },
  { id: 'glass', light: null, dark: 'glass' },
  { id: 'honey', light: 'honey', dark: 'honey-dark' },
  { id: 'ember', light: 'ember', dark: 'ember-dark' },
  { id: 'pastel', light: 'pastel', dark: 'pastel-dark' },
  { id: 'navy', light: 'navy', dark: 'navy-dark' },
  { id: 'charcoal', light: 'charcoal-light', dark: 'charcoal' },
  { id: 'royal', light: 'royal', dark: 'royal-dark' },
  { id: 'deepsea', light: null, dark: 'deepsea' },
] as const;

export type ThemeFamily = (typeof THEME_FAMILIES)[number]['id'];

export const THEMES: string[] = THEME_FAMILIES.flatMap((f) => [f.light, f.dark].filter((t): t is NonNullable<typeof t> => !!t));

export const FAMILY_IDS: string[] = THEME_FAMILIES.map((f) => f.id);

/** The family a look belongs to. */
export const familyOf = (theme: string) => (theme ? THEME_FAMILIES.find((f) => f.light === theme || f.dark === theme)?.id ?? null : null);
