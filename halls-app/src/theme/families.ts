import { palettes, type Palette } from './palette';

/**
 * The looks of the app: its own (the wine colour it has always had) and the
 * same families as the web pages, by the same ids. A family has a light side,
 * a dark side, or both. Every palette keeps the app's two promises: white text
 * reads on `primary`, and `primaryText` reads on the page, a card and
 * `primarySoft` (checked by tools/check-contrast.js).
 */
export type FamilyId = 'classic' | 'teal' | 'calm' | 'glass' | 'honey' | 'ember' | 'pastel' | 'navy' | 'charcoal' | 'royal' | 'deepsea';

export type Family = {
  id: FamilyId;
  name: string;
  /** What it looks like, in a line. */
  text: string;
  light?: Palette;
  dark?: Palette;
  /** The side shown first where the phone gives no preference. */
  first: 'light' | 'dark';
};

/** The parts every palette shares whatever its colours. */
const fixed = { white: '#FFFFFF', fixedInk: '#1F1A17' } as const;

const teal: Palette = {
  ...fixed,
  bg: '#F8FAF8', surface: '#FFFFFF', sand: '#F0F4F3', sandDeep: '#E3EAE8', line: '#E2E8E7',
  ink: '#1D2A2F', ink2: '#47555A', ink3: '#7D8A8F',
  primary: '#2E6F80', primaryText: '#2A6676', primaryDeep: '#23586A', primarySoft: '#E0EEF1',
  brass: '#985519', brassSoft: '#F6ECE1', green: '#23784F', greenSoft: '#DDF1E7', amber: '#8A6410', amberSoft: '#FBF1D6', red: '#B23B33', redSoft: '#FBE3E1',
  overlay: 'rgba(29,42,47,0.5)', onInk: '#FFFFFF', raised: '#FFFFFF', onPrimaryMuted: '#D2E6EA',
};

// The app's Soft Teal has a night side too: phones set to dark keep a dark app.
const tealDark: Palette = {
  ...fixed,
  bg: '#111A1D', surface: '#18242A', sand: '#1E2D33', sandDeep: '#27383F', line: '#26363C',
  ink: '#EEF4F5', ink2: '#B6C6CA', ink3: '#83969B',
  primary: '#2B6A7A', primaryText: '#8ACFDD', primaryDeep: '#235A68', primarySoft: '#183A44',
  brass: '#EDB08A', brassSoft: '#3A2A20', green: '#6CCB9C', greenSoft: '#173126', amber: '#E3C05A', amberSoft: '#36301A', red: '#EF8A80', redSoft: '#3B201D',
  overlay: 'rgba(0,0,0,0.62)', onInk: '#111A1D', raised: '#27383F', onPrimaryMuted: '#FFFFFF',
};

const calm: Palette = {
  ...fixed,
  bg: '#EFF1F0', surface: '#FFFFFF', sand: '#E7E9E8', sandDeep: '#DADDDC', line: '#E1E3E2',
  ink: '#1F201F', ink2: '#4F524F', ink3: '#7E817E',
  primary: '#1F201F', primaryText: '#1F201F', primaryDeep: '#0C0D0C', primarySoft: '#E3E5E4',
  brass: '#7D6527', brassSoft: '#F3EEDF', green: '#2A6F46', greenSoft: '#E0EFE5', amber: '#8A6410', amberSoft: '#F7EED5', red: '#B4413A', redSoft: '#F8E3E1',
  overlay: 'rgba(31,32,31,0.5)', onInk: '#FFFFFF', raised: '#FFFFFF', onPrimaryMuted: '#D3D6D4',
};

const calmDark: Palette = {
  ...fixed,
  bg: '#0E100F', surface: '#191B1A', sand: '#222524', sandDeep: '#2C2F2E', line: '#2A2D2C',
  ink: '#F0F2F1', ink2: '#B5B9B7', ink3: '#7E8381',
  primary: '#7A6328', primaryText: '#D9C08A', primaryDeep: '#65521F', primarySoft: '#2B261A',
  brass: '#D9C08A', brassSoft: '#2B261A', green: '#6BCB8B', greenSoft: '#183022', amber: '#E3C05A', amberSoft: '#33301A', red: '#EF8A80', redSoft: '#3B201D',
  overlay: 'rgba(0,0,0,0.62)', onInk: '#0E100F', raised: '#2C2F2E', onPrimaryMuted: '#FFFFFF',
};

const glass: Palette = {
  ...fixed,
  bg: '#071E24', surface: '#0E2A31', sand: '#12333B', sandDeep: '#1A3F48', line: '#1D424B',
  ink: '#EEF3F6', ink2: '#B3C7CE', ink3: '#7F9AA3',
  primary: '#1C6378', primaryText: '#74CDEB', primaryDeep: '#165466', primarySoft: '#12384A',
  brass: '#F08A6E', brassSoft: '#3A2420', green: '#38C6A6', greenSoft: '#103A33', amber: '#E3B45A', amberSoft: '#3A2E14', red: '#F17463', redSoft: '#3B1F1D',
  overlay: 'rgba(0,0,0,0.62)', onInk: '#071E24', raised: '#1A3F48', onPrimaryMuted: '#FFFFFF',
};

const honey: Palette = {
  ...fixed,
  bg: '#F5F1E3', surface: '#FBF9F2', sand: '#EFE9D4', sandDeep: '#E5DCBF', line: '#E8E1CB',
  ink: '#24241F', ink2: '#5E5D55', ink3: '#86847A',
  primary: '#2A2925', primaryText: '#6E510C', primaryDeep: '#161512', primarySoft: '#F5E3A8',
  brass: '#8A620A', brassSoft: '#F7EBC7', green: '#2A6E38', greenSoft: '#E1EFD9', amber: '#86600A', amberSoft: '#F8EBC6', red: '#A9432F', redSoft: '#F7E1D9',
  overlay: 'rgba(36,36,31,0.5)', onInk: '#FFFFFF', raised: '#FFFFFF', onPrimaryMuted: '#E8E2CF',
};

const honeyDark: Palette = {
  ...fixed,
  bg: '#17150F', surface: '#211E16', sand: '#2A261B', sandDeep: '#36311F', line: '#332E20',
  ink: '#F4EEDC', ink2: '#C9C0A5', ink3: '#948B72',
  primary: '#86670F', primaryText: '#F0C95A', primaryDeep: '#6F5512', primarySoft: '#3A3014',
  brass: '#E0B04A', brassSoft: '#33291A', green: '#7CC48A', greenSoft: '#1E2E1F', amber: '#E8B44A', amberSoft: '#3A2E12', red: '#E58A73', redSoft: '#3B231C',
  overlay: 'rgba(0,0,0,0.62)', onInk: '#17150F', raised: '#36311F', onPrimaryMuted: '#FFFFFF',
};

const ember: Palette = {
  ...fixed,
  bg: '#F3F1EA', surface: '#FDFCF8', sand: '#ECE9E0', sandDeep: '#E2DED2', line: '#E6E2D8',
  ink: '#1B1916', ink2: '#4F4B45', ink3: '#7D776E',
  primary: '#C03E28', primaryText: '#AD3824', primaryDeep: '#A23422', primarySoft: '#FBE5DC',
  brass: '#8A5A09', brassSoft: '#F7EBD5', green: '#166E57', greenSoft: '#DDF0E9', amber: '#8E620A', amberSoft: '#F8EDCF', red: '#B8362F', redSoft: '#FBE2DF',
  overlay: 'rgba(27,25,22,0.5)', onInk: '#FFFFFF', raised: '#FFFFFF', onPrimaryMuted: '#F8D9CD',
};

const emberDark: Palette = {
  ...fixed,
  bg: '#13110F', surface: '#1C1916', sand: '#25211D', sandDeep: '#302B26', line: '#2D2824',
  ink: '#F3EFE8', ink2: '#C9C3BA', ink3: '#958F86',
  primary: '#B9462A', primaryText: '#FF8A63', primaryDeep: '#A63F25', primarySoft: '#3A2219',
  brass: '#E0A848', brassSoft: '#33281A', green: '#5FC0A0', greenSoft: '#183028', amber: '#E3B04A', amberSoft: '#392C14', red: '#F0857B', redSoft: '#3B1F1C',
  overlay: 'rgba(0,0,0,0.62)', onInk: '#13110F', raised: '#302B26', onPrimaryMuted: '#FFFFFF',
};

const pastel: Palette = {
  ...fixed,
  bg: '#F5F7F4', surface: '#FFFFFF', sand: '#EDF1EE', sandDeep: '#E1E7E3', line: '#E7E9E8',
  ink: '#0F1A17', ink2: '#3D4542', ink3: '#707372',
  primary: '#0F6B55', primaryText: '#0F6450', primaryDeep: '#0F2C28', primarySoft: '#CFE9E0',
  brass: '#856410', brassSoft: '#F5EDCC', green: '#1E7A55', greenSoft: '#DDF3E7', amber: '#86600A', amberSoft: '#F7EDCB', red: '#B03E37', redSoft: '#F8E1DF',
  overlay: 'rgba(15,26,23,0.5)', onInk: '#FFFFFF', raised: '#FFFFFF', onPrimaryMuted: '#CDE8DF',
};

const pastelDark: Palette = {
  ...fixed,
  bg: '#0E1614', surface: '#16211E', sand: '#1C2926', sandDeep: '#253532', line: '#26332F',
  ink: '#E6EEEB', ink2: '#B8C4BF', ink3: '#8B9893',
  primary: '#22705F', primaryText: '#7FD3B8', primaryDeep: '#1D5F51', primarySoft: '#1F3D35',
  brass: '#E0BE62', brassSoft: '#33301A', green: '#6FD3A6', greenSoft: '#17332A', amber: '#E3BE5A', amberSoft: '#363015', red: '#EF8A80', redSoft: '#3B201D',
  overlay: 'rgba(0,0,0,0.62)', onInk: '#0E1614', raised: '#253532', onPrimaryMuted: '#FFFFFF',
};

const navy: Palette = {
  ...fixed,
  bg: '#F1F2ED', surface: '#FDFDFB', sand: '#EAEBE5', sandDeep: '#DFE1DA', line: '#E5E6E1',
  ink: '#15171C', ink2: '#4A4F58', ink3: '#767B84',
  primary: '#1F2637', primaryText: '#2B3550', primaryDeep: '#151A26', primarySoft: '#DDF4EC',
  brass: '#8C5416', brassSoft: '#FBE8D2', green: '#1A7461', greenSoft: '#DDF4EC', amber: '#86670F', amberSoft: '#FBF0CF', red: '#B03E37', redSoft: '#FBE2DC',
  overlay: 'rgba(21,23,28,0.5)', onInk: '#FFFFFF', raised: '#FFFFFF', onPrimaryMuted: '#C9CEDC',
};

const navyDark: Palette = {
  ...fixed,
  bg: '#12151C', surface: '#191D26', sand: '#1E232D', sandDeep: '#2B313C', line: '#2B313C',
  ink: '#EEF0F3', ink2: '#B9BEC8', ink3: '#8A909B',
  primary: '#3A4870', primaryText: '#86D9C9', primaryDeep: '#2B3550', primarySoft: '#1D3A34',
  brass: '#E0A35A', brassSoft: '#33281A', green: '#6FD3B8', greenSoft: '#1D3A34', amber: '#E3C05A', amberSoft: '#36311A', red: '#EF8A80', redSoft: '#3B201D',
  overlay: 'rgba(0,0,0,0.62)', onInk: '#12151C', raised: '#2B313C', onPrimaryMuted: '#FFFFFF',
};

const charcoal: Palette = {
  ...fixed,
  bg: '#11110E', surface: '#181815', sand: '#1F1F1B', sandDeep: '#262622', line: '#2A2A25',
  ink: '#F1F1EA', ink2: '#C8C7BF', ink3: '#8C8B84',
  primary: '#B84D2B', primaryText: '#E9896A', primaryDeep: '#A9461F', primarySoft: '#3A2118',
  brass: '#D6B27A', brassSoft: '#2E2617', green: '#7FB592', greenSoft: '#1C2A1E', amber: '#D6B27A', amberSoft: '#2E2617', red: '#E17A91', redSoft: '#321F27',
  overlay: 'rgba(0,0,0,0.62)', onInk: '#11110E', raised: '#262622', onPrimaryMuted: '#FFFFFF',
};

const charcoalLight: Palette = {
  ...fixed,
  bg: '#F2F2ED', surface: '#FCFCF9', sand: '#ECECE6', sandDeep: '#E1E0D9', line: '#E6E5DF',
  ink: '#1B1B18', ink2: '#4C4B46', ink3: '#77766F',
  primary: '#1E1E1B', primaryText: '#A93D1C', primaryDeep: '#000000', primarySoft: '#F8E4DA',
  brass: '#775A18', brassSoft: '#F1E5CD', green: '#2E6B47', greenSoft: '#E0E9DA', amber: '#83621A', amberSoft: '#F1E5CD', red: '#A33652', redSoft: '#EFDFE3',
  overlay: 'rgba(27,27,24,0.5)', onInk: '#FFFFFF', raised: '#FFFFFF', onPrimaryMuted: '#D9D8D0',
};

const royal: Palette = {
  ...fixed,
  bg: '#EBECEF', surface: '#F8F9FA', sand: '#EFF1F3', sandDeep: '#E2E5E9', line: '#E1E4E8',
  ink: '#0E1013', ink2: '#3B3F46', ink3: '#666B73',
  primary: '#2554D4', primaryText: '#1F47B4', primaryDeep: '#1C43AB', primarySoft: '#E4EAFC',
  brass: '#8C5805', brassSoft: '#F8ECD2', green: '#167567', greenSoft: '#DDF1EE', amber: '#8F5D05', amberSoft: '#F8ECD2', red: '#A93C28', redSoft: '#F7E1DC',
  overlay: 'rgba(14,16,19,0.5)', onInk: '#FFFFFF', raised: '#FFFFFF', onPrimaryMuted: '#D7E1FB',
};

const royalDark: Palette = {
  ...fixed,
  bg: '#0A0C0C', surface: '#131518', sand: '#1B1D20', sandDeep: '#24272B', line: '#1F2226',
  ink: '#F1F3F5', ink2: '#C9CDD3', ink3: '#9AA0A8',
  primary: '#2F5AD6', primaryText: '#7FA3FD', primaryDeep: '#2A52C6', primarySoft: '#1C2741',
  brass: '#EAA12C', brassSoft: '#33281A', green: '#2FBFA8', greenSoft: '#12302B', amber: '#EAA12C', amberSoft: '#33281A', red: '#EA6A52', redSoft: '#3A1F1A',
  overlay: 'rgba(0,0,0,0.62)', onInk: '#0A0C0C', raised: '#24272B', onPrimaryMuted: '#FFFFFF',
};

const deepsea: Palette = {
  ...fixed,
  bg: '#060D0F', surface: '#0F1C1D', sand: '#142424', sandDeep: '#1B2E2E', line: '#1D3030',
  ink: '#E7EFEE', ink2: '#B9C6C5', ink3: '#8C9B9A',
  primary: '#8A6A20', primaryText: '#E8C979', primaryDeep: '#7A5D1C', primarySoft: '#2E2716',
  brass: '#E88C67', brassSoft: '#36211A', green: '#62C99C', greenSoft: '#14302A', amber: '#E3B45A', amberSoft: '#33291A', red: '#E5808F', redSoft: '#361E23',
  overlay: 'rgba(0,0,0,0.65)', onInk: '#060D0F', raised: '#1B2E2E', onPrimaryMuted: '#FFFFFF',
};

export const FAMILIES: Family[] = [
  { id: 'classic', name: 'صالتي', text: 'لون التطبيق الأصلي: نبيذي دافئ على كريمي، وفيه داكن.', light: palettes.light, dark: palettes.dark, first: 'light' },
  { id: 'teal', name: 'Soft Teal', text: 'هادئ ودافئ: تيلي ناعم ولوحات بيضاء، وفيه داكن.', light: teal, dark: tealDark, first: 'light' },
  { id: 'calm', name: 'Clinical Calm', text: 'دقيق وهادئ: رمادي دافئ وفحمي، وفيه داكن بلمسة ذهبية.', light: calm, dark: calmDark, first: 'light' },
  { id: 'glass', name: 'Liquid Glass', text: 'فخم وليلي: تيلي غامق بألوان زاهية.', dark: glass, first: 'dark' },
  { id: 'honey', name: 'Honey Cream', text: 'كريمي وذهبي بجوّ الأفراح، وأزرار سوداء أنيقة.', light: honey, dark: honeyDark, first: 'light' },
  { id: 'ember', name: 'Ember Linen', text: 'بيج دافئ وبرتقالي محروق، وفيه داكن بلون القهوة.', light: ember, dark: emberDark, first: 'light' },
  { id: 'pastel', name: 'Pastel Clinic', text: 'مرتب ومبهج: أخضر هادئ وألوان باستيل.', light: pastel, dark: pastelDark, first: 'light' },
  { id: 'navy', name: 'Navy Notch', text: 'كحلي ونعناعي، ناعم ومميز.', light: navy, dark: navyDark, first: 'light' },
  { id: 'charcoal', name: 'Charcoal Ember', text: 'فحمي دافئ بلمسات برتقالية، وفيه فاتح.', light: charcoalLight, dark: charcoal, first: 'dark' },
  { id: 'royal', name: 'Royal Capsule', text: 'أزرق ملكي عصري، وفيه داكن أزرق.', light: royal, dark: royalDark, first: 'light' },
  { id: 'deepsea', name: 'Deep Sea Gold', text: 'بحري غامق بلمعة ذهبية.', dark: deepsea, first: 'dark' },
];

export const FAMILY_IDS = FAMILIES.map((f) => f.id);

/** The look a phone starts with, and the one it returns to if its own is switched off. */
export const DEFAULT_FAMILY: FamilyId = 'teal';

export const familyById = (id: string | null | undefined): Family => FAMILIES.find((f) => f.id === id) ?? FAMILIES.find((f) => f.id === DEFAULT_FAMILY)!;
