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
import { Note, Row } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';
import { useSheetTarget } from './useSheetTarget';

/** Asks once more before the hall records that it gave a deposit back: the customer is told, and it cannot be taken back. */
export function RefundSheet({ booking, onClose }: { booking: Booking | null; onClose: () => void }) {
  const s = useSheetTarget(booking);
  return s.shown ? <RefundForm key={s.round} booking={s.shown} visible={s.open} onClose={onClose} /> : null;
}

function RefundForm({ booking: b, visible, onClose }: { booking: Booking; visible: boolean; onClose: () => void }) {
  const { toast } = useOverlays();
  const refund = useAct(api.markRefunded);
  const [error, setError] = useState<string | null>(null);

  const confirm = async () => {
    setError(null);
    try {
      await refund.mutateAsync([b.id]);
      toast('سُجّل إرجاع العربون');
      onClose();
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title="تسجيل إرجاع العربون"
      footer={
        <View style={{ gap: space.sm }}>
          <Button label="نعم، أرجعتُ العربون" onPress={confirm} loading={refund.isPending} />
          <Button label="ليس بعد" variant="ghost" onPress={onClose} disabled={refund.isPending} />
        </View>
      }
    >
      <View style={{ gap: space.md, paddingBottom: space.sm }}>
        <T v="body" color="ink2">
          سجّل الإرجاع بعد أن يصل المبلغ إلى الزبون فعلاً. يصله إشعار بأن الصالة أرجعت إليه العربون، ولا يمكن التراجع عن التسجيل بعد ذلك.
        </T>
        <View>
          <Row label="الزبون" value={b.customerName} />
          <Row label="الحجز" value={`${b.code} · ${fmtDate(b.date)}`} />
          <Row label="العربون المُرجَع" value={money(b.deposit)} strong />
        </View>
        {error ? <Note text={error} tone="red" icon={Info} /> : null}
      </View>
    </Sheet>
  );
}
