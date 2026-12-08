import { useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';

import { useMyShifts } from '@/data/hooks';
import { MyShifts } from '@/features/staff/MyShifts';
import { space, useColors } from '@/theme';
import { Header } from '@/ui/kit';

/** An employee's own days of work, for those whose first tab is the hall's day. */
export default function MyShiftsScreen() {
  const colors = useColors();
  const shifts = useMyShifts();
  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await shifts.refetch().catch(() => {});
    setRefreshing(false);
  };
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Header title="أيام عملي" />
      <ScrollView
        contentContainerStyle={{ paddingTop: space.sm, paddingBottom: space.xxxl }}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.primaryText} colors={[colors.primary]} />}
      >
        <MyShifts />
      </ScrollView>
    </View>
  );
}
