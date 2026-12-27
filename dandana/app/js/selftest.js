// iPhone / Android app self-test, run by opening dandana://selftest (the build machine
// does this in a simulator). Checks the native engine, files and network
// with two generated tones, then removes them. Results go to the log
// (lines starting "SELFTEST") and to the screen.
import * as lib from './library.js';
import * as native from './native.js';
import * as media from './media.js';
import { importOne, inboxItems } from './importer.js';
import { player } from './player.js';
import { h } from './util.js';
import * as db from './db.js';
import * as vault from './vault.js';
import * as backup from './backup.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A WAV tone: seconds long, at freq Hz (mono 16-bit, 22.05 kHz). */
function tone(seconds, freq) {
  const sr = 22050, n = Math.round(sr * seconds);
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin((2 * Math.PI * freq * i) / sr) * 6000, true);
  return new Blob([buf], { type: 'audio/wav' });
}

export async function run() {
  const lines = [];
  const box = h('div', { style: { position: 'fixed', inset: '60px 12px auto', zIndex: 99999, background: '#111a', backdropFilter: 'blur(8px)', color: '#fff', padding: '12px', borderRadius: '12px', font: '13px/1.5 ui-monospace,monospace', direction: 'ltr', whiteSpace: 'pre-wrap' } });
  document.body.append(box);
  let pass = 0, fail = 0;
  const log = (ok, name, extra = '') => {
    const line = `${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`;
    if (ok) pass++; else fail++;
    lines.push(line);
    box.textContent = 'Dandana self-test\n' + lines.join('\n');
    console.log('SELFTEST ' + line);
    native.Files.nativeLog({ message: 'SELFTEST ' + line }).catch(() => {});
  };
  const check = async (name, fn) => {
    try { const r = await fn(); log(r !== false, name, typeof r === 'string' ? r : ''); } catch (e) { log(false, name, e && (e.message || e.code || String(e))); }
  };
  // tells something that depends on others (YouTube today), without failing
  const note = (text) => { lines.push('NOTE ' + text); native.Files.nativeLog({ message: 'SELFTEST NOTE ' + text }).catch(() => {}); };
  const made = [];
  try {
    await check('native bridge', () => (native.isNative && !!native.Audio && !!native.Files ? native.platform : false));
    // how many, never which: this list goes to a public log
    const keys = ['ytKey', 'geminiKey', 'groqKey', 'claudeKey'].filter(lib.isBuiltin).length;
    if (keys) log(true, 'keys that came inside the app', String(keys)); else note('no keys inside the app');
    await check('folders', async () => { const i = await native.Files.info(); return `free ${(i.free / 1e9).toFixed(1)} GB`; });

    // import two tones as songs (written to the songs folder)
    for (const [name, sec, f] of [['Selftest A - Tone 440.wav', 8, 440], ['Selftest B - Tone 660.wav', 6, 660]]) {
      await check('import ' + name, async () => {
        const b = tone(sec, f);
        const r = await importOne({ name, size: b.size, type: 'audio/wav', get: async () => b }, { force: true });
        made.push(r.track.id);
        const file = media.fileOf(r.track.id);
        const st = await native.Files.stat({ path: file });
        return st.exists && st.size === b.size ? file : false;
      });
    }
    lib.emit('tracks');

    await check('play (native engine)', async () => {
      await player.playTracks(made, 0, { shuffle: false });
      await sleep(2500);
      const s = await native.Audio.getState({});
      return s.playing && s.time > 0.5 ? `t=${s.time.toFixed(1)}s` : `state ${JSON.stringify(s)}`;
    });
    await check('seek', async () => {
      player.seek(5);
      await sleep(900);
      const s = await native.Audio.getState({});
      return s.time >= 4.8 ? `t=${s.time.toFixed(1)}s` : `t=${s.time}`;
    });
    await check('moves to the next song on its own', async () => {
      player.seek(7.2);
      for (let i = 0; i < 20; i++) {
        await sleep(300);
        if (player.current && player.current.trackId === made[1]) break;
      }
      const s = await native.Audio.getState({});
      return player.current && player.current.trackId === made[1] && s.playing ? 'advanced' : `current=${player.current && player.current.title} playing=${s.playing}`;
    });
    await check('previous', async () => {
      await native.Audio.getState({});
      player.prev();
      await sleep(1200);
      return player.current && player.current.trackId === made[0] ? 'back' : `current=${player.current && player.current.title}`;
    });
    await check('pause', async () => {
      player.pause();
      await sleep(700);
      const s = await native.Audio.getState({});
      return !s.playing;
    });
    const until = async (ok, ms = 6000) => { const end = Date.now() + ms; for (;;) { const s = await native.Audio.getState({}); if (ok(s) || Date.now() > end) return s; await sleep(250); } };
    if (native.isIOS) {
      await check('lyrics + translation on the lock / car screen', async () => {
        const data = { synced: [{ t: 0, text: 'First line' }, { t: 3, text: 'Second line' }, { t: 6, text: 'Third line' }], plain: '', source: 'test' };
        const { textHash, linesOf } = await import('./lyrics.js');
        await lib.updateTrack(made[0], { lyricsData: data, lyricsTr: { lang: 'ar', by: 'test', of: textHash(linesOf(data)), lines: ['السطر الأول', 'السطر الثاني', 'السطر الثالث'] } }, { silent: true });
        await sleep(600);
        await player.playTracks(made, 0, { shuffle: false });
        const a = await until((s) => s.playing && s.shownTitle === 'First line');
        const b = await until((s) => s.shownTitle === 'Second line');
        return a.shownTitle === 'First line' && a.shownArtist === 'السطر الأول' && b.shownTitle === 'Second line' && b.shownArtist === 'السطر الثاني'
          ? `${b.lyricLines} lines` : (() => { throw new Error(JSON.stringify([a.shownTitle, a.shownArtist, b.shownTitle, b.shownArtist, b.lyricLines])); })();
      });
      await check('widget: gets the lines from the engine', async () => {
        await player.playTracks(made, 0, { shuffle: false });
        await until((x) => x.playing && x.shownTitle === 'First line');
        await sleep(600);
        const w = await native.Audio.getWidget({});
        const [now, next] = w.lines;
        // lines 3 seconds apart come together: iOS draws a widget again about every 5 seconds at most
        if (!w.playing || now.text !== 'First line\nSecond line' || now.sub !== 'السطر الأول\nالسطر الثاني' || !next || next.text !== 'Third line' || next.in < 2.5 || next.in > 5.5) throw new Error(JSON.stringify(w));
        return `two lines together, the next in ${next.in.toFixed(1)}s, cover ${w.art} bytes`;
      });
      await check('widget: drawn again for the next lines, not only at first', async () => {
        await player.playTracks(made, 0, { shuffle: false });
        await until((x) => x.playing && x.time > 1.2);
        const a = await native.Audio.getWidget({});
        await until((x) => x.time > 5.9, 9000);
        const b = await native.Audio.getWidget({});
        await native.Audio.setOptions({ widgetLyrics: false });
        const c = await native.Audio.getWidget({});
        await native.Audio.setOptions({ widgetLyrics: true });
        if (b.reloads <= a.reloads || a.lines[0].text !== 'First line\nSecond line' || b.lines[0].text !== 'Third line' || c.lines[0].text) throw new Error(JSON.stringify([a.reloads, b.reloads, a.lines, b.lines, c.lines]));
        return `${b.reloads - a.reloads} for the third line`;
      });
      await check('widget: its buttons work', async () => {
        const a = await native.Audio.getWidget({ press: 'toggle' });
        const b = await native.Audio.getWidget({ press: 'toggle' });
        const c = await native.Audio.getWidget({ press: 'next' });
        await sleep(500);
        await player.playTracks(made, 0, { shuffle: false }); // the next checks start from the first
        if (a.playing || !b.playing || c.title !== 'Tone 660') throw new Error(JSON.stringify([a.playing, b.playing, c.title]));
        return 'pause, play, next';
      });
      await check('lyrics off: the song name shows', async () => {
        await native.Audio.setOptions({ carLyrics: false, carButtons: 'seek' });
        const s = await until((x) => x.shownTitle === 'Tone 440' && x.shownArtist === 'Selftest A', 2000);
        await native.Audio.setOptions({ carLyrics: true, carButtons: 'tracks' });
        const s2 = await native.Audio.getState({});
        return s.shownTitle === 'Tone 440' && s.shownArtist === 'Selftest A' && s.skipButtons && !s2.skipButtons ? s.shownTitle : (() => { throw new Error(JSON.stringify([s.shownTitle, s.skipButtons, s2.skipButtons])); })();
      });
      await check('a clip: sound from the engine, silent picture in step', async () => {
        const b = await (await fetch(new URL('./selftest-clip.mp4', import.meta.url))).blob();
        const r = await importOne({ name: 'Selftest V - Clip.mp4', size: b.size, type: 'video/mp4', get: async () => new Blob([b], { type: 'video/mp4' }) }, { force: true });
        made.push(r.track.id);
        await lib.setSetting('videoMode', true);
        await player.playTracks([r.track.id], 0, { shuffle: false });
        const s = await until((x) => x.playing && x.time > 0.3);
        (await import('./nowplaying.js')).openNP();
        const v = player.video;
        let off = 9;
        for (let i = 0; i < 40 && !(v.currentTime > 1 && !v.paused && off < 0.5); i++) { await sleep(250); off = Math.abs(v.currentTime - player.audio.currentTime); }
        const s2 = await native.Audio.getState({});
        const seen = [player.el.isNative, v.muted, !v.paused, v.videoWidth, off < 0.5, s2.playing, s2.shownTitle];
        (await import('./nowplaying.js')).closeNP();
        await sleep(300);
        const left = v.getAttribute('src');
        await player.playTracks(made.slice(0, 2), 0, { shuffle: false }); // the next checks go on with the two tones
        await lib.deleteTracks([made.pop()]);
        if (!s.playing || !seen.slice(0, 6).every(Boolean) || s2.shownTitle !== 'Clip' || left) throw new Error(JSON.stringify([...seen, off, left]));
        return `${off.toFixed(2)}s apart`;
      });
      await check('page restarted while playing: the music goes on', async () => {
        player.play();
        const s = await until((x) => x.playing);
        player.queue = []; player.index = -1; player.current = null;
        const ok = player.adoptNative(s, { ids: made, index: 0, context: '' });
        await sleep(700);
        const s2 = await native.Audio.getState({});
        if (!ok || !s2.playing || s2.key !== s.key || !player.current || player.current.trackId !== s.tid) throw new Error(JSON.stringify([ok, s2.playing, s2.key === s.key, s.tid]));
        return 'same song, still playing';
      });
      await check('parts that are not music are skipped by the engine', async () => {
        await player.playTracks([made[0]], 0, { shuffle: false });
        const a = await until((x) => x.playing && x.time > 0.2);
        await native.Audio.setSkips({ key: a.key, skips: '1-6' });
        let jumped = null;
        const l = await native.Audio.addListener('skipped', (e) => { jumped = e; });
        const b = await until((x) => jumped || !x.playing, 9000);
        l.remove();
        if (!jumped) throw new Error(JSON.stringify([b.time, b.playing]));
        return `jumped, now at ${b.time.toFixed(1)}s`;
      });
      await check('a voice note is not cut off by the car, and the music comes back', async () => {
        if (!(await native.Audio.pretend({ what: '' })).on) return 'only in test builds';
        await player.playTracks([made[0]], 0, { shuffle: false });
        await until((x) => x.playing && x.time > 0.2);
        await native.Audio.pretend({ what: 'voice' });
        await until((x) => !x.playing, 2000);
        await native.Audio.pretend({ what: 'play' }); // the car sends "play" when the volume goes up
        await sleep(800);
        const during = await native.Audio.getState({});
        const w = await native.Audio.getWidget({});
        if (w.playing) throw new Error('the widget still shows the pause button');
        await native.Audio.pretend({ what: 'quiet' });
        const after = await until((x) => x.playing, 4000);
        await native.Audio.pause(); await sleep(300);
        await native.Audio.pretend({ what: 'play' }); // nobody talks: the button works as always
        const press = await until((x) => x.playing, 3000);
        if (during.playing || !after.playing || !press.playing) throw new Error(JSON.stringify([during.playing, after.playing, press.playing]));
        return 'kept quiet, then played on';
      });
      await check('silence during a voice note (trial), then the music comes back', async () => {
        if (!(await native.Audio.pretend({ what: '' })).on) return 'only in test builds';
        await native.Audio.setOptions({ quietVoice: true });
        await player.playTracks([made[0]], 0, { shuffle: false });
        await until((x) => x.playing && x.time > 0.2);
        await native.Audio.pretend({ what: 'voice' });
        const during = await until((x) => x.quiet && !x.playing, 2500);
        await native.Audio.pretend({ what: 'quiet' });
        const after = await until((x) => x.playing && !x.quiet, 4000);
        await native.Audio.setOptions({ quietVoice: false });
        if (!during.quiet || during.playing || !after.playing || after.quiet) throw new Error(JSON.stringify([during.quiet, during.playing, after.quiet, after.playing]));
        return 'silent, then played on';
      });
      await check('one song fades into the next', async () => {
        await native.Audio.setOptions({ crossfade: 2 });
        try {
          await player.playTracks(made, 0, { shuffle: false });
          await until((x) => x.playing && x.time > 0.3);
          player.seek(5);
          const a = await until((x) => x.fading, 4000);
          const name = await until((x) => x.shownArtist === 'Selftest B' || x.shownTitle === 'Tone 660', 1500);
          const b = await until((x) => x.fading && x.volume > 0.3 && x.tailVolume < 0.95, 2500);
          await native.Audio.pause(); await sleep(400);
          const p = await native.Audio.getState({});
          await native.Audio.play();
          const c = await until((x) => !x.fading && x.volume === 1 && x.playing, 4000);
          if (!a.fading || !b.fading || p.fading || p.playing || c.fading || c.volume !== 1 || !c.playing || player.current.trackId !== made[1]) throw new Error(JSON.stringify([a, b, p, c].map((x) => [x.fading, x.volume, x.tailVolume, x.playing, x.time])));
          return `both at ${b.tailVolume.toFixed(2)} and ${b.volume.toFixed(2)}, the name changed at once: «${name.shownTitle}»`;
        } finally { await native.Audio.setOptions({ crossfade: 0 }); }
      });
      await check('play works again after the last song ended', async () => {
        await player.playTracks([made[1]], 0, { shuffle: false });
        await until((x) => x.playing && x.time > 0.2);
        player.seek(5.3);
        await sleep(500);
        const a = await until((x) => !x.playing && !x.wantPlaying, 5000);
        await native.Audio.play();
        const b = await until((x) => x.playing && x.time > 0.3 && x.time < 4);
        if (a.playing || !b.playing || b.time >= 4) throw new Error(JSON.stringify([a.playing, a.time, b.playing, b.time]));
        return `from the start (t=${b.time.toFixed(1)}s)`;
      });
      player.pause();
    }
    await check('library copy on disk', async () => {
      await vault.save();
      const v = await vault.read();
      const n = made.filter((id) => v && v.tracks.some((t) => t.id === id && t.file)).length;
      if (n !== made.length) throw new Error(`${n} of ${made.length}`);
      if (/sk-ant-|gsk_|AIza/.test(JSON.stringify(v))) throw new Error('a key is in the copy');
      return `${v.tracks.length} songs`;
    });
    await check('database emptied: the songs come back', async () => {
      const files = made.map((id) => media.fileOf(id));
      await lib.updateTrack(made[1], { liked: true }, { silent: true });
      await vault.save();
      await db.deleteAtomic(made.flatMap((id) => [['tracks', id], ['media', id]]));
      for (const id of made) { lib.tracks.delete(id); media.unlink(id); }
      const r = await vault.restoreMissing();
      if (r.tracks < made.length || made.some((id, i) => !lib.tracks.has(id) || media.fileOf(id) !== files[i])) throw new Error(JSON.stringify(r));
      if (!lib.tracks.get(made[1]).liked || !(await db.get('tracks', made[1]))) throw new Error('favourite lost');
      return `${r.tracks} songs, favourite kept`;
    });
    await check('song put straight into the songs folder is found', async () => {
      const p = `${native.SONGS}/Selftest D - Stray.wav`;
      await native.writeBlob(p, tone(2, 330));
      const it = (await inboxItems()).filter((i) => i.name === 'Selftest D - Stray.wav');
      await native.Files.remove({ path: p });
      if (it.length !== 1 || !it[0].keep) throw new Error(JSON.stringify(it));
      return 'found';
    });
    if (backup.canPick) {
      await check('backup folder: copy, then bring a deleted song back', async () => {
        const where = { path: 'selftest-backup', root: 'caches' };
        const a = await native.Files.pickFolder(where);
        const snap = vault.snapshot();
        snap.tracks = snap.tracks.filter((t) => made.includes(t.id));
        const s = await native.Files.backupSync({ token: a.token, files: snap.tracks.map((t) => t.file), library: JSON.stringify(snap) });
        const again = await native.Files.backupSync({ token: a.token, files: snap.tracks.map((t) => t.file) });
        await backup.close(a);
        const size = lib.tracks.get(made[1]).size;
        await lib.deleteTracks([made[1]]);
        await sleep(500);
        const r = await native.Files.pickFolder(where);
        const n = backup.missing(r).length;
        const x = await backup.restore(r);
        await backup.close(r);
        await native.Files.remove(where);
        const t = lib.tracks.get(made[1]);
        const st = t && await native.Files.stat({ path: media.fileOf(t.id) });
        if (s.copied !== 2 || again.copied !== 0 || n !== 1 || x.songs !== 1 || !t || !t.liked || st.size !== size) throw new Error(JSON.stringify([s, again.copied, n, x, !!t, t && t.liked, st && st.size]));
        return 'copied 2, restored 1 with its favourite';
      });
    }
    await check('native HTTP (no CORS)', async () => {
      const r = await native.request('https://api.github.com/zen', { headers: { 'User-Agent': 'dandana' } });
      return r.status === 200 ? 'status 200' : `status ${r.status}`;
    });
    await check('native download to file', async () => {
      const r = await native.download('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', 'selftest/cover.jpg', { root: 'caches' });
      await native.Files.remove({ path: 'selftest', root: 'caches' });
      return r.size > 2048 ? `${r.size} bytes` : false;
    });
    if (native.Web) await webChecks(check, note);
    await check('Files-app folder: only new files count', async () => {
      const b = tone(2, 550);
      await native.writeBlob('Selftest C - Inbox.wav', b);
      const names = (await inboxItems()).map((i) => i.name);
      await native.Files.remove({ path: 'Selftest C - Inbox.wav' }).catch(() => {});
      return names.length === 1 && names[0] === 'Selftest C - Inbox.wav' ? 'ok' : `found ${JSON.stringify(names)}`;
    });
    await check('song files still in place', async () => {
      for (const id of made) {
        const st = await native.Files.stat({ path: media.fileOf(id) });
        if (!st.exists) return `missing ${media.fileOf(id)}`;
      }
      return `${made.length} files`;
    });
    await check('Claude SDK loads and reaches Anthropic', async () => {
      // a made-up key: Anthropic must answer 401 (proves the module, CORS from the app and the error types)
      const m = await import('./vendor/anthropic-sdk.js');
      const c = new m.default({ apiKey: 'sk-ant-selftest-invalid', dangerouslyAllowBrowser: true, maxRetries: 0, timeout: 20000 });
      try { await c.models.retrieve('claude-opus-5-5'); return 'unexpected success'; } catch (e) {
        return e instanceof m.default.AuthenticationError ? '401 as expected' : `${e.name}: ${e.message}`;
      }
    });
    await check('read file back (range)', async () => {
      const f = media.fileOf(made[0]);
      const b = native.fileBlob(f, 100, 'audio/wav');
      // from the middle of the file, so a server that ignores ranges is caught
      const mid = new Uint8Array(await b.slice(8, 12).arrayBuffer());
      const got = String.fromCharCode(...mid);
      return got === 'WAVE' ? 'bytes 8-12 ok' : `got "${got}"`;
    });
  } finally {
    try { player.pause(); } catch { /* ignore */ }
    if (made.length) await lib.deleteTracks(made).catch(() => {});
    const done = `DONE pass=${pass} fail=${fail}`;
    console.log('SELFTEST ' + done);
    native.Files.nativeLog({ message: 'SELFTEST ' + done }).catch(() => {});
    box.textContent += `\n\nDONE: ${pass} passed, ${fail} failed`;
    // the build machine waits for this file, takes a screenshot, then one of the settings
    await native.writeBlob('selftest-result.txt', new Blob([lines.join('\n') + '\n' + done + '\n']), { root: 'caches' }).catch(() => {});
    setTimeout(() => { box.remove(); location.hash = '#/settings/dev'; }, 4000);
  }
}

/** iPhone app: icons, joining, downloading in pieces, the in-app browser. */
async function webChecks(check, note) {
  await check('motions: the ring of light, letters that move, the Hijri date', async () => {
    const m = await import('./motion.js'), o = await import('./occasions.js');
    if (!m.on('mTabs')) return 'switched off, or the phone asks for less motion';
    const r = document.querySelector('.tab-ring').getBoundingClientRect(), t = document.querySelector('#tabs a.on .tab-ic').getBoundingClientRect();
    if (Math.abs(r.left + r.width / 2 - t.left - t.width / 2) > 2) throw new Error('the ring is off its tab');
    // Arabic letters moved one by one are cut out of the word itself: its width stays, and the pieces cover all of it
    for (const word of ['احذف', 'الآن', 'تنزيل', 'خلّيها']) {
      const el = h('span', { style: { position: 'fixed', left: 0, top: 0, font: '700 40px -apple-system, sans-serif', whiteSpace: 'nowrap' } }, word);
      document.body.append(el);
      const a = el.getBoundingClientRect().width, parts = m.cut(el), b = el.getBoundingClientRect().width;
      el.remove();
      const sum = (parts || []).reduce((n, p) => n + p.box.width, 0);
      if (!parts || parts.length !== m.letters(word).length || Math.abs(a - b) > 0.6 || Math.abs(sum - a) > a * 0.06) throw new Error(`${word}: ${a.toFixed(1)} → ${b.toFixed(1)}, ${parts && parts.map((p) => p.box.width.toFixed(1))}`);
    }
    const hj = o.hijri(new Date(2027, 1, 8));
    if (!hj || hj.m !== 9 || hj.d !== 1 || hj.y !== 1448) throw new Error('8 Feb 2027 is ' + JSON.stringify(hj));
    return `theme circle ${document.startViewTransition ? 'yes' : 'no'}`;
  });
  await check('icons to choose from', async () => { const r = await native.Files.getIcon(); return r.names.length >= 50 ? `${r.names.length}` : false; });
  const { SOUND, PICTURE } = await import('./selftest-files.js');
  const root = 'caches';
  await native.Files.write({ path: 'stream/st-a.m4a', root, data: SOUND });
  await native.Files.write({ path: 'stream/st-v.mp4', root, data: PICTURE });
  await check('sound alone becomes a song file of the right length', async () => {
    const r = await native.Web.join({ audio: 'stream/st-a.m4a', to: 'stream/st-1.m4a', root, seconds: 2, title: 'T', artist: 'A' });
    if (Math.abs(r.duration - 2) > 0.1 || r.size < 2000) throw new Error(JSON.stringify(r));
    return `${r.duration.toFixed(2)}s, ${r.size} bytes`;
  });
  await check('picture and sound put into one file that plays', async () => {
    const r = await native.Web.join({ audio: 'stream/st-a.m4a', video: 'stream/st-v.mp4', to: 'stream/st-2.mp4', root, seconds: 2 });
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto';
    v.src = native.fileSrc('stream/st-2.mp4', root);
    await new Promise((ok, no) => { v.onloadedmetadata = ok; v.onerror = () => no(new Error('does not load')); setTimeout(() => no(new Error('no answer')), 15000); });
    return v.videoWidth === 64 && Math.abs(v.duration - 2) < 0.2 ? `${v.videoWidth}x${v.videoHeight}, ${r.duration.toFixed(2)}s` : false;
  });
  await native.Files.remove({ paths: ['stream/st-a.m4a', 'stream/st-v.mp4', 'stream/st-1.m4a', 'stream/st-2.mp4'], root }).catch(() => {});
  await check('download in pieces = the same file', async () => {
    const url = native.WEB_URL + 'icons/icon-512.png';
    const a = await native.download(url, 'stream/st-w.png', { root });
    const b = await native.download(url, 'stream/st-p.png', { root, piece: 9000 });
    const [x, y] = await Promise.all([a, b].map(async (f) => new Uint8Array(await (await native.readBlob(f.path, '', root)).arrayBuffer())));
    await native.Files.remove({ paths: [a.path, b.path], root }).catch(() => {});
    if (x.length !== y.length || x.some((n, i) => n !== y[i])) throw new Error(`sizes ${x.length} ${y.length}`);
    return `${y.length} bytes`;
  });
  await check('the in-app browser opens and closes', async () => {
    const { ONE } = await import('./sites.js');
    await native.Web.open({ url: 'https://m.youtube.com/', title: 'YouTube', match: ONE, choices: [{ id: 'audio:m4a', label: 'x' }] });
    const up = (await native.Web.status({ text: 'test' })).open;
    await sleep(1500);
    await native.Web.close();
    for (let i = 0; i < 20 && (await native.Web.status({ text: '' })).open; i++) await sleep(250);
    return up && !(await native.Web.status({ text: '' })).open;
  });
  try {
    const t0 = Date.now();
    const r = await native.Web.streams({ id: 'jNQXAC9IVRw' });
    const { choose } = await import('./tube.js');
    const p = choose(r.streams, { kind: 'audio' });
    note(`YouTube from this machine: ${r.streams.length} files in ${((Date.now() - t0) / 1000).toFixed(1)}s, «${r.title}»`);
    if (p) { const f = await native.download(p.audio.url, 'stream/st-y.m4a', { root, piece: 8 << 20 }); note(`YouTube sound: ${f.size} bytes`); await native.Files.remove({ path: f.path, root }).catch(() => {}); }
  } catch (e) { note(`YouTube from this machine: no (${e.code || ''} ${e.message || ''})`); }
}

/** For the widget's test on the build machine: two songs, the first with a line of lyrics every 2 or 3 seconds. */
export async function widgetDemo() {
  const { textHash, linesOf } = await import('./lyrics.js');
  const ids = [];
  for (const [title, freq] of [['أغنية تجريبية', 440], ['أغنية ثانية', 660]]) {
    const b = tone(240, freq);
    const r = await importOne({ name: `${title}.wav`, size: b.size, type: 'audio/wav', get: async () => b }, { force: true });
    ids.push(r.track.id);
    await lib.updateTrack(r.track.id, { title, artist: 'دندنة' }, { silent: true });
  }
  const n = Array.from({ length: 94 }, (_, i) => i + 1);
  const data = { synced: n.map((i) => ({ t: Math.floor((i - 1) / 2) * 5 + ((i - 1) % 2) * 2, text: `هذا السطر رقم ${i}` })), plain: '', source: 'test' };
  await lib.updateTrack(ids[0], { lyricsData: data, lyricsTr: { lang: 'en', by: 'test', of: textHash(linesOf(data)), lines: n.map((i) => `This is line number ${i}`) } }, { silent: true });
  await sleep(1500);
  lib.emit('tracks');
  await player.playTracks(ids, 0, { shuffle: false });
  await sleep(2000);
  document.body.append(h('div', { style: { position: 'fixed', inset: '60px 12px auto', zIndex: 99999, background: '#111', color: '#fff', padding: '12px' } }, 'DEMO READY'));
}
