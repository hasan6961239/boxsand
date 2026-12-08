import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addDays, todayISO } from '@/data/dates';
import { fmtDate, money, num, relDay } from '@/data/format';
import { useHallBookings, useOwnerHall, useSession, useShifts, useStaff } from '@/data/hooks';
import type { Booking, BookingStatus, ISO, Shift, StaffMember } from '@/data/model';
import { bookingSlotShort } from '@/data/slots';
import { StatusTag } from '@/features/booking';
import { MonthCalendar } from '@/features/MonthCalendar';
import { isLive } from '@/features/ownerside/words';
import { AssignSheet, type AssignTarget } from '@/features/staff/AssignSheet';
import { ShiftCard } from '@/features/staff/ShiftCard';
import { came, JOBS, peopleText, permLabel } from '@/features/staff/words';
import { makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { CaretLeft, CaretRight, Lock, UserPlus, UsersThree } from '@/ui/icons';
import { Chip, Empty, Loading, LoadError, Note, Segmented, Tag } from '@/ui/kit';
import { Sheet } from '@/ui/Sheet';
import { T } from '@/ui/T';

type Tab = 'day' | 'list';
const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * The hall's people: who works on each day and whether they came, and the
 * list of employees with their accounts. For the owner and employees allowed
 * to organise staff, while the app team keeps the hall's internal system open.
 */
export default function Team() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { hall, hallId } = useOwnerHall();
  const { can } = useSession();
  // A booking's screen can send a day here.
  const params = useLocalSearchParams<{ day?: string }>();
  const [tab, setTab] = useState<Tab>('day');
  const [day, setDay] = useState<ISO>(() => todayISO());
  const [refreshing, setRefreshing] = useState(false);
  const [sentDay, setSentDay] = useState<string | undefined>(undefined);
  if (params.day !== sentDay) {
    setSentDay(params.day);
    if (params.day && ISO_DAY.test(params.day)) {
      setDay(params.day);
      setTab('day');
    }
  }

  const erp = !!hall?.erp;
  const allowed = erp && can('staff');
  const staff = useStaff(hallId, erp);
  const shifts = useShifts(hallId, day, day, erp);
  const bookings = useHallBookings(hallId);

  if (!hall) return null;

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([staff.refetch(), shifts.refetch(), bookings.refetch()]).catch(() => {});
    setRefreshing(false);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + space.md, paddingBottom: space.xxxl, gap: space.lg }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        refreshControl={allowed ? <RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} /> : undefined}
      >
        <View style={styles.pad}>
          <T v="h1">الفريق</T>
          <T v="small" color="ink2">
            {tab === 'day' ? 'من يعمل في كل مناسبة، ومن حضر' : 'كل من يعمل في الصالة، ومن له حساب دخول وما يستطيع فعله'}
          </T>
        </View>

        {!allowed ? (
          <Empty
            icon={Lock}
            title={erp ? 'ليست لديك صلاحية تنظيم الموظفين' : 'المنظومة الداخلية غير مفعّلة'}
            text={erp ? 'يعطيها صاحب الصالة لمن يوزّع الموظفين ويسجّل حضورهم.' : 'الموظفون والحضور جزء من المنظومة الداخلية للصالة. تواصل مع فريق التطبيق لتفعيلها.'}
          />
        ) : (
          <>
            <View style={styles.pad}>
              <Segmented
                options={[
                  { value: 'day', label: 'الحضور والتوزيع' },
                  { value: 'list', label: 'الموظفون' },
                ]}
                value={tab}
                onChange={setTab}
              />
            </View>

            {staff.isPending ? (
              <Loading />
            ) : staff.isError ? (
              <LoadError error={staff.error} onRetry={() => void staff.refetch()} title="تعذّر تحميل الموظفين" />
            ) : tab === 'day' ? (
              <Attendance hallId={hall.id} day={day} setDay={setDay} staff={staff.data} shifts={shifts} toList={() => setTab('list')} bookings={bookings.data ?? []} />
            ) : (
              <StaffList staff={staff.data} />
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

/* ───────────── one day: who works and who came ───────────── */

type Group = { key: string | null; title: string; sub: string; status: BookingStatus | null; closed: boolean };

function Attendance({
  hallId,
  day,
  setDay,
  staff,
  shifts,
  bookings,
  toList,
}: {
  hallId: string;
  day: ISO;
  setDay: (d: ISO) => void;
  staff: StaffMember[];
  shifts: ReturnType<typeof useShifts>;
  bookings: Booking[];
  toList: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const { can } = useSession();
  const [picking, setPicking] = useState(false);
  const [month, setMonth] = useState<ISO>(day);
  const [target, setTarget] = useState<(AssignTarget & { taken: string[] }) | null>(null);

  const today = todayISO();
  const list: Shift[] = shifts.data ?? [];
  const active = staff.filter((s) => s.active);

  // The day's bookings, then any booking a shift points at that the list does not have
  // (an employee without the right to see bookings), then work with no booking.
  const groups: Group[] = bookings
    .filter((b) => b.date === day && isLive(b))
    .sort((a, b) => a.from - b.from)
    .map((b) => ({ key: b.id, title: `${b.eventType || 'مناسبة'} · ${b.customerName}`, sub: bookingSlotShort(b), status: b.status, closed: false }));
  for (const t of list) {
    if (t.bookingId && t.booking && !groups.some((g) => g.key === t.bookingId)) {
      const closed = ['rejected', 'cancelled', 'expired'].includes(t.booking.status ?? '');
      groups.push({ key: t.bookingId, title: `${t.booking.eventType || 'مناسبة'} · ${t.booking.customerName ?? ''}`, sub: t.booking.slotLabel ?? '', status: null, closed });
    }
  }
  groups.push({ key: null, title: 'عمل بلا حجز', sub: 'تنظيف، تجهيز، صيانة…', status: null, closed: false });

  const count = (k: Shift['status']) => list.filter((t) => t.status === k).length;
  const wages = list.filter(came).reduce((n, t) => n + t.wage, 0);

  return (
    <View style={{ gap: space.lg }}>
      <View style={[styles.pad, styles.dayBar]}>
        <Pressable onPress={() => setDay(addDays(day, -1))} hitSlop={8} accessibilityRole="button" accessibilityLabel="اليوم السابق" style={styles.arrow}>
          <CaretRight size={18} color={colors.ink} weight="bold" />
        </Pressable>
        <Pressable
          onPress={() => {
            setMonth(day);
            setPicking(true);
          }}
          accessibilityRole="button"
          accessibilityLabel={`${fmtDate(day)}، اضغط لاختيار يوم آخر`}
          style={({ pressed }) => [styles.dayLabel, { opacity: pressed ? 0.7 : 1 }]}
        >
          <T v="h3" center numberOfLines={1}>
            {fmtDate(day)}
          </T>
          <T v="caption" color="ink3" center>
            {relDay(day)}
          </T>
        </Pressable>
        <Pressable onPress={() => setDay(addDays(day, 1))} hitSlop={8} accessibilityRole="button" accessibilityLabel="اليوم التالي" style={styles.arrow}>
          <CaretLeft size={18} color={colors.ink} weight="bold" />
        </Pressable>
      </View>
      {day !== today ? (
        <View style={[styles.pad, { flexDirection: 'row' }]}>
          <Chip label="العودة إلى اليوم" onPress={() => setDay(today)} />
        </View>
      ) : null}

      {list.length ? (
        <View style={[styles.pad, styles.tiles]}>
          <Tile label="حضروا" value={num(count('present') + count('late'))} sub={count('late') ? `منهم ${num(count('late'))} متأخر` : undefined} />
          <Tile label="غائبون" value={num(count('absent'))} />
          <Tile label="لم يُسجَّل حضورهم" value={num(count('planned'))} />
          <Tile label="أجور من حضر" value={money(wages)} />
        </View>
      ) : null}

      {!active.length ? (
        <View style={styles.pad}>
          <Note tone="amber" text="لا موظفين بعد. أضفهم من «الموظفون» ثم وزّعهم على المناسبات." />
          <Button label="الموظفون" variant="outline" size="md" onPress={toList} style={{ marginTop: space.sm }} />
        </View>
      ) : null}

      {shifts.isError ? (
        <LoadError error={shifts.error} onRetry={() => void shifts.refetch()} title="تعذّر تحميل أيام العمل" />
      ) : shifts.isPending ? (
        <Loading />
      ) : (
        <>
          {!can('bookings') && !groups.some((g) => g.key) ? (
            <View style={styles.pad}>
              <Note text="تظهر هنا المناسبات التي فيها موظفون. رؤية كل حجوزات اليوم لمن أعطاه صاحب الصالة الصلاحية." />
            </View>
          ) : null}
          {groups.map((g) => {
            const mine = list.filter((t) => (t.bookingId ?? null) === g.key);
            if (!g.key && !mine.length && !active.length) return null;
            return (
              <View key={g.key ?? 'none'} style={[styles.pad, { gap: space.sm }]}>
                <View style={styles.groupHead}>
                  <View style={{ flex: 1 }}>
                    <T v="h2" numberOfLines={2}>
                      {g.title}
                    </T>
                    <T v="small" color="ink2">
                      {g.sub}
                      {mine.length ? ` · ${peopleText(mine.length)}` : ''}
                    </T>
                  </View>
                  {g.status ? <StatusTag status={g.status} /> : null}
                </View>
                {mine.map((t) => (
                  <ShiftCard key={t.id} shift={t} hallId={hallId} />
                ))}
                {mine.length === 0 ? (
                  <T v="small" color="ink3">
                    {g.key ? 'لم يُوزَّع أحد على هذه المناسبة بعد.' : 'لا أحد.'}
                  </T>
                ) : null}
                {g.closed ? null : (
                  <Button
                    label={mine.length ? 'إضافة موظفين' : 'توزيع موظفين'}
                    variant="soft"
                    size="md"
                    icon={UsersThree}
                    disabled={!active.length}
                    onPress={() => setTarget({ bookingId: g.key, date: day, title: g.key ? `${g.title} · ${fmtDate(day)}` : fmtDate(day), taken: mine.map((t) => t.staffId) })}
                  />
                )}
              </View>
            );
          })}
        </>
      )}

      <AssignSheet target={target} onClose={() => setTarget(null)} hallId={hallId} staff={staff} taken={target?.taken ?? []} />

      <Sheet visible={picking} onClose={() => setPicking(false)} title="اختر اليوم">
        <View style={{ paddingBottom: space.md }}>
          <MonthCalendar
            month={month}
            onMonth={setMonth}
            days={undefined}
            selected={day}
            mode="owner"
            allowPast
            onSelect={(d) => {
              setDay(d);
              setPicking(false);
            }}
          />
        </View>
      </Sheet>
    </View>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.tile}>
      <T v="caption" color="ink2">
        {label}
      </T>
      <T v="h2">{value}</T>
      {sub ? (
        <T v="caption" color="ink3">
          {sub}
        </T>
      ) : null}
    </View>
  );
}

/* ───────────── the employees ───────────── */

function StaffList({ staff }: { staff: StaffMember[] }) {
  const colors = useColors();
  const styles = useStyles();
  const { staff: me } = useSession();
  const owner = !me;
  return (
    <View style={[styles.pad, { gap: space.md }]}>
      <Note
        text={
          owner
            ? 'الموظف الذي له حساب يدخل من تطبيق صالتي باختيار «دخول موظفي الصالات»، باسم المستخدم وكلمة السر اللذين تحددهما له، ويرى ما سمحت له به فقط.'
            : 'حسابات الدخول وصلاحياتها يحدّدها صاحب الصالة. تستطيع إضافة الموظفين الذين بلا حساب وتعديلهم.'
        }
      />
      <Button label="إضافة موظف" icon={UserPlus} onPress={() => router.push('/owner/staff/new')} />
      {staff.length === 0 ? (
        <Empty icon={UsersThree} title="لا موظفين بعد" text="أضف من يعمل في الصالة: الاستقبال، الضيافة، المطبخ، النظافة… ثم وزّعهم على المناسبات." />
      ) : (
        staff.map((s) => (
          <Pressable
            key={s.id}
            onPress={() => router.push(`/owner/staff/${s.id}`)}
            accessibilityRole="button"
            accessibilityLabel={`${s.name}، ${JOBS[s.job]}`}
            style={({ pressed }) => [styles.person, !s.active ? { opacity: 0.6 } : null, pressed ? { opacity: 0.8 } : null]}
          >
            <View style={{ flex: 1, gap: 4 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, flexWrap: 'wrap' }}>
                <T v="h3" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {s.name}
                </T>
                {!s.active ? <Tag label="موقوف" tone="red" /> : null}
              </View>
              <T v="small" color="ink2">
                {[JOBS[s.job], s.wage ? `${money(s.wage)} للمناسبة` : ''].filter(Boolean).join(' · ')}
              </T>
              <T v="caption" color={s.username ? 'ink2' : 'ink3'}>
                {s.username ? `حساب دخول: ${s.username}` : 'بلا حساب دخول'}
              </T>
              {s.username ? (
                <View style={styles.tags}>
                  {s.perms.length ? s.perms.map((p) => <Tag key={p} label={permLabel(p)} tone="primary" />) : <Tag label="أيام عمله فقط" />}
                </View>
              ) : null}
              <T v="caption" color={s.due ? 'red' : 'ink3'}>
                {`أيام العمل: ${num(s.shifts)}`}
                {s.due ? ` · مستحق له ${money(s.due)}` : ''}
              </T>
            </View>
            <CaretLeft size={16} color={colors.ink3} weight="bold" />
          </Pressable>
        ))
      )}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  pad: { paddingHorizontal: space.xl },
  dayBar: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  arrow: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center' },
  dayLabel: { flex: 1, minHeight: 52, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', paddingHorizontal: space.sm },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: { flexGrow: 1, flexBasis: '45%', backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.md },
  groupHead: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, marginTop: space.sm },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.line, padding: space.lg },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
}));
