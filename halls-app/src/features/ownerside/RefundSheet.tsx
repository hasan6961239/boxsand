import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/data/api';
import { fmtDate, money } from '@/data/format';
import { useAct } from '@/data/hooks';
import { messageOf, type Booking } from '@/data/model';
import { useOverlays } from '@/state/overlays';
import { space } from '@/theme';
import { Button } from '@/ui/Button';
import { Info } from '@/ui/icons';
import { Note, Row, Segmented } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';
import { useSheetTarget } from './useSheetTarget';

/** Asks once more before the hall records what became of a deposit: the customer is told, and it cannot be taken back. */
export function RefundSheet({ booking, onClose }: { booking: Booking | null; onClose: () => void }) {
  const s = useSheetTarget(booking);
  return s.shown ? <RefundForm key={s.round} booking={s.shown} visible={s.open} onClose={onClose} /> : null;
}

/**
 * `gave`: the money went back. `missing`: it never came, so nothing is owed;
 * only for a booking the hall never confirmed, as confirming takes the deposit.
 */
type Way = 'gave' | 'missing';

function RefundForm({ booking: b, visible, onClose }: { booking: Booking; visible: boolean; onClose: () => void }) {
  const { toast } = useOverlays();
  const refund = useAct(api.markRefunded);
  const never = useAct(api.markMissing);
  const [way, setWay] = useState<Way>('gave');
  const [error, setError] = useState<string | null>(null);
  // Fixed when the sheet opens: once it is recorded, the booking underneath changes.
  const [mayMiss] = useState(b.refundDue && !b.confirmedAt);
  const missing = way === 'missing';
  const busy = refund.isPending || never.isPending;

  const confirm = async () => {
    setError(null);
    try {
      await (missing ? never : refund).mutateAsync([b.id]);
      toast(missing ? 'سُجّل أن العربون لم يصل' : 'سُجّل إرجاع العربون');
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="العربون"
      footer={
        <View style={{ gap: space.sm }}>
          <Button label={missing ? 'لم يصل العربون إلى حسابنا' : 'نعم، أرجعتُ العربون'} onPress={confirm} loading={busy} />
          <Button label="ليس الآن" variant="ghost" onPress={onClose} disabled={busy} />
        </View>
      }
    >
      <View style={{ gap: space.md, paddingBottom: space.sm }}>
        {mayMiss ? (
          <Segmented
            value={way}
            onChange={setWay}
            options={[
              { value: 'gave', label: 'أرجعناه' },
              { value: 'missing', label: 'لم يصلنا' },
            ]}
          />
        ) : null}
        <T v="body" color="ink2">
          {missing
            ? 'راجع كشف الحساب أولاً. يُشطب الدَّين عن الصالة، ويصل الزبون إشعار بأن المبلغ لم يصل، ليتواصل معكم بالإيصال إن كان قد حوّله.'
            : 'سجّل الإرجاع بعد أن يصل المبلغ إلى الزبون فعلاً. يصله إشعار بأن الصالة أرجعت إليه العربون، ولا يمكن التراجع عن التسجيل بعد ذلك.'}
        </T>
        <View>
          <Row label="الزبون" value={b.customerName} />
          <Row label="الحجز" value={`${b.code} · ${fmtDate(b.date)}`} />
          {missing && b.receipt?.reference ? <Row label="رقم الحوالة في الإيصال" value={b.receipt.reference} /> : null}
          <Row label={missing ? 'العربون الذي لم يصل' : 'العربون المُرجَع'} value={money(b.deposit)} strong />
        </View>
        {error ? <Note text={error} tone="red" icon={Info} /> : null}
      </View>
    </Sheet>
  );
}
