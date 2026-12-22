import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { api } from '@/data/api';
import { fmtDateLong, money } from '@/data/format';
import { useAct } from '@/data/hooks';
import { messageOf, type BookingDetail, type Hall } from '@/data/model';
import { openLocalPdf } from '@/data/receiptFiles';
import { bookingSlot } from '@/data/slots';
import { clearDraft, draftComplete, getDraft } from '@/features/bookingflow/draft';
import { FLOW } from '@/features/bookingflow/FlowSteps';
import { HoldTimer } from '@/features/bookingflow/HoldTimer';
import { StepScreen, toBooking } from '@/features/bookingflow/StepScreen';
import { customerOnly } from '@/features/customerOnly';
import { PhotoView } from '@/features/hall';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { BellRinging, Eye, FilePdf, Info, PaperPlaneTilt, PencilSimple } from '@/ui/icons';
import { Card, Divider, Note, Row } from '@/ui/kit';
import { T } from '@/ui/T';

/** Step three: everything that is about to go to the hall, and the one button that sends it. */
function ConfirmStep() {
  return (
    <StepScreen title="تأكيد الإرسال" at={FLOW.confirm}>
      {(b, hall) => <Body booking={b} hall={hall} />}
    </StepScreen>
  );
}

function Body({ booking: b, hall }: { booking: BookingDetail; hall: Hall | undefined }) {
  const colors = useColors();
  const styles = useStyles();
  const { toast } = useOverlays();
  const send = useAct(api.submitReceipt);
  // Read once: this screen changes nothing in the draft, it only sends it.
  const [draft] = useState(() => getDraft(b.id));
  const [error, setError] = useState<string | null>(null);
  const method = b.payments.find((m) => m.id === draft.methodId) ?? (b.payments.length === 1 ? b.payments[0] : undefined);
  const reference = draft.reference.trim();
  const file = draft.file;

  if (!draftComplete(draft)) {
    return (
      <View style={{ gap: space.md }}>
        <Note icon={Info} text="لم يُرفق إيصال ولم يُكتب رقم حوالة بعد. ارجع خطوة وأرفق الإيصال." />
        <Button label="العودة إلى الإيصال" variant="soft" onPress={() => router.back()} />
      </View>
    );
  }

  const submit = async () => {
    setError(null);
    try {
      await send.mutateAsync([b.id, { reference: reference || undefined, file: file ?? undefined, methodId: method?.id }]);
      clearDraft(b.id);
      toast('أُرسل الإيصال إلى الصالة');
      toBooking(b.id);
    } catch (e) {
      setError(messageOf(e));
    }
  };

  const viewPdf = async () => {
    if (!file) return;
    try {
      await openLocalPdf(file.uri);
    } catch (e) {
      setError(messageOf(e));
    }
  };

  return (
    <>
      <HoldTimer booking={b} compact />

      <View style={{ gap: 2 }}>
        <T v="h2">راجع قبل الإرسال</T>
        <T v="small" color="ink2">
          تأكّد أن المبلغ والحساب صحيحان، وأن الإيصال واضح.
        </T>
      </View>

      <Card style={{ gap: 2 }}>
        <Row label="الصالة" value={hall?.name ?? 'الصالة'} />
        <Row label="الموعد" value={`${fmtDateLong(b.date)} · ${bookingSlot(b)}`} />
        <Divider style={{ marginVertical: 6 }} />
        <Row label="العربون المحوَّل" value={money(b.deposit)} strong />
        {method ? <Row label="إلى" value={`${method.provider} · ${method.number}`} /> : null}
        <Row label="رقم الحوالة" value={reference || 'لم يُكتب'} />
      </Card>

      <View style={{ gap: 6 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <T v="smallM" color="ink2" style={{ flex: 1 }}>
            الإيصال المرفق
          </T>
          <Pressable onPress={() => router.back()} accessibilityRole="button" hitSlop={8} style={({ pressed }) => [styles.edit, { opacity: pressed ? 0.6 : 1 }]}>
            <PencilSimple size={15} color={colors.primaryText} weight="bold" />
            <T v="caption" color="primaryText">
              تعديل
            </T>
          </Pressable>
        </View>
        {file?.kind === 'image' ? (
          <PhotoView photo={file.uri} contain style={styles.photo} />
        ) : file?.kind === 'pdf' ? (
          <Pressable onPress={viewPdf} accessibilityRole="button" accessibilityLabel="عرض ملف PDF" style={({ pressed }) => [styles.pdf, { opacity: pressed ? 0.75 : 1 }]}>
            <FilePdf size={34} color={colors.red} weight="duotone" />
            <View style={{ flex: 1 }}>
              <T v="bodyM" numberOfLines={1}>
                {file.name ?? 'ملف PDF'}
              </T>
              <T v="small" color="ink2">
                ملف PDF
              </T>
            </View>
            <Eye size={20} color={colors.primaryText} weight="bold" />
          </Pressable>
        ) : (
          <T v="small" color="ink2">
            لا مرفق؛ يُرسل رقم الحوالة وحده.
          </T>
        )}
      </View>

      <View style={styles.what}>
        <BellRinging size={20} color={colors.brass} weight="fill" style={{ marginTop: 2 }} />
        <T v="small" color="ink2" style={{ flex: 1 }}>
          عند الإرسال يتوقف عدّاد المهلة، ويصل طلبك إلى الصالة لتقبله أو ترفضه. تجد ردّها في «حجوزاتي» وفي إشعاراتك.
        </T>
      </View>

      {error ? <Note text={error} tone="red" icon={Info} /> : null}
      <Button label="تأكيد وإرسال للصالة" icon={PaperPlaneTilt} onPress={submit} loading={send.isPending} />
    </>
  );
}

const useStyles = makeStyles((colors) => ({
  edit: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 32 },
  photo: { height: 220, borderRadius: radius.md, backgroundColor: colors.sand },
  pdf: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.md,
  },
  what: { flexDirection: 'row', gap: 10, backgroundColor: colors.brassSoft, borderRadius: radius.md, padding: space.md },
}));

export default customerOnly(ConfirmStep);
