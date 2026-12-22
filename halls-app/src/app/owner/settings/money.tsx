import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { daysText, hoursText, money } from '@/data/format';
import { useOwnerHall } from '@/data/hooks';
import type { OwnedHall, PaymentMethod } from '@/data/model';
import { NumberField, Stepper } from '@/features/settings/fields';
import { Section, SettingsScreen, useSave } from '@/features/settings/SettingsScreen';
import { toInt } from '@/features/settings/words';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Plus, Trash } from '@/ui/icons';
import { Field, Segmented } from '@/ui/kit';
import { T } from '@/ui/T';

const MAX_METHODS = 8;
const HOLD_STEPS = [2, 6, 12, 24, 48, 72, 96, 120, 168];

type MethodDraft = { key: string; id?: string; kind: PaymentMethod['kind']; provider: string; holder: string; number: string };
type Form = { deposit: string; holdHours: number; remindDays: number; methods: MethodDraft[] };

const formOf = (hall: OwnedHall): Form => ({
  deposit: hall.deposit ? String(hall.deposit) : '',
  holdHours: hall.holdHours,
  remindDays: hall.remindDays ?? 3,
  methods: hall.payments.map((m) => ({ key: m.id, id: m.id, kind: m.kind, provider: m.provider, holder: m.holder, number: m.number })),
});

const holdText = (h: number) => (h % 24 === 0 && h > 0 ? daysText(h / 24) : hoursText(h));

/** The deposit, how long an unpaid hold lasts, and where customers send the money. */
export default function MoneySettings() {
  const { hall } = useOwnerHall();
  if (!hall) return null;
  return <MoneyForm key={hall.id} hall={hall} />;
}

function MoneyForm({ hall }: { hall: OwnedHall }) {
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
  const setMethod = (key: string, patch: Partial<MethodDraft>) => set({ methods: f.methods.map((m) => (m.key === key ? { ...m, ...patch } : m)) });
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);

  // The hold is stepped through sensible lengths; a value set elsewhere keeps its place in the list.
  const steps = HOLD_STEPS.includes(f.holdHours) ? HOLD_STEPS : [...HOLD_STEPS, f.holdHours].sort((a, b) => a - b);
  const at = steps.indexOf(f.holdHours);
  const perEvent = !!hall.allowed?.eventDeposit && !!hall.options?.eventPricing;

  const onSave = () => {
    if (toInt(f.deposit) <= 0) return save.refuse('حدّدوا قيمة العربون.');
    for (const m of f.methods) {
      if (!m.provider.trim() || !m.holder.trim() || !m.number.trim()) return save.refuse('أكملوا بيانات كل طريقة دفع: الجهة، اسم صاحب الحساب، والرقم.');
    }
    void save.submit({
      deposit: toInt(f.deposit),
      holdHours: f.holdHours,
      remindDays: f.remindDays,
      payments: f.methods.map((m) => ({ id: m.id, kind: m.kind, provider: m.provider.trim(), holder: m.holder.trim(), number: m.number.trim() })),
    });
  };

  return (
    <SettingsScreen title="العربون وطرق الدفع" dirty={dirty} save={save} onSave={onSave}>
      <Section title="العربون" text="المبلغ الذي يحوّله الزبون ليصلكم طلب الحجز. الباقي يُسوّى معكم مباشرة.">
        <NumberField label={hall.openDeposit ? 'أقل عربون (د.ل)' : 'قيمة العربون (د.ل)'} hint={hall.openDeposit ? 'الزبون يكتب المبلغ الذي يحوّله، ولا يقبل التطبيق أقل من هذا.' : undefined} value={f.deposit} onChange={(deposit) => set({ deposit })} />
        {toInt(f.deposit) > 0 ? (
          <T v="small" color="ink2">
            يحوّل الزبون {money(toInt(f.deposit))}{hall.openDeposit ? ' أو أكثر' : ''} ثم يرسل الإيصال، فيصلكم الطلب للقبول أو الرفض.{perEvent ? ' وللمناسبة التي حدّدتم عربونها في «المناسبات والعروض» عربونها الخاص.' : ''}
          </T>
        ) : null}
        <Stepper
          label="مهلة تحويل العربون"
          value={at}
          text={holdText(f.holdHours)}
          min={0}
          max={steps.length - 1}
          onChange={(i) => set({ holdHours: steps[i] })}
        />
        <T v="small" color="ink2">
          يبقى الموعد محفوظاً للزبون هذه المدة بعد الحجز المبدئي. إن لم يرسل الإيصال خلالها، أو بدأت المناسبة قبلها، يعود الموعد متاحاً.
        </T>
      </Section>

      {hall.allowed?.restReminder ? (
        <Section title="تذكير الزبون بالباقي" text="إشعار يصل الزبون قبل مناسبته، فيه موعدها والمبلغ الباقي عليه.">
          <Stepper
            label="قبل المناسبة"
            value={f.remindDays}
            text={f.remindDays === 0 ? 'بدون تذكير' : daysText(f.remindDays)}
            min={0}
            max={30}
            onChange={(remindDays) => set({ remindDays })}
          />
        </Section>
      ) : null}

      <Section title="طرق الدفع" text="الحسابات التي يحوّل إليها الزبائن. تظهر لمن حجز مبدئياً فقط، لا لكل من يفتح صفحتكم.">
        {f.methods.map((m, i) => (
          <View key={m.key} style={styles.card}>
            <View style={styles.cardHead}>
              <T v="h3">طريقة الدفع {i + 1}</T>
              <Pressable
                onPress={() => set({ methods: f.methods.filter((x) => x.key !== m.key) })}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={`حذف طريقة الدفع ${i + 1}`}
                style={styles.remove}
              >
                <Trash size={17} color={colors.red} weight="bold" />
                <T v="caption" color="red">
                  حذف
                </T>
              </Pressable>
            </View>
            <Segmented
              value={m.kind}
              onChange={(kind) => setMethod(m.key, { kind })}
              options={[
                { value: 'bank', label: 'حساب مصرفي' },
                { value: 'wallet', label: 'محفظة إلكترونية' },
              ]}
            />
            <Field
              label={m.kind === 'bank' ? 'المصرف والفرع' : 'اسم المحفظة'}
              value={m.provider}
              onChangeText={(provider) => setMethod(m.key, { provider })}
              placeholder={m.kind === 'bank' ? 'مصرف الجمهورية — فرع مصراتة' : 'سداد، موبي كاش…'}
              maxLength={60}
            />
            <Field label="اسم صاحب الحساب" value={m.holder} onChangeText={(holder) => setMethod(m.key, { holder })} maxLength={60} />
            <Field
              label={m.kind === 'bank' ? 'رقم الحساب' : 'رقم المحفظة'}
              value={m.number}
              onChangeText={(number) => setMethod(m.key, { number })}
              keyboardType="numbers-and-punctuation"
              maxLength={40}
            />
          </View>
        ))}
        {f.methods.length < MAX_METHODS ? (
          <Button
            label="إضافة طريقة دفع"
            variant="soft"
            icon={Plus}
            onPress={() => {
              setAdded((n) => n + 1);
              set({ methods: [...f.methods, { key: `new-${added}`, kind: 'bank', provider: '', holder: '', number: '' }] });
            }}
          />
        ) : null}
      </Section>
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
}));
