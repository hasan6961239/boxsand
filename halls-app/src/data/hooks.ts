import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { api } from './api';
import { addMonths, monthEnd, monthStart } from './dates';
import type { Api, HallQuery, ISO, User } from './types';

const SESSION = ['session'] as const;

export function useSession() {
  const q = useQuery({ queryKey: SESSION, queryFn: () => api.getSession(), staleTime: Infinity });
  const user = q.data ?? null;
  return {
    ready: !q.isPending,
    user,
    isMember: !!user && !user.isGuest,
    isGuest: !!user?.isGuest,
    isOwner: !!user && user.hallIds.length > 0,
  };
}

/**
 * Runs an Api call and refreshes whatever is on screen afterwards. The data set
 * is small, so one blanket refresh is simpler and safer than tracking keys.
 */
export function useAct<A extends unknown[], R>(fn: (...args: A) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (args: A) => fn(...args),
    onSuccess: () => qc.invalidateQueries(),
  });
}

/** Sign-in / sign-out calls: they replace the session and drop cached data of the previous account. */
export function useAuth() {
  const qc = useQueryClient();
  const apply = async (p: Promise<User | void>) => {
    const u = await p;
    qc.setQueryData(SESSION, u ?? null);
    // Reset (not clear): mounted screens keep their subscriptions and refetch
    // for the new account instead of showing the previous one's data.
    void qc.resetQueries({ predicate: (q) => q.queryKey[0] !== SESSION[0] });
    return u ?? null;
  };
  return {
    provider: (p: Parameters<Api['signInWithProvider']>[0]) => apply(api.signInWithProvider(p)),
    email: (email: string, password: string) => apply(api.signInWithEmail(email, password)),
    signUp: (name: string, email: string, password: string) => apply(api.signUpWithEmail(name, email, password)),
    guest: () => apply(api.continueAsGuest()),
    demoOwner: () => apply(api.signInDemoOwner()),
    signOut: () => apply(api.signOut()),
    deleteAccount: () => apply(api.deleteAccount()),
  };
}

export const useCities = () => useQuery({ queryKey: ['cities'], queryFn: () => api.listCities(), staleTime: Infinity });

export const useHalls = (q: HallQuery) =>
  useQuery({ queryKey: ['halls', q], queryFn: () => api.listHalls(q) });

export const useHall = (id: string | undefined) =>
  useQuery({ queryKey: ['hall', id], queryFn: () => api.getHall(id!), enabled: !!id });

/** Availability for the visible month plus the next one, so paging feels instant. */
export const useMonthAvailability = (hallId: string | undefined, month: ISO) => {
  const from = monthStart(month);
  const to = monthEnd(addMonths(month, 1));
  return useQuery({
    queryKey: ['avail', hallId, from],
    queryFn: () => api.getAvailability(hallId!, from, to),
    enabled: !!hallId,
    placeholderData: (prev) => prev,
  });
};

export const useFreeCounts = (cityId: string, dates: ISO[]) =>
  useQuery({ queryKey: ['counts', cityId, dates], queryFn: () => api.countFreeHalls(cityId, dates) });

export const useFavorites = () => useQuery({ queryKey: ['favorites'], queryFn: () => api.listFavorites() });

export const useMyBookings = () => useQuery({ queryKey: ['myBookings'], queryFn: () => api.listMyBookings() });

export const useBooking = (id: string | undefined) =>
  useQuery({ queryKey: ['booking', id], queryFn: () => api.getBooking(id!), enabled: !!id });

export const useHallBookings = (hallId: string | undefined) =>
  useQuery({ queryKey: ['hallBookings', hallId], queryFn: () => api.listHallBookings(hallId!), enabled: !!hallId });

export const useBlocks = (hallId: string | undefined) =>
  useQuery({ queryKey: ['blocks', hallId], queryFn: () => api.listBlocks(hallId!), enabled: !!hallId });

export const useNotices = () => useQuery({ queryKey: ['notices'], queryFn: () => api.listNotices() });
