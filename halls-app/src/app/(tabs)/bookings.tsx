import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { todayISO } from '@/data/dates';
import { relDay } from '@/data/format';
import { useHalls, useMyBookings, useSession } from '@/data/hooks';
import type { Booking } from '@/data/types';
import { DateLeaf, StatusTag, useRemaining } from '@/features/booking';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { CaretLeft, ClockCountdown, Ticket } from '@/ui/icons';
import { Empty, Segmented } from '@/ui/kit';
import { T } from '@/ui/T';

type Tab = 'upcoming' | 'past';

const isLive = (b: Booking) => b.status === 'tentative' || b.status === 'review' || b.status === 'confirmed';

export default function MyBookings() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isMember } = useSession();
  const bookings = useMyBookings();
  const halls = useHalls({});
  const [tab, setTab] = useState<Tab>('upcoming');

  const today = todayISO();
  const all = bookings.data ?? [];
  const upcoming = all.filter((b) => isLive(b) && b.date >= today);
  const past = all.filter((b) => !(isLive(b) && b.date >= today)).reverse();
  const list = tab === 'upcoming' ? upcoming : past;
  const nameOf = (id: string) => halls.data?.find((h) => h.id === id)?.name ?? '';

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + space.md }}>
      <View style={{ paddingHorizontal: space.xl, gap: space.lg }}>
        <T v="h1">حجوزاتي</T>
        {isMember ? (
          <Segmented
            value={tab}
            onChange={setTab}
            options={[
              { value: 'upcoming', label: `القادمة${upcoming.length ? ` (${upcoming.length})` : ''}` },
              { value: 'past', label: 'السابقة' },
            ]}
          />
        ) : null}
      </View>

      {!isMember ? (
        <Empty icon={Ticket} title="حجوزاتك تظهر هنا" text="سجّل دخولك لتحجز صالة وتتابع حالة الحجز والعربون.">
          <Button label="تسجيل الدخول" onPress={() => router.push('/welcome')} />
        </Empty>
      ) : bookings.data && list.length === 0 ? (
        <Empty
          icon={Ticket}
          title={tab === 'upcoming' ? 'لا حجوزات قادمة' : 'لا حجوزات سابقة'}
          text={tab === 'upcoming' ? 'اختر تاريخ مناسبتك وشاهد الصالات المتاحة فيه.' : undefined}
        >
          {tab === 'upcoming' ? <Button label="تصفّح الصالات" variant="soft" onPress={() => router.push('/(tabs)')} /> : null}
        </Empty>
      ) : (
        <ScrollView contentContainerStyle={{ padding: space.xl, gap: space.md }} showsVerticalScrollIndicator={false}>
          {list.map((b) => (
            <BookingRow key={b.id} booking={b} hallName={nameOf(b.hallId)} muted={tab === 'past'} />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function BookingRow({ booking: b, hallName, muted }: { booking: Booking; hallName: string; muted?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const remaining = useRemaining(b.status === 'tentative' ? b.expiresAt : null);
  return (
    <Pressable
      onPress={() => router.push(`/booking/${b.id}`)}
      accessibilityRole="button"
      accessibilityLabel={`حجز ${hallName}`}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.85 : 1 }]}
    >
      <DateLeaf date={b.date} tone={muted ? 'muted' : 'primary'} />
      <View style={{ flex: 1, gap: 3 }}>
        <T v="h3" numberOfLines={1}>
          {hallName}
        </T>
        <T v="small" color="ink2">
          {b.eventType} · {relDay(b.date)}
        </T>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <StatusTag status={b.status} />
          {remaining ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <ClockCountdown size={13} color={colors.amber} weight="bold" />
              <T v="caption" color="amber">
                باقي {remaining}
              </T>
            </View>
          ) : null}
        </View>
      </View>
      <CaretLeft size={16} color={colors.ink3} weight="bold" />
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.md,
  },
}));
