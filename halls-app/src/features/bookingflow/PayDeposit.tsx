import { useState } from 'react';
import { View } from 'react-native';

import { money } from '@/data/format';
import type { BookingDetail } from '@/data/model';
import { PaymentCard, useRemaining } from '@/features/booking';
import { useOverlays } from '@/state/overlays';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { ClockCountdown, Info } from '@/ui/icons';
import { Note } from '@/ui/kit';
import { T } from '@/ui/T';
import { ReceiptForm } from './ReceiptForm';
import { isOver, unbroken } from './words';

/**
 * A tentative booking: how long the time is still held, where the deposit
 * goes, and the receipt that turns the hold into a request to the hall.
 */
export function PayDeposit({ booking, onRefused, onRebook }: { booking: BookingDetail; onRefused: () => void; onRebook: () => void }) {
  const colors = useColors();
  const styles = useStyles();
  const { toast } = useOverlays();
  const remaining = useRemaining(booking.expiresAt);
  const over = isOver(remaining);
  const methods = booking.payments;
  const several = methods.length > 1;
  const [picked, setPicked] = useState<string | undefined>(undefined);
  // With one account there is nothing to choose; with several the first is offered until another is tapped.
  const methodId = methods.some((m) => m.id === picked) ? picked : methods[0]?.id;

  return (
    <View style={{ gap: space.xl }}>
      <View style={styles.hold}>
        <ClockCountdown size={26} color={colors.amber} weight="bold" />
        <View style={{ flex: 1 }}>
          <T v="small" color="amber">
            {over ? 'مهلة تحويل العربون' : 'باقٍ على انتهاء المهلة'}
          </T>
          <T v="h2" color="amber">
            {remaining ?? 'بانتظار العربون'}
          </T>
        </View>
        <View style={{ alignItems: 'flex-end' }}>
          <T v="small" color="amber">
            العربون
          </T>
          <T v="h2" color="amber">
            {money(booking.deposit)}
          </T>
        </View>
      </View>

      {over ? (
        <View style={{ gap: space.md }}>
          <Note
            icon={Info}
            text="انتهت مهلة هذا الحجز المبدئي، فلا تحوّل العربون الآن. احجز الموعد من جديد إن كان ما زال متاحاً، وإن كنت حوّلت العربون من قبل فتواصل مع الصالة."
          />
          <Button label="احجز الموعد من جديد" variant="soft" onPress={onRebook} />
        </View>
      ) : (
        <>
          <View style={{ gap: space.md }}>
            <View style={{ gap: 2 }}>
              <T v="h2">أولاً: حوّل العربون</T>
              <T v="small" color="ink2">
                حوّل {money(booking.deposit)} بالضبط {several ? 'إلى أحد حسابات الصالة' : 'إلى حساب الصالة'}، واكتب رقم الحجز {unbroken(booking.code)} في بيان
                الحوالة إن أمكن.
              </T>
            </View>
            {methods.length === 0 ? (
              <Note tone="amber" icon={Info} text="لم تُضف الصالة حساباً لاستقبال العربون بعد. تواصل معها لتعرف أين تحوّله." />
            ) : (
              <View style={{ gap: space.sm }} accessibilityRole={several ? 'radiogroup' : undefined}>
                {several ? (
                  <T v="smallM" color="ink2">
                    اختر الحساب الذي ستحوّل إليه
                  </T>
                ) : null}
                {methods.map((m) => (
                  <PaymentCard key={m.id} method={m} selected={several && methodId === m.id} onSelect={several ? () => setPicked(m.id) : undefined} />
                ))}
              </View>
            )}
          </View>

          <View style={{ gap: space.md }}>
            <View style={{ gap: 2 }}>
              <T v="h2">ثانياً: أرسل إثبات التحويل</T>
              <T v="small" color="ink2">
                بعد إرسال الإيصال يرنّ هاتف الصالة لتقبل حجزك أو ترفضه.
              </T>
            </View>
            <ReceiptForm
              booking={booking}
              methodId={methodId}
              submitLabel="إرسال الإيصال للصالة"
              onSent={() => toast('أُرسل الإيصال إلى الصالة')}
              onRefused={onRefused}
            />
          </View>
        </>
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  hold: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.amberSoft,
    borderRadius: radius.lg,
    padding: space.lg,
  },
}));
