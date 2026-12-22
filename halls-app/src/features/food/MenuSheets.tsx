import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/data/api';
import { isLibyanMobile } from '@/data/format';
import { useAct } from '@/data/hooks';
import { messageOf, type Caterer, type FoodCategory, type FoodUnit, type MenuItem, type MenuItemInput } from '@/data/model';
import { useSheetTarget } from '@/features/ownerside/useSheetTarget';
import { useOverlays } from '@/state/overlays';
import { space } from '@/theme';
import { Button } from '@/ui/Button';
import { Phone, Trash, Warning } from '@/ui/icons';
import { Field, Note } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { ChipChoice, ProviderChips, SwitchRow } from './form';
import { CATEGORIES, CATEGORY_ORDER, parseWhole, UNIT_ORDER, UNITS } from './words';

/** 'new' adds a dish; a dish edits it. */
type ItemTarget = MenuItem | 'new';

type ItemProps = { target: ItemTarget | null; onClose: () => void; hallId: string; caterers: Caterer[] };

export function MenuItemSheet(props: ItemProps) {
  const { shown, open, round } = useSheetTarget(props.target);
  return shown ? <MenuItemForm key={round} {...props} item={shown === 'new' ? null : shown} open={open} /> : null;
}

function MenuItemForm({ item, open, onClose, hallId, caterers }: Omit<ItemProps, 'target'> & { item: MenuItem | null; open: boolean }) {
  const { toast } = useOverlays();
  const add = useAct(api.addMenuItem);
  const update = useAct(api.updateMenuItem);
  const remove = useAct(api.removeMenuItem);
  const [name, setName] = useState(item?.name ?? '');
  const [category, setCategory] = useState<FoodCategory>(item?.category ?? 'main');
  const [unit, setUnit] = useState<FoodUnit>(item?.unit ?? 'person');
  const [price, setPrice] = useState(item ? String(item.price) : '');
  const [cost, setCost] = useState(item ? String(item.cost) : '');
  const [catererId, setCatererId] = useState(item?.catererId ?? null);
  const [shown, setShown] = useState(item?.public ?? false);
  const [active, setActive] = useState(item?.active ?? true);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const input: MenuItemInput = { name: name.trim(), category, unit, price: parseWhole(price) ?? 0, cost: parseWhole(cost) ?? 0, catererId, public: shown, active };
  const patch: MenuItemInput = item
    ? (Object.fromEntries(Object.entries(input).filter(([k, v]) => item[k as keyof MenuItem] !== v)) as MenuItemInput)
    : input;
  const dirty = Object.keys(patch).length > 0;

  const save = async () => {
    if (name.trim().length < 2) return setError('اكتب اسم الصنف.');
    setError(null);
    try {
      if (item) await update.mutateAsync([hallId, item.id, patch]);
      else await add.mutateAsync([hallId, { ...input, name: name.trim() }]);
      toast(item ? 'حُفظ الصنف' : `أُضيف «${name.trim()}» للقائمة`);
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const drop = async () => {
    if (!item) return;
    try {
      await remove.mutateAsync([hallId, item.id]);
      toast(`حُذف «${item.name}» من القائمة`);
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <Sheet
      visible={open}
      onClose={onClose}
      title={item ? item.name : 'صنف جديد'}
      footer={<Button label={item ? (dirty ? 'حفظ التعديلات' : 'لا تعديلات للحفظ') : 'إضافة للقائمة'} onPress={save} loading={add.isPending || update.isPending} disabled={!dirty} />}
    >
      <View style={{ gap: space.lg }}>
        <Field label="اسم الصنف" value={name} onChangeText={setName} maxLength={60} placeholder="مثلاً: كسكسي باللحم" />
        <ChipChoice label="النوع" options={CATEGORY_ORDER.map((v) => ({ value: v, label: CATEGORIES[v] }))} value={category} onChange={setCategory} />
        <ChipChoice label="السعر" options={UNIT_ORDER.map((v) => ({ value: v, label: UNITS[v] }))} value={unit} onChange={setUnit} />
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}>
            <Field label="السعر للزبون (د.ل)" value={price} onChangeText={setPrice} keyboardType="number-pad" maxLength={7} placeholder="0" hint={UNITS[unit]} />
          </View>
          <View style={{ flex: 1 }}>
            <Field label="التكلفة على الصالة (د.ل)" value={cost} onChangeText={setCost} keyboardType="number-pad" maxLength={7} placeholder="0" hint="لحساب الربح" />
          </View>
        </View>
        <ProviderChips caterers={caterers} value={catererId} onChange={setCatererId} />
        <SwitchRow title="يظهر للزبائن" text="في صفحة الصالة بالتطبيق، باسمه وسعره (التكلفة لا تظهر)." value={shown} onChange={setShown} />
        {item ? <SwitchRow title="متاح" text="الموقوف لا يُعرض عند إضافة أكل لمناسبة، ولا للزبائن." value={active} onChange={setActive} /> : null}
        {error ? <Note tone="red" icon={Warning} text={error} /> : null}
        {item ? (
          confirm ? (
            <View style={{ gap: space.sm }}>
              <Note tone="red" text={`سيُحذف «${item.name}» من القائمة. المناسبات التي أُضيف لها تبقى كما هي.`} />
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button label="تراجع" variant="outline" size="md" onPress={() => setConfirm(false)} style={{ flex: 1 }} />
                <Button label="تأكيد الحذف" variant="danger" size="md" onPress={drop} loading={remove.isPending} style={{ flex: 1 }} />
              </View>
            </View>
          ) : (
            <Button label="حذف الصنف من القائمة" variant="ghost" size="md" icon={Trash} onPress={() => setConfirm(true)} />
          )
        ) : null}
      </View>
    </Sheet>
  );
}

/* ───────────── caterers ───────────── */

type CatererTarget = Caterer | 'new';

export function CatererSheet({ target, onClose, hallId }: { target: CatererTarget | null; onClose: () => void; hallId: string }) {
  const { shown, open, round } = useSheetTarget(target);
  return shown ? <CatererForm key={round} caterer={shown === 'new' ? null : shown} open={open} onClose={onClose} hallId={hallId} /> : null;
}

function CatererForm({ caterer: k, open, onClose, hallId }: { caterer: Caterer | null; open: boolean; onClose: () => void; hallId: string }) {
  const { toast } = useOverlays();
  const add = useAct(api.addCaterer);
  const update = useAct(api.updateCaterer);
  const remove = useAct(api.removeCaterer);
  const [name, setName] = useState(k?.name ?? '');
  const [phone, setPhone] = useState(k?.phone ?? '');
  const [notes, setNotes] = useState(k?.notes ?? '');
  const [active, setActive] = useState(k?.active ?? true);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dirty = !k || name.trim() !== k.name || phone.trim() !== (k.phone ?? '') || notes.trim() !== k.notes || active !== k.active;

  const save = async () => {
    if (name.trim().length < 2) return setError('اكتب اسم المتعهد.');
    if (phone.trim() && !isLibyanMobile(phone)) return setError('رقم الهاتف غير صحيح. اكتبه مثل 0912345678.');
    setError(null);
    try {
      if (k) await update.mutateAsync([hallId, k.id, { name: name.trim(), phone: phone.trim(), notes: notes.trim(), active }]);
      else await add.mutateAsync([hallId, { name: name.trim(), phone: phone.trim() || undefined, notes: notes.trim() }]);
      toast(k ? 'حُفظ المتعهد' : `أُضيف «${name.trim()}»`);
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const drop = async () => {
    if (!k) return;
    try {
      await remove.mutateAsync([hallId, k.id]);
      toast(`حُذف «${k.name}»`);
      onClose();
    } catch (e) {
      setError(messageOf(e));
      setConfirm(false);
    }
  };

  return (
    <Sheet
      visible={open}
      onClose={onClose}
      title={k ? k.name : 'متعهد جديد'}
      footer={<Button label={k ? (dirty ? 'حفظ التعديلات' : 'لا تعديلات للحفظ') : 'إضافة المتعهد'} onPress={save} loading={add.isPending || update.isPending} disabled={!dirty} />}
    >
      <View style={{ gap: space.lg }}>
        <Field label="اسم المتعهد أو المطبخ" value={name} onChangeText={setName} maxLength={60} placeholder="مثلاً: مطبخ الأفراح" />
        <Field label="الهاتف (اختياري)" value={phone} onChangeText={setPhone} keyboardType="phone-pad" maxLength={14} placeholder="0912345678" icon={Phone} />
        <Field label="ملاحظات" value={notes} onChangeText={setNotes} maxLength={300} multiline placeholder="مثلاً: يحتاج الطلب قبل يومين، يدفع نصف المبلغ مقدماً" />
        {k ? <SwitchRow title="نتعامل معه حالياً" text="الموقوف لا يُعرض عند اختيار من يجهّز الأصناف." value={active} onChange={setActive} /> : null}
        {error ? <Note tone="red" icon={Warning} text={error} /> : null}
        {k ? (
          confirm ? (
            <View style={{ gap: space.sm }}>
              <Note tone="red" text={`سيُحذف «${k.name}». إن كان مربوطاً بأصناف أو بأكل مناسبات فأوقفه بدلاً من حذفه.`} />
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button label="تراجع" variant="outline" size="md" onPress={() => setConfirm(false)} style={{ flex: 1 }} />
                <Button label="تأكيد الحذف" variant="danger" size="md" onPress={drop} loading={remove.isPending} style={{ flex: 1 }} />
              </View>
            </View>
          ) : (
            <Button label="حذف المتعهد" variant="ghost" size="md" icon={Trash} onPress={() => setConfirm(true)} />
          )
        ) : null}
      </View>
    </Sheet>
  );
}
