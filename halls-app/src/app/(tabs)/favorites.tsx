import { router } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useFavorites, useHalls, useSession } from '@/data/hooks';
import { HallLine, HeartButton } from '@/features/hall';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Heart } from '@/ui/icons';
import { Divider, Empty, Loading, LoadError } from '@/ui/kit';
import { T } from '@/ui/T';

export default function Favorites() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isMember } = useSession();
  const favs = useFavorites();
  const halls = useHalls({});
  const list = (favs.data ?? []).map((id) => halls.data?.find((h) => h.id === id)).filter((h) => !!h);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + space.md }}>
      <T v="h1" style={{ paddingHorizontal: space.xl }}>
        المفضلة
      </T>
      {!isMember ? (
        <Empty icon={Heart} title="احفظ ما يعجبك" text="سجّل دخولك لتحفظ الصالات وتقارن بينها مع العائلة.">
          <Button label="تسجيل الدخول" onPress={() => router.push('/sign-in')} />
        </Empty>
      ) : favs.isPending || halls.isPending ? (
        <Loading />
      ) : favs.isError || halls.isError ? (
        <LoadError error={favs.error ?? halls.error} onRetry={() => void Promise.all([favs.refetch(), halls.refetch()])} />
      ) : list.length === 0 ? (
        <Empty icon={Heart} title="لا صالات محفوظة بعد" text="اضغط على القلب في أي صالة لتجدها هنا لاحقاً.">
          <Button label="تصفّح الصالات" variant="soft" onPress={() => router.push('/(tabs)')} />
        </Empty>
      ) : (
        <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.lg }} showsVerticalScrollIndicator={false}>
          {list.map((h, i) => (
            <View key={h.id} style={{ gap: space.lg }}>
              {i > 0 ? <Divider /> : null}
              <HallLine hall={h} right={<HeartButton hallId={h.id} floating={false} />} />
            </View>
          ))}
        </ScrollView>
      )}
    </View>
  );
}
