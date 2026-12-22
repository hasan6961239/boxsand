import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { api } from '@/data/api';
import { useAct } from '@/data/hooks';
import { messageOf, type Booking } from '@/data/model';
import { useOverlays } from '@/state/overlays';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Star } from '@/ui/icons';
import { Card } from '@/ui/kit';
import { T } from '@/ui/T';

/** Stars only: a rating from someone who really held an event there, with no free text to moderate. */
export function RateBooking({ booking }: { booking: Booking }) {
  const colors = useColors();
  const rate = useAct(api.rateBooking);
  const { toast } = useOverlays();
  const [chosen, setChosen] = useState(0);
  const given = booking.rating ?? 0;
  const shown = given || chosen;

  const send = async () => {
    try {
      await rate.mutateAsync([booking.id, chosen]);
      toast('شكراً لتقييمك');
    } catch (e) {
      toast(messageOf(e));
    }
  };

  return (
    <Card style={{ gap: space.md }}>
      <View style={{ gap: 2 }}>
        <T v="h3">{given ? 'تقييمك للصالة' : 'كيف كانت الصالة؟'}</T>
        <T v="small" color="ink2">
          {given ? 'شكراً لك. تقييمك يساعد غيرك على الاختيار.' : 'قيّمها بالنجوم ليستفيد من يبحث عن صالة بعدك.'}
        </T>
      </View>
      <View
        style={{ flexDirection: 'row' }}
        accessible={!!given}
        accessibilityRole={given ? 'image' : 'radiogroup'}
        accessibilityLabel={given ? `${given} من 5 نجوم` : undefined}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable
            key={n}
            disabled={!!given || rate.isPending}
            onPress={() => setChosen(n)}
            accessibilityRole="radio"
            accessibilityState={{ selected: chosen === n }}
            accessibilityLabel={`${n} من 5`}
            style={{ width: 46, height: 46, alignItems: 'center', justifyContent: 'center' }}
          >
            <Star size={32} color={n <= shown ? colors.brass : colors.sandDeep} weight="fill" />
          </Pressable>
        ))}
      </View>
      {given ? null : <Button label="إرسال التقييم" variant="soft" size="md" onPress={send} loading={rate.isPending} disabled={!chosen} />}
    </Card>
  );
}
