import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  Linking,
  Pressable,
  ScrollView,
  Share,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP } from '@/config';
import { addMonths, isWeekend, monthStart, openingMonth, todayISO } from '@/data/dates';
import { audienceLabel, fmtDate, fmtPhone, hoursText, intlPhone, money, num } from '@/data/format';
import { useHall, useMonthAvailability } from '@/data/hooks';
import type { DayAvailability, ISO, SlotState } from '@/data/types';
import { slotText } from '@/features/booking';
import { AMENITIES, HeartButton, PhotoView, Rating } from '@/features/hall';
import { CalendarLegend, MonthCalendar } from '@/features/MonthCalendar';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors, useShadow } from '@/theme';
import { Button } from '@/ui/Button';
import { ArrowRight, Check, MapPin, NavigationArrow, Phone, ShareNetwork, WhatsappLogo } from '@/ui/icons';
import { Divider, IconButton, Note, Tag } from '@/ui/kit';
import { T } from '@/ui/T';

const slotStateText: Record<SlotState, string> = {
  free: 'متاحة',
  tentative: 'حجز مبدئي',
  booked: 'محجوزة',
  blocked: 'غير متاحة',
};

export default function HallScreen() {
  const colors = useColors();
  const styles = useStyles();
  const shadow = useShadow();
  const { id, date: dateParam } = useLocalSearchParams<{ id: string; date?: string }>();
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();
  const width = Math.min(winW, 520);
  const { memberOnly, toast } = useOverlays();
  const hall = useHall(id);

  const [month, setMonth] = useState<ISO>(dateParam ?? openingMonth());
  const [date, setDate] = useState<ISO | null>(dateParam ?? null);
  const [slotId, setSlotId] = useState<string | null>(null);
  const [photo, setPhoto] = useState(0);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const calendarY = useRef(0);

  const avail = useMonthAvailability(id, month);
  const days = useMemo(() => {
    const map: Record<ISO, DayAvailability> = {};
    for (const d of avail.data ?? []) map[d.date] = d;
    return map;
  }, [avail.data]);

  if (!hall.data) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  const h = hall.data;

  const day = date ? days[date] : undefined;
  const freeSlots = h.slots.filter((s) => day?.slots[s.id] === 'free');
  // Keep the chosen period if it is still free on the new date; otherwise fall back to the first free one.
  const chosen = freeSlots.find((s) => s.id === slotId) ?? freeSlots[0] ?? null;
  const priceOn = (s: (typeof h.slots)[number], d: ISO) => (isWeekend(d) ? s.weekendPrice : s.price);
  const fromPrice = Math.min(...h.slots.map((s) => s.price));

  const onGalleryScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    // RTL scroll offsets are negative on web and mirrored on Android; the magnitude is what matters.
    setPhoto(Math.round(Math.abs(e.nativeEvent.contentOffset.x) / width));
  };

  const share = () =>
    Share.share({ message: `${h.name} — ${h.area}، مصراتة. شاهد الأيام المتاحة واحجز عبر تطبيق ${APP.name}.` }).catch(() => {});

  const book = () => {
    if (!date || !chosen) {
      scroll.current?.scrollTo({ y: calendarY.current - 90, animated: true });
      if (date && !chosen) toast('هذا اليوم غير متاح. اختر يوماً آخر.');
      return;
    }
    memberOnly(
      () => router.push({ pathname: '/book/[hallId]', params: { hallId: h.id, date, slot: chosen.id } }),
      'الحجز يحتاج حساباً حتى تتابع حالة حجزك وتتواصل معك الصالة. التسجيل يأخذ أقل من دقيقة.',
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView ref={scroll} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}>
        {/* Gallery */}
        <View>
          <ScrollView
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onScroll={onGalleryScroll}
            scrollEventThrottle={32}
            accessibilityLabel="صور الصالة"
          >
            {h.photos.map((p, i) => (
              <PhotoView key={i} photo={p} style={{ width, height: width * 0.82 }} />
            ))}
          </ScrollView>
          <View style={[styles.galleryTop, { top: insets.top + 8 }]}>
            <IconButton icon={ArrowRight} label="رجوع" floating onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <IconButton icon={ShareNetwork} label="مشاركة" floating onPress={share} />
              <HeartButton hallId={h.id} size={40} />
            </View>
          </View>
          <View style={styles.counter}>
            <T v="caption" color="white">
              {photo + 1} / {h.photos.length}
            </T>
          </View>
        </View>

        {/* Body sheet overlaps the photo */}
        <View style={styles.body}>
          <View style={{ gap: 6 }}>
            <View style={styles.titleRow}>
              <T v="h1" style={{ flex: 1 }}>
                {h.name}
              </T>
              <Rating value={h.rating} count={h.ratingCount} />
            </View>
            <View style={styles.inline}>
              <MapPin size={15} color={colors.ink3} weight="bold" />
              <T v="small" color="ink2" style={{ flex: 1 }}>
                {h.address}
              </T>
            </View>
            <Tag label={audienceLabel[h.audience]} tone="primary" />
          </View>

          <View style={styles.facts}>
            <Fact label="السعة" value={`${num(h.capacity)} ضيف`} />
            <View style={styles.factSep} />
            <Fact label="يبدأ من" value={money(fromPrice)} />
            <View style={styles.factSep} />
            <Fact label="العربون" value={money(h.deposit)} />
          </View>

          <Section title="عن الصالة">
            <T v="body" color="ink2">
              {h.about}
            </T>
          </Section>

          <Section title="المرافق">
            <View style={styles.amenities}>
              {h.amenities.map((a) => {
                const A = AMENITIES[a];
                return (
                  <View key={a} style={styles.amenity}>
                    <A.icon size={20} color={colors.ink} />
                    <T v="small">{A.label}</T>
                  </View>
                );
              })}
            </View>
          </Section>

          <View onLayout={(e) => (calendarY.current = e.nativeEvent.layout.y + width * 0.82)}>
            <Section title="الأيام المتاحة">
              <MonthCalendar
                month={month}
                onMonth={(m) => (monthStart(m) <= monthStart(addMonths(todayISO(), 12)) ? setMonth(m) : toast('يمكن الحجز حتى سنة مقدماً'))}
                days={days}
                selected={date}
                onSelect={(d) => {
                  setDate(d);
                  setSlotId(null);
                }}
              />
              <CalendarLegend twoSlots={h.slots.length > 1} />

              {date && day ? (
                <View style={styles.dayPanel}>
                  <T v="h3">{fmtDate(date)}</T>
                  {h.slots.map((s) => {
                    const st = day.slots[s.id];
                    const free = st === 'free';
                    const on = chosen?.id === s.id;
                    return (
                      <Pressable
                        key={s.id}
                        disabled={!free}
                        onPress={() => setSlotId(s.id)}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on, disabled: !free }}
                        style={[styles.slot, on ? styles.slotOn : null, !free ? { opacity: 0.6 } : null]}
                      >
                        <View style={[styles.radio, on ? { borderColor: colors.primary, backgroundColor: colors.primary } : null]}>
                          {on ? <Check size={12} color={colors.white} weight="bold" /> : null}
                        </View>
                        <View style={{ flex: 1 }}>
                          <T v="bodyM">{slotText(s)}</T>
                          <T v="small" color={free ? 'green' : st === 'tentative' ? 'amber' : 'ink3'}>
                            {slotStateText[st]}
                          </T>
                        </View>
                        <T v="h3" color={free ? 'ink' : 'ink3'}>
                          {money(priceOn(s, date))}
                        </T>
                      </Pressable>
                    );
                  })}
                  {day.state === 'tentative' ? (
                    <Note
                      tone="amber"
                      text={`هذا اليوم محجوز مبدئياً. إذا لم يُحوَّل العربون خلال مهلة ${hoursText(h.holdHours)} يصبح متاحاً من جديد.`}
                    />
                  ) : null}
                </View>
              ) : (
                <T v="small" color="ink3" style={{ marginTop: space.md }}>
                  اضغط على يوم لعرض الفترات والسعر.
                </T>
              )}
            </Section>
          </View>

          <Section title="كيف يتم الحجز؟">
            <View style={{ gap: space.md }}>
              <Step n={1} title="حجز مبدئي" text={`يُحفظ لك الموعد لمدة ${hoursText(h.holdHours)} بدون دفع.`} />
              <Step n={2} title="تحويل العربون" text={`حوّل ${money(h.deposit)} إلى حساب الصالة وارفع صورة الإيصال.`} />
              <Step n={3} title="تأكيد الصالة" text="تراجع الصالة الإيصال ويصبح حجزك مؤكداً. الباقي يُدفع للصالة مباشرة." />
            </View>
          </Section>

          <Section title="الموقع والتواصل">
            <View style={{ gap: space.sm }}>
              <T v="body" color="ink2">
                {h.address}، مصراتة
              </T>
              <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
                <Button
                  label="الخرائط"
                  variant="outline"
                  size="md"
                  full={false}
                  icon={NavigationArrow}
                  onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${h.name} ${h.area} مصراتة`)}`)}
                />
                <Button label={fmtPhone(h.phone)} variant="outline" size="md" full={false} icon={Phone} onPress={() => Linking.openURL(`tel:+${intlPhone(h.phone)}`)} />
                {h.whatsapp ? (
                  <Button
                    label="واتساب"
                    variant="outline"
                    size="md"
                    full={false}
                    icon={WhatsappLogo}
                    onPress={() => Linking.openURL(`https://wa.me/${intlPhone(h.whatsapp!)}`)}
                  />
                ) : null}
              </View>
            </View>
          </Section>

          <Section title="سياسة الإلغاء" last>
            <T v="body" color="ink2">
              {h.cancellation}
            </T>
          </Section>
        </View>
      </ScrollView>

      {/* Sticky action bar */}
      <View style={[styles.bar, shadow.float, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
        <View style={{ flex: 1 }}>
          {date && chosen ? (
            <>
              <T v="h2">{money(priceOn(chosen, date))}</T>
              <T v="small" color="ink2" numberOfLines={1}>
                {fmtDate(date)} · {chosen.label}
              </T>
            </>
          ) : (
            <>
              <T v="small" color="ink2">
                يبدأ من
              </T>
              <T v="h2">{money(fromPrice)}</T>
            </>
          )}
        </View>
        <Button label={date && chosen ? 'احجز مبدئياً' : 'اختر التاريخ'} full={false} onPress={book} style={{ minWidth: 150 }} />
      </View>
    </View>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 1 }}>
      <T v="caption" color="ink3" center>
        {label}
      </T>
      <T v="h3" center>
        {value}
      </T>
    </View>
  );
}

function Section({ title, children, last }: { title: string; children: React.ReactNode; last?: boolean }) {
  return (
    <View style={{ gap: space.md }}>
      <T v="h2">{title}</T>
      {children}
      {last ? null : <Divider style={{ marginTop: space.md }} />}
    </View>
  );
}

function Step({ n, title, text }: { n: number; title: string; text: string }) {
  const styles = useStyles();
  return (
    <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-start' }}>
      <View style={styles.stepNum}>
        <T v="h3" color="primaryText" center>
          {n}
        </T>
      </View>
      <View style={{ flex: 1 }}>
        <T v="bodyM">{title}</T>
        <T v="small" color="ink2">
          {text}
        </T>
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  galleryTop: {
    position: 'absolute',
    start: space.lg,
    end: space.lg,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  counter: {
    position: 'absolute',
    bottom: 40,
    end: space.lg,
    backgroundColor: 'rgba(31,26,23,0.62)',
    paddingHorizontal: 10,
    height: 26,
    borderRadius: 13,
    justifyContent: 'center',
  },
  body: {
    marginTop: -26,
    backgroundColor: colors.bg,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: space.xl,
    paddingTop: space.xxl,
    gap: space.xl,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  facts: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    paddingVertical: space.md,
  },
  factSep: { width: 1, height: 30, backgroundColor: colors.line },
  amenities: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 14 },
  amenity: { width: '50%', flexDirection: 'row', alignItems: 'center', gap: 10 },
  dayPanel: {
    marginTop: space.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.md,
    gap: space.sm,
  },
  slot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
  },
  slotOn: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
  radio: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 2,
    borderColor: colors.sandDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNum: {
    width: 32,
    height: 38,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bar: {
    position: 'absolute',
    bottom: 0,
    start: 0,
    end: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingHorizontal: space.xl,
    paddingTop: space.md,
  },
}));
