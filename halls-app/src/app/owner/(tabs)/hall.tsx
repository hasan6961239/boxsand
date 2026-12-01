import { router } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/data/api';
import { audienceLabel, hoursText, isLibyanMobile } from '@/data/format';
import { useAct, useAuth, useHall, useSession } from '@/data/hooks';
import type { Hall, PaymentMethod } from '@/data/types';
import { AppearanceRow } from '@/features/AppearanceRow';
import { slotText } from '@/features/booking';
import { PhotoView } from '@/features/hall';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Bank, Eye, Info, Plus, SignOut, Trash, Wallet } from '@/ui/icons';
import { Card, Chip, Field, Note, Segmented, Toggle } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

const HOLD_OPTIONS = [24, 48, 72];

const digits = (v: string) => v.replace(/[^\d]/g, '');

export default function OwnerHall() {
  const colors = useColors();
  const { user } = useSession();
  const hall = useHall(user?.hallIds[0]);
  if (!hall.data) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  // Keyed so the form re-initialises if another hall is ever loaded.
  return <HallForm key={hall.data.id} hall={hall.data} />;
}

function HallForm({ hall }: { hall: Hall }) {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const auth = useAuth();
  const save = useAct(api.updateHall);
  const { toast } = useOverlays();

  const [published, setPublished] = useState(hall.published);
  const [prices, setPrices] = useState(() =>
    Object.fromEntries(hall.slots.map((s) => [s.id, { price: `${s.price}`, weekend: `${s.weekendPrice}` }])),
  );
  const [deposit, setDeposit] = useState(`${hall.deposit}`);
  const [holdHours, setHoldHours] = useState(hall.holdHours);
  const [payments, setPayments] = useState<PaymentMethod[]>(hall.payments);
  const [about, setAbout] = useState(hall.about);
  const [phone, setPhone] = useState(hall.phone);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [leaving, setLeaving] = useState(false);

  const submit = async () => {
    setError(null);
    const slots = hall.slots.map((s) => ({ ...s, price: Number(prices[s.id].price), weekendPrice: Number(prices[s.id].weekend) }));
    const dep = Number(deposit);
    if (slots.some((s) => !s.price || !s.weekendPrice)) return setError('أدخل سعراً لكل فترة.');
    if (!dep || dep >= Math.min(...slots.map((s) => s.price))) return setError('العربون يجب أن يكون أقل من سعر الإيجار.');
    if (!isLibyanMobile(phone)) return setError('رقم هاتف الصالة غير صحيح.');
    if (published && payments.length === 0) return setError('أضف طريقة دفع واحدة على الأقل حتى يستطيع الزبائن تحويل العربون.');
    try {
      await save.mutateAsync([hall.id, { published, slots, deposit: dep, holdHours, payments, about: about.trim(), phone }]);
      toast('حُفظت التعديلات');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر الحفظ.');
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + space.md, padding: space.xl, gap: space.xxl, paddingBottom: space.xxxl }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <T v="h1">الصالة</T>

        <Card style={{ padding: 0, overflow: 'hidden' }}>
          <PhotoView photo={hall.photos[0]} style={{ height: 150 }} />
          <View style={{ padding: space.lg, gap: space.md }}>
            <View>
              <T v="h2">{hall.name}</T>
              <T v="small" color="ink2">
                {hall.area} · {audienceLabel[hall.audience]}
              </T>
            </View>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <T v="bodyM">ظاهرة للزبائن</T>
                <T v="small" color="ink2">
                  {published ? 'الصالة تظهر في البحث وتستقبل الحجوزات' : 'الصالة مخفية ولا تستقبل حجوزات جديدة'}
                </T>
              </View>
              <Toggle value={published} onChange={setPublished} label="ظاهرة للزبائن" />
            </View>
            <Button label="معاينة صفحة الصالة" variant="outline" size="md" icon={Eye} onPress={() => router.push(`/hall/${hall.id}`)} />
          </View>
        </Card>

        <View style={{ gap: space.md }}>
          <T v="h2">الأسعار</T>
          {hall.slots.map((s) => (
            <Card key={s.id} style={{ gap: space.md }}>
              <T v="bodyM">{slotText(s)}</T>
              <View style={{ flexDirection: 'row', gap: space.md }}>
                <View style={{ flex: 1 }}>
                  <Field
                    label="وسط الأسبوع (د.ل)"
                    value={prices[s.id].price}
                    onChangeText={(v) => setPrices((p) => ({ ...p, [s.id]: { ...p[s.id], price: digits(v) } }))}
                    keyboardType="number-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Field
                    label="الخميس والجمعة (د.ل)"
                    value={prices[s.id].weekend}
                    onChangeText={(v) => setPrices((p) => ({ ...p, [s.id]: { ...p[s.id], weekend: digits(v) } }))}
                    keyboardType="number-pad"
                  />
                </View>
              </View>
            </Card>
          ))}
        </View>

        <View style={{ gap: space.md }}>
          <T v="h2">العربون والحجز المبدئي</T>
          <Field
            label="قيمة العربون (د.ل)"
            value={deposit}
            onChangeText={(v) => setDeposit(digits(v))}
            keyboardType="number-pad"
            hint="المبلغ الذي يحوّله الزبون لتأكيد الحجز."
          />
          <View style={{ gap: 6 }}>
            <T v="smallM" color="ink2">
              مهلة الحجز المبدئي قبل الإلغاء التلقائي
            </T>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {HOLD_OPTIONS.map((n) => (
                <Chip key={n} label={hoursText(n)} selected={holdHours === n} onPress={() => setHoldHours(n)} />
              ))}
            </View>
          </View>
        </View>

        <View style={{ gap: space.md }}>
          <T v="h2">طرق استلام العربون</T>
          {payments.map((m) => {
            const I = m.kind === 'bank' ? Bank : Wallet;
            return (
              <View key={m.id} style={styles.method}>
                <View style={styles.methodIcon}>
                  <I size={19} color={colors.primaryText} weight="bold" />
                </View>
                <View style={{ flex: 1 }}>
                  <T v="bodyM" numberOfLines={1}>
                    {m.provider}
                  </T>
                  <T v="small" color="ink2" numberOfLines={1}>
                    {m.holder} · {m.number}
                  </T>
                </View>
                <Pressable
                  onPress={() => setPayments((p) => p.filter((x) => x.id !== m.id))}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={`حذف ${m.provider}`}
                >
                  <Trash size={19} color={colors.red} />
                </Pressable>
              </View>
            );
          })}
          <Button label="إضافة حساب أو محفظة" variant="outline" size="md" icon={Plus} onPress={() => setAdding(true)} />
        </View>

        <View style={{ gap: space.md }}>
          <T v="h2">الوصف والتواصل</T>
          <Field label="وصف الصالة" value={about} onChangeText={setAbout} multiline maxLength={500} />
          <Field
            label="هاتف الصالة"
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            maxLength={14}
          />
          <Note icon={Info} text="تعديل الاسم والموقع والصور والمرافق يتم حالياً عن طريق إدارة التطبيق." />
        </View>

        {error ? <Note text={error} tone="red" icon={Info} /> : null}

        <Button label="حفظ التعديلات" onPress={submit} loading={save.isPending} />

        {/* About the app rather than the hall, so it stays clear of the form's save button. */}
        <View style={{ gap: space.sm }}>
          <AppearanceRow style={styles.setting} />
          <Button
            label="تسجيل الخروج"
            variant="ghost"
            icon={SignOut}
            loading={leaving}
            onPress={async () => {
              setLeaving(true);
              await auth.signOut();
              router.replace('/welcome');
            }}
          />
        </View>
      </ScrollView>

      {adding ? (
        <AddMethodSheet
          onClose={() => setAdding(false)}
          onAdd={(m) => {
            setPayments((p) => [...p, m]);
            setAdding(false);
          }}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}

function AddMethodSheet({ onClose, onAdd }: { onClose: () => void; onAdd: (m: PaymentMethod) => void }) {
  const [kind, setKind] = useState<'bank' | 'wallet'>('bank');
  const [provider, setProvider] = useState('');
  const [holder, setHolder] = useState('');
  const [number, setNumber] = useState('');
  const [touched, setTouched] = useState(false);
  const bad = (v: string) => (touched && v.trim().length < 2 ? 'هذا الحقل مطلوب.' : undefined);

  return (
    <Sheet
      visible
      onClose={onClose}
      title="طريقة دفع جديدة"
      footer={
        <Button
          label="إضافة"
          onPress={() => {
            setTouched(true);
            if ([provider, holder, number].some((v) => v.trim().length < 2)) return;
            onAdd({ id: `p-${Date.now().toString(36)}`, kind, provider: provider.trim(), holder: holder.trim(), number: number.trim() });
          }}
        />
      }
    >
      <View style={{ gap: space.lg, paddingBottom: space.sm }}>
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { value: 'bank', label: 'حساب مصرفي' },
            { value: 'wallet', label: 'محفظة إلكترونية' },
          ]}
        />
        <Field
          label={kind === 'bank' ? 'اسم المصرف والفرع' : 'اسم الخدمة'}
          value={provider}
          onChangeText={setProvider}
          placeholder={kind === 'bank' ? 'مصرف الجمهورية — فرع مصراتة' : 'سداد، موبي كاش…'}
          error={bad(provider)}
        />
        <Field label="اسم صاحب الحساب" value={holder} onChangeText={setHolder} error={bad(holder)} />
        <Field
          label={kind === 'bank' ? 'رقم الحساب' : 'رقم المحفظة'}
          value={number}
          onChangeText={setNumber}
          keyboardType="numbers-and-punctuation"
          error={bad(number)}
        />
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((colors) => ({
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  method: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.md,
  },
  setting: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    paddingHorizontal: space.lg,
  },
  methodIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: colors.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
}));
