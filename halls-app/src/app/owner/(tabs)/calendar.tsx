import { useMemo, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api } from '@/data/api';
import { addMonths, monthEnd, monthStart, todayISO } from '@/data/dates';
import { fmtDate, relDay } from '@/data/format';
import { useAct, useBlocks, useHallBookings, useMonthAvailability, useOwnerHall, useSession } from '@/data/hooks';
import { messageOf, type ISO, type Period } from '@/data/model';
import { isSpecialDay } from '@/data/slots';
import { CalendarLegend, MonthCalendar } from '@/features/MonthCalendar';
import { CloseSheet, type CloseTarget } from '@/features/ownerside/CloseSheet';
import { DayHours } from '@/features/ownerside/DayHours';
import { DayPeriods } from '@/features/ownerside/DayPeriods';
import { daysFromBookings } from '@/features/ownerside/days';
import { ManualBookingSheet, type ManualTarget } from '@/features/ownerside/ManualBookingSheet';
import { isLive } from '@/features/ownerside/words';
import { NoAccess } from '@/features/ownerside/NoAccess';
import { useOverlays } from '@/state/overlays';
import { makeStyles, space, useColors } from '@/theme';
import { Divider, Loading, LoadError, Tag } from '@/ui/kit';
import { T } from '@/ui/T';

export default function OwnerCalendar() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { toast } = useOverlays();
  const { hall, hallId } = useOwnerHall();
  const bookings = useHallBookings(hallId);
  const blocks = useBlocks(hallId);
  const block = useAct(api.setBlock);
  const { can } = useSession();

  const [month, setMonth] = useState<ISO>(() => monthStart(todayISO()));
  const [date, setDate] = useState<ISO>(() => todayISO());
  const [manual, setManual] = useState<ManualTarget | null>(null);
  const [closing, setClosing] = useState<CloseTarget | null>(null);
  const [reopening, setReopening] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const avail = useMonthAvailability(hallId, month);
  // If the server will not give the hall's availability (it does not for a hall
  // that is off for customers), the same picture is drawn from the hall's own
  // bookings and closed days.
  const standIn = useMemo(
    () =>
      hall && avail.isError && bookings.data && blocks.data
        ? daysFromBookings(hall, bookings.data, blocks.data, monthStart(month), monthEnd(addMonths(month, 1)))
        : undefined,
    [hall, avail.isError, bookings.data, blocks.data, month],
  );
  const days = avail.isError ? standIn : avail.data;
  const flagged = useMemo(() => new Set((bookings.data ?? []).filter((b) => b.status === 'review').map((b) => b.date)), [bookings.data]);

  if (!hall) return null;
  if (!can('bookings')) return <NoAccess title="التقويم" />;

  const today = todayISO();
  const day = days?.[date];
  // The server's clock decides which days are over; the phone's only fills in until its answer arrives.
  const past = date < today || day?.state === 'past';
  const dayBookings = (bookings.data ?? []).filter((b) => b.date === date && isLive(b)).sort((a, b) => a.from - b.from);
  const dayBlocks = (blocks.data ?? []).filter((x) => x.date === date);
  const failed = bookings.isError ? bookings : blocks.isError ? blocks : avail.isError && !standIn ? avail : null;
  const loading = !days || !bookings.data || !blocks.data;

  const refetchAll = () => Promise.all([avail.refetch(), bookings.refetch(), blocks.refetch()]);

  const refresh = async () => {
    setRefreshing(true);
    await refetchAll().catch(() => {});
    setRefreshing(false);
  };

  const goToMonth = (m: ISO) => {
    setMonth(m);
    // The day shown under the calendar always belongs to the month on screen.
    if (date.slice(0, 7) !== m.slice(0, 7)) setDate(m.slice(0, 7) === today.slice(0, 7) ? today : monthStart(m));
  };

  const reopen = async (period: Period | null) => {
    setReopening(period?.id ?? 'day');
    try {
      await block.mutateAsync([hall.id, date, period?.id ?? null, false]);
      toast(period ? 'فُتحت الفترة للحجز' : 'فُتح اليوم للحجز');
    } catch (e) {
      toast(messageOf(e));
    } finally {
      setReopening(null);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + space.md, paddingHorizontal: space.xl, paddingBottom: space.xxxl }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} />}
      >
        <T v="h1" style={{ marginBottom: space.lg }}>
          التقويم
        </T>

        {failed ? (
          <LoadError error={failed.error} onRetry={() => void refetchAll()} />
        ) : loading ? (
          <Loading />
        ) : (
          <>
            <MonthCalendar month={month} onMonth={goToMonth} days={days} selected={date} onSelect={setDate} mode="owner" flagged={flagged} allowPast />
            <View style={styles.legend}>
              <CalendarLegend mode="owner" />
              <View style={styles.legendItem}>
                <View style={styles.flag} />
                <T v="caption" color="ink2">
                  {can('decide') ? 'طلب بانتظار ردّك' : 'طلب بانتظار الردّ'}
                </T>
              </View>
            </View>

            <Divider style={{ marginVertical: space.xl }} />

            <View style={styles.dayHead}>
              <View style={{ flex: 1 }}>
                <T v="h2">{fmtDate(date)}</T>
                <T v="small" color="ink2">
                  {relDay(date)}
                </T>
              </View>
              {isSpecialDay(hall, date) ? <Tag label="يوم بسعر خاص" tone="brass" /> : null}
            </View>

            {hall.bookingMode === 'hourly' ? (
              <DayHours
                hall={hall}
                date={date}
                day={day}
                bookings={dayBookings}
                blocks={dayBlocks}
                past={past}
                readOnly={!can('manual')}
                reopening={reopening !== null}
                onAdd={() => setManual({ date, choice: null })}
                onClose={() => setClosing({ date, period: null })}
                onReopen={() => void reopen(null)}
              />
            ) : (
              <DayPeriods
                hall={hall}
                date={date}
                day={day}
                bookings={dayBookings}
                blocks={dayBlocks}
                past={past}
                readOnly={!can('manual')}
                reopening={reopening}
                onAdd={(p) => setManual({ date, choice: { periodId: p.id } })}
                onClose={(p) => setClosing({ date, period: p })}
                onReopen={(p) => void reopen(p)}
              />
            )}
          </>
        )}
      </ScrollView>

      <ManualBookingSheet hall={hall} target={manual} days={days} onClose={() => setManual(null)} />
      <CloseSheet hallId={hall.id} target={closing} onClose={() => setClosing(null)} />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'flex-end', columnGap: 14 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: space.md },
  flag: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.red, marginHorizontal: 5 },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.lg },
}));
