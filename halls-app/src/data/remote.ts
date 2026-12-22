/**
 * The Api contract over HTTP, against the Cloudflare Worker in server/.
 * This file is the only place that knows about URLs, headers and tokens.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { File, UploadType } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { APP } from '@/config';
import { ApiError, MAX_RECEIPT_BYTES, type Api, type Booking, type BookingDetail, type Hall, type HallPhoto, type HallSummary, type OwnedHall, type ReceiptFile, type User } from './model';

/** Set at build time, e.g. EXPO_PUBLIC_API_URL=https://farahna.example.workers.dev */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

const TOKEN_KEY = 'farahna.session';
const INSTALL_KEY = 'farahna.install';
const MAX_PHOTO_SIDE = 1600;

/* ───────────── session token ───────────── */

// The keychain / keystore on phones. A browser has no equivalent, so the web
// build (used for development) falls back to local storage.
let cachedToken: string | null | undefined;

async function getToken(): Promise<string | null> {
  if (cachedToken !== undefined) return cachedToken;
  try {
    cachedToken = Platform.OS === 'web' ? await AsyncStorage.getItem(TOKEN_KEY) : await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    cachedToken = null;
  }
  return cachedToken;
}

async function setToken(token: string | null): Promise<void> {
  cachedToken = token;
  try {
    if (Platform.OS === 'web') await (token ? AsyncStorage.setItem(TOKEN_KEY, token) : AsyncStorage.removeItem(TOKEN_KEY));
    else await (token ? SecureStore.setItemAsync(TOKEN_KEY, token) : SecureStore.deleteItemAsync(TOKEN_KEY));
  } catch {
    // Storage unavailable: the session still works until the app is closed.
  }
}

/* ───────────── requests ───────────── */

type Body = { json?: unknown; blob?: Blob };

async function request<T>(method: string, path: string, body?: Body): Promise<T> {
  if (!API_URL) throw new ApiError('NOT_CONFIGURED', 'عنوان الخادم غير مضبوط في هذه النسخة.');
  const headers: Record<string, string> = {};
  const token = await getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  let payload: BodyInit | undefined;
  if (body?.blob) {
    headers['content-type'] = body.blob.type || 'image/jpeg';
    payload = body.blob;
  } else if (body?.json !== undefined) {
    headers['content-type'] = 'application/json';
    payload = JSON.stringify(body.json);
  }

  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, { method, headers, body: payload });
  } catch {
    throw new ApiError('NETWORK', 'تعذّر الاتصال بالخادم. تحقق من اتصالك بالإنترنت.');
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    // An empty or non-JSON body is handled by the status check below.
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(err?.code ?? `HTTP_${res.status}`, err?.message ?? 'حدث خطأ غير متوقع. حاول مرة أخرى.');
  }
  return data as T;
}

/** What the server said, from a response read elsewhere than `request` (a native upload). */
function answer<T>(status: number, text: string): T {
  let data: unknown = null;
  try {
    data = JSON.parse(text);
  } catch {
    // Handled by the status check below.
  }
  if (status < 200 || status >= 300) {
    const err = (data as { error?: { code?: string; message?: string } } | null)?.error;
    throw new ApiError(err?.code ?? `HTTP_${status}`, err?.message ?? 'حدث خطأ غير متوقع. حاول مرة أخرى.');
  }
  return data as T;
}

const TOO_LARGE_PDF = 'حجم ملف PDF أكبر من 3 ميغابايت. صوّر الإيصال بدلاً منه، أو اكتب رقم الحوالة فقط.';

/**
 * Sends a receipt file to its one place on the server. A photo is shrunk first;
 * a PDF goes as it is. On a phone a picked PDF may be a content:// address that
 * only the file system can read, so the file system sends it.
 */
async function uploadReceipt(bookingId: string, file: ReceiptFile): Promise<string> {
  const path = `/api/bookings/${bookingId}/receipt-image`;
  if (file.kind === 'image') return (await request<{ key: string }>('POST', path, { blob: await imageBlob(file.uri) })).key;
  if (file.size && file.size > MAX_RECEIPT_BYTES) throw new ApiError('TOO_LARGE', TOO_LARGE_PDF);
  if (Platform.OS === 'web') {
    const blob = await (await fetch(file.uri)).blob();
    if (blob.size > MAX_RECEIPT_BYTES) throw new ApiError('TOO_LARGE', TOO_LARGE_PDF);
    return (await request<{ key: string }>('POST', path, { blob: new Blob([blob], { type: 'application/pdf' }) })).key;
  }
  if (!API_URL) throw new ApiError('NOT_CONFIGURED', 'عنوان الخادم غير مضبوط في هذه النسخة.');
  const headers: Record<string, string> = { 'content-type': 'application/pdf' };
  const token = await getToken();
  if (token) headers.authorization = `Bearer ${token}`;
  let res;
  try {
    res = await new File(file.uri).upload(`${API_URL}${path}`, { httpMethod: 'POST', uploadType: UploadType.BINARY_CONTENT, headers, mimeType: 'application/pdf' });
  } catch {
    throw new ApiError('NETWORK', 'تعذّر رفع ملف الإيصال. تحقق من اتصالك بالإنترنت وحاول مرة أخرى.');
  }
  return answer<{ key: string }>(res.status, res.body).key;
}

/**
 * A booking of several days arrives one row per day. Everywhere a booking's
 * money shows (what to transfer, what is owed back), it is the whole
 * booking's: the day's own figures stay in `dayPrice` and `dayDeposit`.
 */
function whole<B extends Booking>(b: B): B {
  if (!b.group) return b;
  return { ...b, price: b.group.price, deposit: b.group.deposit, listPrice: b.group.listPrice, dayPrice: b.price, dayDeposit: b.deposit };
}
const wholeAll = <B extends Booking>(list: B[]): B[] => list.map(whole);

const get = <T,>(path: string) => request<T>('GET', path);
const post = <T,>(path: string, json?: unknown) => request<T>('POST', path, json === undefined ? undefined : { json });

const query = (params: Record<string, string | undefined>) => {
  const parts = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== '')
    .map(([k, v]) => `${k}=${encodeURIComponent(v as string)}`);
  return parts.length ? `?${parts.join('&')}` : '';
};

/** Photo paths come back relative to the server. */
const absolute = (p: HallPhoto): HallPhoto => ({ id: p.id, url: p.url.startsWith('http') ? p.url : `${API_URL}${p.url}` });
const withPhotos = <H extends Hall>(h: H): H => ({
  ...h,
  photos: h.photos.map(absolute),
  logo: h.logo ? (h.logo.startsWith('http') ? h.logo : `${API_URL}${h.logo}`) : null,
});

/**
 * Picked photos are often 4000 px wide and several megabytes. Shrinking them
 * on the phone keeps uploads quick on a mobile connection.
 */
async function imageBlob(uri: string): Promise<Blob> {
  let out = uri;
  try {
    const source = await ImageManipulator.manipulate(uri).renderAsync();
    const longest = Math.max(source.width, source.height);
    const context = ImageManipulator.manipulate(uri);
    if (longest > MAX_PHOTO_SIDE) {
      context.resize(source.width >= source.height ? { width: MAX_PHOTO_SIDE } : { height: MAX_PHOTO_SIDE });
    }
    const rendered = await context.renderAsync();
    out = (await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 })).uri;
  } catch {
    // If the image cannot be processed, the original is sent and the server's size limit decides.
  }
  const blob = await (await fetch(out)).blob();
  return blob.type === 'image/jpeg' ? blob : new Blob([blob], { type: 'image/jpeg' });
}

async function installId(): Promise<string> {
  let id = await AsyncStorage.getItem(INSTALL_KEY);
  if (!id) {
    // Unguessable: the server treats it as this install's name.
    id = Crypto.randomUUID();
    await AsyncStorage.setItem(INSTALL_KEY, id);
  }
  return id;
}

async function openSession(r: { token: string; user: User }): Promise<User> {
  await setToken(r.token);
  return r.user;
}

export const remoteApi: Api = {
  config: () => get('/api/config'),

  async getSession() {
    if (!(await getToken())) return null;
    const me = await get<User | null>('/api/me');
    // The server no longer knows this token (expired, or the account was blocked).
    if (!me) await setToken(null);
    return me;
  },
  googleStartUrl: (challenge, returnTo) => `${API_URL}/api/auth/google/start${query({ challenge, return: returnTo })}`,
  signInWithGoogleCode: async (code, verifier) => openSession(await post('/api/auth/exchange', { code, verifier })),
  signInDev: async (email, name) => openSession(await post('/api/auth/dev', { email, name })),
  phoneRegister: async (name, phone, password, code) => openSession(await post('/api/auth/phone/register', { name, phone, password, code })),
  phoneCode: (phone, purpose) => post('/api/auth/phone/code', { phone, purpose }),
  phoneReset: async (phone, code, password) => openSession(await post('/api/auth/phone/reset', { phone, code, password })),
  phoneSignIn: async (phone, password) => openSession(await post('/api/auth/phone/login', { phone, password })),
  signInApple: async (idToken, nonce, name) => openSession(await post('/api/auth/apple', { idToken, nonce, name })),
  async changePassword(current, next) {
    await post('/api/me/password', { current, next });
  },
  async signOut() {
    try {
      await post('/api/auth/logout');
    } finally {
      // Signing out must work offline too; the token is dropped either way.
      await setToken(null);
    }
  },
  updateProfile: (patch) => request('PATCH', '/api/me', { json: patch }),
  async deleteAccount() {
    await request('DELETE', '/api/me');
    await setToken(null);
  },
  async registerDevice(pushToken) {
    await post('/api/devices', { installId: await installId(), platform: Platform.OS, appVersion: APP.version, pushToken: pushToken ?? undefined });
  },

  listCities: () => get('/api/cities'),
  async listHalls(q) {
    const list = await get<HallSummary[]>(
      `/api/halls${query({ city: q.cityId, audience: q.audience === 'all' ? undefined : q.audience, date: q.date, q: q.text })}`,
    );
    return list.map(withPhotos);
  },
  getHall: async (id) => withPhotos(await get<Hall>(`/api/halls/${id}`)),
  getAvailability: (hallId, from, to) => get(`/api/halls/${hallId}/availability${query({ from, to })}`),
  revealContact: (hallId, kind, bookingId) => post(`/api/halls/${hallId}/contact`, { kind, bookingId }),

  listFavorites: () => get('/api/favorites'),
  toggleFavorite: (hallId) => post(`/api/favorites/${hallId}`),

  createBooking: async (input) => whole(await post<Booking>('/api/bookings', input)),
  askPrice: (input) => post('/api/price-requests', input),
  listPriceRequests: () => get('/api/price-requests'),
  getPriceRequest: (id) => get(`/api/price-requests/${id}`),
  bookPriceRequest: async (id, deposit) => whole(await post<Booking>(`/api/price-requests/${id}/book`, { deposit })),
  cancelPriceRequest: async (id) => {
    await post(`/api/price-requests/${id}/cancel`);
  },
  listHallPriceRequests: (hallId) => get(`/api/owner/halls/${hallId}/price-requests`),
  answerPriceRequest: (id, price, note) => post(`/api/owner/price-requests/${id}/answer`, price === null ? { decline: true, note } : { price, note }),
  listMyBookings: async () => wholeAll(await get<Booking[]>('/api/bookings')),
  getBooking: async (id) => whole(await get<BookingDetail>(`/api/bookings/${id}`)),
  async submitReceipt(id, receipt) {
    const imageKey = receipt.file ? await uploadReceipt(id, receipt.file) : undefined;
    return whole(await post<Booking>(`/api/bookings/${id}/receipt`, { reference: receipt.reference, methodId: receipt.methodId, imageKey }));
  },
  async receiptImage(id, version) {
    const token = await getToken();
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    const uri = `${API_URL}/api/bookings/${id}/receipt-image${query({ v: version ? String(version) : undefined })}`;
    if (Platform.OS === 'web') {
      // An <img> cannot send the session with its request, so the picture is fetched here and handed over as a local link.
      const res = await fetch(uri, { headers });
      if (!res.ok) throw new ApiError(`HTTP_${res.status}`, 'تعذّر تحميل ملف الإيصال.');
      return { uri: URL.createObjectURL(await res.blob()), headers: {} };
    }
    return { uri, headers };
  },
  cancelBooking: async (id) => whole(await post<Booking>(`/api/bookings/${id}/cancel`)),
  rateBooking: async (id, stars) => whole(await post<Booking>(`/api/bookings/${id}/rate`, { stars })),

  listOwnedHalls: async () => (await get<OwnedHall[]>('/api/owner/halls')).map(withPhotos),
  getOwnedHall: async (id) => withPhotos(await get<OwnedHall>(`/api/owner/halls/${id}`)),
  listHallBookings: async (hallId) => wholeAll(await get<Booking[]>(`/api/owner/halls/${hallId}/bookings`)),
  decideBooking: async (id, decision, note, word) => whole(await post<Booking>(`/api/owner/bookings/${id}/decision`, { decision, note, ...word })),
  markRefunded: async (id) => whole(await post<Booking>(`/api/owner/bookings/${id}/refunded`)),
  markMissing: async (id) => whole(await post<Booking>(`/api/owner/bookings/${id}/missing`)),
  createManualBooking: async (hallId, input) => whole(await post<Booking>(`/api/owner/halls/${hallId}/bookings`, input)),
  listBlocks: (hallId) => get(`/api/owner/halls/${hallId}/blocks`),
  async setBlock(hallId, date, periodId, blocked, reason) {
    await post(`/api/owner/halls/${hallId}/blocks`, { date, periodId, blocked, reason });
  },
  updateHall: async (hallId, patch) => withPhotos(await request<OwnedHall>('PATCH', `/api/owner/halls/${hallId}`, { json: patch })),
  addHallPhoto: async (hallId, imageUri) =>
    absolute(await request<HallPhoto>('POST', `/api/owner/halls/${hallId}/photos`, { blob: await imageBlob(imageUri) })),
  async removeHallPhoto(hallId, photoId) {
    await request('DELETE', `/api/owner/halls/${hallId}/photos/${photoId}`);
  },
  async orderHallPhotos(hallId, photoIds) {
    await request('PUT', `/api/owner/halls/${hallId}/photos/order`, { json: { order: photoIds } });
  },
  listContacts: (hallId) => get(`/api/owner/halls/${hallId}/contacts`),

  myShifts: () => get('/api/staff/shifts'),
  listStaff: (hallId) => get(`/api/owner/halls/${hallId}/staff`),
  addStaff: (hallId, input) => post(`/api/owner/halls/${hallId}/staff`, input),
  updateStaff: (hallId, staffId, patch) => request('PATCH', `/api/owner/halls/${hallId}/staff/${staffId}`, { json: patch }),
  async removeStaff(hallId, staffId) {
    await request('DELETE', `/api/owner/halls/${hallId}/staff/${staffId}`);
  },
  listShifts: (hallId, q) => get(`/api/owner/halls/${hallId}/shifts${query('bookingId' in q ? { bookingId: q.bookingId } : { from: q.from, to: q.to, staffId: q.staffId })}`),
  addShifts: (hallId, input) => post(`/api/owner/halls/${hallId}/shifts`, input),
  updateShift: (hallId, shiftId, patch) => request('PATCH', `/api/owner/halls/${hallId}/shifts/${shiftId}`, { json: patch }),
  async removeShift(hallId, shiftId) {
    await request('DELETE', `/api/owner/halls/${hallId}/shifts/${shiftId}`);
  },

  getMenu: (hallId) => get(`/api/owner/halls/${hallId}/food/menu`),
  addMenuItem: (hallId, input) => post(`/api/owner/halls/${hallId}/food/menu`, input),
  updateMenuItem: (hallId, itemId, patch) => request('PATCH', `/api/owner/halls/${hallId}/food/menu/${itemId}`, { json: patch }),
  async removeMenuItem(hallId, itemId) {
    await request('DELETE', `/api/owner/halls/${hallId}/food/menu/${itemId}`);
  },
  addCaterer: (hallId, input) => post(`/api/owner/halls/${hallId}/food/caterers`, input),
  updateCaterer: (hallId, catererId, patch) => request('PATCH', `/api/owner/halls/${hallId}/food/caterers/${catererId}`, { json: patch }),
  async removeCaterer(hallId, catererId) {
    await request('DELETE', `/api/owner/halls/${hallId}/food/caterers/${catererId}`);
  },
  listFood: (hallId, from, to) => get(`/api/owner/halls/${hallId}/food${query({ from, to })}`),
  bookingFood: (hallId, bookingId) => get(`/api/owner/halls/${hallId}/food${query({ bookingId })}`),
  updateBookingFood: (hallId, bookingId, patch) => request('PATCH', `/api/owner/halls/${hallId}/food/bookings/${bookingId}`, { json: patch }),
  addFood: (hallId, bookingId, input) => post(`/api/owner/halls/${hallId}/food/bookings/${bookingId}/lines`, input),
  updateFood: (hallId, lineId, patch) => request('PATCH', `/api/owner/halls/${hallId}/food/lines/${lineId}`, { json: patch }),
  async removeFood(hallId, lineId) {
    await request('DELETE', `/api/owner/halls/${hallId}/food/lines/${lineId}`);
  },
  getStore: (hallId) => get(`/api/owner/halls/${hallId}/store`),
  storeMoves: (hallId, q) => get(`/api/owner/halls/${hallId}/store/moves${query({ itemId: q.itemId, from: q.from, to: q.to })}`),
  addStoreItem: (hallId, input) => post(`/api/owner/halls/${hallId}/store`, input),
  updateStoreItem: (hallId, itemId, patch) => request('PATCH', `/api/owner/halls/${hallId}/store/${itemId}`, { json: patch }),
  async removeStoreItem(hallId, itemId) {
    await request('DELETE', `/api/owner/halls/${hallId}/store/${itemId}`);
  },
  addStoreMove: (hallId, input) => post(`/api/owner/halls/${hallId}/store/moves`, input),
  undoStoreMove: (hallId, moveId) => request('DELETE', `/api/owner/halls/${hallId}/store/moves/${moveId}`),

  bookingAccount: (hallId, bookingId) => get(`/api/owner/halls/${hallId}/accounts/bookings/${bookingId}`),
  addPayment: (hallId, bookingId, input) => post(`/api/owner/halls/${hallId}/accounts/bookings/${bookingId}/payments`, input),
  removePayment: (hallId, paymentId) => request('DELETE', `/api/owner/halls/${hallId}/accounts/payments/${paymentId}`),
  addCharge: (hallId, bookingId, input) => post(`/api/owner/halls/${hallId}/accounts/bookings/${bookingId}/charges`, input),
  removeCharge: (hallId, chargeId) => request('DELETE', `/api/owner/halls/${hallId}/accounts/charges/${chargeId}`),
  async invoiceLink(hallId, bookingId) {
    const { path } = await post<{ path: string }>(`/api/owner/halls/${hallId}/accounts/bookings/${bookingId}/invoice`);
    return `${API_URL}${path}`;
  },
  listExpenses: (hallId, from, to) => get(`/api/owner/halls/${hallId}/accounts/expenses${query({ from, to })}`),
  addExpense: (hallId, input) => post(`/api/owner/halls/${hallId}/accounts/expenses`, input),
  updateExpense: (hallId, expenseId, patch) => request('PATCH', `/api/owner/halls/${hallId}/accounts/expenses/${expenseId}`, { json: patch }),
  async removeExpense(hallId, expenseId) {
    await request('DELETE', `/api/owner/halls/${hallId}/accounts/expenses/${expenseId}`);
  },
  accountsReport: (hallId, from, to) => get(`/api/owner/halls/${hallId}/accounts/report${query({ from, to })}`),
  getAccountsSettings: (hallId) => get(`/api/owner/halls/${hallId}/accounts/settings`),
  saveAccountsSettings: (hallId, patch) => request('PATCH', `/api/owner/halls/${hallId}/accounts/settings`, { json: patch }),

  listNotices: () => get('/api/notices'),
  async markNoticesRead() {
    await post('/api/notices/read');
  },
};
