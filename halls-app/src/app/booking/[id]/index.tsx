import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { KeyboardAvoidingView, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/data/api';
import { todayISO } from '@/data/dates';
import { fmtDateLong, fmtPhone, guestsLine, money, relDay } from '@/data/format';
import { useAct, useBooking, useHall, useSession } from '@/data/hooks';
import { ApiError, messageOf, type BookingDetail, type Hall } from '@/data/model';
import { bookingSlot, restOf } from '@/data/slots';
import { GroupDays, Ticket } from '@/features/booking';
import { AwaitingHall } from '@/features/bookingflow/AwaitingHall';
import { BookingHall } from '@/features/bookingflow/BookingHall';
import { FLOW, FlowSteps } from '@/features/bookingflow/FlowSteps';
import { Outcome } from '@/features/bookingflow/Outcome';
import { PayDeposit } from '@/features/bookingflow/PayDeposit';
import { RateBooking } from '@/features/bookingflow/RateBooking';
import { ReceiptSent } from '@/features/bookingflow/ReceiptSent';
import { useOverlays } from '@/state/overlays';
import { AccentScope, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { CheckCircle, Info, Ticket as TicketIcon, Warning } from '@/ui/icons';
import { Card, Divider, Empty, Header, Loading, LoadError, Note, Row } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';
import { customerOnly } from '@/features/customerOnly';

const toBookings = () => router.replace('/(tabs)/bookings');

/** A booking as its customer sees it. What the page offers follows the booking's state. */
function BookingScreen() {
  const colors = useColors();
  const { id, fresh } = useLocalSearchParams<{ id: string; fresh?: string }>();
  const session = useSession();
  const booking = useBooking(session.isMember ? id : undefined);
  const hall = useHall(booking.data?.hallId);
  const back = () => (router.canGoBack() ? router.back() : toBookings());

  let body;
  if (!session.ready) {
    body = <Loading />;
  } else if (!session.isMember) {
    body = session.offline ? (
      <LoadError error={new ApiError('NETWORK', 'تعذّر التحقق من حسابك. تحقق من اتصالك بالإنترنت.')} onRetry={session.refresh} />
    ) : (
      <Empty icon={TicketIcon} title="سجّل دخولك لترى الحجز" text="الحجوزات تظهر لصاحبها فقط. سجّل دخولك بالحساب الذي حجزت به.">
        <Button label="تسجيل الدخول" onPress={() => router.push('/sign-in')} />
      </Empty>
    );
  } else if (booking.data) {
    // The hall is only dressing here: a booking whose hall can no longer be opened still shows.
    body = hall.isPending ? (
      <Loading />
    ) : (
      <AccentScope accent={hall.data?.accent}>
        <BookingBody
          booking={booking.data}
          hall={hall.data}
          // Refused by the server (hidden, or stopped by the app), as opposed to a connection that dropped.
          hallGone={hall.error instanceof ApiError && hall.error.code !== 'NETWORK'}
          fresh={fresh === '1'}
          onRefresh={() => Promise.all([booking.refetch(), hall.refetch()])}
        />
      </AccentScope>
    );
  } else if (booking.isError) {
    body =
      booking.error instanceof ApiError && booking.error.code === 'NOT_FOUND' ? (
        <Empty icon={TicketIcon} title="لم نعثر على هذا الحجز" text="قد يكون الحجز لحساب آخر، أو لم يعد موجوداً.">
          <Button label="حجوزاتي" variant="soft" onPress={toBookings} />
        </Empty>
      ) : (
        <LoadError error={booking.error} onRetry={booking.refetch} />
      );
  } else {
    body = <Loading />;
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
      <Header title="تفاصيل الحجز" onBack={back} />
      {body}
    </KeyboardAvoidingView>
  );
}

type BodyProps = { booking: BookingDetail; hall: Hall | undefined; hallGone: boolean; fresh: boolean; onRefresh: () => Promise<unknown> };

function BookingBody({ booking: b, hall, hallGone, fresh, onRefresh }: BodyProps) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { toast } = useOverlays();
  const cancel = useAct(api.cancelBooking);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  // A new state is a new page: after the receipt is sent the wait for the hall starts at the top.
  useEffect(() => {
    scroll.current?.scrollTo({ y: 0, animated: false });
  }, [b.status]);

  const past = b.date < todayISO();
  const live = b.status === 'tentative' || b.status === 'review' || b.status === 'confirmed';
  const canCancel = b.status === 'tentative' || b.status === 'review';
  const hallName = hall?.name ?? 'صالة';
  const rest = restOf(b) ?? 0;

  const refresh = async () => {
    setRefreshing(true);
    await onRefresh().catch(() => {});
    setRefreshing(false);
  };

  const toHall = () => (hall ? router.push({ pathname: '/hall/[id]', params: { id: hall.id } }) : router.replace('/(tabs)'));

  const doCancel = async () => {
    setCancelError(null);
    try {
      await cancel.mutateAsync([b.id]);
      setConfirmCancel(false);
      toast('أُلغي الحجز');
    } catch (e) {
      setCancelError(messageOf(e));
      // The booking may have moved on while the sheet was open (the hall answered, the hold ran out).
      void onRefresh().catch(() => {});
    }
  };

  return (
    <>
      <ScrollView
        ref={scroll}
        contentContainerStyle={{ padding: space.xl, paddingTop: space.sm, gap: space.xl, paddingBottom: space.xxxl + insets.bottom }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} />}
      >
        {fresh && b.status === 'tentative' ? (
          <Note tone="green" icon={CheckCircle} text="حُفظ الموعد باسمك مبدئياً. حوّل العربون وأرسل الإيصال قبل انتهاء المهلة ليصير طلباً عند الصالة." />
        ) : null}

        {b.status === 'tentative' || b.status === 'review' || b.status === 'confirmed' ? (
          <FlowSteps at={b.status === 'tentative' ? FLOW.transfer : b.status === 'review' ? FLOW.awaiting : FLOW.accepted} />
        ) : null}
        <Ticket booking={b} hallName={hallName} />
        <GroupDays booking={b} />

        {b.status === 'tentative' && hallGone ? (
          <Note tone="amber" icon={Warning} text="هذه الصالة غير متاحة في التطبيق حالياً، وقد لا يُقبل إيصالك. لا تحوّل العربون قبل أن تعود الصالة إلى التطبيق." />
        ) : null}
        {b.status === 'tentative' ? <PayDeposit booking={b} onRebook={toHall} /> : null}

        {b.status === 'review' ? <AwaitingHall booking={b} hall={hall} onRefused={() => void onRefresh().catch(() => {})} /> : null}

        {b.status === 'confirmed' ? (
          <View style={{ gap: space.md }}>
            <Note
              tone="green"
              icon={CheckCircle}
              text={
                past
                  ? 'قبلت الصالة هذا الحجز وأقيمت المناسبة في موعدها. نتمنى أن تكون ليلة سعيدة.'
                  : `قبلت الصالة حجزك، والموعد محفوظ لك: ${fmtDateLong(b.date)} (${relDay(b.date)}).`
              }
            />
            {past ? <RateBooking booking={b} /> : null}
          </View>
        ) : null}

        {live ? null : <Outcome booking={b} hall={hall} />}

        {live ? (
          <Card style={{ gap: 2 }}>
            {b.listPrice && b.listPrice > b.price ? <Row label="السعر قبل العرض" value={money(b.listPrice)} /> : null}
            <Row label={b.group && b.group.days.length > 1 ? `إيجار الصالة · ${b.group.days.length} أيام` : 'إيجار الصالة'} value={money(b.price)} />
            <Row label={b.status === 'confirmed' ? 'العربون المدفوع' : b.status === 'review' ? 'العربون المُرسَل' : 'العربون'} value={money(b.deposit)} />
            {b.account?.extras ? <Row label={b.account.extras > 0 ? 'إضافات على الحجز' : 'خصم من الصالة'} value={money(Math.abs(b.account.extras))} /> : null}
            {b.account?.paid ? <Row label={b.account.paid > 0 ? 'ما دفعته بعد العربون' : 'ما أرجعته لك الصالة'} value={money(Math.abs(b.account.paid))} /> : null}
            <Divider style={{ marginVertical: 6 }} />
            {rest > 0 ? (
              <Row label={past ? 'الباقي، يُسدَّد للصالة' : 'الباقي تسدّده للصالة'} value={money(rest)} strong />
            ) : rest < 0 ? (
              <Row label="لك عند الصالة" value={money(-rest)} strong />
            ) : (
              <Row label="الباقي" value="لا شيء، سدّدت المبلغ كاملاً" strong />
            )}
          </Card>
        ) : null}

        <BookingHall
          hall={hall}
          hallId={b.hallId}
          bookingId={b.id}
          // While the hall has yet to answer the number sits right under the wait, in AwaitingHall;
          // with a deposit owed, beside the words about it, in Outcome.
          contact={(live && b.status !== 'review') || !!b.refundedAt}
          directions={b.status === 'confirmed' && !past}
        />

        {b.status === 'confirmed' || (!live && b.receipt) ? <ReceiptSent booking={b} /> : null}

        <Card style={{ gap: 2 }}>
          <Row label="التاريخ" value={fmtDateLong(b.date)} />
          <Row label="الوقت" value={bookingSlot(b)} />
          {b.eventType ? <Row label="المناسبة" value={b.eventType} /> : null}
          {guestsLine(b) ? <Row label="الضيوف" value={guestsLine(b)} /> : null}
          <Row label="باسم" value={b.customerName} />
          <Row label="الهاتف" value={fmtPhone(b.customerPhone)} />
          {b.notes ? (
            <View style={{ paddingTop: 6 }}>
              <T v="small" color="ink2">
                ملاحظاتك للصالة
              </T>
              <T v="body">{b.notes}</T>
            </View>
          ) : null}
        </Card>

        {b.status === 'confirmed' && !past ? (
          <View style={{ gap: 4 }}>
            <T v="h3">الإلغاء وتغيير الموعد</T>
            <T v="small" color="ink2">
              الحجز المؤكد لا يُلغى من التطبيق. لإلغائه أو تغيير موعده تواصل مع الصالة مباشرة. العربون لا يُرجَع بعد التأكيد إلا إذا وافقت الصالة.
            </T>
            {hall?.cancellation ? (
              <T v="small" color="ink2">
                سياسة الصالة: {hall.cancellation}
              </T>
            ) : null}
          </View>
        ) : null}

        {live ? null : <Button label={hall ? 'احجز موعداً آخر في هذه الصالة' : 'تصفّح الصالات'} onPress={toHall} />}
        {canCancel ? (
          <Button
            label="إلغاء الحجز"
            variant="ghost"
            onPress={() => {
              setCancelError(null);
              setConfirmCancel(true);
            }}
          />
        ) : null}
      </ScrollView>

      <Sheet visible={confirmCancel} onClose={() => setConfirmCancel(false)} title="إلغاء الحجز؟">
        <View style={{ gap: space.lg }}>
          <T v="body" color="ink2">
            {b.status === 'review'
              ? `أرسلتَ إيصال العربون لهذا الحجز. إذا ألغيته الآن يعود موعد ${fmtDateLong(b.date)} متاحاً لغيرك، ويُسجَّل على الصالة أن تُرجع إليك العربون (${money(b.deposit)}).`
              : `يعود موعد ${fmtDateLong(b.date)} متاحاً لغيرك فوراً. لم تُرسل إيصال العربون، فلا شيء يُستردّ.`}
          </T>
          {cancelError ? <Note tone="red" icon={Info} text={cancelError} /> : null}
          <View style={{ gap: space.sm }}>
            <Button label="نعم، ألغِ الحجز" variant="danger" loading={cancel.isPending} onPress={doCancel} />
            <Button label="تراجع" variant="ghost" onPress={() => setConfirmCancel(false)} />
          </View>
        </View>
      </Sheet>
    </>
  );
}

export default customerOnly(BookingScreen);
