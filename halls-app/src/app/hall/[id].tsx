import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { Fragment, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Linking, ScrollView, Share, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { APP } from '@/config';
import { addMonths, firstBookable, monthStart, openingMonth, todayISO } from '@/data/dates';
import { audienceLabel, fmtDate, fmtRange, money, num, priceSpan } from '@/data/format';
import { useCities, useHall, useMonthAvailability, useOwnedHalls, useSession } from '@/data/hooks';
import { ApiError, messageOf, type DayAvailability, type Hall, type ISO, type SlotChoice } from '@/data/model';
import { addressText, mapLink } from '@/data/place';
import { choiceParams, depositSpan, endsFor, isPeriodChoice, isSpecialDay, spanOn } from '@/data/slots';
import { AMENITIES, HeartButton, Rating } from '@/features/hall';
import { HallContact } from '@/features/HallContact';
import { Gallery } from '@/features/hallpage/Gallery';
import { Menu } from '@/features/hallpage/Menu';
import { Prices } from '@/features/hallpage/Prices';
import { Quote } from '@/features/hallpage/Quote';
import { answerSpan, hasSpecialPrice, hoursSpan, worksAllDay } from '@/features/hallpage/words';
import { CalendarLegend, MonthCalendar } from '@/features/MonthCalendar';
import { SlotPicker } from '@/features/SlotPicker';
import { useOverlays } from '@/state/overlays';
import { AccentScope, makeStyles, radius, space, useColors, useShadow } from '@/theme';
import { Button } from '@/ui/Button';
import { ArrowRight, ArrowsClockwise, Eye, EyeSlash, MapPin, NavigationArrow, ShareNetwork, Sparkle, Storefront, Warning } from '@/ui/icons';
import { Divider, Empty, Header, IconButton, Loading, LoadError, Note, Tag } from '@/ui/kit';
import { T } from '@/ui/T';

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

const isDate = (v: string | undefined): v is ISO => !!v && /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(v);

/** The server answered, and the answer is that this hall cannot be shown (removed, hidden, or stopped). */
const isRefusal = (e: unknown) => e instanceof ApiError && e.code !== 'NETWORK' && e.code !== 'NOT_CONFIGURED' && !e.code.startsWith('HTTP_5');

export default function HallScreen() {
  const params = useLocalSearchParams<{ id: string; date?: string }>();
  const id = one(params.id);
  const date = one(params.date);
  const hall = useHall(id);

  if (hall.data) {
    return (
      <AccentScope accent={hall.data.accent}>
        <HallPage key={hall.data.id} hall={hall.data} initialDate={isDate(date) ? date : null} />
      </AccentScope>
    );
  }
  if (hall.error && isRefusal(hall.error)) {
    return (
      <Plain>
        <Empty icon={Storefront} title="هذه الصالة غير متاحة" text={messageOf(hall.error)}>
          <Button label="تصفّح الصالات" variant="soft" onPress={() => router.replace('/(tabs)')} />
        </Empty>
      </Plain>
    );
  }
  if (hall.error) {
    return (
      <Plain>
        <LoadError error={hall.error} onRetry={() => void hall.refetch()} title="تعذّر فتح صفحة الصالة" />
      </Plain>
    );
  }
  return (
    <Plain>
      <Loading />
    </Plain>
  );
}

/** The page before there is a hall to show: just a way back and one message. */
function Plain({ children }: { children: ReactNode }) {
  const colors = useColors();
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header />
      <View style={{ flex: 1, justifyContent: 'center', paddingBottom: space.xxxl }}>{children}</View>
    </View>
  );
}

/** Why nothing can be chosen on this day, or null when something can. */
function closedReason(day: DayAvailability): { tone: 'neutral' | 'amber'; text: string } | null {
  switch (day.state) {
    case 'past':
      return {
        tone: 'neutral',
        text:
          day.date === todayISO()
            ? 'آخر موعد للحجز من التطبيق قبل المناسبة بيوم. لحجز اليوم اتصل بالصالة.'
            : 'هذا اليوم مضى. اختر يوماً قادماً من التقويم.',
      };
    case 'blocked':
      return { tone: 'neutral', text: 'الصالة لا تستقبل حجوزات في هذا اليوم. اختر يوماً آخر.' };
    case 'booked':
      return { tone: 'neutral', text: 'هذا اليوم محجوز بالكامل. اختر يوماً آخر.' };
    case 'tentative':
      return {
        tone: 'amber',
        text: 'هذا اليوم محجوز مبدئياً ولم يتأكد بعد. إن لم يُحوَّل عربونه خلال المهلة عاد متاحاً، فراجعه لاحقاً أو اختر يوماً آخر.',
      };
    default:
      return null;
  }
}

/** The choice, if it can still be booked on that day as far as the app knows. The server has the final say. */
function standing(hall: Hall, day: DayAvailability | undefined, choice: SlotChoice | null): SlotChoice | null {
  if (!day || closedReason(day)) return null;
  if (hall.bookingMode === 'hourly') {
    return choice && !isPeriodChoice(choice) && endsFor(hall, day, choice.from).includes(choice.to) ? choice : null;
  }
  const free = (periodId: string) => hall.periods.some((p) => p.id === periodId) && (day.periods[periodId] ?? 'free') === 'free';
  if (choice && isPeriodChoice(choice) && free(choice.periodId)) return choice;
  // A hall with a single period leaves nothing to choose: picking the day picks it.
  return hall.periods.length === 1 && free(hall.periods[0].id) ? { periodId: hall.periods[0].id } : null;
}

function HallPage({ hall, initialDate }: { hall: Hall; initialDate: ISO | null }) {
  const colors = useColors();
  const styles = useStyles();
  const shadow = useShadow();
  const insets = useSafeAreaInsets();
  const { width: winW } = useWindowDimensions();
  const width = Math.min(winW, 520);
  const { memberOnly, toast } = useOverlays();
  const { user, isOwner } = useSession();
  // A hall's staff only ever see a hall page as a preview: no booking, no saving, no number.
  const preview = isOwner;
  const cities = useCities();
  const owned = useOwnedHalls();

  const [month, setMonth] = useState<ISO>(() => (initialDate && initialDate >= todayISO() ? monthStart(initialDate) : openingMonth()));
  const [date, setDate] = useState<ISO | null>(initialDate);
  const [picked, setPicked] = useState<SlotChoice | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  // Where the calendar and the day's times sit on the page, for the bar's "choose" button.
  const anchors = useRef({ body: 0, section: 0, panel: 0 });

  const avail = useMonthAvailability(hall.id, month);
  // The chosen day keeps its own answer, so paging the calendar away from it does not lose it.
  const dayQuery = useMonthAvailability(hall.id, date ?? month);
  // A hall may keep its taken days to itself. Its own staff get them from the server all the same, so the preview leaves them out here.
  const hidden = !!hall.features?.hideDays;
  const known = date ? dayQuery.data?.[date] : undefined;
  const day: DayAvailability | undefined = known && hidden && known.state !== 'past' ? { date: known.date, state: 'free', periods: {}, busy: [] } : known;
  const monthReady = !!avail.data?.[monthStart(month)];

  const city = cities.data?.find((c) => c.id === hall.cityId)?.name;
  const place = city ? `${hall.area}، ${city}` : hall.area;

  // What the hall's own staff need to know when they open their page as a customer would.
  const mine = user?.hallIds.includes(hall.id) ? owned.data?.find((h) => h.id === hall.id) : undefined;
  const suspended = mine?.plan === 'suspended';
  const staffView = !!user?.hallIds.includes(hall.id);

  const closed = day ? closedReason(day) : null;
  const choice = date ? standing(hall, day, picked) : null;
  const special = !!date && !closed && hasSpecialPrice(hall) && isSpecialDay(hall, date);
  // The bar has one line for the time: the period's name, or the hours.
  const chosenPeriod = choice && isPeriodChoice(choice) ? hall.periods.find((p) => p.id === choice.periodId) : undefined;
  const choiceShort = !choice ? '' : isPeriodChoice(choice) ? (chosenPeriod?.name ?? '') : fmtRange(choice.from, choice.to);
  const hourly = hall.bookingMode === 'hourly';
  const deposits = depositSpan(hall);

  const scrollTo = (y: number) => scroll.current?.scrollTo({ y: Math.max(y - insets.top - space.lg, 0), animated: true });
  const toCalendar = () => scrollTo(anchors.current.body + anchors.current.section);
  const toTimes = () => scrollTo(anchors.current.body + anchors.current.section + anchors.current.panel);

  const pickDate = (d: ISO) => {
    setDate(d);
    setPicked(null);
  };

  const send = async (message: string) => {
    try {
      await Share.share({ message });
    } catch (e) {
      // Closing the share sheet is not a failure.
      if ((e as { name?: string } | null)?.name === 'AbortError') return;
      // No share sheet here (some browsers): the text is put on the clipboard instead.
      const copied = await Clipboard.setStringAsync(message).catch(() => false);
      toast(copied ? 'نُسخ النص. الصقه حيث تريد مشاركته.' : 'تعذّرت المشاركة على هذا الجهاز.');
    }
  };

  const share = () => send(`${hall.name} — ${place}. ${hidden ? 'شاهدها واحجز' : 'شاهد الأيام المتاحة واحجز'} عبر تطبيق ${APP.name}.`);

  const openMap = () => Linking.openURL(mapLink(hall, city)).catch(() => toast('تعذّر فتح الخرائط على هذا الجهاز.'));
  /** The hall's place, to send to family and guests: its name, its address in words, and the map link. */
  const sharePlace = () => send(`موقع ${hall.name} — ${addressText(hall, city)}\n${mapLink(hall, city)}`);

  const book = () => {
    if (!date || !choice) return;
    memberOnly(
      () => router.push({ pathname: '/book/[hallId]', params: { hallId: hall.id, date, ...choiceParams(choice) } }),
      'الحجز يحتاج حساباً حتى تتابع حالة حجزك وتصلك إجابة الصالة.',
    );
  };

  const sections: { key: string; node: ReactNode }[] = [];
  const add = (key: string, node: ReactNode) => sections.push({ key, node });

  if (hall.about.trim()) {
    add(
      'about',
      <Section title="عن الصالة">
        <T v="body" color="ink2">
          {hall.about.trim()}
        </T>
      </Section>,
    );
  }

  if (hall.notes.trim()) {
    add(
      'notes',
      <Section title="ملاحظات الصالة">
        <T v="body" color="ink2">
          {hall.notes.trim()}
        </T>
      </Section>,
    );
  }

  if (hall.amenities.length > 0 || hall.extraAmenities.length > 0) {
    add(
      'amenities',
      <Section title="المرافق">
        <View style={styles.amenities}>
          {hall.amenities.map((a) => {
            const A = AMENITIES[a];
            // An amenity this version of the app does not know yet is simply not listed.
            if (!A) return null;
            return (
              <View key={a} style={styles.amenity}>
                <A.icon size={20} color={colors.ink} />
                <T v="small" style={{ flex: 1 }}>
                  {A.label}
                </T>
              </View>
            );
          })}
          {hall.extraAmenities.map((a) => (
            <View key={`x-${a}`} style={styles.amenity}>
              <Sparkle size={20} color={colors.ink} />
              <T v="small" style={{ flex: 1 }}>
                {a}
              </T>
            </View>
          ))}
        </View>
      </Section>,
    );
  }

  add(
    'prices',
    <Section title="الأسعار">
      <Prices hall={hall} />
    </Section>,
  );

  if (hall.menu?.length) {
    add(
      'menu',
      <Section title="قائمة الضيافة">
        <Menu dishes={hall.menu} />
      </Section>,
    );
  }

  add(
    'calendar',
    <View onLayout={(e) => (anchors.current.section = e.nativeEvent.layout.y)}>
      <Section title="اختر موعدك">
        {avail.error && !monthReady ? (
          <View style={{ gap: space.sm }}>
            <Note tone="red" icon={Warning} text={`تعذّر تحميل الأيام المتاحة. ${messageOf(avail.error)}`} />
            <Button label="إعادة المحاولة" variant="soft" size="md" icon={ArrowsClockwise} onPress={() => void avail.refetch()} loading={avail.isFetching} />
          </View>
        ) : !avail.data ? (
          <Loading label="جارٍ تحميل الأيام المتاحة" />
        ) : (
          // While the month on screen has not arrived yet its days are dimmed and cannot be picked.
          <View style={{ opacity: monthReady ? 1 : 0.45 }}>
            <MonthCalendar
              month={month}
              onMonth={(m) => (monthStart(m) <= monthStart(addMonths(todayISO(), 12)) ? setMonth(m) : toast('يمكن الحجز حتى سنة مقدماً.'))}
              days={hidden ? undefined : avail.data}
              first={firstBookable()}
              selected={date}
              onSelect={monthReady ? pickDate : undefined}
            />
            {hidden ? (
              <T v="small" color="ink2" style={{ marginTop: space.md }}>
                لا تعرض هذه الصالة أيامها المحجوزة. اختر يومك وأرسل حجزك، وسيظهر لك إن كان اليوم غير متاح.
              </T>
            ) : (
              <CalendarLegend partial={hourly || hall.periods.length > 1} />
            )}
          </View>
        )}
      </Section>

      <View onLayout={(e) => (anchors.current.panel = e.nativeEvent.layout.y)} style={{ marginTop: space.lg }}>
        {date ? (
          <View style={{ gap: space.md }}>
            <View style={styles.dayHead}>
              <T v="h3" style={{ flex: 1 }}>
                {fmtDate(date)}
              </T>
              {special ? <Tag label="من الأيام الخاصة" tone="brass" /> : null}
            </View>
            {dayQuery.error && !day ? (
              <View style={{ gap: space.sm }}>
                <Note tone="red" icon={Warning} text={`تعذّر تحميل أوقات هذا اليوم. ${messageOf(dayQuery.error)}`} />
                <Button
                  label="إعادة المحاولة"
                  variant="soft"
                  size="md"
                  icon={ArrowsClockwise}
                  onPress={() => void dayQuery.refetch()}
                  loading={dayQuery.isFetching}
                />
              </View>
            ) : closed ? (
              <Note tone={closed.tone} text={closed.text} />
            ) : (
              <SlotPicker hall={hall} date={date} day={day} value={choice} onChange={setPicked} />
            )}
            {choice ? <Quote hall={hall} date={date} choice={choice} /> : null}
          </View>
        ) : (
          <T v="small" color="ink3">
            اختر يوماً من التقويم لترى {hidden ? (hourly ? 'الساعات' : 'الفترات') : hourly ? 'الساعات المتاحة' : 'الفترات المتاحة'} والسعر.
          </T>
        )}
      </View>
    </View>,
  );

  add(
    'how',
    <Section title="كيف يتم الحجز؟">
      <View style={{ gap: space.md }}>
        <Step n={1} title="حجز مبدئي" text={`يُحفظ لك الموعد ${hoursSpan(hall.holdHours)} دون دفع، ريثما تحوّل العربون.`} />
        <Step
          n={2}
          title="تحويل العربون"
          text={`تحوّل العربون${hall.openDeposit ? ' الذي تحدّده' : deposits.most > 0 ? ` (${priceSpan(deposits.least, deposits.most)})` : ''} إلى حساب الصالة، ثم ترسل الإيصال من التطبيق.`}
        />
        <Step
          n={3}
          title="ردّ الصالة"
          text={
            worksAllDay(hall)
              ? `تردّ الصالة خلال ${answerSpan(hall.respondMinutes)} من إرسال الإيصال. إن لم تقبل الحجز أو لم تردّ، يُعاد إليك العربون.`
              : `تردّ الصالة خلال ${answerSpan(hall.respondMinutes)} ضمن ساعات عملها. إن لم تقبل الحجز أو لم تردّ، يُعاد إليك العربون.`
          }
        />
      </View>
    </Section>,
  );

  add(
    'address',
    <Section title="العنوان">
      <View style={{ gap: space.md }}>
        <T v="body" color="ink2">
          {addressText(hall, city)}
        </T>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
          <Button label="فتح في الخرائط" variant="outline" size="md" full={false} icon={NavigationArrow} onPress={openMap} />
          <Button label="مشاركة الموقع" variant="outline" size="md" full={false} icon={ShareNetwork} onPress={() => void sharePlace()} />
        </View>
      </View>
    </Section>,
  );

  if (!suspended && !preview) {
    add(
      'contact',
      <Section title="التواصل مع الصالة">
        <HallContact hallId={hall.id} hasWhatsapp={hall.hasWhatsapp} />
      </Section>,
    );
  }

  if (hall.cancellation.trim()) {
    add(
      'cancellation',
      <Section title="سياسة الإلغاء">
        <T v="body" color="ink2">
          {hall.cancellation.trim()}
        </T>
      </Section>,
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView ref={scroll} showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}>
        <Gallery photos={hall.photos} width={width} name={hall.name} top={insets.top + 8}>
          <IconButton icon={ArrowRight} label="رجوع" floating onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)'))} />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <IconButton icon={ShareNetwork} label="مشاركة" floating onPress={() => void share()} />
            {preview ? null : <HeartButton hallId={hall.id} size={40} />}
          </View>
        </Gallery>

        {/* The body is a sheet that overlaps the foot of the photo. */}
        <View style={styles.body} onLayout={(e) => (anchors.current.body = e.nativeEvent.layout.y)}>
          {suspended ? (
            <Note
              tone="red"
              icon={Warning}
              text="أوقفت إدارة التطبيق هذه الصالة. لا يراها الزبائن ولا يستطيعون حجزها أو التواصل معها إلى أن يُرفع الإيقاف. تواصل مع إدارة التطبيق لمعرفة السبب."
            />
          ) : staffView && !hall.published ? (
            <Note tone="amber" icon={EyeSlash} text="صفحة صالتك مخفية الآن ولا يراها الزبائن. هكذا ستظهر لهم عند إظهارها من إعدادات الصالة." />
          ) : preview ? (
            <Note tone="primary" icon={Eye} text="معاينة: هكذا يرى الزبائن صفحة الصالة. الحجز والتواصل لا يعملان في المعاينة." />
          ) : null}

          <View style={{ gap: 6 }}>
            <View style={styles.titleRow}>
              {hall.logo ? (
                <View style={styles.logo}>
                  <Image source={{ uri: hall.logo }} style={styles.logoImage} contentFit="contain" transition={180} accessibilityIgnoresInvertColors />
                </View>
              ) : null}
              <T v="h1" style={{ flex: 1 }}>
                {hall.name}
              </T>
              <Rating value={hall.rating} count={hall.ratingCount} />
            </View>
            <View style={styles.inline}>
              <MapPin size={15} color={colors.ink3} weight="bold" />
              <T v="small" color="ink2" style={{ flex: 1 }}>
                {place}
              </T>
            </View>
            <View style={{ marginTop: 2 }}>
              <Tag label={audienceLabel[hall.audience]} tone="primary" />
            </View>
          </View>

          <View style={styles.facts}>
            <Fact label="السعة" value={`${num(hall.capacity)} ضيف`} />
            <View style={styles.factSep} />
            <Fact label="السعر (د.ل)" value={priceSpan(hall.fromPrice, hall.toPrice).replace(' د.ل', '')} />
            <View style={styles.factSep} />
            <Fact label={hall.openDeposit ? 'أقل عربون' : 'العربون'} value={deposits.most <= 0 ? 'لم يُحدَّد' : hall.openDeposit ? money(deposits.least) : priceSpan(deposits.least, deposits.most)} />
          </View>

          {sections.map((s, i) => (
            <Fragment key={s.key}>
              {i > 0 ? <Divider /> : null}
              {s.node}
            </Fragment>
          ))}
        </View>
      </ScrollView>

      {/* Sticky action bar */}
      <View style={[styles.bar, shadow.float, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
        {suspended ? (
          <T v="small" color="ink2" style={{ flex: 1, paddingVertical: space.sm }}>
            الحجز متوقف ما دامت الصالة موقوفة.
          </T>
        ) : preview ? (
          <T v="small" color="ink2" style={{ flex: 1, paddingVertical: space.sm }}>
            معاينة فقط: حسابات أصحاب الصالات لا تحجز.
          </T>
        ) : date && choice ? (
          <>
            <View style={{ flex: 1 }}>
              <T v="h2">{spanOn(hall, date, choice)}</T>
              <T v="small" color="ink2" numberOfLines={1}>
                {fmtDate(date)} · {choiceShort}
              </T>
            </View>
            <Button label="احجز مبدئياً" full={false} onPress={book} style={styles.barButton} />
          </>
        ) : date && !closed ? (
          <>
            <View style={{ flex: 1 }}>
              <T v="small" color="ink2">
                {fmtDate(date)}
              </T>
              <T v="h3" numberOfLines={1}>
                {hidden ? priceSpan(hall.fromPrice, hall.toPrice) : 'متاح للحجز'}
              </T>
            </View>
            <Button label={hourly ? 'اختر الوقت' : 'اختر الفترة'} variant="soft" full={false} onPress={toTimes} style={styles.barButton} />
          </>
        ) : (
          <>
            <View style={{ flex: 1 }}>
              <T v="small" color="ink2">
                {date ? fmtDate(date) : 'السعر حسب المناسبة'}
              </T>
              {date ? <T v="h3">{day ? 'غير متاح' : 'جارٍ التحميل'}</T> : <T v="h2">{priceSpan(hall.fromPrice, hall.toPrice)}</T>}
            </View>
            <Button label={date ? 'اختر يوماً آخر' : 'اختر التاريخ'} full={false} onPress={toCalendar} style={styles.barButton} />
          </>
        )}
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

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: space.md }}>
      <T v="h2">{title}</T>
      {children}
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
  // A logo is drawn for a light page: it keeps its own white tile in every look.
  logo: { width: 52, height: 52, borderRadius: 14, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: colors.line, overflow: 'hidden', padding: 4 },
  logoImage: { width: '100%', height: '100%' },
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
  amenity: { width: '50%', flexDirection: 'row', alignItems: 'center', gap: 10, paddingEnd: space.sm },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  // The arch again, as the number of each step.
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
    minHeight: 78,
  },
  barButton: { minWidth: 150 },
}));
