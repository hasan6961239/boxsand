import { View } from 'react-native';

import { money } from '@/data/format';
import type { BookingDetail } from '@/data/model';
import { useRemaining } from '@/features/booking';
import { makeStyles, radius, space, useColors } from '@/theme';
import { ClockCountdown } from '@/ui/icons';
import { T } from '@/ui/T';
import { isOver } from './words';

/** How long the date stays held for the deposit, beside the amount. `compact` on the later steps. */
export function HoldTimer({ booking, compact }: { booking: BookingDetail; compact?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const remaining = useRemaining(booking.expiresAt);
  const over = isOver(remaining);
  if (compact) {
    return (
      <View style={styles.compact} accessibilityRole="timer">
        <ClockCountdown size={18} color={colors.amber} weight="bold" />
        <T v="smallM" color="amber" style={{ flex: 1 }}>
          {over ? 'انتهت مهلة الحجز المبدئي' : remaining ? `باقٍ على المهلة ${remaining}` : 'بانتظار العربون'}
        </T>
        <T v="smallM" color="amber">
          {money(booking.deposit)}
        </T>
      </View>
    );
  }
  return (
    <View style={styles.hold} accessibilityRole="timer">
      <ClockCountdown size={26} color={colors.amber} weight="bold" />
      <View style={{ flex: 1 }}>
        <T v="small" color="amber">
          {over ? 'مهلة تحويل العربون' : 'باقٍ على انتهاء المهلة'}
        </T>
        <T v="h2" color="amber">
          {remaining ?? 'بانتظار العربون'}
        </T>
      </View>
      <View style={{ alignItems: 'flex-end' }}>
        <T v="small" color="amber">
          العربون
        </T>
        <T v="h2" color="amber">
          {money(booking.deposit)}
        </T>
      </View>
    </View>
  );
}

/** Whether the hold of this booking has run out, by the same clock as the timer. */
export function useHoldOver(booking: BookingDetail): boolean {
  return isOver(useRemaining(booking.expiresAt));
}

const useStyles = makeStyles((colors) => ({
  hold: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.amberSoft, borderRadius: radius.lg, padding: space.lg },
  compact: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.sm,
    backgroundColor: colors.amberSoft,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: 10,
  },
}));
