import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { api } from '@/data/api';
import { money, num } from '@/data/format';
import { useAct } from '@/data/hooks';
import { messageOf, type BookingFood, type Caterer, type FoodCategory, type FoodLine, type FoodLinePatch, type FoodUnit, type MenuItem, type NewFoodLine } from '@/data/model';
import { useSheetTarget } from '@/features/ownerside/useSheetTarget';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Check, Plus, Trash, Warning } from '@/ui/icons';
import { Field, Note } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';
import { ChipChoice, OptionalTime, ProviderChips } from './form';
import { CATEGORIES, CATEGORY_ORDER, dishesText, parseWhole, priceText, QTY_LABEL, UNIT_ORDER, UNITS } from './words';

type EventBooking = BookingFood['booking'];

const wrap = (m: number) => ((m % 1440) + 1440) % 1440;
/** Where an unset time starts: the guests come at the start, dinner two hours on. */
const arriveFallback = (b: Pick<EventBooking, 'startMin'>) => wrap(b.startMin);
const serveFallback = (b: Pick<EventBooking, 'startMin'>) => wrap(b.startMin + 120);

/* ───────────── adding dishes to an event ───────────── */

type AddProps = {
  /** Null keeps the sheet closed. */
  booking: EventBooking | null;
  onClose: () => void;
  hallId: string;
  menu: MenuItem[];
  /** Opens the menu, when it has nothing to choose from yet. */
  onMenu: () => void;
};

export function AddFoodSheet(props: AddProps) {
  const { shown, open, round } = useSheetTarget(props.booking);
  return shown ? <AddFoodForm key={round} {...props} booking={shown} open={open} /> : null;
}

function AddFoodForm({ booking, open, onClose, hallId, menu, onMenu }: AddProps & { booking: EventBooking; open: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const { toast } = useOverlays();
  const add = useAct(api.addFood);
  /** Dish → quantity as typed; empty takes the usual (one a guest, or one). */
  const [picked, setPicked] = useState<Record<string, string>>({});
  const [own, setOwn] = useState(false);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<FoodCategory>('main');
  const [unit, setUnit] = useState<FoodUnit>('person');
  const [ownQty, setOwnQty] = useState('');
  const [ownPrice, setOwnPrice] = useState('');
  const [arrive, setArrive] = useState<number | null>(null);
  const [serve, setServe] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const items = menu.filter((i) => i.active);
  const usual = (u: FoodUnit) => (u === 'person' && booking.guests > 0 ? String(booking.guests) : '1');
  const toggle = (i: MenuItem) =>
    setPicked((p) => {
      const next = { ...p };
      if (i.id in next) delete next[i.id];
      else next[i.id] = usual(i.unit);
      return next;
    });
  const count = Object.keys(picked).length + (own && name.trim() ? 1 : 0);

  const submit = async () => {
    const lines: NewFoodLine[] = Object.entries(picked).map(([itemId, q]) => {
      const qty = parseWhole(q);
      return qty ? { itemId, qty } : { itemId };
    });
    if (own) {
      if (name.trim().length < 2) return setError('اكتب اسم الصنف الذي من خارج القائمة.');
      const qty = parseWhole(ownQty);
      lines.push({ name: name.trim(), category, unit, ...(qty ? { qty } : {}), price: parseWhole(ownPrice) ?? 0 });
    }
    if (!lines.length) return setError('اختر صنفاً واحداً على الأقل.');
    setError(null);
    try {
      await add.mutateAsync([hallId, booking.id, { lines, arriveMin: arrive, serveMin: serve }]);
      toast(`أُضيف ${dishesText(lines.length)}`);
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <Sheet
      visible={open}
      onClose={onClose}
      title="إضافة أصناف"
      footer={<Button label={count ? `إضافة ${dishesText(count)}` : 'إضافة'} onPress={submit} loading={add.isPending} disabled={!count} />}
    >
      <View style={{ gap: space.lg }}>
        <T v="small" color="ink2">
          {`${booking.eventType || 'مناسبة'} · ${booking.customerName}${booking.guests ? ` · ${num(booking.guests)} ضيف` : ''}`}
        </T>

        {items.length === 0 ? (
          <View style={{ gap: space.sm }}>
            <Note tone="amber" text="لا أصناف في قائمة الصالة بعد. أضف أصنافك مرة واحدة بأسعارها، ثم اخترها لكل مناسبة." />
            <Button
              label="قائمة الأصناف"
              variant="outline"
              size="md"
              onPress={() => {
                onClose();
                onMenu();
              }}
            />
          </View>
        ) : (
          CATEGORY_ORDER.filter((c) => items.some((i) => i.category === c)).map((c) => (
            <View key={c} style={{ gap: space.xs }}>
              <T v="smallM" color="ink2">
                {CATEGORIES[c]}
              </T>
              {items
                .filter((i) => i.category === c)
                .map((i) => {
                  const on = i.id in picked;
                  return (
                    <View key={i.id} style={[styles.pick, on ? { borderColor: colors.primary } : null]}>
                      <Pressable
                        onPress={() => toggle(i)}
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: on }}
                        accessibilityLabel={i.name}
                        style={({ pressed }) => [styles.pickHead, { opacity: pressed ? 0.7 : 1 }]}
                      >
                        <View style={[styles.box, on ? { backgroundColor: colors.primary, borderColor: colors.primary } : null]}>
                          {on ? <Check size={14} color={colors.white} weight="bold" /> : null}
                        </View>
                        <View style={{ flex: 1 }}>
                          <T v="bodyM" numberOfLines={2}>
                            {i.name}
                          </T>
                          <T v="caption" color="ink3">
                            {priceText(i.price, i.unit)}
                          </T>
                        </View>
                      </Pressable>
                      {on && i.unit !== 'event' ? (
                        <View style={{ paddingHorizontal: space.md, paddingBottom: space.sm }}>
                          <Field
                            label={QTY_LABEL[i.unit]}
                            value={picked[i.id]}
                            onChangeText={(v) => setPicked((p) => ({ ...p, [i.id]: v }))}
                            keyboardType="number-pad"
                            maxLength={6}
                            placeholder={usual(i.unit)}
                          />
                        </View>
                      ) : null}
                    </View>
                  );
                })}
            </View>
          ))
        )}

        {own ? (
          <View style={[styles.pick, { gap: space.md, padding: space.md }]}>
            <T v="h3">صنف من خارج القائمة</T>
            <Field label="اسم الصنف" value={name} onChangeText={setName} maxLength={60} placeholder="مثلاً: مقروض" />
            <ChipChoice label="النوع" options={CATEGORY_ORDER.map((v) => ({ value: v, label: CATEGORIES[v] }))} value={category} onChange={setCategory} />
            <ChipChoice label="السعر" options={UNIT_ORDER.map((v) => ({ value: v, label: UNITS[v] }))} value={unit} onChange={setUnit} />
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <View style={{ flex: 1 }}>
                <Field label={QTY_LABEL[unit]} value={ownQty} onChangeText={setOwnQty} keyboardType="number-pad" maxLength={6} placeholder={usual(unit)} />
              </View>
              <View style={{ flex: 1 }}>
                <Field label={`السعر ${UNITS[unit]} (د.ل)`} value={ownPrice} onChangeText={setOwnPrice} keyboardType="number-pad" maxLength={7} placeholder="0" />
              </View>
            </View>
          </View>
        ) : (
          <Button label="صنف من خارج القائمة" variant="ghost" size="md" icon={Plus} onPress={() => setOwn(true)} />
        )}

        <View style={{ gap: space.md }}>
          <T v="small" color="ink2">
            مواعيد الأصناف المختارة (يمكن تغييرها لكل صنف بعد الإضافة):
          </T>
          <OptionalTime label="يصل أو يجهز الساعة" value={arrive} onChange={setArrive} fallback={arriveFallback(booking)} />
          <OptionalTime label="يُقدَّم للضيوف الساعة" value={serve} onChange={setServe} fallback={serveFallback(booking)} />
        </View>

        {error ? <Note tone="red" icon={Warning} text={error} /> : null}
      </View>
    </Sheet>
  );
}

/* ───────────── one dish of an event ───────────── */

type LineProps = {
  line: FoodLine | null;
  /** The event's start, for where an unset time starts. */
  startMin: number;
  onClose: () => void;
  hallId: string;
  caterers: Caterer[];
};

export function LineSheet(props: LineProps) {
  const { shown, open, round } = useSheetTarget(props.line);
  return shown ? <LineForm key={round} {...props} line={shown} open={open} /> : null;
}

function LineForm({ line: l, open, startMin, onClose, hallId, caterers }: LineProps & { line: FoodLine; open: boolean }) {
  const { toast } = useOverlays();
  const update = useAct(api.updateFood);
  const remove = useAct(api.removeFood);
  const [name, setName] = useState(l.name);
  const [qty, setQty] = useState(String(l.qty));
  const [price, setPrice] = useState(String(l.price));
  const [cost, setCost] = useState(String(l.cost));
  const [catererId, setCatererId] = useState(l.catererId);
  const [arrive, setArrive] = useState(l.arriveMin);
  const [serve, setServe] = useState(l.serveMin);
  const [note, setNote] = useState(l.note);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const patch: FoodLinePatch = {};
  if (name.trim() !== l.name) patch.name = name.trim();
  const q = parseWhole(qty);
  if (q !== undefined && q !== l.qty) patch.qty = q;
  const p = parseWhole(price) ?? 0;
  if (p !== l.price) patch.price = p;
  const c = parseWhole(cost) ?? 0;
  if (c !== l.cost) patch.cost = c;
  if (catererId !== l.catererId) patch.catererId = catererId;
  if (arrive !== l.arriveMin) patch.arriveMin = arrive;
  if (serve !== l.serveMin) patch.serveMin = serve;
  if (note.trim() !== l.note) patch.note = note.trim();
  const dirty = Object.keys(patch).length > 0;

  const save = async () => {
    if (name.trim().length < 2) return setError('اكتب اسم الصنف.');
    if (!q) return setError('اكتب الكمية.');
    setError(null);
    try {
      await update.mutateAsync([hallId, l.id, patch]);
      toast('حُفظ');
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const drop = async () => {
    try {
      await remove.mutateAsync([hallId, l.id]);
      toast(`حُذف ${l.name} من أكل المناسبة`);
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <Sheet
      visible={open}
      onClose={onClose}
      title={l.name}
      footer={<Button label={dirty ? 'حفظ التعديلات' : 'لا تعديلات للحفظ'} onPress={save} loading={update.isPending} disabled={!dirty} />}
    >
      <View style={{ gap: space.lg }}>
        <Field label="اسم الصنف" value={name} onChangeText={setName} maxLength={60} />
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <Field label={QTY_LABEL[l.unit]} value={qty} onChangeText={setQty} keyboardType="number-pad" maxLength={6} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="السعر للزبون (د.ل)" value={price} onChangeText={setPrice} keyboardType="number-pad" maxLength={7} hint={UNITS[l.unit]} />
          </View>
        </View>
        <Field label="التكلفة على الصالة (د.ل)" value={cost} onChangeText={setCost} keyboardType="number-pad" maxLength={7} hint={`${UNITS[l.unit]}. ما تدفعه للمتعهد أو ما يكلّفه المطبخ.`} />
        {q ? (
          <T v="small" color="ink2">
            {`المجموع للزبون ${money(q * p)} · التكلفة ${money(q * c)}`}
          </T>
        ) : null}
        <ProviderChips caterers={caterers} value={catererId} onChange={setCatererId} />
        <OptionalTime label="يصل أو يجهز الساعة" value={arrive} onChange={setArrive} fallback={arriveFallback({ startMin })} />
        <OptionalTime label="يُقدَّم للضيوف الساعة" value={serve} onChange={setServe} fallback={serveFallback({ startMin })} />
        <Field label="ملاحظة" value={note} onChangeText={setNote} maxLength={200} placeholder="مثلاً: نصفها بدون ملح" />
        {error ? <Note tone="red" icon={Warning} text={error} /> : null}
        {confirm ? (
          <View style={{ gap: space.sm }}>
            <Note tone="red" text={`سيُحذف «${l.name}» من أكل هذه المناسبة.`} />
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button label="تراجع" variant="outline" size="md" onPress={() => setConfirm(false)} style={{ flex: 1 }} />
              <Button label="تأكيد الحذف" variant="danger" size="md" onPress={drop} loading={remove.isPending} style={{ flex: 1 }} />
            </View>
          </View>
        ) : (
          <Button label="حذف الصنف من المناسبة" variant="ghost" size="md" icon={Trash} onPress={() => setConfirm(true)} />
        )}
      </View>
    </Sheet>
  );
}

/* ───────────── guests who came, and notes for the kitchen ───────────── */

export function GuestsSheet({ booking, onClose, hallId }: { booking: EventBooking | null; onClose: () => void; hallId: string }) {
  const { shown, open, round } = useSheetTarget(booking);
  return shown ? <GuestsForm key={round} booking={shown} open={open} onClose={onClose} hallId={hallId} /> : null;
}

function GuestsForm({ booking: b, open, onClose, hallId }: { booking: EventBooking; open: boolean; onClose: () => void; hallId: string }) {
  const { toast } = useOverlays();
  const update = useAct(api.updateBookingFood);
  const [guests, setGuests] = useState(b.guestsActual === null ? '' : String(b.guestsActual));
  const [notes, setNotes] = useState(b.foodNotes);
  const [error, setError] = useState<string | null>(null);
  const n = parseWhole(guests);
  const dirty = (n ?? null) !== b.guestsActual || notes.trim() !== b.foodNotes;

  const save = async () => {
    setError(null);
    try {
      await update.mutateAsync([hallId, b.id, { guestsActual: n ?? null, foodNotes: notes.trim() }]);
      toast('حُفظ');
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <Sheet visible={open} onClose={onClose} title="الضيوف وملاحظات المطبخ" footer={<Button label="حفظ" onPress={save} loading={update.isPending} disabled={!dirty} />}>
      <View style={{ gap: space.lg }}>
        <Field
          label="عدد من حضر فعلاً"
          value={guests}
          onChangeText={setGuests}
          keyboardType="number-pad"
          maxLength={6}
          placeholder={b.guests ? String(b.guests) : '0'}
          hint={b.guests ? `المتوقع في الحجز ${num(b.guests)} ضيف.` : 'لم يُكتب عدد الضيوف في الحجز.'}
        />
        <Field label="ملاحظات للمطبخ" value={notes} onChangeText={setNotes} maxLength={500} multiline placeholder="مثلاً: طاولة لكبار السن بدون ملح، العشاء بعد الزفة" />
        {error ? <Note tone="red" icon={Warning} text={error} /> : null}
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((colors) => ({
  pick: { backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, gap: space.sm, paddingBottom: space.xs },
  pickHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, paddingBottom: space.xs },
  box: { width: 24, height: 24, borderRadius: 6, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
}));
