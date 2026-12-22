import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { useBookingShifts, useOwnerHall, useSession, useStaff } from '@/data/hooks';
import type { Booking } from '@/data/model';
import { isLive } from '@/features/ownerside/words';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { UsersThree } from '@/ui/icons';
import { Card, Tag } from '@/ui/kit';
import { T } from '@/ui/T';
import { AssignSheet, type AssignTarget } from './AssignSheet';
import { SHIFT_LABEL, SHIFT_TONE } from './words';

/** Who works on a booking, with a way to put more on it and to the day's attendance. */
export function Crew({ booking: b }: { booking: Booking }) {
  const colors = useColors();
  const { halls } = useOwnerHall();
  const { can } = useSession();
  // The booking's own hall: an owner of several can open one that is not the hall on screen.
  const erp = !!halls.find((h) => h.id === b.hallId)?.erp;
  const shown = erp && can('staff');
  const crew = useBookingShifts(b.hallId, b.id, shown);
  const staff = useStaff(b.hallId, shown);
  const [target, setTarget] = useState<AssignTarget | null>(null);

  if (!shown || crew.isError) return null;
  const list = crew.data ?? [];
  const live = isLive(b);

  return (
    <Card style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <UsersThree size={20} color={colors.ink} weight="bold" />
        <T v="h3" style={{ flex: 1 }}>
          {list.length ? `الموظفون في هذه المناسبة (${list.length})` : 'الموظفون في هذه المناسبة'}
        </T>
      </View>
      {crew.isPending ? (
        <T v="small" color="ink3">
          …
        </T>
      ) : list.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {list.map((t) => (
            <Tag key={t.id} label={t.status === 'planned' ? t.staffName : `${t.staffName} · ${SHIFT_LABEL[t.status]}`} tone={SHIFT_TONE[t.status]} />
          ))}
        </View>
      ) : (
        <T v="small" color="ink2">
          لم يُوزَّع أحد بعد.
        </T>
      )}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {live ? (
          <Button
            label={list.length ? 'إضافة موظفين' : 'توزيع موظفين'}
            variant="soft"
            size="sm"
            style={{ flex: 1 }}
            disabled={!staff.data?.some((s) => s.active)}
            onPress={() => setTarget({ bookingId: b.id, date: b.date, title: `${b.eventType || 'مناسبة'} · ${b.customerName}` })}
          />
        ) : null}
        {list.length ? (
          <Button
            label="الحضور"
            variant="outline"
            size="sm"
            style={{ flex: 1 }}
            onPress={() => router.navigate({ pathname: '/owner/team', params: { day: b.date } })}
          />
        ) : null}
      </View>
      <AssignSheet target={target} onClose={() => setTarget(null)} hallId={b.hallId} staff={staff.data ?? []} taken={list.map((t) => t.staffId)} />
    </Card>
  );
}
