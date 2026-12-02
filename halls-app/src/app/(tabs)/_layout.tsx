import { Tabs } from 'expo-router/js-tabs';

import { useMyBookings } from '@/data/hooks';
import { TabBar, type TabMeta } from '@/features/TabBar';
import { useColors } from '@/theme';
import { Heart, House, Ticket, User } from '@/ui/icons';
import { customerOnly } from '@/features/customerOnly';

function CustomerTabs() {
  const colors = useColors();
  const bookings = useMyBookings();
  // Holds still waiting for a deposit are the one thing worth a badge.
  const waiting = bookings.data?.filter((b) => b.status === 'tentative').length ?? 0;

  const meta: TabMeta = {
    index: { label: 'الرئيسية', icon: House },
    bookings: { label: 'حجوزاتي', icon: Ticket, badge: waiting },
    favorites: { label: 'المفضلة', icon: Heart },
    account: { label: 'حسابي', icon: User },
  };

  return (
    <Tabs
      tabBar={(props) => <TabBar {...props} meta={meta} />}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.bg } }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="bookings" />
      <Tabs.Screen name="favorites" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}

export default customerOnly(CustomerTabs);
