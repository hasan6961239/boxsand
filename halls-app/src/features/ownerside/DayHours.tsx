import { View } from 'react-native';

import { fmtRange, hoursText, money } from '@/data/format';
import type { Block, Booking, DayAvailability, ISO, OwnedHall } from '@/data/model';
import { hourRate, isSpecialDay, openWindow } from '@/data/slots';
import { OwnerBookingRow } from '@/features/owner';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Plus, Prohibit } from '@/ui/icons';
import { T } from '@/ui/T';
import { endOf } from './words';

type Props = {
  hall: OwnedHall;
  date: ISO;
  day: DayAvailability | undefined;
  /** Bookings of this date that still hold their time, in order of time. */
  bookings: Booking[];
  /** Closures of this date (in this mode always the whole day). */
  blocks: Block[];
  past: boolean;
  /** Looking only: an employee who may not add bookings or close days. */
  readOnly?: boolean;
  reopening: boolean;
  onAdd: () => void;
  onClose: () => void;
  onReopen: () => void;
};

type Stretch = { kind: 'free'; from: number; to: number } | { kind: 'taken'; from: number; to: number; booking: Booking | undefined };

/** The opening window cut into what is taken and what is still free, in order of time. */
function stretches(hall: OwnedHall, day: DayAvailability | undefined, bookings: Booking[]): { list: Stretch[]; loose: Booking[] } {
  const [open, close] = openWindow(hall.hourly);
  const left = [...bookings];
  const list: Stretch[] = [];
  let cursor = open;
  for (const t of day?.busy ?? []) {
    if (t.from > cursor) list.push({ kind: 'free', from: cursor, to: t.from });
    const i = left.findIndex((b) => b.from < t.to && endOf(b) > t.from);
    list.push({ kind: 'taken', from: t.from, to: t.to, booking: i >= 0 ? left.splice(i, 1)[0] : undefined });
    cursor = Math.max(cursor, t.to);
  }
  if (cursor < close) list.push({ kind: 'free', from: cursor, to: close });
  return { list, loose: left };
}

/** One day of a hall that rents by the hour: its bookings in order of time, with the free stretches between them. */
export function DayHours({ hall, date, day, bookings, blocks, past, readOnly, reopening, onAdd, onClose, onReopen }: Props) {
  const styles = useStyles();
  const colors = useColors();
  const closed = blocks[0];
  const special = isSpecialDay(hall, date) && hall.hourly.specialPrice !== hall.hourly.price;
  const [open, close] = openWindow(hall.hourly);
  const { list, loose } = stretches(hall, day, bookings);
  const minMinutes = hall.hourly.minHours * 60;
  const canAdd = !past && !closed && list.some((s) => s.kind === 'free' && s.to - s.from >= minMinutes);

  return (
    <View style={{ gap: space.md }}>
      <View style={styles.rate}>
        <T v="small" color="ink2">
          الساعة {money(hourRate(hall, date))}
          {special ? ' · سعر خاص' : ''}
        </T>
        <T v="small" color="ink2">
          {fmtRange(open, close)} · أقل مدة {hoursText(hall.hourly.minHours)}
        </T>
      </View>

      {closed ? (
        <View style={styles.closed}>
          <Prohibit size={20} color={colors.ink2} weight="bold" />
          <View style={{ flex: 1 }}>
            <T v="bodyM">اليوم مغلق أمام الحجز</T>
            {closed.reason ? (
              <T v="small" color="ink2">
                {closed.reason}
              </T>
            ) : null}
          </View>
          {past || readOnly ? null : <Button label="فتح اليوم" variant="outline" size="md" full={false} loading={reopening} onPress={onReopen} />}
        </View>
      ) : null}

      {list.map((s) =>
        s.kind === 'taken' ? (
          s.booking ? (
            <OwnerBookingRow key={s.booking.id} booking={s.booking} compact />
          ) : (
            <View key={`t${s.from}`} style={styles.free}>
              <T v="smallM" color="ink2">
                محجوز
              </T>
              <T v="small" color="ink2">
                {fmtRange(s.from, s.to)}
              </T>
            </View>
          )
        ) : past || closed ? null : (
          <View key={`f${s.from}`} style={styles.free}>
            <T v="smallM" color="green">
              متاح
            </T>
            <T v="small" color="ink2" style={{ flex: 1 }}>
              {fmtRange(s.from, s.to)} · {hoursText(Math.floor((s.to - s.from) / 60))}
            </T>
            {s.to - s.from < minMinutes ? (
              <T v="caption" color="ink3">
                أقصر من أقل مدة
              </T>
            ) : null}
          </View>
        ),
      )}
      {loose.map((b) => (
        <OwnerBookingRow key={b.id} booking={b} compact />
      ))}

      {past && bookings.length === 0 ? (
        <T v="small" color="ink3">
          لا حجوزات في هذا اليوم.
        </T>
      ) : null}

      {past || closed || readOnly ? null : (
        <View style={{ flexDirection: 'row', gap: space.sm, marginTop: space.xs }}>
          <Button label="إضافة حجز" variant="soft" size="md" icon={Plus} style={{ flex: 1 }} disabled={!canAdd} onPress={onAdd} />
          <Button label="إغلاق اليوم" variant="outline" size="md" icon={Prohibit} full={false} onPress={onClose} />
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  rate: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  closed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.sand,
    borderRadius: radius.lg,
    padding: space.md,
    minHeight: 64,
  },
  free: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    minHeight: 46,
    borderRadius: radius.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: colors.line,
    paddingHorizontal: space.md,
  },
}));
