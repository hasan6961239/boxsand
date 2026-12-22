import { useQueries } from '@tanstack/react-query';
import { router, usePathname } from 'expo-router';
import { useEffect, useState } from 'react';

import { api } from '@/data/api';
import { LIVE_MS, useOwnedHalls, useOwnerHall, useSession } from '@/data/hooks';
import type { Booking } from '@/data/model';
import { configureNotifications, onNotificationTap, onPushToken, registerForPush, type PushData } from '@/data/push';
import { useOverlays } from '@/state/overlays';
import { RingScreen } from './RingScreen';
import { isFirstDay } from '@/data/slots';

/** After "open the request": time to read the receipt and decide before it rings again. */
const OPEN_QUIET_MS = 3 * 60_000;
/** After "later". Short on purpose: a paid request must not be forgettable. */
const LATER_QUIET_MS = 90_000;

configureNotifications();

/**
 * Mounted once at the root of the app. Registers the phone for notifications,
 * opens the right screen when one is tapped, and, for an account that manages
 * a hall, keeps watch for requests waiting on an answer and rings until one is given.
 */
export function RingHost() {
  const { user, isOwner, can } = useSession();
  const userId = user?.id;

  useEffect(() => {
    if (!userId) return;
    void registerForPush();
    // The phone's address can change at any time; the server needs the new one.
    return onPushToken((token) => void api.registerDevice(token).catch(() => {}));
  }, [userId]);

  useEffect(() => {
    if (!userId) return;
    return onNotificationTap((data) => void openFromNotification(data, userId, isOwner));
  }, [userId, isOwner]);

  // Rings only for whoever may answer: the owner, or an employee allowed to accept and reject.
  return isOwner && can('decide') ? <RingWatch /> : null;
}

/** A tapped notification opens its booking, from whichever side it concerns. */
async function openFromNotification(data: PushData, userId: string, isOwner: boolean): Promise<void> {
  if (data.requestId) return router.push(isOwner ? '/owner' : `/request/${data.requestId}`);
  if (!data.bookingId) return;
  if (data.kind === 'ring') return router.push(`/owner/booking/${data.bookingId}`);
  try {
    const booking = await api.getBooking(data.bookingId);
    router.push(booking.userId === userId ? `/booking/${booking.id}` : `/owner/booking/${booking.id}`);
  } catch {
    // The booking is gone or is not this account's: the app simply opens where it was.
  }
}

function RingWatch() {
  const pathname = usePathname();
  const { toast } = useOverlays();
  const { select } = useOwnerHall();
  const halls = useOwnedHalls().data ?? [];
  // The same keys the owner screens use, so each hall's list is fetched once for everyone.
  const lists = useQueries({
    queries: halls.map((h) => ({ queryKey: ['hallBookings', h.id], queryFn: () => api.listHallBookings(h.id), refetchInterval: LIVE_MS })),
  });
  const [quiet, setQuiet] = useState<Record<string, number>>({});
  const [now, setNow] = useState(() => Date.now());

  const waiting: { booking: Booking; hallName: string; accent: (typeof halls)[number]['accent'] }[] = [];
  lists.forEach((q, i) => {
    for (const b of q.data ?? []) if (b.status === 'review' && isFirstDay(b)) waiting.push({ booking: b, hallName: halls[i].name, accent: halls[i].accent });
  });
  waiting.sort((a, b) => (a.booking.respondBy ?? 0) - (b.booking.respondBy ?? 0));

  // The clock only needs to run while something is waiting: it is what ends a quiet spell.
  const anyWaiting = waiting.length > 0;
  useEffect(() => {
    if (!anyWaiting) return;
    const t = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(t);
  }, [anyWaiting]);

  // Not on top of the very screen where that request is being answered.
  const ringing = waiting.filter((w) => (quiet[w.booking.id] ?? 0) <= now && pathname !== `/owner/booking/${w.booking.id}`);
  if (ringing.length === 0) return null;

  const hush = (id: string, ms: number) => {
    const until = Date.now() + ms;
    setNow(Date.now());
    setQuiet((q) => ({ ...q, [id]: until }));
  };

  return (
    <RingScreen
      requests={ringing}
      onOpen={(id) => {
        hush(id, OPEN_QUIET_MS);
        router.push(`/owner/booking/${id}`);
      }}
      onLater={(id) => {
        hush(id, LATER_QUIET_MS);
        // The request stays in plain sight: its hall's list, on the requests waiting for an answer.
        const w = waiting.find((x) => x.booking.id === id);
        if (w) select(w.booking.hallId);
        router.navigate({ pathname: '/owner/bookings', params: { show: 'review', at: String(Date.now()) } });
        toast('الطلب هنا في «حجوزاتي» بانتظار ردّك، ويرنّ من جديد بعد قليل');
      }}
    />
  );
}
