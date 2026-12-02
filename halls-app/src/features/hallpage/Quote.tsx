import { View } from 'react-native';

import { hoursText, money } from '@/data/format';
import type { Hall, ISO, SlotChoice } from '@/data/model';
import { depositFor, hourRate, isPeriodChoice, priceOf } from '@/data/slots';
import { makeStyles, radius, space, useColors } from '@/theme';
import { BellRinging, ClockCountdown, type Icon } from '@/ui/icons';
import { Divider } from '@/ui/kit';
import { T } from '@/ui/T';

import { answerText, hoursSpan } from './words';

/**
 * What the chosen time costs and how it is paid: the deposit goes to the hall
 * now by transfer, the rest is settled with the hall itself.
 */
export function Quote({ hall, date, choice }: { hall: Hall; date: ISO; choice: SlotChoice }) {
  const styles = useStyles();
  const price = priceOf(hall, date, choice);
  const deposit = depositFor(hall, price);
  const rest = Math.max(price - deposit, 0);

  const hours = isPeriodChoice(choice) ? 0 : (choice.to - choice.from) / 60;

  return (
    <View style={{ gap: space.md }}>
      <View style={styles.card}>
        <View style={styles.line}>
          <View style={{ flex: 1 }}>
            <T v="body">إيجار الصالة</T>
            {hours ? (
              <T v="small" color="ink2">
                {hoursText(hours)} × {money(hourRate(hall, date))}
              </T>
            ) : null}
          </View>
          <T v="h3">{money(price)}</T>
        </View>
        {/* A hall that has not set its deposit yet has nothing to split the rent into. */}
        {deposit > 0 ? (
          <>
            <Divider />
            <View style={styles.line}>
              <View style={{ flex: 1 }}>
                <T v="body">العربون</T>
                <T v="small" color="ink2">
                  تحوّله الآن إلى حساب الصالة
                </T>
              </View>
              <T v="h3" color="primaryText">
                {money(deposit)}
              </T>
            </View>
            <Divider />
            <View style={styles.line}>
              <View style={{ flex: 1 }}>
                <T v="body">الباقي</T>
                <T v="small" color="ink2">
                  تسوّيه مع الصالة مباشرة
                </T>
              </View>
              <T v="h3">{money(rest)}</T>
            </View>
          </>
        ) : null}
      </View>

      <View style={{ gap: space.sm }}>
        <Fact icon={ClockCountdown} text={`يبقى الموعد محجوزاً لك ${hoursSpan(hall.holdHours)} حتى تحوّل العربون وترسل الإيصال.`} />
        <Fact icon={BellRinging} text={answerText(hall)} />
      </View>
    </View>
  );
}

function Fact({ icon: IconCmp, text }: { icon: Icon; text: string }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
      <IconCmp size={17} color={colors.ink3} weight="bold" style={{ marginTop: 2 }} />
      <T v="small" color="ink2" style={{ flex: 1 }}>
        {text}
      </T>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space.md,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10 },
}));
