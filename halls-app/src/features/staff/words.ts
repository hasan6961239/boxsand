import * as Crypto from 'expo-crypto';

import { fmtClockAt, fmtRange } from '@/data/format';
import type { Perm, Shift, ShiftStatus, StaffJob } from '@/data/model';

/** The same words as the owners' web page, so both read alike. */
export const JOBS: Record<StaffJob, string> = {
  manager: 'مدير',
  reception: 'استقبال وحجوزات',
  accountant: 'محاسب',
  waiter: 'ضيافة (نادل أو مضيفة)',
  kitchen: 'مطبخ',
  cleaning: 'نظافة',
  security: 'حراسة',
  other: 'أخرى',
};

export const JOB_ORDER = Object.keys(JOBS) as StaffJob[];

/** What each job usually needs; the owner can change it for each person. */
export const JOB_PERMS: Partial<Record<StaffJob, Perm[]>> = {
  manager: ['bookings', 'decide', 'manual', 'staff'],
  reception: ['bookings', 'manual'],
  accountant: ['bookings', 'accounts'],
  kitchen: ['food'],
};

/** The permissions the owner can give, in the order they are shown, with what each opens. */
export const PERM_TEXT: { perm: Perm; label: string; hint: string }[] = [
  { perm: 'bookings', label: 'يرى الحجوزات والتقويم', hint: 'بيانات الزبائن وهواتفهم والإيصالات.' },
  { perm: 'decide', label: 'يقبل الطلبات ويرفضها', hint: 'وتصله رنّة الطلبات وتنبيهاتها، ويسجّل إرجاع العربون.' },
  { perm: 'manual', label: 'يضيف حجوزات الهاتف ويغلق الأيام', hint: '' },
  { perm: 'settings', label: 'يعدّل إعدادات الصالة', hint: 'الصور والوصف والفترات والأسعار والعروض. طرق الدفع تبقى لك وحدك.' },
  { perm: 'staff', label: 'ينظّم الموظفين والحضور', hint: 'يوزّعهم على المناسبات ويسجّل حضورهم، ويضيف موظفين بلا حساب دخول.' },
  { perm: 'food', label: 'يدير الأكل والمخزن', hint: 'قائمة الأصناف والمتعهدين، وأكل كل مناسبة ومواعيده، ودخول المخزن وخروجه.' },
  { perm: 'accounts', label: 'يدير الحسابات', hint: 'دفعات الزبائن والمصروفات والفواتير والتقارير، ويسجّل دفع الأجور.' },
];

export const permLabel = (p: Perm) => PERM_TEXT.find((x) => x.perm === p)?.label ?? p;

export const SHIFT_LABEL: Record<ShiftStatus, string> = { planned: 'لم يُسجَّل', present: 'حاضر', late: 'متأخر', absent: 'غائب' };
export const SHIFT_TONE: Record<ShiftStatus, 'neutral' | 'green' | 'amber' | 'red'> = { planned: 'neutral', present: 'green', late: 'amber', absent: 'red' };

export const came = (t: Pick<Shift, 'status'>) => t.status === 'present' || t.status === 'late';

/** "موظف واحد"، "موظفان"، "3 موظفين"، "11 موظفاً" */
export const peopleText = (n: number) => (n === 1 ? 'موظف واحد' : n === 2 ? 'موظفان' : n <= 10 ? `${n} موظفين` : `${n} موظفاً`);

/** What a shift is for: its booking, or work with no booking. */
export function shiftWhat(t: Shift): string {
  if (!t.booking) return 'عمل بلا حجز';
  const b = t.booking;
  const slot = b.slotLabel || (b.startMin !== null && b.endMin !== null ? fmtRange(b.startMin, b.endMin) : '');
  return [b.eventType || 'مناسبة', b.customerName, slot].filter(Boolean).join(' · ');
}

export const timeOf = (at: number | null) => (at ? fmtClockAt(at) : '—');

const ABC = 'abcdefghjkmnpqrstuvwxyz23456789';

/** A password to hand to an employee: easy to read out, nothing that looks like something else. */
export function suggestPassword(): string {
  return Array.from(Crypto.getRandomBytes(10), (n) => ABC[n % ABC.length]).join('');
}

/** Latin letters, digits, dot, dash and underscore, as the server accepts them. */
export const USERNAME = /^[a-z0-9][a-z0-9._-]{2,29}$/;
export const MIN_PASSWORD = 8;
