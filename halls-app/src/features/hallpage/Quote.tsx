import { View } from 'react-native';

import { hoursText, money } from '@/data/format';
import type { Hall, ISO, SlotChoice } from '@/data/model';
import { offerValue, pricesByEvent } from '@/data/offers';
import { depositFor, isPeriodChoice, quoteOf } from '@/data/slots';
import { makeStyles, radius, space, useColors } from '@/theme';
import { BellRinging, ClockCountdown, PriceTag as PriceTagIcon, SealPercent, type Icon } from '@/ui/icons';
import { Divider } from '@/ui/kit';
import { T } from '@/ui/T';

import { answerText, hoursSpan } from './words';

/**
 * What the chosen time costs and how it is paid: the deposit goes to the hall
 * now by transfer, the rest is settled with the hall itself.
 */
export function Quote({ hall, date, choice }: { hall: Hall; date: ISO; choice: SlotChoice }) {
  const styles = useStyles();
  const byEvent = pricesByEvent(hall);
  // By occasion: the cheapest occasion here, and whether the occasions differ at all.
  const quotes = byEvent ? hall.eventTypes!.map((t) => quoteOf(hall, date, choice, t.id)) : [quoteOf(hall, date, choice)];
  const q = quotes.reduce((a, b) => (b.price < a.price ? b : a));
  const varies = quotes.some((x) => x.price !== q.price);
  const price = q.price;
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
                {hoursText(hours)} × {money(price / hours)}
              </T>
            ) : null}
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            {q.offer ? (
              <T v="small" color="ink3" style={{ textDecorationLine: 'line-through' }}>
                {money(q.list)}
              </T>
            ) : null}
            <T v="h3" color={q.offer ? 'green' : 'ink'}>
              {varies ? `من ${money(price)}` : money(price)}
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
        {q.offer ? <Fact icon={SealPercent} text={`${q.offer.title}: ${offerValue(q.offer, hours > 0 && q.offer.kind === 'price')} على هذا الموعد.`} /> : null}
        {varies ? <Fact icon={PriceTagIcon} text="السعر يختلف حسب نوع المناسبة، وتختارها في الخطوة التالية فيظهر السعر النهائي." /> : null}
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
