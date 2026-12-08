import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { todayISO } from '@/data/dates';
import { fmtDateLong } from '@/data/format';
import type { ISO } from '@/data/model';
import { MonthCalendar } from '@/features/MonthCalendar';
import { makeStyles, radius, space, useColors } from '@/theme';
import { CalendarBlank, CaretDown } from '@/ui/icons';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

/**
 * A date: shows it the way the rest of the app writes it ("الخميس 5 يناير
 * 2027") and opens a month calendar to choose another.
 */
export function DateField({ label, value, onChange, error }: { label: string; value: ISO; onChange: (d: ISO) => void; error?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState<ISO>(value || todayISO());
  const shown = value ? fmtDateLong(value) : 'اختر التاريخ';
  return (
    <View style={{ gap: 6 }}>
      <T v="smallM" color="ink2">
        {label}
      </T>
      <Pressable
        onPress={() => {
          setMonth(value || todayISO());
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}. اضغط للتغيير`}
        style={({ pressed }) => [styles.box, error ? { borderColor: colors.red } : null, { opacity: pressed ? 0.7 : 1 }]}
      >
        <CalendarBlank size={19} color={colors.ink3} />
        <T v="bodyM" style={{ flex: 1 }} numberOfLines={1} color={value ? 'ink' : 'ink3'}>
          {shown}
        </T>
        <CaretDown size={14} color={colors.ink3} weight="bold" />
      </Pressable>
      <Sheet visible={open} onClose={() => setOpen(false)} title={label}>
        <View style={{ paddingBottom: space.md }}>
          <MonthCalendar
            month={month}
            onMonth={setMonth}
            days={undefined}
            selected={value}
            onSelect={(d) => {
              onChange(d);
              setOpen(false);
            }}
          />
        </View>
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 52,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
}));
