import { useState } from 'react';
import { View } from 'react-native';

import { api } from '@/data/api';
import { useAct } from '@/data/hooks';
import { messageOf, type BookingDetail, type ReceiptFile } from '@/data/model';
import { space } from '@/theme';
import { Button } from '@/ui/Button';
import { Info, Receipt } from '@/ui/icons';
import { Field, Note } from '@/ui/kit';
import { T } from '@/ui/T';
import { ReceiptAttach } from './ReceiptAttach';

type Props = {
  booking: BookingDetail;
  /** The hall account the deposit went to, chosen by the screen around this form. */
  methodId: string | undefined;
  submitLabel: string;
  onSent?: () => void;
  /** The server refused: the booking may have moved on, so the screen should look again. */
  onRefused?: () => void;
};

/**
 * Correcting a receipt the hall has not answered yet: a clearer photo or PDF,
 * or the right reference. (The first receipt is sent through its own steps.)
 */
export function ReceiptForm({ booking, methodId, submitLabel, onSent, onRefused }: Props) {
  const send = useAct(api.submitReceipt);
  const sent = booking.receipt;
  const [reference, setReference] = useState(sent?.reference ?? '');
  const [file, setFile] = useState<ReceiptFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const ref = reference.trim();
  // A file already with the hall stays attached unless another replaces it.
  const kept = sent?.hasImage && !file ? (sent.file ?? 'image') : null;
  const complete = !!ref || !!file || !!kept;
  const changed = !sent || ref !== (sent.reference ?? '') || !!file || (methodId ?? null) !== sent.methodId;

  const submit = async () => {
    setError(null);
    try {
      await send.mutateAsync([booking.id, { reference: ref || undefined, file: file ?? undefined, methodId }]);
      onSent?.();
    } catch (e) {
      setError(messageOf(e));
      onRefused?.();
    }
  };

  return (
    <View style={{ gap: space.md }}>
      <Field
        label="رقم الحوالة أو المرجع"
        icon={Receipt}
        value={reference}
        onChangeText={setReference}
        placeholder="كما يظهر في إشعار المصرف"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={60}
      />
      <View style={{ gap: 6 }}>
        <T v="smallM" color="ink2">
          الإيصال (صورة أو ملف PDF)
        </T>
        <ReceiptAttach file={file} onChange={setFile} kept={sent?.hasImage ? (sent.file ?? 'image') : null} />
      </View>
      {error ? <Note text={error} tone="red" icon={Info} /> : null}
      <Button label={submitLabel} onPress={submit} loading={send.isPending} disabled={!complete || !changed} />
      {!complete ? (
        <T v="caption" color="ink3" center>
          يكفي رقم الحوالة أو الإيصال، وإرسالهما معاً أفضل.
        </T>
      ) : null}
    </View>
  );
}
