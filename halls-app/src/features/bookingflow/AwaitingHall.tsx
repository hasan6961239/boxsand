import { useState } from 'react';
import { View } from 'react-native';

import type { BookingDetail, Hall } from '@/data/model';
import { useTimeLeft } from '@/features/booking';
import { HallContact } from '@/features/HallContact';
import { hoursSpan } from '@/features/hallpage/words';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Hourglass, PencilSimple } from '@/ui/icons';
import { Chip } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';
import { ReceiptForm } from './ReceiptForm';
import { ReceiptSent } from './ReceiptSent';
import { momentText } from './words';

/** When the answer comes, in one short sentence. */
function answerLine(left: number | null, respondBy: number | null | undefined, minutes: number): string {
  if (left === null || !respondBy) return 'سيصلك ردّها قريباً.';
  if (left <= 0) return 'لم تردّ الصالة في الوقت المحدّد. يُلغى الحجز، وعليها أن تُرجع إليك العربون.';
  // More time than the hall is given: its working hours are over, and the count starts when they do.
  if (left > minutes * 60_000) return `سيصلك ردّها ${momentText(respondBy)} على الأكثر.`;
  return `سيصلك ردّها خلال أقل من ${hoursSpan(Math.ceil(left / 3_600_000))}.`;
}

/** A booking whose receipt is with the hall: when to expect its answer, and its number for whoever would rather call. */
export function AwaitingHall({ booking, hall, onRefused }: { booking: BookingDetail; hall: Hall | undefined; onRefused: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  const { toast } = useOverlays();
  const left = useTimeLeft(booking.respondBy);
  const [fixing, setFixing] = useState(false);
  const methods = booking.payments;
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const sentTo = booking.receipt?.methodId ?? undefined;
  const methodId = methods.some((m) => m.id === picked) ? picked : methods.some((m) => m.id === sentTo) ? sentTo : methods[0]?.id;

  return (
    <View style={{ gap: space.lg }}>
      <View style={styles.wait}>
        <Hourglass size={26} color={colors.brass} weight="fill" />
        <View style={{ flex: 1, gap: 2 }}>
          <T v="h2" color="brass">
            في انتظار ردّ الصالة
          </T>
          <T v="body" color="brass">
            {answerLine(left, booking.respondBy, hall?.respondMinutes ?? 60)}
          </T>
        </View>
      </View>
      <HallContact hallId={booking.hallId} bookingId={booking.id} hasWhatsapp={hall?.hasWhatsapp} />

      <ReceiptSent booking={booking} />
      <Button label="تصحيح الإيصال" variant="outline" size="md" icon={PencilSimple} onPress={() => setFixing(true)} />

      <Sheet visible={fixing} onClose={() => setFixing(false)} title="تصحيح الإيصال">
        <View style={{ gap: space.lg }}>
          <T v="small" color="ink2">
            صحّح رقم الحوالة أو أرفق صورة أو ملفاً أوضح. التصحيح لا يعيد مهلة الصالة من أولها.
          </T>
          {methods.length > 1 ? (
            <View style={{ gap: 6 }}>
              <T v="smallM" color="ink2">
                حُوّل العربون إلى
              </T>
              <View style={styles.chips}>
                {methods.map((m) => (
                  <Chip key={m.id} label={m.provider} selected={methodId === m.id} onPress={() => setPicked(m.id)} />
                ))}
              </View>
            </View>
          ) : null}
          {/* Mounted with the sheet, so each opening starts from what the hall has now. */}
          {fixing ? (
            <ReceiptForm
              booking={booking}
              methodId={methodId}
              submitLabel="إرسال التصحيح"
              onSent={() => {
                setFixing(false);
                toast('وصل التصحيح إلى الصالة');
              }}
              onRefused={onRefused}
            />
          ) : null}
        </View>
      </Sheet>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  wait: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.brassSoft,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
}));
