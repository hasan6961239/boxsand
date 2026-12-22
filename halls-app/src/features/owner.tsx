import { router } from 'expo-router';
import { Linking, Pressable, View } from 'react-native';

import { fmtPhone, intlPhone, relDay } from '@/data/format';
import type { Booking } from '@/data/model';
import { bookingSlotShort } from '@/data/slots';
import { makeStyles, radius, space, useColors } from '@/theme';
import { BellRinging, CaretLeft, ClockCountdown, Phone, WhatsappLogo } from '@/ui/icons';
import { IconButton } from '@/ui/kit';
import { T } from '@/ui/T';
import { DateLeaf, RefundTag, StatusTag, useRemaining } from './booking';

/** A booking as the hall sees it: who, when, and what it is waiting for. */
export function OwnerBookingRow({ booking: b, compact }: { booking: Booking; compact?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const holdLeft = useRemaining(b.status === 'tentative' ? b.expiresAt : null);
  const answerLeft = useRemaining(b.status === 'review' ? b.respondBy : null);
  return (
    <Pressable
      onPress={() => router.push(`/owner/booking/${b.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`حجز ${b.customerName}`}
      style={({ pressed }) => [styles.row, b.status === 'review' ? styles.rowUrgent : null, { opacity: pressed ? 0.85 : 1 }]}
    >
      {compact ? null : <DateLeaf date={b.date} tone={b.status === 'confirmed' ? 'primary' : 'muted'} />}
      <View style={{ flex: 1, gap: 3 }}>
        <T v="h3" numberOfLines={1}>
          {b.customerName}
        </T>
        <T v="small" color="ink2" numberOfLines={1}>
          {[b.eventType, bookingSlotShort(b), compact ? '' : relDay(b.date)].filter(Boolean).join(' · ')}
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <StatusTag status={b.status} />
          <RefundTag booking={b} />
          {b.status === 'review' ? (
            <View style={styles.inline}>
              <BellRinging size={13} color={colors.red} weight="fill" />
              <T v="caption" color="red">
                {answerLeft ? `ردّ خلال ${answerLeft}` : 'بانتظار ردّك'}
              </T>
            </View>
          ) : null}
          {holdLeft ? (
            <View style={styles.inline}>
              <ClockCountdown size={13} color={colors.amber} weight="bold" />
              <T v="caption" color="amber">
                باقي {holdLeft}
              </T>
            </View>
          ) : null}
          {b.source === 'manual' ? (
            <T v="caption" color="ink3">
              حجز يدوي
            </T>
          ) : null}
        </View>
      </View>
      <CaretLeft size={16} color={colors.ink3} weight="bold" />
    </Pressable>
  );
}

/** Call or message a customer. The number is the one they gave with the booking. */
export function ContactButtons({ phone }: { phone: string }) {
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <IconButton icon={Phone} label={`اتصال بـ ${fmtPhone(phone)}`} onPress={() => Linking.openURL(`tel:+${intlPhone(phone)}`)} />
      <IconButton icon={WhatsappLogo} label="واتساب" onPress={() => Linking.openURL(`https://wa.me/${intlPhone(phone)}`)} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.md,
  },
  rowUrgent: { borderColor: colors.red, borderWidth: 1.5 },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
}));
