import { fmtClock, money, num } from '@/data/format';
import type { FoodCategory, FoodLine, FoodStatus, FoodUnit } from '@/data/model';

/** The same words as the owners' web page, so both read alike. */
export const CATEGORIES: Record<FoodCategory, string> = {
  main: 'الأطباق الرئيسية',
  starter: 'الشوربة والسلطات',
  sweets: 'الحلويات والكيك',
  drinks: 'المشروبات والعصائر',
  hospitality: 'الضيافة (شاي، قهوة، تمر)',
  other: 'أخرى',
};
export const CATEGORY_ORDER = Object.keys(CATEGORIES) as FoodCategory[];

/** What one price is for. */
export const UNITS: Record<FoodUnit, string> = {
  person: 'للشخص',
  tray: 'للصينية',
  piece: 'للقطعة',
  kg: 'للكيلو',
  event: 'للمناسبة كلها',
};
export const UNIT_ORDER = Object.keys(UNITS) as FoodUnit[];

/** What the quantity field asks for, in each unit. */
export const QTY_LABEL: Record<FoodUnit, string> = { person: 'عدد الأشخاص', tray: 'عدد الصواني', piece: 'عدد القطع', kg: 'كم كيلو', event: 'العدد' };

/** A quantity in its unit: "200 شخص"، "20 صينية"، "كيكة واحدة للمناسبة". */
export function qtyText(qty: number, unit: FoodUnit): string {
  if (unit === 'event') return qty === 1 ? 'للمناسبة' : `${num(qty)} × للمناسبة`;
  const word = { person: 'شخص', tray: 'صينية', piece: 'قطعة', kg: 'كيلو' }[unit];
  return `${num(qty)} ${word}`;
}

/** "25 د.ل للشخص" */
export const priceText = (price: number, unit: FoodUnit) => `${money(price)} ${UNITS[unit]}`;

export const STATUS_LABEL: Record<FoodStatus, string> = { planned: 'لم يصل', arrived: 'وصل / جاهز', served: 'قُدِّم' };
export const STATUS_TONE: Record<FoodStatus, 'neutral' | 'amber' | 'green'> = { planned: 'neutral', arrived: 'amber', served: 'green' };

/** When it comes and when it goes out, as one line; empty when neither is set. */
export function timesText(l: Pick<FoodLine, 'arriveMin' | 'serveMin'>): string {
  return [l.arriveMin !== null ? `يصل ${fmtClock(l.arriveMin)}` : '', l.serveMin !== null ? `يُقدَّم ${fmtClock(l.serveMin)}` : ''].filter(Boolean).join(' · ');
}

/** "صنف واحد"، "صنفان"، "5 أصناف"، "12 صنفاً" */
export const dishesText = (n: number) => (n === 1 ? 'صنف واحد' : n === 2 ? 'صنفان' : n <= 10 ? `${num(n)} أصناف` : `${num(n)} صنفاً`);

/** Units a store usually counts in, offered as a quick choice. */
export const STORE_UNITS = ['كيلو', 'لتر', 'كرتونة', 'كيس', 'حبة', 'صندوق', 'علبة', 'قارورة'];

/** A store quantity: whole numbers plainly, halves and the like with their decimals. */
export const amountText = (n: number, unit = '') => `${Number.isInteger(n) ? num(n) : n.toFixed(2).replace(/0$/, '')}${unit ? ` ${unit}` : ''}`;

/** What a person typed as a quantity, with Arabic digits or a comma for the decimal point. */
export function parseAmount(v: string): number {
  const latin = v.trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[٫,]/, '.');
  return latin === '' ? NaN : Number(latin);
}

/** Whole dinars or counts typed with any digits. */
export function parseWhole(v: string): number | undefined {
  const latin = v.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/[^\d]/g, '');
  return latin === '' ? undefined : Number(latin);
}
