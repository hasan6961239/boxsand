import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/data/api';
import { todayISO } from '@/data/dates';
import { fmtDate, money } from '@/data/format';
import { useAct } from '@/data/hooks';
import { messageOf, type BookingAccount, type Expense, type ExpenseCategory, type ISO, type PayMethod } from '@/data/model';
import { ChipChoice } from '@/features/food/form';
import { parseWhole } from '@/features/food/words';
import { MonthCalendar } from '@/features/MonthCalendar';
import { useSheetTarget } from '@/features/ownerside/useSheetTarget';
import { useOverlays } from '@/state/overlays';
import { space } from '@/theme';
import { Button } from '@/ui/Button';
import { Trash, Warning } from '@/ui/icons';
import { Chip, Field, Note } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';
import { CATEGORY_ORDER, EXPENSE_CATEGORIES, METHOD_ORDER, METHODS, recentDays } from './words';

const MAX_MONEY = 10_000_000;

/** Whole dinars typed with any digits; an error when it is not a sensible amount. */
function amountOf(v: string): { n: number; error: string | null } {
  const n = parseWhole(v) ?? 0;
  if (n <= 0) return { n, error: 'اكتب المبلغ بالدينار.' };
  if (n > MAX_MONEY) return { n, error: 'المبلغ كبير جداً.' };
  return { n, error: null };
}

/**
 * The day the money changed hands: today or the days just before as quick
 * choices, or any earlier day from the calendar. Never a day still to come.
 */
export function DayPick({ value, onChange, label = 'اليوم' }: { value: ISO; onChange: (d: ISO) => void; label?: string }) {
  const today = todayISO();
  const quick = recentDays(today);
  const [other, setOther] = useState(!quick.some((d) => d.value === value));
  const [month, setMonth] = useState<ISO>(value);
  return (
    <View style={{ gap: 6 }}>
      <T v="smallM" color="ink2">
        {label}
      </T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
        {quick.map((d) => (
          <Chip
            key={d.value}
            label={d.label}
            selected={!other && value === d.value}
            onPress={() => {
              setOther(false);
              onChange(d.value);
            }}
          />
        ))}
        <Chip label={other ? fmtDate(value) : 'يوم آخر'} selected={other} onPress={() => setOther(true)} />
      </View>
      {other ? (
        <MonthCalendar
          month={month}
          onMonth={setMonth}
          days={undefined}
          selected={value}
          mode="owner"
          allowPast
          upTo={today}
          onSelect={onChange}
        />
      ) : null}
    </View>
  );
}

/* ───────────── money from the customer, or back to them ───────────── */

export type PaymentTarget = { account: BookingAccount; kind: 'in' | 'refund' };

export function PaymentSheet({ target, onClose, hallId }: { target: PaymentTarget | null; onClose: () => void; hallId: string }) {
  const { shown, open, round } = useSheetTarget(target);
  return shown ? <PaymentForm key={round} target={shown} open={open} onClose={onClose} hallId={hallId} /> : null;
}

function PaymentForm({ target: { account: a, kind }, open, onClose, hallId }: { target: PaymentTarget; open: boolean; onClose: () => void; hallId: string }) {
  const { toast } = useOverlays();
  const add = useAct(api.addPayment);
  const owed = Math.max(0, kind === 'in' ? a.totals.remaining : -a.totals.remaining);
  const [amount, setAmount] = useState(owed ? String(owed) : '');
  const [method, setMethod] = useState<PayMethod>('cash');
  const [date, setDate] = useState<ISO>(todayISO());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const { n, error: bad } = amountOf(amount);
    if (bad) return setError(bad);
    if (kind === 'refund' && n > a.totals.paid) return setError(`المدفوع على هذا الحجز ${money(a.totals.paid)} فقط.`);
    if (date > todayISO()) return setError('لا يُسجَّل مبلغ بتاريخ قادم.');
    setError(null);
    try {
      await add.mutateAsync([hallId, a.booking.id, { kind, amount: n, method, date, note: note.trim() }]);
      toast(kind === 'in' ? `سُجّلت دفعة ${money(n)}` : `سُجّل إرجاع ${money(n)} للزبون`);
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <Sheet
      visible={open}
      onClose={onClose}
      title={kind === 'in' ? `دفعة من ${a.booking.customerName}` : `إرجاع مبلغ إلى ${a.booking.customerName}`}
      footer={<Button label={kind === 'in' ? 'تسجيل الدفعة' : 'تسجيل الإرجاع'} onPress={save} loading={add.isPending} variant={kind === 'in' ? 'primary' : 'dark'} />}
    >
      <View style={{ gap: space.lg }}>
        <T v="small" color="ink2">
          {kind === 'in'
            ? owed
              ? `الباقي على الزبون ${money(owed)}. اكتب ما دفعه الآن، كله أو جزءاً منه.`
              : 'الحساب مسدَّد. سجّل الدفعة إن دفع الزبون مقابل شيء أُضيف لاحقاً.'
            : `المدفوع على الحجز ${money(a.totals.paid)}${owed ? `، وللزبون عند الصالة ${money(owed)}` : ''}.`}
        </T>
        <Field label="المبلغ (د.ل)" value={amount} onChangeText={setAmount} keyboardType="number-pad" maxLength={9} placeholder="0" autoFocus={!owed} />
        <ChipChoice label="طريقة الدفع" options={METHOD_ORDER.map((m) => ({ value: m, label: METHODS[m] }))} value={method} onChange={setMethod} />
        <DayPick value={date} onChange={setDate} />
        <Field label="ملاحظة" value={note} onChangeText={setNote} maxLength={200} placeholder={kind === 'in' ? 'اختياري، مثلاً: الدفعة الثانية، رقم الصك' : 'اختياري، مثلاً: إرجاع بعد الإلغاء'} />
        {error ? <Note tone="red" icon={Warning} text={error} /> : null}
      </View>
    </Sheet>
  );
}

/* ───────────── added to the bill, or taken off it ───────────── */

export type ChargeTarget = { account: BookingAccount; kind: 'add' | 'discount' };

/** What halls usually add, offered as a quick choice. */
const EXTRAS = ['زينة إضافية', 'ساعة إضافية', 'تصوير', 'دي جي وصوت', 'كوشة', 'رسوم إلغاء'];

export function ChargeSheet({ target, onClose, hallId }: { target: ChargeTarget | null; onClose: () => void; hallId: string }) {
  const { shown, open, round } = useSheetTarget(target);
  return shown ? <ChargeForm key={round} target={shown} open={open} onClose={onClose} hallId={hallId} /> : null;
}

function ChargeForm({ target: { account: a, kind }, open, onClose, hallId }: { target: ChargeTarget; open: boolean; onClose: () => void; hallId: string }) {
  const { toast } = useOverlays();
  const add = useAct(api.addCharge);
  const [label, setLabel] = useState(kind === 'discount' ? 'خصم' : '');
  const [amount, setAmount] = useState('');
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (label.trim().length < 2) return setError(kind === 'add' ? 'اكتب ما يُضاف للفاتورة.' : 'اكتب سبب الخصم.');
    const { n, error: bad } = amountOf(amount);
    if (bad) return setError(bad);
    setError(null);
    try {
      await add.mutateAsync([hallId, a.booking.id, { label: label.trim(), amount: kind === 'add' ? n : -n }]);
      toast(kind === 'add' ? `أُضيف «${label.trim()}» للفاتورة` : `سُجّل خصم ${money(n)}`);
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <Sheet
      visible={open}
      onClose={onClose}
      title={kind === 'add' ? 'إضافة على الفاتورة' : 'خصم من الفاتورة'}
      footer={<Button label={kind === 'add' ? 'إضافة' : 'تسجيل الخصم'} onPress={save} loading={add.isPending} />}
    >
      <View style={{ gap: space.lg }}>
        <View style={{ gap: 6 }}>
          <Field label={kind === 'add' ? 'البند' : 'سبب الخصم'} value={label} onChangeText={setLabel} maxLength={80} placeholder={kind === 'add' ? 'مثلاً: زينة إضافية' : 'مثلاً: خصم للأقارب'} />
          {kind === 'add' ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
              {EXTRAS.map((x) => (
                <Chip key={x} label={x} selected={label.trim() === x} onPress={() => setLabel(x)} />
              ))}
            </View>
          ) : null}
        </View>
        <Field label="المبلغ (د.ل)" value={amount} onChangeText={setAmount} keyboardType="number-pad" maxLength={9} placeholder="0" />
        <T v="caption" color="ink3">
          {kind === 'add' ? 'يُضاف المبلغ لمجموع الفاتورة وللباقي على الزبون.' : 'يُنقص المبلغ من مجموع الفاتورة.'}
        </T>
        {error ? <Note tone="red" icon={Warning} text={error} /> : null}
      </View>
    </Sheet>
  );
}

/* ───────────── an expense: add or edit ───────────── */

type ExpenseProps = { target: Expense | 'new' | null; onClose: () => void; hallId: string };

export function ExpenseSheet({ target, ...rest }: ExpenseProps) {
  const { shown, open, round } = useSheetTarget(target);
  return shown ? <ExpenseForm key={round} expense={shown === 'new' ? null : shown} open={open} {...rest} /> : null;
}

function ExpenseForm({ expense: e, open, onClose, hallId }: Omit<ExpenseProps, 'target'> & { expense: Expense | null; open: boolean }) {
  const { toast } = useOverlays();
  const add = useAct(api.addExpense);
  const update = useAct(api.updateExpense);
  const remove = useAct(api.removeExpense);
  const [category, setCategory] = useState<ExpenseCategory>(e?.category ?? 'supplies');
  const [amount, setAmount] = useState(e ? String(e.amount) : '');
  const [date, setDate] = useState<ISO>(e?.date ?? todayISO());
  const [party, setParty] = useState(e?.party ?? '');
  const [note, setNote] = useState(e?.note ?? '');
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    const { n, error: bad } = amountOf(amount);
    if (bad) return setError(bad);
    if (date > todayISO()) return setError('لا يُسجَّل مصروف بتاريخ قادم.');
    setError(null);
    const input = { category, amount: n, date, party: party.trim(), note: note.trim() };
    try {
      if (e) await update.mutateAsync([hallId, e.id, input]);
      else await add.mutateAsync([hallId, input]);
      toast(e ? 'حُفظ المصروف' : `سُجّل مصروف ${money(n)}`);
      onClose();
    } catch (err) {
      setError(messageOf(err));
    }
  };

  const drop = async () => {
    if (!e) return;
    try {
      await remove.mutateAsync([hallId, e.id]);
      toast('حُذف المصروف');
      onClose();
    } catch (err) {
      setError(messageOf(err));
      setConfirm(false);
    }
  };

  return (
    <Sheet
      visible={open}
      onClose={onClose}
      title={e ? 'تعديل مصروف' : 'مصروف جديد'}
      footer={<Button label={e ? 'حفظ التعديلات' : 'تسجيل المصروف'} onPress={save} loading={add.isPending || update.isPending} />}
    >
      <View style={{ gap: space.lg }}>
        <ChipChoice label="النوع" options={CATEGORY_ORDER.map((c) => ({ value: c, label: EXPENSE_CATEGORIES[c] }))} value={category} onChange={setCategory} />
        {category === 'wages' ? <Note tone="neutral" text="أجور الحضور التي تسجّلها مدفوعة في «الفريق» تُحسب وحدها. سجّل هنا ما سواها، كالرواتب الشهرية." /> : null}
        {category === 'supplies' || category === 'food' ? (
          <Note tone="neutral" text="مشتريات المخزن المسجّل مبلغها عند دخولها تُحسب وحدها، فلا تسجّلها هنا مرة ثانية." />
        ) : null}
        <Field label="المبلغ (د.ل)" value={amount} onChangeText={setAmount} keyboardType="number-pad" maxLength={9} placeholder="0" />
        <DayPick value={date} onChange={setDate} />
        <Field label="لمن دُفع (اختياري)" value={party} onChangeText={setParty} maxLength={60} placeholder="مثلاً: شركة الكهرباء، فني التكييف" />
        <Field label="ملاحظة" value={note} onChangeText={setNote} maxLength={200} placeholder="اختياري" />
        {e?.booking ? <T v="small" color="ink2">{`لمناسبة: ${e.booking.customerName} (${e.booking.code})`}</T> : null}
        {error ? <Note tone="red" icon={Warning} text={error} /> : null}
        {e ? (
          confirm ? (
            <View style={{ gap: space.sm }}>
              <Note tone="red" text={`سيُحذف مصروف ${money(e.amount)} من الحسابات.`} />
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button label="تراجع" variant="outline" size="md" onPress={() => setConfirm(false)} style={{ flex: 1 }} />
                <Button label="تأكيد الحذف" variant="danger" size="md" onPress={drop} loading={remove.isPending} style={{ flex: 1 }} />
              </View>
            </View>
          ) : (
            <Button label="حذف المصروف" variant="ghost" size="md" icon={Trash} onPress={() => setConfirm(true)} />
          )
        ) : null}
      </View>
    </Sheet>
  );
}

/* ───────────── the terms under every invoice ───────────── */

export function TermsSheet({ terms, onClose, hallId }: { terms: string | null; onClose: () => void; hallId: string }) {
  const { shown, open, round } = useSheetTarget(terms);
  return shown !== null ? <TermsForm key={round} terms={shown} open={open} onClose={onClose} hallId={hallId} /> : null;
}

const SAMPLE = 'العربون لا يُرد بعد تأكيد الحجز.\nيُدفع باقي المبلغ قبل المناسبة بأسبوع.\nالصالة غير مسؤولة عن المفقودات.\nأي تلف في محتويات الصالة على صاحب المناسبة.';

function TermsForm({ terms, open, onClose, hallId }: { terms: string; open: boolean; onClose: () => void; hallId: string }) {
  const { toast } = useOverlays();
  const save = useAct(api.saveAccountsSettings);
  const [text, setText] = useState(terms);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    try {
      await save.mutateAsync([hallId, { contractTerms: text }]);
      toast('حُفظت شروط الحجز');
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  return (
    <Sheet visible={open} onClose={onClose} title="شروط الحجز في الفاتورة" footer={<Button label="حفظ الشروط" onPress={submit} loading={save.isPending} disabled={text.trim() === terms.trim()} />}>
      <View style={{ gap: space.lg }}>
        <T v="small" color="ink2">
          تُطبع تحت كل فاتورة، فوق توقيع الصالة والزبون، فتصير الفاتورة عقد حجز.
        </T>
        <Field label="الشروط" value={text} onChangeText={setText} maxLength={3000} multiline placeholder={SAMPLE} style={{ height: 180 }} />
        {text.trim() === '' ? <Button label="ابدأ بشروط مقترحة" variant="soft" size="md" onPress={() => setText(SAMPLE)} /> : null}
        {error ? <Note tone="red" icon={Warning} text={error} /> : null}
      </View>
    </Sheet>
  );
}
