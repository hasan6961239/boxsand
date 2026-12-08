import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { addDays, todayISO } from '@/data/dates';
import { fmtDate, relDay } from '@/data/format';
import type { ISO } from '@/data/model';
import { MonthCalendar } from '@/features/MonthCalendar';
import { makeStyles, radius, space, useColors } from '@/theme';
import { CaretLeft, CaretRight } from '@/ui/icons';
import { Chip, Header } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

/** A day to look at: one back, one on, or any day from the month calendar; and the way back to today. */
export function DayBar({ day, setDay }: { day: ISO; setDay: (d: ISO) => void }) {
  const colors = useColors();
  const styles = useStyles();
  const [picking, setPicking] = useState(false);
  const [month, setMonth] = useState<ISO>(day);
  const today = todayISO();
  return (
    <View style={{ gap: space.sm }}>
      <View style={[styles.pad, styles.dayBar]}>
        <Pressable onPress={() => setDay(addDays(day, -1))} hitSlop={8} accessibilityRole="button" accessibilityLabel="اليوم السابق" style={styles.arrow}>
          <CaretRight size={18} color={colors.ink} weight="bold" />
        </Pressable>
        <Pressable
          onPress={() => {
            setMonth(day);
            setPicking(true);
          }}
          accessibilityRole="button"
          accessibilityLabel={`${fmtDate(day)}، اضغط لاختيار يوم آخر`}
          style={({ pressed }) => [styles.dayLabel, { opacity: pressed ? 0.7 : 1 }]}
        >
          <T v="h3" center numberOfLines={1}>
            {fmtDate(day)}
          </T>
          <T v="caption" color="ink3" center>
            {relDay(day)}
          </T>
        </Pressable>
        <Pressable onPress={() => setDay(addDays(day, 1))} hitSlop={8} accessibilityRole="button" accessibilityLabel="اليوم التالي" style={styles.arrow}>
          <CaretLeft size={18} color={colors.ink} weight="bold" />
        </Pressable>
      </View>
      {day !== today ? (
        <View style={[styles.pad, { flexDirection: 'row' }]}>
          <Chip label="العودة إلى اليوم" onPress={() => setDay(today)} />
        </View>
      ) : null}

      <Sheet visible={picking} onClose={() => setPicking(false)} title="اختر اليوم">
        <View style={{ paddingBottom: space.md }}>
          <MonthCalendar
            month={month}
            onMonth={setMonth}
            days={undefined}
            selected={day}
            mode="owner"
            allowPast
            onSelect={(d) => {
              setDay(d);
              setPicking(false);
            }}
          />
        </View>
      </Sheet>
    </View>
  );
}

/** A figure with its label, two to a row. */
export function Tile({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'red' | 'green' | 'amber' }) {
  const styles = useStyles();
  return (
    <View style={styles.tile}>
      <T v="caption" color="ink2">
        {label}
      </T>
      <T v="h2" color={tone}>
        {value}
      </T>
      {sub ? (
        <T v="caption" color="ink3">
          {sub}
        </T>
      ) : null}
    </View>
  );
}

/** A screen of the internal system: back goes to its hub when there is nothing to go back to. */
export function ErpHeader({ title, right }: { title: string; right?: React.ReactNode }) {
  return <Header title={title} right={right} onBack={() => (router.canGoBack() ? router.back() : router.replace('/owner/erp'))} />;
}

const useStyles = makeStyles((colors) => ({
  pad: { paddingHorizontal: space.xl },
  dayBar: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  arrow: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center' },
  dayLabel: {
    flex: 1,
    minHeight: 52,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: space.sm,
  },
  tile: { flexGrow: 1, flexBasis: '45%', backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.md },
}));
