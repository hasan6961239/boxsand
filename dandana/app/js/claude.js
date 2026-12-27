// Claude (Anthropic) in دندنة, with the user's own API key kept on the device.
// Four jobs: tidy song names, build a playlist from a sentence, translate or
// explain lyrics, and suggest new songs from what you listen to. Claude can't
// hear audio, so writing lyrics from a song stays with Gemini / Groq.
//
// The official SDK (@anthropic-ai/sdk, bundled in vendor/) is loaded only the
// first time one of these is used. Requests go straight from the device to
// api.anthropic.com.
import * as lib from './library.js';
import { steady, turn } from './turns.js';
import { norm } from './util.js';

export const MODEL = 'claude-opus-5-5';
// A request the model declines is re-run on another model inside the same call.
const FALLBACK = { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' };

let sdk = null;
let client = null;
let clientKey = '';

export const cleanKey = (k) => (k || '').replace(/\s+/g, '');
export const hasClaude = () => !!cleanKey(lib.key('claudeKey'));

async function getClient() {
  const key = cleanKey(lib.key('claudeKey'));
  if (!key) throw new Error('أضف مفتاح Claude من الإعدادات أولاً');
  if (!sdk) {
    try { sdk = await import('./vendor/anthropic-sdk.js'); } catch { throw new Error('ما قدرت نحمّل Claude — تأكد من الإنترنت وجرّب مرة ثانية'); }
  }
  if (!client || clientKey !== key) {
    // The key is the user's own: it stays on this device and is sent only to Anthropic.
    client = new sdk.default({ apiKey: key, dangerouslyAllowBrowser: true, timeout: 180_000, maxRetries: 2 });
    clientKey = key;
  }
  return client;
}

const apiMessage = (e) => (e.error && e.error.error && e.error.error.message) || e.message;

/** SDK errors → a short Arabic message (typed classes, most specific first). */
function friendly(e) {
  const A = sdk && sdk.default;
  if (!A || !(e instanceof A.AnthropicError)) return e;
  if (e instanceof A.APIUserAbortError) return Object.assign(new Error('أُلغي'), { aborted: true });
  if (e instanceof A.AuthenticationError) return Object.assign(new Error('مفتاح Claude غير صحيح — راجعه في الإعدادات'), { badKey: true });
  if (e instanceof A.PermissionDeniedError) return Object.assign(new Error('المفتاح ما عندهش صلاحية: ' + apiMessage(e)), { badKey: true });
  if (e instanceof A.NotFoundError) return new Error('النموذج مش متاح لهذا المفتاح');
  if (e instanceof A.RateLimitError) return Object.assign(new Error('طلبات كثيرة على المفتاح — استنى دقيقة وجرّب'), { limit: true });
  if (e instanceof A.BadRequestError) return Object.assign(new Error('Anthropic رفضت الطلب (تأكد من الرصيد في platform.claude.com): ' + apiMessage(e)), { limit: /credit|balance|billing/i.test(apiMessage(e)) });
  if (e instanceof A.InternalServerError) return new Error('خوادم Claude مشغولة — جرّب بعد شوي');
  if (e instanceof A.APIConnectionError) return new Error('ما قدرت نوصل لـ Claude — تأكد من الإنترنت');
  if (e instanceof A.APIError) return new Error(`خطأ من Claude (${e.status}): ${apiMessage(e)}`);
  return new Error('رد Claude ناقص أو مش مفهوم — جرّب مرة ثانية');
}

function checkStop(msg) {
  if (msg.stop_reason === 'refusal') throw new Error('Claude اعتذر عن هذا الطلب');
  if (msg.stop_reason === 'max_tokens') throw new Error('الرد طلع أطول من اللازم — جرّب بعدد أقل');
}

/** One request whose answer must match `schema`. Returns the parsed object. bg: behind the screen, it waits for its turn. */
async function askJSON({ system, content, schema, effort = 'low', signal, bg }) {
  if (bg) return turn('claude', () => askJSON({ system, content, schema, effort, signal }), signal);
  const c = await getClient();
  try {
    const msg = await c.beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      ...FALLBACK,
      system,
      messages: [{ role: 'user', content }],
      output_config: { effort, format: sdk.betaJSONSchemaOutputFormat(schema) },
    }, { signal });
    checkStop(msg);
    if (!msg.parsed_output) throw new Error('رد Claude ما كانش بالشكل المطلوب — جرّب مرة ثانية');
    return msg.parsed_output;
  } catch (e) { throw friendly(e); }
}

/** A streamed text answer. onText(fullTextSoFar) on every piece. */
async function streamText({ system, content, effort = 'medium', onText, signal }) {
  const c = await getClient();
  try {
    const stream = c.beta.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      ...FALLBACK,
      system,
      messages: [{ role: 'user', content }],
      output_config: { effort },
    }, { signal });
    // Collect every text block: after a mid-answer fallback the second model continues in a new block.
    let out = '';
    stream.on('text', (delta) => { out += delta; onText && onText(out); });
    const msg = await stream.finalMessage();
    checkStop(msg);
    return out.trim();
  } catch (e) { throw friendly(e); }
}

/** Checks the key (free: reads the model's details). Returns the model's name. */
export async function testKey() {
  const c = await getClient();
  try {
    const m = await c.models.retrieve(MODEL);
    return m.display_name || MODEL;
  } catch (e) { throw friendly(e); }
}

const clean = (s) => String(s == null ? '' : s).replace(/[\t\n\r|]+/g, ' ').trim();
const obj = (properties) => ({ type: 'object', additionalProperties: false, required: Object.keys(properties), properties });

// ---------------------------------------------------------------- 1. names

const NAMES_SYSTEM = `You tidy the song list of a personal music library app used mostly by Arabic speakers (Libya and the wider Arab world).
Each line is one song: its number, then file name, title, artist and album, tab-separated, as the app read them from the file's tags or name.
Return a fix only for songs whose title, artist or album is clearly wrong or messy, for example:
- junk in a name: "Official Video", "Official Music Video", "Lyrics", "HD", "4K", "كليب", "فيديو كليب", "حصرياً", channel or site names (Rotana, Mazzika, YouTube), track numbers, file extensions, emojis, hashtags
- the artist written inside the title (like "عمرو دياب - تملي معاك") while the artist field is empty, wrong or a channel name
- an artist field holding a YouTube channel or record label instead of the singer
- broken characters you can decode with certainty
Rules:
- Keep every name in the language and script it is written in. Never translate or transliterate.
- Use only what the line shows, plus spellings you are certain of for well-known artists and songs. When unsure, leave the song out.
- For a fixed song return all three fields with their final values: copy the ones that don't change, and use "" for an unknown album.
- Leave out songs that are already fine. An empty list is a good answer.`;

const NAMES_SCHEMA = obj({
  fixes: { type: 'array', items: obj({ n: { type: 'integer' }, title: { type: 'string' }, artist: { type: 'string' }, album: { type: 'string' } }) },
});

/**
 * Proposed name fixes for `tracks`, asked in batches.
 * Returns [{t, title, artist, album}] for songs where something changes.
 * onPart(songs looked at, their fixes) after every answer, so nothing is lost when it stops.
 */
export async function suggestNames(tracks, { onProgress, onPart, signal, bg } = {}) {
  const BATCH = 40;
  const out = [];
  for (let i = 0; i < tracks.length; i += BATCH) {
    const part = tracks.slice(i, i + BATCH);
    const lines = part.map((t, k) => [k + 1, t.fileName, t.title, t.artist, t.album].map(clean).join('\t')).join('\n');
    const r = await steady(() => askJSON({
      system: NAMES_SYSTEM,
      content: `Number\tFile\tTitle\tArtist\tAlbum\n${lines}`,
      schema: NAMES_SCHEMA,
      effort: 'low',
      signal,
      bg,
    }), signal);
    const seen = new Set(), from = out.length;
    for (const f of r.fixes || []) {
      const t = part[f.n - 1];
      if (!t || seen.has(t.id)) continue;
      seen.add(t.id);
      const fix = { t, title: clean(f.title) || t.title, artist: clean(f.artist), album: clean(f.album) };
      if (fix.title !== (t.title || '') || fix.artist !== (t.artist || '') || fix.album !== (t.album || '')) out.push(fix);
    }
    onPart && onPart(part, out.slice(from));
    onProgress && onProgress(Math.min(tracks.length, i + BATCH), tracks.length);
  }
  return out;
}

// ---------------------------------------------------------------- the other spelling of a name

export const SPELL_SYSTEM = `You help a music app find lyrics and covers. Online catalogues list Arabic songs under an Arabic or a Latin spelling, so the app needs the other one.
Each line is one song: its number, title, artist and file name, tab-separated.
For every song sung in Arabic (any dialect) return:
- title and artist in the other script. Written in Arabic: the usual Latin spelling, the way Spotify, Apple Music or the singer's own releases write it (تملي معاك → Tamally Maak, أم كلثوم → Umm Kulthum). Written in Latin letters: the original Arabic (Ya Lili → يا ليلي, Balti → بلطي).
- Only the song's real title and the singer: ignore words like "Official Video", "Lyrics", "كليب", a channel name, or the singer's name repeated in the title. When the artist is missing but the title or file name shows it, use that.
Leave out songs that aren't Arabic. Never guess a different song from the one written.`;
export const SPELL_LINES = (tracks) => tracks.map((t, k) => [k + 1, t.title, t.artist, t.fileName].map(clean).join('\t')).join('\n');

const SPELL_SCHEMA = obj({ songs: { type: 'array', items: obj({ n: { type: 'integer' }, title: { type: 'string' }, artist: { type: 'string' } }) } });

/** Map(line number → {title, artist}) in the other script. */
export async function otherSpelling(tracks, { signal, bg } = {}) {
  const r = await askJSON({ system: SPELL_SYSTEM, content: SPELL_LINES(tracks), schema: SPELL_SCHEMA, effort: 'low', signal, bg });
  return new Map((r.songs || []).map((x) => [x.n, { title: clean(x.title), artist: clean(x.artist) }]));
}

const SAME_SYSTEM = `You check covers for a music app. Each line has a number, a song from the user's library (title, artist) and what a music catalogue returned for it (title, artist, album), tab-separated. The two may be spelled in different alphabets.
Return the numbers of the lines where the catalogue entry is the same song by the same singer (another recording or a live version of it counts; a remix, a cover by someone else or a karaoke version doesn't). Leave out lines you aren't sure about.`;
const SAME_SCHEMA = obj({ same: { type: 'array', items: { type: 'integer' } } });

/** pairs: [{t, found: {title, artist, album}}] → Set of indexes that are the same song. */
export async function sameSongs(pairs, { signal, bg } = {}) {
  const out = new Set();
  for (let i = 0; i < pairs.length; i += 80) {
    const part = pairs.slice(i, i + 80);
    const lines = part.map((p, k) => [k + 1, p.t.title, p.t.artist, p.found.title, p.found.artist, p.found.album].map(clean).join('\t')).join('\n');
    const r = await askJSON({ system: SAME_SYSTEM, content: `Number\tTitle\tArtist\tFound title\tFound artist\tFound album\n${lines}`, schema: SAME_SCHEMA, effort: 'low', signal, bg });
    for (const n of r.same || []) if (part[n - 1]) out.add(i + n - 1);
  }
  return out;
}

// ---------------------------------------------------------------- 2. playlist from a sentence

const PLAYLIST_SYSTEM = `You build playlists from the user's own music library in a music app used mostly by Arabic speakers.
The first block lists every song in the library, one per line: number | title | artist | album | genre | year | times played | ♥ when liked | "video" for music videos (empty fields are left blank).
The user then describes the playlist they want, usually in Arabic and often in Libyan dialect.
Pick songs only from the list, by number. Choose what fits the request: mood, artists, era, language, tempo, occasion. Use what you know about the artists and songs. When the request is vague, prefer songs the user plays or likes.
Unless the request says how many, aim for 15 to 40 songs; fewer if only a few fit. Never pad with songs that don't fit. Order them so the playlist flows well.
name: a short playlist name in the user's language, 2 to 5 words.
note: one short sentence in the user's language about what you picked, or why only a few songs fit.`;

const PLAYLIST_SCHEMA = obj({ name: { type: 'string' }, songs: { type: 'array', items: { type: 'integer' } }, note: { type: 'string' } });

/** {name, ids, note} for a playlist described in words, from the library. */
export async function playlistFrom(request, { signal } = {}) {
  const pool = lib.sorted(lib.list(), 'added').reverse(); // oldest first: the list's start stays the same as songs are added (cache)
  const lines = pool.map((t, i) => [
    i + 1, t.title, t.artist, t.album, t.genre, t.year, t.plays || '', t.liked ? '♥' : '', t.kind === 'video' ? 'video' : '',
  ].map(clean).join(' | ').replace(/( \| )+$/, '')).join('\n');
  const r = await askJSON({
    system: PLAYLIST_SYSTEM,
    content: [
      { type: 'text', text: `Library (${pool.length} songs):\n${lines}`, cache_control: { type: 'ephemeral' } },
      { type: 'text', text: `Playlist request: ${request}` },
    ],
    schema: PLAYLIST_SCHEMA,
    effort: 'medium',
    signal,
  });
  const ids = [...new Set((r.songs || []).map((n) => pool[n - 1]).filter(Boolean).map((t) => t.id))];
  return { name: clean(r.name), ids, note: clean(r.note) };
}

// ---------------------------------------------------------------- 3. lyrics

const LANGS = { ar: 'Arabic (simple Modern Standard Arabic)', en: 'English' };

const LINES_SCHEMA = obj({ lines: { type: 'array', items: obj({ n: { type: 'integer' }, ar: { type: 'string' } }) } });

/** Arabic for numbered lyric lines ("1. …"), shown under each line. Returns Map(n → text). */
export async function translateNumbered({ title, artist }, numbered, { signal, bg } = {}) {
  const r = await askJSON({
    system: `You translate song lyrics for the listeners of a music app; the translation is shown under each line while the song plays.
Translate every numbered line into ${LANGS.ar}. Give each line's meaning naturally rather than word for word, short enough to read while it is sung, and keep names as they are.
Return one item per line with its number. If a line is only sounds ("la la", "oh") or is already Arabic, return it as it is.`,
    content: `Song: ${clean(title)} — ${clean(artist)}\n\n${numbered}`,
    schema: LINES_SCHEMA,
    effort: 'low',
    signal,
    bg,
  });
  return new Map((r.lines || []).map((x) => [x.n, clean(x.ar)]));
}

/** Streams a translation of `lyrics` into `to` ('ar' | 'en'). */
export function translateLyrics({ title, artist }, lyrics, to, opts = {}) {
  return streamText({
    system: `You translate song lyrics for the listeners of a music app. Translate the lyrics you are given into ${LANGS[to] || LANGS.ar}.
Keep the line structure: one translated line for each original line, and a blank line wherever the original has one.
Translate the meaning naturally rather than word for word, and keep names as they are.
Reply with the translation only: no title, no notes, no Markdown.`,
    content: `Song: ${clean(title)} — ${clean(artist)}\n\nLyrics:\n${lyrics}`,
    effort: 'medium',
    ...opts,
  });
}

/** Streams an explanation (in Arabic) of what the song says. */
export function explainLyrics({ title, artist }, lyrics, opts = {}) {
  return streamText({
    system: `You explain songs to the listeners of a music app, in simple Arabic (many users are Libyan).
For the song you are given:
1. The general idea, in two or three sentences.
2. The hard, dialect or poetic words and expressions, each on its own line starting with "• ", with its meaning.
3. Cultural, historical or musical background worth knowing, only if you are sure of it.
Don't repeat the lyrics. Plain text without Markdown symbols (no #, no **). Under 250 words.`,
    content: `Song: ${clean(title)} — ${clean(artist)}\n\nLyrics:\n${lyrics}`,
    effort: 'medium',
    ...opts,
  });
}

// ---------------------------------------------------------------- 4. suggestions

const SUGGEST_SYSTEM = `You recommend music to the user of a music app; most users are Arabic speakers.
You get the artists the user listens to most (with how many of their songs they have), songs they like or play often, and the songs already in their library.
Suggest 15 real, existing songs they don't have yet that fit their taste: mostly by artists they already like, plus some by similar artists they may not know. Mix well-known songs with less obvious picks.
Only suggest songs you are confident exist. Write the title and artist the way they are usually written, in the original script.
reason: a few words in Arabic on why it fits (for example "لأنك تحب عمرو دياب").
Never suggest a song that is already in the library list.`;

const SUGGEST_SCHEMA = obj({ songs: { type: 'array', items: obj({ artist: { type: 'string' }, title: { type: 'string' }, reason: { type: 'string' } }) } });

/** [{artist, title, reason}] of new songs for the user's taste. */
export async function suggestSongs(profile, { signal } = {}) {
  const all = lib.list();
  const fav = all.filter((t) => t.liked || t.plays)
    .sort((a, b) => (b.liked ? 1 : 0) - (a.liked ? 1 : 0) || (b.plays || 0) - (a.plays || 0)).slice(0, 40);
  const artists = profile.slice(0, 20).map((a) => `${clean(a.name)} (${a.tracks.length})`).join('\n');
  const line = (t) => `${clean(t.title)} — ${clean(t.artist)}`;
  const r = await askJSON({
    system: SUGGEST_SYSTEM,
    content: `Top artists:\n${artists}\n\nLiked or most played:\n${fav.map(line).join('\n') || '-'}\n\nAlready in the library:\n${all.slice(0, 2000).map(line).join('\n')}`,
    schema: SUGGEST_SCHEMA,
    effort: 'medium',
    signal,
  });
  const have = new Set(all.map((t) => norm(t.title)));
  return (r.songs || []).map((s) => ({ artist: clean(s.artist), title: clean(s.title), reason: clean(s.reason) }))
    .filter((s) => s.title && s.artist && !have.has(norm(s.title)));
}
