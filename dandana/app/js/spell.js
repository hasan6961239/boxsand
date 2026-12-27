// The other spelling of a song: «تملي معاك — عمرو دياب» is also "Tamally Maak —
// Amr Diab". Lyrics and covers online are filed under either one, so asking
// with both finds far more. Claude (or Gemini) writes it once per song, from
// the name alone, and it is kept with the song (track.alt).
import * as lib from './library.js';
import * as claude from './claude.js';
import * as ai from './ailyrics.js';

export const canSpell = () => lib.settings.bothNames && (claude.hasClaude() || !!lib.key('geminiKey'));
export const needsSpelling = (t) => !lib.altOf(t);

/** The names to look a song up with: as it is written, then the other spelling. */
export function namesOf(t) {
  const alt = t && t.id && lib.altOf(t);
  const out = [[t.title || '', t.artist || '']];
  if (alt && (alt.title || alt.artist)) out.push([alt.title || t.title, alt.artist || t.artist]);
  return out;
}

const BATCH = 50;

/** Ask for the other spelling of these songs (those that have none yet). onProgress(done, total). */
export async function spell(tracks, { onProgress, signal } = {}) {
  const todo = tracks.filter((t) => t && lib.tracks.has(t.id) && needsSpelling(t));
  for (let i = 0; i < todo.length; i += BATCH) {
    if (signal && signal.aborted) return;
    const part = todo.slice(i, i + BATCH);
    const got = claude.hasClaude() ? await claude.otherSpelling(part, { signal }) : await ai.otherSpelling(part);
    for (let k = 0; k < part.length; k++) {
      const t = part[k], r = got.get(k + 1) || {};
      if (!lib.tracks.has(t.id)) continue;
      const patch = { alt: { of: lib.nameKey(t), title: r.title || '', artist: r.artist || '' } };
      if ((r.title || r.artist) && !t.lyricsData) patch.lyricsChecked = false; // worth asking again
      await lib.updateTrack(t.id, patch, { silent: k < part.length - 1 });
    }
    onProgress && onProgress(Math.min(todo.length, i + BATCH), todo.length);
  }
}
