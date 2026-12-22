import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { monthEnd, monthStart, todayISO } from '@/data/dates';
import { monthName, num } from '@/data/format';
import { useHallBookings, useMyShifts, useNotices, useOwnerHall, useSession, useSupport } from '@/data/hooks';
import type { Booking } from '@/data/model';
import { OwnerBookingRow } from '@/features/owner';
import { Banner } from '@/features/ownerside/Banner';
import { PriceRequests } from '@/features/ownerside/PriceRequests';
import { PlanEnded } from '@/features/ownerside/PlanEnded';
import { planEnded } from '@/features/settings/words';
import { RefundDueRow, RequestCard, TodayEvent } from '@/features/ownerside/cards';
import { HallSwitcher } from '@/features/ownerside/HallSwitcher';
import { WaitingElsewhere } from '@/features/ownerside/WaitingElsewhere';
import { RefundSheet } from '@/features/ownerside/RefundSheet';
import { MyShifts } from '@/features/staff/MyShifts';
import { requestsText } from '@/features/ownerside/words';
import { fonts, makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { Bell, CalendarDots, CaretDown, CheckCircle, EyeSlash, Prohibit, WhatsappLogo } from '@/ui/icons';
import { IconButton, Loading, LoadError, SectionTitle } from '@/ui/kit';
import { T } from '@/ui/T';
import { isFirstDay } from '@/data/slots';

/** How many of a kind the dashboard lists before pointing to the full list. */
const SHOWN = 4;
/** Requests are tall cards; past three the list of bookings serves better. */
const REQUESTS_SHOWN = 3;

export default function OwnerHome() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const owner = useOwnerHall();
  const bookings = useHallBookings(owner.hallId);
  const notices = useNotices();
  const support = useSupport();
  const { can, staff } = useSession();
  const [switching, setSwitching] = useState(false);
  const [refund, setRefund] = useState<Booking | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const h = owner.hall;
  if (!h) return null;
  // An employee who does not see bookings starts on their own days of work.
  if (!can('bookings')) return <StaffHome />;
  // The hall's state is news for whoever can act on it.
  const manages = !staff || can('settings');

  const unread = notices.data?.filter((n) => !n.read).length ?? 0;
  const several = owner.halls.length > 1;

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([bookings.refetch(), owner.refetch(), notices.refetch()]).catch(() => {});
    setRefreshing(false);
  };

  const toBookings = () => router.push('/owner/bookings');

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ paddingTop: insets.top + space.md, paddingBottom: space.xxxl }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} />}
      >
        <View style={styles.top}>
          <T v="small" color="ink2" style={{ flex: 1 }}>
            إدارة الصالة
          </T>
          <View>
            <IconButton icon={Bell} label={unread ? `الإشعارات، ${unread} غير مقروءة` : 'الإشعارات'} onPress={() => router.push('/notices')} />
            {unread ? <View style={styles.unread} /> : null}
          </View>
        </View>

        {several ? (
          <Pressable
            onPress={() => setSwitching(true)}
            accessibilityRole="button"
            accessibilityLabel={`${h.name}، تبديل الصالة`}
            style={({ pressed }) => [styles.name, { opacity: pressed ? 0.7 : 1 }]}
          >
            <T v="h1" numberOfLines={1} style={{ flexShrink: 1 }}>
              {h.name}
            </T>
            <View style={styles.caret}>
              <CaretDown size={14} color={colors.ink} weight="bold" />
            </View>
          </Pressable>
        ) : (
          <View style={styles.name}>
            <T v="h1" numberOfLines={1}>
              {h.name}
            </T>
          </View>
        )}

        {!manages ? null : planEnded(h) ? (
          <View style={styles.block}>
            <PlanEnded hall={h} />
          </View>
        ) : h.plan === 'suspended' ? (
          <View style={styles.block}>
            <Banner
              tone="red"
              icon={Prohibit}
              title="الصالة موقوفة من إدارة التطبيق"
              text="لا تظهر صالتك للزبائن الآن، ولا يستطيعون حجزها أو تحويل عربون لها أو طلب رقمها، إلى أن ترفع إدارة التطبيق الإيقاف. حجوزاتك السابقة باقية هنا. للاستفسار تواصل مع إدارة التطبيق."
            >
              {support.whatsapp ? (
                <Button
                  label="تواصل مع إدارة التطبيق"
                  variant="outline"
                  size="md"
                  icon={WhatsappLogo}
                  onPress={() => support.openWhatsApp(`السلام عليكم، بخصوص إيقاف «${h.name}» في تطبيق صالتي.`)}
                />
              ) : null}
            </Banner>
          </View>
        ) : !h.published ? (
          <View style={styles.block}>
            <Banner tone="amber" icon={EyeSlash} title="الصالة غير ظاهرة للزبائن" text="لا يراها أحد في التطبيق ولا تُحجز منه إلى أن تُظهرها من إعدادات الصالة.">
              <Button label="إعدادات الصالة" variant="outline" size="md" onPress={() => router.push('/owner/hall')} />
            </Banner>
          </View>
        ) : null}

        {several ? (
          <View style={styles.block}>
            <WaitingElsewhere />
          </View>
        ) : null}

        <PriceRequests hallId={h.id} style={styles.block} />

        {bookings.data ? (
          <Sections all={bookings.data} onRefund={setRefund} toBookings={toBookings} />
        ) : bookings.isError ? (
          <LoadError error={bookings.error} onRetry={() => void bookings.refetch()} title="تعذّر تحميل الحجوزات" />
        ) : (
          <Loading />
        )}
      </ScrollView>

      <HallSwitcher visible={switching} onClose={() => setSwitching(false)} halls={owner.halls} currentId={h.id} onSelect={owner.select} />
      <RefundSheet booking={refund} onClose={() => setRefund(null)} />
    </View>
  );
}

function Sections({ all, onRefund, toBookings }: { all: Booking[]; onRefund: (b: Booking) => void; toBookings: () => void }) {
  const styles = useStyles();
  const colors = useColors();
  const { can, staff } = useSession();
  const answers = can('decide');
  const today = todayISO();
  const from = monthStart(today);
  const to = monthEnd(today);

  // The server sends the list in order of date and time; the most pressing answer comes first.
  // A booking of several days is one request, one hold, one debt; each of its days is one event.
  const firsts = all.filter(isFirstDay);
  const waiting = firsts.filter((b) => b.status === 'review').sort((a, b) => (a.respondBy ?? 0) - (b.respondBy ?? 0));
  const owed = firsts.filter((b) => b.refundDue);
  const confirmed = all.filter((b) => b.status === 'confirmed');
  const todays = confirmed.filter((b) => b.date === today);
  const upcoming = confirmed.filter((b) => b.date > today);
  const holds = firsts.filter((b) => b.status === 'tentative');
  const thisMonth = confirmed.filter((b) => b.date >= from && b.date <= to);
  const rent = thisMonth.reduce((sum, b) => sum + (b.dayPrice ?? b.price), 0);

  return (
    <>
      <View style={styles.section}>
        {waiting.length > 0 ? (
          <>
            <SectionTitle
              title={answers ? `بانتظار ردّك: ${requestsText(waiting.length)}` : `بانتظار ردّ الصالة: ${requestsText(waiting.length)}`}
              action={waiting.length > REQUESTS_SHOWN ? 'عرض الكل' : undefined}
              onAction={toBookings}
            />
            <View style={styles.list}>
              {waiting.slice(0, REQUESTS_SHOWN).map((b) => (
                <RequestCard key={b.id} booking={b} />
              ))}
            </View>
          </>
        ) : (
          <View style={styles.block}>
            <View style={styles.calm}>
              <CheckCircle size={22} color={colors.green} weight="fill" />
              <T v="bodyM" color="green" style={{ flex: 1 }}>
                {answers ? 'لا طلبات بانتظار ردّك الآن' : 'لا طلبات بانتظار الردّ الآن'}
              </T>
            </View>
          </View>
        )}
      </View>

      {answers && owed.length > 0 ? (
        <View style={styles.section}>
          <SectionTitle title="عربون عليك إرجاعه" action={owed.length > SHOWN ? 'عرض الكل' : undefined} onAction={toBookings} />
          <View style={styles.list}>
            <T v="small" color="ink2">
              زبائن حوّلوا العربون ولم يتم حجزهم. يبقى المبلغ ديناً على الصالة حتى تُرجعه وتسجّل ذلك.
            </T>
            {owed.slice(0, SHOWN).map((b) => (
              <RefundDueRow key={b.id} booking={b} onRecord={() => onRefund(b)} />
            ))}
          </View>
        </View>
      ) : null}

      {todays.length > 0 ? (
        <View style={styles.section}>
          <SectionTitle title="مناسبات اليوم" />
          <View style={styles.list}>
            {todays.map((b) => (
              <TodayEvent key={b.id} booking={b} />
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.section}>
        <SectionTitle title="المناسبات القادمة" action={upcoming.length > SHOWN ? `عرض الكل (${upcoming.length})` : undefined} onAction={toBookings} />
        <View style={styles.list}>
          {upcoming.length > 0 ? (
            upcoming.slice(0, SHOWN).map((b) => <OwnerBookingRow key={b.id} booking={b} />)
          ) : (
            <T v="small" color="ink2">
              لا مناسبات مؤكدة قادمة بعد. الحجوزات التي تقبلها تظهر هنا.
            </T>
          )}
        </View>
      </View>

      {holds.length > 0 ? (
        <View style={styles.section}>
          <SectionTitle title="مبدئية بانتظار العربون" action={holds.length > SHOWN ? `عرض الكل (${holds.length})` : undefined} onAction={toBookings} />
          <View style={styles.list}>
            {holds.slice(0, SHOWN).map((b) => (
              <OwnerBookingRow key={b.id} booking={b} />
            ))}
          </View>
        </View>
      ) : null}

      <View style={styles.section}>
        <SectionTitle title={`${monthName(today)} بالأرقام`} />
        <View style={styles.stats}>
          <Stat value={num(thisMonth.length)} label="مناسبات مؤكدة هذا الشهر" />
          <Stat value={num(upcoming.length + todays.length)} label="مؤكدة من اليوم فصاعداً" />
          {!staff || can('accounts') ? <Stat value={num(rent)} unit="د.ل" label="إيجار المناسبات المؤكدة هذا الشهر" wide /> : null}
        </View>
      </View>

      {can('manual') ? (
        <View style={[styles.block, { marginTop: space.xxl }]}>
          <Button label="إضافة حجز أخذته بالهاتف" variant="outline" icon={CalendarDots} onPress={() => router.push('/owner/calendar')} />
        </View>
      ) : null}
    </>
  );
}

/** An employee who does not see bookings: their own days of work, and the hall's notices. */
function StaffHome() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { staff } = useSession();
  const shifts = useMyShifts();
  const notices = useNotices();
  const [refreshing, setRefreshing] = useState(false);
  const unread = notices.data?.filter((n) => !n.read).length ?? 0;

  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([shifts.refetch(), notices.refetch()]).catch(() => {});
    setRefreshing(false);
  };

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: insets.top + space.md, paddingBottom: space.xxxl, gap: space.lg }}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} />}
    >
      <View style={styles.top}>
        <T v="small" color="ink2" style={{ flex: 1 }} numberOfLines={1}>
          {staff ? `أهلاً ${staff.name}` : ''}
        </T>
        <View>
          <IconButton icon={Bell} label={unread ? `الإشعارات، ${unread} غير مقروءة` : 'الإشعارات'} onPress={() => router.push('/notices')} />
          {unread ? <View style={styles.unread} /> : null}
        </View>
      </View>
      <View style={styles.name}>
        <T v="h1">أيام عملي</T>
      </View>
      <MyShifts />
    </ScrollView>
  );
}

function Stat({ value, unit, label, wide }: { value: string; unit?: string; label: string; wide?: boolean }) {
  const styles = useStyles();
  return (
    <View style={[styles.stat, wide ? { flexBasis: '100%' } : null]}>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 6 }}>
        <T style={styles.statValue}>{value}</T>
        {unit ? (
          <T v="small" color="ink2">
            {unit}
          </T>
        ) : null}
      </View>
      <T v="small" color="ink2">
        {label}
      </T>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  top: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.xl },
  name: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.xl, minHeight: 44, marginTop: space.xs },
  caret: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center' },
  unread: {
    position: 'absolute',
    top: 1,
    end: 1,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.red,
    borderWidth: 2,
    borderColor: colors.bg,
  },
  block: { paddingHorizontal: space.xl, marginTop: space.lg },
  section: { marginTop: space.xxl },
  list: { paddingHorizontal: space.xl, gap: space.sm },
  calm: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.greenSoft,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingHorizontal: space.xl },
  stat: {
    flexGrow: 1,
    flexBasis: '45%',
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: space.lg,
  },
  statValue: { fontFamily: fonts.display, fontSize: 28, lineHeight: 40, color: colors.ink },
}));
