import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/data/api';
import { fmtDate } from '@/data/format';
import { useAct } from '@/data/hooks';
import { messageOf, type ISO, type Period } from '@/data/model';
import { periodLabel } from '@/data/slots';
import { useOverlays } from '@/state/overlays';
import { space } from '@/theme';
import { Button } from '@/ui/Button';
import { Info, Prohibit } from '@/ui/icons';
import { Field, Note } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';
import { useSheetTarget } from './useSheetTarget';

/** One period of a day, or (period null) the whole day. */
export type CloseTarget = { date: ISO; period: Period | null };

/** Takes a day or one of its periods off sale, with a reason the staff can read back later. */
export function CloseSheet({ hallId, target, onClose }: { hallId: string; target: CloseTarget | null; onClose: () => void }) {
  const s = useSheetTarget(target);
  return s.shown ? <CloseForm key={s.round} hallId={hallId} target={s.shown} visible={s.open} onClose={onClose} /> : null;
}

function CloseForm({ hallId, target, visible, onClose }: { hallId: string; target: CloseTarget; visible: boolean; onClose: () => void }) {
  const { toast } = useOverlays();
  const block = useAct(api.setBlock);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const whole = target.period === null;

  const submit = async () => {
    setError(null);
    try {
      await block.mutateAsync([hallId, target.date, target.period?.id ?? null, true, reason.trim() || undefined]);
      toast(whole ? 'أُغلق اليوم أمام الحجز' : 'أُغلقت الفترة أمام الحجز');
      onClose();
    } catch (e) {
      // The server refuses to close time that still has a booking, and says so.
      setError(messageOf(e));
    }
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={whole ? 'إغلاق اليوم' : 'إغلاق الفترة'}
      footer={<Button label="إغلاق أمام الحجز" icon={Prohibit} variant="dark" onPress={submit} loading={block.isPending} />}
    >
      <View style={{ gap: space.lg, paddingBottom: space.sm }}>
        <View style={{ gap: 2 }}>
          <T v="h3">{whole ? fmtDate(target.date) : `${fmtDate(target.date)} · ${periodLabel(target.period!)}`}</T>
          <T v="small" color="ink2">
            {whole ? 'لن يستطيع الزبائن حجز أي وقت في هذا اليوم.' : 'لن يستطيع الزبائن حجز هذه الفترة في هذا اليوم.'} تستطيع فتحه من التقويم متى شئت.
          </T>
        </View>
        <Field
          label="السبب (اختياري، لا يراه الزبائن)"
          value={reason}
          onChangeText={setReason}
          placeholder="مثال: صيانة، مناسبة خاصة"
          maxLength={100}
        />
        {error ? <Note text={error} tone="red" icon={Info} /> : null}
      </View>
    </Sheet>
  );
}
