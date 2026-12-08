import { Fragment } from 'react';
import { View } from 'react-native';

import { todayISO } from '@/data/dates';
import { fmtRange, hoursText, money } from '@/data/format';
import type { Hall } from '@/data/model';
import { eventPrice, offerScope, offerValue, pricesByEvent, runningOffers } from '@/data/offers';
import { openWindow } from '@/data/slots';
import { makeStyles, radius, space, useColors } from '@/theme';
import { SealPercent } from '@/ui/icons';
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
        <EventPrices hall={hall} />
        <Offers hall={hall} />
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
      <EventPrices hall={hall} />
      <Offers hall={hall} />
    </View>
  );
}

/** What each occasion costs, when the hall prices them separately. An occasion without its own price costs the period's. */
function EventPrices({ hall }: { hall: Hall }) {
  const styles = useStyles();
  if (!pricesByEvent(hall)) return null;
  const hourly = hall.bookingMode === 'hourly';
  const slots: { id: string | null; name: string; base: number }[] = hourly
    ? [{ id: null, name: 'الساعة', base: hall.hourly.price }]
    : hall.periods.map((p) => ({ id: p.id, name: p.name, base: p.price }));
  return (
    <View style={{ gap: space.sm }}>
      <T v="h3">الأسعار حسب نوع المناسبة</T>
      <View style={styles.card}>
        {hall.eventTypes!.map((t, i) => {
          const own = slots.map((s) => ({ ...s, price: eventPrice(hall, t.id, s.id) }));
          return (
            <Fragment key={t.id}>
              {i > 0 ? <Divider /> : null}
              <View style={styles.line}>
                <T v="bodyM" style={{ flex: 1 }}>
                  {t.name}
                </T>
                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                  {own.map((s) => (
                    <T key={s.id ?? 'hour'} v={slots.length > 1 ? 'small' : 'h3'} color={s.price ? 'ink' : 'ink2'}>
                      {slots.length > 1 ? `${s.name}: ` : ''}
                      {money(s.price?.price ?? s.base)}
                      {hourly ? ' للساعة' : ''}
                    </T>
                  ))}
                </View>
              </View>
            </Fragment>
          );
        })}
      </View>
    </View>
  );
}

/** The hall's offers that are running or coming. */
export function Offers({ hall }: { hall: Hall }) {
  const styles = useStyles();
  const colors = useColors();
  const offers = runningOffers(hall, todayISO());
  if (offers.length === 0) return null;
  return (
    <View style={{ gap: space.sm }}>
      <T v="h3">العروض</T>
      {offers.map((o) => (
        <View key={o.id} style={styles.offer}>
          <SealPercent size={22} color={colors.green} weight="fill" />
          <View style={{ flex: 1, gap: 2 }}>
            <T v="bodyM">
              {o.title} · {offerValue(o, hall.bookingMode === 'hourly' && o.kind === 'price')}
            </T>
            <T v="small" color="ink2">
              {offerScope(o, hall)}
            </T>
          </View>
        </View>
      ))}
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
  offer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    backgroundColor: colors.greenSoft,
  },
}));
