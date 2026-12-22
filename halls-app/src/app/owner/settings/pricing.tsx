import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { todayISO, addDays } from '@/data/dates';
import { DAYS, money } from '@/data/format';
import { useOwnerHall } from '@/data/hooks';
import type { HallFeatures, HallSettings, ISO, Offer, OwnedHall } from '@/data/model';
import { offerValue, OTHER_EVENT } from '@/data/offers';
import { DateField } from '@/features/settings/DateField';
import { NumberField } from '@/features/settings/fields';
import { Section, SettingsScreen, useSave } from '@/features/settings/SettingsScreen';
import { toInt } from '@/features/settings/words';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Plus, Trash } from '@/ui/icons';
import { Chip, Field, Note, Segmented, Toggle } from '@/ui/kit';
import { T } from '@/ui/T';

/** What a hall starts from when it first prices occasions separately (the server starts from the same). */
const USUAL_EVENTS = ['عرس', 'خطوبة', 'حنّة', 'فاتحة', 'تخرّج', 'عقيقة', 'مناسبة أخرى'];
const MAX_EVENTS = 12;
const MAX_OFFERS = 20;
/** Saturday first, as the Libyan week runs. */
const WEEK = [6, 0, 1, 2, 3, 4, 5];

type PriceDraft = { price: string; special: string };
type EventDraft = { key: string; id?: string; name: string; deposit: string; prices: Record<string, PriceDraft> };
type OfferDraft = {
  key: string;
  id?: string;
  title: string;
  kind: Offer['kind'];
  value: string;
  from: ISO;
  to: ISO;
  weekdays: number[];
  periodId: string | null;
  eventTypeId: string | null;
  active: boolean;
};
type Form = { options: HallFeatures; events: EventDraft[]; offers: OfferDraft[] };

/** The slots an occasion is priced in: each period, or the hour (''). */
const slotsOf = (hall: OwnedHall) =>
  hall.bookingMode === 'hourly' ? [{ id: '', name: 'سعر الساعة', base: hall.hourly.price }] : hall.periods.map((p) => ({ id: p.id, name: p.name, base: p.price }));

function formOf(hall: OwnedHall): Form {
  const opts = hall.options ?? { eventPricing: false, offers: false, multiDay: false };
  const saved = hall.eventTypesAll ?? [];
  return {
    options: { eventPricing: !!opts.eventPricing, offers: !!opts.offers, multiDay: !!opts.multiDay },
    events: (saved.length ? saved : USUAL_EVENTS.map((name) => ({ id: undefined, name, deposit: null, prices: [] }))).map((t, i) => ({
      key: t.id ?? `usual-${i}`,
      id: t.id,
      name: t.name,
      deposit: t.deposit ? String(t.deposit) : '',
      prices: Object.fromEntries(
        t.prices.map((p) => [p.periodId ?? '', { price: String(p.price), special: p.specialPrice === p.price ? '' : String(p.specialPrice) }]),
      ),
    })),
    offers: (hall.offersAll ?? []).map((o) => ({
      key: o.id,
      id: o.id,
      title: o.title,
      kind: o.kind,
      value: String(o.value),
      from: o.from,
      to: o.to,
      weekdays: o.weekdays ?? [],
      periodId: o.periodId,
      eventTypeId: o.eventTypeId,
      active: o.active,
    })),
  };
}

/**
 * Prices that change with the occasion, offers on chosen dates, and bookings
 * of several days: each one the hall turns on for itself, within what the
 * app team allows it.
 */
export default function PricingSettings() {
  const { hall } = useOwnerHall();
  if (!hall) return null;
  return <PricingForm key={hall.id} hall={hall} />;
}

function PricingForm({ hall }: { hall: OwnedHall }) {
  const colors = useColors();
  const styles = useStyles();
  const save = useSave(hall.id);
  const [initial] = useState(() => formOf(hall));
  const [f, setF] = useState(initial);
  const [added, setAdded] = useState(0);
  const allowed = hall.allowed ?? { eventPricing: true, offers: true, multiDay: true, erp: true };
  const slots = slotsOf(hall);
  const hourly = hall.bookingMode === 'hourly';
  // Offers can name only occasions the server already knows and the form still keeps.
  const kept = new Set(f.events.map((e) => e.id));
  const savedEvents = (hall.eventTypesAll ?? []).filter((t) => kept.has(t.id)).map((t) => ({ id: t.id, name: t.name }));

  const set = (patch: Partial<Form>) => {
    save.clearError();
    setF((cur) => ({ ...cur, ...patch }));
  };
  const setOption = (k: keyof HallFeatures, v: boolean) => set({ options: { ...f.options, [k]: v } });
  const setEvent = (key: string, patch: Partial<EventDraft>) => set({ events: f.events.map((e) => (e.key === key ? { ...e, ...patch } : e)) });
  const setPrice = (e: EventDraft, slot: string, patch: Partial<PriceDraft>) =>
    setEvent(e.key, { prices: { ...e.prices, [slot]: { ...(e.prices[slot] ?? { price: '', special: '' }), ...patch } } });
  const setOffer = (key: string, patch: Partial<OfferDraft>) => set({ offers: f.offers.map((o) => (o.key === key ? { ...o, ...patch } : o)) });

  const dirty = JSON.stringify(f) !== JSON.stringify(initial);

  const onSave = () => {
    const patch: HallSettings = {
      options: {
        eventPricing: allowed.eventPricing && f.options.eventPricing,
        offers: allowed.offers && f.options.offers,
        multiDay: allowed.multiDay && f.options.multiDay,
      },
    };
    if (f.options.eventPricing && allowed.eventPricing) {
      const names = new Set<string>();
      for (const e of f.events) {
        const name = e.name.trim();
        if (name.length < 2) return save.refuse('اكتبوا اسماً لكل مناسبة.');
        if (names.has(name)) return save.refuse(`المناسبة «${name}» مكتوبة مرتين.`);
        names.add(name);
      }
      patch.eventTypes = f.events.map((e) => ({
        id: e.id,
        name: e.name.trim(),
        // Left out where the app team does not allow it, so what was set stays as it is.
        deposit: hall.allowed?.eventDeposit ? toInt(e.deposit) || null : undefined,
        prices: slots
          .filter((s) => toInt(e.prices[s.id]?.price ?? '') > 0)
          .map((s) => ({
            periodId: s.id || null,
            price: toInt(e.prices[s.id].price),
            specialPrice: toInt(e.prices[s.id].special) > 0 ? toInt(e.prices[s.id].special) : toInt(e.prices[s.id].price),
          })),
      }));
    }
    if (f.options.offers && allowed.offers) {
      for (const o of f.offers) {
        const title = o.title.trim() || 'العرض';
        if (o.title.trim().length < 2) return save.refuse('اكتبوا عنواناً لكل عرض، مثل «عرض الصيف».');
        if (o.kind === 'percent' && (toInt(o.value) < 1 || toInt(o.value) > 90)) return save.refuse(`نسبة الخصم في «${title}» بين 1 و90.`);
        if (o.kind !== 'percent' && o.value.trim() === '') return save.refuse(`حدّدوا قيمة العرض «${title}».`);
        if (o.to < o.from) return save.refuse(`تاريخ نهاية العرض «${title}» قبل بدايته.`);
      }
      patch.offers = f.offers.map((o) => ({
        id: o.id,
        title: o.title.trim(),
        kind: o.kind,
        value: toInt(o.value),
        from: o.from,
        to: o.to,
        weekdays: o.weekdays.length ? o.weekdays : null,
        periodId: o.periodId,
        // An occasion deleted on this form takes the offer to every occasion.
        eventTypeId: o.eventTypeId && kept.has(o.eventTypeId) ? o.eventTypeId : null,
        active: o.active,
      }));
    }
    void save.submit(patch);
  };

  const addEvent = () => {
    setAdded((n) => n + 1);
    set({ events: [...f.events, { key: `new-${added}`, name: '', deposit: '', prices: {} }] });
  };
  const addOffer = () => {
    setAdded((n) => n + 1);
    const from = todayISO();
    set({
      offers: [
        ...f.offers,
        { key: `offer-${added}`, title: '', kind: 'percent', value: '', from, to: addDays(from, 30), weekdays: [], periodId: null, eventTypeId: null, active: true },
      ],
    });
  };

  const option = (k: keyof HallFeatures, title: string, on: string, off: string) => (
    <View style={styles.switchRow}>
      <View style={{ flex: 1 }}>
        <T v="bodyM" color={allowed[k] ? 'ink' : 'ink3'}>
          {title}
        </T>
        <T v="small" color="ink2">
          {!allowed[k] ? 'غير متاحة لصالتكم حالياً. تواصلوا مع إدارة التطبيق.' : f.options[k] ? on : off}
        </T>
      </View>
      {allowed[k] ? <Toggle value={!!f.options[k]} onChange={(v) => setOption(k, v)} label={title} /> : null}
    </View>
  );

  return (
    <SettingsScreen title="المناسبات والعروض" dirty={dirty} save={save} onSave={onSave}>
      <Section title="الخيارات" text="شغّلوا ما يناسب صالتكم. إيقاف أي خيار لا يمسّ الحجوزات الموجودة.">
        <View style={styles.card}>
          {option('eventPricing', 'سعر لكل نوع مناسبة', 'العرس بسعر، والخطوبة بسعر، والتخرّج بسعر…', 'سعر واحد لكل المناسبات (سعر الفترة).')}
          {option('offers', 'العروض والتخفيضات', 'أسعار مخفّضة في أيام تحدّدونها، تظهر للزبائن.', 'لا عروض.')}
          {option('multiDay', 'الحجز لأكثر من يوم', 'يحجز الزبون حتى 7 أيام في طلب واحد (مثل الحنّة ثم العرس) بإيصال واحد، والعربون عن كل يوم.', 'كل حجز يوم واحد.')}
        </View>
      </Section>

      {f.options.eventPricing && allowed.eventPricing ? (
        <Section
          title="أسعار المناسبات"
          text={`اتركوا السعر فارغاً لتُحجز المناسبة بسعر ${hourly ? 'الساعة' : 'الفترة'} العادي. «الأيام الخاصة» فارغاً يعني نفس السعر${hall.allowed?.eventDeposit ? '، والعربون فارغاً يعني عربون الصالة العام' : ''}.`}
        >
          {f.events.map((e, i) => (
            <View key={e.key} style={styles.card}>
              <View style={styles.cardHead}>
                <T v="h3">المناسبة {i + 1}</T>
                <Pressable
                  onPress={() => set({ events: f.events.filter((x) => x.key !== e.key) })}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={`حذف المناسبة ${e.name || i + 1}`}
                  style={styles.remove}
                >
                  <Trash size={17} color={colors.red} weight="bold" />
                  <T v="caption" color="red">
                    حذف
                  </T>
                </Pressable>
              </View>
              <Field label="اسم المناسبة" value={e.name} onChangeText={(name) => setEvent(e.key, { name })} placeholder="عرس، خطوبة، تخرّج…" maxLength={30} />
              {hall.askPrice && e.name.trim() === OTHER_EVENT ? (
                <T v="small" color="ink2">
                  لا تحتاج سعراً: يكتب الزبون مناسبته، ويصلكم طلب لتحدّدوا سعرها.
                </T>
              ) : null}
              {slots.map((s) => (
                <View key={s.id || 'hour'} style={{ gap: 6 }}>
                  {slots.length > 1 || !hourly ? (
                    <T v="smallM" color="ink2">
                      {hourly ? s.name : `فترة ${s.name}`} · العادي {money(s.base)}
                    </T>
                  ) : null}
                  <View style={styles.pair}>
                    <View style={{ flex: 1 }}>
                      <NumberField
                        label={hourly ? 'سعر الساعة' : 'السعر'}
                        value={e.prices[s.id]?.price ?? ''}
                        onChange={(price) => setPrice(e, s.id, { price })}
                        placeholder={String(s.base)}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <NumberField
                        label="الأيام الخاصة"
                        value={e.prices[s.id]?.special ?? ''}
                        onChange={(special) => setPrice(e, s.id, { special })}
                        placeholder="نفس السعر"
                      />
                    </View>
                  </View>
                </View>
              ))}
              {hall.allowed?.eventDeposit && !(hall.askPrice && e.name.trim() === OTHER_EVENT) ? (
                <NumberField
                  label={hall.openDeposit ? 'أقل عربون (د.ل)' : 'العربون (د.ل)'}
                  value={e.deposit}
                  onChange={(deposit) => setEvent(e.key, { deposit })}
                  placeholder={hall.deposit ? `عربون الصالة: ${money(hall.deposit)}` : 'عربون الصالة'}
                />
              ) : null}
            </View>
          ))}
          {f.events.length < MAX_EVENTS ? <Button label="إضافة مناسبة" variant="soft" icon={Plus} onPress={addEvent} /> : null}
        </Section>
      ) : null}

      {f.options.offers && allowed.offers ? (
        <Section title="العروض" text="مثال: من 5000 إلى 3000 في أيام محددة. يظهر العرض للزبائن ويُحسب تلقائياً عند الحجز.">
          {f.offers.length === 0 ? <Note text="لا عروض بعد. أضيفوا عرضاً بتاريخه وقيمته." /> : null}
          {f.offers.map((o, i) => (
            <View key={o.key} style={styles.card}>
              <View style={styles.cardHead}>
                <T v="h3" style={{ flex: 1 }} numberOfLines={1}>
                  {o.title.trim() || `العرض ${i + 1}`}
                </T>
                <Toggle value={o.active} onChange={(active) => setOffer(o.key, { active })} label={`العرض ${i + 1} يعمل`} />
                <Pressable
                  onPress={() => set({ offers: f.offers.filter((x) => x.key !== o.key) })}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={`حذف العرض ${i + 1}`}
                  style={styles.remove}
                >
                  <Trash size={17} color={colors.red} weight="bold" />
                </Pressable>
              </View>
              {!o.active ? <Note text="العرض متوقف: محفوظ، لكنه لا يظهر ولا يُحسب." /> : null}
              <Field label="عنوان العرض" value={o.title} onChangeText={(title) => setOffer(o.key, { title })} placeholder="عرض الصيف" maxLength={40} />
              <Segmented
                value={o.kind}
                onChange={(kind) => setOffer(o.key, { kind })}
                options={[
                  { value: 'percent', label: 'نسبة خصم' },
                  { value: 'amount', label: 'مبلغ خصم' },
                  { value: 'price', label: 'سعر جديد' },
                ]}
              />
              <NumberField
                label={o.kind === 'percent' ? 'نسبة الخصم ٪' : o.kind === 'amount' ? 'قيمة الخصم (د.ل)' : hourly ? 'سعر الساعة في العرض (د.ل)' : 'السعر في العرض (د.ل)'}
                value={o.value}
                onChange={(value) => setOffer(o.key, { value })}
                maxLength={o.kind === 'percent' ? 2 : 8}
              />
              {o.value ? (
                <T v="small" color="green">
                  {offerValue({ kind: o.kind, value: toInt(o.value) }, hourly && o.kind === 'price')}
                </T>
              ) : null}
              <View style={styles.pair}>
                <View style={{ flex: 1 }}>
                  <DateField label="من يوم" value={o.from} onChange={(from) => setOffer(o.key, { from, to: o.to < from ? from : o.to })} />
                </View>
                <View style={{ flex: 1 }}>
                  <DateField label="إلى يوم" value={o.to} onChange={(to) => setOffer(o.key, { to })} error={o.to < o.from} />
                </View>
              </View>
              <View style={{ gap: 6 }}>
                <T v="smallM" color="ink2">
                  أيام الأسبوع (فارغة = كل الأيام)
                </T>
                <View style={styles.wrap}>
                  {WEEK.map((d) => {
                    const on = o.weekdays.includes(d);
                    return (
                      <Chip
                        key={d}
                        label={DAYS[d]}
                        selected={on}
                        onPress={() => setOffer(o.key, { weekdays: (on ? o.weekdays.filter((x) => x !== d) : [...o.weekdays, d]).sort() })}
                      />
                    );
                  })}
                </View>
              </View>
              {!hourly && hall.periods.length > 1 ? (
                <View style={{ gap: 6 }}>
                  <T v="smallM" color="ink2">
                    الفترة
                  </T>
                  <View style={styles.wrap}>
                    <Chip label="كل الفترات" selected={!o.periodId} onPress={() => setOffer(o.key, { periodId: null })} />
                    {hall.periods.map((p) => (
                      <Chip key={p.id} label={p.name} selected={o.periodId === p.id} onPress={() => setOffer(o.key, { periodId: p.id })} />
                    ))}
                  </View>
                </View>
              ) : null}
              {f.options.eventPricing && savedEvents.length ? (
                <View style={{ gap: 6 }}>
                  <T v="smallM" color="ink2">
                    المناسبة
                  </T>
                  <View style={styles.wrap}>
                    <Chip label="كل المناسبات" selected={!o.eventTypeId} onPress={() => setOffer(o.key, { eventTypeId: null })} />
                    {savedEvents.map((t) => (
                      <Chip key={t.id} label={t.name} selected={o.eventTypeId === t.id} onPress={() => setOffer(o.key, { eventTypeId: t.id })} />
                    ))}
                  </View>
                </View>
              ) : null}
            </View>
          ))}
          {f.offers.length < MAX_OFFERS ? <Button label="إضافة عرض" variant="soft" icon={Plus} onPress={addOffer} /> : null}
        </Section>
      ) : null}
    </SettingsScreen>
  );
}

const useStyles = makeStyles((colors) => ({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.lg,
    gap: space.md,
  },
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.md },
  remove: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
  pair: { flexDirection: 'row', gap: space.md },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
}));
