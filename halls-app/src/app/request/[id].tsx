import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, RefreshControl, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/data/api';
import { fmtDateLong, fmtPhone, fmtRange, guestsLine, money } from '@/data/format';
import { useAct, useHall, usePriceRequest } from '@/data/hooks';
import { ApiError, messageOf, type PriceRequest } from '@/data/model';
import { momentText } from '@/features/bookingflow/words';
import { DepositChoice, depositError } from '@/features/bookingflow/DepositChoice';
import { customerOnly } from '@/features/customerOnly';
import { useOverlays } from '@/state/overlays';
import { AccentScope, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { CalendarX, CheckCircle, ClockCountdown, Info, Prohibit } from '@/ui/icons';
import { Card, Divider, Empty, Header, Loading, LoadError, Note, Row } from '@/ui/kit';
import { T } from '@/ui/T';

/** A question to a hall about the price of an occasion it does not list, and the booking at the price it answers with. */
function RequestScreen() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const request = usePriceRequest(id);
  const hall = useHall(request.data?.hallId);
  const back = () => (router.canGoBack() ? router.back() : router.replace('/(tabs)/bookings'));
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
      <Header title="طلب سعر" onBack={back} />
      {request.data ? (
        <AccentScope accent={hall.data?.accent}>
          <Body request={request.data} openDeposit={hall.data?.openDeposit === true} onRefresh={() => request.refetch()} />
        </AccentScope>
      ) : request.isError ? (
        request.error instanceof ApiError && request.error.code === 'NOT_FOUND' ? (
          <Empty icon={CalendarX} title="لم نعثر على هذا الطلب" text="ربما أُلغي، أو أُرسل من حساب آخر." />
        ) : (
          <LoadError error={request.error} onRetry={() => request.refetch()} />
        )
      ) : (
        <Loading />
      )}
    </KeyboardAvoidingView>
  );
}

function Body({ request: r, openDeposit, onRefresh }: { request: PriceRequest; openDeposit: boolean; onRefresh: () => Promise<unknown> }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { toast } = useOverlays();
  const book = useAct(api.bookPriceRequest);
  const cancel = useAct(api.cancelPriceRequest);
  const [deposit, setDeposit] = useState('');
  const [touched, setTouched] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const least = r.minDeposit ?? 0;
  const price = r.price ?? 0;
  const wrong = openDeposit ? depositError(deposit, least, price) : undefined;
  const toHall = () => router.push({ pathname: '/hall/[id]', params: { id: r.hallId } });

  const accept = async () => {
    setTouched(true);
    setRefusal(null);
    if (wrong) return toast(wrong);
    try {
      const b = await book.mutateAsync([r.id, openDeposit ? Number(deposit) : undefined]);
      router.replace({ pathname: '/booking/[id]', params: { id: b.id, fresh: '1' } });
    } catch (e) {
      setRefusal(messageOf(e));
    }
  };
  const drop = async () => {
    try {
      await cancel.mutateAsync([r.id]);
      toast('أُلغي الطلب');
      router.replace('/(tabs)/bookings');
    } catch (e) {
      toast(messageOf(e));
    }
  };

  return (
    <ScrollView
      contentContainerStyle={{ padding: space.xl, paddingTop: space.sm, gap: space.lg, paddingBottom: space.xxxl + insets.bottom }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={async () => {
            setRefreshing(true);
            await onRefresh().catch(() => {});
            setRefreshing(false);
          }}
          tintColor={colors.primaryText}
          colors={[colors.primary]}
        />
      }
    >
      {r.status === 'pending' ? (
        <Note icon={ClockCountdown} tone="amber" text="وصل طلبك إلى الصالة، وبانتظار أن تحدّد السعر. يصلك إشعار عند ردّها. الموعد لا يُحفظ لك قبل أن تكمل الحجز." />
      ) : r.status === 'priced' ? (
        <Note icon={CheckCircle} tone="green" text="أرسلت الصالة السعر. أكمل الحجز إن ناسبك." />
      ) : r.status === 'declined' ? (
        <Note icon={Prohibit} tone="red" text={`اعتذرت الصالة عن هذه المناسبة.${r.note ? ` ${r.note}` : ''}`} />
      ) : r.status === 'booked' ? (
        <Note icon={CheckCircle} tone="green" text="حجزت بهذا السعر. تابع حجزك من «حجوزاتي»." />
      ) : (
        <Note icon={Info} text="انتهى هذا الطلب. اختر موعداً من صفحة الصالة وأرسل طلباً جديداً." />
      )}

      <Card style={{ gap: 2 }}>
        <Row label="الصالة" value={r.hallName} />
        <Row label="المناسبة" value={r.eventName} />
        <Row label="التاريخ" value={fmtDateLong(r.date)} />
        <Row label="الوقت" value={[r.slotLabel, fmtRange(r.from, r.to)].filter(Boolean).join(' · ')} />
        {guestsLine(r) ? <Row label="الضيوف" value={guestsLine(r)} /> : null}
        <Row label="باسم" value={r.customerName} />
        <Row label="الهاتف" value={fmtPhone(r.customerPhone)} />
        {r.price !== null ? (
          <>
            <Divider style={{ marginVertical: 6 }} />
            <Row label="سعر الصالة" value={money(price)} strong />
          </>
        ) : null}
      </Card>
      {r.status === 'priced' && r.note ? <Note icon={Info} text={`ملاحظة الصالة: ${r.note}`} /> : null}

      {r.status === 'priced' ? (
        <>
          {openDeposit ? (
            <DepositChoice least={least} total={price} value={deposit} onChange={setDeposit} error={touched ? wrong : undefined} />
          ) : (
            <Card>
              <Row label="العربون، تحوّله بعد هذه الخطوة" value={money(least)} />
            </Card>
          )}
          {refusal ? <Note text={refusal} tone="red" icon={Info} /> : null}
          <Button label="تأكيد الحجز المبدئي" onPress={accept} loading={book.isPending} />
          {r.priceUntil ? (
            <T v="caption" color="ink3" center>
              السعر صالح حتى {momentText(r.priceUntil)}.
            </T>
          ) : null}
        </>
      ) : null}
      {r.status === 'booked' && r.bookingId ? <Button label="فتح الحجز" onPress={() => router.replace({ pathname: '/booking/[id]', params: { id: r.bookingId! } })} /> : null}
      {r.status === 'declined' || r.status === 'expired' ? <Button label="صفحة الصالة" variant="soft" onPress={toHall} /> : null}
      {r.status === 'pending' || r.status === 'priced' ? <Button label="إلغاء الطلب" variant="ghost" onPress={drop} loading={cancel.isPending} /> : null}
    </ScrollView>
  );
}

export default customerOnly(RequestScreen);
