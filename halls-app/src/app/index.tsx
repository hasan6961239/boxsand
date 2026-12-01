import { Redirect } from 'expo-router';

import { useOnboarding, useSession } from '@/data/hooks';

/**
 * Entry point. The welcome screen shows once per phone; after that a hall's
 * staff land on their hall, and everyone else on the list of halls.
 */
export default function Index() {
  const { user, isOwner } = useSession();
  const { seen } = useOnboarding();
  if (!user && !seen) return <Redirect href="/welcome" />;
  return <Redirect href={isOwner ? '/owner' : '/(tabs)'} />;
}
