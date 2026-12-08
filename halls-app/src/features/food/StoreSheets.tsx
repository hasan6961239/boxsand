import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/data/api';
import { addDays, todayISO } from '@/data/dates';
import { fmtDate } from '@/data/format';
import { useAct } from '@/data/hooks';
import { messageOf, type BookingFood, type ISO, type StoreItem } from '@/data/model';
import { useSheetTarget } from '@/features/ownerside/useSheetTarget';
import { useOverlays } from '@/state/overlays';
import { space } from '@/theme';
import { Button } from '@/ui/Button';
import { Trash, Warning } from '@/ui/icons';
import { Chip, Field, Note } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';
import { SwitchRow } from './form';
import { amountText, parseAmount, parseWhole, STORE_UNITS } from './words';

/** A quantity typed for the store: a number above (or at) zero, to two decimals. */
function amountError(v: number, positive: boolean): string | null {
  if (!Number.isFinite(v) || v < 0 || (positive && v <= 0)) return positive ? 'اكتب كمية أكبر من صفر.' : 'اكتب رقماً صحيحاً.';
  if (Math.round(v * 100) / 100 !== v) return 'يجوز كسر بخانتين فقط، مثل 2.5 أو 0.25';
  return null;
}

/* ───────────── a supply: add or edit ───────────── */

type ItemProps = { target: StoreItem | 'new' | null; onClose: () => void; hallId: string; onRemoved?: () => void };

export function StoreItemSheet({ target, ...rest }: ItemProps) {
  const { shown, open, round } = useSheetTarget(target);
  return shown ? <StoreItemForm key={round} item={shown === 'new' ? null : shown} open={open} {...rest} /> : null;
}

function StoreItemForm({ item, open, onClose, hallId, onRemoved }: Omit<ItemProps, 'target'> & { item: StoreItem | null; open: boolean }) {
  const { toast } = useOverlays();
  const add = useAct(api.addStoreItem);
  const update = useAct(api.updateStoreItem);
  const remove = useAct(api.removeStoreItem);
  const [name, setName] = useState(item?.name ?? '');
  const [unit, setUnit] = useState(item?.unit ?? '');
  const [qty, setQty] = useState('');
  const [min, setMin] = useState(item?.minQty ? String(item.minQty) : '');
  const [notes, setNotes] = useState(item?.notes ?? '');
  const [active, setActive] = useState(item?.active ?? true);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const minNum = min.trim() === '' ? 0 : parseAmount(min);
  const qtyNum = qty.trim() === '' ? 0 : parseAmount(qty);
  const dirty = !item || name.trim() !== item.name || unit.trim() !== item.unit || minNum !== item.minQty || notes.trim() !== item.notes || active !== item.active;

  const save = async () => {
    if (name.trim().length < 2) return setError('اكتب اسم الصنف.');
    const bad = amountError(minNum, false) ?? (item ? null : amountError(qtyNum, false));
    if (bad) return setError(bad);
    setError(null);
    try {
      if (item) {
        await update.mutateAsync([hallId, item.id, { name: name.trim(), unit: unit.trim(), minQty: minNum, notes: notes.trim(), active }]);
        toast('حُفظ الصنف');
        onClose();
      } else {
        const made = await add.mutateAsync([hallId, { name: name.trim(), unit: unit.trim(), qty: qtyNum, minQty: minNum, notes: notes.trim() }]);
        toast(`أُضيف «${made.name}» للمخزن`);
        onClose();
      }
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const drop = async () => {
    if (!item) return;
    try {
      await remove.mutateAsync([hallId, item.id]);
      toast(`حُذف «${item.name}» من المخزن`);
      onClose();
      onRemoved?.();
    } catch (e) {
      setError(messageOf(e));
      setConfirm(false);
    }
  };

  return (
    <Sheet
      visible={open}
      onClose={onClose}
      title={item ? item.name : 'صنف جديد في المخزن'}
      footer={<Button label={item ? (dirty ? 'حفظ التعديلات' : 'لا تعديلات للحفظ') : 'إضافة للمخزن'} onPress={save} loading={add.isPending || update.isPending} disabled={!dirty} />}
    >
      <View style={{ gap: space.lg }}>
        <Field label="اسم الصنف" value={name} onChangeText={setName} maxLength={60} placeholder="مثلاً: رز، زيت، مياه معدنية، أكواب" />
        <View style={{ gap: 6 }}>
          <Field label="وحدة العدّ" value={unit} onChangeText={setUnit} maxLength={20} placeholder="كيلو، لتر، كرتونة…" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
            {STORE_UNITS.map((u) => (
              <Chip key={u} label={u} selected={unit.trim() === u} onPress={() => setUnit(u)} />
            ))}
          </View>
        </View>
        {item ? null : (
          <Field label="الموجود الآن" value={qty} onChangeText={setQty} keyboardType="decimal-pad" maxLength={10} placeholder="0" hint="يُسجَّل كأول دخول للصنف." />
        )}
        <Field
          label="أقل كمية نحتفظ بها"
          value={min}
          onChangeText={setMin}
          keyboardType="decimal-pad"
          maxLength={10}
          placeholder="0"
          hint="إذا نزل الموجود إليها يظهر الصنف «ناقص» لتشتري منه. اتركها 0 بلا تنبيه."
        />
        <Field label="ملاحظات" value={notes} onChangeText={setNotes} maxLength={300} multiline placeholder="مثلاً: المورد المعتاد، مكان التخزين" />
        {item ? <SwitchRow title="مستعمل" text="الموقوف يبقى سجله، ويُنقل لآخر القائمة." value={active} onChange={setActive} /> : null}
        {error ? <Note tone="red" icon={Warning} text={error} /> : null}
        {item ? (
          confirm ? (
            <View style={{ gap: space.sm }}>
              <Note tone="red" text={`سيُحذف «${item.name}». إن كانت له حركات دخول وخروج فأوقفه بدلاً من حذفه.`} />
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button label="تراجع" variant="outline" size="md" onPress={() => setConfirm(false)} style={{ flex: 1 }} />
                <Button label="تأكيد الحذف" variant="danger" size="md" onPress={drop} loading={remove.isPending} style={{ flex: 1 }} />
              </View>
            </View>
          ) : (
            <Button label="حذف الصنف" variant="ghost" size="md" icon={Trash} onPress={() => setConfirm(true)} />
          )
        ) : null}
      </View>
    </Sheet>
  );
}

/* ───────────── in, out, and the stock-take ───────────── */

export type MoveTarget = { item: StoreItem; kind: 'in' | 'out' | 'count' };

/** `events`: bookings something may go out for (the days around today). */
export function MoveSheet({ target, onClose, hallId, events }: { target: MoveTarget | null; onClose: () => void; hallId: string; events: BookingFood['booking'][] }) {
  const { shown, open, round } = useSheetTarget(target);
  return shown ? <MoveForm key={round} target={shown} open={open} onClose={onClose} hallId={hallId} events={events} /> : null;
}

function MoveForm({ target: { item, kind }, open, onClose, hallId, events }: { target: MoveTarget; open: boolean; onClose: () => void; hallId: string; events: BookingFood['booking'][] }) {
  const { toast } = useOverlays();
  const move = useAct(api.addStoreMove);
  const count = useAct(api.updateStoreItem);
  const today = todayISO();
  const [qty, setQty] = useState(kind === 'count' ? String(item.qty) : '');
  const [cost, setCost] = useState('');
  const [party, setParty] = useState('');
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [date, setDate] = useState<ISO>(today);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const n = parseAmount(qty);

  const title = kind === 'in' ? `دخول: ${item.name}` : kind === 'out' ? `خروج: ${item.name}` : `جرد: ${item.name}`;
  const label = kind === 'in' ? 'تسجيل الدخول' : kind === 'out' ? 'تسجيل الخروج' : 'حفظ الجرد';

  const save = async () => {
    const bad = amountError(n, kind !== 'count');
    if (bad) return setError(bad);
    if (kind === 'out' && n > item.qty + 0.001) return setError(`الموجود في المخزن ${amountText(item.qty, item.unit)} فقط.`);
    setError(null);
    try {
      if (kind === 'count') {
        await count.mutateAsync([hallId, item.id, { count: n }]);
        toast(n === item.qty ? 'الجرد مطابق' : `سُجّل الجرد: ${amountText(n, item.unit)}`);
      } else {
        await move.mutateAsync([
          hallId,
          { itemId: item.id, kind, qty: n, cost: kind === 'in' ? (parseWhole(cost) ?? null) : null, party: party.trim(), bookingId: kind === 'out' ? bookingId : null, date, note: note.trim() },
        ]);
        toast(`${kind === 'in' ? 'دخل' : 'خرج'} ${amountText(n, item.unit)} من «${item.name}»`);
      }
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <Sheet visible={open} onClose={onClose} title={title} footer={<Button label={label} onPress={save} loading={move.isPending || count.isPending} />}>
      <View style={{ gap: space.lg }}>
        <T v="small" color="ink2">
          {`الموجود الآن: ${amountText(item.qty, item.unit)}`}
        </T>
        <Field
          label={kind === 'count' ? `الموجود فعلاً بعد العدّ${item.unit ? ` (${item.unit})` : ''}` : `الكمية${item.unit ? ` (${item.unit})` : ''}`}
          value={qty}
          onChangeText={setQty}
          keyboardType="decimal-pad"
          maxLength={10}
          placeholder="0"
          autoFocus
          hint={kind === 'count' ? 'يُسجَّل الفرق عن المسجّل حركةَ دخول أو خروج باسم «جرد».' : undefined}
        />
        {kind === 'in' ? (
          <>
            <Field label="المبلغ المدفوع (د.ل، اختياري)" value={cost} onChangeText={setCost} keyboardType="number-pad" maxLength={8} placeholder="0" />
            <Field label="من أين (اختياري)" value={party} onChangeText={setParty} maxLength={60} placeholder="المورد أو المحل" />
          </>
        ) : null}
        {kind === 'out' ? (
          <>
            <Field label="لمن أو لماذا (اختياري)" value={party} onChangeText={setParty} maxLength={60} placeholder="المطبخ، الضيافة، تالف…" />
            {events.length ? (
              <View style={{ gap: 6 }}>
                <T v="smallM" color="ink2">
                  لمناسبة (اختياري)
                </T>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
                  <Chip label="بلا مناسبة" selected={bookingId === null} onPress={() => setBookingId(null)} />
                  {events.map((b) => (
                    <Chip key={b.id} label={`${b.customerName} · ${fmtDate(b.date)}`} selected={bookingId === b.id} onPress={() => setBookingId(b.id)} />
                  ))}
                </View>
              </View>
            ) : null}
          </>
        ) : null}
        {kind !== 'count' ? (
          <View style={{ gap: 6 }}>
            <T v="smallM" color="ink2">
              اليوم
            </T>
            <View style={{ flexDirection: 'row', gap: space.xs }}>
              <Chip label="اليوم" selected={date === today} onPress={() => setDate(today)} />
              <Chip label="أمس" selected={date === addDays(today, -1)} onPress={() => setDate(addDays(today, -1))} />
              <Chip label="قبل يومين" selected={date === addDays(today, -2)} onPress={() => setDate(addDays(today, -2))} />
            </View>
          </View>
        ) : null}
        {kind !== 'count' ? <Field label="ملاحظة" value={note} onChangeText={setNote} maxLength={200} placeholder="اختياري" /> : null}
        {error ? <Note tone="red" icon={Warning} text={error} /> : null}
      </View>
    </Sheet>
  );
}
