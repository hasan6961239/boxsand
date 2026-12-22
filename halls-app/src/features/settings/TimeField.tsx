import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { fmtClock } from '@/data/format';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { CaretDown, Clock } from '@/ui/icons';
import { Segmented } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

type Props = {
  label: string;
  /** Minutes from midnight, 0 to 1439. */
  value: number;
  onChange: (minutes: number) => void;
  /** 60 offers whole hours only; 30 adds the half hours. */
  step?: 30 | 60;
  /** Heading of the picker; the label is used when it is not given. */
  title?: string;
  /** A line under the picker's heading, e.g. what an end before the start means. */
  note?: string;
  error?: boolean;
};

/** Twelve first, as on a clock face. */
const HOURS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];

const wrap = (minutes: number) => ((Math.round(minutes) % 1440) + 1440) % 1440;

/**
 * A time of day: shows the reading the way the rest of the app writes it
 * ("6:30 م") and opens a picker made for a thumb: morning or evening, the
 * hour, and (when half hours are allowed) on the hour or half past.
 */
export function TimeField({ label, value, onChange, step = 60, title, note, error }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const shown = fmtClock(value);
  return (
    <View style={{ gap: 6 }}>
      <T v="smallM" color="ink2">
        {label}
      </T>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}: ${shown}. اضغط للتغيير`}
        style={({ pressed }) => [styles.box, error ? { borderColor: colors.red } : null, { opacity: pressed ? 0.7 : 1 }]}
      >
        <Clock size={19} color={colors.ink3} />
        <T v="bodyM" style={{ flex: 1 }} numberOfLines={1}>
          {shown}
        </T>
        <CaretDown size={14} color={colors.ink3} weight="bold" />
      </Pressable>
      {open ? (
        <TimeSheet
          title={title ?? label}
          note={note}
          value={wrap(value)}
          step={step}
          onClose={() => setOpen(false)}
          onPick={(v) => {
            onChange(v);
            setOpen(false);
          }}
        />
      ) : null}
    </View>
  );
}

function TimeSheet({
  title,
  note,
  value,
  step,
  onClose,
  onPick,
}: {
  title: string;
  note?: string;
  value: number;
  step: 30 | 60;
  onClose: () => void;
  onPick: (minutes: number) => void;
}) {
  const styles = useStyles();
  // A value that is off the grid (set elsewhere, to the minute) starts from the nearest step below it.
  const [draft, setDraft] = useState(() => value - (value % step));
  const half = draft >= 720 ? 'pm' : 'am';
  const base = half === 'pm' ? 720 : 0;
  const hour = Math.floor((draft - base) / 60);
  const minute = draft % 60;

  return (
    <Sheet visible onClose={onClose} title={title} footer={<Button label={`اختيار ${fmtClock(draft)}`} onPress={() => onPick(draft)} />}>
      <View style={{ gap: space.lg, paddingBottom: space.sm }}>
        {note ? (
          <T v="small" color="ink2">
            {note}
          </T>
        ) : null}
        <Segmented
          value={half}
          onChange={(h) => setDraft((h === 'pm' ? 720 : 0) + hour * 60 + minute)}
          options={[
            { value: 'am', label: 'صباحاً (ص)' },
            { value: 'pm', label: 'مساءً (م)' },
          ]}
        />
        <View style={styles.grid} accessibilityRole="radiogroup">
          {HOURS.map((h) => {
            const on = h === hour;
            const at = base + h * 60;
            return (
              <View key={h} style={styles.cellWrap}>
                <Pressable
                  onPress={() => setDraft(at + minute)}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  accessibilityLabel={fmtClock(at)}
                  style={({ pressed }) => [styles.cell, on ? styles.cellOn : null, { opacity: pressed ? 0.75 : 1 }]}
                >
                  <T v="num" color={on ? 'white' : 'ink'} center>
                    {fmtClock(at)}
                  </T>
                </Pressable>
              </View>
            );
          })}
        </View>
        {step === 30 ? (
          <Segmented
            value={minute >= 30 ? 'half' : 'sharp'}
            onChange={(m) => setDraft(base + hour * 60 + (m === 'half' ? 30 : 0))}
            options={[
              { value: 'sharp', label: fmtClock(base + hour * 60) },
              { value: 'half', label: fmtClock(base + hour * 60 + 30) },
            ]}
          />
        ) : null}
      </View>
    </Sheet>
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
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4, rowGap: 8 },
  cellWrap: { width: '25%', paddingHorizontal: 4 },
  cell: {
    height: 50,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellOn: { backgroundColor: colors.primary, borderColor: colors.primary },
}));
