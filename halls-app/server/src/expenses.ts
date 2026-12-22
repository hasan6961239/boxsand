/**
 * What a hall spends on: four groups, each with ready types (a hall adds its
 * own under them). The category the first accounts used is still kept beside
 * each expense, for the apps that read it.
 */

export const GROUPS = ['equipment', 'products', 'staff', 'other'] as const;
export type Group = (typeof GROUPS)[number];

export const GROUP_TEXT: Record<Group, string> = {
  equipment: 'معدات',
  products: 'منتجات',
  staff: 'عمال وموظفين',
  other: 'مصاريف أخرى',
};

/** The ready types, as a Libyan wedding hall spends. Keys never change: expenses name them. */
export const PRESET_TYPES: readonly { key: string; grp: Group; name: string }[] = [
  { key: 'sound', grp: 'equipment', name: 'صوت وإضاءة' },
  { key: 'cooling', grp: 'equipment', name: 'تكييف وتبريد' },
  { key: 'generator', grp: 'equipment', name: 'مولّد كهربائي' },
  { key: 'furniture', grp: 'equipment', name: 'كراسي وطاولات وأثاث' },
  { key: 'kitchen', grp: 'equipment', name: 'أدوات مطبخ وتقديم' },
  { key: 'decor', grp: 'equipment', name: 'ديكور وكوشة' },
  { key: 'equipment-other', grp: 'equipment', name: 'معدات أخرى' },
  { key: 'hospitality', grp: 'products', name: 'ضيافة (حلويات، عصائر، قهوة وشاهي)' },
  { key: 'catering', grp: 'products', name: 'أكل ومتعهدون' },
  { key: 'drinks', grp: 'products', name: 'مياه ومشروبات' },
  { key: 'supplies', grp: 'products', name: 'مستلزمات' },
  { key: 'cleaning', grp: 'products', name: 'مواد تنظيف' },
  { key: 'disposables', grp: 'products', name: 'أطباق وأكواب للاستعمال مرة' },
  { key: 'flowers', grp: 'products', name: 'ورود وزينة' },
  { key: 'salaries', grp: 'staff', name: 'رواتب وأجور' },
  { key: 'casual', grp: 'staff', name: 'عمال باليومية من خارج الصالة' },
  { key: 'staff-meals', grp: 'staff', name: 'وجبات ومواصلات العمال' },
  { key: 'fuel', grp: 'other', name: 'وقود المولّد' },
  { key: 'electricity', grp: 'other', name: 'كهرباء' },
  { key: 'water', grp: 'other', name: 'ماء' },
  { key: 'gas', grp: 'other', name: 'غاز' },
  { key: 'utilities', grp: 'other', name: 'كهرباء وماء واتصالات' },
  { key: 'internet', grp: 'other', name: 'اتصالات وإنترنت' },
  { key: 'maintenance', grp: 'other', name: 'صيانة' },
  { key: 'rent', grp: 'other', name: 'إيجار المبنى' },
  { key: 'marketing', grp: 'other', name: 'دعاية وإعلان' },
  { key: 'fees', grp: 'other', name: 'رسوم وتراخيص' },
  { key: 'transport', grp: 'other', name: 'نقل ومواصلات' },
  { key: 'other', grp: 'other', name: 'أخرى' },
];

export const presetOf = (key: string) => PRESET_TYPES.find((t) => t.key === key) ?? null;

/** The first accounts' categories, and where each now belongs. */
export const LEGACY: Record<string, [Group, string]> = {
  food: ['products', 'catering'],
  supplies: ['products', 'supplies'],
  utilities: ['other', 'utilities'],
  maintenance: ['other', 'maintenance'],
  rent: ['other', 'rent'],
  wages: ['staff', 'salaries'],
  marketing: ['other', 'marketing'],
  other: ['other', 'other'],
};

/** The nearest first-accounts category of a group and type, for the apps that know only those. */
export function legacyCategory(grp: Group, type: string): string {
  if (type === 'catering') return 'food';
  if (grp === 'products') return 'supplies';
  if (grp === 'staff') return 'wages';
  if (['utilities', 'electricity', 'water', 'gas', 'internet', 'fuel'].includes(type)) return 'utilities';
  if (type === 'maintenance' || type === 'rent' || type === 'marketing') return type;
  return 'other';
}
