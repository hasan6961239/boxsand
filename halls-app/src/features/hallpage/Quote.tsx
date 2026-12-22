import { View } from 'react-native';

import { hoursText, money, priceSpan } from '@/data/format';
import type { Hall, ISO, SlotChoice } from '@/data/model';
import { offerValue } from '@/data/offers';
import { depositsOn, holdUntilStart, isPeriodChoice, quotesOn } from '@/data/slots';
import { makeStyles, radius, space, useColors } from '@/theme';
import { ClockCountdown, Clock, PriceTag as PriceTagIcon, SealPercent, type Icon } from '@/ui/icons';
import { Divider } from '@/ui/kit';
import { T } from '@/ui/T';

import { answerText, hoursSpan } from './words';

/**
 * What the chosen time costs and how it is paid: the deposit goes to the hall
 * now by transfer, the rest is settled with the hall itself.
 */
export function Quote({ hall, date, choice }: { hall: Hall; date: ISO; choice: SlotChoice }) {
  const styles = useStyles();
  // By occasion: from the cheapest one here to the dearest.
  const { least: q, most } = quotesOn(hall, date, choice);
  const varies = most > q.price;
  const price = q.price;
  const { least: deposit, most: mostDeposit } = depositsOn(hall, date, choice);
  const rest = Math.max(price - deposit, 0);

  const hours = isPeriodChoice(choice) ? 0 : (choice.to - choice.from) / 60;

  return (
    <View style={{ gap: space.md }}>
      <View style={styles.card}>
        <View style={styles.line}>
          <View style={{ flex: 1 }}>
            <T v="body">إيجار الصالة</T>
            {hours && !varies ? (
              <T v="small" color="ink2">
                {hoursText(hours)} × {money(price / hours)}
              </T>
            ) : null}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            {q.offer && !varies ? (
              <T v="small" color="ink3" style={{ textDecorationLine: 'line-through' }}>
                {money(q.list)}
              </T>
            ) : null}
            <T v="h3" color={q.offer ? 'green' : 'ink'}>
              {priceSpan(price, most)}
            </T>
          </View>
        </View>
        {/* A hall that has not set its deposit yet has nothing to split the rent into. */}
        {deposit > 0 ? (
          <>
            <Divider />
            <View style={styles.line}>
              <View style={{ flex: 1 }}>
                <T v="body">العربون</T>
                <T v="small" color="ink2">
                  {hall.openDeposit ? 'أنت تكتب المبلغ، وتحوّله إلى حساب الصالة' : 'تحوّله إلى حساب الصالة'}
                </T>
              </View>
              <T v="h3" color="primaryText">
                {hall.openDeposit ? `من ${money(deposit)}` : priceSpan(deposit, mostDeposit)}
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
              {varies || hall.openDeposit ? null : <T v="h3">{money(rest)}</T>}
            </View>
          </>
        ) : null}
      </View>

      <View style={{ gap: space.sm }}>
        {q.offer ? <Fact icon={SealPercent} text={`${q.offer.title}: ${offerValue(q.offer, hours > 0 && q.offer.kind === 'price')} على هذا الموعد.`} /> : null}
        {varies ? <Fact icon={PriceTagIcon} text="السعر يختلف حسب نوع المناسبة، وتختارها في الخطوة التالية فيظهر السعر النهائي." /> : null}
        <Fact icon={ClockCountdown} text={
            holdUntilStart(hall, date, choice)
              ? 'يبقى الموعد محجوزاً لك حتى بداية المناسبة، فحوّل العربون وأرسل الإيصال قبلها.'
              : `يبقى الموعد محجوزاً لك ${hoursSpan(hall.holdHours)} حتى تحوّل العربون وترسل الإيصال.`
          } />
        <Fact icon={Clock} text={answerText(hall)} />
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
