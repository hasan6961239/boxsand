import { Redirect } from 'expo-router';

import { useSession } from '@/data/hooks';

/** Entry point: first-time visitors see the welcome screen, everyone else goes home. */
export default function Index() {
  const { user } = useSession();
  return <Redirect href={user ? '/(tabs)' : '/welcome'} />;
}
