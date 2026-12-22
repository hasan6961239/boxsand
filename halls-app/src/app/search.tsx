import { router, useLocalSearchParams } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { fmtDateLong, freeHallsText, relDay } from '@/data/format';
import { useCity, useHalls } from '@/data/hooks';
import type { Audience } from '@/data/model';
import { HallCard } from '@/features/hall';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { CalendarX } from '@/ui/icons';
import { Empty, Header, Loading, LoadError } from '@/ui/kit';
import { T } from '@/ui/T';
import { customerOnly } from '@/features/customerOnly';

/** Halls for one chosen date: the free ones first, the taken ones after. */
function Search() {
  const colors = useColors();
  const { date, audience } = useLocalSearchParams<{ date: string; audience?: Audience | 'all' }>();
  const insets = useSafeAreaInsets();
  const city = useCity();
  const halls = useHalls({ cityId: city.id, audience: audience ?? 'all', date });

  const free = halls.data?.filter((h) => h.freeOnDate) ?? [];
  const taken = halls.data?.filter((h) => !h.freeOnDate) ?? [];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title={date ? relDay(date) : ''} />
      <ScrollView contentContainerStyle={{ padding: space.xl, paddingTop: space.sm, paddingBottom: space.xxxl + insets.bottom }} showsVerticalScrollIndicator={false}>
        <T v="h1">{date ? fmtDateLong(date) : ''}</T>
        {halls.data ? (
          <T v="body" color="ink2">
            {free.length ? `${freeHallsText(free.length)} في ${city.name}` : 'لا توجد صالات متاحة في هذا اليوم'}
          </T>
        ) : null}

        {halls.isPending ? <Loading /> : null}
        {halls.isError && !halls.data ? <LoadError error={halls.error} onRetry={() => halls.refetch()} /> : null}

        {halls.data && free.length === 0 ? (
          <Empty icon={CalendarX} title="اليوم مكتمل" text="كل الصالات محجوزة في هذا التاريخ. جرّب يوماً قريباً منه.">
            <Button label="اختيار تاريخ آخر" variant="soft" onPress={() => router.back()} />
          </Empty>
        ) : null}

        <View style={{ gap: space.xxl, marginTop: space.xl }}>
          {free.map((h) => (
            <HallCard key={h.id} hall={h} date={date} />
          ))}
        </View>

        {taken.length > 0 && free.length > 0 ? (
          <View style={{ marginTop: space.xxxl, gap: space.xl }}>
            <T v="h2" color="ink2">
              محجوزة في هذا اليوم
            </T>
            {taken.map((h) => (
              <HallCard key={h.id} hall={h} date={date} />
            ))}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

export default customerOnly(Search);
