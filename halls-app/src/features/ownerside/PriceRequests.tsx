import { useState } from 'react';
import { View, type ViewStyle } from 'react-native';

import { api } from '@/data/api';
import { fmtDate, fmtPhone, fmtRange, guestsLine, money } from '@/data/format';
import { useAct, useHallPriceRequests, useSession } from '@/data/hooks';
import { messageOf, type PriceRequest } from '@/data/model';
import { NumberField } from '@/features/settings/fields';
import { useOverlays } from '@/state/overlays';
import { space } from '@/theme';
import { Button } from '@/ui/Button';
import { Info } from '@/ui/icons';
import { Card, Field, Note, Row, Tag } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

/** Customers asking the price of an occasion the hall does not list: each is answered with a price or an apology. */
export function PriceRequests({ hallId, style }: { hallId: string; style?: ViewStyle }) {
  const { can } = useSession();
  const { toast } = useOverlays();
  const list = useHallPriceRequests(hallId).data ?? [];
  const answer = useAct(api.answerPriceRequest);
  const [open, setOpen] = useState<{ r: PriceRequest; decline: boolean } | null>(null);
  const [price, setPrice] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);

  const waiting = list.filter((r) => r.status === 'pending');
  if (waiting.length === 0) return null;

  const start = (r: PriceRequest, decline: boolean) => {
    setPrice('');
    setNote('');
    setError(null);
    setOpen({ r, decline });
  };
  const send = async () => {
    if (!open) return;
    if (!open.decline && !Number(price)) return setError('اكتب السعر بالدينار.');
    try {
      await answer.mutateAsync([open.r.id, open.decline ? null : Number(price), note.trim() || undefined]);
      toast(open.decline ? 'أُرسل الاعتذار للزبون' : `أُرسل السعر ${money(Number(price))} للزبون`);
      setOpen(null);
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <View style={[style, { gap: space.md }]}>
      <View>
        <T v="h2">طلبات سعر: {waiting.length}</T>
        <T v="small" color="ink2">
          مناسبات ليست في قائمتك. حدّد السعر ليكمل الزبون الحجز.
        </T>
      </View>
      {waiting.map((r) => (
        <Card key={r.id} style={{ gap: space.sm }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
            <T v="h3" style={{ flex: 1 }}>
              {r.eventName}
            </T>
            <Tag label="بانتظار السعر" tone="amber" />
          </View>
          <Row label="الموعد" value={`${fmtDate(r.date)} · ${r.slotLabel || fmtRange(r.from, r.to)}`} />
          {guestsLine(r) ? <Row label="الضيوف" value={guestsLine(r)} /> : null}
          <Row label="الزبون" value={r.customerName} />
          <Row label="الهاتف" value={fmtPhone(r.customerPhone)} />
          {r.notes ? (
            <T v="small" color="ink2">
              {r.notes}
            </T>
          ) : null}
          {can('decide') ? (
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              <Button label="تحديد السعر" size="md" style={{ flex: 1 }} onPress={() => start(r, false)} />
              <Button label="اعتذار" size="md" variant="outline" full={false} onPress={() => start(r, true)} />
            </View>
          ) : null}
        </Card>
      ))}
      <Sheet
        visible={open !== null}
        onClose={() => setOpen(null)}
        title={open ? (open.decline ? `الاعتذار عن «${open.r.eventName}»` : `سعر «${open.r.eventName}»`) : ''}
        footer={<Button label={open?.decline ? 'إرسال الاعتذار' : 'إرسال السعر'} variant={open?.decline ? 'danger' : 'primary'} onPress={send} loading={answer.isPending} />}
      >
        <View style={{ gap: space.md, paddingBottom: space.md }}>
          {open?.decline ? null : <NumberField label="سعر الصالة لهذه المناسبة (د.ل)" value={price} onChange={setPrice} placeholder="مثال: 2500" />}
          <Field label="ملاحظة للزبون (اختياري)" value={note} onChangeText={setNote} maxLength={200} placeholder={open?.decline ? 'مثال: لا نستقبل هذا النوع' : 'مثال: السعر يشمل الزينة'} />
          {error ? <Note text={error} tone="red" icon={Info} /> : null}
          <T v="caption" color="ink3">
            {open?.decline ? 'يصل الزبون إشعار بالاعتذار.' : 'يصل الزبون إشعار بالسعر، ويبقى صالحاً 7 أيام، أو حتى اليوم الذي قبل المناسبة إن كان أقرب.'}
          </T>
        </View>
      </Sheet>
    </View>
  );
}
