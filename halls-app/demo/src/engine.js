// صالتي — نسخة العرض: الخادم الحقيقي (server/src) يعمل هنا، فوق sql.js.
// لا شيء يخرج من الجهاز: كل الطلبات تُجاب من قاعدة بيانات محفوظة في المتصفح.

import initSqlJs from 'sql.js/dist/sql-wasm-inline.js';
import worker from '../../server/src/index.ts';
import { MIGRATIONS } from 'demo:migrations';
import { d1, kv } from './d1.js';

/** The two accounts of the demo: the app team (developers' dashboard) and the hall's owner. */
export const ACCOUNTS = {
  admin: { email: 'team@salati.ly', name: 'فريق صالتي' },
  owner: { email: 'owner@nakheel.ly', name: 'خالد المصراتي' },
};

/** The database's layout version: a saved demo from an older build starts again. */
export const SCHEMA = `v${MIGRATIONS.length}`;

/**
 * Starts the server. `load()` gives the saved database (or null), `save(bytes)`
 * keeps it. Returns `fetch(request)` and `flush()` to save at once.
 */
export async function startEngine({ load = async () => null, save = async () => {} } = {}) {
  const SQL = await initSqlJs();
  const saved = await load();
  let db;
  let fresh = false;
  if (saved) {
    try {
      db = new SQL.Database(saved);
      db.exec('SELECT count(*) FROM halls');
    } catch {
      db = null;
    }
  }
  if (!db) {
    db = new SQL.Database();
    db.exec('PRAGMA foreign_keys = ON');
    for (const sql of MIGRATIONS) db.exec(sql);
    fresh = true;
  }
  db.exec('PRAGMA foreign_keys = ON');

  // sql.js closes and reopens the database to export it, which resets its pragmas.
  const exported = () => {
    const bytes = db.export();
    db.exec('PRAGMA foreign_keys = ON');
    return bytes;
  };
  let timer = null;
  let pending = Promise.resolve();
  const flush = () => {
    clearTimeout(timer);
    timer = null;
    const bytes = exported();
    pending = pending.then(() => save(bytes)).catch((e) => console.error('demo save failed', e));
    return pending;
  };
  const onWrite = () => {
    if (!timer) timer = setTimeout(flush, 500);
  };

  const env = {
    DB: d1(db, onWrite),
    FILES: kv(db, onWrite),
    TIMEZONE: 'Africa/Tripoli',
    DEV_LOGIN: 'true',
    ADMIN_EMAILS: ACCOUNTS.admin.email,
  };
  const ctx = { waitUntil: (p) => Promise.resolve(p).catch(() => {}), passThroughOnException() {} };

  return {
    fresh,
    /** One request to the server, as the Worker would get it. */
    fetch: (request) => worker.fetch(request, env, ctx),
    flush,
    /** The database file as it stands. */
    bytes: exported,
    /** Direct SQL, for the demo data only: what the API cannot do, like an event two weeks ago. */
    sql: (query, params = []) => {
      db.run(query, params);
      onWrite();
      return db.getRowsModified();
    },
    rows: (query, params = []) => {
      const st = db.prepare(query);
      try {
        st.bind(params);
        const out = [];
        while (st.step()) out.push(st.getAsObject());
        return out;
      } finally {
        st.free();
      }
    },
    close: () => db.close(),
  };
}
