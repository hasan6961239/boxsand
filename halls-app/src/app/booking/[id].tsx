import * as ImagePicker from 'expo-image-picker';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Linking, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/data/api';
import { todayISO } from '@/data/dates';
import { fmtDateLong, fmtPhone, intlPhone, money } from '@/data/format';
import { useAct, useBooking, useHall } from '@/data/hooks';
import type { Booking, Hall } from '@/data/types';
import { PaymentCard, Progress, slotOf, slotText, Ticket, useRemaining } from '@/features/booking';
import { PhotoView } from '@/features/hall';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import {
  CheckCircle,
  ClockCountdown,
  Hourglass,
  ImageIcon,
  Info,
  NavigationArrow,
  Phone,
  Receipt,
  Star,
  WhatsappLogo,
  XCircle,
} from '@/ui/icons';
import { Card, Divider, Field, Header, Note, Row } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

export default function BookingScreen() {
  const colors = useColors();
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const insets = useSafeAreaInsets();
  const booking = useBooking(id);
  const hall = useHall(booking.data?.hallId);
  const { toast } = useOverlays();
  const cancel = useAct(api.cancelBooking);
  const [confirmCancel, setConfirmCancel] = useState(false);

  if (booking.isError) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg }}>
        <Header title="تفاصيل الحجز" />
        <View style={{ padding: space.xl }}>
          <Note tone="red" icon={Info} text={booking.error instanceof Error ? booking.error.message : 'تعذّر عرض الحجز.'} />
        </View>
      </View>
    );
  }
  if (!booking.data || !hall.data) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  const b = booking.data;
  const h = hall.data;
  const past = b.date < todayISO();
  const canCancel = b.status === 'tentative' || b.status === 'review';

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
      <Header title="تفاصيل الحجز" onBack={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/bookings'))} />
      <ScrollView
        contentContainerStyle={{ padding: space.xl, paddingTop: space.sm, gap: space.xl, paddingBottom: space.xxxl + insets.bottom }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {fresh && b.status === 'tentative' ? (
          <Note tone="green" icon={CheckCircle} text="تم حفظ الموعد باسمك. بقيت خطوة واحدة: تحويل العربون ورفع الإيصال." />
        ) : null}

        <Ticket booking={b} hall={h} />
        <Progress status={b.status} />

        {b.status === 'tentative' ? <PayDeposit booking={b} hall={h} /> : null}

        {b.status === 'review' ? (
          <View style={{ gap: space.md }}>
            <Note
              tone="brass"
              icon={Hourglass}
              text="وصل إيصالك إلى الصالة وهو قيد المراجعة. سيصلك إشعار فور التأكيد، وتواصل مع الصالة مباشرة إذا تأخر الرد."
            />
            <ReceiptSummary booking={b} hall={h} />
          </View>
        ) : null}

        {b.status === 'confirmed' ? (
          <View style={{ gap: space.md }}>
            <Note
              tone="green"
              icon={CheckCircle}
              text={past ? 'تمت المناسبة. نتمنى أن تكون ليلة سعيدة.' : `حجزك مؤكد. موعدكم ${fmtDateLong(b.date)}.`}
            />
            {past ? <RateBooking booking={b} /> : null}
          </View>
        ) : null}

        {b.status === 'rejected' ? (
          <Note tone="red" icon={XCircle} text={b.decisionNote ?? 'لم تتمكن الصالة من تأكيد هذا الحجز. تواصل معهم لمعرفة السبب.'} />
        ) : null}
        {b.status === 'expired' ? (
          <Note icon={ClockCountdown} text="انتهت مهلة الحجز المبدئي قبل وصول العربون، وأصبح اليوم متاحاً للحجز من جديد." />
        ) : null}
        {b.status === 'cancelled' ? <Note icon={XCircle} text={b.decisionNote ?? 'أُلغي هذا الحجز.'} /> : null}

        <Card style={{ gap: 2 }}>
          <Row label="إيجار الصالة" value={money(b.price)} />
          <Row label={b.status === 'confirmed' ? 'العربون المدفوع' : 'العربون'} value={money(b.deposit)} />
          <Divider style={{ marginVertical: 6 }} />
          <Row label="الباقي يُدفع للصالة" value={money(b.price - b.deposit)} strong />
        </Card>

        <Card style={{ gap: 2 }}>
          <Row label="التاريخ" value={fmtDateLong(b.date)} />
          <Row label="الفترة" value={slotText(slotOf(h, b.slotId))} />
          <Row label="باسم" value={b.customerName} />
          <Row label="الهاتف" value={fmtPhone(b.customerPhone)} />
          {b.notes ? (
            <View style={{ paddingTop: 6 }}>
              <T v="small" color="ink2">
                ملاحظات
              </T>
              <T v="body">{b.notes}</T>
            </View>
          ) : null}
        </Card>

        <View style={{ gap: space.sm }}>
          <T v="h2">التواصل مع الصالة</T>
          <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
            <Button label="اتصال" variant="outline" size="md" full={false} icon={Phone} onPress={() => Linking.openURL(`tel:+${intlPhone(h.phone)}`)} />
            {h.whatsapp ? (
              <Button label="واتساب" variant="outline" size="md" full={false} icon={WhatsappLogo} onPress={() => Linking.openURL(`https://wa.me/${intlPhone(h.whatsapp!)}`)} />
            ) : null}
            <Button
              label="الموقع"
              variant="outline"
              size="md"
              full={false}
              icon={NavigationArrow}
              onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${h.name} ${h.area} مصراتة`)}`)}
            />
          </View>
        </View>

        {b.status === 'rejected' || b.status === 'expired' || b.status === 'cancelled' ? (
          <Button label="اختر موعداً آخر" onPress={() => router.push(`/hall/${h.id}`)} />
        ) : null}
        {canCancel ? <Button label="إلغاء الحجز" variant="ghost" onPress={() => setConfirmCancel(true)} /> : null}
        {b.status === 'confirmed' && !past ? (
          <T v="small" color="ink3" center>
            لإلغاء حجز مؤكد أو تغيير موعده تواصل مع الصالة مباشرة.
          </T>
        ) : null}
      </ScrollView>

      <Sheet visible={confirmCancel} onClose={() => setConfirmCancel(false)} title="إلغاء الحجز؟">
        <T v="body" color="ink2" style={{ marginBottom: space.xl }}>
          سيصبح يوم {fmtDateLong(b.date)} متاحاً لغيرك فوراً.
          {b.status === 'review' ? ' إذا كنت حوّلت العربون فعلاً، تواصل مع الصالة لاسترداده.' : ''}
        </T>
        <View style={{ gap: space.sm }}>
          <Button
            label="نعم، ألغِ الحجز"
            variant="danger"
            loading={cancel.isPending}
            onPress={async () => {
              try {
                await cancel.mutateAsync([b.id]);
                setConfirmCancel(false);
                toast('أُلغي الحجز');
              } catch (e) {
                setConfirmCancel(false);
                toast(e instanceof Error ? e.message : 'تعذّر الإلغاء');
              }
            }}
          />
          <Button label="تراجع" variant="ghost" onPress={() => setConfirmCancel(false)} />
        </View>
      </Sheet>
    </KeyboardAvoidingView>
  );
}

/** Step two of the journey: where to send the deposit, and proof that it was sent. */
function PayDeposit({ booking, hall }: { booking: Booking; hall: Hall }) {
  const colors = useColors();
  const styles = useStyles();
  const remaining = useRemaining(booking.expiresAt);
  const submit = useAct(api.submitReceipt);
  const { toast } = useOverlays();
  const [methodId, setMethodId] = useState(hall.payments[0]?.id);
  const [reference, setReference] = useState('');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pick = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.6 });
    if (!res.canceled && res.assets[0]) setImageUri(res.assets[0].uri);
  };

  const send = async () => {
    setError(null);
    try {
      await submit.mutateAsync([booking.id, { reference, imageUri: imageUri ?? undefined, methodId }]);
      toast('أُرسل الإيصال إلى الصالة');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذّر إرسال الإيصال.');
    }
  };

  return (
    <View style={{ gap: space.lg }}>
      <View style={styles.hold}>
        <ClockCountdown size={26} color={colors.amber} weight="bold" />
        <View style={{ flex: 1 }}>
          <T v="small" color="amber">
            باقٍ على انتهاء المهلة
          </T>
          <T v="h2" color="amber">
            {remaining}
          </T>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <T v="small" color="amber">
            العربون
          </T>
          <T v="h2" color="amber">
            {money(booking.deposit)}
          </T>
        </View>
      </View>

      <View style={{ gap: space.md }}>
        <T v="h2">أولاً: حوّل العربون</T>
        <T v="small" color="ink2">
          حوّل المبلغ إلى أحد حسابات الصالة، واذكر رقم الحجز {booking.code} في البيان إن أمكن.
        </T>
        {hall.payments.map((m) => (
          <PaymentCard key={m.id} method={m} selected={hall.payments.length > 1 && methodId === m.id} onSelect={hall.payments.length > 1 ? () => setMethodId(m.id) : undefined} />
        ))}
      </View>

      <View style={{ gap: space.md }}>
        <T v="h2">ثانياً: ارفع إثبات التحويل</T>
        <Field
          label="رقم الحوالة أو المرجع"
          icon={Receipt}
          value={reference}
          onChangeText={setReference}
          placeholder="كما يظهر في إشعار المصرف"
          keyboardType="number-pad"
        />
        {imageUri ? (
          <View style={styles.attached}>
            <PhotoView photo={imageUri} style={styles.thumb} />
            <View style={{ flex: 1 }}>
              <T v="bodyM">صورة الإيصال مرفقة</T>
              <Pressable onPress={pick} hitSlop={8} accessibilityRole="button">
                <T v="small" color="primaryText">
                  تغيير الصورة
                </T>
              </Pressable>
            </View>
            <Pressable onPress={() => setImageUri(null)} hitSlop={10} accessibilityRole="button" accessibilityLabel="إزالة الصورة">
              <XCircle size={22} color={colors.ink3} weight="fill" />
            </Pressable>
          </View>
        ) : (
          <Pressable onPress={pick} accessibilityRole="button" style={({ pressed }) => [styles.upload, { opacity: pressed ? 0.7 : 1 }]}>
            <ImageIcon size={22} color={colors.primaryText} />
            <T v="bodyM" color="primaryText">
              إرفاق صورة الإيصال
            </T>
          </Pressable>
        )}
        {error ? <Note text={error} tone="red" icon={Info} /> : null}
        <Button label="إرسال الإيصال للصالة" onPress={send} loading={submit.isPending} disabled={!reference.trim() && !imageUri} />
      </View>
    </View>
  );
}

function ReceiptSummary({ booking, hall }: { booking: Booking; hall: Hall }) {
  const r = booking.receipt;
  if (!r) return null;
  const method = hall.payments.find((m) => m.id === r.methodId);
  return (
    <Card style={{ gap: 2 }}>
      {method ? <Row label="حُوّل إلى" value={method.provider} /> : null}
      {r.reference ? <Row label="رقم الحوالة" value={r.reference} /> : null}
      {r.imageUri ? (
        <View style={{ paddingTop: 8, gap: 6 }}>
          <T v="small" color="ink2">
            صورة الإيصال
          </T>
          <PhotoView photo={r.imageUri} style={{ height: 160, borderRadius: radius.md }} />
        </View>
      ) : null}
    </Card>
  );
}

/** Stars only: a verified rating without free text keeps the stores' user-content rules out of scope. */
function RateBooking({ booking }: { booking: Booking }) {
  const colors = useColors();
  const rate = useAct(api.rateBooking);
  const { toast } = useOverlays();
  const current = booking.rating ?? 0;
  return (
    <Card style={{ gap: space.sm, alignItems: 'center' }}>
      <T v="h3">{current ? 'تقييمك للصالة' : 'كيف كانت الصالة؟'}</T>
      <View style={{ flexDirection: 'row', gap: 6 }}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable
            key={n}
            hitSlop={4}
            accessibilityRole="button"
            accessibilityLabel={`${n} من 5`}
            onPress={async () => {
              await rate.mutateAsync([booking.id, n]);
              toast('شكراً لتقييمك');
            }}
          >
            <Star size={34} color={n <= current ? colors.brass : colors.sandDeep} weight="fill" />
          </Pressable>
        ))}
      </View>
    </Card>
  );
}

const useStyles = makeStyles((colors) => ({
  hold: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.amberSoft,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  upload: {
    height: 64,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderStyle: 'dashed',
    borderColor: colors.primary,
    backgroundColor: colors.primarySoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  attached: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 10,
  },
  thumb: { width: 56, height: 56, borderRadius: radius.sm },
}));
