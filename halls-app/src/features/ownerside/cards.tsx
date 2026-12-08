import { router } from 'expo-router';
import { Pressable, View } from 'react-native';

import { fmtDate, guestsText, money, relDay } from '@/data/format';
import { useSession } from '@/data/hooks';
import type { Booking } from '@/data/model';
import { bookingSlot } from '@/data/slots';
import { closedByText, useRemaining } from '@/features/booking';
import { ContactButtons } from '@/features/owner';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { BellRinging, CaretLeft, ClockCountdown } from '@/ui/icons';
import { Divider } from '@/ui/kit';
import { T } from '@/ui/T';
import { isOver } from './words';

const open = (id: string) => router.push({ pathname: '/owner/booking/[id]', params: { id } });

/**
 * A request the hall has to answer: who, when, what was sent, and how long is
 * left. Built to be the loudest thing on the page.
 */
export function RequestCard({ booking: b }: { booking: Booking }) {
  const colors = useColors();
  const styles = useStyles();
  const left = useRemaining(b.respondBy);
  const answers = useSession().can('decide');
  return (
    <View style={styles.request}>
      <Pressable
        onPress={() => open(b.id)}
        accessibilityRole="button"
        accessibilityLabel={`طلب حجز من ${b.customerName} بانتظار ردّك`}
        style={({ pressed }) => ({ gap: space.md, opacity: pressed ? 0.8 : 1 })}
      >
        <View style={styles.requestHead}>
          <View style={styles.bell}>
            <BellRinging size={22} color={colors.red} weight="fill" />
          </View>
          <View style={{ flex: 1 }}>
            <T v="h2" numberOfLines={1}>
              {b.customerName}
            </T>
            <T v="small" color="ink2">
              {fmtDate(b.date)} · {bookingSlot(b)}
            </T>
          </View>
        </View>
        <T v="small" color="ink2">
          أرسل إيصال العربون ({money(b.deposit)}){b.receipt?.reference ? ` · رقم الحوالة ${b.receipt.reference}` : ''}
        </T>
      </Pressable>
      <Divider />
      <View style={styles.requestFoot}>
        <View style={styles.left}>
          <ClockCountdown size={16} color={colors.red} weight="bold" />
          <T v="smallM" color="red" style={{ flex: 1 }}>
            {isOver(left) ? 'انتهت مهلة الردّ' : left ? `باقي للردّ ${left}` : 'بانتظار ردّك'}
          </T>
        </View>
        <Button label={answers ? 'راجع الطلب وردّ' : 'عرض الطلب'} size="md" full={false} onPress={() => open(b.id)} />
      </View>
    </View>
  );
}

/** A deposit the hall owes back, with the way to record that it was returned. */
export function RefundDueRow({ booking: b, onRecord }: { booking: Booking; onRecord: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  return (
    <View style={styles.refund}>
      <Pressable
        onPress={() => open(b.id)}
        accessibilityRole="button"
        accessibilityLabel={`عربون ${b.customerName} بانتظار الإرجاع، ${money(b.deposit)}`}
        style={({ pressed }) => [styles.refundHead, { opacity: pressed ? 0.8 : 1 }]}
      >
        <View style={{ flex: 1 }}>
          <T v="h3" numberOfLines={1}>
            {b.customerName}
          </T>
          <T v="small" color="ink2">
            {[closedByText(b), `حجز ${fmtDate(b.date)}`].filter(Boolean).join(' · ')}
          </T>
        </View>
        <T v="h3" color="amber">
          {money(b.deposit)}
        </T>
        <CaretLeft size={16} color={colors.ink3} weight="bold" />
      </Pressable>
      <Button label="سجّلت إرجاع العربون" variant="outline" size="md" onPress={onRecord} />
    </View>
  );
}

/** An event taking place today: who to expect, and what they still owe at the door. */
export function TodayEvent({ booking: b }: { booking: Booking }) {
  const styles = useStyles();
  const rest = Math.max(0, b.price - b.deposit);
  return (
    <View style={styles.today}>
      <Pressable
        onPress={() => open(b.id)}
        accessibilityRole="button"
        accessibilityLabel={`مناسبة اليوم: ${b.customerName}`}
        style={({ pressed }) => ({ flex: 1, opacity: pressed ? 0.8 : 1 })}
      >
        <T v="caption" color="primaryText">
          {relDay(b.date)} · {bookingSlot(b)}
        </T>
        <T v="h2" numberOfLines={1}>
          {b.customerName}
        </T>
        <T v="small" color="ink2">
          {[b.eventType, b.guests ? guestsText(b.guests) : '', rest > 0 ? `الباقي ${money(rest)}` : ''].filter(Boolean).join(' · ') || b.code}
        </T>
      </Pressable>
      <ContactButtons phone={b.customerPhone} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  request: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.red,
    padding: space.lg,
    gap: space.md,
  },
  requestHead: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  bell: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: colors.redSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  requestFoot: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  left: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6 },
  refund: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.md,
    gap: space.md,
  },
  refundHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
  today: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.lg,
  },
}));
