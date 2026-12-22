import * as Clipboard from 'expo-clipboard';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { dayName, dayNum, daysText, fmtDate, fmtRemaining, guestsText, money, monthName, statusLabel, statusTone } from '@/data/format';
import type { Booking, BookingStatus, PaymentMethod } from '@/data/model';
import { bookingSlot } from '@/data/slots';
import { useOverlays } from '@/state/overlays';
import { fonts, makeStyles, radius, space, useColors } from '@/theme';
import { Bank, Check, Copy, Wallet } from '@/ui/icons';
import { Tag } from '@/ui/kit';
import { T } from '@/ui/T';

export function StatusTag({ status }: { status: BookingStatus }) {
  return <Tag label={statusLabel[status]} tone={statusTone[status]} />;
}

/**
 * Every day of a booking of several days, with its occasion and price. Nothing
 * for a booking of one day.
 */
export function GroupDays({ booking }: { booking: Pick<Booking, 'group' | 'id'> }) {
  const styles = useStyles();
  const colors = useColors();
  const days = booking.group?.days ?? [];
  if (days.length < 2) return null;
  return (
    <View style={styles.groupCard}>
      <T v="h3">أيام الحجز: {daysText(days.length)}</T>
      {days.map((d) => (
        <View key={d.id} style={styles.groupDay}>
          <View style={[styles.groupDot, { backgroundColor: d.id === booking.id ? colors.primary : colors.line }]} />
          <View style={{ flex: 1 }}>
            <T v="bodyM">{fmtDate(d.date)}</T>
            <T v="small" color="ink2">
              {[d.eventType, d.slotLabel].filter(Boolean).join(' · ')}
            </T>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            {d.listPrice > d.price ? (
              <T v="caption" color="ink3" style={{ textDecorationLine: 'line-through' }}>
                {money(d.listPrice)}
              </T>
            ) : null}
            <T v="bodyM" color={d.listPrice > d.price ? 'green' : 'ink'}>
              {money(d.price)}
            </T>
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * Where the deposit stands after a booking that did not go through: owed by the
 * hall until it records that it returned it, never received, or staying with
 * the hall. Nothing for other bookings.
 */
export function RefundTag({ booking }: { booking: Pick<Booking, 'refundDue' | 'refundedAt' | 'depositMissing' | 'depositKept'> }) {
  if (booking.refundDue) return <Tag label="العربون بانتظار الإرجاع" tone="amber" />;
  if (booking.refundedAt) return <Tag label="أُرجع العربون" tone="green" />;
  if (booking.depositMissing) return <Tag label="لم يصل العربون" tone="red" />;
  if (booking.depositKept) return <Tag label="العربون لا يُرجَع" />;
  return null;
}

/** Who ended a booking that is no longer live, in the words each side reads. */
export function closedByText(b: Pick<Booking, 'status' | 'closedBy'>): string | null {
  if (b.status === 'expired') return 'انتهت مهلة تحويل العربون';
  if (b.status === 'rejected') return 'رفضته الصالة';
  if (b.status !== 'cancelled') return null;
  if (b.closedBy === 'customer') return 'ألغاه الزبون';
  if (b.closedBy === 'hall') return 'ألغته الصالة';
  return 'أُلغي لأن الصالة لم تردّ خلال المهلة';
}

/**
 * Milliseconds left until `until`, re-rendered every 15 s so it stays current.
 * Null when there is nothing to count down to.
 */
export function useTimeLeft(until: number | null | undefined): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!until) return;
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, [until]);
  return until ? until - now : null;
}

/** The same countdown in words. */
export function useRemaining(until: number | null | undefined): string | null {
  const left = useTimeLeft(until);
  return left === null ? null : fmtRemaining(left);
}

/** Date block shown like a torn-off calendar leaf. */
export function DateLeaf({ date, tone = 'primary' }: { date: string; tone?: 'primary' | 'muted' }) {
  const colors = useColors();
  const styles = useStyles();
  const muted = tone === 'muted';
  return (
    <View style={[styles.leaf, { backgroundColor: muted ? colors.sand : colors.primarySoft }]}>
      <T v="caption" color={muted ? 'ink2' : 'primaryText'} center>
        {dayName(date)}
      </T>
      <T center style={[styles.leafNum, { color: muted ? colors.ink2 : colors.primaryText }]}>
        {dayNum(date)}
      </T>
      <T v="caption" color={muted ? 'ink2' : 'primaryText'} center>
        {monthName(date)}
      </T>
    </View>
  );
}

/**
 * The booking as a ticket: details above the perforation, code and status below.
 * The side notches are discs in the page colour laid over the card edge.
 */
export function Ticket({ booking, hallName }: { booking: Booking; hallName: string }) {
  const colors = useColors();
  const styles = useStyles();
  const confirmed = booking.status === 'confirmed';
  return (
    <View style={styles.ticket}>
      <View style={styles.ticketTop}>
        <DateLeaf date={booking.date} />
        <View style={{ flex: 1, gap: 2 }}>
          <T v="h1" numberOfLines={1}>
            {hallName}
          </T>
          <T v="small" color="ink2">
            {bookingSlot(booking)}
          </T>
          {booking.eventType || booking.guests ? (
            <T v="small" color="ink2">
              {[booking.eventType, booking.guests ? guestsText(booking.guests) : ''].filter(Boolean).join(' · ')}
            </T>
          ) : null}
        </View>
      </View>
      <View style={styles.perforation}>
        <View style={[styles.notch, { start: -11 }]} />
        <View style={styles.dashes} />
        <View style={[styles.notch, { end: -11 }]} />
      </View>
      <View style={styles.ticketBottom}>
        <View>
          <T v="caption" color="ink3">
            رقم الحجز
          </T>
          <View style={styles.code}>
            <T v="h2" style={{ fontFamily: fonts.display, letterSpacing: 1 }} selectable>
              {booking.code}
            </T>
            <CopyButton text={booking.code} label="نسخ رقم الحجز" done="نُسخ رقم الحجز" />
          </View>
        </View>
        {confirmed ? (
          <View style={styles.stamp}>
            <Check size={15} color={colors.green} weight="bold" />
            <T v="h3" color="green">
              مؤكد
            </T>
          </View>
        ) : (
          <StatusTag status={booking.status} />
        )}
      </View>
    </View>
  );
}

/** "Copy" beside a number: one tap puts it on the clipboard and says so. */
function CopyButton({ text, label, done }: { text: string; label: string; done: string }) {
  const colors = useColors();
  const styles = useStyles();
  const { toast } = useOverlays();
  return (
    <Pressable
      onPress={async () => {
        const copied = await Clipboard.setStringAsync(text).catch(() => false);
        toast(copied ? done : 'تعذّر النسخ على هذا الجهاز.');
      }}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.copy, { opacity: pressed ? 0.6 : 1 }]}
    >
      <Copy size={15} color={colors.primaryText} weight="bold" />
      <T v="caption" color="primaryText">
        نسخ
      </T>
    </Pressable>
  );
}

/** Where to send the deposit, with one-tap copy of the account number. */
export function PaymentCard({ method, selected, onSelect }: { method: PaymentMethod; selected?: boolean; onSelect?: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  const IconCmp = method.kind === 'bank' ? Bank : Wallet;
  return (
    <Pressable
      onPress={onSelect}
      disabled={!onSelect}
      accessibilityRole={onSelect ? 'radio' : undefined}
      accessibilityState={onSelect ? { selected: !!selected } : undefined}
      style={[styles.pay, selected ? { borderColor: colors.primary, borderWidth: 1.5 } : null]}
    >
      <View style={styles.payHead}>
        <View style={styles.payIcon}>
          <IconCmp size={19} color={colors.primaryText} weight="bold" />
        </View>
        <View style={{ flex: 1 }}>
          <T v="bodyM" numberOfLines={1}>
            {method.provider}
          </T>
          <T v="small" color="ink2" numberOfLines={1}>
            {method.holder}
          </T>
        </View>
      </View>
      <View style={styles.payNumber}>
        <T v="h3" style={{ fontFamily: fonts.displayMed, letterSpacing: 0.5 }} selectable>
          {method.number}
        </T>
        <CopyButton text={method.number} label={`نسخ رقم ${method.provider}`} done="نُسخ الرقم" />
      </View>
    </Pressable>
  );
}

const STEPS = ['حجز مبدئي', 'تحويل العربون', 'ردّ الصالة', 'مؤكد'];

/** Where the booking stands on the road to confirmation. Nothing once it has left that road. */
export function Progress({ status }: { status: BookingStatus }) {
  const colors = useColors();
  const styles = useStyles();
  const reached = status === 'tentative' ? 1 : status === 'review' ? 2 : status === 'confirmed' ? 4 : 0;
  if (reached === 0) return null;
  return (
    <View style={styles.progress} accessibilityLabel={`المرحلة: ${statusLabel[status]}`}>
      {STEPS.map((label, i) => {
        const done = i < reached;
        const current = i === reached;
        return (
          <View key={label} style={styles.step}>
            <View style={styles.stepTrack}>
              <View style={[styles.stepBar, { backgroundColor: i === 0 ? 'transparent' : done || current ? colors.primary : colors.line }]} />
              <View
                style={[
                  styles.stepDot,
                  done
                    ? { backgroundColor: colors.primary, borderColor: colors.primary }
                    : current
                      ? { backgroundColor: colors.surface, borderColor: colors.primary }
                      : { backgroundColor: colors.surface, borderColor: colors.line },
                ]}
              >
                {done ? <Check size={11} color={colors.white} weight="bold" /> : null}
              </View>
              <View
                style={[
                  styles.stepBar,
                  { backgroundColor: i === STEPS.length - 1 ? 'transparent' : done && i + 1 <= reached ? colors.primary : colors.line },
                ]}
              />
            </View>
            <T v="caption" color={done || current ? 'ink' : 'ink3'} center>
              {label}
            </T>
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  groupCard: {
    gap: space.md,
    padding: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  groupDay: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  groupDot: { width: 10, height: 10, borderRadius: 5 },
  leaf: { width: 68, borderRadius: radius.md, paddingVertical: 8, alignItems: 'center' },
  leafNum: { fontFamily: fonts.display, fontSize: 26, lineHeight: 34 },
  ticket: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line },
  ticketTop: { flexDirection: 'row', gap: space.md, padding: space.lg, alignItems: 'center' },
  perforation: { height: 22, justifyContent: 'center' },
  dashes: { marginHorizontal: 18, borderTopWidth: 1.5, borderColor: colors.line, borderStyle: 'dashed' },
  notch: {
    position: 'absolute',
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.line,
  },
  ticketBottom: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: space.lg,
    paddingBottom: space.lg,
    paddingTop: 6,
  },
  stamp: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: colors.green,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 3,
    transform: [{ rotate: '-4deg' }],
  },
  pay: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.md,
    gap: space.md,
  },
  payHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  payIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  payNumber: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    paddingHorizontal: 12,
    height: 44,
  },
  code: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  copy: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, height: 32 },
  progress: { flexDirection: 'row' },
  step: { flex: 1, gap: 6 },
  stepTrack: { flexDirection: 'row', alignItems: 'center' },
  stepBar: { flex: 1, height: 2 },
  stepDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
