import { router } from 'expo-router';
import { Linking, Pressable, View } from 'react-native';

import { useCities } from '@/data/hooks';
import type { Hall } from '@/data/model';
import { PhotoView } from '@/features/hall';
import { HallContact } from '@/features/HallContact';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { CaretLeft, NavigationArrow } from '@/ui/icons';
import { Card, Divider } from '@/ui/kit';
import { T } from '@/ui/T';

type Props = {
  /** Undefined when the hall can no longer be opened (hidden, or stopped by the app). */
  hall: Hall | undefined;
  hallId: string;
  bookingId: string;
  /** The logged "show the hall's number" button. */
  contact: boolean;
  /** A way to the hall's place on the map, for a booking that will take place. */
  directions?: boolean;
};

/** The hall a booking belongs to: a way to its page, and to its phone when that is called for. */
export function BookingHall({ hall, hallId, bookingId, contact, directions }: Props) {
  const colors = useColors();
  const styles = useStyles();
  const { toast } = useOverlays();
  const cities = useCities();
  const city = hall ? cities.data?.find((c) => c.id === hall.cityId)?.name : undefined;
  const gone = 'هذه الصالة غير معروضة في التطبيق حالياً، لذلك لا تظهر صفحتها.';
  if (!hall && !contact) {
    return (
      <T v="small" color="ink3">
        {gone}
      </T>
    );
  }

  const openMap = () => {
    if (!hall) return;
    const place = [hall.name, hall.address || hall.area, city].filter(Boolean).join(' ');
    Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}`).catch(() =>
      toast('تعذّر فتح الخرائط على هذا الجهاز.'),
    );
  };

  return (
    <Card style={{ gap: space.md }}>
      {hall ? (
        <Pressable
          onPress={() => router.push({ pathname: '/hall/[id]', params: { id: hall.id } })}
          accessibilityRole="link"
          accessibilityLabel={`صفحة ${hall.name}`}
          style={({ pressed }) => [styles.row, { opacity: pressed ? 0.8 : 1 }]}
        >
          <PhotoView photo={hall.photos[0]} style={styles.photo} />
          <View style={{ flex: 1 }}>
            <T v="h3" numberOfLines={1}>
              {hall.name}
            </T>
            <T v="small" color="ink2" numberOfLines={1}>
              {[hall.area, city].filter(Boolean).join('، ')}
            </T>
            <T v="caption" color="primaryText">
              صفحة الصالة
            </T>
          </View>
          <CaretLeft size={16} color={colors.ink3} weight="bold" />
        </Pressable>
      ) : (
        <T v="small" color="ink2">
          {gone}
        </T>
      )}
      {contact ? (
        <>
          <Divider />
          <HallContact hallId={hallId} bookingId={bookingId} hasWhatsapp={hall?.hasWhatsapp} />
        </>
      ) : null}
      {hall && directions ? <Button label="موقع الصالة على الخريطة" variant="outline" size="md" icon={NavigationArrow} onPress={openMap} /> : null}
    </Card>
  );
}

const useStyles = makeStyles(() => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
  photo: {
    width: 52,
    height: 64,
    borderTopLeftRadius: 26,
    borderTopRightRadius: 26,
    borderBottomLeftRadius: radius.sm,
    borderBottomRightRadius: radius.sm,
  },
}));
