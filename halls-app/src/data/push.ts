/**
 * Phone notifications. The server sends them through Firebase (see
 * server/src/push.ts): ordinary ones on the "default" channel, and a request
 * waiting for a hall's answer on the loud "ring" channel, again every minute
 * until it is answered.
 *
 * Everything here fails soft. On a phone without Google services, in a build
 * without Firebase configuration, in the browser, or with permission refused,
 * nothing is registered and the app carries on: an open app still rings by
 * itself (features/ring).
 */
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { api } from './api';

export type PushData = { kind?: string; bookingId?: string; requestId?: string };

let configured = false;

/** How a notification behaves when it arrives while the app is open. Call once. */
export function configureNotifications(): void {
  if (configured || Platform.OS === 'web') return;
  configured = true;
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const data = notification.request.content.data as PushData | undefined;
      // An open app is already ringing for a waiting request on its own screen;
      // the notification must not ring on top of it.
      const ring = data?.kind === 'ring';
      return { shouldShowBanner: !ring, shouldShowList: true, shouldPlaySound: !ring, shouldSetBadge: false };
    },
  });
}

// The linter cannot follow the package's re-exported enums; they exist (the type checker agrees).
/* eslint-disable import/namespace */
/** The channels the server names. Android asks for them before the first notification can sound. */
async function ensureChannels(): Promise<void> {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync('default', {
    name: 'تحديثات الحجوزات',
    importance: Notifications.AndroidImportance.DEFAULT,
  });
  await Notifications.setNotificationChannelAsync('ring', {
    name: 'طلبات حجز بانتظار الرد',
    description: 'يرنّ الهاتف عند وصول إيصال عربون حتى تقبلوا الطلب أو ترفضوه.',
    importance: Notifications.AndroidImportance.MAX,
    sound: 'ring.wav',
    enableVibrate: true,
    vibrationPattern: [0, 700, 400, 700, 400, 700],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    audioAttributes: {
      usage: Notifications.AndroidAudioUsage.NOTIFICATION_RINGTONE,
      contentType: Notifications.AndroidAudioContentType.SONIFICATION,
    },
  });
}
/* eslint-enable import/namespace */

/**
 * Asks once for permission, then tells the server where this phone can be
 * reached. The server ties that address to the signed-in session, so this is
 * called again whenever the account changes.
 */
export async function registerForPush(): Promise<void> {
  // The server sends through Firebase, which reaches Android phones. (An iPhone
  // needs Apple's own service set up first; until then it relies on the open app.)
  if (Platform.OS !== 'android') return;
  try {
    await ensureChannels();
    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) permission = await Notifications.requestPermissionsAsync();
    if (!permission.granted) return;
    const token = await Notifications.getDevicePushTokenAsync();
    if (typeof token.data === 'string' && token.data) await api.registerDevice(token.data);
  } catch {
    // No Google services or no Firebase configuration in this build: nothing to register.
  }
}

/** Runs `onToken` whenever the phone is given a new address. Returns how to stop listening. */
export function onPushToken(onToken: (token: string) => void): () => void {
  if (Platform.OS !== 'android') return () => {};
  const sub = Notifications.addPushTokenListener((token) => {
    if (typeof token.data === 'string' && token.data) onToken(token.data);
  });
  return () => sub.remove();
}

/**
 * Runs `open` when a notification is tapped, including the one that launched
 * the app. Returns how to stop listening.
 */
export function onNotificationTap(open: (data: PushData) => void): () => void {
  if (Platform.OS === 'web') return () => {};
  const dataOf = (response: Notifications.NotificationResponse | null): PushData | null =>
    (response?.notification.request.content.data as PushData | undefined) ?? null;
  let live = true;
  Notifications.getLastNotificationResponseAsync()
    .then((response) => {
      const data = dataOf(response);
      if (live && data) open(data);
    })
    .catch(() => {});
  const sub = Notifications.addNotificationResponseReceivedListener((response) => {
    const data = dataOf(response);
    if (data) open(data);
  });
  return () => {
    live = false;
    sub.remove();
  };
}
