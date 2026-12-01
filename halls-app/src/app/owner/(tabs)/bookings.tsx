import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { todayISO } from '@/data/dates';
import { useHall, useHallBookings, useSession } from '@/data/hooks';
import { OwnerBookingRow } from '@/features/owner';
import { space, useColors } from '@/theme';
import { ListChecks } from '@/ui/icons';
import { Chip, Empty } from '@/ui/kit';
import { T } from '@/ui/T';

type Filter = 'review' | 'tentative' | 'confirmed' | 'closed';

const EMPTY: Record<Filter, { title: string; text: string }> = {
  review: { title: 'لا إيصالات للمراجعة', text: 'عندما يرفع زبون إيصال العربون يظهر هنا لتأكّد استلامه.' },
  tentative: { title: 'لا حجوزات مبدئية', text: 'الحجوزات التي تنتظر تحويل العربون تظهر هنا مع الوقت المتبقي.' },
  confirmed: { title: 'لا حجوزات مؤكدة قادمة', text: 'أضف حجوزاتك الهاتفية من التقويم ليبقى جدولك كاملاً.' },
  closed: { title: 'لا سجل بعد', text: 'المناسبات المنتهية والحجوزات الملغاة تُحفظ هنا.' },
};

export default function OwnerBookings() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const hallId = user?.hallIds[0];
  const hall = useHall(hallId);
  const bookings = useHallBookings(hallId);
  const [picked, setPicked] = useState<Filter | null>(null);

  if (!hall.data || !bookings.data) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  const today = todayISO();
  const all = bookings.data;
  const groups: Record<Filter, typeof all> = {
    review: all.filter((b) => b.status === 'review'),
    tentative: all.filter((b) => b.status === 'tentative'),
    confirmed: all.filter((b) => b.status === 'confirmed' && b.date >= today),
    closed: all
      .filter((b) => (b.status === 'confirmed' && b.date < today) || ['rejected', 'cancelled', 'expired'].includes(b.status))
      .reverse(),
  };
  // Land on whatever needs attention first.
  const filter: Filter = picked ?? (groups.review.length ? 'review' : groups.tentative.length ? 'tentative' : 'confirmed');
  const list = groups[filter];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + space.md }}>
      <T v="h1" style={{ paddingHorizontal: space.xl }}>
        الحجوزات
      </T>
      <View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.xl, gap: 8, paddingVertical: space.md }}>
          <Chip label={`للمراجعة${groups.review.length ? ` (${groups.review.length})` : ''}`} selected={filter === 'review'} onPress={() => setPicked('review')} />
          <Chip label={`مبدئية${groups.tentative.length ? ` (${groups.tentative.length})` : ''}`} selected={filter === 'tentative'} onPress={() => setPicked('tentative')} />
          <Chip label={`مؤكدة (${groups.confirmed.length})`} selected={filter === 'confirmed'} onPress={() => setPicked('confirmed')} />
          <Chip label="السجل" selected={filter === 'closed'} onPress={() => setPicked('closed')} />
        </ScrollView>
      </View>
      {list.length === 0 ? (
        <Empty icon={ListChecks} title={EMPTY[filter].title} text={EMPTY[filter].text} />
      ) : (
        <ScrollView contentContainerStyle={{ paddingHorizontal: space.xl, gap: space.sm, paddingBottom: space.xxxl }} showsVerticalScrollIndicator={false}>
          {list.map((b) => (
            <OwnerBookingRow key={b.id} booking={b} hall={hall.data} />
          ))}
        </ScrollView>
      )}
    </View>
  );
}
