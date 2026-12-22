import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { money } from '@/data/format';
import type { BookingDetail } from '@/data/model';
import { PaymentCard } from '@/features/booking';
import { space } from '@/theme';
import { Button } from '@/ui/Button';
import { ArrowLeft, Info } from '@/ui/icons';
import { Note } from '@/ui/kit';
import { T } from '@/ui/T';
import { getDraft, setDraft } from './draft';
import { HoldTimer, useHoldOver } from './HoldTimer';
import { unbroken } from './words';

/**
 * The first step after a tentative booking: how long the date is held, and the
 * hall's accounts to transfer the deposit to. The receipt is the next screen.
 */
export function PayDeposit({ booking, onRebook }: { booking: BookingDetail; onRebook: () => void }) {
  const over = useHoldOver(booking);
  const methods = booking.payments;
  const several = methods.length > 1;
  const [picked, setPicked] = useState<string | undefined>(() => getDraft(booking.id).methodId);
  // With one account there is nothing to choose; with several the first is offered until another is tapped.
  const methodId = methods.some((m) => m.id === picked) ? picked : methods[0]?.id;

  const next = () => {
    setDraft(booking.id, { methodId });
    router.push({ pathname: '/booking/[id]/receipt', params: { id: booking.id } });
  };

  return (
    <View style={{ gap: space.xl }}>
      <HoldTimer booking={booking} />

      {over ? (
        <View style={{ gap: space.md }}>
          <Note
            icon={Info}
            text="انتهت مهلة هذا الحجز المبدئي، فلا تحوّل العربون الآن. احجز الموعد من جديد إن كان ما زال متاحاً، وإن كنت حوّلت العربون من قبل فتواصل مع الصالة."
          />
          <Button label="احجز الموعد من جديد" variant="soft" onPress={onRebook} />
        </View>
      ) : (
        <View style={{ gap: space.md }}>
          <View style={{ gap: 2 }}>
            <T v="h2">حوّل العربون</T>
            <T v="small" color="ink2">
              حوّل {money(booking.deposit)} بالضبط {several ? 'إلى أحد حسابات الصالة' : 'إلى حساب الصالة'}، واكتب رقم الحجز {unbroken(booking.code)} في بيان
              الحوالة إن أمكن.
            </T>
          </View>
          {methods.length === 0 ? (
            <Note tone="amber" icon={Info} text="لم تُضف الصالة حساباً لاستقبال العربون بعد. تواصل معها لتعرف أين تحوّله." />
          ) : (
            <>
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
              <View style={{ gap: 6, marginTop: space.sm }}>
                <Button label="حوّلت العربون، التالي" icon={ArrowLeft} iconAfter onPress={next} />
                <T v="caption" color="ink3" center>
                  في الخطوة التالية ترفق صورة الإيصال أو ملف PDF، أو تكتب رقم الحوالة.
                </T>
              </View>
            </>
          )}
        </View>
      )}
    </View>
  );
}
