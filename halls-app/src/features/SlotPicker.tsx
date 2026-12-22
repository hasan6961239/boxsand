import { Pressable, View } from 'react-native';

import { todayISO } from '@/data/dates';
import { fmtClock, fmtRange, hoursText, money, priceSpan } from '@/data/format';
import type { DayAvailability, Hall, ISO, SlotChoice, SlotState } from '@/data/model';
import { endsFor, freeStarts, hourCells, isPeriodChoice, isSpecialDay, quotesOn } from '@/data/slots';
import { fonts, makeStyles, radius, space, useColors } from '@/theme';
import { Minus, Plus } from '@/ui/icons';
import { IconButton, Tag } from '@/ui/kit';
import { T } from '@/ui/T';

type Props = {
  hall: Hall;
  date: ISO;
  /** That date's availability. While it is still loading nothing can be chosen. */
  day: DayAvailability | undefined;
  value: SlotChoice | null;
  onChange: (choice: SlotChoice | null) => void;
};

const takenLabel: Record<Exclude<SlotState, 'free'>, string> = {
  tentative: 'حجز مبدئي',
  booked: 'محجوزة',
  blocked: 'غير متاحة',
};

/**
 * Choosing the time of an event on one date, in whichever way the hall sells
 * it: one of its ready-made periods, or a start hour and a number of hours.
 */
export function SlotPicker(props: Props) {
  return props.hall.bookingMode === 'hourly' ? <HoursPicker {...props} /> : <PeriodPicker {...props} />;
}

function PeriodPicker({ hall, date, day, value, onChange }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const special = isSpecialDay(hall, date);
  const closed = !day || day.state === 'past';
  return (
    <View style={{ gap: space.sm }} accessibilityRole="radiogroup">
      {hall.periods.map((p) => {
        const state: SlotState = day?.periods[p.id] ?? 'free';
        const free = !closed && state === 'free';
        const on = !!value && isPeriodChoice(value) && value.periodId === p.id;
        // Before the occasion is chosen: from the cheapest occasion to the dearest, after any offer on this date.
        const { least: q, most } = quotesOn(hall, date, { periodId: p.id });
        const cost = priceSpan(q.price, most);
        return (
          <Pressable
            key={p.id}
            disabled={!free}
            onPress={() => onChange({ periodId: p.id })}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, disabled: !free }}
            accessibilityLabel={`${p.name}، ${fmtRange(p.from, p.to)}، ${free ? `${cost}${q.offer ? `، ${q.offer.title}` : ''}` : takenLabel[state === 'free' ? 'blocked' : state]}`}
            style={({ pressed }) => [styles.period, on ? styles.periodOn : null, { opacity: !free ? 0.55 : pressed ? 0.85 : 1 }]}
          >
            <View style={[styles.radio, on ? { borderColor: colors.primary } : null]}>{on ? <View style={styles.radioDot} /> : null}</View>
            <View style={{ flex: 1 }}>
              <T v="bodyM" numberOfLines={1}>
                {p.name}
              </T>
              <T v="small" color="ink2">
                {fmtRange(p.from, p.to)}
              </T>
            </View>
            {free ? (
              <View style={{ alignItems: 'flex-end' }}>
                {q.offer && most === q.price ? (
                  <T v="caption" color="ink3" style={{ textDecorationLine: 'line-through' }}>
                    {money(q.list)}
                  </T>
                ) : null}
                <T v="h3" color={q.offer ? 'green' : 'ink'}>
                  {cost}
                </T>
                {q.offer ? (
                  <T v="caption" color="green" numberOfLines={1}>
                    {q.offer.title}
                  </T>
                ) : special && p.specialPrice !== p.price ? (
                  <T v="caption" color="brass">
                    سعر خاص
                  </T>
                ) : null}
              </View>
            ) : state !== 'free' ? (
              <Tag label={takenLabel[state]} tone={state === 'tentative' ? 'amber' : 'neutral'} />
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function HoursPicker({ hall, date, day, value, onChange }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const minHours = hall.hourly.minHours;
  // Hours that have already gone by today cannot be booked.
  const now = new Date();
  const notBefore = date === todayISO() ? now.getHours() * 60 + now.getMinutes() : 0;
  const cells = hourCells(hall, day);
  const starts = new Set(day ? freeStarts(hall, day, notBefore) : []);
  const chosen = value && !isPeriodChoice(value) ? value : null;
  const ends = chosen ? endsFor(hall, day, chosen.from) : [];
  const hours = chosen ? (chosen.to - chosen.from) / 60 : 0;
  // The price of one hour on this date, after any offer.
  const { least: hourQuote, most } = quotesOn(hall, date, { from: 0, to: 60 });
  const special = isSpecialDay(hall, date) && hall.hourly.specialPrice !== hall.hourly.price;

  const setHours = (n: number) => {
    if (!chosen) return;
    const to = chosen.from + n * 60;
    if (ends.includes(to)) onChange({ from: chosen.from, to });
  };

  return (
    <View style={{ gap: space.md }}>
      <View style={styles.rateRow}>
        <T v="small" color="ink2">
          سعر الساعة {priceSpan(hourQuote.price, most)}
          {hourQuote.offer ? ` · ${hourQuote.offer.title}` : special ? ' · سعر خاص' : ''}
        </T>
        <T v="small" color="ink2">
          أقل مدة {hoursText(minHours)}
        </T>
      </View>

      <View>
        <T v="smallM" color="ink2" style={{ marginBottom: 6 }}>
          ساعة البداية
        </T>
        <View style={styles.hours}>
          {cells.map((c) => {
            const inRange = !!chosen && c.from >= chosen.from && c.from < chosen.to;
            const canStart = starts.has(c.from);
            const taken = c.state !== 'free';
            const gone = !taken && c.from < notBefore;
            return (
              <View key={c.from} style={styles.hourCell}>
                <Pressable
                  disabled={!canStart}
                  onPress={() => onChange({ from: c.from, to: c.from + minHours * 60 })}
                  accessibilityRole="button"
                  accessibilityState={{ selected: inRange, disabled: !canStart }}
                  accessibilityLabel={`${fmtClock(c.from)}${taken ? '، محجوزة' : canStart ? '' : '، لا تكفي للبدء'}`}
                  style={({ pressed }) => [
                    styles.hour,
                    inRange
                      ? { backgroundColor: colors.primary, borderColor: colors.primary }
                      : c.state === 'tentative'
                        ? { backgroundColor: colors.amberSoft, borderColor: colors.amberSoft }
                        : taken
                          ? { backgroundColor: colors.sand, borderColor: colors.sand }
                          : null,
                    { opacity: pressed ? 0.75 : !inRange && (gone || (!taken && !canStart)) ? 0.45 : 1 },
                  ]}
                >
                  <T
                    v="small"
                    center
                    style={{
                      fontFamily: inRange ? fonts.textSemi : fonts.textMed,
                      color: inRange ? colors.white : c.state === 'tentative' ? colors.amber : taken ? colors.ink3 : colors.ink,
                      textDecorationLine: taken && c.state !== 'tentative' && !inRange ? 'line-through' : 'none',
                    }}
                  >
                    {fmtClock(c.from)}
                  </T>
                </Pressable>
              </View>
            );
          })}
        </View>
        {day && starts.size === 0 ? (
          <T v="small" color="ink2" style={{ marginTop: space.sm }}>
            لا توجد ساعات متاحة تكفي لحجز في هذا اليوم.
          </T>
        ) : null}
      </View>

      {chosen ? (
        <View style={styles.duration}>
          <View style={{ flex: 1 }}>
            <T v="smallM" color="ink2">
              المدة
            </T>
            <T v="h3">
              {hoursText(hours)} · {fmtRange(chosen.from, chosen.to)}
            </T>
          </View>
          <View style={[styles.stepper, { opacity: hours > minHours ? 1 : 0.35 }]}>
            <IconButton icon={Minus} label="ساعة أقل" size={38} onPress={hours > minHours ? () => setHours(hours - 1) : undefined} />
          </View>
          <View style={[styles.stepper, { opacity: ends.includes(chosen.to + 60) ? 1 : 0.35 }]}>
            <IconButton icon={Plus} label="ساعة أكثر" size={38} onPress={ends.includes(chosen.to + 60) ? () => setHours(hours + 1) : undefined} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  period: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space.md,
    paddingVertical: 12,
    minHeight: 64,
  },
  periodOn: { borderColor: colors.primary, borderWidth: 1.5, backgroundColor: colors.primarySoft },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.ink3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.primary },
  rateRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 },
  hours: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -3 },
  hourCell: { width: '25%', padding: 3 },
  hour: {
    height: 44,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  duration: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space.md,
    paddingVertical: 10,
  },
  stepper: {},
}));
