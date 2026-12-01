import { router } from 'expo-router';
import { Linking, Pressable, View } from 'react-native';

import { fmtPhone, intlPhone, relDay } from '@/data/format';
import type { Booking, Hall } from '@/data/types';
import { makeStyles, radius, space, useColors } from '@/theme';
import { CaretLeft, ClockCountdown, Phone, Receipt, WhatsappLogo } from '@/ui/icons';
import { IconButton } from '@/ui/kit';
import { T } from '@/ui/T';
import { DateLeaf, slotOf, StatusTag, useRemaining } from './booking';

/** A booking as the hall sees it: who, when, and what it is waiting for. */
export function OwnerBookingRow({ booking: b, hall, compact }: { booking: Booking; hall: Hall; compact?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const remaining = useRemaining(b.status === 'tentative' ? b.expiresAt : null);
  return (
    <Pressable
      onPress={() => router.push(`/owner/booking/${b.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`حجز ${b.customerName}`}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.85 : 1 }]}
    >
      {compact ? null : <DateLeaf date={b.date} tone={b.status === 'confirmed' ? 'primary' : 'muted'} />}
      <View style={{ flex: 1, gap: 3 }}>
        <T v="h3" numberOfLines={1}>
          {b.customerName}
        </T>
        <T v="small" color="ink2" numberOfLines={1}>
          {b.eventType} · {slotOf(hall, b.slotId).label}
          {compact ? '' : ` · ${relDay(b.date)}`}
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <StatusTag status={b.status} />
          {b.status === 'review' ? (
            <View style={styles.inline}>
              <Receipt size={13} color={colors.brass} weight="bold" />
              <T v="caption" color="brass">
                إيصال بانتظار مراجعتك
              </T>
            </View>
          ) : null}
          {remaining ? (
            <View style={styles.inline}>
              <ClockCountdown size={13} color={colors.amber} weight="bold" />
              <T v="caption" color="amber">
                باقي {remaining}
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
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
}));
