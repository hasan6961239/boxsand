import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/data/api';
import { money } from '@/data/format';
import { useAct } from '@/data/hooks';
import { messageOf, type Booking } from '@/data/model';
import { useOverlays } from '@/state/overlays';
import { space } from '@/theme';
import { Button } from '@/ui/Button';
import { HandCoins, Info } from '@/ui/icons';
import { Field, Note } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';
import { useSheetTarget } from './useSheetTarget';

export type Decision = 'confirm' | 'reject' | 'cancel';

type Words = { title: string; text: string; action: string; done: string; reasonHint?: string; owes: boolean };

/** What each answer means for this booking, in the hall's words. `owes`: the deposit becomes a debt to the customer. */
function wordsFor(b: Booking, decision: Decision): Words {
  const sent = !!b.receipt;
  if (decision === 'confirm') {
    return b.status === 'review'
      ? {
          title: 'قبول الحجز',
          text: `تأكد أولاً من وصول العربون (${money(b.deposit)}) إلى حسابك. بعد القبول يصبح الموعد محجوزاً للزبون ويصله إشعار بالتأكيد.`,
          action: 'نعم، وصل العربون. أكّد الحجز',
          done: 'تم تأكيد الحجز وإشعار الزبون',
          owes: false,
        }
      : {
          title: 'تأكيد الحجز',
          text:
            b.source === 'manual'
              ? 'أكّد الحجز إن استلمتَ العربون من الزبون. يصبح الموعد محجوزاً له نهائياً.'
              : 'لم يرسل الزبون إيصالاً عبر التطبيق. أكّد الحجز إن استلمتَ منه العربون بطريقة أخرى؛ يصبح الموعد محجوزاً له نهائياً ويصله إشعار بالتأكيد.',
          action: 'نعم، استلمتُ العربون. أكّد الحجز',
          done: 'تم تأكيد الحجز',
          owes: false,
        };
  }
  if (decision === 'reject') {
    return {
      title: 'رفض الطلب',
      text: 'يعود الموعد متاحاً للحجز، ويصل الزبون إشعار بالرفض مع السبب إن كتبته. لا يمكن التراجع عن الرفض.',
      action: 'رفض الطلب',
      done: 'رُفض الطلب وأُشعر الزبون',
      reasonHint: 'مثال: لم يصل المبلغ إلى الحساب',
      owes: sent,
    };
  }
  const owes = b.source === 'app' && (sent || b.status === 'confirmed');
  return {
    title: b.status === 'confirmed' ? 'إلغاء حجز مؤكد' : 'إلغاء الحجز',
    text:
      b.source === 'manual'
        ? 'يعود الموعد متاحاً للحجز. هذا حجز أدخلته الصالة، فلا يصل الزبون إشعار: أخبره بنفسك. لا يمكن التراجع عن الإلغاء.'
        : 'يعود الموعد متاحاً للحجز، ويصل الزبون إشعار بالإلغاء مع السبب إن كتبته. لا يمكن التراجع عن الإلغاء.',
    action: 'إلغاء الحجز',
    done: 'أُلغي الحجز',
    reasonHint: 'مثال: عطل طارئ في الصالة',
    owes,
  };
}

/**
 * The step before the hall's answer goes out: what it will do, the reason when
 * the answer is a no, and the deposit that then has to be given back.
 */
export function DecisionSheet({ booking, decision, onClose, onRefused }: { booking: Booking; decision: Decision | null; onClose: () => void; onRefused?: () => void }) {
  const s = useSheetTarget(decision);
  return s.shown ? <DecisionForm key={s.round} booking={booking} decision={s.shown} visible={s.open} onClose={onClose} onRefused={onRefused} /> : null;
}

function DecisionForm({ booking: b, decision, visible, onClose, onRefused }: { booking: Booking; decision: Decision; visible: boolean; onClose: () => void; onRefused?: () => void }) {
  const { toast, celebrate } = useOverlays();
  const decide = useAct(api.decideBooking);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  // Fixed when the sheet opens: once the answer is in, the booking underneath changes state.
  const [w] = useState(() => wordsFor(b, decision));
  const negative = decision !== 'confirm';

  const run = async () => {
    setError(null);
    try {
      await decide.mutateAsync([b.id, decision, negative ? note.trim() || undefined : undefined]);
      toast(w.done);
      onClose();
      if (decision === 'confirm') celebrate('تم الحجز', b.customerName);
    } catch (e) {
      setError(messageOf(e));
      // The booking may have moved on meanwhile (the customer cancelled, the time ran out).
      onRefused?.();
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={w.title}
      footer={
        <View style={{ gap: space.sm }}>
          <Button label={w.action} variant={negative ? 'danger' : 'primary'} onPress={run} loading={decide.isPending} />
          <Button label="رجوع" variant="ghost" onPress={onClose} disabled={decide.isPending} />
        </View>
      }
    >
      <View style={{ gap: space.lg, paddingBottom: space.sm }}>
        <T v="body" color="ink2">
          {w.text}
        </T>
        {w.owes ? (
          <Note
            tone="amber"
            icon={HandCoins}
            text={`الزبون دفع العربون (${money(b.deposit)}). بعد ${decision === 'reject' ? 'الرفض' : 'الإلغاء'} يصبح ديناً عليك حتى تُرجعه إليه وتسجّل ذلك هنا.`}
          />
        ) : null}
        {negative ? (
          <Field label="السبب (اختياري، يصل إلى الزبون)" value={note} onChangeText={setNote} placeholder={w.reasonHint} multiline maxLength={200} />
        ) : null}
        {error ? <Note text={error} tone="red" icon={Info} /> : null}
      </View>
    </Sheet>
  );
}
