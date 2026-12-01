import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/data/api';
import { isWeekend } from '@/data/dates';
import { EVENT_TYPES, hoursText, isLibyanMobile, money, num } from '@/data/format';
import { useAct, useHall, useSession } from '@/data/hooks';
import { DateLeaf, slotOf, slotText } from '@/features/booking';
import { makeStyles, radius, space, useColors, useShadow } from '@/theme';
import { Button } from '@/ui/Button';
import { ClockCountdown, Info, Minus, Phone, Plus, User } from '@/ui/icons';
import { Card, Chip, Divider, Field, Header, Note, Row } from '@/ui/kit';
import { T } from '@/ui/T';

export default function BookScreen() {
  const colors = useColors();
  const styles = useStyles();
  const shadow = useShadow();
  const { hallId, date, slot } = useLocalSearchParams<{ hallId: string; date: string; slot: string }>();
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const hall = useHall(hallId);
  const create = useAct(api.createBooking);

  const [eventType, setEventType] = useState(EVENT_TYPES[0]);
  const [guests, setGuests] = useState<number | null>(null);
  const [name, setName] = useState(user?.name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [notes, setNotes] = useState('');
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!hall.data || !date) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  const h = hall.data;
  const s = slotOf(h, slot);
  const price = isWeekend(date) ? s.weekendPrice : s.price;
  const step = h.capacity >= 500 ? 50 : 25;
  const count = guests ?? Math.round((h.capacity * 0.6) / step) * step;

  const nameErr = name.trim().length < 3 ? 'اكتب الاسم الثلاثي أو اسم العائلة.' : undefined;
  const phoneErr = !isLibyanMobile(phone) ? 'اكتب رقم هاتف ليبي صحيح، مثل 0912345678.' : undefined;

  const submit = async () => {
    setTouched(true);
    setError(null);
    if (nameErr || phoneErr) return;
    try {
      const b = await create.mutateAsync([
        { hallId: h.id, date, slotId: s.id, eventType, guests: count, customerName: name, customerPhone: phone, notes },
      ]);
      // Replace so "back" from the booking returns to the hall, not to this form.
      router.replace({ pathname: '/booking/[id]', params: { id: b.id, fresh: '1' } });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر إتمام الحجز. حاول مرة أخرى.');
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
      <Header title="حجز مبدئي" />
      <ScrollView
        contentContainerStyle={{ padding: space.xl, gap: space.xl, paddingBottom: 130 + insets.bottom }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Card style={styles.summary}>
          <DateLeaf date={date} />
          <View style={{ flex: 1, gap: 2 }}>
            <T v="h2" numberOfLines={1}>
              {h.name}
            </T>
            <T v="small" color="ink2">
              {slotText(s)}
            </T>
            <T v="small" color="ink2">
              {h.area}، مصراتة
            </T>
          </View>
        </Card>

        <View style={{ gap: space.md }}>
          <T v="h2">نوع المناسبة</T>
          <View style={styles.wrap}>
            {EVENT_TYPES.map((e) => (
              <Chip key={e} label={e} selected={eventType === e} onPress={() => setEventType(e)} />
            ))}
          </View>
        </View>

        <View style={styles.guests}>
          <View style={{ flex: 1 }}>
            <T v="h2">عدد الضيوف</T>
            <T v="small" color="ink2">
              تقريبي · الصالة تتسع لـ {num(h.capacity)}
            </T>
          </View>
          <View style={styles.stepper}>
            <Stepper icon="minus" disabled={count <= step} onPress={() => setGuests(Math.max(step, count - step))} />
            <T v="h2" center style={{ minWidth: 56 }} accessibilityLabel={`${count} ضيف`}>
              {num(count)}
            </T>
            <Stepper icon="plus" disabled={count >= h.capacity} onPress={() => setGuests(Math.min(h.capacity, count + step))} />
          </View>
        </View>

        <View style={{ gap: space.md }}>
          <T v="h2">بيانات التواصل</T>
          <Field
            label="الاسم"
            icon={User}
            value={name}
            onChangeText={setName}
            placeholder="اسم صاحب الحجز"
            autoComplete="name"
            error={touched ? nameErr : undefined}
          />
          <Field
            label="رقم الهاتف"
            icon={Phone}
            value={phone}
            onChangeText={setPhone}
            placeholder="0912345678"
            keyboardType="phone-pad"
            autoComplete="tel"
            maxLength={14}
            hint="تتصل بك الصالة على هذا الرقم لتأكيد التفاصيل."
            error={touched ? phoneErr : undefined}
          />
          <Field
            label="ملاحظات للصالة (اختياري)"
            value={notes}
            onChangeText={setNotes}
            placeholder="مثال: نحتاج الكوشة باللون الأبيض"
            multiline
            maxLength={300}
          />
        </View>

        <Card style={{ gap: 2 }}>
          <Row label={`إيجار الصالة · ${isWeekend(date) ? 'نهاية الأسبوع' : 'وسط الأسبوع'}`} value={money(price)} />
          <Row label="العربون (يُحوَّل لتأكيد الحجز)" value={money(h.deposit)} />
          <Divider style={{ marginVertical: 6 }} />
          <Row label="الباقي يُدفع للصالة" value={money(price - h.deposit)} strong />
        </Card>

        <Note
          icon={ClockCountdown}
          tone="amber"
          text={`لا يُطلب منك دفع الآن. يُحفظ الموعد باسمك لمدة ${hoursText(h.holdHours)}، وإذا لم يصل العربون خلالها يُلغى الحجز تلقائياً.`}
        />

        {error ? <Note text={error} tone="red" icon={Info} /> : null}
      </ScrollView>

      <View style={[styles.bar, shadow.float, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
        <Button label="تأكيد الحجز المبدئي" onPress={submit} loading={create.isPending} />
      </View>
    </KeyboardAvoidingView>
  );
}

function Stepper({ icon, onPress, disabled }: { icon: 'plus' | 'minus'; onPress: () => void; disabled?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const I = icon === 'plus' ? Plus : Minus;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={icon === 'plus' ? 'زيادة العدد' : 'إنقاص العدد'}
      style={({ pressed }) => [styles.stepBtn, { opacity: disabled ? 0.35 : pressed ? 0.7 : 1 }]}
    >
      <I size={16} color={colors.ink} weight="bold" />
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  summary: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  guests: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bar: {
    position: 'absolute',
    bottom: 0,
    start: 0,
    end: 0,
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    paddingHorizontal: space.xl,
    paddingTop: space.md,
  },
}));
