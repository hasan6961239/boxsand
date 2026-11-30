import { demoApi } from './demo';
import type { Api } from './types';

/**
 * The one place that decides which backend the app talks to. Swapping the demo
 * adapter for the Supabase adapter happens here and nowhere else.
 */
export const api: Api = demoApi;
