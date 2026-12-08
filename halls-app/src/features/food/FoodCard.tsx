import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { money } from '@/data/format';
import { useBookingFood, useMenu, useOwnerHall, useSession } from '@/data/hooks';
import type { Booking, BookingFood } from '@/data/model';
import { isLive } from '@/features/ownerside/words';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { ForkKnife } from '@/ui/icons';
import { Card, Tag } from '@/ui/kit';
import { T } from '@/ui/T';
import { AddFoodSheet } from './EventSheets';
import { dishesText, qtyText, STATUS_TONE } from './words';

/** What a booking is served, with a way to add dishes and to the day's food. */
export function FoodCard({ booking: b }: { booking: Booking }) {
  const colors = useColors();
  const { halls } = useOwnerHall();
  const { can } = useSession();
  // The booking's own hall: an owner of several can open one that is not the hall on screen.
  const erp = !!halls.find((h) => h.id === b.hallId)?.erp;
  const shown = erp && can('food');
  const food = useBookingFood(b.hallId, b.id, shown);
  const menu = useMenu(b.hallId, shown);
  const [adding, setAdding] = useState<BookingFood['booking'] | null>(null);

  if (!shown || food.isError) return null;
  const lines = food.data?.lines ?? [];
  const live = isLive(b);

  return (
    <Card style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <ForkKnife size={20} color={colors.ink} weight="bold" />
        <T v="h3" style={{ flex: 1 }}>
          {lines.length ? `الأكل والضيافة (${dishesText(lines.length)})` : 'الأكل والضيافة'}
        </T>
      </View>
      {food.isPending ? (
        <T v="small" color="ink3">
          …
        </T>
      ) : lines.length ? (
        <>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {lines.map((l) => (
              <Tag key={l.id} label={`${l.name} · ${qtyText(l.qty, l.unit)}`} tone={STATUS_TONE[l.status]} />
            ))}
          </View>
          <T v="small" color="ink2">
            {`قيمة الأكل للزبون ${money(food.data!.totals.price)} · التكلفة ${money(food.data!.totals.cost)}`}
          </T>
        </>
      ) : (
        <T v="small" color="ink2">
          لم يُضف أكل لهذه المناسبة بعد.
        </T>
      )}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {live && food.data ? <Button label="إضافة أصناف" variant="soft" size="sm" style={{ flex: 1 }} onPress={() => setAdding(food.data!.booking)} /> : null}
        {lines.length ? (
          <Button label="أكل اليوم" variant="outline" size="sm" style={{ flex: 1 }} onPress={() => router.navigate({ pathname: '/owner/food', params: { day: b.date } })} />
        ) : null}
      </View>
      <AddFoodSheet
        booking={adding}
        onClose={() => setAdding(null)}
        hallId={b.hallId}
        menu={menu.data?.items ?? []}
        onMenu={() => router.navigate('/owner/food')}
      />
    </Card>
  );
}
