import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/data/api';
import { EVENT_TYPES, fmtDateLong, hoursText, isLibyanMobile, money } from '@/data/format';
import { useAct } from '@/data/hooks';
import { messageOf, type DayAvailability, type ISO, type OwnedHall, type SlotChoice } from '@/data/model';
import { quoteOf } from '@/data/slots';
import { SlotPicker } from '@/features/SlotPicker';
import { useOverlays } from '@/state/overlays';
import { space } from '@/theme';
import { Button } from '@/ui/Button';
import { Info, Phone, User } from '@/ui/icons';
import { Chip, Field, Note, Row, Segmented } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';
import { useSheetTarget } from './useSheetTarget';

export type ManualTarget = { date: ISO; choice: SlotChoice | null };

type Props = {
  hall: OwnedHall;
  /** What the sheet opens on; null keeps it closed. */
  target: ManualTarget | null;
  /** The calendar's availability, so taken time cannot be picked. */
  days: Record<ISO, DayAvailability> | undefined;
  onClose: () => void;
};

/**
 * A booking the hall took itself, by phone or at the door, typed in so the
 * calendar stays the one place that knows what is taken.
 */
export function ManualBookingSheet({ hall, target, days, onClose }: Props) {
  const s = useSheetTarget(target);
  return s.shown ? <ManualForm key={s.round} hall={hall} target={s.shown} day={days?.[s.shown.date]} visible={s.open} onClose={onClose} /> : null;
}

function ManualForm({ hall, target, day, visible, onClose }: Omit<Props, 'target' | 'days'> & { target: ManualTarget; day: DayAvailability | undefined; visible: boolean }) {
  const { toast } = useOverlays();
  const create = useAct(api.createManualBooking);
  const [choice, setChoice] = useState<SlotChoice | null>(target.choice);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [status, setStatus] = useState<'confirmed' | 'tentative'>('confirmed');
  const [notes, setNotes] = useState('');
  // With occasion prices the hall picks one of its occasions, so the booking costs what that occasion costs.
  const types = hall.features?.eventPricing ? (hall.eventTypes ?? []) : [];
  const [eventId, setEventId] = useState<string | null>(null);
  const [eventName, setEventName] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameErr = name.trim().length < 3 ? 'اكتب اسم الزبون.' : undefined;
  const phoneErr = !isLibyanMobile(phone) ? 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.' : undefined;
  const hourly = hall.bookingMode === 'hourly';

  const submit = async () => {
    setTouched(true);
    setError(null);
    if (!choice || nameErr || phoneErr) return;
    try {
      await create.mutateAsync([
        hall.id,
        {
          date: target.date,
          ...choice,
          eventTypeId: eventId ?? undefined,
          eventType: eventId ? undefined : (eventName ?? undefined),
          customerName: name.trim(),
          customerPhone: phone.trim(),
          status,
          notes: notes.trim() || undefined,
        },
      ]);
      toast(status === 'confirmed' ? 'أُضيف الحجز مؤكداً' : 'أُضيف الحجز مبدئياً');
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="إضافة حجز"
      footer={<Button label="إضافة الحجز" onPress={submit} loading={create.isPending} />}
    >
      <View style={{ gap: space.lg, paddingBottom: space.sm }}>
        <T v="small" color="ink2">
          لزبون حجز بالهاتف أو حضر إلى الصالة. يُحجب الموعد عن الزبائن في التطبيق فور إضافته.
        </T>

        <View style={{ gap: space.sm }}>
          <T v="h3">{fmtDateLong(target.date)}</T>
          <SlotPicker hall={hall} date={target.date} day={day} value={choice} onChange={setChoice} />
          {touched && !choice ? (
            <T v="caption" color="red">
              {hourly ? 'اختر ساعة البداية.' : 'اختر الفترة.'}
            </T>
          ) : null}
        </View>

        <View style={{ gap: 6 }}>
          <T v="smallM" color="ink2">
            المناسبة{types.length ? '' : ' (اختياري)'}
          </T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {types.length
              ? types.map((t) => <Chip key={t.id} label={t.name} selected={eventId === t.id} onPress={() => setEventId(eventId === t.id ? null : t.id)} />)
              : EVENT_TYPES.map((n) => <Chip key={n} label={n} selected={eventName === n} onPress={() => setEventName(eventName === n ? null : n)} />)}
          </View>
        </View>

        {choice
          ? (() => {
              const q = quoteOf(hall, target.date, choice, eventId);
              return (
                <View style={{ gap: 4 }}>
                  <Row label="الإيجار" value={money(q.price)} strong />
                  {q.offer ? <Row label={`قبل «${q.offer.title}»`} value={money(q.list)} /> : null}
                  {types.length && !eventId ? (
                    <T v="caption" color="ink3">
                      اختر المناسبة ليُحسب سعرها؛ بدونها يُحسب سعر {hourly ? 'الساعة' : 'الفترة'} العادي.
                    </T>
                  ) : null}
                </View>
              );
            })()
          : null}

        <Field label="اسم الزبون" icon={User} value={name} onChangeText={setName} maxLength={80} error={touched ? nameErr : undefined} />
        <Field
          label="رقم هاتف الزبون"
          icon={Phone}
          value={phone}
          onChangeText={setPhone}
          placeholder="0912345678"
          keyboardType="phone-pad"
          maxLength={16}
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
              { value: 'confirmed', label: 'مؤكد' },
              { value: 'tentative', label: 'مبدئي' },
            ]}
          />
          <T v="caption" color="ink3">
            {status === 'confirmed'
              ? 'استلمتَ العربون من الزبون، والموعد محجوز له نهائياً.'
              : `لم يدفع الزبون العربون بعد. يبقى الموعد محجوزاً له ${hoursText(hall.holdHours)}، ثم يُلغى الحجز تلقائياً إن لم تؤكده.`}
          </T>
        </View>

        <Field label="ملاحظات (اختياري)" value={notes} onChangeText={setNotes} multiline maxLength={300} />
        {error ? <Note text={error} tone="red" icon={Info} /> : null}
      </View>
    </Sheet>
  );
}
