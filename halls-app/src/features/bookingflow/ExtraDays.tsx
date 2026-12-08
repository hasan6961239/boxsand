import { useQuery } from '@tanstack/react-query';
import { Pressable, ScrollView, View } from 'react-native';

import { api } from '@/data/api';
import { addDays, daysBetween, todayISO } from '@/data/dates';
import { dayName, dayNum, monthName } from '@/data/format';
import type { DayAvailability, Hall, ISO, SlotChoice } from '@/data/model';
import { isPeriodChoice } from '@/data/slots';
import { makeStyles, radius, space, useColors } from '@/theme';
import { T } from '@/ui/T';

/** Days one booking may cover, and how far apart its first and last day may be (the server holds the same). */
export const MAX_DAYS = 7;
export const SPAN_DAYS = 14;
/** How far either side of the chosen date other days are offered: a henna night before, a second night after. */
const AROUND = 7;

/** Whether this slot is free on this day. */
function freeOn(day: DayAvailability | undefined, choice: SlotChoice): boolean {
  if (!day || day.state === 'past' || day.state === 'blocked') return false;
  if (isPeriodChoice(choice)) return (day.periods[choice.periodId] ?? 'free') === 'free';
  return !day.busy.some((b) => b.from < choice.to && b.to > choice.from);
}

/** Why a day cannot be added to these days, or null if it can. */
export function cannotAdd(days: ISO[], add: ISO): string | null {
  if (days.length >= MAX_DAYS) return `يمكن حجز ${MAX_DAYS} أيام على الأكثر في طلب واحد.`;
  const all = [...days, add].sort();
  if (daysBetween(all[0], all[all.length - 1]) >= SPAN_DAYS) return `أيام الحجز الواحد تكون خلال ${SPAN_DAYS} يوماً.`;
  return null;
}

/**
 * The days around the chosen one, to book with it at the same time: free ones
 * can be added, taken ones show as taken.
 */
export function ExtraDays({
  hall,
  date,
  choice,
  chosen,
  onToggle,
}: {
  hall: Hall;
  date: ISO;
  choice: SlotChoice;
  /** The other days already added. */
  chosen: ISO[];
  onToggle: (day: ISO) => void;
}) {
  const styles = useStyles();
  const colors = useColors();
  const today = todayISO();
  const from = addDays(date, -AROUND) < today ? today : addDays(date, -AROUND);
  const to = addDays(date, AROUND);
  const avail = useQuery({
    // Under the hall's availability key, so a refused booking refreshes it with the calendar.
    queryKey: ['avail', hall.id, 'around', from, to],
    queryFn: async () => Object.fromEntries((await api.getAvailability(hall.id, from, to)).map((d) => [d.date, d])),
  });
  const days: ISO[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) days.push(d);

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip}>
      {days.map((d) => {
        const main = d === date;
        const on = main || chosen.includes(d);
        const free = !avail.data ? false : freeOn(avail.data[d], choice);
        const disabled = main || (!on && !free);
        return (
          <Pressable
            key={d}
            disabled={disabled}
            onPress={() => onToggle(d)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on, disabled }}
            accessibilityLabel={`${dayName(d)} ${dayNum(d)} ${monthName(d)}${main ? '، يومك المختار' : !free && !on ? '، غير متاح' : ''}`}
            style={({ pressed }) => [
              styles.day,
              on ? { backgroundColor: colors.primary, borderColor: colors.primary } : null,
              !on && !free ? { opacity: avail.isPending ? 0.5 : 0.35 } : null,
              pressed ? { opacity: 0.8 } : null,
            ]}
          >
            <T v="caption" color={on ? 'onPrimaryMuted' : 'ink2'} center numberOfLines={1}>
              {dayName(d)}
            </T>
            <T v="h3" color={on ? 'white' : 'ink'} center style={!on && !free && !avail.isPending ? { textDecorationLine: 'line-through' } : null}>
              {dayNum(d)}
            </T>
            <T v="caption" color={on ? 'onPrimaryMuted' : 'ink3'} center numberOfLines={1}>
              {monthName(d)}
            </T>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

const useStyles = makeStyles((colors) => ({
  strip: { gap: 8, paddingVertical: 2 },
  day: {
    width: 64,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    alignItems: 'center',
    gap: 1,
  },
}));
