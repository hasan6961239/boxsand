// Lyrics written by AI from the song's own audio (speech-to-text), for songs
// that have no lyrics in the file or on LRCLIB. The model is asked to
// transcribe what is sung, never to recall lyrics from memory, so it can't
// invent a "famous" version of a song it doesn't hear.
//
// Providers (the user's own free key, kept on the device):
//   Gemini  — aistudio.google.com/apikey   (audio understanding, LRC output)
//   Groq    — console.groq.com/keys        (Whisper large-v3, segment timestamps)
import * as lib from './library.js';
import * as media from './media.js';
import * as db from './db.js';
import { parseLRC } from './lyrics.js';
import { stopped, turn } from './turns.js';
import { fetchTimeout } from './util.js';

export const PROVIDERS = { gemini: 'Gemini (جوجل)', groq: 'Groq (Whisper)' };
const keyOf = (p) => (p === 'groq' ? lib.key('groqKey') : lib.key('geminiKey')) || '';
export const provider = () => (keyOf(lib.settings.aiProvider) ? lib.settings.aiProvider : keyOf('gemini') ? 'gemini' : keyOf('groq') ? 'groq' : null);
export const hasAI = () => !!provider();
/** The preferred service first, then the other one when it has a key too. */
const providers = () => { const p = provider(); return p ? [p, p === 'groq' ? 'gemini' : 'groq'].filter((x) => keyOf(x)) : []; };

// ---------------------------------------------------------------- audio prep

const GEMINI_INLINE_MAX = 14 * 1024 * 1024; // base64 adds a third; request limit is 20 MB
const GROQ_MAX = 24 * 1024 * 1024;

/** Decode any audio/video the browser can play and re-encode 16 kHz mono WAV. */
async function toWav(blob, maxSeconds) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) throw new Error('هذا الجهاز لا يقدر يجهّز الصوت');
  const ctx = new Ctx();
  let buf;
  try {
    buf = await new Promise((res, rej) => {
      blob.arrayBuffer().then((ab) => {
        const p = ctx.decodeAudioData(ab, res, rej);
        if (p && p.then) p.then(res, rej);
      }, rej);
    });
  } finally {
    ctx.close && ctx.close();
  }
  const rate = 16000;
  const secs = Math.min(buf.duration, maxSeconds);
  const off = new OfflineAudioContext(1, Math.ceil(secs * rate), rate);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start(0);
  const out = (await off.startRendering()).getChannelData(0);
  const pcm = new DataView(new ArrayBuffer(44 + out.length * 2));
  const w = (o, s) => { for (let i = 0; i < s.length; i++) pcm.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); pcm.setUint32(4, 36 + out.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  pcm.setUint32(16, 16, true); pcm.setUint16(20, 1, true); pcm.setUint16(22, 1, true);
  pcm.setUint32(24, rate, true); pcm.setUint32(28, rate * 2, true); pcm.setUint16(32, 2, true); pcm.setUint16(34, 16, true);
  w(36, 'data'); pcm.setUint32(40, out.length * 2, true);
  for (let i = 0; i < out.length; i++) pcm.setInt16(44 + i * 2, Math.max(-1, Math.min(1, out[i])) * 0x7fff, true);
  return new Blob([pcm.buffer], { type: 'audio/wav' });
}

function kind(t, blob) {
  const n = (t.fileName || '').toLowerCase();
  const m = (blob.type || t.mime || '').toLowerCase();
  if (/\.mp3$/.test(n) || m === 'audio/mpeg') return { ext: 'mp3', mime: 'audio/mp3' };
  if (/\.wav$/.test(n) || m.includes('wav')) return { ext: 'wav', mime: 'audio/wav' };
  if (/\.flac$/.test(n) || m.includes('flac')) return { ext: 'flac', mime: 'audio/flac' };
  if (/\.(ogg|oga|opus)$/.test(n) || m.includes('ogg')) return { ext: 'ogg', mime: 'audio/ogg' };
  if (/\.m4a$/.test(n) || m === 'audio/mp4' || m === 'audio/x-m4a') return { ext: 'm4a', mime: 'audio/m4a' };
  if (/\.aac$/.test(n) || m === 'audio/aac') return { ext: 'aac', mime: 'audio/aac' };
  return { ext: 'mp4', mime: m || 'video/mp4' };
}

async function audioFor(trackId, prov, onStatus) {
  const t = lib.tracks.get(trackId);
  const blob = t ? await media.blob(trackId, t.mime || '') : null;
  if (!t || !blob) throw new Error('ملف الأغنية مفقود');
  const k = kind(t, blob);
  const okGemini = ['mp3', 'wav', 'flac', 'ogg', 'aac', 'm4a'].includes(k.ext) && blob.size <= GEMINI_INLINE_MAX;
  const okGroq = ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'mp4'].includes(k.ext) && blob.size <= GROQ_MAX;
  if (prov === 'gemini' ? okGemini : okGroq) return { blob, mime: k.mime, ext: k.ext, t };
  if (blob.size > 150 * 1024 * 1024) throw new Error('الملف كبير جداً على الذكاء الاصطناعي');
  onStatus && onStatus('يجهّز الصوت…');
  const wav = await toWav(blob, prov === 'gemini' ? 7 * 60 : 12 * 60);
  return { blob: wav, mime: 'audio/wav', ext: 'wav', t };
}

const b64 = (blob) => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1]);
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});

// ---------------------------------------------------------------- Gemini

const GBASE = 'https://generativelanguage.googleapis.com/v1beta/';

async function gemini(path, body, key, { ms = 120000, signal } = {}) {
  let r;
  try {
    r = await fetchTimeout(GBASE + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'x-goog-api-key': key, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal,
    }, ms);
  } catch (e) {
    if (signal && signal.aborted) throw stopped();
    throw new Error(e.name === 'AbortError' ? 'انتهت المهلة — جرّب مرة ثانية' : 'تعذّر الاتصال بـ Gemini');
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = d.error || {};
    const reasons = (e.details || []).map((x) => x.reason).filter(Boolean);
    if (reasons.includes('API_KEY_INVALID') || /API key not valid/i.test(e.message)) throw Object.assign(new Error('مفتاح Gemini غير صحيح'), { badKey: true });
    if (r.status === 429) throw Object.assign(new Error('وصلت حد Gemini المجاني الآن — جرّب بعد دقيقة'), { limit: true });
    if (r.status === 404) throw Object.assign(new Error('النموذج غير متاح'), { model404: true });
    throw Object.assign(new Error((e.message || `خطأ من Gemini (${r.status})`).slice(0, 200)), { noThinking: r.status === 400 && /thinking/i.test(e.message || '') });
  }
  return d;
}

/** Newest "flash" model the key can use (names change often on the free tier). */
async function geminiModel(key, refresh = false, signal) {
  const cached = await db.kvGet('geminiModel', null);
  if (!refresh && cached && Date.now() - cached.at < 3 * 86400e3) return cached.name;
  let name = 'gemini-3.8-flash';
  try {
    const d = await gemini('models?pageSize=200', null, key, { ms: 15000, signal });
    const all = (d.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''));
    const ok = all.filter((n) => /^gemini-\d+(\.\d+)?-flash(-lite)?(-preview[\w-]*|-\d{3})?$/.test(n) && !/image|tts|live|audio|thinking/.test(n));
    const score = (n) => {
      const v = parseFloat(n.match(/gemini-(\d+(?:\.\d+)?)/)[1]);
      return v * 100 - (/-lite/.test(n) ? 30 : 0) - (/preview/.test(n) ? 5 : 0);
    };
    ok.sort((a, b) => score(b) - score(a));
    // Gemini 4 dropped the "flash" name: Hydrogen is its everyday model with a free tier
    name = ok[0] || all.find((n) => /^gemini-\d+(\.\d+)?-hydrogen$/.test(n)) || name;
  } catch (e) {
    if (e.badKey || e.aborted) throw e;
  }
  db.kvSet('geminiModel', { name, at: Date.now() });
  return name;
}

const PROMPT = `Transcribe the sung vocals in this audio exactly as they are heard.
Rules:
- Write in the original language and script of the singing (Arabic songs in Arabic script, keeping the dialect as sung). Do not translate.
- Output only LRC lines like: [01:23.45] the words — one line per sung phrase, timestamp = when that phrase starts in the audio.
- Repeat lines as many times as they are actually sung. Skip instrumental parts (no line for music).
- Do not write a title, artist, notes, explanations or lyrics you cannot hear.
- If there are no vocals at all, output exactly: NO_LYRICS`;

/**
 * Request settings. The model's thinking counts toward maxOutputTokens, so a
 * small limit cuts the lyrics off in the middle; keep it high and think little.
 */
const genConfig = (model, extra = {}) => ({
  maxOutputTokens: 32768,
  ...(parseFloat((model.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1]) >= 3 ? { thinkingConfig: { thinkingLevel: 'low' } } : {}),
  ...extra,
});

/** generateContent on the newest model, asking for the model list again when that model is gone. */
async function generate(parts, extra, { signal, bg } = {}) {
  if (bg) return turn('gemini', () => generate(parts, extra, { signal }), signal);
  const key = lib.key('geminiKey');
  const ask = (model, generationConfig) => gemini(`models/${model}:generateContent`, { contents: [{ role: 'user', parts }], generationConfig }, key, { signal });
  const run = async (model) => {
    const { thinkingConfig, ...rest } = genConfig(model, extra);
    if (!thinkingConfig) return ask(model, rest);
    try { return await ask(model, { ...rest, thinkingConfig }); } catch (e) {
      if (!e.noThinking) throw e;
      return ask(model, rest); // a model that doesn't take this setting
    }
  };
  let model = await geminiModel(key, false, signal);
  let d;
  try { d = await run(model); } catch (e) {
    if (!e.model404) throw e;
    model = await geminiModel(key, true, signal);
    d = await run(model);
  }
  const c = d.candidates && d.candidates[0];
  if (!c) {
    const why = d.promptFeedback && d.promptFeedback.blockReason;
    throw Object.assign(new Error(why ? `Gemini رفض الطلب (${why})` : 'Gemini ما رجّع شيء'), { declined: true });
  }
  if (c.finishReason === 'RECITATION') throw Object.assign(new Error('Gemini رفض كتابة كلمات هذي الأغنية (حقوق النشر). جرّب Groq من الإعدادات.'), { declined: true });
  const text = ((c.content && c.content.parts) || []).filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
  if (!text) throw Object.assign(new Error('Gemini ما رجّع شيء'), { declined: true });
  return { text, model, cut: c.finishReason === 'MAX_TOKENS' };
}

async function viaGemini(trackId, onStatus, known, opts) {
  const a = await audioFor(trackId, 'gemini', onStatus);
  onStatus && onStatus('يرفع الأغنية…');
  const data = await b64(a.blob);
  onStatus && onStatus('يسمع الأغنية ويكتب الكلمات… (حتى دقيقة)');
  const prompt = known ? `${PROMPT}\n- These are this song's words without timing. Use their wording and line breaks, and add the time each line is sung (leave out lines you don't hear):\n${known}` : PROMPT;
  const r = await generate([{ inline_data: { mime_type: a.mime, data } }, { text: prompt }], {}, opts);
  return { text: r.text, source: `ذكاء اصطناعي · ${r.model}` };
}

// ---------------------------------------------------------------- Groq (Whisper)

// what Whisper writes over music with no singing: credits it learned from subtitles, or just "Music"
const JUNK = /نانسي قنقر|ترجمة\s*:|اشترك(?:وا)? في (?:ال)?قناة|شكر(?:ا|اً|ًا) (?:لل|على ال)مشاهدة|subtitles? by|amara\.org|thanks? (?:you )?for watching/i;
const ONLY_MUSIC = /^(?:موسيقى|موسيقي|music|playing|[\s.…!♪♫*-])+$/i;
export const singing = (s) => {
  const text = (s || '').replace(/\[[^\]]*\]|♪|♫/g, ' ').replace(/^\s*\([^)]*\)\s*$/, '').replace(/\s+/g, ' ').trim();
  return !text || JUNK.test(text) || ONLY_MUSIC.test(text) ? '' : text;
};

async function viaGroq(trackId, onStatus, { signal, bg } = {}) {
  if (bg) return turn('groq', () => viaGroq(trackId, onStatus, { signal }), signal);
  const key = lib.key('groqKey');
  const a = await audioFor(trackId, 'groq', onStatus);
  onStatus && onStatus('يرفع الأغنية ويكتب الكلمات… (حتى دقيقة)');
  const fd = new FormData();
  fd.append('file', a.blob, `song.${a.ext}`);
  fd.append('model', 'whisper-large-v3');
  fd.append('response_format', 'verbose_json');
  fd.append('temperature', '0');
  fd.append('timestamp_granularities[]', 'segment');
  if (/[؀-ۿ]/.test(`${a.t.title} ${a.t.artist}`)) fd.append('language', 'ar');
  let r;
  try {
    r = await fetchTimeout('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: 'Bearer ' + key }, body: fd, signal }, 180000);
  } catch (e) {
    if (signal && signal.aborted) throw stopped();
    throw new Error(e.name === 'AbortError' ? 'انتهت المهلة — جرّب مرة ثانية' : 'تعذّر الاتصال بـ Groq');
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) {
    const m = (d.error && d.error.message) || '';
    if (r.status === 401) throw Object.assign(new Error('مفتاح Groq غير صحيح'), { badKey: true });
    if (r.status === 429) throw Object.assign(new Error('وصلت حد Groq المجاني الآن — جرّب بعد شوية'), { limit: true });
    if (r.status === 413) throw new Error('الملف كبير على Groq');
    throw new Error((m || `خطأ من Groq (${r.status})`).slice(0, 200));
  }
  const lines = [];
  for (const s of d.segments || []) {
    const text = singing(s.text);
    if (!text || (s.no_speech_prob || 0) > 0.6) continue;
    const prev = lines.slice(-3).map((x) => x.text);
    if (prev.length === 3 && prev.every((x) => x === text)) continue; // Whisper loops
    lines.push({ t: s.start || 0, text });
  }
  const mm = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${(t % 60).toFixed(2).padStart(5, '0')}`;
  return { text: lines.map((l) => `[${mm(l.t)}] ${l.text}`).join('\n') || 'NO_LYRICS', source: 'ذكاء اصطناعي · Whisper' };
}

// ---------------------------------------------------------------- entry

const busy = new Map();

/**
 * Transcribe a library track; saves and returns {synced, plain, source}.
 * known: the song's words when we have them without timing (the result is timed).
 * bg: behind the screen, so it waits for its turn with the service.
 */
export function transcribe(trackId, onStatus, { known = '', signal, bg } = {}) {
  if (busy.has(trackId)) return busy.get(trackId).catch((e) => { if (e.aborted && !(signal && signal.aborted)) return transcribe(trackId, onStatus, { known, signal, bg }); throw e; });
  const p = (async () => {
    const order = providers();
    if (!order.length) throw new Error('أضف مفتاح الذكاء الاصطناعي من الإعدادات');
    let out = null, err = null;
    for (const prov of order) {
      try {
        out = prov === 'groq' ? await viaGroq(trackId, onStatus, { signal, bg }) : await viaGemini(trackId, onStatus, known, { signal, bg });
        break;
      } catch (e) {
        err = err || e;
        if (!(e.limit || e.declined || e.badKey)) break; // the other service would fail the same way
      }
    }
    if (!out) throw err;
    const { text, source } = out;
    if (!text || /^NO_LYRICS/.test(text)) {
      if (!known) await lib.updateTrack(trackId, { lyricsData: null, lyricsChecked: true, lyricsCheckedAt: Date.now(), aiNoLyrics: true }, { silent: true });
      throw Object.assign(new Error('ما فيش غناء واضح في هذا المقطع'), { noVocals: true });
    }
    const synced = parseLRC(text).filter((l) => l.text && !/^NO_LYRICS/.test(l.text));
    if (known && synced.length < 3) throw new Error('ما قدرنا نوقّت الكلمات');
    const plain = synced.length ? synced.map((l) => l.text).join('\n') : text.replace(/^\s*\[[^\]]*\]\s*/gm, '');
    const data = { synced: synced.length > 2 ? synced : null, plain, source, ai: true };
    await lib.updateTrack(trackId, { lyricsData: data, lyricsChecked: true, aiNoLyrics: false }, { silent: true });
    return data;
  })().finally(() => busy.delete(trackId));
  busy.set(trackId, p);
  return p;
}

/** Gemini's translation of numbered lines, for when there is no Claude key. Returns Map(n → text). */
export async function translateNumbered(meta, numbered, opts) {
  const r = await generate([{ text: `Translate these song lyrics into simple Modern Standard Arabic for the listeners of a music app. Translate the meaning naturally, not word for word; keep names as they are.
Return a JSON array with one item per line: {"n": the line's number, "ar": its translation}. Every line gets an item.

Song: ${meta.title || ''} — ${meta.artist || ''}
${numbered}` }], { responseMimeType: 'application/json' }, opts);
  let list;
  try { list = JSON.parse(r.text); } catch { throw new Error('ترجمة Gemini وصلت ناقصة — جرّب مرة ثانية'); }
  if (!Array.isArray(list)) list = list.lines || [];
  return new Map(list.map((x) => [Number(x.n), String(x.ar || '').trim()]));
}

/** Gemini's answer to claude.otherSpelling, for when there is no Claude key. */
export async function otherSpelling(tracks, opts) {
  const { SPELL_SYSTEM, SPELL_LINES } = await import('./claude.js');
  const r = await generate([{ text: `${SPELL_SYSTEM}\nReturn a JSON array: [{"n": number, "title": "…", "artist": "…"}].\n\n${SPELL_LINES(tracks)}` }], { responseMimeType: 'application/json' }, opts);
  let list;
  try { list = JSON.parse(r.text); } catch { throw new Error('رد Gemini وصل ناقص — جرّب مرة ثانية'); }
  if (!Array.isArray(list)) list = list.songs || [];
  return new Map(list.map((x) => [Number(x.n), { title: String(x.title || '').trim(), artist: String(x.artist || '').trim() }]));
}

export async function testKey(prov) {
  if (prov === 'groq') {
    const r = await fetchTimeout('https://api.groq.com/openai/v1/models', { headers: { Authorization: 'Bearer ' + lib.key('groqKey') } }, 15000);
    if (r.status === 401) throw new Error('مفتاح Groq غير صحيح');
    if (!r.ok) throw new Error(`Groq رد بخطأ (${r.status})`);
    return 'Groq · whisper-large-v3';
  }
  return 'Gemini · ' + (await geminiModel(lib.key('geminiKey'), true));
}
