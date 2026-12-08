import { Tabs } from 'expo-router/js-tabs';

import { useOwnerHall, useSession, useWaitingByHall } from '@/data/hooks';
import { TabBar, type TabMeta } from '@/features/TabBar';
import { useColors } from '@/theme';
import { CalendarDots, ClockUser, Gear, House, ListChecks, SquaresFour, UserCircle } from '@/ui/icons';

export default function OwnerTabs() {
  const colors = useColors();
  const { can, staff } = useSession();
  const { hall } = useOwnerHall();
  // Requests waiting for an answer are the one thing worth a badge, whichever hall they are for.
  const waiting = useWaitingByHall().reduce((n, w) => n + w.waiting.length, 0);

  // An employee sees the parts the owner opened to them; a tab left out of `meta` is not shown.
  const bookings = can('bookings');
  const meta: TabMeta = {
    index: bookings ? { label: 'اليوم', icon: House } : { label: 'أيام عملي', icon: ClockUser },
    ...(bookings
      ? {
          calendar: { label: 'التقويم', icon: CalendarDots },
          bookings: { label: 'حجوزاتي', icon: ListChecks, badge: can('decide') ? waiting : 0 },
        }
      : {}),
    // The internal system: the team, the kitchen and the store, for whoever may use one of them.
    ...(hall?.erp && (can('staff') || can('food') || can('accounts')) ? { erp: { label: 'المنظومة', icon: SquaresFour } } : {}),
    hall: staff && !can('settings') ? { label: 'حسابي', icon: UserCircle } : { label: 'الصالة', icon: Gear },
  };

  return (
    <Tabs tabBar={(props) => <TabBar {...props} meta={meta} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="calendar" />
      <Tabs.Screen name="bookings" />
      <Tabs.Screen name="erp" />
      <Tabs.Screen name="hall" />
    </Tabs>
  );
}
