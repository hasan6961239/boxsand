import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { DAYS, hoursText, money } from '@/data/format';
import { useOwnerHall } from '@/data/hooks';
import type { BookingMode, HallSettings, OwnedHall } from '@/data/model';
import { NumberField, Stepper } from '@/features/settings/fields';
import { Section, SettingsScreen, useSave } from '@/features/settings/SettingsScreen';
import { TimeField } from '@/features/settings/TimeField';
import { pastMidnight, spanMinutes, spanText, toInt } from '@/features/settings/words';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Plus, Trash } from '@/ui/icons';
import { Chip, Field, Segmented, Toggle } from '@/ui/kit';
import { T } from '@/ui/T';

const MAX_PERIODS = 6;
/** Saturday first, as the Libyan week runs. */
const WEEK = [6, 0, 1, 2, 3, 4, 5];

type PeriodDraft = { key: string; id?: string; name: string; from: number; to: number; price: string; special: string; enabled: boolean };

type Form = {
  mode: BookingMode;
  periods: PeriodDraft[];
  openFrom: number;
  openTo: number;
  hourPrice: string;
  hourSpecial: string;
  minHours: number;
  specialDays: number[];
  hideDays: boolean;
};

const formOf = (hall: OwnedHall): Form => ({
  mode: hall.bookingMode,
  periods: hall.periods.map((p) => ({
    key: p.id,
    id: p.id,
    name: p.name,
    from: p.from,
    to: p.to % 1440,
    price: String(p.price),
    special: p.specialPrice === p.price ? '' : String(p.specialPrice),
    enabled: p.enabled !== false,
  })),
  openFrom: hall.hourly.openFrom,
  openTo: hall.hourly.openTo % 1440,
  hourPrice: hall.hourly.price ? String(hall.hourly.price) : '',
  hourSpecial: hall.hourly.specialPrice && hall.hourly.specialPrice !== hall.hourly.price ? String(hall.hourly.specialPrice) : '',
  minHours: hall.hourly.minHours,
  specialDays: [...hall.specialDays].sort(),
  hideDays: !!hall.options?.hideDays,
});

/**
 * How the hall sells its time, and for how much. Nothing here is fixed by the
 * app: the hall names its own periods, sets their hours and prices, or lets
 * customers pick hours; and it decides which days cost more.
 */
export default function BookingSettings() {
  const { hall } = useOwnerHall();
  if (!hall) return null;
  return <BookingForm key={hall.id} hall={hall} />;
}

function BookingForm({ hall }: { hall: OwnedHall }) {
  const colors = useColors();
  const styles = useStyles();
  const save = useSave(hall.id);
  const [initial] = useState(() => formOf(hall));
  const [f, setF] = useState(initial);
  const [added, setAdded] = useState(0);
  const set = (patch: Partial<Form>) => {
    save.clearError();
    setF((cur) => ({ ...cur, ...patch }));
  };
  const setPeriod = (key: string, patch: Partial<PeriodDraft>) => set({ periods: f.periods.map((p) => (p.key === key ? { ...p, ...patch } : p)) });

  // Absent from an older server, and when the app team does not allow it.
  const canHide = !!hall.allowed?.hideDays;
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);

  const onSave = () => {
    const patch: HallSettings = { bookingMode: f.mode, specialDays: f.specialDays };
    if (canHide) patch.options = { hideDays: f.hideDays };
    if (f.mode === 'periods') {
      if (f.periods.length === 0) return save.refuse('أضيفوا فترة واحدة على الأقل، أو اختاروا الحجز بالساعة.');
      for (const p of f.periods) {
        if (!p.name.trim()) return save.refuse('اكتبوا اسماً لكل فترة.');
        if (toInt(p.price) <= 0) return save.refuse(`حدّدوا سعر فترة «${p.name.trim()}».`);
      }
      if (!f.periods.some((p) => p.enabled)) return save.refuse('كل الفترات متوقفة. شغّلوا فترة واحدة على الأقل.');
      patch.periods = f.periods.map((p) => ({
        id: p.id,
        name: p.name.trim(),
        from: p.from,
        to: p.to,
        price: toInt(p.price),
        specialPrice: toInt(p.special) > 0 ? toInt(p.special) : toInt(p.price),
        enabled: p.enabled,
      }));
    } else {
      if (toInt(f.hourPrice) <= 0) return save.refuse('حدّدوا سعر الساعة.');
      const open = spanMinutes(f.openFrom, f.openTo);
      if (open < f.minHours * 60) return save.refuse(`ساعات الحجز (${spanText(open)}) أقصر من أقل مدة للحجز (${hoursText(f.minHours)}).`);
      patch.hourly = {
        openFrom: f.openFrom,
        openTo: f.openTo,
        price: toInt(f.hourPrice),
        specialPrice: toInt(f.hourSpecial) > 0 ? toInt(f.hourSpecial) : toInt(f.hourPrice),
        minHours: f.minHours,
      };
    }
    void save.submit(patch);
  };

  const addPeriod = () => {
    setAdded((n) => n + 1);
    set({ periods: [...f.periods, { key: `new-${added}`, name: '', from: 1080, to: 0, price: '', special: '', enabled: true }] });
  };

  return (
    <SettingsScreen title="أوقات الحجز والأسعار" dirty={dirty} save={save} onSave={onSave}>
      <Section title="طريقة الحجز" text="التغيير لا يمسّ الحجوزات الموجودة: كل حجز يحتفظ بوقته وسعره.">
        <Segmented
          value={f.mode}
          onChange={(mode) => set({ mode })}
          options={[
            { value: 'periods', label: 'فترات جاهزة' },
            { value: 'hourly', label: 'بالساعة' },
          ]}
        />
        <T v="small" color="ink2">
          {f.mode === 'periods'
            ? 'تحدّدون أنتم الفترات (مثل «نهاري» و«سهرة») بأسمائها وساعاتها وأسعارها، والزبون يختار واحدة منها.'
            : 'الزبون يختار ساعة البداية وعدد الساعات داخل ساعات الحجز التي تحدّدونها، ويُحسب السعر بالساعة.'}
        </T>
      </Section>

      {f.mode === 'periods' ? (
        <Section
          title="الفترات"
          text="اسم الفترة يظهر للزبائن كما تكتبونه، ولا تُقبل فيه أرقام هواتف. كل فترة حجز مستقل: الصباحية لزبون والمسائية لآخر. أوقفوا فترة لا تريدونها الآن بدل حذفها، فتبقى بأسعارها."
        >
          {f.periods.map((p, i) => {
            const length = spanMinutes(p.from, p.to);
            return (
              <View key={p.key} style={styles.card}>
                <View style={styles.cardHead}>
                  <T v="h3">الفترة {i + 1}</T>
                  <Pressable
                    onPress={() => set({ periods: f.periods.filter((x) => x.key !== p.key) })}
                    hitSlop={10}
                    accessibilityRole="button"
                    accessibilityLabel={`حذف الفترة ${i + 1}`}
                    style={styles.remove}
                  >
                    <Trash size={17} color={colors.red} weight="bold" />
                    <T v="caption" color="red">
                      حذف
                    </T>
                  </Pressable>
                </View>
                <View style={styles.switchRow}>
                  <View style={{ flex: 1 }}>
                    <T v="bodyM">{p.enabled ? 'متاحة للحجز' : 'متوقفة'}</T>
                    <T v="small" color="ink2">
                      {p.enabled ? 'تظهر للزبائن ويمكنهم حجزها.' : 'لا تظهر للزبائن. تستطيعون أنتم تسجيل حجز فيها يدوياً.'}
                    </T>
                  </View>
                  <Toggle value={p.enabled} onChange={(enabled) => setPeriod(p.key, { enabled })} label={`الفترة ${i + 1} متاحة للحجز`} />
                </View>
                <Field label="اسم الفترة" value={p.name} onChangeText={(name) => setPeriod(p.key, { name })} placeholder="صباحية، مسائية، يوم كامل…" maxLength={30} />
                <View style={styles.pair}>
                  <View style={{ flex: 1 }}>
                    <TimeField label="تبدأ" value={p.from} onChange={(from) => setPeriod(p.key, { from })} step={30} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <TimeField
                      label="تنتهي"
                      value={p.to}
                      onChange={(to) => setPeriod(p.key, { to })}
                      step={30}
                      note="إن كانت ساعة النهاية قبل ساعة البداية فالفترة تمتد إلى ما بعد منتصف الليل."
                    />
                  </View>
                </View>
                <T v="small" color="ink2">
                  المدة {spanText(length)}
                  {pastMidnight(p.from, p.to) ? ' · تنتهي بعد منتصف الليل' : ''}
                </T>
                <View style={styles.pair}>
                  <View style={{ flex: 1 }}>
                    <NumberField label="السعر (د.ل)" value={p.price} onChange={(price) => setPeriod(p.key, { price })} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <NumberField label="سعر الأيام الخاصة" value={p.special} onChange={(special) => setPeriod(p.key, { special })} placeholder="نفس السعر" />
                  </View>
                </View>
              </View>
            );
          })}
          {f.periods.length < MAX_PERIODS ? (
            <Button label="إضافة فترة" variant="soft" icon={Plus} onPress={addPeriod} />
          ) : (
            <T v="small" color="ink2">
              أقصى عدد للفترات {MAX_PERIODS}.
            </T>
          )}
        </Section>
      ) : (
        <Section title="الحجز بالساعة" text="ساعات كاملة فقط. ساعة الإغلاق يمكن أن تكون بعد منتصف الليل.">
          <View style={styles.pair}>
            <View style={{ flex: 1 }}>
              <TimeField label="أول ساعة للحجز" value={f.openFrom} onChange={(openFrom) => set({ openFrom })} />
            </View>
            <View style={{ flex: 1 }}>
              <TimeField label="آخر موعد لانتهاء الحجز" value={f.openTo} onChange={(openTo) => set({ openTo })} />
            </View>
          </View>
          <T v="small" color="ink2">
            ساعات الحجز {spanText(spanMinutes(f.openFrom, f.openTo))}
            {pastMidnight(f.openFrom, f.openTo) ? ' · تمتد بعد منتصف الليل' : ''}
          </T>
          <View style={styles.pair}>
            <View style={{ flex: 1 }}>
              <NumberField label="سعر الساعة (د.ل)" value={f.hourPrice} onChange={(hourPrice) => set({ hourPrice })} />
            </View>
            <View style={{ flex: 1 }}>
              <NumberField label="سعر الساعة في الأيام الخاصة" value={f.hourSpecial} onChange={(hourSpecial) => set({ hourSpecial })} placeholder="نفس السعر" />
            </View>
          </View>
          <Stepper label="أقل مدة للحجز" value={f.minHours} text={hoursText(f.minHours)} min={1} max={12} onChange={(minHours) => set({ minHours })} />
          {toInt(f.hourPrice) > 0 ? (
            <T v="small" color="ink2">
              أقل حجز يكلّف {money(toInt(f.hourPrice) * f.minHours)}.
            </T>
          ) : null}
        </Section>
      )}

      <Section title="الأيام الخاصة" text="الأيام التي يُطبَّق فيها السعر الخاص. اتركوها فارغة إن كان السعر واحداً كل الأيام.">
        <View style={styles.days}>
          {WEEK.map((d) => {
            const on = f.specialDays.includes(d);
            return (
              <Chip
                key={d}
                label={DAYS[d]}
                selected={on}
                onPress={() => set({ specialDays: (on ? f.specialDays.filter((x) => x !== d) : [...f.specialDays, d]).sort() })}
              />
            );
          })}
        </View>
      </Section>

      {canHide ? (
        <Section title="ما يراه الزبون في التقويم">
          <View style={styles.card}>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <T v="bodyM">إخفاء الأيام المحجوزة</T>
                <T v="small" color="ink2">
                  {f.hideDays
                    ? 'لا يعرف الزبون أي الأيام محجوز. يختار يومه ويرسل الحجز، وإن كان محجوزاً يُطلب منه يوم آخر.'
                    : 'يرى الزبون الأيام المتاحة والمحجوزة في صفحة صالتكم.'}
                </T>
              </View>
              <Toggle value={f.hideDays} onChange={(hideDays) => set({ hideDays })} label="إخفاء الأيام المحجوزة" />
            </View>
          </View>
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
  cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  remove: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
  pair: { flexDirection: 'row', gap: space.md },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
}));
