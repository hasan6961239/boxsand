import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/data/api';
import { fromISO, toISO, todayISO } from '@/data/dates';
import { dayName, EVENT_TYPES, fmtDate, fmtRemaining, guestsText, hoursText, isLibyanMobile, money, num, weekdaysText } from '@/data/format';
import { useAct, useCities, useHall, useSession } from '@/data/hooks';
import { ApiError, messageOf, type Hall, type ISO, type SlotChoice } from '@/data/model';
import { offerValue, pricesByEvent } from '@/data/offers';
import { choiceFromParams, choiceLabel, depositFor, isPeriodChoice, isSpecialDay, openWindow, quoteOf } from '@/data/slots';
import { DateLeaf } from '@/features/booking';
import { cannotAdd, ExtraDays } from '@/features/bookingflow/ExtraDays';
import { useOverlays } from '@/state/overlays';
import { AccentScope, makeStyles, radius, space, useColors, useShadow } from '@/theme';
import { Button } from '@/ui/Button';
import { CalendarPlus, CalendarStar, CalendarX, ClockCountdown, Info, Minus, Phone, Plus, SealPercent, Storefront, User } from '@/ui/icons';
import { Card, Chip, Divider, Empty, Field, Header, Loading, LoadError, Note, Row } from '@/ui/kit';
import { T } from '@/ui/T';
import { customerOnly } from '@/features/customerOnly';

const isDate = (v: string | undefined): v is ISO => !!v && /^\d{4}-\d{2}-\d{2}$/.test(v) && toISO(fromISO(v)) === v;

/** Is this still something the hall sells? A link can outlive a period, a price list or a change of booking mode. */
function stillOffered(hall: Hall, choice: SlotChoice): boolean {
  if (isPeriodChoice(choice)) return hall.bookingMode === 'periods' && hall.periods.some((p) => p.id === choice.periodId);
  if (hall.bookingMode !== 'hourly') return false;
  const [open, close] = openWindow(hall.hourly);
  const whole = choice.from % 60 === 0 && choice.to % 60 === 0;
  return whole && choice.from >= open && choice.to <= close && choice.to - choice.from >= hall.hourly.minHours * 60;
}

/** The form that turns a chosen time into a tentative booking. */
function BookScreen() {
  const colors = useColors();
  const params = useLocalSearchParams<{ hallId: string; date?: string; periodId?: string; from?: string; to?: string }>();
  const hall = useHall(params.hallId);
  const date = isDate(params.date) && params.date >= todayISO() ? params.date : null;
  const choice = choiceFromParams(params);

  // Back to the hall's page, on the same date when there is one, to choose again.
  const toHall = () => {
    if (router.canGoBack()) router.back();
    else router.replace({ pathname: '/hall/[id]', params: date ? { id: params.hallId, date } : { id: params.hallId } });
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
      <Header title="حجز مبدئي" />
      {hall.isPending ? (
        <Loading />
      ) : !hall.data ? (
        hall.error instanceof ApiError && hall.error.code !== 'NETWORK' ? (
          // The server answered and said no (the hall is hidden or stopped): trying again will not help.
          <Empty icon={Storefront} title="هذه الصالة غير متاحة للحجز" text={messageOf(hall.error)}>
            <Button label="تصفّح الصالات" variant="soft" onPress={() => router.replace('/(tabs)')} />
          </Empty>
        ) : (
          <LoadError error={hall.error} onRetry={hall.refetch} title="تعذّر فتح الصالة" />
        )
      ) : !date || !choice || !stillOffered(hall.data, choice) ? (
        <AccentScope accent={hall.data.accent}>
          <Empty
            icon={CalendarX}
            title="هذا الموعد لم يعد صالحاً"
            text="ربما مضى التاريخ، أو غيّرت الصالة فتراتها وأوقاتها. ارجع إلى صفحة الصالة واختر الموعد من جديد."
          >
            <Button label="العودة إلى صفحة الصالة" onPress={toHall} />
          </Empty>
        </AccentScope>
      ) : (
        <AccentScope accent={hall.data.accent}>
          <BookingForm hall={hall.data} date={date} choice={choice} toHall={toHall} />
        </AccentScope>
      )}
    </KeyboardAvoidingView>
  );
}

function BookingForm({ hall: h, date, choice, toHall }: { hall: Hall; date: ISO; choice: SlotChoice; toHall: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const shadow = useShadow();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { user } = useSession();
  const { memberOnly, toast } = useOverlays();
  const cities = useCities();
  const create = useAct(api.createBooking);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  // A hall that prices occasions separately offers its own list; the price follows the occasion.
  const byEvent = pricesByEvent(h);
  const types = byEvent ? h.eventTypes! : EVENT_TYPES.map((name) => ({ id: name, name }));
  const [eventId, setEventId] = useState(types[0].id);
  const eventOf = (id: string | null | undefined) => types.find((t) => t.id === id) ?? types[0];
  // Other days booked with this one, each with its occasion.
  const multiDay = !!h.features?.multiDay;
  const [extra, setExtra] = useState<Record<ISO, string>>({});
  const [guests, setGuests] = useState<number | null>(null);
  // Null until typed in, so the account's details fill the form even when they arrive after it opens.
  const [nameDraft, setName] = useState<string | null>(null);
  const [phoneDraft, setPhone] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [touched, setTouched] = useState(false);
  const [refusal, setRefusal] = useState<{ code: string; message: string } | null>(null);

  const name = nameDraft ?? user?.name ?? '';
  const phone = phoneDraft ?? user?.phone ?? '';

  const hourly = !isPeriodChoice(choice);
  const hours = hourly ? (choice.to - choice.from) / 60 : 0;
  // Every day of the booking, in order, priced for its occasion: the same function the server uses.
  const days = [{ date, eventId }, ...Object.entries(extra).map(([d, id]) => ({ date: d as ISO, eventId: id }))]
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((d) => {
      const q = quoteOf(h, d.date, choice, byEvent ? d.eventId : null);
      return { ...d, q, deposit: depositFor(h, q.price) };
    });
  const several = days.length > 1;
  const first = days.find((d) => d.date === date)!;
  const price = days.reduce((n, d) => n + d.q.price, 0);
  const listPrice = days.reduce((n, d) => n + d.q.list, 0);
  const deposit = days.reduce((n, d) => n + d.deposit, 0);
  const rest = Math.max(0, price - deposit);
  const offers = [...new Map(days.filter((d) => d.q.offer).map((d) => [d.q.offer!.id, d.q.offer!])).values()];
  // The same time on a day that is not one of the hall's special days, to say what the difference is.
  const usualQuote = quoteOf(h, date, choice, byEvent ? eventId : null);
  const usual = isPeriodChoice(choice) ? (h.periods.find((p) => p.id === choice.periodId)?.price ?? usualQuote.list) : hours * h.hourly.price;
  const special = !byEvent && isSpecialDay(h, date) && usual !== first.q.list;

  const toggleDay = (d: ISO) => {
    if (extra[d] !== undefined) {
      const { [d]: _, ...others } = extra;
      setExtra(others);
      return;
    }
    const why = cannotAdd([date, ...Object.keys(extra)] as ISO[], d);
    if (why) {
      toast(why);
      return;
    }
    setExtra({ ...extra, [d]: eventId });
  };
  const city = cities.data?.find((c) => c.id === h.cityId)?.name;

  const cap = h.capacity > 0 ? h.capacity : 1000;
  const step = cap >= 500 ? 50 : 25;
  const count = guests ?? Math.max(step, Math.round((cap * 0.6) / step) * step);

  const nameErr = name.trim().length < 3 ? 'اكتب اسم صاحب الحجز كاملاً.' : undefined;
  const phoneErr = !isLibyanMobile(phone) ? 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.' : undefined;

  const submit = async () => {
    setTouched(true);
    setRefusal(null);
    if (nameErr || phoneErr) {
      toast(nameErr ?? phoneErr ?? '');
      return;
    }
    try {
      const ev = eventOf(eventId);
      const b = await create.mutateAsync([
        {
          hallId: h.id,
          date,
          ...choice,
          eventType: ev.name,
          eventTypeId: byEvent ? ev.id : undefined,
          days: several ? days.map((d) => ({ date: d.date, eventType: eventOf(d.eventId).name, eventTypeId: byEvent ? d.eventId : undefined })) : undefined,
          guests: count,
          customerName: name.trim(),
          customerPhone: phone.trim(),
          notes: notes.trim() || undefined,
        },
      ]);
      // Replace, so "back" from the booking returns to the hall and not to this form.
      router.replace({ pathname: '/booking/[id]', params: { id: b.id, fresh: '1' } });
    } catch (e) {
      setRefusal({ code: e instanceof ApiError ? e.code : '', message: messageOf(e) });
      // Someone else took the time: the hall's calendar on the way back must show it.
      if (e instanceof ApiError && e.code === 'SLOT_TAKEN') void qc.invalidateQueries({ queryKey: ['avail', h.id] });
      requestAnimationFrame(() => scroll.current?.scrollToEnd({ animated: true }));
    }
  };

  return (
    <>
      <ScrollView
        ref={scroll}
        contentContainerStyle={{ padding: space.xl, paddingTop: space.sm, gap: space.xl, paddingBottom: 130 + insets.bottom }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={{ gap: space.md }}>
          <Card style={styles.summary}>
            <DateLeaf date={date} />
            <View style={{ flex: 1, gap: 2 }}>
              <T v="h2" numberOfLines={1}>
                {h.name}
              </T>
              <T v="small" color="ink2">
                {choiceLabel(h, choice)}
              </T>
              <T v="small" color="ink2" numberOfLines={1}>
                {[h.area, city].filter(Boolean).join('، ')}
              </T>
            </View>
          </Card>
          {special ? (
            <Note
              tone="brass"
              icon={CalendarStar}
              text={`${dayName(date)} من الأيام المميزة في هذه الصالة (${weekdaysText(h.specialDays)})، وله سعره الخاص: ${money(first.q.list)} بدل ${money(usual)}.`}
            />
          ) : null}
          {offers.map((o) => (
            <Note key={o.id} tone="green" icon={SealPercent} text={`${o.title}: ${offerValue(o, hourly && o.kind === 'price')}. السعر أدناه بعد العرض.`} />
          ))}
        </View>

        <View style={{ gap: space.md }}>
          <View>
            <T v="h2">نوع المناسبة</T>
            {byEvent ? (
              <T v="small" color="ink2">
                السعر يختلف حسب المناسبة في هذه الصالة.
              </T>
            ) : null}
          </View>
          <View style={styles.wrap}>
            {types.map((t) => (
              <Chip
                key={t.id}
                label={byEvent ? `${t.name} · ${money(quoteOf(h, date, choice, t.id).price)}` : t.name}
                selected={eventId === t.id}
                onPress={() => setEventId(t.id)}
              />
            ))}
          </View>
        </View>

        {multiDay ? (
          <View style={{ gap: space.md }}>
            <View>
              <T v="h2">أيام أخرى مع هذا الحجز</T>
              <T v="small" color="ink2">
                مثل ليلة الحنّة قبل العرس. نفس {hourly ? 'الساعات' : 'الفترة'} في كل يوم، وتُحجز الأيام معاً بإيصال واحد، والعربون عن كل يوم.
              </T>
            </View>
            <ExtraDays hall={h} date={date} choice={choice} chosen={Object.keys(extra) as ISO[]} onToggle={toggleDay} />
            {several ? (
              <Card style={{ gap: space.md }}>
                {days.map((d) => (
                  <View key={d.date} style={{ gap: 6 }}>
                    <View style={styles.dayHead}>
                      <CalendarPlus size={16} color={d.date === date ? colors.primaryText : colors.ink3} weight="bold" />
                      <T v="bodyM" style={{ flex: 1 }}>
                        {fmtDate(d.date)}
                      </T>
                      <T v="bodyM" color={d.q.offer ? 'green' : 'ink'}>
                        {money(d.q.price)}
                      </T>
                    </View>
                    {byEvent ? (
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
                        {types.map((t) => (
                          <Chip
                            key={t.id}
                            label={t.name}
                            selected={d.eventId === t.id}
                            onPress={() => (d.date === date ? setEventId(t.id) : setExtra({ ...extra, [d.date]: t.id }))}
                          />
                        ))}
                      </ScrollView>
                    ) : null}
                  </View>
                ))}
              </Card>
            ) : null}
          </View>
        ) : null}

        <View style={styles.guests}>
          <View style={{ flex: 1 }}>
            <T v="h2">عدد الضيوف</T>
            <T v="small" color="ink2">
              {h.capacity > 0 ? `تقريبي · الصالة تتسع لـ ${num(h.capacity)}` : 'عدد تقريبي'}
            </T>
          </View>
          <View style={styles.stepper}>
            <Stepper icon="minus" disabled={count <= step} onPress={() => setGuests(Math.max(step, count - step))} />
            <T v="h2" center style={{ minWidth: 56 }} accessibilityLabel={guestsText(count)}>
              {num(count)}
            </T>
            <Stepper icon="plus" disabled={count >= cap} onPress={() => setGuests(Math.min(cap, count + step))} />
          </View>
        </View>

        <View style={{ gap: space.md }}>
          <T v="h2">الحجز باسم</T>
          <Field
            label="الاسم"
            icon={User}
            value={name}
            onChangeText={setName}
            placeholder="اسم صاحب الحجز"
            autoComplete="name"
            maxLength={80}
            error={touched ? nameErr : undefined}
          />
          <Field
            label="رقم الهاتف"
            icon={Phone}
            value={phone}
            onChangeText={setPhone}
            placeholder="0912345678"
            keyboardType="phone-pad"
            autoComplete="tel"
            maxLength={16}
            hint="تتصل بك الصالة على هذا الرقم لترتيب التفاصيل."
            error={touched ? phoneErr : undefined}
          />
          <Field
            label="ملاحظات للصالة (اختياري)"
            value={notes}
            onChangeText={setNotes}
            placeholder="مثال: نحتاج الكوشة باللون الأبيض"
            multiline
            maxLength={300}
          />
        </View>

        <View style={{ gap: space.md }}>
          <T v="h2">المبلغ</T>
          <Card style={{ gap: 2 }}>
            {listPrice !== price ? <Row label="السعر قبل العرض" value={money(listPrice)} /> : null}
            <Row
              label={
                several
                  ? `الإيجار · ${days.length} أيام`
                  : hourly
                    ? `الإيجار · ${hoursText(hours)} × ${money(price / hours)}`
                    : 'إيجار الصالة'
              }
              value={money(price)}
            />
            <Row label={several ? `العربون (${days.length} أيام)، تحوّله بعد هذه الخطوة` : 'العربون، تحوّله بعد هذه الخطوة'} value={money(deposit)} />
            <Divider style={{ marginVertical: 6 }} />
            <Row label="الباقي تسدّده للصالة" value={money(rest)} strong />
          </Card>
          <Note
            icon={ClockCountdown}
            tone="amber"
            text={`لا يُدفع شيء داخل التطبيق. مهلة الحجز المبدئي ${fmtRemaining(h.holdHours * 3_600_000)}. حوّل العربون إلى حساب الصالة وأرسل الإيصال قبل انتهائها، وإلا أُلغي الحجز تلقائياً وعاد الموعد متاحاً لغيرك.`}
          />
        </View>

        {refusal ? (
          <View style={{ gap: space.sm }}>
            <Note text={refusal.message} tone="red" icon={Info} />
            {refusal.code === 'SLOT_TAKEN' ? <Button label="اختر موعداً آخر" variant="soft" onPress={toHall} /> : null}
            {refusal.code === 'TOO_MANY_HOLDS' ? <Button label="عرض حجوزاتي" variant="soft" onPress={() => router.push('/(tabs)/bookings')} /> : null}
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.bar, shadow.float, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
        <Button
          label="تأكيد الحجز المبدئي"
          onPress={() => memberOnly(submit, 'سجّل دخولك ليُحفظ الموعد باسمك وتتابع حجزك.')}
          loading={create.isPending}
        />
      </View>
    </>
  );
}

function Stepper({ icon, onPress, disabled }: { icon: 'plus' | 'minus'; onPress: () => void; disabled?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const I = icon === 'plus' ? Plus : Minus;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={icon === 'plus' ? 'زيادة العدد' : 'إنقاص العدد'}
      style={({ pressed }) => [styles.stepBtn, { opacity: disabled ? 0.35 : pressed ? 0.7 : 1 }]}
    >
      <I size={16} color={colors.ink} weight="bold" />
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  summary: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  guests: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bar: {
    position: 'absolute',
    bottom: 0,
    start: 0,
    end: 0,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingHorizontal: space.xl,
    paddingTop: space.md,
  },
}));

export default customerOnly(BookScreen);
