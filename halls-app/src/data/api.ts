import type { Api } from './model';
import { remoteApi } from './remote';

/**
 * The one place that decides which backend the app talks to: the Cloudflare
 * Worker in server/, reached at EXPO_PUBLIC_API_URL.
 */
export const api: Api = remoteApi;

export { API_URL } from './remote';
