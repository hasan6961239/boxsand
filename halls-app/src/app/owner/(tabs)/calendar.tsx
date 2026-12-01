import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/data/api';
import { isWeekend, todayISO } from '@/data/dates';
import { fmtDate, isLibyanMobile, money, relDay } from '@/data/format';
import { useAct, useHall, useHallBookings, useMonthAvailability, useSession } from '@/data/hooks';
import type { DayAvailability, Hall, ISO, Slot } from '@/data/types';
import { slotText } from '@/features/booking';
import { CalendarLegend, MonthCalendar } from '@/features/MonthCalendar';
import { OwnerBookingRow } from '@/features/owner';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Info, Phone, Prohibit, User } from '@/ui/icons';
import { Field, Note, Segmented } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

export default function OwnerCalendar() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const hallId = user?.hallIds[0];
  const hall = useHall(hallId);
  const bookings = useHallBookings(hallId);
  const { toast } = useOverlays();
  const block = useAct(api.setBlock);

  const [month, setMonth] = useState<ISO>(todayISO());
  const [date, setDate] = useState<ISO>(todayISO());
  const [manual, setManual] = useState<Slot | null>(null);

  const avail = useMonthAvailability(hallId, month);
  const days = useMemo(() => {
    const map: Record<ISO, DayAvailability> = {};
    for (const d of avail.data ?? []) map[d.date] = d;
    return map;
  }, [avail.data]);
  const flagged = useMemo(() => new Set((bookings.data ?? []).filter((b) => b.status === 'review').map((b) => b.date)), [bookings.data]);

  if (!hall.data || !hallId) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  const h = hall.data;
  const day = days[date];
  const past = date < todayISO();
  const live = (bookings.data ?? []).filter(
    (b) => b.date === date && (b.status === 'tentative' || b.status === 'review' || b.status === 'confirmed'),
  );

  const toggleBlock = async (slotId: string, blocked: boolean) => {
    try {
      await block.mutateAsync([hallId, date, slotId, blocked, blocked ? 'مغلق من الإدارة' : undefined]);
      toast(blocked ? 'أُغلقت الفترة أمام الحجز' : 'فُتحت الفترة للحجز');
    } catch (e) {
      toast(e instanceof Error ? e.message : 'تعذّر التعديل');
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + space.md, padding: space.xl, paddingBottom: space.xxxl }} showsVerticalScrollIndicator={false}>
        <T v="h1" style={{ marginBottom: space.lg }}>
          التقويم
        </T>
        <MonthCalendar month={month} onMonth={setMonth} days={days} selected={date} onSelect={setDate} mode="owner" flagged={flagged} allowPast />
        <CalendarLegend mode="owner" />

        <View style={{ marginTop: space.xl, gap: space.md }}>
          <View>
            <T v="h2">{fmtDate(date)}</T>
            <T v="small" color="ink2">
              {relDay(date)} · {isWeekend(date) ? 'سعر نهاية الأسبوع' : 'سعر وسط الأسبوع'}
            </T>
          </View>

          {h.slots.map((s) => {
            const state = day?.slots[s.id] ?? 'free';
            const booking = live.find((b) => b.slotId === s.id);
            const price = isWeekend(date) ? s.weekendPrice : s.price;
            return (
              <View key={s.id} style={{ gap: space.sm }}>
                <View style={styles.slotHead}>
                  <T v="bodyM">{slotText(s)}</T>
                  <T v="smallM" color="ink2">
                    {money(price)}
                  </T>
                </View>
                {booking ? (
                  <OwnerBookingRow booking={booking} hall={h} compact />
                ) : state === 'blocked' ? (
                  <View style={styles.blocked}>
                    <Prohibit size={20} color={colors.ink2} weight="bold" />
                    <T v="bodyM" color="ink2" style={{ flex: 1 }}>
                      مغلقة أمام الحجز
                    </T>
                    {past ? null : <Button label="فتح" variant="outline" size="sm" full={false} onPress={() => toggleBlock(s.id, false)} />}
                  </View>
                ) : past ? (
                  <T v="small" color="ink3">
                    لم تُحجز
                  </T>
                ) : (
                  <View style={{ flexDirection: 'row', gap: space.sm }}>
                    <Button label="حجز يدوي" size="md" style={{ flex: 1 }} onPress={() => setManual(s)} />
                    <Button label="إغلاق" variant="outline" size="md" icon={Prohibit} full={false} onPress={() => toggleBlock(s.id, true)} />
                  </View>
                )}
              </View>
            );
          })}
        </View>
      </ScrollView>

      {manual ? <ManualBookingSheet hall={h} date={date} slot={manual} onClose={() => setManual(null)} /> : null}
    </View>
  );
}

/** For customers who booked by phone or in person, so the calendar stays the single source of truth. */
function ManualBookingSheet({ hall, date, slot, onClose }: { hall: Hall; date: ISO; slot: Slot; onClose: () => void }) {
  const styles = useStyles();
  const create = useAct(api.createManualBooking);
  const { toast } = useOverlays();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [status, setStatus] = useState<'confirmed' | 'tentative'>('confirmed');
  const [notes, setNotes] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameErr = name.trim().length < 3 ? 'اكتب اسم الزبون.' : undefined;
  const phoneErr = !isLibyanMobile(phone) ? 'اكتب رقم هاتف ليبي صحيح.' : undefined;

  const submit = async () => {
    setTouched(true);
    setError(null);
    if (nameErr || phoneErr) return;
    try {
      await create.mutateAsync([hall.id, { date, slotId: slot.id, customerName: name, customerPhone: phone, status, notes }]);
      toast('أُضيف الحجز إلى التقويم');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر إضافة الحجز.');
    }
  };

  return (
    <Sheet
      visible
      onClose={onClose}
      title="حجز يدوي"
      footer={<Button label="إضافة إلى التقويم" onPress={submit} loading={create.isPending} />}
    >
      <View style={{ gap: space.lg, paddingBottom: space.sm }}>
        <View style={styles.sheetSummary}>
          <T v="bodyM">{fmtDate(date)}</T>
          <T v="small" color="ink2">
            {slotText(slot)}
          </T>
        </View>
        <Field label="اسم الزبون" icon={User} value={name} onChangeText={setName} error={touched ? nameErr : undefined} />
        <Field
          label="رقم الهاتف"
          icon={Phone}
          value={phone}
          onChangeText={setPhone}
          placeholder="0912345678"
          keyboardType="phone-pad"
          maxLength={14}
          error={touched ? phoneErr : undefined}
        />
        <View style={{ gap: 6 }}>
          <T v="smallM" color="ink2">
            حالة الحجز
          </T>
          <Segmented
            value={status}
            onChange={setStatus}
            options={[
              { value: 'confirmed', label: 'مؤكد (دفع العربون)' },
              { value: 'tentative', label: 'مبدئي' },
            ]}
          />
        </View>
        <Field label="ملاحظات (اختياري)" value={notes} onChangeText={setNotes} multiline maxLength={300} />
        {error ? <Note text={error} tone="red" icon={Info} /> : null}
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((colors) => ({
  slotHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  blocked: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.sand,
    borderRadius: radius.lg,
    padding: space.md,
  },
  sheetSummary: { backgroundColor: colors.sand, borderRadius: radius.md, padding: space.md },
}));
