import { View } from 'react-native';

import { fmtDate, money } from '@/data/format';
import type { BookingDetail, Hall } from '@/data/model';
import { closedByText, RefundTag } from '@/features/booking';
import { HallContact } from '@/features/HallContact';
import { space } from '@/theme';
import { ClockCountdown, XCircle } from '@/ui/icons';
import { Card, Note } from '@/ui/kit';
import { T } from '@/ui/T';
import { dayOfMoment, unbroken } from './words';

/** What the server writes when the hall gives no reason of its own (server/src/bookings.ts). */
const NEVER_CAME = 'لم يصل العربون إلى حساب الصالة.';

/** What ended the booking, said to the customer. */
function ending(b: BookingDetail): string {
  if (b.status === 'expired') return 'انتهت مهلة تحويل العربون قبل أن يصل إيصالك، فعاد الموعد متاحاً للحجز. لم يُسجَّل لك أي عربون على هذا الحجز.';
  if (b.status === 'rejected') return `${closedByText(b)}. لم تقبل الصالة هذا الحجز، وعاد الموعد متاحاً.`;
  if (b.closedBy === 'customer') return b.receipt ? 'ألغيتَ هذا الحجز بعد إرسال إيصال العربون.' : 'ألغيتَ هذا الحجز قبل تحويل العربون.';
  // By the hall, or by the app when the hall let its time run out.
  return `${closedByText(b)}.`;
}

/**
 * A booking that is over without having taken place: what happened, who ended
 * it, and where the deposit stands if one was sent.
 */
export function Outcome({ booking: b, hall }: { booking: BookingDetail; hall: Hall | undefined }) {
  // The system's own note only repeats what closedByText already says; the server's own words for a missing deposit are said below.
  const hallNote = b.closedBy === 'hall' && !(b.depositMissing && b.decisionNote === NEVER_CAME) ? b.decisionNote : null;
  return (
    <View style={{ gap: space.md }}>
      <Note tone={b.status === 'rejected' ? 'red' : 'neutral'} icon={b.status === 'expired' ? ClockCountdown : XCircle} text={ending(b)} />

      {hallNote ? (
        <Card style={{ gap: 2 }}>
          <T v="small" color="ink2">
            ما كتبته الصالة
          </T>
          <T v="body">{hallNote}</T>
        </Card>
      ) : null}

      {b.refundDue ? (
        <Card style={{ gap: space.md }}>
          <View style={{ gap: 6 }}>
            <RefundTag booking={b} />
            <T v="h3">على الصالة أن تُرجع إليك العربون: {money(b.deposit)}</T>
            <T v="small" color="ink2">
              أرسلتَ العربون ولم يتم الحجز، فهو دَين لك على الصالة حتى تسجّل أنها أرجعته. إن تأخرت فتواصل معها واذكر رقم الحجز {unbroken(b.code)}.
            </T>
          </View>
          <HallContact hallId={b.hallId} bookingId={b.id} hasWhatsapp={hall?.hasWhatsapp} />
        </Card>
      ) : b.refundedAt ? (
        <Card style={{ gap: 6 }}>
          <RefundTag booking={b} />
          <T v="h3">سجّلت الصالة أنها أرجعت إليك العربون</T>
          <T v="small" color="ink2">
            {money(b.deposit)}، يوم {fmtDate(dayOfMoment(b.refundedAt))}. إن لم يصلك المبلغ فتواصل مع الصالة واذكر رقم الحجز {unbroken(b.code)}.
          </T>
        </Card>
      ) : b.depositMissing ? (
        <Card style={{ gap: space.md }}>
          <View style={{ gap: 6 }}>
            <RefundTag booking={b} />
            <T v="h3">تقول الصالة إن العربون لم يصل إلى حسابها</T>
            <T v="small" color="ink2">
              إن كنت قد حوّلت {money(b.deposit)} فتواصل مع الصالة ومعك الإيصال، واذكر رقم الحجز {unbroken(b.code)}.
            </T>
          </View>
          <HallContact hallId={b.hallId} bookingId={b.id} hasWhatsapp={hall?.hasWhatsapp} />
        </Card>
      ) : b.depositKept ? (
        <Card style={{ gap: space.md }}>
          <View style={{ gap: 6 }}>
            <RefundTag booking={b} />
            <T v="h3">العربون لا يُرجَع بعد تأكيد الحجز</T>
            <T v="small" color="ink2">
              أُلغي الحجز بعد أن أكّدته الصالة، فيبقى العربون ({money(b.deposit)}) عندها. لأي استفسار تواصل معها واذكر رقم الحجز {unbroken(b.code)}.
            </T>
          </View>
          <HallContact hallId={b.hallId} bookingId={b.id} hasWhatsapp={hall?.hasWhatsapp} />
        </Card>
      ) : null}
    </View>
  );
}
