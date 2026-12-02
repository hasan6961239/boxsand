import { router, useLocalSearchParams } from 'expo-router';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBooking, useHall, useSession } from '@/data/hooks';
import { ApiError, type BookingDetail, type Hall } from '@/data/model';
import { AccentScope, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Ticket as TicketIcon } from '@/ui/icons';
import { Empty, Header, Loading, LoadError } from '@/ui/kit';
import { FlowSteps } from './FlowSteps';

/** Back to the booking itself, wherever the steps were opened from. */
export const toBooking = (id: string) => router.dismissTo({ pathname: '/booking/[id]', params: { id } });

/**
 * The frame of a step after the transfer (the receipt, the confirmation):
 * loads the booking, and steps aside once the booking is no longer waiting
 * for its deposit (sent, expired, cancelled), pointing back to the booking.
 */
export function StepScreen({ title, at, children }: { title: string; at: number; children: (b: BookingDetail, hall: Hall | undefined) => ReactNode }) {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id: string }>();
  const session = useSession();
  const booking = useBooking(session.isMember ? id : undefined);
  const hall = useHall(booking.data?.hallId);
  const back = () => (router.canGoBack() ? router.back() : toBooking(id));

  let body: ReactNode;
  const b = booking.data;
  if (b && b.status === 'tentative') {
    body = (
      <AccentScope accent={hall.data?.accent}>
        <ScrollView
          contentContainerStyle={{ padding: space.xl, paddingTop: space.sm, gap: space.xl, paddingBottom: space.xxxl + insets.bottom }}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <FlowSteps at={at} />
          {children(b, hall.data)}
        </ScrollView>
      </AccentScope>
    );
  } else if (b) {
    body = (
      <Empty icon={TicketIcon} title="تغيّرت حالة الحجز" text="لم يعد هذا الحجز بانتظار إيصال العربون. افتح الحجز لترى حالته الآن.">
        <Button label="فتح الحجز" onPress={() => toBooking(id)} />
      </Empty>
    );
  } else if (booking.isError) {
    body =
      booking.error instanceof ApiError && booking.error.code === 'NOT_FOUND' ? (
        <Empty icon={TicketIcon} title="لم نعثر على هذا الحجز" text="قد يكون الحجز لحساب آخر، أو لم يعد موجوداً." />
      ) : (
        <LoadError error={booking.error} onRetry={booking.refetch} />
      );
  } else {
    body = <Loading />;
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior="padding">
      <Header title={title} onBack={back} />
      {body}
    </KeyboardAvoidingView>
  );
}
