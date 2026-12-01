import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/data/api';
import { todayISO } from '@/data/dates';
import { fmtDateLong, fmtPhone, money } from '@/data/format';
import { useAct, useBooking, useHall } from '@/data/hooks';
import { slotOf, slotText, Ticket, useRemaining } from '@/features/booking';
import { PhotoView } from '@/features/hall';
import { ContactButtons } from '@/features/owner';
import { useOverlays } from '@/state/overlays';
import { radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { ClockCountdown, Info, Receipt } from '@/ui/icons';
import { Card, Divider, Field, Header, Note, Row } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

type Pending = { decision: 'reject' | 'cancel'; title: string; hint: string; action: string } | null;

export default function OwnerBooking() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const booking = useBooking(id);
  const hall = useHall(booking.data?.hallId);
  const decide = useAct(api.decideBooking);
  const { toast } = useOverlays();
  const remaining = useRemaining(booking.data?.status === 'tentative' ? booking.data.expiresAt : null);
  const [pending, setPending] = useState<Pending>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  if (!booking.data || !hall.data) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  const b = booking.data;
  const h = hall.data;
  const method = h.payments.find((m) => m.id === b.receipt?.methodId);
  const upcoming = b.date >= todayISO();

  const run = async (decision: 'confirm' | 'reject' | 'cancel', text?: string) => {
    setError(null);
    try {
      await decide.mutateAsync([b.id, decision, text]);
      setPending(null);
      setNote('');
      toast(decision === 'confirm' ? 'تم تأكيد الحجز وإشعار الزبون' : decision === 'reject' ? 'رُفض الحجز وأُشعر الزبون' : 'أُلغي الحجز');
      if (decision !== 'confirm') router.back();
    } catch (e) {
      setPending(null);
      setError(e instanceof Error ? e.message : 'تعذّر تنفيذ الإجراء.');
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="حجز" />
      <ScrollView contentContainerStyle={{ padding: space.xl, paddingTop: space.sm, gap: space.xl, paddingBottom: space.xxxl + insets.bottom }} showsVerticalScrollIndicator={false}>
        <Ticket booking={b} hall={h} />

        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <T v="caption" color="ink3">
              {b.source === 'manual' ? 'زبون (حجز يدوي)' : 'زبون عبر التطبيق'}
            </T>
            <T v="h2" numberOfLines={1}>
              {b.customerName}
            </T>
            <T v="small" color="ink2">
              {fmtPhone(b.customerPhone)}
            </T>
          </View>
          <ContactButtons phone={b.customerPhone} />
        </Card>

        {b.status === 'tentative' && remaining ? (
          <Note tone="amber" icon={ClockCountdown} text={`لم يصل إيصال العربون بعد. تنتهي المهلة خلال ${remaining} ويُلغى الحجز تلقائياً.`} />
        ) : null}

        {b.receipt ? (
          <View style={{ gap: space.md }}>
            <T v="h2">إيصال العربون</T>
            <Card style={{ gap: 2 }}>
              <Row label="المبلغ المطلوب" value={money(b.deposit)} strong />
              {method ? <Row label="حُوّل إلى" value={method.provider} /> : null}
              {b.receipt.reference ? <Row label="رقم الحوالة" value={b.receipt.reference} /> : null}
              {b.receipt.imageUri ? <PhotoView photo={b.receipt.imageUri} style={{ height: 220, borderRadius: radius.md, marginTop: 8 }} /> : null}
            </Card>
            {b.status === 'review' ? (
              <Note icon={Receipt} tone="brass" text="طابق رقم الحوالة والمبلغ مع كشف حسابك قبل التأكيد. بعد التأكيد يُحجز اليوم نهائياً ويُشعَر الزبون." />
            ) : null}
          </View>
        ) : null}

        <Card style={{ gap: 2 }}>
          <Row label="التاريخ" value={fmtDateLong(b.date)} />
          <Row label="الفترة" value={slotText(slotOf(h, b.slotId))} />
          <Row label="المناسبة" value={b.guests ? `${b.eventType} · ${b.guests} ضيف` : b.eventType} />
          <Divider style={{ marginVertical: 6 }} />
          <Row label="الإيجار" value={money(b.price)} />
          <Row label="العربون" value={money(b.deposit)} />
          <Row label="الباقي عند الزبون" value={money(b.price - b.deposit)} strong />
          {b.notes ? (
            <View style={{ paddingTop: 8 }}>
              <T v="small" color="ink2">
                ملاحظات الزبون
              </T>
              <T v="body">{b.notes}</T>
            </View>
          ) : null}
        </Card>

        {b.decisionNote ? <Note text={`سبب مسجّل: ${b.decisionNote}`} /> : null}
        {error ? <Note text={error} tone="red" icon={Info} /> : null}

        {b.status === 'review' ? (
          <View style={{ gap: space.sm }}>
            <Button label="تأكيد استلام العربون" onPress={() => run('confirm')} loading={decide.isPending && !pending} />
            <Button
              label="رفض الإيصال"
              variant="danger"
              onPress={() => setPending({ decision: 'reject', title: 'رفض الإيصال', hint: 'يصل السبب إلى الزبون ويعود اليوم متاحاً للحجز.', action: 'رفض وإشعار الزبون' })}
            />
          </View>
        ) : null}
        {b.status === 'tentative' ? (
          <View style={{ gap: space.sm }}>
            <Button label="تأكيد الحجز (استلمت العربون)" onPress={() => run('confirm')} loading={decide.isPending && !pending} />
            <Button
              label="إلغاء الحجز المبدئي"
              variant="danger"
              onPress={() => setPending({ decision: 'cancel', title: 'إلغاء الحجز المبدئي', hint: 'يعود اليوم متاحاً للحجز فوراً.', action: 'إلغاء الحجز' })}
            />
          </View>
        ) : null}
        {b.status === 'confirmed' && upcoming ? (
          <Button
            label="إلغاء الحجز"
            variant="ghost"
            onPress={() => setPending({ decision: 'cancel', title: 'إلغاء حجز مؤكد', hint: 'الزبون دفع العربون. اتفق معه على الاسترداد قبل الإلغاء.', action: 'إلغاء الحجز' })}
          />
        ) : null}
      </ScrollView>

      <Sheet
        visible={!!pending}
        onClose={() => setPending(null)}
        title={pending?.title}
        footer={<Button label={pending?.action ?? ''} variant="danger" loading={decide.isPending} onPress={() => pending && run(pending.decision, note)} />}
      >
        <View style={{ gap: space.lg, paddingBottom: space.sm }}>
          <T v="body" color="ink2">
            {pending?.hint}
          </T>
          <Field label="السبب (يظهر للزبون)" value={note} onChangeText={setNote} placeholder="مثال: لم يصل المبلغ إلى الحساب" multiline maxLength={200} />
        </View>
      </Sheet>
    </View>
  );
}
