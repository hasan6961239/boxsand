/**
 * Sign in with Apple on the iPhone: Apple's own sheet, then a token the server
 * checks. A random nonce ties the token to this sign-in: the app gives Apple
 * its hash and the server the nonce itself.
 */
import * as AppleAuthentication from 'expo-apple-authentication';
import * as Crypto from 'expo-crypto';
import { Platform } from 'react-native';

import { ApiError } from './model';

export type AppleGrant = { idToken: string; nonce: string; name: string };

/** Whether this phone can show Apple's sign-in (iOS 13+; never Android or the web). */
export async function appleAvailable(): Promise<boolean> {
  if (Platform.OS !== 'ios') return false;
  return AppleAuthentication.isAvailableAsync().catch(() => false);
}

/** Null when the person closed Apple's sheet without signing in. */
export async function startAppleSignIn(): Promise<AppleGrant | null> {
  const nonce = `${Crypto.randomUUID()}${Crypto.randomUUID()}`;
  const hashed = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce);
  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
      nonce: hashed,
    });
    if (!credential.identityToken) throw new ApiError('APPLE', 'تعذّر الدخول بحساب Apple. حاول مرة أخرى.');
    // Apple gives the name on the first sign-in only; the server keeps it from then on.
    const name = [credential.fullName?.givenName, credential.fullName?.familyName].filter(Boolean).join(' ');
    return { idToken: credential.identityToken, nonce, name };
  } catch (e) {
    if ((e as { code?: string }).code === 'ERR_REQUEST_CANCELED') return null;
    if (e instanceof ApiError) throw e;
    throw new ApiError('APPLE', 'تعذّر الدخول بحساب Apple. حاول مرة أخرى.');
  }
}
