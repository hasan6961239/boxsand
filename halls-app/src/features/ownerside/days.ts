import { eachDay, todayISO } from '@/data/dates';
import type { Block, Booking, DayAvailability, Hall, ISO, SlotState } from '@/data/model';
import { openWindow, periodMinutes } from '@/data/slots';
import { endOf, isLive } from './words';

/**
 * The hall's calendar worked out from its own bookings and closed days, with
 * the same rules the server uses. Only a stand-in: the owner's calendar asks
 * the server first and falls back to this when that answer cannot be had
 * (a hall that is switched off for customers still has to see its own days).
 * A booking that starts the evening before and runs past midnight is not
 * carried into the next day here.
 */
export function daysFromBookings(hall: Hall, bookings: Booking[], blocks: Block[], from: ISO, to: ISO): Record<ISO, DayAvailability> {
  const today = todayISO();
  const out: Record<ISO, DayAvailability> = {};
  for (const date of eachDay(from, to)) {
    const live = bookings.filter((b) => b.date === date && isLive(b));
    const dayBlocks = blocks.filter((x) => x.date === date);
    const wholeDay = dayBlocks.some((x) => x.periodId === null);
    const day: DayAvailability = { date, state: 'free', periods: {}, busy: [] };

    if (hall.bookingMode === 'hourly') {
      const [open, close] = openWindow(hall.hourly);
      day.busy = live
        .filter((b) => b.from < close && endOf(b) > open)
        .map((b) => ({ from: Math.max(b.from, open), to: Math.min(endOf(b), close), state: b.status === 'confirmed' ? ('booked' as const) : ('tentative' as const) }))
        .sort((a, b) => a.from - b.from);
      if (date < today) day.state = 'past';
      else if (wholeDay) day.state = 'blocked';
      else if (day.busy.length > 0) {
        let cursor = open;
        let longest = 0;
        for (const t of day.busy) {
          longest = Math.max(longest, t.from - cursor);
          cursor = Math.max(cursor, t.to);
        }
        longest = Math.max(longest, close - cursor);
        if (longest >= hall.hourly.minHours * 60) day.state = 'partial';
        else day.state = day.busy.some((t) => t.state === 'tentative') ? 'tentative' : 'booked';
      }
    } else {
      for (const p of hall.periods) {
        const end = p.from + periodMinutes(p);
        let state: SlotState = 'free';
        if (wholeDay || dayBlocks.some((x) => x.periodId === p.id)) state = 'blocked';
        else {
          const hits = live.filter((b) => b.from < end && endOf(b) > p.from);
          if (hits.some((b) => b.status === 'confirmed')) state = 'booked';
          else if (hits.length) state = 'tentative';
        }
        day.periods[p.id] = state;
      }
      const states = Object.values(day.periods);
      if (date < today) day.state = 'past';
      else if (states.length === 0) day.state = 'blocked';
      else if (states.every((s) => s === 'free')) day.state = 'free';
      else if (states.some((s) => s === 'free')) day.state = 'partial';
      else if (states.some((s) => s === 'tentative')) day.state = 'tentative';
      else if (states.every((s) => s === 'blocked')) day.state = 'blocked';
      else day.state = 'booked';
    }
    out[date] = day;
  }
  return out;
}
