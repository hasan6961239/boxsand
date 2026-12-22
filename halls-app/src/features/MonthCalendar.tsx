import { Pressable, View } from 'react-native';

import { addDays, addMonths, daysInMonth, monthStart, todayISO, weekColumn } from '@/data/dates';
import { dayNum, fmtDate, fmtMonth, WEEK_HEADER } from '@/data/format';
import type { DayAvailability, DayState, ISO } from '@/data/model';
import { fonts, makeStyles, radius, space, useColors, type Palette } from '@/theme';
import { CaretLeft, CaretRight } from '@/ui/icons';
import { IconButton } from '@/ui/kit';
import { T } from '@/ui/T';

type Mode = 'customer' | 'owner';

type Props = {
  /** Any day inside the month on screen. */
  month: ISO;
  onMonth: (m: ISO) => void;
  days: Record<ISO, DayAvailability> | undefined;
  selected?: ISO | null;
  onSelect?: (d: ISO) => void;
  mode?: Mode;
  /** Owner view: days with a receipt waiting for a decision. */
  flagged?: Set<ISO>;
  /** The first day that can be picked when `days` does not say (today unless given). */
  first?: ISO;
  /** Customers cannot page back before the current month. */
  allowPast?: boolean;
  /** Only days up to this one can be picked (a day money changed hands): later days are dimmed, earlier ones plain. */
  upTo?: ISO;
};

const stateLabel: Record<DayState, string> = {
  free: 'متاح',
  partial: 'متاح جزئياً',
  tentative: 'حجز مبدئي',
  booked: 'محجوز',
  blocked: 'غير متاح',
  past: 'تاريخ مضى',
};

type Look = { bg: string; border: string; fg: string; strike?: boolean; dim?: boolean; bold?: boolean };

function lookFor(state: DayState, mode: Mode, colors: Palette): Look {
  switch (state) {
    case 'free':
    case 'partial':
      return { bg: colors.surface, border: colors.line, fg: colors.ink };
    case 'tentative':
      return { bg: colors.amberSoft, border: colors.amberSoft, fg: colors.amber, bold: true };
    case 'booked':
      return mode === 'owner'
        ? { bg: colors.primarySoft, border: colors.primarySoft, fg: colors.primaryText, bold: true }
        : { bg: colors.sand, border: colors.sand, fg: colors.ink3, strike: true };
    case 'blocked':
      return { bg: colors.sand, border: colors.sand, fg: colors.ink3, strike: true };
    case 'past':
      return { bg: 'transparent', border: 'transparent', fg: colors.ink3, dim: true };
  }
}

export function MonthCalendar({ month, onMonth, days, selected, onSelect, mode = 'customer', flagged, allowPast, upTo, first: firstDay }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const first = monthStart(month);
  const today = todayISO();
  const count = daysInMonth(first);
  const lead = weekColumn(first);
  const canGoBack = allowPast || first > monthStart(today);
  const canGoOn = !upTo || first < monthStart(upTo);

  const cells: (ISO | null)[] = [
    ...Array.from({ length: lead }, () => null),
    ...Array.from({ length: count }, (_, i) => addDays(first, i)),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  return (
    <View>
      <View style={styles.head}>
        <T v="h2">{fmtMonth(first)}</T>
        <View style={styles.nav}>
          <View style={{ opacity: canGoBack ? 1 : 0.3 }}>
            <IconButton
              icon={CaretRight}
              label="الشهر السابق"
              size={36}
              onPress={canGoBack ? () => onMonth(addMonths(first, -1)) : undefined}
            />
          </View>
          <View style={{ opacity: canGoOn ? 1 : 0.3 }}>
            <IconButton icon={CaretLeft} label="الشهر التالي" size={36} onPress={canGoOn ? () => onMonth(addMonths(first, 1)) : undefined} />
          </View>
        </View>
      </View>

      <View style={styles.week}>
        {WEEK_HEADER.map((d, i) => (
          <T key={d} v="caption" color={i >= 5 ? 'primaryText' : 'ink3'} center style={styles.weekCell}>
            {d}
          </T>
        ))}
      </View>

      <View style={styles.grid}>
        {cells.map((date, i) => {
          if (!date) return <View key={`x${i}`} style={styles.cell} />;
          const info = days?.[date];
          const later = !!upTo && date > upTo;
          const state: DayState = info?.state ?? (upTo ? (later ? 'past' : 'free') : date < (firstDay ?? today) ? 'past' : 'free');
          const isSel = selected === date;
          const look = lookFor(state, mode, colors);
          const disabled = !onSelect || later || (state === 'past' && mode === 'customer');
          return (
            <View key={date} style={styles.cell}>
              <Pressable
                disabled={disabled}
                onPress={() => onSelect?.(date)}
                accessibilityRole="button"
                accessibilityLabel={[fmtDate(date), later ? 'لم يأتِ بعد' : upTo ? 'متاح' : state === 'past' && date === today ? 'لا يُحجز من التطبيق في يومه' : info || state === 'past' ? stateLabel[state] : ''].filter(Boolean).join('، ')}
                accessibilityState={{ selected: isSel, disabled }}
                style={({ pressed }) => [
                  styles.tile,
                  {
                    backgroundColor: isSel ? colors.primary : look.bg,
                    borderColor: isSel ? colors.primary : look.border,
                    opacity: look.dim ? 0.5 : pressed ? 0.7 : 1,
                  },
                ]}
              >
                <T
                  v="num"
                  center
                  style={{
                    fontFamily: look.bold || isSel ? fonts.displaySemi : fonts.displayMed,
                    color: isSel ? colors.white : look.fg,
                    textDecorationLine: look.strike && !isSel ? 'line-through' : 'none',
                  }}
                >
                  {dayNum(date)}
                </T>
                {state === 'partial' ? (
                  <View style={[styles.mark, { backgroundColor: isSel ? colors.white : colors.amber }]} />
                ) : date === today ? (
                  <View style={[styles.mark, { backgroundColor: isSel ? colors.white : colors.brass }]} />
                ) : null}
                {flagged?.has(date) ? <View style={styles.flag} /> : null}
              </Pressable>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** `partial` adds the dot that marks days with only some of their time left. */
export function CalendarLegend({ mode = 'customer', partial }: { mode?: Mode; partial?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const items: { label: string; look: Look; dot?: boolean }[] =
    mode === 'owner'
      ? [
          { label: 'متاح', look: lookFor('free', mode, colors) },
          { label: 'مبدئي', look: lookFor('tentative', mode, colors) },
          { label: 'مؤكد', look: lookFor('booked', mode, colors) },
          { label: 'مغلق', look: lookFor('blocked', mode, colors) },
        ]
      : [
          { label: 'متاح', look: lookFor('free', mode, colors) },
          ...(partial ? [{ label: 'متاح جزئياً', look: lookFor('partial', mode, colors), dot: true }] : []),
          { label: 'حجز مبدئي', look: lookFor('tentative', mode, colors) },
          { label: 'محجوز', look: lookFor('booked', mode, colors) },
        ];
  return (
    <View style={styles.legend}>
      {items.map((it) => (
        <View key={it.label} style={styles.legendItem}>
          <View style={[styles.swatch, { backgroundColor: it.look.bg, borderColor: it.look.border }]}>
            {it.dot ? <View style={[styles.mark, { bottom: 2, backgroundColor: colors.amber }]} /> : null}
          </View>
          <T v="caption" color="ink2">
            {it.label}
          </T>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.md },
  nav: { flexDirection: 'row', gap: 8 },
  week: { flexDirection: 'row', marginBottom: 4 },
  weekCell: { width: `${100 / 7}%` },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: `${100 / 7}%`, aspectRatio: 1, padding: 3 },
  tile: {
    flex: 1,
    borderRadius: radius.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  mark: { position: 'absolute', bottom: 5, width: 4, height: 4, borderRadius: 2 },
  flag: {
    position: 'absolute',
    top: 4,
    end: 4,
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: colors.red,
  },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: space.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  swatch: { width: 18, height: 18, borderRadius: 6, borderWidth: 1, alignItems: 'center' },
}));
