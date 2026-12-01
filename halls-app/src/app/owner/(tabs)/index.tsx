import { router } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addDays, todayISO } from '@/data/dates';
import { fmtDate, num, relDay } from '@/data/format';
import { useHall, useHallBookings, useSession } from '@/data/hooks';
import { slotOf } from '@/features/booking';
import { ContactButtons, OwnerBookingRow } from '@/features/owner';
import { fonts, makeStyles, radius, space, useColors } from '@/theme';
import { Button } from '@/ui/Button';
import { CalendarDots, CaretLeft, CheckCircle, Receipt, User } from '@/ui/icons';
import { Card, SectionTitle } from '@/ui/kit';
import { T } from '@/ui/T';

const WINDOW = 30;

export default function OwnerHome() {
  const colors = useColors();
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { user } = useSession();
  const hallId = user?.hallIds[0];
  const hall = useHall(hallId);
  const bookings = useHallBookings(hallId);

  if (!hall.data || !bookings.data) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  const h = hall.data;
  const all = bookings.data;
  const today = todayISO();
  // A rolling window says more than the calendar month, which is empty on the 30th.
  const to = addDays(today, WINDOW - 1);

  const review = all.filter((b) => b.status === 'review');
  const holds = all.filter((b) => b.status === 'tentative');
  const upcoming = all.filter((b) => b.status === 'confirmed' && b.date >= today);
  const thisMonth = all.filter((b) => b.status === 'confirmed' && b.date >= today && b.date <= to);
  const revenue = thisMonth.reduce((s, b) => s + b.price, 0);
  const next = upcoming[0];

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: colors.bg }}
      contentContainerStyle={{ paddingTop: insets.top + space.md, paddingBottom: space.xxxl }}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.head}>
        <View style={{ flex: 1 }}>
          <T v="small" color="ink2">
            لوحة الإدارة
          </T>
          <T v="h1" numberOfLines={1}>
            {h.name}
          </T>
        </View>
        <Button label="واجهة الزبائن" variant="outline" size="sm" full={false} icon={User} onPress={() => router.replace('/(tabs)')} />
      </View>

      {/* What needs the owner right now */}
      <View style={{ paddingHorizontal: space.xl, marginTop: space.lg }}>
        {review.length > 0 ? (
          <Pressable
            onPress={() => router.push('/owner/bookings')}
            accessibilityRole="button"
            style={({ pressed }) => [styles.alert, { opacity: pressed ? 0.9 : 1 }]}
          >
            <View style={styles.alertIcon}>
              <Receipt size={24} color={colors.primary} weight="bold" />
            </View>
            <View style={{ flex: 1 }}>
              <T v="h2" color="white">
                {review.length === 1 ? 'إيصال واحد بانتظار مراجعتك' : review.length === 2 ? 'إيصالان بانتظار مراجعتك' : `${review.length} إيصالات بانتظار مراجعتك`}
              </T>
              <T v="small" style={{ color: '#F1D9DE' }}>
                زبائن حوّلوا العربون وينتظرون تأكيدك
              </T>
            </View>
            <CaretLeft size={18} color={colors.white} weight="bold" />
          </Pressable>
        ) : (
          <View style={styles.calm}>
            <CheckCircle size={22} color={colors.green} weight="fill" />
            <T v="bodyM" color="green">
              لا شيء ينتظر مراجعتك الآن
            </T>
          </View>
        )}
      </View>

      {/* Month at a glance */}
      <View style={styles.stats}>
        <Stat value={`${thisMonth.length}`} unit={`من ${WINDOW}`} label="ليالٍ مؤكدة في الثلاثين يوماً القادمة" />
        <Stat value={`${holds.length}`} label="حجوزات مبدئية بانتظار العربون" />
        <Stat value={num(revenue)} unit="د.ل" label="إيجارات مؤكدة في الثلاثين يوماً القادمة" wide />
      </View>

      {next ? (
        <View style={{ marginTop: space.xxl }}>
          <SectionTitle title="المناسبة القادمة" />
          <View style={{ paddingHorizontal: space.xl }}>
            <Card style={{ gap: space.md }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
                <View style={{ flex: 1 }}>
                  <T v="caption" color="primary">
                    {relDay(next.date)} · {fmtDate(next.date)}
                  </T>
                  <T v="h2" numberOfLines={1}>
                    {next.customerName}
                  </T>
                  <T v="small" color="ink2">
                    {next.eventType} · {slotOf(h, next.slotId).label}
                    {next.guests ? ` · ${next.guests} ضيف` : ''}
                  </T>
                </View>
                <ContactButtons phone={next.customerPhone} />
              </View>
              <Button label="عرض الحجز" variant="soft" size="md" onPress={() => router.push(`/owner/booking/${next.id}`)} />
            </Card>
          </View>
        </View>
      ) : null}

      {upcoming.length > 1 ? (
        <View style={{ marginTop: space.xxl }}>
          <SectionTitle title="بعدها" action="التقويم" onAction={() => router.push('/owner/calendar')} />
          <View style={{ paddingHorizontal: space.xl, gap: space.sm }}>
            {upcoming.slice(1, 5).map((b) => (
              <OwnerBookingRow key={b.id} booking={b} hall={h} />
            ))}
          </View>
        </View>
      ) : null}

      <View style={{ paddingHorizontal: space.xl, marginTop: space.xxl }}>
        <Button label="إضافة حجز يدوي من التقويم" variant="outline" icon={CalendarDots} onPress={() => router.push('/owner/calendar')} />
      </View>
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
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.xl },
  alert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.md,
    backgroundColor: colors.primary,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  alertIcon: {
    width: 48,
    height: 48,
    borderRadius: 16,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  calm: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.greenSoft,
    borderRadius: radius.lg,
    padding: space.lg,
  },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: space.md, paddingHorizontal: space.xl, marginTop: space.md },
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
