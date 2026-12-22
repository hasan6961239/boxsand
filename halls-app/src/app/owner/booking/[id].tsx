import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { todayISO } from '@/data/dates';
import { fmtDateLong, fmtPhone, guestsLine, money, relDay } from '@/data/format';
import { useBooking, useSession } from '@/data/hooks';
import { ApiError, type BookingDetail } from '@/data/model';
import { bookingSlot, restOf } from '@/data/slots';
import { closedByText, GroupDays, RefundTag, Ticket, useRemaining } from '@/features/booking';
import { ContactButtons } from '@/features/owner';
import { Banner } from '@/features/ownerside/Banner';
import { DecisionSheet, type Decision } from '@/features/ownerside/DecisionSheet';
import { ReceiptCard } from '@/features/ownerside/ReceiptCard';
import { RefundSheet } from '@/features/ownerside/RefundSheet';
import { isOver, momentText } from '@/features/ownerside/words';
import { AccountCard, useAccountsShown } from '@/features/accounts/AccountCard';
import { FoodCard } from '@/features/food/FoodCard';
import { Crew } from '@/features/staff/Crew';
import { makeStyles, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { BellRinging, CheckCircle, ClockCountdown, HandCoins, ListChecks, XCircle } from '@/ui/icons';
import { Card, Divider, Empty, Header, Loading, LoadError, Note, Row } from '@/ui/kit';
import { T } from '@/ui/T';

const toBookings = () => router.replace('/owner/bookings');

/** One booking as the hall's staff see it: who, when, what was paid, and the answer the hall gives. */
export default function OwnerBooking() {
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const booking = useBooking(id);
  const back = () => (router.canGoBack() ? router.back() : toBookings());

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="تفاصيل الحجز" onBack={back} />
      {booking.data ? (
        <Body booking={booking.data} onRefresh={() => booking.refetch()} />
      ) : booking.isError ? (
        booking.error instanceof ApiError && booking.error.code === 'NOT_FOUND' ? (
          <Empty icon={ListChecks} title="لم نعثر على هذا الحجز" text="قد يكون الحجز لصالة أخرى، أو لم يعد موجوداً.">
            <Button label="كل الحجوزات" variant="soft" onPress={toBookings} />
          </Empty>
        ) : (
          <LoadError error={booking.error} onRetry={() => void booking.refetch()} />
        )
      ) : (
        <Loading />
      )}
    </View>
  );
}

function Body({ booking: b, onRefresh }: { booking: BookingDetail; onRefresh: () => Promise<unknown> }) {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const answerLeft = useRemaining(b.status === 'review' ? b.respondBy : null);
  const holdLeft = useRemaining(b.status === 'tentative' ? b.expiresAt : null);
  const [decision, setDecision] = useState<Decision | null>(null);
  const [refunding, setRefunding] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  // Accepting, rejecting, cancelling and refunds are the owner's, or an employee's the owner allowed.
  const answers = useSession().can('decide');
  // With the accounts open, what is left is worked out there, with the food, extras and payments.
  const accounts = useAccountsShown(b.hallId);

  const late = isOver(answerLeft);
  const manual = b.source === 'manual';
  const upcoming = b.date >= todayISO();
  const rest = restOf(b);
  const ended = closedByText(b);
  // The system's own note only repeats what closedByText already says.
  const reason = b.closedBy === 'hall' ? b.decisionNote : null;

  const refresh = async () => {
    setRefreshing(true);
    await onRefresh().catch(() => {});
    setRefreshing(false);
  };

  return (
    <>
      <ScrollView
        contentContainerStyle={{ padding: space.xl, paddingTop: space.sm, gap: space.xl, paddingBottom: b.status === 'review' && answers ? space.xl : space.xxxl + insets.bottom }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} />}
      >
        {/* The ticket's headline is the customer here: the hall's staff know which hall this is. */}
        <Ticket booking={b} hallName={b.customerName} />
        <GroupDays booking={b} />

        {b.status === 'review' ? (
          <Banner
            tone="red"
            icon={BellRinging}
            title={(answers ? 'بانتظار ردّك' : 'بانتظار ردّ الصالة') + (late ? ' · انتهت مهلة الردّ' : answerLeft ? ` · باقي ${answerLeft}` : '')}
            text={
              !answers
                ? 'أرسل الزبون إيصال العربون وينتظر قبول الصالة أو رفضها. الردّ لصاحب الصالة أو لمن أعطاه الصلاحية.'
                : late
                ? 'أرسل الزبون إيصال العربون وانتهت مهلة الردّ عليه. يُلغى الطلب تلقائياً في أي لحظة، ويبقى العربون ديناً على الصالة حتى تُرجعه. ردّ الآن إن أردت قبوله.'
                : `أرسل الزبون إيصال العربون وينتظر جوابك${b.respondBy ? ` قبل ${momentText(b.respondBy)}` : ''}. إن انتهت المهلة دون ردّ يُلغى الطلب تلقائياً، ويبقى العربون ديناً على الصالة حتى تُرجعه.`
            }
          />
        ) : null}

        {b.status === 'tentative' ? (
          <Note
            tone="amber"
            icon={ClockCountdown}
            text={
              manual
                ? `حجز مبدئي أدخلته الصالة. يبقى الموعد محجوزاً${holdLeft ? ` ${holdLeft}` : ''}، ثم يُلغى تلقائياً إن لم تؤكده.`
                : `لم يرسل الزبون إيصال العربون بعد. يبقى الموعد محجوزاً له${holdLeft ? ` ${holdLeft}` : ''}، ثم يُلغى الحجز تلقائياً.`
            }
          />
        ) : null}

        {b.status === 'confirmed' ? (
          <Note
            tone="green"
            icon={CheckCircle}
            text={upcoming ? `حجز مؤكد، والموعد محفوظ للزبون: ${fmtDateLong(b.date)} (${relDay(b.date)}).` : 'حجز مؤكد، وقد مضى موعد المناسبة.'}
          />
        ) : null}

        {ended ? (
          <View style={{ gap: space.md }}>
            <Note tone={b.status === 'rejected' ? 'red' : 'neutral'} icon={b.status === 'expired' ? ClockCountdown : XCircle} text={`${ended}. عاد الموعد متاحاً للحجز.`} />
            {reason ? (
              <Card style={{ gap: 2 }}>
                <T v="small" color="ink2">
                  السبب الذي كتبته الصالة للزبون
                </T>
                <T v="body">{reason}</T>
              </Card>
            ) : null}
          </View>
        ) : null}

        {b.refundDue ? (
          <Banner
            tone="amber"
            icon={HandCoins}
            title={`على الصالة إرجاع العربون: ${money(b.deposit)}`}
            text={
              b.confirmedAt
                ? 'قرّرت الصالة إرجاع العربون لهذا الحجز الملغى. أرجعه إلى الزبون ثم سجّل ذلك هنا ليصله إشعار.'
                : 'حوّل الزبون العربون ولم يتم الحجز، فالمبلغ دَين له على الصالة. أرجعه إليه ثم سجّل ذلك هنا ليصله إشعار. وإن لم يصلكم المبلغ أصلاً فاضغطوا الزر واختاروا «لم يصلنا».'
            }
          >
            {answers ? <Button label="سجّلت إرجاع العربون" variant="dark" size="md" onPress={() => setRefunding(true)} /> : null}
          </Banner>
        ) : b.refundedAt ? (
          <Card style={{ gap: 6 }}>
            <RefundTag booking={b} />
            <T v="h3">سجّلت الصالة أنها أرجعت العربون</T>
            <T v="small" color="ink2">
              {money(b.deposit)}، {momentText(b.refundedAt)}.
            </T>
          </Card>
        ) : b.depositMissing ? (
          <Note text="العربون لم يصل إلى حساب الصالة، فلا شيء عليها إرجاعه. عرف الزبون ذلك، وطُلب منه أن يتواصل معكم بالإيصال إن كان قد حوّله." />
        ) : b.depositKept ? (
          <Card style={{ gap: space.md }}>
            <View style={{ gap: 6 }}>
              <RefundTag booking={b} />
              <T v="h3">العربون باقٍ عند الصالة: {money(b.deposit)}</T>
              <T v="small" color="ink2">
                أُلغي الحجز بعد تأكيده، فلا يُرجَع العربون إلا إذا قرّرت الصالة ذلك.
              </T>
            </View>
            {answers ? <Button label="أرجعنا العربون للزبون" variant="outline" size="md" onPress={() => setRefunding(true)} /> : null}
          </Card>
        ) : null}

        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <T v="caption" color="ink3">
              {manual ? 'زبون أدخلت الصالة حجزه' : 'زبون حجز عبر التطبيق'}
            </T>
            <T v="h2" selectable>
              {fmtPhone(b.customerPhone)}
            </T>
          </View>
          <ContactButtons phone={b.customerPhone} />
        </Card>

        <ReceiptCard booking={b} />
        {b.status === 'review' ? (
          <T v="small" color="ink2">
            طابق رقم الحوالة والمبلغ مع كشف حسابك قبل القبول.
          </T>
        ) : null}

        <Card style={{ gap: 2 }}>
          <Row label="التاريخ" value={fmtDateLong(b.date)} />
          <Row label="الوقت" value={bookingSlot(b)} />
          {b.eventType || guestsLine(b) ? <Row label="المناسبة" value={[b.eventType, guestsLine(b)].filter(Boolean).join(' · ')} /> : null}
          <Divider style={{ marginVertical: 6 }} />
          {b.listPrice && b.listPrice > b.price ? <Row label="قبل العرض" value={money(b.listPrice)} /> : null}
          <Row label={b.group && b.group.days.length > 1 ? `الإيجار · ${b.group.days.length} أيام` : 'الإيجار'} value={money(b.price)} />
          <Row label="العربون" value={money(b.deposit)} />
          {/* Only while the booking stands: nothing is left to pay on one that is over. */}
          {ended || accounts || rest === null ? null : <Row label="الباقي على الزبون" value={money(Math.max(0, rest))} strong />}
          {b.notes ? (
            <View style={{ paddingTop: 8 }}>
              <T v="small" color="ink2">
                {manual ? 'ملاحظات الصالة' : 'ملاحظات الزبون'}
              </T>
              <T v="body">{b.notes}</T>
            </View>
          ) : null}
          <Divider style={{ marginVertical: 6 }} />
          <Row label="أُنشئ الحجز" value={momentText(b.createdAt)} />
        </Card>

        <AccountCard booking={b} />
        <Crew booking={b} />
        <FoodCard booking={b} />

        {answers && b.status === 'tentative' ? (
          <View style={{ gap: space.sm }}>
            <Button label="تأكيد الحجز" icon={CheckCircle} onPress={() => setDecision('confirm')} />
            <T v="caption" color="ink3" center>
              إن دفع الزبون العربون بطريقة أخرى، نقداً مثلاً.
            </T>
            <Button label="إلغاء الحجز المبدئي" variant="danger" onPress={() => setDecision('cancel')} />
          </View>
        ) : null}

        {answers && b.status === 'confirmed' && upcoming ? <Button label="إلغاء الحجز" variant="danger" onPress={() => setDecision('cancel')} /> : null}
      </ScrollView>

      {/* A request that is ringing is answered without scrolling for the buttons. */}
      {answers && b.status === 'review' ? (
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, space.md) }]}>
          <Button label="رفض الطلب" variant="danger" style={{ flex: 1 }} onPress={() => setDecision('reject')} />
          <Button label="قبول وتأكيد الحجز" icon={CheckCircle} style={{ flex: 2 }} onPress={() => setDecision('confirm')} />
        </View>
      ) : null}

      <DecisionSheet booking={b} decision={decision} onClose={() => setDecision(null)} onRefused={() => void onRefresh().catch(() => {})} />
      <RefundSheet booking={refunding ? b : null} onClose={() => setRefunding(false)} />
    </>
  );
}

const useStyles = makeStyles((colors) => ({
  footer: {
    flexDirection: 'row',
    gap: space.sm,
    paddingHorizontal: space.xl,
    paddingTop: space.md,
    backgroundColor: colors.bg,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
}));
