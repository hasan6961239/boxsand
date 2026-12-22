import { notice } from './bookings';
import { allowedFeatures, type HallRow } from './halls';
import { sendPush } from './push';
import { addDays, arDate, localClock, type Env, type ISO } from './util';

/** Reminders go out within these hours of the day (minutes from midnight, local time). */
const FROM = 10 * 60;
const TO = 20 * 60;
/** A booking confirmed only just now needs no reminder yet. */
const SETTLED_MS = 12 * 3_600_000;
/** The free plan allows 50 queries per run; the next minute takes up the rest. */
const PER_RUN = 4;
const LONGEST = 30;

type Due = Pick<HallRow, 'features'> & { id: string; user_id: string; date: ISO; hall: string; rest: number };

/**
 * Tells customers what is left to pay on a confirmed booking, as many days
 * before it as the hall chose. Once per booking, from its first day; a booking
 * paid in full is passed over in silence. What is left is worked out as the
 * hall's accounts do: rent, food, extras, charges and damages, less the
 * deposit and what was paid since.
 */
export async function remindRests(env: Env, now = Date.now()): Promise<number> {
  const clock = localClock(now, env.TIMEZONE);
  if (clock.minutes < FROM || clock.minutes >= TO) return 0;
  const due = await env.DB
    .prepare(
      `SELECT b.id, b.user_id, b.date, h.name AS hall, h.features,
              (SELECT COALESCE(SUM(x.price - x.deposit), 0) FROM bookings x WHERE (x.id = b.id OR x.group_id = b.id) AND x.status = 'confirmed')
              + (SELECT COALESCE(SUM(f.qty * f.price), 0) FROM booking_food f JOIN bookings x ON x.id = f.booking_id WHERE x.id = b.id OR x.group_id = b.id)
              + (SELECT COALESCE(SUM(amount), 0) FROM booking_charges WHERE booking_id = b.id)
              + (SELECT COALESCE(SUM(qty * price), 0) FROM booking_requirements WHERE booking_id = b.id)
              + (SELECT COALESCE(SUM(customer_share), 0) FROM booking_damages WHERE booking_id = b.id)
              - (SELECT COALESCE(SUM(CASE kind WHEN 'in' THEN amount ELSE -amount END), 0) FROM booking_payments WHERE booking_id = b.id) AS rest
       FROM bookings b JOIN halls h ON h.id = b.hall_id
       WHERE b.status = 'confirmed' AND b.reminded_at IS NULL AND b.user_id IS NOT NULL
         AND b.date > ?1 AND b.date <= ?2 AND b.date <= date(?1, '+' || h.remind_days || ' days')
         AND (b.group_id IS NULL OR b.group_id = b.id) AND COALESCE(b.confirmed_at, 0) <= ?3
       ORDER BY b.date LIMIT ?4`,
    )
    .bind(clock.date, addDays(clock.date, LONGEST), now - SETTLED_MS, PER_RUN)
    .all<Due>();
  let sent = 0;
  for (const b of due.results) {
    // Marked first: a failure later must not send it again every minute.
    const mine = await env.DB.prepare("UPDATE bookings SET reminded_at = ? WHERE id = ? AND reminded_at IS NULL AND status = 'confirmed'").bind(now, b.id).run();
    if (mine.meta.changes !== 1 || b.rest <= 0 || !allowedFeatures(b).restReminder) continue;
    const title = 'تذكير بالمبلغ الباقي';
    const body = `مناسبتك في ${b.hall} يوم ${arDate(b.date)}. الباقي للصالة ${b.rest.toLocaleString('en-US')} د.ل. إن سدّدته فتجاهل هذا التذكير.`;
    await notice(env, b.user_id, title, body, b.id).run();
    await sendPush(env, [b.user_id], { title, body, bookingId: b.id });
    sent++;
  }
  return sent;
}
