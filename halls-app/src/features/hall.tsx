import { Image } from 'expo-image';
import { router } from 'expo-router';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { api } from '@/data/api';
import { firstBookable } from '@/data/dates';
import { audienceShort, fmtDate, num, priceSpan } from '@/data/format';
import { useAct, useFavorites } from '@/data/hooks';
import type { AmenityId, HallPhoto, HallSummary, ISO, PrivateImage } from '@/data/model';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import {
  Armchair,
  Baby,
  Broom,
  Buildings,
  Cake,
  CalendarCheck,
  CallBell,
  Camera,
  Car,
  Chair,
  CoatHanger,
  CookingPot,
  Crown,
  DoorOpen,
  Elevator,
  FireExtinguisher,
  Flower,
  ForkKnife,
  GenderFemale,
  Heart,
  Key,
  LampPendant,
  Lightning,
  MapPin,
  MicrophoneStage,
  Mosque,
  SecurityCamera,
  ShieldCheck,
  Snowflake,
  SpeakerHigh,
  Star,
  Television,
  Thermometer,
  Toilet,
  Tree,
  UsersThree,
  VinylRecord,
  Wheelchair,
  WifiHigh,
  type Icon,
} from '@/ui/icons';
import { Tag } from '@/ui/kit';
import { T } from '@/ui/T';

export const AMENITIES: Record<AmenityId, { label: string; icon: Icon }> = {
  generator: { label: 'مولّد كهربائي', icon: Lightning },
  ac: { label: 'تكييف مركزي', icon: Snowflake },
  parking: { label: 'موقف سيارات', icon: Car },
  kitchen: { label: 'مطبخ مجهّز', icon: CookingPot },
  bridal: { label: 'غرفة العروس', icon: Crown },
  kosha: { label: 'كوشة جاهزة', icon: Armchair },
  sound: { label: 'نظام صوت', icon: SpeakerHigh },
  prayer: { label: 'مصلّى', icon: Mosque },
  kids: { label: 'ركن أطفال', icon: Baby },
  access: { label: 'مدخل لذوي الإعاقة', icon: Wheelchair },
  security: { label: 'حراسة', icon: ShieldCheck },
  lighting: { label: 'إضاءة وتأثيرات', icon: LampPendant },
  screens: { label: 'شاشات عرض', icon: Television },
  cctv: { label: 'كاميرات مراقبة', icon: SecurityCamera },
  wifi: { label: 'إنترنت (واي فاي)', icon: WifiHigh },
  elevator: { label: 'مصعد', icon: Elevator },
  restrooms: { label: 'دورات مياه', icon: Toilet },
  stage: { label: 'منصة ومسرح', icon: MicrophoneStage },
  dj: { label: 'دي جي', icon: VinylRecord },
  flowers: { label: 'تنسيق ورود وديكور', icon: Flower },
  catering: { label: 'ضيافة وبوفيه', icon: ForkKnife },
  tables: { label: 'طاولات وكراسي', icon: Chair },
  cake: { label: 'طاولة الكيك', icon: Cake },
  photo: { label: 'ركن تصوير', icon: Camera },
  dressing: { label: 'غرفة تبديل ملابس', icon: CoatHanger },
  garden: { label: 'ساحة خارجية', icon: Tree },
  heating: { label: 'تدفئة', icon: Thermometer },
  fire: { label: 'طفايات حريق', icon: FireExtinguisher },
  cleaning: { label: 'خدمة تنظيف', icon: Broom },
  waiters: { label: 'طاقم خدمة', icon: CallBell },
  private_entrance: { label: 'مدخل خاص للعروس', icon: DoorOpen },
  women_staff: { label: 'طاقم نسائي', icon: GenderFemale },
  valet: { label: 'صفّ السيارات', icon: Key },
};

/**
 * Anything the app shows as a picture: a hall photo from the server, a picked
 * or private image (a URI, with headers when it needs the session), or a file
 * bundled with the app.
 */
export type Picture = HallPhoto | PrivateImage | string | number | null | undefined;

const sourceOf = (photo: Exclude<Picture, null | undefined>) => {
  if (typeof photo === 'string') return { uri: photo };
  if (typeof photo === 'number') return photo;
  if ('url' in photo) return { uri: photo.url };
  return photo;
};

/** A photo in a frame of the given shape. A hall with no photo yet gets a quiet placeholder, never a broken image. */
export function PhotoView({ photo, style, contain }: { photo: Picture; style?: StyleProp<ViewStyle>; contain?: boolean }) {
  const colors = useColors();
  return (
    <View style={[{ backgroundColor: colors.sandDeep, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }, style]}>
      {photo === null || photo === undefined ? (
        <Buildings size={34} color={colors.ink3} weight="regular" />
      ) : (
        <Image source={sourceOf(photo)} style={StyleSheet.absoluteFill} contentFit={contain ? 'contain' : 'cover'} transition={180} />
      )}
    </View>
  );
}

export function useFavoriteToggle(hallId: string) {
  const favs = useFavorites();
  const toggle = useAct(api.toggleFavorite);
  const { memberOnly, toast } = useOverlays();
  const on = !!favs.data?.includes(hallId);
  return {
    on,
    toggle: () =>
      memberOnly(() => {
        toggle.mutate([hallId]);
        toast(on ? 'أُزيلت من المفضلة' : 'أُضيفت إلى المفضلة');
      }, 'سجّل دخولك لتحفظ الصالات التي أعجبتك وترجع إليها لاحقاً.'),
  };
}

/**
 * `floating` (the default) is the white disc used over photos. In a list the
 * disc sits on the page instead, so there it takes the surface colour.
 */
export function HeartButton({ hallId, size = 38, floating = true }: { hallId: string; size?: number; floating?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const { on, toggle } = useFavoriteToggle(hallId);
  const idle = floating ? colors.fixedInk : colors.ink;
  return (
    <Pressable
      onPress={toggle}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={on ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
      accessibilityState={{ selected: on }}
      style={({ pressed }) => [
        styles.heart,
        floating ? null : { backgroundColor: colors.surface },
        { width: size, height: size, borderRadius: size / 2, transform: [{ scale: pressed ? 0.9 : 1 }] },
      ]}
    >
      {/* On the white disc the fill tone reads in both themes; on the page it needs the text tone. */}
      <Heart size={size * 0.5} color={on ? (floating ? colors.primary : colors.primaryText) : idle} weight={on ? 'fill' : 'bold'} />
    </Pressable>
  );
}

/** Stars from customers who held their event. A hall nobody has rated yet says so instead of showing a zero. */
export function Rating({ value, count }: { value: number; count?: number }) {
  const colors = useColors();
  const styles = useStyles();
  if (!value) {
    return (
      <T v="caption" color="ink3">
        جديدة
      </T>
    );
  }
  return (
    <View style={styles.rating}>
      <Star size={13} color={colors.brass} weight="fill" />
      <T v="smallM">{value.toFixed(1)}</T>
      {count !== undefined ? (
        <T v="small" color="ink3">
          ({num(count)})
        </T>
      ) : null}
    </View>
  );
}

/** Full-width list card: the photo carries it, the text sits on the page. */
/** `onOpen` runs as the card opens its hall (the search screen remembers what found it). */
export function HallCard({ hall, date, onOpen }: { hall: HallSummary; date?: ISO; onOpen?: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  const dateMode = !!date;
  const unavailable = dateMode && hall.freeOnDate === false;
  return (
    <Pressable
      onPress={() => {
        onOpen?.();
        router.push({ pathname: '/hall/[id]', params: date ? { id: hall.id, date } : { id: hall.id } });
      }}
      // A link, not a button: it navigates, and it may hold a button (the heart) of its own.
      accessibilityRole="link"
      accessibilityLabel={`${hall.name}، ${hall.area}`}
      style={({ pressed }) => [{ opacity: pressed ? 0.9 : 1 }]}
    >
      <View>
        <PhotoView photo={hall.photos[0]} style={[styles.cardPhoto, unavailable ? { opacity: 0.55 } : null]} />
        <View style={styles.cardTopRow}>
          <View style={styles.photoTag}>
            <T v="caption" color="fixedInk">
              {audienceShort[hall.audience]}
            </T>
          </View>
          <HeartButton hallId={hall.id} />
        </View>
      </View>
      <View style={styles.cardBody}>
        <View style={styles.cardTitleRow}>
          <T v="h2" numberOfLines={1} style={{ flex: 1 }}>
            {hall.name}
          </T>
          <Rating value={hall.rating} count={hall.ratingCount} />
        </View>
        <View style={styles.metaRow}>
          <View style={styles.meta}>
            <MapPin size={14} color={colors.ink3} weight="bold" />
            <T v="small" color="ink2">
              {hall.area}
            </T>
          </View>
          <View style={styles.dot} />
          <View style={styles.meta}>
            <UsersThree size={14} color={colors.ink3} weight="bold" />
            <T v="small" color="ink2">
              حتى {num(hall.capacity)} ضيف
            </T>
          </View>
        </View>
        <View style={styles.cardFoot}>
          <View style={styles.priceRow}>
            <T v="h3">{priceSpan(hall.fromPrice, hall.toPrice)}</T>
          </View>
          {hall.features?.hideDays ? (
            <Tag label="الموعد عند الطلب" tone="primary" />
          ) : dateMode ? (
            <Tag label={hall.freeOnDate ? 'متاحة في هذا اليوم' : 'محجوزة في هذا اليوم'} tone={hall.freeOnDate ? 'green' : 'neutral'} />
          ) : hall.nextFree ? (
            <Tag label={`أقرب موعد: ${hall.nextFree === firstBookable() ? 'غداً' : fmtDate(hall.nextFree)}`} tone="green" icon={CalendarCheck} />
          ) : (
            <Tag label="لا مواعيد قريبة" />
          )}
        </View>
      </View>
    </Pressable>
  );
}

/** Tall arch-topped card for the featured rail. */
export function HallArch({ hall }: { hall: HallSummary }) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={() => router.push(`/hall/${hall.id}`)}
      accessibilityRole="link"
      accessibilityLabel={hall.name}
      style={({ pressed }) => [styles.arch, { opacity: pressed ? 0.9 : 1 }]}
    >
      <PhotoView photo={hall.photos[0]} style={styles.archPhoto} />
      <T v="h3" numberOfLines={1} style={{ marginTop: 10 }}>
        {hall.name}
      </T>
      <T v="small" color="ink2" numberOfLines={1}>
        {hall.area} · {audienceShort[hall.audience]}
      </T>
      <T v="smallM" style={{ marginTop: 2 }}>
        {priceSpan(hall.fromPrice, hall.toPrice)}
      </T>
    </Pressable>
  );
}

/** Compact row used in favourites and the owner hall switcher. */
export function HallLine({ hall, right }: { hall: HallSummary; right?: React.ReactNode }) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={() => router.push(`/hall/${hall.id}`)}
      accessibilityRole="link"
      accessibilityLabel={hall.name}
      style={({ pressed }) => [styles.line, { opacity: pressed ? 0.85 : 1 }]}
    >
      <PhotoView photo={hall.photos[0]} style={styles.linePhoto} />
      <View style={{ flex: 1, gap: 1 }}>
        <T v="h3" numberOfLines={1}>
          {hall.name}
        </T>
        <T v="small" color="ink2" numberOfLines={1}>
          {hall.area} · {audienceShort[hall.audience]}
        </T>
        <View style={[styles.priceRow, { marginTop: 2 }]}>
          <T v="smallM">{priceSpan(hall.fromPrice, hall.toPrice)}</T>
          <View style={styles.dot} />
          <Rating value={hall.rating} />
        </View>
      </View>
      {right}
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  heart: { backgroundColor: 'rgba(255,255,255,0.94)', alignItems: 'center', justifyContent: 'center' },
  rating: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  cardPhoto: { width: '100%', aspectRatio: 1.55, borderRadius: radius.lg },
  cardTopRow: {
    position: 'absolute',
    top: 12,
    start: 12,
    end: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  photoTag: {
    backgroundColor: 'rgba(255,255,255,0.94)',
    paddingHorizontal: 11,
    height: 28,
    borderRadius: 14,
    justifyContent: 'center',
  },
  cardBody: { paddingTop: 12, gap: 4 },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  meta: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  dot: { width: 3, height: 3, borderRadius: 2, backgroundColor: colors.ink3 },
  cardFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  arch: { width: 164 },
  archPhoto: {
    width: 164,
    height: 212,
    borderTopLeftRadius: 82,
    borderTopRightRadius: 82,
    borderBottomLeftRadius: radius.md,
    borderBottomRightRadius: radius.md,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  linePhoto: {
    width: 76,
    height: 92,
    borderTopLeftRadius: 38,
    borderTopRightRadius: 38,
    borderBottomLeftRadius: radius.sm,
    borderBottomRightRadius: radius.sm,
  },
}));
