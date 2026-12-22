/**
 * The app's view of the data, as the server sends it.
 * Times of day are minutes from midnight (840 = 2 p.m.); a slot whose end is
 * not after its start runs past midnight.
 */

import type { AccentId } from '@/theme/accents';

import type { EventPrice, Offer } from './pricing';

/** Calendar day as 'YYYY-MM-DD'. */
export type ISO = string;

export type Audience = 'women' | 'men' | 'both';

export type AmenityId =
  | 'generator'
  | 'ac'
  | 'parking'
  | 'kitchen'
  | 'bridal'
  | 'kosha'
  | 'sound'
  | 'prayer'
  | 'kids'
  | 'access'
  | 'security'
  | 'lighting'
  | 'screens'
  | 'cctv'
  | 'wifi'
  | 'elevator'
  | 'restrooms'
  | 'stage'
  | 'dj'
  | 'flowers'
  | 'catering'
  | 'tables'
  | 'cake'
  | 'photo'
  | 'dressing'
  | 'garden'
  | 'heating'
  | 'fire'
  | 'cleaning'
  | 'waiters'
  | 'private_entrance'
  | 'women_staff'
  | 'valet';

/** The colour a hall chose for its own page. */
export type { AccentId };

/** How a hall sells its time: ready-made periods, or any stretch of hours. */
export type BookingMode = 'periods' | 'hourly';

export type Period = {
  id: string;
  name: string;
  from: number;
  to: number;
  price: number;
  /** Price on the hall's special days (by default Thursday and Friday). */
  specialPrice: number;
  /** Owners only: false for a period switched off (kept, but not offered to customers). */
  enabled?: boolean;
};

export type HourlyRules = {
  openFrom: number;
  openTo: number;
  price: number;
  specialPrice: number;
  minHours: number;
};

export type PaymentMethod = {
  id: string;
  kind: 'bank' | 'wallet';
  /** Bank name, or wallet service name (سداد، موبي كاش…). */
  provider: string;
  holder: string;
  number: string;
};

export type HallPhoto = { id: string; url: string };

/** An occasion a hall prices on its own (عرس، خطوبة، تخرّج…). */
export type EventType = {
  id: string;
  name: string;
  /** The least deposit for this occasion; null (or absent, from an older server) for the hall's own. */
  deposit?: number | null;
};
export type { EventPrice, Offer };

/** What works for a hall now: allowed by the app team and turned on by its owner. */
export type HallFeatures = {
  eventPricing: boolean;
  offers: boolean;
  multiDay: boolean;
  /** Customers are not told which days are taken. Absent from older servers. */
  hideDays?: boolean;
};

export type Hall = {
  id: string;
  cityId: string;
  name: string;
  area: string;
  address: string;
  audience: Audience;
  capacity: number;
  about: string;
  /** Short notes from the hall shown on its page. */
  notes: string;
  accent: AccentId;
  amenities: AmenityId[];
  /** Amenities the hall wrote in its own words, beside the fixed list. */
  extraAmenities: string[];
  photos: HallPhoto[];
  /** The hall's own logo (a full address once read), where the app team allows logos; older servers send none. */
  logo?: string | null;
  bookingMode: BookingMode;
  periods: Period[];
  hourly: HourlyRules;
  /** Weekdays (0 = Sunday) that carry the special price. */
  specialDays: number[];
  deposit: number;
  /** How long an unpaid tentative booking keeps its time. */
  holdHours: number;
  /** Working minutes the hall has to answer once a receipt is sent. */
  respondMinutes: number;
  workFrom: number;
  workTo: number;
  cancellation: string;
  hasWhatsapp: boolean;
  rating: number;
  ratingCount: number;
  published: boolean;
  featured: boolean;
  fromPrice: number;
  /** The dearest a booking can be, over the occasions, periods and special days; absent from older servers. */
  toPrice?: number;
  /** The customer writes how much deposit to transfer; `deposit` is the least. */
  openDeposit?: boolean;
  /** Customers may ask the price of an occasion the hall does not list. */
  askPrice?: boolean;
  /** Absent from servers older than occasion prices and offers. */
  features?: HallFeatures;
  /** The hall's occasions, when it prices them separately; empty otherwise. */
  eventTypes?: EventType[];
  eventPrices?: EventPrice[];
  /** Offers running now or later. */
  offers?: Offer[];
  /** Dishes the hall shows with their prices; only on the hall's own page. */
  menu?: PublicDish[];
};

export type HallSummary = Hall & {
  /** First date that can still be booked, if any in the look-ahead window. */
  nextFree: ISO | null;
  /** Only present when the query asked about a specific date. */
  freeOnDate?: boolean;
};

/** A hall as its own staff see it: contact details and where deposits go. */
export type OwnedHall = Hall & {
  phone: string;
  whatsapp: string | null;
  /** Days before the event at which its customer is reminded of what is left to pay; 0 for never. Absent from older servers. */
  remindDays?: number;
  payments: PaymentMethod[];
  plan: 'trial' | 'monthly' | 'yearly' | 'commission' | 'suspended';
  /** The last day the subscription covers. After it the hall is hidden from customers until it is renewed. */
  planUntil: ISO | null;
  /** What the hall pays per month or year on those plans. */
  planPrice: number;
  /** What the app team allows this hall, and what its owner turned on. */
  allowed?: HallFeatures & { erp: boolean; restReminder?: boolean; eventDeposit?: boolean };
  /** The internal system (employees, attendance) is open for this hall. */
  erp?: boolean;
  options?: HallFeatures;
  /** Every occasion with its own prices, for editing them. */
  eventTypesAll?: (EventType & { prices: { periodId: string | null; price: number; specialPrice: number }[] })[];
  /** Every offer, past ones too. */
  offersAll?: (Offer & { active: boolean })[];
};

export type BookingStatus =
  /** Time is held; the customer has not sent the deposit yet. */
  | 'tentative'
  /** Receipt sent; the hall's phone rings until it accepts or rejects. */
  | 'review'
  | 'confirmed'
  | 'rejected'
  | 'cancelled'
  | 'expired';

export type Booking = {
  id: string;
  /** Short code the customer and the hall can quote to each other. */
  code: string;
  hallId: string;
  /** Null for bookings the hall typed in, and after an account is deleted. */
  userId: string | null;
  date: ISO;
  periodId: string | null;
  /** Period name as it was when booked; empty for hourly bookings. */
  slotLabel: string;
  from: number;
  to: number;
  status: BookingStatus;
  closedBy: 'customer' | 'hall' | 'system' | null;
  eventType: string;
  guests: number;
  /** Who the guests are, when it was asked. */
  guestsKind?: GuestsKind | null;
  customerName: string;
  customerPhone: string;
  notes: string | null;
  price: number;
  deposit: number;
  source: 'app' | 'manual';
  createdAt: number;
  /** Tentative: when the unpaid hold lapses. */
  expiresAt: number | null;
  /** Review: when the hall's time to answer runs out. */
  respondBy: number | null;
  /** `hasImage` is true for any attached file; `file` says whether it is a photo or a PDF. */
  receipt: { reference: string | null; hasImage: boolean; file?: 'image' | 'pdf' | null; methodId: string | null; at: number } | null;
  decisionNote: string | null;
  /** A deposit was sent and the booking did not go through: the hall owes it back. */
  refundDue: boolean;
  refundedAt: number | null;
  /** When the hall accepted it, and with it the deposit. */
  confirmedAt?: number | null;
  /** The hall says the money of the receipt never came: nothing to give back. */
  depositMissing?: boolean;
  /** Called off after it was confirmed: the deposit stays with the hall, unless it chooses to give it back. */
  depositKept?: boolean;
  /**
   * A confirmed booking's money after the deposit, as the hall's accounts have
   * it: what was added to the rent, what was paid since, and what is left
   * (below zero: the customer's money at the hall). Null when not confirmed,
   * or for staff who may not see the accounts.
   */
  account?: { extras: number; paid: number; rest: number } | null;
  rating: number | null;
  /** The hall's occasion, when it prices occasions separately. */
  eventTypeId?: string | null;
  /** The price before an offer; the same as `price` when none applied. For several days, all of them. */
  listPrice?: number;
  /** For a booking of several days `price` and `deposit` are the whole booking's; these are this day's own. */
  dayPrice?: number;
  dayDeposit?: number;
  /** A booking of several days: the first day's id, shared by every day. */
  groupId?: string | null;
  group?: BookingGroup | null;
};

export type GroupDay = Pick<Booking, 'id' | 'date' | 'slotLabel' | 'from' | 'to' | 'price' | 'deposit' | 'status' | 'eventType'> & { listPrice: number };

/** Every day of a booking of several days, with what they come to together. */
export type BookingGroup = { id: string; days: GroupDay[]; price: number; listPrice: number; deposit: number };

/** One booking opened by its customer or the hall, with where to send the deposit. */
export type BookingDetail = Booking & { payments: PaymentMethod[] };

export type SlotState = 'free' | 'tentative' | 'booked' | 'blocked';

export type DayState = 'free' | 'partial' | 'tentative' | 'booked' | 'blocked' | 'past';

export type DayAvailability = {
  date: ISO;
  state: DayState;
  /** Periods mode: the state of each period. */
  periods: Record<string, SlotState>;
  /** Hourly mode: taken stretches, in minutes from this day's midnight. */
  busy: { from: number; to: number; state: 'tentative' | 'booked' }[];
};

export type User = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  photoUrl: string | null;
  provider: string;
  role: 'customer' | 'admin';
  /** Halls this account manages. Non-empty means the owner side is available. */
  hallIds: string[];
  /** For an employee's account: the hall, the job and what the owner allows. Null for everyone else. */
  staff?: StaffLink | null;
};

/** What an employee may do at the hall. The owner decides; 'decide' and 'manual' include 'bookings'. */
export type Perm = 'bookings' | 'decide' | 'manual' | 'settings' | 'staff' | 'food' | 'accounts';

export type StaffJob = 'manager' | 'reception' | 'accountant' | 'waiter' | 'kitchen' | 'cleaning' | 'security' | 'other';

/** The hall an employee account belongs to. */
export type StaffLink = { id: string; hallId: string; hallName: string; name: string; job: StaffJob; perms: Perm[] };

/** One of a hall's employees, as the owner manages them. */
export type StaffMember = {
  id: string;
  name: string;
  phone: string | null;
  job: StaffJob;
  perms: Perm[];
  /** The usual pay for one occasion, in dinars. */
  wage: number;
  active: boolean;
  notes: string;
  /** Null: a record only, with no way into the app. */
  username: string | null;
  lastSeenAt: number | null;
  /** Days worked (present or late), and the wages for those not marked paid yet. */
  shifts: number;
  due: number;
};

/** Leaving a field out leaves it as it is. Login fields and permissions are for the owner only. */
export type StaffInput = Partial<{
  name: string;
  phone: string;
  job: StaffJob;
  wage: number;
  notes: string;
  active: boolean;
  perms: Perm[];
  username: string;
  password: string;
  removeLogin: boolean;
}>;

export type ShiftStatus = 'planned' | 'present' | 'late' | 'absent';

/** One employee on one day of work, for a booking or not. */
export type Shift = {
  id: string;
  staffId: string;
  staffName: string;
  job: StaffJob;
  date: ISO;
  task: string;
  status: ShiftStatus;
  checkIn: number | null;
  checkOut: number | null;
  wage: number;
  paid: boolean;
  note: string;
  bookingId: string | null;
  booking: {
    code: string | null;
    customerName: string | null;
    eventType: string | null;
    slotLabel: string | null;
    startMin: number | null;
    endMin: number | null;
    status: string | null;
    guests: number | null;
  } | null;
};

export type ShiftPatch = Partial<{ status: ShiftStatus; checkOut: boolean; task: string; note: string; wage: number; paid: boolean }>;

/* ───────────── food and hospitality (the internal system) ───────────── */

export type FoodCategory = 'main' | 'starter' | 'sweets' | 'drinks' | 'hospitality' | 'other';
/** What one price is for: a guest, a tray, a piece, a kilo, or the whole event. */
export type FoodUnit = 'person' | 'tray' | 'piece' | 'kg' | 'event';
export type FoodStatus = 'planned' | 'arrived' | 'served';

export type PublicDish = { id: string; name: string; category: FoodCategory; unit: FoodUnit; price: number };

export type Caterer = { id: string; name: string; phone: string | null; notes: string; active: boolean };

export type MenuItem = {
  id: string;
  name: string;
  category: FoodCategory;
  unit: FoodUnit;
  /** Dinars for one unit, as the customer pays. */
  price: number;
  /** Dinars for one unit, as the hall pays. */
  cost: number;
  /** Null: made in the hall's own kitchen. */
  catererId: string | null;
  /** Shown with its price on the hall's page. */
  public: boolean;
  active: boolean;
};

export type MenuItemInput = Partial<Omit<MenuItem, 'id'>>;

/** One dish of one event, copied from the menu when added. */
export type FoodLine = {
  id: string;
  bookingId: string;
  itemId: string | null;
  name: string;
  category: FoodCategory;
  unit: FoodUnit;
  qty: number;
  price: number;
  cost: number;
  catererId: string | null;
  catererName: string | null;
  /** Minutes of the day. */
  arriveMin: number | null;
  serveMin: number | null;
  status: FoodStatus;
  arrivedAt: number | null;
  servedAt: number | null;
  note: string;
};

export type FoodLinePatch = Partial<{
  name: string;
  qty: number;
  price: number;
  cost: number;
  catererId: string | null;
  arriveMin: number | null;
  serveMin: number | null;
  status: FoodStatus;
  note: string;
}>;

export type NewFoodLine = { itemId?: string; name?: string; category?: FoodCategory; unit?: FoodUnit; qty?: number; price?: number; cost?: number; catererId?: string | null };

/** A booking as the kitchen sees it (no phone number), with what it is served. */
export type BookingFood = {
  booking: {
    id: string;
    code: string;
    date: ISO;
    slotLabel: string;
    startMin: number;
    endMin: number;
    status: BookingStatus;
    eventType: string;
    guests: number;
    guestsActual: number | null;
    customerName: string;
    foodNotes: string;
  };
  lines: FoodLine[];
  totals: { price: number; cost: number };
};

export type StoreItem = { id: string; name: string; unit: string; qty: number; minQty: number; notes: string; active: boolean; low: boolean };

export type StoreMove = {
  id: string;
  itemId: string;
  itemName: string;
  unit: string;
  kind: 'in' | 'out';
  qty: number;
  cost: number | null;
  party: string;
  bookingId: string | null;
  booking: { code: string; customerName: string } | null;
  date: ISO;
  note: string;
  byName: string;
  at: number;
};

/* ───────────── the hall's accounts ───────────── */

export type PayMethod = 'cash' | 'transfer' | 'card' | 'cheque' | 'other';
export type ExpenseCategory = 'food' | 'supplies' | 'utilities' | 'maintenance' | 'rent' | 'wages' | 'marketing' | 'other';

/** A line of a booking's bill: the rent of a day, food sold, or an extra (a negative one is a discount). */
/** 'extra': what the customer asked of the hall besides the food, written on the booking card (the halls' web page). */
/** 'kept': a deposit that stays with the hall after a confirmed booking was called off. */
export type BillLine = { kind: 'rent' | 'food' | 'extra' | 'charge' | 'damage' | 'kept'; id: string | null; label: string; detail: string; amount: number };

/** Money that changed hands: the deposit and its return come from the booking itself (`auto`), the rest was written in. */
export type AccountPayment = { id: string | null; kind: 'deposit' | 'in' | 'refund'; amount: number; method: PayMethod; date: ISO; note: string; byName: string; auto: boolean };

/** One booking's account: every day of it, its bill, what was paid, and what is left. */
export type BookingAccount = {
  booking: {
    id: string;
    code: string;
    customerName: string;
    /** Null for those not allowed to see the hall's customers. */
    customerPhone: string | null;
    eventType: string;
    guests: number;
    guestsKind?: GuestsKind | null;
    status: BookingStatus;
    /** False once the booking is over (cancelled, rejected…): it owes no rent then. */
    live: boolean;
    date: ISO;
    days: { id: string; date: ISO; slotLabel: string; startMin: number; endMin: number; status: BookingStatus; price: number }[];
  };
  lines: BillLine[];
  payments: AccountPayment[];
  /** `remaining` below zero: the customer's money at the hall. */
  totals: { rent: number; food: number; extras?: number; charges: number; bill: number; paid: number; remaining: number };
  /** A deposit the hall must still give back. */
  depositOwed: number;
};

export type Expense = {
  id: string;
  category: ExpenseCategory;
  amount: number;
  date: ISO;
  party: string;
  note: string;
  bookingId: string | null;
  booking: { code: string; customerName: string } | null;
  byName: string;
  at: number;
};
export type ExpenseInput = { category: ExpenseCategory; amount: number; date?: ISO; party?: string; note?: string; bookingId?: string | null };

/** What a stretch of days took and spent. Wages paid in attendance and store purchases are counted from their own records. */
export type Expenses = { items: Expense[]; wages: { amount: number; shifts: number }; store: { amount: number; moves: number }; total: number };

export type AccountsReport = {
  from: ISO;
  to: ISO;
  /** What confirmed events in these days are worth, by the day of the event. */
  sales: { rent: number; food: number; charges: number; events: number; total: number };
  /** Money in and back out, by the day it changed hands. */
  received: { deposits: number; payments: number; refunds: number; total: number };
  spent: { byCategory: Record<ExpenseCategory, number>; wages: number; store: number; total: number };
  net: number;
  months: { month: string; sales: number; received: number; spent: number }[];
  /** Owed today, whatever the days asked for. */
  dues: {
    customers: { bookingId: string; code: string; customerName: string; date: ISO; bill: number; remaining: number }[];
    customersTotal: number;
    refunds: { bookingId: string; code: string; customerName: string; date: ISO; amount: number }[];
    wages: number;
    wageShifts: number;
  };
};

export type City = { id: string; name: string; live: boolean };

export type Notice = {
  id: string;
  /** 'ring' asks the hall for an answer and keeps alerting until it gives one. */
  kind: 'info' | 'ring';
  title: string;
  body: string;
  bookingId: string | null;
  /** The price request it is about, when there is no booking yet. */
  requestId?: string | null;
  read: boolean;
  at: number;
};

export type Block = { id: string; date: ISO; periodId: string | null; reason: string | null };

/** A customer opening the hall's number, as shown to the hall. */
export type ContactEvent = { id: string; kind: 'reveal' | 'call' | 'whatsapp'; at: number; name: string; phone: string | null };

export type Contact = { phone: string; whatsapp: string | null };

/** Either a period, or a stretch of hours, depending on the hall's mode. */
export type SlotChoice = { periodId: string } | { from: number; to: number };

export type NewBooking = SlotChoice & {
  hallId: string;
  date: ISO;
  eventType: string;
  eventTypeId?: string;
  /** Several days at once, each with its occasion; the slot is the same every day. */
  days?: { date: ISO; eventTypeId?: string; eventType?: string }[];
  guests: number;
  guestsKind?: GuestsKind;
  /** What the customer will transfer, where the hall lets them say. */
  deposit?: number;
  customerName: string;
  customerPhone: string;
  notes?: string;
};

export type GuestsKind = 'men' | 'women';

/**
 * An occasion the hall has no price for: the customer asks, the hall answers
 * with a price, and the customer books at it. No date is held meanwhile.
 */
export type PriceRequest = {
  id: string;
  hallId: string;
  hallName: string;
  date: ISO;
  slotLabel: string;
  from: number;
  to: number;
  eventName: string;
  guests: number;
  guestsKind: GuestsKind | null;
  customerName: string;
  customerPhone: string;
  notes: string | null;
  status: 'pending' | 'priced' | 'declined' | 'booked' | 'cancelled' | 'expired';
  price: number | null;
  /** The least deposit at that price. */
  minDeposit: number | null;
  note: string;
  answeredAt: number | null;
  priceUntil: number | null;
  bookingId: string | null;
  createdAt: number;
};

export type NewPriceRequest = Omit<NewBooking, 'eventType' | 'eventTypeId' | 'days' | 'deposit'> & { eventName: string };

export type ManualBooking = SlotChoice & {
  date: ISO;
  eventType?: string;
  eventTypeId?: string;
  customerName: string;
  customerPhone: string;
  status: 'tentative' | 'confirmed';
  notes?: string;
};

/** What a hall's own staff may change. Omitted fields are left as they are. */
export type HallSettings = Partial<{
  about: string;
  notes: string;
  cancellation: string;
  accent: AccentId;
  amenities: AmenityId[];
  extraAmenities: string[];
  capacity: number;
  phone: string;
  whatsapp: string;
  deposit: number;
  holdHours: number;
  remindDays: number;
  workFrom: number;
  workTo: number;
  specialDays: number[];
  bookingMode: BookingMode;
  hourly: Partial<HourlyRules>;
  /** The full list: periods left out are retired. Switched off (`enabled: false`) they stay, but customers cannot book them. */
  periods: (Omit<Period, 'id'> & { id?: string; enabled?: boolean })[];
  /** The owner's switches, within what the app team allows. */
  options: Partial<HallFeatures>;
  /** The full list of occasions with their prices; an empty price uses the period's. */
  eventTypes: { id?: string; name: string; deposit?: number | null; prices: { periodId: string | null; price: number; specialPrice?: number }[] }[];
  /** The full list of offers. */
  offers: (Omit<Offer, 'id'> & { id?: string; active?: boolean })[];
  /** The full list: methods left out are removed. */
  payments: (Omit<PaymentMethod, 'id'> & { id?: string })[];
  published: boolean;
}>;

/** What the hall says of the deposit while closing a booking. */
export type DepositWord = {
  /** Before confirming: did the money of the receipt come? */
  received?: boolean;
  /** After confirming: the hall chooses to give the deposit back. */
  refund?: boolean;
};

export type HallQuery = {
  cityId?: string;
  audience?: Audience | 'all';
  date?: ISO;
  text?: string;
};

export type ServerConfig = {
  /** Google sign-in is set up on the server. */
  googleReady: boolean;
  /** True only on a local development server: sign-in by e-mail alone, no Google. */
  devLogin: boolean;
  /** Sign-in with a phone number and a password is switched on; the app shows it as "soon" otherwise. */
  phoneLogin?: boolean;
  /** Phone numbers are confirmed by a code sent by SMS. */
  phoneCodes?: boolean;
  /** Sign in with Apple is set up on the server (it needs the Apple developer account). */
  appleReady?: boolean;
  /** The app team's contacts, set from the developers' dashboard (empty strings when not set). */
  support?: { whatsapp: string; phone: string; email: string } | null;
  /** The looks the app team switched off for everyone (family ids, as the web pages use them). */
  themesOff?: string[];
};

/** An image that needs the session to load, ready to hand to an <Image>. */
export type PrivateImage = { uri: string; headers: Record<string, string> };

/** A receipt picked on this phone and not sent yet: a photo, or a PDF from the bank's app. */
export type ReceiptFile = { uri: string; kind: 'image' | 'pdf'; name?: string; size?: number };

/** The server's limit for one receipt file. */
export const MAX_RECEIPT_BYTES = 3 * 1024 * 1024;

/** Errors whose message is written for the person using the app. */
export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/** What to show a person when something failed. Anything that is not ours gets a plain apology. */
export const messageOf = (e: unknown): string => (e instanceof ApiError && e.message ? e.message : 'حدث خطأ غير متوقع. حاول مرة أخرى.');

/** Everything the screens need from the server. */
export interface Api {
  config(): Promise<ServerConfig>;

  // session
  getSession(): Promise<User | null>;
  /** Where to send the browser to start a Google sign-in (see data/auth.ts). */
  googleStartUrl(challenge: string, returnTo: string): string;
  /** Finishes a Google sign-in with the one-time code the browser came back with. */
  signInWithGoogleCode(code: string, verifier: string): Promise<User>;
  signInDev(email: string, name?: string): Promise<User>;
  /** A new account with a Libyan phone number and a password (no code yet). */
  phoneRegister(name: string, phone: string, password: string, code?: string): Promise<User>;
  /** Sends a verification code by SMS (when the server has codes on). */
  phoneCode(phone: string, purpose: 'register' | 'reset'): Promise<{ resendIn: number; length: number }>;
  /** A forgotten password: the code sent to the number and a new password. Signs in. */
  phoneReset(phone: string, code: string, password: string): Promise<User>;
  phoneSignIn(phone: string, password: string): Promise<User>;
  /** Sign in with Apple: the identity token, the nonce whose hash is in it, and the name Apple gave on a first sign-in. */
  signInApple(idToken: string, nonce: string, name: string): Promise<User>;
  /** A phone account's new password; its other phones are signed out. */
  changePassword(current: string, next: string): Promise<void>;
  signOut(): Promise<void>;
  updateProfile(patch: { name?: string; phone?: string }): Promise<User>;
  deleteAccount(): Promise<void>;
  /**
   * Tells the server this install exists (so app opens can be counted) and,
   * once the phone has one, where to send its notifications.
   */
  registerDevice(pushToken?: string | null): Promise<void>;

  // catalogue
  listCities(): Promise<City[]>;
  listHalls(q: HallQuery): Promise<HallSummary[]>;
  getHall(id: string): Promise<Hall>;
  getAvailability(hallId: string, from: ISO, to: ISO): Promise<DayAvailability[]>;
  /** The only way to get a hall's number; every use is recorded for the hall. */
  revealContact(hallId: string, kind: ContactEvent['kind'], bookingId?: string): Promise<Contact>;

  // favourites
  listFavorites(): Promise<string[]>;
  toggleFavorite(hallId: string): Promise<string[]>;

  // customer bookings
  createBooking(input: NewBooking): Promise<Booking>;
  listMyBookings(): Promise<Booking[]>;
  getBooking(id: string): Promise<BookingDetail>;
  submitReceipt(id: string, receipt: { reference?: string; file?: ReceiptFile; methodId?: string }): Promise<Booking>;
  /** The receipt file (photo or PDF). `version` (the receipt's `at`) keeps a replaced one from being served out of a cache. */
  receiptImage(id: string, version?: number): Promise<PrivateImage>;
  cancelBooking(id: string): Promise<Booking>;
  rateBooking(id: string, stars: number): Promise<Booking>;
  askPrice(input: NewPriceRequest): Promise<PriceRequest>;
  listPriceRequests(): Promise<PriceRequest[]>;
  getPriceRequest(id: string): Promise<PriceRequest>;
  bookPriceRequest(id: string, deposit?: number): Promise<Booking>;
  cancelPriceRequest(id: string): Promise<void>;

  // hall staff
  listOwnedHalls(): Promise<OwnedHall[]>;
  getOwnedHall(id: string): Promise<OwnedHall>;
  listHallBookings(hallId: string): Promise<Booking[]>;
  listHallPriceRequests(hallId: string): Promise<PriceRequest[]>;
  /** A price for the customer, or null to decline. */
  answerPriceRequest(id: string, price: number | null, note?: string): Promise<PriceRequest>;
  decideBooking(id: string, decision: 'confirm' | 'reject' | 'cancel', note?: string, word?: DepositWord): Promise<Booking>;
  /** The hall gave the deposit back: one it owed, or one it could have kept. */
  markRefunded(id: string): Promise<Booking>;
  /** The money of the receipt never came: the hall owes nothing. */
  markMissing(id: string): Promise<Booking>;
  createManualBooking(hallId: string, input: ManualBooking): Promise<Booking>;
  listBlocks(hallId: string): Promise<Block[]>;
  setBlock(hallId: string, date: ISO, periodId: string | null, blocked: boolean, reason?: string): Promise<void>;
  updateHall(hallId: string, patch: HallSettings): Promise<OwnedHall>;
  addHallPhoto(hallId: string, imageUri: string): Promise<HallPhoto>;
  removeHallPhoto(hallId: string, photoId: string): Promise<void>;
  /** The gallery in its new order; the first photo is the hall's cover. */
  orderHallPhotos(hallId: string, photoIds: string[]): Promise<void>;
  listContacts(hallId: string): Promise<ContactEvent[]>;

  // the hall's employees (the internal system)
  /** The signed-in employee's own days of work: the last month and what is coming. */
  myShifts(): Promise<Shift[]>;
  listStaff(hallId: string): Promise<StaffMember[]>;
  addStaff(hallId: string, input: StaffInput & { name: string }): Promise<StaffMember>;
  updateStaff(hallId: string, staffId: string, patch: StaffInput): Promise<StaffMember>;
  removeStaff(hallId: string, staffId: string): Promise<void>;
  /** The people on one booking, or every shift in a stretch of days. */
  listShifts(hallId: string, q: { bookingId: string } | { from: ISO; to: ISO; staffId?: string }): Promise<Shift[]>;
  /** Puts employees on a booking (its date) or on a day of work with no booking. Returns that booking's or day's shifts. */
  addShifts(hallId: string, input: { staffIds: string[]; bookingId?: string; date?: ISO; task?: string; wage?: number }): Promise<Shift[]>;
  updateShift(hallId: string, shiftId: string, patch: ShiftPatch): Promise<Shift>;
  removeShift(hallId: string, shiftId: string): Promise<void>;

  // food and hospitality, and the store
  getMenu(hallId: string): Promise<{ items: MenuItem[]; caterers: Caterer[] }>;
  addMenuItem(hallId: string, input: MenuItemInput & { name: string }): Promise<MenuItem>;
  updateMenuItem(hallId: string, itemId: string, patch: MenuItemInput): Promise<MenuItem>;
  removeMenuItem(hallId: string, itemId: string): Promise<void>;
  addCaterer(hallId: string, input: { name: string; phone?: string; notes?: string }): Promise<Caterer>;
  updateCaterer(hallId: string, catererId: string, patch: Partial<{ name: string; phone: string; notes: string; active: boolean }>): Promise<Caterer>;
  removeCaterer(hallId: string, catererId: string): Promise<void>;
  /** The bookings of a stretch of days with their food. */
  listFood(hallId: string, from: ISO, to: ISO): Promise<BookingFood[]>;
  bookingFood(hallId: string, bookingId: string): Promise<BookingFood>;
  updateBookingFood(hallId: string, bookingId: string, patch: Partial<{ guestsActual: number | null; foodNotes: string }>): Promise<BookingFood>;
  addFood(hallId: string, bookingId: string, input: { lines: NewFoodLine[]; arriveMin?: number | null; serveMin?: number | null }): Promise<BookingFood>;
  updateFood(hallId: string, lineId: string, patch: FoodLinePatch): Promise<FoodLine>;
  removeFood(hallId: string, lineId: string): Promise<void>;
  getStore(hallId: string): Promise<{ items: StoreItem[]; moves: StoreMove[] }>;
  storeMoves(hallId: string, q: { itemId?: string; from?: ISO; to?: ISO }): Promise<StoreMove[]>;
  addStoreItem(hallId: string, input: { name: string; unit?: string; qty?: number; minQty?: number; notes?: string }): Promise<StoreItem>;
  /** `count`: what a stock-take found; the difference is recorded as a movement. */
  updateStoreItem(hallId: string, itemId: string, patch: Partial<{ name: string; unit: string; minQty: number; notes: string; active: boolean; count: number }>): Promise<StoreItem>;
  removeStoreItem(hallId: string, itemId: string): Promise<void>;
  addStoreMove(
    hallId: string,
    input: { itemId: string; kind: 'in' | 'out'; qty: number; cost?: number | null; party?: string; bookingId?: string | null; date?: ISO; note?: string },
  ): Promise<{ item: StoreItem; move: StoreMove }>;
  undoStoreMove(hallId: string, moveId: string): Promise<{ item: StoreItem }>;

  // the hall's accounts
  bookingAccount(hallId: string, bookingId: string): Promise<BookingAccount>;
  addPayment(hallId: string, bookingId: string, input: { kind: 'in' | 'refund'; amount: number; method: PayMethod; date?: ISO; note?: string }): Promise<BookingAccount>;
  removePayment(hallId: string, paymentId: string): Promise<BookingAccount>;
  /** A negative amount is a discount. */
  addCharge(hallId: string, bookingId: string, input: { label: string; amount: number }): Promise<BookingAccount>;
  removeCharge(hallId: string, chargeId: string): Promise<BookingAccount>;
  /** A short-lived link to the booking's printable invoice and contract. */
  invoiceLink(hallId: string, bookingId: string): Promise<string>;
  listExpenses(hallId: string, from: ISO, to: ISO): Promise<Expenses>;
  addExpense(hallId: string, input: ExpenseInput): Promise<Expense>;
  updateExpense(hallId: string, expenseId: string, patch: Partial<ExpenseInput>): Promise<Expense>;
  removeExpense(hallId: string, expenseId: string): Promise<void>;
  accountsReport(hallId: string, from: ISO, to: ISO): Promise<AccountsReport>;
  getAccountsSettings(hallId: string): Promise<{ contractTerms: string }>;
  saveAccountsSettings(hallId: string, patch: { contractTerms: string }): Promise<{ contractTerms: string }>;

  // notices
  listNotices(): Promise<Notice[]>;
  markNoticesRead(): Promise<void>;
}
