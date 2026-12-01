/**
 * App identity lives here so the name can change in one place.
 * (The store-facing name and bundle ids are in app.json.)
 */
export const APP = {
  name: 'فرحنا',
  nameLatin: 'Farahna',
  tagline: 'صالات الأفراح في ليبيا',
  version: '0.1.1',
  // TODO(before publishing): replace with the real support channels. Both stores
  // require a reachable support contact and a public privacy-policy URL.
  supportEmail: '',
  supportWhatsapp: '',
  privacyUrl: '',
  accountDeletionUrl: '',
} as const;

/** How many unpaid tentative bookings one account may hold at the same time. */
export const MAX_ACTIVE_HOLDS = 2;

/** True while the app runs on the bundled demo data instead of a real backend. */
export const DEMO_MODE = true;
