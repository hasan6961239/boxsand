/**
 * Google sign-in through the phone's browser.
 *
 * The app never sees a Google password or token. It opens the server's sign-in
 * page in the browser; Google sends the person back to the server, and the
 * server sends the browser back to the app with a one-time code
 * (farahna://auth?code=…). Only this install can use that code, because it
 * must be handed in together with a secret this install made up before
 * leaving (the "verifier"; the server was only ever shown its hash).
 *
 * This needs no Google Play Services, so it also works on phones without them.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { api } from './api';
import { ApiError, type User } from './model';

/** Where the browser is sent back to. The app's own link scheme, declared in app.json. */
export const AUTH_RETURN = 'farahna://auth';

const PENDING_KEY = 'farahna.signin';
/** The server keeps a sign-in attempt open for ten minutes. */
const ATTEMPT_MS = 10 * 60_000;
/** How long to wait for the app link after the browser closes without handing one over. */
const LINK_GRACE_MS = 2500;

type Pending = { verifier: string; at: number };

const hex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

const base64Url = (b64: string) => b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function readPending(): Promise<Pending | null> {
  try {
    const raw = await AsyncStorage.getItem(PENDING_KEY);
    const p = raw ? (JSON.parse(raw) as Pending) : null;
    return p && typeof p.verifier === 'string' && Date.now() - p.at < ATTEMPT_MS ? p : null;
  } catch {
    return null;
  }
}

/** One exchange per code: the app link and the browser can both report the same one. */
const finishing = new Map<string, Promise<User>>();

/** Called when the app is opened through farahna://auth?code=… */
export function finishGoogleSignIn(code: string): Promise<User> {
  let run = finishing.get(code);
  if (!run) {
    run = (async () => {
      const pending = await readPending();
      if (!pending) throw new ApiError('SIGNIN_EXPIRED', 'انتهت صلاحية محاولة الدخول. حاول من جديد.');
      try {
        return await api.signInWithGoogleCode(code, pending.verifier);
      } finally {
        // The code works once; the secret that went with it is of no further use.
        AsyncStorage.removeItem(PENDING_KEY).catch(() => {});
      }
    })();
    finishing.set(code, run);
  }
  return run;
}

/** Whoever is waiting for the app link to arrive (see `startGoogleSignIn`). */
let linkWaiter: ((code: string) => void) | null = null;

/** The /auth screen reports the code it was opened with. Returns true if a sign-in screen is waiting for it. */
export function reportAuthCode(code: string): boolean {
  if (!linkWaiter) return false;
  linkWaiter(code);
  return true;
}

const codeIn = (url: string): string | null => {
  const m = /[?&]code=([^&#]+)/.exec(url);
  return m ? decodeURIComponent(m[1]) : null;
};

/**
 * Opens Google sign-in and resolves with the signed-in user, or null if the
 * person closed the browser without finishing.
 */
export async function startGoogleSignIn(): Promise<User | null> {
  if (Platform.OS === 'web') {
    // The web build is a development preview and has no app link to come back to.
    throw new ApiError('WEB_UNSUPPORTED', 'تسجيل الدخول عبر Google متاح في تطبيق الهاتف.');
  }
  const verifier = hex(Crypto.getRandomBytes(32));
  const challenge = base64Url(
    await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier, { encoding: Crypto.CryptoEncoding.BASE64 }),
  );
  await AsyncStorage.setItem(PENDING_KEY, JSON.stringify({ verifier, at: Date.now() } satisfies Pending));
  const url = api.googleStartUrl(challenge, AUTH_RETURN);

  const viaLink = new Promise<string>((resolve) => {
    linkWaiter = resolve;
  });
  try {
    let direct: string | null = null;
    let opened = false;
    try {
      const result = await WebBrowser.openAuthSessionAsync(url, AUTH_RETURN);
      opened = true;
      if (result.type === 'success') direct = codeIn(result.url);
    } catch {
      // No browser that can show a sign-in tab; the plain browser is tried next.
    }
    if (!opened) {
      try {
        await Linking.openURL(url);
      } catch {
        throw new ApiError('NO_BROWSER', 'لم نجد متصفحاً على هذا الجهاز. ثبّت متصفحاً مثل Chrome ثم حاول من جديد.');
      }
      // Nothing reports when a plain browser is closed, so the app link is the only way back.
      return await finishGoogleSignIn(await viaLink);
    }
    if (!direct) {
      // On Android the browser can report "closed" a moment before the app link arrives.
      direct = await Promise.race([viaLink, new Promise<null>((r) => setTimeout(() => r(null), LINK_GRACE_MS))]);
    }
    return direct ? await finishGoogleSignIn(direct) : null;
  } finally {
    linkWaiter = null;
  }
}
