import { View } from 'react-native';

import { fonts, makeStyles, useColors } from '@/theme';
import { Check } from '@/ui/icons';
import { T } from '@/ui/T';

const ROAD = ['حجز مبدئي', 'تحويل العربون', 'الإيصال', 'التأكيد', 'ردّ الصالة'];

/** Where each screen of the booking sits on the road. Past the last step (accepted), every step is done. */
export const FLOW = { transfer: 1, receipt: 2, confirm: 3, awaiting: 4, accepted: 5 } as const;

/** A road of steps with the current one marked: from a tentative booking to the hall's answer, unless given its own `steps`. */
export function FlowSteps({ at, steps: STEPS = ROAD }: { at: number; steps?: readonly string[] }) {
  const colors = useColors();
  const styles = useStyles();
  const current = STEPS[at];
  return (
    <View
      style={styles.row}
      accessible
      accessibilityLabel={current ? `الخطوة ${at + 1} من ${STEPS.length}: ${current}` : 'اكتملت كل الخطوات'}
    >
      {STEPS.map((label, i) => {
        const done = i < at;
        const now = i === at;
        return (
          <View key={label} style={styles.step}>
            <View style={styles.track}>
              <View style={[styles.bar, { backgroundColor: i === 0 ? 'transparent' : done || now ? colors.primary : colors.line }]} />
              <View
                style={[
                  styles.dot,
                  done
                    ? { backgroundColor: colors.primary, borderColor: colors.primary }
                    : now
                      ? { backgroundColor: colors.surface, borderColor: colors.primary, borderWidth: 2.5 }
                      : { backgroundColor: colors.surface, borderColor: colors.line },
                ]}
              >
                {done ? (
                  <Check size={11} color={colors.white} weight="bold" />
                ) : (
                  <T v="caption" color={now ? 'primaryText' : 'ink3'} style={styles.num}>
                    {String(i + 1)}
                  </T>
                )}
              </View>
              <View style={[styles.bar, { backgroundColor: i === STEPS.length - 1 ? 'transparent' : done ? colors.primary : colors.line }]} />
            </View>
            <T v="caption" color={done || now ? 'ink' : 'ink3'} center numberOfLines={1} style={now ? styles.nowLabel : null}>
              {label}
            </T>
          </View>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: 'row' },
  step: { flex: 1, gap: 6 },
  track: { flexDirection: 'row', alignItems: 'center' },
  bar: { flex: 1, height: 2 },
  dot: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  num: { fontSize: 11, lineHeight: 16, fontFamily: fonts.textSemi },
  nowLabel: { fontFamily: fonts.textSemi },
}));
