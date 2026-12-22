import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMutation, useQueries, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { Linking } from 'react-native';

import { APP } from '@/config';
import { api } from './api';
import { startAppleSignIn } from './appleAuth';
import { finishGoogleSignIn, startGoogleSignIn } from './auth';
import { addMonths, monthEnd, monthStart } from './dates';
import type { Booking, HallQuery, ISO, Perm, User } from './model';
import { isFirstDay } from './slots';

const SESSION = ['session'] as const;
const ONBOARDED = ['onboarded'] as const;
const ONBOARDED_KEY = 'farahna.onboarded';

/** How often screens that wait on the other side (a hall's answer, a new request) look again. */
export const LIVE_MS = 20_000;

/**
 * Who is using the app. Nobody is signed in until they choose to: browsing
 * needs no account, and `user` is then null.
 */
export function useSession() {
  // A failed request (no connection at launch) must not sign anyone out, so
  // the last known session is kept and the error is simply not thrown.
  const q = useQuery({ queryKey: SESSION, queryFn: () => api.getSession(), staleTime: Infinity, retry: 1 });
  const user = q.data ?? null;
  const staff = user?.staff ?? null;
  return {
    /** False only until the first answer (or failure) arrives. */
    ready: !q.isPending,
    user,
    isMember: !!user,
    /** Manages at least one hall: the hall side of the app is available. */
    isOwner: !!user && user.hallIds.length > 0,
    isAdmin: user?.role === 'admin',
    /** An employee's account: which hall, which job, and what the owner allows. Null for owners and customers. */
    staff,
    /** Owners may do everything at their halls; an employee only what the owner allowed. */
    can: (perm: Perm) => !!user && (!staff || staff.perms.includes(perm)),
    /** The session could not be checked (usually: no connection). */
    offline: q.isError,
    refresh: () => q.refetch(),
  };
}

/** Whether the welcome screen has been seen on this phone, so it shows only once. */
export function useOnboarding() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ONBOARDED,
    queryFn: async () => (await AsyncStorage.getItem(ONBOARDED_KEY).catch(() => null)) === '1',
    staleTime: Infinity,
  });
  return {
    ready: !q.isPending,
    seen: q.data === true,
    markSeen: () => {
      qc.setQueryData(ONBOARDED, true);
      AsyncStorage.setItem(ONBOARDED_KEY, '1').catch(() => {});
    },
  };
}

/**
 * Runs an Api call and refreshes whatever is on screen afterwards, also after a
 * refusal: "this time was just taken" or "the booking changed" means what is on
 * screen is out of date. The data set is small, so one blanket refresh is
 * simpler and safer than tracking keys.
 */
export function useAct<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: A) => fn(...args),
    onSettled: () => qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== SESSION[0] && q.queryKey[0] !== ONBOARDED[0] }),
  });
}

/** Replaces the session and drops everything cached for the previous account. */
function applySession(qc: QueryClient, user: User | null) {
  qc.setQueryData(SESSION, user);
  if (user) qc.setQueryData(ONBOARDED, true);
  // Reset (not clear): mounted screens keep their subscriptions and refetch
  // for the new account instead of showing the previous one's data.
  void qc.resetQueries({ predicate: (q) => q.queryKey[0] !== SESSION[0] && q.queryKey[0] !== ONBOARDED[0] });
  if (user) {
    AsyncStorage.setItem(ONBOARDED_KEY, '1').catch(() => {});
    // Ties this phone to the account, so its notifications find it.
    api.registerDevice().catch(() => {});
  }
}

/** Sign-in and sign-out. Each resolves with the new user (null when signed out or when the person backed out). */
export function useAuth() {
  const qc = useQueryClient();
  const enter = async (p: Promise<User | null>) => {
    const user = await p;
    if (user) applySession(qc, user);
    return user;
  };
  return {
    /** Opens Google in the browser. Null means the person closed it without finishing. */
    google: () => enter(startGoogleSignIn()),
    /** Finishes a Google sign-in from the code the app was reopened with. */
    googleCode: (code: string) => enter(finishGoogleSignIn(code)),
    /** Local development servers only (see ServerConfig.devLogin). */
    dev: (email: string, name?: string) => enter(api.signInDev(email, name)),
    phoneRegister: (name: string, phone: string, password: string, code?: string) => enter(api.phoneRegister(name, phone, password, code)),
    phoneReset: (phone: string, code: string, password: string) => enter(api.phoneReset(phone, code, password)),
    phoneSignIn: (phone: string, password: string) => enter(api.phoneSignIn(phone, password)),
    apple: () =>
      enter(
        startAppleSignIn().then((grant) => (grant ? api.signInApple(grant.idToken, grant.nonce, grant.name) : null)),
      ),
    signOut: async () => {
      // The phone forgets the session whether or not the server could be told.
      await api.signOut().catch(() => {});
      applySession(qc, null);
    },
    deleteAccount: async () => {
      await api.deleteAccount();
      applySession(qc, null);
    },
    /** After a profile edit, or when the server says the session has changed. */
    refresh: () => qc.invalidateQueries({ queryKey: SESSION }),
  };
}

export const useConfig = () => useQuery({ queryKey: ['config'], queryFn: () => api.config(), staleTime: 5 * 60_000 });

/** A Libyan number as wa.me wants it: country code and digits only (0912345678 → 218912345678). */
const waNumber = (n: string) => n.replace(/\D/g, '').replace(/^00/, '').replace(/^0(?=9)/, '218');

/**
 * How to reach the app's team. Set from the developers' dashboard (so it can
 * change without a new build), with the build's own values as a fallback.
 */
export function useSupport() {
  const s = useConfig().data?.support;
  const whatsapp = s?.whatsapp || APP.supportWhatsapp;
  const phone = s?.phone || '';
  const email = s?.email || APP.supportEmail;
  return {
    whatsapp,
    phone,
    email,
    any: !!(whatsapp || phone || email),
    openWhatsApp: (text?: string) =>
      Linking.openURL(`https://wa.me/${waNumber(whatsapp)}${text ? `?text=${encodeURIComponent(text)}` : ''}`).catch(() => {}),
    call: () => Linking.openURL(`tel:${phone}`).catch(() => {}),
    mail: () => Linking.openURL(`mailto:${email}`).catch(() => {}),
  };
}

/* ───────────── catalogue ───────────── */

export const useCities = () => useQuery({ queryKey: ['cities'], queryFn: () => api.listCities(), staleTime: Infinity });

// The city whose halls the customer browses. Kept outside React so every
// screen agrees, and remembered between launches. Misrata until another is picked.
const CITY_KEY = 'farahna.city';
let cityId = 'misrata';
const cityListeners = new Set<() => void>();
AsyncStorage.getItem(CITY_KEY)
  .then((v) => {
    if (v && v !== cityId) {
      cityId = v;
      cityListeners.forEach((l) => l());
    }
  })
  .catch(() => {});
const subscribeCity = (l: () => void) => {
  cityListeners.add(l);
  return () => void cityListeners.delete(l);
};

/** The chosen city, its name, and how to choose another. A city that is no longer open falls back to the first open one. */
export function useCity() {
  const chosen = useSyncExternalStore(subscribeCity, () => cityId, () => cityId);
  const cities = useCities().data;
  const live = cities?.filter((c) => c.live) ?? [];
  const city = live.find((c) => c.id === chosen) ?? live[0];
  return {
    id: city?.id ?? chosen,
    name: city?.name ?? 'مصراتة',
    select: (id: string) => {
      cityId = id;
      cityListeners.forEach((l) => l());
      AsyncStorage.setItem(CITY_KEY, id).catch(() => {});
    },
  };
}

export const useHalls = (q: HallQuery, enabled = true) => useQuery({ queryKey: ['halls', q], queryFn: () => api.listHalls(q), enabled });

export const useHall = (id: string | undefined) =>
  useQuery({ queryKey: ['hall', id], queryFn: () => api.getHall(id!), enabled: !!id });

/** Availability for the visible month plus the next one, so paging feels instant. */
export const useMonthAvailability = (hallId: string | undefined, month: ISO) => {
  const from = monthStart(month);
  const to = monthEnd(addMonths(month, 1));
  return useQuery({
    queryKey: ['avail', hallId, from],
    queryFn: async () => {
      const days = await api.getAvailability(hallId!, from, to);
      return Object.fromEntries(days.map((d) => [d.date, d]));
    },
    enabled: !!hallId,
    placeholderData: (prev) => prev,
  });
};

/** Ids of the halls this account saved. Empty for visitors. */
export function useFavorites() {
  const { isMember } = useSession();
  return useQuery({ queryKey: ['favorites'], queryFn: () => api.listFavorites(), enabled: isMember });
}

/* ───────────── the customer's bookings ───────────── */

/** The customer's questions about the price of an occasion a hall does not list. */
export function usePriceRequests() {
  const { isMember } = useSession();
  // An older server knows nothing of them: an empty list, not an error on the page.
  return useQuery({ queryKey: ['priceRequests'], queryFn: () => api.listPriceRequests().catch(() => []), enabled: isMember });
}

export function usePriceRequest(id: string | undefined) {
  const { isMember } = useSession();
  return useQuery({ queryKey: ['priceRequest', id], queryFn: () => api.getPriceRequest(id!), enabled: isMember && !!id, refetchInterval: LIVE_MS });
}

/** The price requests a hall has to answer, and those it answered lately. */
export const useHallPriceRequests = (hallId: string | undefined, on = true) =>
  useQuery({ queryKey: ['hallPriceRequests', hallId], queryFn: () => api.listHallPriceRequests(hallId!).catch(() => []), enabled: !!hallId && on, refetchInterval: LIVE_MS });

export function useMyBookings() {
  const { isMember } = useSession();
  return useQuery({ queryKey: ['myBookings'], queryFn: () => api.listMyBookings(), enabled: isMember });
}

/**
 * One booking with where to send its deposit. While it waits on someone (an
 * unpaid hold running out, a hall that has not answered) it is checked again
 * every few seconds, so the answer shows without pulling to refresh.
 */
export const useBooking = (id: string | undefined) =>
  useQuery({
    queryKey: ['booking', id],
    queryFn: () => api.getBooking(id!),
    enabled: !!id,
    refetchInterval: (q) => (q.state.data && (q.state.data.status === 'review' || q.state.data.status === 'tentative') ? LIVE_MS : false),
  });

/**
 * The receipt file of a booking (photo or PDF), for its customer and for the
 * hall. Private: it loads with the session. Idle for a booking with no file.
 */
export const useReceiptImage = (booking: Pick<Booking, 'id' | 'receipt'> | undefined) =>
  useQuery({
    // A corrected receipt has a new `at`, so its photo is fetched afresh.
    queryKey: ['receiptImage', booking?.id, booking?.receipt?.at],
    queryFn: () => api.receiptImage(booking!.id, booking!.receipt!.at),
    enabled: !!booking?.receipt?.hasImage,
    staleTime: Infinity,
  });

/* ───────────── hall staff ───────────── */

export function useOwnedHalls() {
  const { isOwner } = useSession();
  return useQuery({ queryKey: ['ownedHalls'], queryFn: () => api.listOwnedHalls(), enabled: isOwner });
}

/** Requests arrive from customers at any moment, so the list keeps itself fresh. Idle for employees not allowed to see bookings. */
export function useHallBookings(hallId: string | undefined) {
  const { can } = useSession();
  return useQuery({ queryKey: ['hallBookings', hallId], queryFn: () => api.listHallBookings(hallId!), enabled: !!hallId && can('bookings'), refetchInterval: LIVE_MS });
}

export function useBlocks(hallId: string | undefined) {
  const { can } = useSession();
  return useQuery({ queryKey: ['blocks', hallId], queryFn: () => api.listBlocks(hallId!), enabled: !!hallId && can('bookings') });
}

/** Who opened the hall's number, newest first. */
export function useContacts(hallId: string | undefined) {
  const { can } = useSession();
  return useQuery({ queryKey: ['contacts', hallId], queryFn: () => api.listContacts(hallId!), enabled: !!hallId && can('bookings') });
}

/* ───────────── the hall's employees ───────────── */

/** The hall's employees, for its owner and those allowed to organise them. Idle while the hall's system is closed. */
export function useStaff(hallId: string | undefined, erp = true) {
  const { can } = useSession();
  return useQuery({ queryKey: ['staff', hallId], queryFn: () => api.listStaff(hallId!), enabled: !!hallId && erp && can('staff') });
}

/** Who works on the days from `from` to `to`, and whether they came. */
export function useShifts(hallId: string | undefined, from: ISO, to: ISO = from, erp = true) {
  const { can } = useSession();
  return useQuery({
    queryKey: ['shifts', hallId, from, to],
    queryFn: () => api.listShifts(hallId!, { from, to }),
    enabled: !!hallId && erp && can('staff'),
    placeholderData: (prev) => prev,
  });
}

/** The employees put on one booking. */
export function useBookingShifts(hallId: string | undefined, bookingId: string | undefined, erp = true) {
  const { can } = useSession();
  return useQuery({
    queryKey: ['shifts', hallId, 'booking', bookingId],
    queryFn: () => api.listShifts(hallId!, { bookingId: bookingId! }),
    enabled: !!hallId && !!bookingId && erp && can('staff'),
  });
}

/** The signed-in employee's own days of work. */
export function useMyShifts() {
  const { staff } = useSession();
  return useQuery({ queryKey: ['myShifts'], queryFn: () => api.myShifts(), enabled: !!staff });
}

/* ───────────── food and hospitality, and the store ───────────── */

/** The hall's dishes and caterers. */
export function useMenu(hallId: string | undefined, erp = true) {
  const { can } = useSession();
  return useQuery({ queryKey: ['menu', hallId], queryFn: () => api.getMenu(hallId!), enabled: !!hallId && erp && can('food') });
}

/** The bookings of the days from `from` to `to`, with what each is served. */
export function useFood(hallId: string | undefined, from: ISO, to: ISO = from, erp = true) {
  const { can } = useSession();
  return useQuery({
    queryKey: ['food', hallId, from, to],
    queryFn: () => api.listFood(hallId!, from, to),
    enabled: !!hallId && erp && can('food'),
    placeholderData: (prev) => prev,
  });
}

/** What one booking is served. */
export function useBookingFood(hallId: string | undefined, bookingId: string | undefined, erp = true) {
  const { can } = useSession();
  return useQuery({
    queryKey: ['food', hallId, 'booking', bookingId],
    queryFn: () => api.bookingFood(hallId!, bookingId!),
    enabled: !!hallId && !!bookingId && erp && can('food'),
  });
}

/** The store: every supply with what is left, and the latest movements. */
export function useStore(hallId: string | undefined, erp = true) {
  const { can } = useSession();
  return useQuery({ queryKey: ['store', hallId], queryFn: () => api.getStore(hallId!), enabled: !!hallId && erp && can('food') });
}

/** Everything that came in and went out of one supply in the last months. */
export function useStoreMoves(hallId: string | undefined, itemId: string | undefined, from: ISO, erp = true) {
  const { can } = useSession();
  return useQuery({
    queryKey: ['store', hallId, 'moves', itemId, from],
    queryFn: () => api.storeMoves(hallId!, { itemId, from }),
    enabled: !!hallId && !!itemId && erp && can('food'),
  });
}

/** One booking's account: its bill, what was paid and what is left. */
export function useBookingAccount(hallId: string | undefined, bookingId: string | undefined, erp = true) {
  const { can } = useSession();
  return useQuery({
    queryKey: ['accounts', hallId, 'booking', bookingId],
    queryFn: () => api.bookingAccount(hallId!, bookingId!),
    enabled: !!hallId && !!bookingId && erp && can('accounts'),
  });
}

/** What the hall spent in a stretch of days. */
export function useExpenses(hallId: string | undefined, from: ISO, to: ISO, erp = true) {
  const { can } = useSession();
  return useQuery({
    queryKey: ['accounts', hallId, 'expenses', from, to],
    queryFn: () => api.listExpenses(hallId!, from, to),
    enabled: !!hallId && erp && can('accounts'),
    placeholderData: (prev) => prev,
  });
}

/** The statement of a stretch of days, and what is owed today. */
export function useAccountsReport(hallId: string | undefined, from: ISO, to: ISO, erp = true) {
  const { can } = useSession();
  return useQuery({
    queryKey: ['accounts', hallId, 'report', from, to],
    queryFn: () => api.accountsReport(hallId!, from, to),
    enabled: !!hallId && erp && can('accounts'),
    placeholderData: (prev) => prev,
  });
}

/** The terms printed under every invoice. */
export function useAccountsSettings(hallId: string | undefined, erp = true) {
  const { can } = useSession();
  return useQuery({ queryKey: ['accounts', hallId, 'settings'], queryFn: () => api.getAccountsSettings(hallId!), enabled: !!hallId && erp && can('accounts') });
}

// Which of its halls an account is looking at. Kept outside React so every
// owner screen agrees, and remembered between launches.
const ACTIVE_HALL_KEY = 'farahna.activeHall';
let activeHallId: string | null = null;
const hallListeners = new Set<() => void>();
AsyncStorage.getItem(ACTIVE_HALL_KEY)
  .then((v) => {
    if (v && !activeHallId) {
      activeHallId = v;
      hallListeners.forEach((l) => l());
    }
  })
  .catch(() => {});

function selectHall(id: string) {
  activeHallId = id;
  hallListeners.forEach((l) => l());
  AsyncStorage.setItem(ACTIVE_HALL_KEY, id).catch(() => {});
}

const subscribeHall = (l: () => void) => {
  hallListeners.add(l);
  return () => void hallListeners.delete(l);
};

/**
 * The hall the owner side is showing. Most accounts manage one hall; those
 * with several switch between them with `select`.
 */
export function useOwnerHall() {
  const q = useOwnedHalls();
  const chosen = useSyncExternalStore(subscribeHall, () => activeHallId, () => activeHallId);
  const halls = q.data ?? [];
  const hall = halls.find((h) => h.id === chosen) ?? halls[0];
  return {
    /** Undefined while loading, and for an account that manages no hall. */
    hall,
    hallId: hall?.id,
    halls,
    select: selectHall,
    isPending: q.isPending,
    error: q.error,
    refetch: q.refetch,
  };
}

/**
 * Requests waiting for an answer in each of the account's halls, the shown one
 * included. Uses the same lists as the owner screens, so nothing is fetched twice.
 */
export function useWaitingByHall() {
  const { can } = useSession();
  const halls = useOwnedHalls().data ?? [];
  const lists = useQueries({
    queries: halls.map((h) => ({ queryKey: ['hallBookings', h.id], queryFn: () => api.listHallBookings(h.id), refetchInterval: LIVE_MS, enabled: can('bookings') })),
  });
  return halls.map((hall, i) => ({ hall, waiting: (lists[i]?.data ?? []).filter((b) => b.status === 'review' && isFirstDay(b)) }));
}

/* ───────────── notices ───────────── */

/** Everything the server told this account, newest first. Checked often: this is how a waiting request reaches an open app. */
export function useNotices() {
  const { isMember } = useSession();
  return useQuery({ queryKey: ['notices'], queryFn: () => api.listNotices(), enabled: isMember, refetchInterval: LIVE_MS });
}
