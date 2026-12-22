import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { todayISO } from '@/data/dates';
import { fmtDate, money, relDay } from '@/data/format';
import { useHalls, useMyBookings, usePriceRequests, useSession } from '@/data/hooks';
import type { Booking, HallSummary, PriceRequest } from '@/data/model';
import { bookingSlotShort } from '@/data/slots';
import { DateLeaf, RefundTag, StatusTag, useRemaining } from '@/features/booking';
import { PhotoView } from '@/features/hall';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { BellRinging, ClockCountdown, Ticket } from '@/ui/icons';
import { Empty, Loading, LoadError, Tag } from '@/ui/kit';
import { T } from '@/ui/T';

const waitsOnCustomer = (b: Booking) => b.status === 'tentative';
const waitsOnHall = (b: Booking) => b.status === 'review';

/** The customer's bookings: what needs them first, then what is coming, then what is over. */
export default function MyBookings() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isMember, ready } = useSession();
  const bookings = useMyBookings();
  const requests = usePriceRequests();
  // A booking carries no hall name of its own; the catalogue supplies it, and a photo.
  const halls = useHalls({});
  const [refreshing, setRefreshing] = useState(false);

  // The hall answers from its own phone, so the list is looked at again each time this tab is opened.
  const { refetch } = bookings;
  const { refetch: refetchRequests } = requests;
  useFocusEffect(
    useCallback(() => {
      if (!isMember) return;
      void refetch();
      void refetchRequests();
    }, [isMember, refetch, refetchRequests]),
  );

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([bookings.refetch(), requests.refetch(), halls.refetch()]).catch(() => {});
    setRefreshing(false);
  };

  const today = todayISO();
  const all = bookings.data ?? [];
  // The server lists by date, earliest first. Holds come before requests: only the customer can move those on.
  const attention = [...all.filter(waitsOnCustomer), ...all.filter(waitsOnHall)];
  const upcoming = all.filter((b) => b.status === 'confirmed' && b.date >= today);
  const over = all.filter((b) => !waitsOnCustomer(b) && !waitsOnHall(b) && !(b.status === 'confirmed' && b.date >= today)).reverse();
  // Questions about a price that are still open: answered ones first, they wait on the customer.
  const asked = (requests.data ?? [])
    .filter((r) => r.status === 'priced' || r.status === 'pending' || (r.status === 'declined' && r.date >= today))
    .sort((a, b) => Number(b.status === 'priced') - Number(a.status === 'priced'));
  const hallOf = (id: string) => halls.data?.find((h) => h.id === id);

  const section = (title: string, list: Booking[], muted?: boolean) =>
    list.length === 0 ? null : (
      <View style={{ gap: space.md }}>
        <T v="h2">{title}</T>
        {list.map((b) => (
          <BookingRow key={b.id} booking={b} hall={hallOf(b.hallId)} muted={muted} />
        ))}
      </View>
    );

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + space.md }}>
      <T v="h1" style={{ paddingHorizontal: space.xl }}>
        حجوزاتي
      </T>

      {!ready ? (
        <Loading />
      ) : !isMember ? (
        <Empty icon={Ticket} title="حجوزاتك تظهر هنا" text="سجّل دخولك لتحجز صالة وتتابع حجزك وعربونك خطوة بخطوة.">
          <Button label="تسجيل الدخول" onPress={() => router.push('/sign-in')} />
        </Empty>
      ) : bookings.data ? (
        <ScrollView
          contentContainerStyle={{ padding: space.xl, paddingTop: space.lg, gap: space.xxl, flexGrow: 1 }}
          showsVerticalScrollIndicator={false}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} />}
        >
          {asked.length ? (
            <View style={{ gap: space.md }}>
              <T v="h2">طلبات السعر</T>
              {asked.map((r) => (
                <RequestRow key={r.id} request={r} />
              ))}
            </View>
          ) : null}
          {all.length === 0 && asked.length ? null : all.length === 0 ? (
            <Empty icon={Ticket} title="لا حجوزات بعد" text="اختر تاريخ مناسبتك وشاهد الصالات المتاحة فيه، ثم احجز مبدئياً من صفحة الصالة.">
              <Button label="تصفّح الصالات" variant="soft" onPress={() => router.push('/(tabs)')} />
            </Empty>
          ) : (
            <>
              {section('لم تكتمل بعد', attention)}
              {section('القادمة', upcoming)}
              {section('السابقة والمنتهية', over, true)}
            </>
          )}
        </ScrollView>
      ) : bookings.isError ? (
        <LoadError error={bookings.error} onRetry={bookings.refetch} />
      ) : (
        <Loading />
      )}
    </View>
  );
}

const REQUEST_STATE = { pending: ['بانتظار السعر', 'amber'], priced: ['وصل السعر', 'green'], declined: ['اعتذرت الصالة', 'neutral'] } as const;

/** A question to a hall about a price, and what it answered. */
function RequestRow({ request: r }: { request: PriceRequest }) {
  const styles = useStyles();
  const [label, tone] = REQUEST_STATE[r.status as keyof typeof REQUEST_STATE];
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/request/[id]', params: { id: r.id } })}
      accessibilityRole="button"
      accessibilityLabel={`${r.eventName}، ${r.hallName}، ${label}`}
      style={({ pressed }) => [styles.request, { opacity: pressed ? 0.85 : 1 }]}
    >
      <DateLeaf date={r.date} />
      <View style={{ flex: 1, gap: 4 }}>
        <T v="h3" numberOfLines={1}>
          {r.eventName}
        </T>
        <T v="small" color="ink2" numberOfLines={1}>
          {r.hallName}
          {r.price !== null && r.status === 'priced' ? ` · ${money(r.price)}` : ''}
        </T>
        <View style={{ flexDirection: 'row' }}>
          <Tag label={label} tone={tone} />
        </View>
      </View>
    </Pressable>
  );
}

function BookingRow({ booking: b, hall, muted }: { booking: Booking; hall: HallSummary | undefined; muted?: boolean }) {
  const colors = useColors();
  const styles = useStyles();
  const holdLeft = useRemaining(b.status === 'tentative' ? b.expiresAt : null);
  const answerLeft = useRemaining(b.status === 'review' ? b.respondBy : null);
  const hallName = hall?.name ?? 'صالة';
  // How far off the day is only matters for a booking that is still on, or one that took place.
  const when = b.status === 'tentative' || b.status === 'review' || b.status === 'confirmed' ? relDay(b.date) : '';
  return (
    <Pressable
      onPress={() => router.push({ pathname: '/booking/[id]', params: { id: b.id } })}
      accessibilityRole="button"
      accessibilityLabel={`حجز ${hallName}، ${fmtDate(b.date)}`}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.85 : 1 }]}
    >
      <DateLeaf date={b.date} tone={muted ? 'muted' : 'primary'} />
      <View style={{ flex: 1, gap: 3 }}>
        <T v="h3" numberOfLines={1}>
          {hallName}
        </T>
        <T v="small" color="ink2" numberOfLines={1}>
          {[b.eventType, bookingSlotShort(b), when].filter(Boolean).join(' · ')}
        </T>
        <View style={styles.tags}>
          <StatusTag status={b.status} />
          <RefundTag booking={b} />
          {holdLeft ? (
            <View style={styles.inline}>
              <ClockCountdown size={13} color={colors.amber} weight="bold" />
              <T v="caption" color="amber">
                باقي {holdLeft} للعربون
              </T>
            </View>
          ) : null}
          {answerLeft ? (
            <View style={styles.inline}>
              <BellRinging size={13} color={colors.brass} weight="fill" />
              <T v="caption" color="brass">
                مهلة الصالة {answerLeft}
              </T>
            </View>
          ) : null}
        </View>
      </View>
      <PhotoView photo={hall?.photos[0]} style={[styles.photo, muted ? { opacity: 0.7 } : null]} />
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  request: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    padding: space.md,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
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
  tags: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  photo: {
    width: 46,
    height: 58,
    borderTopLeftRadius: 23,
    borderTopRightRadius: 23,
    borderBottomLeftRadius: radius.sm,
    borderBottomRightRadius: radius.sm,
  },
}));
