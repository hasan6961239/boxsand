import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import type { BookingDetail } from '@/data/model';
import { draftComplete, getDraft, setDraft, type ReceiptDraft } from '@/features/bookingflow/draft';
import { FLOW } from '@/features/bookingflow/FlowSteps';
import { HoldTimer, useHoldOver } from '@/features/bookingflow/HoldTimer';
import { ReceiptAttach } from '@/features/bookingflow/ReceiptAttach';
import { StepScreen, toBooking } from '@/features/bookingflow/StepScreen';
import { customerOnly } from '@/features/customerOnly';
import { space } from '@/theme';
import { Button } from '@/ui/Button';
import { ArrowLeft, Info, Receipt } from '@/ui/icons';
import { Chip, Field, Note } from '@/ui/kit';
import { T } from '@/ui/T';

/** Step two: the proof of the transfer. Nothing is sent yet; the next step confirms. */
function ReceiptStep() {
  return (
    <StepScreen title="إرسال الإيصال" at={FLOW.receipt}>
      {(b) => <Body booking={b} />}
    </StepScreen>
  );
}

function Body({ booking }: { booking: BookingDetail }) {
  const over = useHoldOver(booking);
  const [draft, setLocal] = useState<ReceiptDraft>(() => getDraft(booking.id));
  const methods = booking.payments;
  const methodId = methods.some((m) => m.id === draft.methodId) ? draft.methodId : methods[0]?.id;

  const change = (patch: Partial<ReceiptDraft>) => {
    setDraft(booking.id, patch);
    setLocal((d) => ({ ...d, ...patch }));
  };

  const next = () => {
    setDraft(booking.id, { methodId });
    router.push({ pathname: '/booking/[id]/confirm', params: { id: booking.id } });
  };

  if (over) {
    return (
      <View style={{ gap: space.md }}>
        <Note icon={Info} text="انتهت مهلة هذا الحجز المبدئي قبل إرسال الإيصال. إن كنت حوّلت العربون فتواصل مع الصالة." />
        <Button label="العودة إلى الحجز" variant="soft" onPress={() => toBooking(booking.id)} />
      </View>
    );
  }

  return (
    <>
      <HoldTimer booking={booking} compact />

      <View style={{ gap: 2 }}>
        <T v="h2">أرفق إثبات التحويل</T>
        <T v="small" color="ink2">
          صورة الإيصال، أو لقطة شاشة من تطبيق المصرف، أو ملف PDF. ويمكنك كتابة رقم الحوالة معها أو بدلاً منها.
        </T>
      </View>

      {methods.length > 1 ? (
        <View style={{ gap: 6 }}>
          <T v="smallM" color="ink2">
            حوّلت العربون إلى
          </T>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {methods.map((m) => (
              <Chip key={m.id} label={m.provider} selected={methodId === m.id} onPress={() => change({ methodId: m.id })} />
            ))}
          </View>
        </View>
      ) : null}

      <View style={{ gap: 6 }}>
        <T v="smallM" color="ink2">
          الإيصال
        </T>
        <ReceiptAttach file={draft.file} onChange={(file) => change({ file })} />
      </View>

      <Field
        label="رقم الحوالة أو المرجع"
        hint="اختياري إن أرفقت الإيصال"
        icon={Receipt}
        value={draft.reference}
        onChangeText={(reference) => change({ reference })}
        placeholder="كما يظهر في إشعار المصرف"
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={60}
      />

      <View style={{ gap: 6 }}>
        <Button label="التالي: مراجعة وتأكيد" icon={ArrowLeft} iconAfter onPress={next} disabled={!draftComplete(draft)} />
        <T v="caption" color="ink3" center>
          {draftComplete(draft) ? 'لن يُرسل شيء قبل أن تؤكّد في الخطوة التالية.' : 'أرفق الإيصال أو اكتب رقم الحوالة للمتابعة.'}
        </T>
      </View>
    </>
  );
}

export default customerOnly(ReceiptStep);
