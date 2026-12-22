import { useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { BackHandler, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/data/api';
import { dayName, EVENT_TYPES, fmtDate, fmtRemaining, guestsLine, hoursText, isLibyanMobile, money, num, weekdaysText } from '@/data/format';
import { useAct, useSession } from '@/data/hooks';
import { ApiError, messageOf, type GuestsKind, type Hall, type ISO, type SlotChoice } from '@/data/model';
import { listedEvents, offerValue, OTHER_EVENT, pricesByEvent } from '@/data/offers';
import { choiceLabel, depositFor, holdUntilStart, isPeriodChoice, isSpecialDay, quoteOf } from '@/data/slots';
import { DateLeaf } from '@/features/booking';
import { digits } from '@/features/settings/words';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors, useShadow } from '@/theme';
import { Button } from '@/ui/Button';
import {
  ArrowLeft,
  CalendarPlus,
  CalendarStar,
  ChatCircleText,
  ClockCountdown,
  GenderFemale,
  GenderMale,
  Info,
  PaperPlaneTilt,
  Phone,
  SealPercent,
  User,
  UsersThree,
  type Icon,
} from '@/ui/icons';
import { Card, Chip, Divider, Field, Header, Note, Row } from '@/ui/kit';
import { T } from '@/ui/T';
import { DepositChoice, depositError } from './DepositChoice';
import { cannotAdd, ExtraDays } from './ExtraDays';
import { FlowSteps } from './FlowSteps';

type StepKey = 'event' | 'days' | 'guests' | 'you' | 'price' | 'ask';
const STEP_NAME: Record<StepKey, string> = { event: 'المناسبة', days: 'الأيام', guests: 'الضيوف', you: 'بياناتك', price: 'العربون', ask: 'الطلب' };
/** Chosen in the list for an occasion the hall has no price for. */
const OTHER = 'other';

const threeNames = (v: string) => v.trim().split(/\s+/).filter((w) => w.length > 1).length >= 3;

/**
 * Booking one step at a time: the occasion with its price, the guests, who is
 * booking, then the deposit. An occasion the hall does not list ends in a
 * question to the hall about its price instead of a booking.
 */
export function BookingSteps({ hall: h, date, choice, toHall }: { hall: Hall; date: ISO; choice: SlotChoice; toHall: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const shadow = useShadow();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const { user } = useSession();
  const { memberOnly, toast } = useOverlays();
  const create = useAct(api.createBooking);
  const ask = useAct(api.askPrice);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  // A hall that prices occasions separately offers its own list, each with its price.
  const byEvent = pricesByEvent(h);
  const types = byEvent ? listedEvents(h) : EVENT_TYPES.filter((n) => !(h.askPrice && n === OTHER_EVENT)).map((name) => ({ id: name, name }));

  const [at, setAt] = useState(0);
  const [eventId, setEventId] = useState<string | null>(null);
  const [otherName, setOtherName] = useState('');
  // Other days booked with this one, each with its occasion.
  const [extra, setExtra] = useState<Record<ISO, string>>({});
  const [guests, setGuests] = useState('');
  const [kind, setKind] = useState<GuestsKind | null>(h.audience === 'both' ? null : h.audience);
  const [name, setName] = useState('');
  // Null until typed in, so the account's number fills it even when it arrives after the form opens.
  const [phoneDraft, setPhone] = useState<string | null>(null);
  const [notes, setNotes] = useState('');
  const [depositText, setDeposit] = useState('');
  const [touched, setTouched] = useState(false);
  const [refusal, setRefusal] = useState<{ code: string; message: string } | null>(null);

  const other = eventId === OTHER;
  const eventOf = (id: string | null | undefined) => types.find((t) => t.id === id) ?? null;
  const eventName = other ? otherName.trim() : (eventOf(eventId)?.name ?? '');
  const phone = phoneDraft ?? user?.phone ?? '';

  const steps: StepKey[] = other ? ['event', 'guests', 'you', 'ask'] : ['event', ...(h.features?.multiDay ? (['days'] as const) : []), 'guests', 'you', 'price'];
  const step = steps[Math.min(at, steps.length - 1)];

  const hourly = !isPeriodChoice(choice);
  const hours = hourly ? (choice.to - choice.from) / 60 : 0;
  const quoteFor = (d: ISO, id: string | null) => quoteOf(h, d, choice, byEvent ? id : null);
  // Every day of the booking, in order, priced for its occasion: the same function the server uses.
  const days = [{ date, eventId }, ...Object.entries(extra).map(([d, id]) => ({ date: d as ISO, eventId: id as string | null }))]
    .sort((a, b) => (a.date < b.date ? -1 : 1))
    .map((d) => {
      const q = quoteFor(d.date, d.eventId);
      return { ...d, q, deposit: depositFor(h, q.price, byEvent ? d.eventId : null) };
    });
  const several = days.length > 1;
  const price = days.reduce((n, d) => n + d.q.price, 0);
  const listPrice = days.reduce((n, d) => n + d.q.list, 0);
  const least = days.reduce((n, d) => n + d.deposit, 0);
  const deposit = h.openDeposit ? Number(depositText) || 0 : least;
  const offers = [...new Map(days.filter((d) => d.q.offer).map((d) => [d.q.offer!.id, d.q.offer!])).values()];

  /** What stops each step, in words; undefined when it is complete. */
  const errors = {
    event: !eventId ? 'اختر نوع المناسبة.' : other && otherName.trim().length < 3 ? 'اكتب نوع المناسبة.' : undefined,
    guests: !Number(guests)
      ? 'اكتب عدد الضيوف التقريبي.'
      : h.capacity > 0 && Number(guests) > h.capacity
        ? `الصالة تتسع لـ ${num(h.capacity)} ضيف كحد أقصى.`
        : undefined,
    kind: kind ? undefined : 'اختر: رجال أو نساء.',
    name: threeNames(name) ? undefined : 'اكتب الاسم الثلاثي على الأقل.',
    phone: isLibyanMobile(phone) ? undefined : 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.',
    deposit: h.openDeposit ? depositError(depositText, least, price) : undefined,
  };
  const stops: Record<StepKey, string | undefined> = {
    event: errors.event,
    days: undefined,
    guests: errors.guests ?? errors.kind,
    you: errors.name ?? errors.phone,
    price: errors.deposit,
    ask: undefined,
  };

  const go = (to: number) => {
    setTouched(false);
    setRefusal(null);
    setAt(to);
    scroll.current?.scrollTo({ y: 0, animated: false });
  };
  const back = () => (at > 0 ? go(at - 1) : toHall());
  // The phone's own back button goes one step back, too.
  useEffect(() => {
    if (at === 0) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setAt((n) => Math.max(0, n - 1));
      return true;
    });
    return () => sub.remove();
  }, [at]);

  const pickOther = () => {
    setEventId(OTHER);
    // Its field opens below the list.
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 60);
  };

  const toggleDay = (d: ISO) => {
    if (extra[d] !== undefined) {
      const { [d]: _, ...others } = extra;
      return setExtra(others);
    }
    const why = cannotAdd([date, ...Object.keys(extra)] as ISO[], d);
    if (why) return toast(why);
    setExtra({ ...extra, [d]: eventId! });
  };

  const submit = async () => {
    const who = {
      hallId: h.id,
      date,
      ...choice,
      guests: Number(guests),
      guestsKind: kind ?? undefined,
      customerName: name.trim().replace(/\s+/g, ' '),
      customerPhone: phone.trim(),
      notes: notes.trim() || undefined,
    };
    try {
      if (other) {
        const r = await ask.mutateAsync([{ ...who, eventName }]);
        router.replace({ pathname: '/request/[id]', params: { id: r.id } });
        return;
      }
      const b = await create.mutateAsync([
        {
          ...who,
          eventType: eventName,
          eventTypeId: byEvent ? eventId! : undefined,
          days: several ? days.map((d) => ({ date: d.date, eventType: eventOf(d.eventId)!.name, eventTypeId: byEvent ? d.eventId! : undefined })) : undefined,
          deposit: h.openDeposit ? deposit : undefined,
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

  const next = () => {
    setRefusal(null);
    const stop = stops[step];
    if (stop) {
      setTouched(true);
      toast(stop);
      return;
    }
    if (at < steps.length - 1) go(at + 1);
    else memberOnly(submit, 'سجّل دخولك ليُحفظ الموعد باسمك وتتابع حجزك.');
  };

  const usual = !byEvent && isSpecialDay(h, date) && isPeriodChoice(choice) ? h.periods.find((p) => p.id === choice.periodId)?.price : undefined;
  const special = usual !== undefined && usual !== quoteFor(date, null).list;

  const body: Record<StepKey, () => ReactNode> = {
    event: () => (
      <>
        <Title text="ما نوع المناسبة؟" sub={byEvent ? 'لكل مناسبة سعرها في هذه الصالة.' : undefined} />
        {special ? (
          <Note
            tone="brass"
            icon={CalendarStar}
            text={`${dayName(date)} من الأيام الخاصة في هذه الصالة (${weekdaysText(h.specialDays)})، وله سعره الخاص.`}
          />
        ) : null}
        <View style={{ gap: space.sm }} accessibilityRole="radiogroup">
          {types.map((t) => {
            const q = quoteFor(date, t.id);
            return (
              <Pick key={t.id} label={t.name} on={eventId === t.id} onPress={() => setEventId(t.id)} says={`${t.name}، ${money(q.price)}`}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <T v="h3" color={q.offer ? 'green' : 'primaryText'}>
                    {money(q.price)}
                  </T>
                  {q.offer ? (
                    <T v="small" color="ink3" style={{ textDecorationLine: 'line-through' }}>
                      {money(q.list)}
                    </T>
                  ) : null}
                </View>
              </Pick>
            );
          })}
          {h.askPrice ? (
            <Pick label={OTHER_EVENT} on={other} onPress={pickOther} says="مناسبة أخرى، اطلب سعرها من الصالة">
              <T v="small" color="ink2">
                اكتبها، والصالة ترسل لك سعرها
              </T>
            </Pick>
          ) : null}
        </View>
        {other ? (
          <Field
            label="ما هي المناسبة؟"
            icon={ChatCircleText}
            value={otherName}
            onChangeText={setOtherName}
            placeholder="مثال: حفل تكريم"
            maxLength={40}
            autoFocus
            error={touched ? errors.event : undefined}
          />
        ) : null}
      </>
    ),
    days: () => (
      <>
        <Title
          text="أيام أخرى مع هذا الحجز؟"
          sub={`اختياري، مثل ليلة الحنّة قبل العرس. نفس ${hourly ? 'الساعات' : 'الفترة'} في كل يوم، وتُحجز الأيام معاً بإيصال واحد.`}
        />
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
              </View>
            ))}
          </Card>
        ) : null}
      </>
    ),
    guests: () => (
      <>
        <Title text="كم عدد الضيوف؟" sub="عدد تقريبي يكفي." />
        {h.capacity > 0 ? <Note icon={UsersThree} tone="primary" text={`تتسع الصالة لـ ${num(h.capacity)} ضيف.`} /> : null}
        <Field
          label="العدد التقريبي"
          icon={UsersThree}
          value={guests}
          onChangeText={(v) => setGuests(digits(v))}
          keyboardType="number-pad"
          maxLength={5}
          placeholder="مثال: 250"
          error={touched || Number(guests) > h.capacity ? errors.guests : undefined}
        />
        <View style={styles.wrap}>
          {[50, 100, 150, 200, 300, 400, 500, 700]
            .filter((n) => !h.capacity || n < h.capacity)
            .slice(-5)
            .concat(h.capacity > 0 ? [h.capacity] : [])
            .map((n) => (
              <Chip key={n} label={num(n)} selected={guests === String(n)} onPress={() => setGuests(String(n))} />
            ))}
        </View>
        <Title text="الضيوف رجال أم نساء؟" sub={h.audience === 'both' ? undefined : h.audience === 'women' ? 'هذه الصالة للنساء فقط.' : 'هذه الصالة للرجال فقط.'} />
        <View style={{ flexDirection: 'row', gap: space.sm }} accessibilityRole="radiogroup">
          {(['men', 'women'] as const)
            .filter((k) => h.audience === 'both' || h.audience === k)
            .map((k) => (
              <KindCard key={k} icon={k === 'men' ? GenderMale : GenderFemale} label={k === 'men' ? 'رجال' : 'نساء'} on={kind === k} onPress={() => setKind(k)} />
            ))}
        </View>
        {touched && errors.kind ? (
          <T v="caption" color="red">
            {errors.kind}
          </T>
        ) : null}
      </>
    ),
    you: () => (
      <>
        <Title text="الحجز باسم من؟" sub="تتواصل معك الصالة بهذه البيانات." />
        <Field
          label="الاسم الثلاثي"
          icon={User}
          value={name}
          onChangeText={setName}
          placeholder="الاسم واسم الأب واللقب"
          maxLength={80}
          error={touched ? errors.name : undefined}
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
          error={touched ? errors.phone : undefined}
        />
        <Field label="ملاحظة للصالة (اختياري)" value={notes} onChangeText={setNotes} placeholder="مثال: نحتاج الكوشة باللون الأبيض" multiline maxLength={300} />
      </>
    ),
    price: () => (
      <>
        <Title text="السعر والعربون" />
        {offers.map((o) => (
          <Note key={o.id} tone="green" icon={SealPercent} text={`${o.title}: ${offerValue(o, hourly && o.kind === 'price')}.`} />
        ))}
        <Card style={{ gap: 2 }}>
          <Row label="المناسبة" value={eventName} />
          <Row label="الضيوف" value={guestsLine({ guests: Number(guests), guestsKind: kind })} />
          <Row label="باسم" value={name.trim()} />
          <Divider style={{ marginVertical: 6 }} />
          {listPrice !== price ? <Row label="السعر قبل العرض" value={money(listPrice)} /> : null}
          <Row label={several ? `سعر الصالة · ${days.length} أيام` : hourly ? `سعر الصالة · ${hoursText(hours)}` : 'سعر الصالة'} value={money(price)} strong />
          {h.openDeposit ? null : <Row label="العربون، تحوّله بعد هذه الخطوة" value={money(least)} />}
        </Card>
        {h.openDeposit ? <DepositChoice least={least} total={price} value={depositText} onChange={setDeposit} error={touched ? errors.deposit : undefined} /> : null}
        {!errors.deposit ? (
          <Card>
            <Row label="الباقي تسدّده للصالة" value={money(Math.max(0, price - deposit))} strong />
          </Card>
        ) : null}
        <Note
          icon={ClockCountdown}
          tone="amber"
          text={`لا يُدفع شيء داخل التطبيق. بعد التأكيد أمامك ${holdUntilStart(h, days[0].date, choice) ? 'حتى بداية المناسبة' : fmtRemaining(h.holdHours * 3_600_000)} لتحوّل العربون إلى حساب الصالة وترسل الإيصال، وإلا أُلغي الحجز وعاد الموعد متاحاً لغيرك.`}
        />
      </>
    ),
    ask: () => (
      <>
        <Title text="اطلب السعر من الصالة" />
        <Card style={{ gap: 2 }}>
          <Row label="المناسبة" value={eventName} />
          <Row label="الضيوف" value={guestsLine({ guests: Number(guests), guestsKind: kind })} />
          <Row label="باسم" value={name.trim()} />
        </Card>
        <Note icon={PaperPlaneTilt} tone="primary" text="يصل طلبك إلى الصالة، وترسل لك السعر في إشعار. بعدها تكمل الحجز وتحوّل العربون إن ناسبك السعر." />
        <Note icon={Info} tone="amber" text="الموعد لا يُحفظ لك قبل أن تكمل الحجز، وقد يحجزه غيرك." />
      </>
    ),
  };

  const last = at >= steps.length - 1;
  return (
    <>
      {/* A swipe back would drop everything filled in; past the first step it goes through the button. */}
      <Stack.Screen options={{ gestureEnabled: at === 0 }} />
      <Header title={other ? 'طلب سعر' : 'حجز مبدئي'} onBack={back} />
      <View style={{ paddingHorizontal: space.lg, paddingTop: space.xs, paddingBottom: space.md }}>
        <FlowSteps at={at} steps={steps.map((k) => STEP_NAME[k])} />
      </View>
      <ScrollView
        ref={scroll}
        contentContainerStyle={{ padding: space.xl, paddingTop: space.sm, gap: space.lg, paddingBottom: 130 + insets.bottom }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Card style={styles.summary}>
          <DateLeaf date={date} />
          <View style={{ flex: 1, gap: 2 }}>
            <T v="h3" numberOfLines={1}>
              {h.name}
            </T>
            <T v="small" color="ink2">
              {choiceLabel(h, choice)}
            </T>
          </View>
        </Card>
        {body[step]()}
        {refusal ? (
          <View style={{ gap: space.sm }}>
            <Note text={refusal.message} tone="red" icon={Info} />
            {refusal.code === 'SLOT_TAKEN' ? <Button label="اختر موعداً آخر" variant="soft" onPress={toHall} /> : null}
            {refusal.code === 'TOO_MANY_HOLDS' ? <Button label="عرض حجوزاتي" variant="soft" onPress={() => router.push('/(tabs)/bookings')} /> : null}
          </View>
        ) : null}
      </ScrollView>

      <View style={[styles.bar, shadow.float, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
        {eventId && !other ? (
          <View style={{ flex: 1 }}>
            <T v="small" color="ink2" numberOfLines={1}>
              {several ? `${days.length} أيام` : eventName}
            </T>
            <T v="h2">{money(price)}</T>
          </View>
        ) : null}
        <Button
          label={!last ? 'التالي' : other ? 'إرسال الطلب' : 'تأكيد الحجز المبدئي'}
          icon={last ? undefined : ArrowLeft}
          iconAfter
          full={false}
          style={{ flex: eventId && !other ? undefined : 1, minWidth: 150 }}
          onPress={next}
          loading={create.isPending || ask.isPending}
        />
      </View>
    </>
  );
}

function Title({ text, sub }: { text: string; sub?: string }) {
  return (
    <View style={{ gap: 2 }}>
      <T v="h2">{text}</T>
      {sub ? (
        <T v="small" color="ink2">
          {sub}
        </T>
      ) : null}
    </View>
  );
}

/** One occasion in the list, its price under its name. */
function Pick({ label, on, onPress, says, children }: { label: string; on: boolean; onPress: () => void; says: string; children: ReactNode }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      accessibilityLabel={says}
      style={({ pressed }) => [styles.pick, on ? { borderColor: colors.primary, backgroundColor: colors.primarySoft } : null, { opacity: pressed ? 0.85 : 1 }]}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <T v="bodyM">{label}</T>
        {children}
      </View>
      <View style={[styles.radio, on ? { borderColor: colors.primary } : null]}>{on ? <View style={styles.dot} /> : null}</View>
    </Pressable>
  );
}

function KindCard({ icon: IconCmp, label, on, onPress }: { icon: Icon; label: string; on: boolean; onPress: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="radio"
      accessibilityState={{ selected: on }}
      accessibilityLabel={label}
      style={({ pressed }) => [styles.kind, on ? { borderColor: colors.primary, backgroundColor: colors.primarySoft } : null, { opacity: pressed ? 0.85 : 1 }]}
    >
      <IconCmp size={26} color={on ? colors.primaryText : colors.ink3} weight="bold" />
      <T v="h3" color={on ? 'primaryText' : 'ink'}>
        {label}
      </T>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  summary: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pick: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: 14,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 11, height: 11, borderRadius: 6, backgroundColor: colors.primary },
  kind: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    paddingVertical: space.lg,
    borderRadius: radius.lg,
    borderWidth: 1.5,
    borderColor: colors.line,
    backgroundColor: colors.surface,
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
