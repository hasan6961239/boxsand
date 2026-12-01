import { Fragment } from 'react';
import { View } from 'react-native';

import { fmtRange, hoursText, money } from '@/data/format';
import type { Hall } from '@/data/model';
import { openWindow } from '@/data/slots';
import { makeStyles, radius, space } from '@/theme';
import { Divider } from '@/ui/kit';
import { T } from '@/ui/T';

import { hasSpecialPrice, specialDaysText } from './words';

/**
 * What the hall charges, in the terms the hall itself set: its periods with
 * their hours and prices, or its price per hour and opening hours.
 */
export function Prices({ hall }: { hall: Hall }) {
  const styles = useStyles();
  const special = hasSpecialPrice(hall);
  const specialDays = specialDaysText(hall.specialDays);

  if (hall.bookingMode === 'hourly') {
    const r = hall.hourly;
    const [open, close] = openWindow(r);
    const allDay = close - open >= 1440;
    return (
      <View style={{ gap: space.md }}>
        <T v="body" color="ink2">
          تُحجز هذه الصالة بالساعة: تختار ساعة البداية وعدد الساعات.
        </T>
        <View style={styles.card}>
          <Line label="سعر الساعة" value={money(r.price)} />
          {special ? (
            <>
              <Divider />
              <Line label="سعر الساعة في الأيام الخاصة" note={specialDays} value={money(r.specialPrice)} brass />
            </>
          ) : null}
          <Divider />
          <Line label="ساعات الحجز" value={allDay ? 'على مدار الساعة' : fmtRange(r.openFrom, r.openTo)} />
          <Divider />
          <Line label="أقل مدة للحجز" value={hoursText(r.minHours)} />
        </View>
      </View>
    );
  }

  if (hall.periods.length === 0) {
    return (
      <T v="body" color="ink2">
        لم تحدد الصالة فتراتها وأسعارها بعد.
      </T>
    );
  }

  return (
    <View style={{ gap: space.md }}>
      <View style={styles.card}>
        {hall.periods.map((p, i) => {
          const differs = hall.specialDays.length > 0 && p.specialPrice !== p.price;
          return (
            <Fragment key={p.id}>
              {i > 0 ? <Divider /> : null}
              <View style={styles.line}>
                <View style={{ flex: 1 }}>
                  <T v="bodyM">{p.name}</T>
                  <T v="small" color="ink2">
                    {fmtRange(p.from, p.to)}
                  </T>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <T v="h3">{money(p.price)}</T>
                  {differs ? (
                    <T v="small" color="brass">
                      {money(p.specialPrice)} في الأيام الخاصة
                    </T>
                  ) : null}
                </View>
              </View>
            </Fragment>
          );
        })}
      </View>
      {special ? (
        <T v="small" color="ink2">
          الأيام الخاصة في هذه الصالة: {specialDays}.
        </T>
      ) : null}
    </View>
  );
}

function Line({ label, note, value, brass }: { label: string; note?: string; value: string; brass?: boolean }) {
  const styles = useStyles();
  return (
    <View style={styles.line}>
      <View style={{ flex: 1 }}>
        <T v="body" color="ink2">
          {label}
        </T>
        {note ? (
          <T v="small" color="ink3">
            {note}
          </T>
        ) : null}
      </View>
      <T v="h3" color={brass ? 'brass' : 'ink'}>
        {value}
      </T>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space.lg,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.md, minHeight: 52 },
}));
