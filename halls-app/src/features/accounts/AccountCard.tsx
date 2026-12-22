import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { money } from '@/data/format';
import { useBookingAccount, useOwnerHall, useSession } from '@/data/hooks';
import type { Booking } from '@/data/model';
import { space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Wallet } from '@/ui/icons';
import { Card, Row } from '@/ui/kit';
import { T } from '@/ui/T';
import { PaymentSheet, type PaymentTarget } from './AccountSheets';
import { remainingText } from './words';

/** May this account keep the accounts of this booking's hall? An owner of several can open a booking of a hall not on screen. */
export function useAccountsShown(hallId: string): boolean {
  const { halls } = useOwnerHall();
  const { can } = useSession();
  return !!halls.find((h) => h.id === hallId)?.erp && can('accounts');
}

/** A booking's account at a glance: the bill, what was paid, what is left; a payment in one tap. */
export function AccountCard({ booking: b }: { booking: Booking }) {
  const colors = useColors();
  const shown = useAccountsShown(b.hallId);
  const account = useBookingAccount(b.hallId, b.id, shown);
  const [paying, setPaying] = useState<PaymentTarget | null>(null);

  if (!shown || account.isError) return null;
  const a = account.data;
  const left = a ? remainingText(a.totals.remaining) : null;

  return (
    <Card style={{ gap: space.md }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Wallet size={20} color={colors.ink} weight="bold" />
        <T v="h3" style={{ flex: 1 }}>
          الحساب
        </T>
      </View>
      {!a ? (
        <T v="small" color="ink3">
          …
        </T>
      ) : (
        <View style={{ gap: 2 }}>
          <Row label={a.totals.food || a.totals.charges ? 'المجموع مع الأكل والإضافات' : 'المجموع'} value={money(a.totals.bill)} />
          <Row label="المدفوع" value={money(a.totals.paid)} />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 }}>
            <T v="bodyM">{left!.label}</T>
            <T v="h3" color={left!.tone}>
              {left!.value}
            </T>
          </View>
        </View>
      )}
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        {a && a.booking.live && a.totals.remaining > 0 ? (
          <Button label="تسجيل دفعة" variant="soft" size="sm" style={{ flex: 1 }} onPress={() => setPaying({ account: a, kind: 'in' })} />
        ) : null}
        <Button label="الحساب والفاتورة" variant="outline" size="sm" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/owner/account/[id]', params: { id: b.id, hall: b.hallId } })} />
      </View>
      <PaymentSheet target={paying} onClose={() => setPaying(null)} hallId={b.hallId} />
    </Card>
  );
}
