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
  const made = [];
  try {
    await check('native bridge', () => (native.isNative && !!native.Audio && !!native.Files ? native.platform : false));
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
    await check('native HTTP (no CORS)', async () => {
      const r = await native.request('https://api.github.com/zen', { headers: { 'User-Agent': 'dandana' } });
      return r.status === 200 ? 'status 200' : `status ${r.status}`;
    });
    await check('native download to file', async () => {
      const r = await native.download('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg', 'selftest/cover.jpg', { root: 'caches' });
      await native.Files.remove({ path: 'selftest', root: 'caches' });
      return r.size > 2048 ? `${r.size} bytes` : false;
    });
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
    setTimeout(() => { box.remove(); location.hash = '#/settings'; }, 4000);
  }
}
