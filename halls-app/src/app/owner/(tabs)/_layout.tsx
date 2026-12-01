import { Tabs } from 'expo-router/js-tabs';

import { useHallBookings, useOwnerHall } from '@/data/hooks';
import { TabBar, type TabMeta } from '@/features/TabBar';
import { useColors } from '@/theme';
import { CalendarDots, Gear, House, ListChecks } from '@/ui/icons';

export default function OwnerTabs() {
  const colors = useColors();
  const { hallId } = useOwnerHall();
  const bookings = useHallBookings(hallId);
  // Requests waiting for the hall's answer are the one thing worth a badge.
  const waiting = bookings.data?.filter((b) => b.status === 'review').length ?? 0;

  const meta: TabMeta = {
    index: { label: 'اليوم', icon: House },
    calendar: { label: 'التقويم', icon: CalendarDots },
    bookings: { label: 'الحجوزات', icon: ListChecks, badge: waiting },
    hall: { label: 'الصالة', icon: Gear },
  };

  return (
    <Tabs tabBar={(props) => <TabBar {...props} meta={meta} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="calendar" />
      <Tabs.Screen name="bookings" />
      <Tabs.Screen name="hall" />
    </Tabs>
  );
}
