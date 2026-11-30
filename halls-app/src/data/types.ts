/** Calendar day as 'YYYY-MM-DD' in the device's local time. */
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
  | 'security';

/** A bookable period of the day, e.g. "مسائي 6م – 12ص". */
export type Slot = {
  id: string;
  label: string;
  from: string;
  to: string;
  price: number;
  /** Thursday and Friday price. */
  weekendPrice: number;
};

export type PaymentMethod = {
  id: string;
  kind: 'bank' | 'wallet';
  /** Bank name, or wallet service name (سداد، موبي كاش…). */
  provider: string;
  holder: string;
  number: string;
};

/**
 * A bundled asset (a number on native, an asset object on web) or a
 * remote / picked-from-gallery URI.
 */
export type Photo = number | string | { uri: string; width?: number; height?: number };

export type Hall = {
  id: string;
  name: string;
  cityId: string;
  area: string;
  address: string;
  audience: Audience;
  capacity: number;
  photos: Photo[];
  about: string;
  amenities: AmenityId[];
  slots: Slot[];
  /** Deposit (عربون) required to confirm a booking. */
  deposit: number;
  /** How long an unpaid tentative booking keeps the date. */
  holdHours: number;
  phone: string;
  whatsapp?: string;
  rating: number;
  ratingCount: number;
  payments: PaymentMethod[];
  cancellation: string;
  published: boolean;
  featured?: boolean;
  ownerId: string;
};

export type HallSummary = Hall & {
  fromPrice: number;
  /** First date with a free slot, if any within the look-ahead window. */
  nextFree: ISO | null;
  /** Only set when the query asked about a specific date. */
  freeOnDate?: boolean;
};

export type BookingStatus =
  /** Date is held; the customer has not sent the deposit yet. */
  | 'tentative'
  /** Customer submitted a transfer receipt; waiting for the hall. */
  | 'review'
  | 'confirmed'
  | 'rejected'
  | 'cancelled'
  | 'expired';

export type Receipt = {
  reference?: string;
  imageUri?: string;
  methodId?: string;
  at: number;
};

export type Booking = {
  id: string;
  /** Short code the customer and the hall can quote to each other. */
  code: string;
  hallId: string;
  /** Null for bookings the hall entered by hand (phone / walk-in). */
  userId: string | null;
  date: ISO;
  slotId: string;
  status: BookingStatus;
  eventType: string;
  guests: number;
  customerName: string;
  customerPhone: string;
  notes?: string;
  price: number;
  deposit: number;
  createdAt: number;
  expiresAt: number | null;
  receipt?: Receipt;
  source: 'app' | 'manual';
  decisionNote?: string;
  rating?: number;
};

export type Block = {
  hallId: string;
  date: ISO;
  /** Null blocks the whole day. */
  slotId: string | null;
  reason?: string;
};

export type SlotState = 'free' | 'tentative' | 'booked' | 'blocked';

export type DayState = 'free' | 'partial' | 'tentative' | 'booked' | 'blocked' | 'past';

export type DayAvailability = {
  date: ISO;
  state: DayState;
  slots: Record<string, SlotState>;
};

export type AuthProvider = 'apple' | 'google' | 'facebook' | 'email' | 'guest';

export type User = {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  provider: AuthProvider;
  isGuest: boolean;
  /** Halls this account manages. Non-empty means the owner interface is available. */
  hallIds: string[];
};

export type City = { id: string; name: string; live: boolean };

export type Notice = {
  id: string;
  userId: string;
  title: string;
  body: string;
  at: number;
  bookingId?: string;
  read: boolean;
};

export type NewBooking = {
  hallId: string;
  date: ISO;
  slotId: string;
  eventType: string;
  guests: number;
  customerName: string;
  customerPhone: string;
  notes?: string;
};

export type ManualBooking = Omit<NewBooking, 'hallId' | 'eventType' | 'guests'> & {
  status: 'tentative' | 'confirmed';
  eventType?: string;
  guests?: number;
};

export type HallQuery = {
  cityId?: string;
  audience?: Audience | 'all';
  date?: ISO;
  text?: string;
};

/** Errors the UI can show to the user as-is. */
export class ApiError extends Error {
  code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
  }
}

/**
 * Everything the screens need from a backend. The demo adapter implements it
 * on-device; the production adapter will implement the same contract on Supabase.
 */
export interface Api {
  // session
  getSession(): Promise<User | null>;
  signInWithProvider(provider: 'apple' | 'google' | 'facebook'): Promise<User>;
  signInWithEmail(email: string, password: string): Promise<User>;
  signUpWithEmail(name: string, email: string, password: string): Promise<User>;
  continueAsGuest(): Promise<User>;
  signInDemoOwner(): Promise<User>;
  signOut(): Promise<void>;
  updateProfile(patch: { name?: string; phone?: string }): Promise<User>;
  deleteAccount(): Promise<void>;

  // catalogue
  listCities(): Promise<City[]>;
  listHalls(q: HallQuery): Promise<HallSummary[]>;
  getHall(id: string): Promise<Hall>;
  getAvailability(hallId: string, from: ISO, to: ISO): Promise<DayAvailability[]>;
  countFreeHalls(cityId: string, dates: ISO[]): Promise<Record<ISO, number>>;

  // favourites
  listFavorites(): Promise<string[]>;
  toggleFavorite(hallId: string): Promise<string[]>;

  // customer bookings
  createBooking(input: NewBooking): Promise<Booking>;
  listMyBookings(): Promise<Booking[]>;
  getBooking(id: string): Promise<Booking>;
  submitReceipt(id: string, receipt: Omit<Receipt, 'at'>): Promise<Booking>;
  cancelBooking(id: string): Promise<Booking>;
  rateBooking(id: string, stars: number): Promise<Booking>;

  // hall owner
  listHallBookings(hallId: string): Promise<Booking[]>;
  decideBooking(id: string, decision: 'confirm' | 'reject' | 'cancel', note?: string): Promise<Booking>;
  createManualBooking(hallId: string, input: ManualBooking): Promise<Booking>;
  listBlocks(hallId: string): Promise<Block[]>;
  setBlock(hallId: string, date: ISO, slotId: string | null, blocked: boolean, reason?: string): Promise<void>;
  updateHall(hallId: string, patch: Partial<Hall>): Promise<Hall>;

  // notices
  listNotices(): Promise<Notice[]>;
  markNoticesRead(): Promise<void>;
}
