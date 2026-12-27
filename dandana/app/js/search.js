// Search that forgives: a wrong letter or two still finds the nearest song,
// and a name typed in Arabic finds the Latin spelling (بلطي = Balti) and back.
import { norm, hasArabic } from './util.js';

// ---------------------------------------------------------------- sound of a word
// Only the consonants, written the same way for both alphabets. Capital letters
// stand for Arabic letters that people write in more than one way in Latin.

const AR = {
  ب: 'b', پ: 'b', ت: 't', ط: 't', ث: 'T', ج: 'J', چ: 'c', ح: 'h', ه: 'h', خ: 'x', د: 'd', ض: 'D', ذ: 'D', ظ: 'D',
  ر: 'r', ز: 'z', س: 's', ص: 's', ش: 'c', غ: 'g', ف: 'f', ڤ: 'f', ق: 'Q', ك: 'k', گ: 'g', ل: 'l', م: 'm', ن: 'n',
};
const SAME = { D: 'dzT', T: 'tsd', J: 'jg', Q: 'kg' };
const same = (a, b) => a === b || (SAME[a] || '').includes(b) || (SAME[b] || '').includes(a);
const LATIN2 = { sh: 'c', ch: 'c', kh: 'x', gh: 'g', th: 'T', dh: 'D', ph: 'f', ck: 'k', ou: '', oo: '' };
const LATIN1 = { b: 'b', p: 'b', t: 't', j: 'j', g: 'g', h: 'h', d: 'd', r: 'r', z: 'z', s: 's', f: 'f', v: 'f', q: 'k', k: 'k', l: 'l', m: 'm', n: 'n', x: 'ks', 5: 'x', 7: 'h', 6: 't', 9: 'Q' };

/** { s: consonants, v: starts with a vowel } */
function sound(word) {
  let s = '', v = false;
  if (hasArabic(word)) {
    for (let i = 0; i < word.length; i++) {
      const c = word[i];
      if (i === 0 && (c === 'و' || c === 'ي')) { s += c === 'و' ? 'w' : 'y'; continue; }
      if (AR[c]) s += AR[c]; else if (i === 0) v = true;
    }
  } else {
    const w = word.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/([a-z])\1+/g, '$1');
    for (let i = 0; i < w.length; i++) {
      const two = LATIN2[w.slice(i, i + 2)], c = w[i], next = w[i + 1] || '';
      if (two !== undefined) { if (!two && i === 0) v = true; s += two; i++; continue; }
      if (i === 0 && (c === 'w' || c === 'y')) { s += c; continue; }
      if (c === 'c') { s += /[eiy]/.test(next) ? 's' : 'k'; continue; }
      if (c === 'g' && /[ei]/.test(next)) { s += 'j'; continue; }
      if (LATIN1[c]) s += LATIN1[c]; else if (i === 0) v = true;
    }
  }
  if (s.length > 1) s = s.replace(/h$/, ''); // Farah = فرح, Warda = وردة
  return { s, v };
}

/** With and without the article (الرومي = Roumi). */
function sounds(word) {
  const out = [sound(word)];
  const bare = hasArabic(word) ? word.replace(/^ال(?=..)/, '') : word.length > 4 ? word.replace(/^[ae]l(?=[^aeiou])/, '') : word;
  if (bare !== word) out.push(sound(bare));
  return out.filter((x) => x.s);
}

function sameSound(a, b) {
  if (a.s.length !== b.s.length) return false;
  if (a.s.length < 3 && a.v !== b.v) return false;
  for (let i = 0; i < a.s.length; i++) if (!same(a.s[i], b.s[i])) return false;
  return true;
}

// ---------------------------------------------------------------- wrong letters

/** Letters added, missing, swapped or wrong between two words; stops above max. */
export function distance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before = null, prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, before[j - 2] + 1);
      row.push(v);
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    before = prev; prev = row;
  }
  return prev[b.length];
}

const allowed = (n) => (n < 3 ? 0 : n < 5 ? 1 : 2);

/** How far a typed word is from a word in the library; the end may still be missing. */
function wrongLetters(w, k) {
  const max = allowed(w.length);
  if (!max || hasArabic(w) !== hasArabic(k)) return 9;
  if (w.length < 5 && w[0] !== k[0] && w[1] !== k[1]) return 9;
  let d = distance(w, k, max);
  if (w.length > 3) for (let n = w.length - 1; n <= w.length + 1 && n < k.length; n++) d = Math.min(d, distance(w, k.slice(0, n), max) + 0.1);
  return d > max ? 9 : d;
}

// ---------------------------------------------------------------- finding

/** عبدالحليم, عبد الحليم, Abdel Halim and Abdelhalim: the same two words. */
const canon = (n) => n.replace(/(^| )عبدال(?=\p{L}{2})/gu, '$1عبد ال').replace(/(^| )abd[aeiou]l ?(?=\p{L}{3})/gu, '$1abd al');

const cache = new Map(); // normalized text -> its words, ready to compare
function wordsOf(text) {
  let e = cache.get(text);
  if (!e) {
    if (cache.size > 20000) cache.clear();
    const words = [...new Set(text.split(' ').filter(Boolean))];
    e = { words, sounds: words.map(sounds), flat: text.replace(/ /g, '') };
    cache.set(text, e);
  }
  return e;
}

/**
 * The items that match what was typed, best first.
 * of(item) → { all: normalized text to look in, names: [title, artist, …] }.
 * Exact words and other-alphabet spellings come first; only when there are none,
 * the nearest spellings. close: true says the list is a guess.
 */
export function find(q, items, of, { fuzzy = true } = {}) {
  const nq = canon(norm(q).replace(/(\p{L})\1{2,}/gu, '$1'));
  if (!nq) return { items, close: false };
  const words = nq.split(' ');
  if (!fuzzy) return { items: items.filter((t) => norm(q).split(' ').every((w) => of(t).all.includes(w))), close: false };
  const typed = words.filter((w) => !/^(al|el|ال)$/.test(w)).map((w) => ({ w, s: sounds(w) }));
  const flat = nq.replace(/ /g, '');
  const sure = [], near = [];
  for (const t of items) {
    const { all: text, names } = of(t), all = canon(text);
    if (words.every((w) => all.includes(w))) { sure.push([0, t]); continue; }
    const fields = names.map((n) => wordsOf(canon(norm(n))));
    if (flat.length > 3 && fields.some((f) => f.flat.includes(flat))) { sure.push([1, t]); continue; }
    let sum = 0, guess = false, alike = true;
    for (const { w, s } of typed) {
      if (all.includes(w)) continue;
      let best = 9, like = false;
      for (const f of fields) {
        for (let i = 0; i < f.words.length && best > 0.5; i++) {
          const k = f.words[i];
          const said = s.some((a) => f.sounds[i].some((b) => sameSound(a, b)));
          if (hasArabic(k) !== hasArabic(w)) { if (said) best = 0.5; continue; }
          const d = wrongLetters(w, k);
          if (said && d < 3) { if (s[0].s.length > 2) { best = 0.5; continue; } like = true; } // Fairouz = Fairuz
          best = Math.min(best, d);
        }
      }
      if (best > 0.5) { guess = true; if (!like) alike = false; }
      sum += best;
      if (sum >= 9) break;
    }
    if (sum >= 9 || !typed.length) continue;
    (guess ? near : sure).push([guess ? sum : 1 + sum, t, alike]);
  }
  near.sort((a, b) => a[0] - b[0]);
  if (sure.length) {
    sure.sort((a, b) => a[0] - b[0]);
    // only the other alphabet matched: the same name with a letter off belongs here too
    const more = sure[0][0] > 1 ? near.filter((x) => x[2]) : [];
    return { items: [...sure, ...more].map((x) => x[1]), close: false };
  }
  const lim = near.length ? near[0][0] + 0.6 : 0;
  return { items: near.filter((x) => x[0] <= lim).map((x) => x[1]), close: near.length > 0 };
}

// ---------------------------------------------------------------- the same song under another spelling

const JUNK = /^(official|video|audio|lyrics?|lyric|clip|music|hd|hq|4k|feat|ft|with|and|the|a|el|al|topic|exclusive|visualizer|remaster(ed)?|version|من|مع|و|ال|كلمات|كليب|فيديو|حصري(ا)?|النسخه|اصليه|الاصليه|رسمي)$/;
const wordList = (s) => { const w = canon(norm(s)).split(' ').filter(Boolean); const k = w.filter((x) => !JUNK.test(x)); return k.length ? k : w; };

const sameWord = (a, b) => {
  if (a === b) return true;
  const said = sounds(a).some((x) => sounds(b).some((y) => sameSound(x, y) && (x.s.length > 1 || hasArabic(a) === hasArabic(b))));
  if (hasArabic(a) !== hasArabic(b)) return said;
  const d = distance(a, b, 2);
  return d <= (Math.min(a.length, b.length) < 5 ? 0 : 1) || (said && d <= (Math.min(a.length, b.length) > 3 ? 2 : 1) && a.length > 2 && b.length > 2);
};

/** How much of each name is in the other, 0…1: { of: a's words found in b, back: b's words found in a }. */
export function alike(a, b) {
  const x = wordList(a), y = wordList(b);
  if (!x.length || !y.length) return { of: 0, back: 0 };
  if (x.join('') === y.join('')) return { of: 1, back: 1 };
  const share = (p, q) => p.filter((w) => q.some((v) => sameWord(w, v))).length / p.length;
  return { of: share(x, y), back: share(y, x) };
}

/** Two spellings of one singer (محمد عبده = Mohammed Abdo). Several singers in one field: one in common is enough. */
export function sameArtist(a, b) {
  const split = (s) => (s || '').split(/\s*(?:,|،|&|\/|;| feat\.? | ft\.? | x | و(?=\s))\s*/i).filter((v) => norm(v));
  const x = split(a), y = split(b);
  return [...x, a].some((p) => [...y, b].some((q) => { if (!norm(p) || !norm(q)) return false; const r = alike(p, q); return Math.max(r.of, r.back) >= 0.99 && Math.min(r.of, r.back) >= 0.5; }));
}
