import { Redirect } from 'expo-router';
import type { ComponentType } from 'react';

import { useSession } from '@/data/hooks';

/**
 * A screen of the customer side. An account that manages a hall stays on the
 * hall's side of the app: it cannot browse or book as a customer unless it
 * signs out and signs in with another account. (The server refuses its
 * bookings too.)
 */
export function customerOnly<P extends object>(Screen: ComponentType<P>) {
  function CustomerScreen(props: P) {
    const { isOwner } = useSession();
    if (isOwner) return <Redirect href="/owner" />;
    return <Screen {...props} />;
  }
  CustomerScreen.displayName = `customerOnly(${Screen.displayName ?? Screen.name ?? 'Screen'})`;
  return CustomerScreen;
}
