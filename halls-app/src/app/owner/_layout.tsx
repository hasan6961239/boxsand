import { Redirect, Stack } from 'expo-router';

import { useSession } from '@/data/hooks';
import { useColors } from '@/theme';

/** Everything under /owner is for accounts that manage a hall. */
export default function OwnerLayout() {
  const colors = useColors();
  const { isOwner } = useSession();
  if (!isOwner) return <Redirect href="/(tabs)" />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />;
}
