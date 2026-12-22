import { useState } from 'react';
import { View } from 'react-native';

import { fmtRange, fmtRemaining, money } from '@/data/format';
import type { BookingDetail, Hall } from '@/data/model';
import { useRemaining } from '@/features/booking';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { ArrowCounterClockwise, BellRinging, Clock, PencilSimple, type Icon } from '@/ui/icons';
import { Chip } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';
import { ReceiptForm } from './ReceiptForm';
import { ReceiptSent } from './ReceiptSent';
import { isOver, momentText } from './words';

/** How the hall's time to answer is counted, in the customer's words. */
function hoursRule(hall: Hall | undefined): string {
  if (!hall) return 'تُحسب مهلة الصالة داخل أوقات عملها فقط، فقد يتأخر ردّها إن وصلها طلبك خارجها.';
  const allowed = fmtRemaining(hall.respondMinutes * 60_000);
  if (hall.workFrom === hall.workTo) return `مهلة الصالة للردّ ${allowed}، وهي تستقبل الطلبات على مدار اليوم.`;
  return `مهلة الصالة للردّ ${allowed}، تُحسب داخل أوقات عملها فقط (${fmtRange(hall.workFrom, hall.workTo)}). إن وصلها طلبك خارجها بدأ العدّ عند فتحها.`;
}

/**
 * A booking whose receipt is with the hall: the hall's phone rings until it
 * accepts or rejects, and it has until `respondBy` to do so.
 */
export function AwaitingHall({ booking, hall, onRefused }: { booking: BookingDetail; hall: Hall | undefined; onRefused: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  const { toast } = useOverlays();
  const remaining = useRemaining(booking.respondBy);
  const over = isOver(remaining);
  const [fixing, setFixing] = useState(false);
  const methods = booking.payments;
  const [picked, setPicked] = useState<string | undefined>(undefined);
  const sentTo = booking.receipt?.methodId ?? undefined;
  const methodId = methods.some((m) => m.id === picked) ? picked : methods.some((m) => m.id === sentTo) ? sentTo : methods[0]?.id;

  return (
    <View style={{ gap: space.lg }}>
      <View style={styles.ring}>
        <BellRinging size={26} color={colors.brass} weight="fill" />
        <View style={{ flex: 1 }}>
          <T v="h2" color="brass">
            في انتظار ردّ الصالة
          </T>
          <T v="smallM" color="brass">
            {over ? 'انتهت مهلتها ولم تردّ بعد' : remaining ? `وصلها طلبك وإيصالك · باقٍ لها ${remaining}` : 'وصلها طلبك وإيصالك'}
          </T>
          {booking.respondBy && !over ? (
            <T v="small" color="brass">
              آخر موعد لردّها: {momentText(booking.respondBy)}
            </T>
          ) : null}
        </View>
      </View>

      <View style={{ gap: space.md }}>
        <Fact icon={Clock} text={hoursRule(hall)} />
        <Fact
          icon={ArrowCounterClockwise}
          text={
            over
              ? `يُلغى الحجز خلال لحظات لأن الصالة لم تردّ، وعليها أن تُرجع إليك العربون (${money(booking.deposit)}).`
              : `إذا لم تردّ الصالة قبل انتهاء المهلة يُلغى الحجز تلقائياً، وعليها أن تُرجع إليك العربون (${money(booking.deposit)}).`
          }
        />
      </View>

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

/** One plain statement with its icon: a rule the customer should know while waiting. */
function Fact({ icon: IconCmp, text }: { icon: Icon; text: string }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
      <IconCmp size={18} color={colors.ink3} weight="bold" style={{ marginTop: 3 }} />
      <T v="small" color="ink2" style={{ flex: 1 }}>
        {text}
      </T>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  ring: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.brassSoft,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
}));
