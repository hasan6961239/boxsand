import { router } from 'expo-router';
import { View } from 'react-native';

import { fmtRange, money } from '@/data/format';
import type { Block, Booking, DayAvailability, ISO, OwnedHall, Period, SlotState } from '@/data/model';
import { isSpecialDay, periodPrice } from '@/data/slots';
import { OwnerBookingRow } from '@/features/owner';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Plus, Prohibit } from '@/ui/icons';
import { Note } from '@/ui/kit';
import { T } from '@/ui/T';

type Props = {
  hall: OwnedHall;
  date: ISO;
  day: DayAvailability | undefined;
  /** Bookings of this date that still hold their time, in order of time. */
  bookings: Booking[];
  /** Closures of this date. */
  blocks: Block[];
  past: boolean;
  /** Looking only: an employee who may not add bookings or close days. */
  readOnly?: boolean;
  /** Which reopening is in flight: a period's id, 'day', or null. */
  reopening: string | null;
  onAdd: (period: Period) => void;
  onClose: (period: Period | null) => void;
  onReopen: (period: Period | null) => void;
};

/** One day of a hall that sells ready-made periods: each period with its price that day, and what holds it. */
export function DayPeriods({ hall, date, day, bookings, blocks, past, readOnly, reopening, onAdd, onClose, onReopen }: Props) {
  const styles = useStyles();
  const colors = useColors();
  const special = isSpecialDay(hall, date);
  const wholeDay = blocks.find((x) => x.periodId === null);
  const known = new Set(hall.periods.map((p) => p.id));
  // Bookings made under a period the hall has since removed still hold their hours.
  const others = bookings.filter((b) => !b.periodId || !known.has(b.periodId));

  if (hall.periods.length === 0) {
    return (
      <View style={{ gap: space.md }}>
        <Note text="لم تُضف للصالة فترات بعد، فلا شيء يُحجز في هذا اليوم. أضف الفترات وأسعارها من إعدادات الصالة." />
        <Button label="إعدادات الصالة" variant="soft" size="md" onPress={() => router.push('/owner/hall')} />
        {others.map((b) => (
          <OwnerBookingRow key={b.id} booking={b} compact />
        ))}
      </View>
    );
  }

  return (
    <View style={{ gap: space.xl }}>
      {wholeDay ? (
        <View style={styles.closed}>
          <Prohibit size={20} color={colors.ink2} weight="bold" />
          <View style={{ flex: 1 }}>
            <T v="bodyM">اليوم كله مغلق أمام الحجز</T>
            {wholeDay.reason ? (
              <T v="small" color="ink2">
                {wholeDay.reason}
              </T>
            ) : null}
          </View>
          {past || readOnly ? null : <Button label="فتح اليوم" variant="outline" size="md" full={false} loading={reopening === 'day'} onPress={() => onReopen(null)} />}
        </View>
      ) : null}

      {hall.periods.map((p) => {
        const state: SlotState = day?.periods[p.id] ?? 'free';
        const mine = bookings.filter((b) => b.periodId === p.id);
        const block = blocks.find((x) => x.periodId === p.id);
        const price = periodPrice(hall, p, date);
        return (
          <View key={p.id} style={{ gap: space.sm }}>
            <View style={styles.head}>
              <View style={{ flex: 1 }}>
                <T v="h3" numberOfLines={1}>
                  {p.name}
                </T>
                <T v="small" color="ink2">
                  {fmtRange(p.from, p.to)}
                </T>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <T v="h3">{money(price)}</T>
                {special && p.specialPrice !== p.price ? (
                  <T v="caption" color="brass">
                    سعر خاص
                  </T>
                ) : null}
              </View>
            </View>

            {mine.length > 0 ? (
              mine.map((b) => <OwnerBookingRow key={b.id} booking={b} compact />)
            ) : wholeDay ? null : state === 'blocked' ? (
              <View style={styles.closed}>
                <Prohibit size={20} color={colors.ink2} weight="bold" />
                <View style={{ flex: 1 }}>
                  <T v="bodyM">مغلقة أمام الحجز</T>
                  {block?.reason ? (
                    <T v="small" color="ink2">
                      {block.reason}
                    </T>
                  ) : null}
                </View>
                {past || readOnly ? null : <Button label="فتح" variant="outline" size="md" full={false} loading={reopening === p.id} onPress={() => onReopen(p)} />}
              </View>
            ) : state !== 'free' ? (
              <T v="small" color="ink2">
                وقت هذه الفترة مشغول بحجز آخر في هذا اليوم.
              </T>
            ) : past ? (
              <T v="small" color="ink3">
                لم تُحجز.
              </T>
            ) : readOnly ? (
              <T v="small" color="green">
                متاحة للحجز.
              </T>
            ) : (
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button label="إضافة حجز" variant="soft" size="md" icon={Plus} style={{ flex: 1 }} onPress={() => onAdd(p)} />
                <Button label="إغلاق" variant="outline" size="md" icon={Prohibit} full={false} onPress={() => onClose(p)} />
              </View>
            )}
          </View>
        );
      })}

      {others.length > 0 ? (
        <View style={{ gap: space.sm }}>
          <T v="smallM" color="ink2">
            حجوزات بأوقات خارج الفترات الحالية
          </T>
          {others.map((b) => (
            <OwnerBookingRow key={b.id} booking={b} compact />
          ))}
        </View>
      ) : null}

      {!past && !readOnly && !wholeDay && hall.periods.length > 1 ? <Button label="إغلاق اليوم كله" variant="ghost" size="md" icon={Prohibit} onPress={() => onClose(null)} /> : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  closed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.sand,
    borderRadius: radius.lg,
    padding: space.md,
    minHeight: 64,
  },
}));
