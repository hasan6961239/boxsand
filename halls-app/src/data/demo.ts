/**
 * On-device implementation of the Api contract, used until the real backend is
 * connected. It enforces the same booking rules the server will enforce, so
 * screens behave identically after the switch.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { MAX_ACTIVE_HOLDS } from '@/config';
import { addDays, daysBetween, eachDay, todayISO } from './dates';
import { fmtDate } from './format';
import {
  CITIES,
  DEMO_CUSTOMER,
  DEMO_OWNER,
  HALLS,
  makeCode,
  seedBookings,
  seedDemoCustomerBookings,
  seedOwnerInbox,
  slotPrice,
} from './seed';
import {
  ApiError,
  type Api,
  type Block,
  type Booking,
  type DayAvailability,
  type DayState,
  type Hall,
  type HallSummary,
  type ISO,
  type Notice,
  type SlotState,
  type User,
} from './types';

const KEY = 'farahna.demo.v1';
const LOOKAHEAD_DAYS = 120;
const RESEED_AFTER_DAYS = 10;

type DB = {
  v: 1;
  seededOn: ISO;
  users: Record<string, User>;
  sessionUserId: string | null;
  bookings: Booking[];
  blocks: Block[];
  favorites: Record<string, string[]>;
  hallPatches: Record<string, Partial<Hall>>;
  notices: Notice[];
};

let db: DB | null = null;
let loading: Promise<DB> | null = null;

const uid = (p: string) => `${p}-${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;

const isSeedBooking = (b: Booking) => b.id.startsWith('s-');

function freshSeed(keep?: DB): DB {
  const now = Date.now();
  const { bookings, blocks } = seedBookings(now);
  const kept = keep ? keep.bookings.filter((b) => !isSeedBooking(b)) : [];
  // A locally created booking wins over a regenerated seed booking for the same slot.
  const keptKeys = new Set(kept.filter(isActive).map(slotKey));
  const seeded = bookings.filter((b) => !keptKeys.has(slotKey(b)));
  const all = [...seeded, ...kept];
  const taken = new Set(all.filter(isActive).map(slotKey));
  all.push(...seedOwnerInbox(now, taken));
  if (!keep) all.push(...seedDemoCustomerBookings(now, taken));
  return {
    v: 1,
    seededOn: todayISO(),
    users: keep?.users ?? { [DEMO_CUSTOMER.id]: DEMO_CUSTOMER, [DEMO_OWNER.id]: DEMO_OWNER },
    sessionUserId: keep?.sessionUserId ?? null,
    bookings: all,
    blocks: [...blocks, ...(keep ? keep.blocks.filter((b) => b.reason !== 'صيانة') : [])],
    favorites: keep?.favorites ?? { [DEMO_CUSTOMER.id]: ['h2', 'h6'] },
    hallPatches: keep?.hallPatches ?? {},
    notices:
      keep?.notices ??
      [
        {
          id: 'n-1',
          userId: DEMO_CUSTOMER.id,
          title: 'تم تأكيد حجزك',
          body: 'أكّدت صالة قصر الياسمين استلام العربون. موعدكم محفوظ.',
          at: now - 8 * 86_400_000,
          bookingId: 'd-confirmed',
          read: true,
        },
        {
          id: 'n-2',
          userId: DEMO_CUSTOMER.id,
          title: 'حجزك المبدئي بانتظار العربون',
          body: 'حوّل العربون وارفع الإيصال قبل انتهاء المهلة حتى لا يُلغى الحجز.',
          at: now - 17 * 3_600_000,
          bookingId: 'd-hold',
          read: false,
        },
      ],
  };
}

async function load(): Promise<DB> {
  if (db) return db;
  if (!loading) {
    loading = (async () => {
      let next: DB | null = null;
      try {
        const raw = await AsyncStorage.getItem(KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as DB;
          if (parsed?.v === 1) {
            next = daysBetween(parsed.seededOn, todayISO()) > RESEED_AFTER_DAYS ? freshSeed(parsed) : parsed;
          }
        }
      } catch {
        // Corrupt or unavailable storage: fall through to a fresh seed.
      }
      db = next ?? freshSeed();
      await save();
      return db;
    })();
  }
  return loading;
}

async function save() {
  if (!db) return;
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    // Storage full or blocked (private browsing). The session still works in memory.
  }
}

/* ───────────── rules ───────────── */

function isActive(b: Booking) {
  return b.status === 'tentative' || b.status === 'review' || b.status === 'confirmed';
}

function slotKey(b: { hallId: string; date: ISO; slotId: string }) {
  return `${b.hallId}|${b.date}|${b.slotId}`;
}

/** Unpaid holds lapse on their own; nobody has to cancel them. */
function sweep(d: DB) {
  const now = Date.now();
  let changed = false;
  for (const b of d.bookings) {
    if (b.status === 'tentative' && b.expiresAt !== null && b.expiresAt < now) {
      b.status = 'expired';
      changed = true;
      if (b.userId && d.users[b.userId]) {
        pushNotice(d, b.userId, 'انتهت مهلة الحجز المبدئي', `لم يصل العربون في الوقت المحدد، فأُتيح يوم ${fmtDate(b.date)} للحجز من جديد.`, b.id);
      }
    }
  }
  return changed;
}

function pushNotice(d: DB, userId: string, title: string, body: string, bookingId?: string) {
  d.notices.unshift({ id: uid('n'), userId, title, body, at: Date.now(), bookingId, read: false });
}

function hallOf(d: DB, id: string): Hall {
  const base = HALLS.find((h) => h.id === id);
  if (!base) throw new ApiError('NOT_FOUND', 'هذه الصالة غير موجودة.');
  const hall = { ...base, ...d.hallPatches[id] };
  const rated = d.bookings.filter((b) => b.hallId === id && b.rating);
  if (rated.length) {
    const sum = base.rating * base.ratingCount + rated.reduce((s, b) => s + (b.rating ?? 0), 0);
    hall.ratingCount = base.ratingCount + rated.length;
    hall.rating = Math.round((sum / hall.ratingCount) * 10) / 10;
  }
  return hall;
}

function slotState(d: DB, hallId: string, date: ISO, slotId: string): SlotState {
  if (d.blocks.some((b) => b.hallId === hallId && b.date === date && (b.slotId === null || b.slotId === slotId))) {
    return 'blocked';
  }
  const b = d.bookings.find((x) => x.hallId === hallId && x.date === date && x.slotId === slotId && isActive(x));
  if (!b) return 'free';
  return b.status === 'confirmed' ? 'booked' : 'tentative';
}

function dayOf(d: DB, hall: Hall, date: ISO, today: ISO): DayAvailability {
  const slots: Record<string, SlotState> = {};
  for (const s of hall.slots) slots[s.id] = slotState(d, hall.id, date, s.id);
  const states = Object.values(slots);
  let state: DayState;
  if (date < today) state = 'past';
  else if (states.every((s) => s === 'free')) state = 'free';
  else if (states.some((s) => s === 'free')) state = 'partial';
  else if (states.some((s) => s === 'tentative')) state = 'tentative';
  else if (states.every((s) => s === 'blocked')) state = 'blocked';
  else state = 'booked';
  return { date, state, slots };
}

const hasFree = (a: DayAvailability) => a.state === 'free' || a.state === 'partial';

function currentUser(d: DB): User | null {
  return d.sessionUserId ? d.users[d.sessionUserId] ?? null : null;
}

function requireMember(d: DB): User {
  const u = currentUser(d);
  if (!u || u.isGuest) throw new ApiError('AUTH', 'سجّل دخولك أولاً لإتمام هذه الخطوة.');
  return u;
}

function requireOwner(d: DB, hallId: string): User {
  const u = requireMember(d);
  if (!u.hallIds.includes(hallId)) throw new ApiError('FORBIDDEN', 'هذا الحساب لا يملك صلاحية إدارة هذه الصالة.');
  return u;
}

function findBooking(d: DB, id: string): Booking {
  const b = d.bookings.find((x) => x.id === id);
  if (!b) throw new ApiError('NOT_FOUND', 'لم نعثر على هذا الحجز.');
  return b;
}

/** A customer may read their own bookings; an owner may read their hall's. */
function assertCanRead(d: DB, b: Booking) {
  const u = currentUser(d);
  if (u && (b.userId === u.id || u.hallIds.includes(b.hallId))) return;
  throw new ApiError('FORBIDDEN', 'لا يمكنك عرض هذا الحجز.');
}

const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v));

/* ───────────── adapter ───────────── */

export const demoApi: Api = {
  async getSession() {
    const d = await load();
    return currentUser(d);
  },

  async signInWithProvider(provider) {
    const d = await load();
    // Demo: every social button opens the same sample account.
    d.users[DEMO_CUSTOMER.id] = { ...(d.users[DEMO_CUSTOMER.id] ?? DEMO_CUSTOMER), provider };
    d.sessionUserId = DEMO_CUSTOMER.id;
    await save();
    return d.users[DEMO_CUSTOMER.id];
  },

  async signInWithEmail(email, password) {
    const d = await load();
    const mail = email.trim().toLowerCase();
    const u = Object.values(d.users).find((x) => x.email?.toLowerCase() === mail);
    if (!u) throw new ApiError('NO_ACCOUNT', 'لا يوجد حساب بهذا البريد. أنشئ حساباً جديداً.');
    if (password.length < 6) throw new ApiError('BAD_PASSWORD', 'كلمة المرور غير صحيحة.');
    d.sessionUserId = u.id;
    await save();
    return u;
  },

  async signUpWithEmail(name, email, password) {
    const d = await load();
    const mail = email.trim().toLowerCase();
    if (Object.values(d.users).some((x) => x.email?.toLowerCase() === mail)) {
      throw new ApiError('EXISTS', 'يوجد حساب بهذا البريد. سجّل دخولك بدلاً من ذلك.');
    }
    if (password.length < 6) throw new ApiError('WEAK', 'كلمة المرور يجب ألا تقل عن 6 أحرف.');
    const u: User = { id: uid('u'), name: name.trim(), email: mail, provider: 'email', isGuest: false, hallIds: [] };
    d.users[u.id] = u;
    d.sessionUserId = u.id;
    await save();
    return u;
  },

  async continueAsGuest() {
    const d = await load();
    const u: User = { id: 'u-guest', name: 'زائر', provider: 'guest', isGuest: true, hallIds: [] };
    d.users[u.id] = u;
    d.sessionUserId = u.id;
    await save();
    return u;
  },

  async signInDemoOwner() {
    const d = await load();
    d.users[DEMO_OWNER.id] = d.users[DEMO_OWNER.id] ?? DEMO_OWNER;
    d.sessionUserId = DEMO_OWNER.id;
    await save();
    return d.users[DEMO_OWNER.id];
  },

  async signOut() {
    const d = await load();
    d.sessionUserId = null;
    await save();
  },

  async updateProfile(patch) {
    const d = await load();
    const u = requireMember(d);
    if (patch.name !== undefined) u.name = patch.name.trim();
    if (patch.phone !== undefined) u.phone = patch.phone.replace(/[\s-]/g, '');
    await save();
    return { ...u };
  },

  async deleteAccount() {
    const d = await load();
    const u = requireMember(d);
    // Free any dates the account was holding, then drop everything tied to it.
    for (const b of d.bookings) {
      if (b.userId === u.id && (b.status === 'tentative' || b.status === 'review')) b.status = 'cancelled';
    }
    d.bookings = d.bookings.filter((b) => b.userId !== u.id || b.status === 'confirmed');
    for (const b of d.bookings) {
      if (b.userId === u.id) b.userId = null;
    }
    delete d.favorites[u.id];
    d.notices = d.notices.filter((n) => n.userId !== u.id);
    delete d.users[u.id];
    d.sessionUserId = null;
    await save();
  },

  async listCities() {
    return CITIES;
  },

  async listHalls(q) {
    const d = await load();
    if (sweep(d)) await save();
    const today = todayISO();
    const text = q.text?.trim();
    const out: HallSummary[] = [];
    for (const base of HALLS) {
      const hall = hallOf(d, base.id);
      if (!hall.published) continue;
      if (q.cityId && hall.cityId !== q.cityId) continue;
      if (q.audience && q.audience !== 'all' && hall.audience !== q.audience && hall.audience !== 'both') continue;
      if (text && !`${hall.name} ${hall.area}`.includes(text)) continue;
      let nextFree: ISO | null = null;
      for (let i = 0; i < LOOKAHEAD_DAYS; i++) {
        const date = addDays(today, i);
        if (hasFree(dayOf(d, hall, date, today))) {
          nextFree = date;
          break;
        }
      }
      out.push({
        ...hall,
        fromPrice: Math.min(...hall.slots.map((s) => s.price)),
        nextFree,
        freeOnDate: q.date ? hasFree(dayOf(d, hall, q.date, today)) : undefined,
      });
    }
    out.sort((a, b) => {
      if (q.date && a.freeOnDate !== b.freeOnDate) return a.freeOnDate ? -1 : 1;
      return Number(!!b.featured) - Number(!!a.featured) || b.rating - a.rating;
    });
    return out;
  },

  async getHall(id) {
    const d = await load();
    return hallOf(d, id);
  },

  async getAvailability(hallId, from, to) {
    const d = await load();
    if (sweep(d)) await save();
    const hall = hallOf(d, hallId);
    const today = todayISO();
    return eachDay(from, to).map((date) => dayOf(d, hall, date, today));
  },

  async countFreeHalls(cityId, dates) {
    const d = await load();
    const today = todayISO();
    const halls = HALLS.map((h) => hallOf(d, h.id)).filter((h) => h.published && h.cityId === cityId);
    const out: Record<ISO, number> = {};
    for (const date of dates) out[date] = halls.filter((h) => hasFree(dayOf(d, h, date, today))).length;
    return out;
  },

  async listFavorites() {
    const d = await load();
    const u = currentUser(d);
    return u ? d.favorites[u.id] ?? [] : [];
  },

  async toggleFavorite(hallId) {
    const d = await load();
    const u = requireMember(d);
    const cur = d.favorites[u.id] ?? [];
    d.favorites[u.id] = cur.includes(hallId) ? cur.filter((x) => x !== hallId) : [hallId, ...cur];
    await save();
    return d.favorites[u.id];
  },

  async createBooking(input) {
    const d = await load();
    sweep(d);
    const u = requireMember(d);
    const hall = hallOf(d, input.hallId);
    if (input.date < todayISO()) throw new ApiError('PAST', 'لا يمكن الحجز في تاريخ مضى.');
    if (!hall.slots.some((s) => s.id === input.slotId)) throw new ApiError('BAD_SLOT', 'هذه الفترة غير متوفرة في الصالة.');
    // The one rule that must never break: a slot belongs to one active booking.
    if (slotState(d, hall.id, input.date, input.slotId) !== 'free') {
      throw new ApiError('SLOT_TAKEN', 'سبقك أحدهم إلى هذا الموعد قبل لحظات. اختر يوماً آخر.');
    }
    const holds = d.bookings.filter((b) => b.userId === u.id && b.status === 'tentative').length;
    if (holds >= MAX_ACTIVE_HOLDS) {
      throw new ApiError('TOO_MANY_HOLDS', `لديك ${holds} حجز مبدئي بانتظار العربون. أكمل أحدها أو ألغه قبل حجز موعد جديد.`);
    }
    const now = Date.now();
    const b: Booking = {
      id: uid('b'),
      code: makeCode(`${u.id}${now}`),
      hallId: hall.id,
      userId: u.id,
      date: input.date,
      slotId: input.slotId,
      status: 'tentative',
      eventType: input.eventType,
      guests: input.guests,
      customerName: input.customerName.trim(),
      customerPhone: input.customerPhone.replace(/[\s-]/g, ''),
      notes: input.notes?.trim() || undefined,
      price: slotPrice(hall, input.slotId, input.date),
      deposit: hall.deposit,
      createdAt: now,
      expiresAt: now + hall.holdHours * 3_600_000,
      source: 'app',
    };
    d.bookings.push(b);
    if (!u.phone) u.phone = b.customerPhone;
    pushNotice(d, u.id, 'تم حفظ حجزك المبدئي', `${hall.name} — ${fmtDate(b.date)}. حوّل العربون وارفع الإيصال لتأكيد الحجز.`, b.id);
    await save();
    return clone(b);
  },

  async listMyBookings() {
    const d = await load();
    if (sweep(d)) await save();
    const u = currentUser(d);
    if (!u) return [];
    return clone(d.bookings.filter((b) => b.userId === u.id).sort((a, b) => (a.date < b.date ? -1 : 1)));
  },

  async getBooking(id) {
    const d = await load();
    if (sweep(d)) await save();
    const b = findBooking(d, id);
    assertCanRead(d, b);
    return clone(b);
  },

  async submitReceipt(id, receipt) {
    const d = await load();
    sweep(d);
    const u = requireMember(d);
    const b = findBooking(d, id);
    if (b.userId !== u.id) throw new ApiError('FORBIDDEN', 'لا يمكنك تعديل هذا الحجز.');
    if (b.status === 'expired') throw new ApiError('EXPIRED', 'انتهت مهلة هذا الحجز المبدئي. احجز الموعد من جديد إن كان ما زال متاحاً.');
    if (b.status !== 'tentative' && b.status !== 'review') throw new ApiError('STATE', 'لا يمكن إرسال إيصال لهذا الحجز.');
    if (!receipt.reference?.trim() && !receipt.imageUri) {
      throw new ApiError('EMPTY', 'أدخل رقم الحوالة أو أرفق صورة الإيصال.');
    }
    b.receipt = { ...receipt, reference: receipt.reference?.trim() || undefined, at: Date.now() };
    b.status = 'review';
    b.expiresAt = null;
    pushNotice(d, u.id, 'وصلنا إيصالك', 'أرسلنا الإيصال إلى الصالة. سيصلك إشعار عند تأكيد الحجز.', b.id);
    await save();
    return clone(b);
  },

  async cancelBooking(id) {
    const d = await load();
    const u = requireMember(d);
    const b = findBooking(d, id);
    if (b.userId !== u.id) throw new ApiError('FORBIDDEN', 'لا يمكنك تعديل هذا الحجز.');
    if (b.status === 'confirmed') {
      throw new ApiError('CONFIRMED', 'الحجز المؤكد يُلغى بالتواصل مع الصالة مباشرة، وفق سياسة الإلغاء.');
    }
    if (b.status !== 'tentative' && b.status !== 'review') throw new ApiError('STATE', 'هذا الحجز غير نشط.');
    b.status = 'cancelled';
    b.expiresAt = null;
    await save();
    return clone(b);
  },

  async rateBooking(id, stars) {
    const d = await load();
    const u = requireMember(d);
    const b = findBooking(d, id);
    if (b.userId !== u.id) throw new ApiError('FORBIDDEN', 'لا يمكنك تقييم هذا الحجز.');
    if (b.status !== 'confirmed' || b.date >= todayISO()) throw new ApiError('STATE', 'يمكن التقييم بعد انتهاء المناسبة.');
    b.rating = Math.max(1, Math.min(5, Math.round(stars)));
    await save();
    return clone(b);
  },

  async listHallBookings(hallId) {
    const d = await load();
    if (sweep(d)) await save();
    requireOwner(d, hallId);
    return clone(d.bookings.filter((b) => b.hallId === hallId).sort((a, b) => (a.date < b.date ? -1 : 1)));
  },

  async decideBooking(id, decision, note) {
    const d = await load();
    sweep(d);
    const b = findBooking(d, id);
    requireOwner(d, b.hallId);
    const hall = hallOf(d, b.hallId);
    if (decision === 'confirm') {
      if (b.status !== 'tentative' && b.status !== 'review') throw new ApiError('STATE', 'لا يمكن تأكيد هذا الحجز في حالته الحالية.');
      b.status = 'confirmed';
      b.expiresAt = null;
      if (b.userId) pushNotice(d, b.userId, 'تم تأكيد حجزك', `أكّدت ${hall.name} استلام العربون. موعدكم ${fmtDate(b.date)} محفوظ.`, b.id);
    } else if (decision === 'reject') {
      if (b.status !== 'review' && b.status !== 'tentative') throw new ApiError('STATE', 'لا يمكن رفض هذا الحجز في حالته الحالية.');
      b.status = 'rejected';
      b.expiresAt = null;
      b.decisionNote = note?.trim() || undefined;
      if (b.userId) pushNotice(d, b.userId, 'لم يُقبل الحجز', note?.trim() || `تعذّر على ${hall.name} تأكيد الحجز. تواصل معهم للتفاصيل.`, b.id);
    } else {
      if (!isActive(b)) throw new ApiError('STATE', 'هذا الحجز غير نشط.');
      b.status = 'cancelled';
      b.expiresAt = null;
      b.decisionNote = note?.trim() || undefined;
      if (b.userId) pushNotice(d, b.userId, 'أُلغي الحجز من طرف الصالة', note?.trim() || `ألغت ${hall.name} حجز يوم ${fmtDate(b.date)}.`, b.id);
    }
    await save();
    return clone(b);
  },

  async createManualBooking(hallId, input) {
    const d = await load();
    sweep(d);
    requireOwner(d, hallId);
    const hall = hallOf(d, hallId);
    if (slotState(d, hallId, input.date, input.slotId) !== 'free') {
      throw new ApiError('SLOT_TAKEN', 'هذا الموعد محجوز أو مغلق. افتحه أولاً أو اختر موعداً آخر.');
    }
    const now = Date.now();
    const b: Booking = {
      id: uid('b'),
      code: makeCode(`${hallId}${now}`),
      hallId,
      userId: null,
      date: input.date,
      slotId: input.slotId,
      status: input.status,
      eventType: input.eventType ?? 'عرس',
      guests: input.guests ?? 0,
      customerName: input.customerName.trim(),
      customerPhone: input.customerPhone.replace(/[\s-]/g, ''),
      notes: input.notes?.trim() || undefined,
      price: slotPrice(hall, input.slotId, input.date),
      deposit: hall.deposit,
      createdAt: now,
      expiresAt: input.status === 'tentative' ? now + hall.holdHours * 3_600_000 : null,
      source: 'manual',
    };
    d.bookings.push(b);
    await save();
    return clone(b);
  },

  async listBlocks(hallId) {
    const d = await load();
    requireOwner(d, hallId);
    return clone(d.blocks.filter((b) => b.hallId === hallId));
  },

  async setBlock(hallId, date, slotId, blocked, reason) {
    const d = await load();
    requireOwner(d, hallId);
    if (blocked) {
      const hall = hallOf(d, hallId);
      const busy = hall.slots.some(
        (s) => (slotId === null || s.id === slotId) && d.bookings.some((b) => b.hallId === hallId && b.date === date && b.slotId === s.id && isActive(b)),
      );
      if (busy) throw new ApiError('HAS_BOOKING', 'يوجد حجز نشط في هذا اليوم. ألغِ الحجز أولاً ثم أغلق اليوم.');
    }
    d.blocks = d.blocks.filter((b) => !(b.hallId === hallId && b.date === date && (slotId === null || b.slotId === slotId || b.slotId === null)));
    if (blocked) d.blocks.push({ hallId, date, slotId, reason: reason?.trim() || undefined });
    await save();
  },

  async updateHall(hallId, patch) {
    const d = await load();
    requireOwner(d, hallId);
    // Identity and ownership are not editable from the owner screen.
    const { id: _id, ownerId: _owner, rating: _r, ratingCount: _rc, cityId: _c, ...safe } = patch;
    d.hallPatches[hallId] = { ...d.hallPatches[hallId], ...safe };
    await save();
    return hallOf(d, hallId);
  },

  async listNotices() {
    const d = await load();
    if (sweep(d)) await save();
    const u = currentUser(d);
    return u ? clone(d.notices.filter((n) => n.userId === u.id)) : [];
  },

  async markNoticesRead() {
    const d = await load();
    const u = currentUser(d);
    if (!u) return;
    for (const n of d.notices) if (n.userId === u.id) n.read = true;
    await save();
  },
};
