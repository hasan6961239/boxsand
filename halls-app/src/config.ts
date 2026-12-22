import appJson from '../app.json';

/**
 * App identity lives here so the name can change in one place.
 * (The store-facing name and bundle ids are in app.json.)
 */
export const APP = {
  name: 'صالتي',
  nameLatin: 'Salati',
  tagline: 'صالات الأفراح في ليبيا',
  /** The one version number: app.json's, which the stores and the installed file carry too. */
  version: appJson.expo.version,
  // TODO(before publishing): replace with the real support channels. Both stores
  // require a reachable support contact and a public privacy-policy URL.
  supportEmail: '',
  supportWhatsapp: '',
  privacyUrl: '',
  accountDeletionUrl: '',
} as const;
