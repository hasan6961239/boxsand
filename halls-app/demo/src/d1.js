// صالتي — نسخة العرض: قاعدة بيانات Cloudflare (D1) ومخزن الملفات (KV) فوق sql.js،
// بنفس الدوال التي يستعملها الخادم، حتى يعمل الخادم نفسه داخل المتصفح بلا تغيير.

const READS = /^\s*(select|pragma|explain)\b/i;

/** A value as D1 would bind it: no undefined, booleans as 0/1, bytes as Uint8Array. */
function bindable(v) {
  if (v === undefined) throw new Error('D1_TYPE_ERROR: Type \'undefined\' not supported for value \'undefined\'');
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (typeof v === 'bigint') return Number(v);
  if (v instanceof ArrayBuffer) return new Uint8Array(v);
  if (ArrayBuffer.isView(v) && !(v instanceof Uint8Array)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  return v;
}

/**
 * The D1 binding: prepare(sql).bind(...).first/all/run/raw, batch() in one
 * transaction, exec(). onWrite is told after anything that may have changed data.
 */
export function d1(db, onWrite) {
  const exec = (sql, params) => {
    const st = db.prepare(sql);
    try {
      st.bind(params);
      const rows = [];
      const columns = st.getColumnNames();
      while (st.step()) rows.push(st.get());
      const write = !READS.test(sql);
      const changes = write ? db.getRowsModified() : 0;
      const last = write ? Number(db.exec('SELECT last_insert_rowid()')[0]?.values[0][0] ?? 0) : 0;
      return { columns, rows, changes, last, write };
    } finally {
      st.free();
    }
  };
  const objects = (r) => r.rows.map((row) => Object.fromEntries(r.columns.map((c, i) => [c, row[i]])));
  const result = (r) => ({
    results: objects(r),
    success: true,
    meta: { changes: r.changes, last_row_id: r.last, changed_db: r.changes > 0, rows_read: r.rows.length, rows_written: r.changes, duration: 0, size_after: 0 },
  });

  class Statement {
    constructor(sql, params = []) {
      this.sql = sql;
      this.params = params;
    }
    bind(...values) {
      return new Statement(this.sql, values.map(bindable));
    }
    run_() {
      const r = exec(this.sql, this.params);
      if (r.write) onWrite();
      return r;
    }
    async first(column) {
      const row = objects(this.run_())[0];
      if (!row) return null;
      if (column === undefined) return row;
      if (!(column in row)) throw new Error(`D1_COLUMN_NOTFOUND: Column not found (${column})`);
      return row[column];
    }
    async all() {
      return result(this.run_());
    }
    async run() {
      return result(this.run_());
    }
    async raw(options) {
      const r = this.run_();
      return options?.columnNames ? [r.columns, ...r.rows] : r.rows;
    }
  }

  return {
    prepare: (sql) => new Statement(sql),
    async batch(statements) {
      db.exec('SAVEPOINT d1_batch');
      try {
        const out = statements.map((s) => result(s.run_()));
        db.exec('RELEASE d1_batch');
        return out;
      } catch (e) {
        db.exec('ROLLBACK TO d1_batch');
        db.exec('RELEASE d1_batch');
        throw e;
      }
    },
    async exec(sql) {
      db.exec(sql);
      onWrite();
      return { count: 1, duration: 0 };
    },
    async dump() {
      return db.export().buffer;
    },
  };
}

export const KV_TABLE = 'CREATE TABLE IF NOT EXISTS _demo_kv (key TEXT PRIMARY KEY, value BLOB, metadata TEXT, expires INTEGER)';

/** The KV binding, kept in a table of the same database so one file holds everything. */
export function kv(db, onWrite) {
  db.exec(KV_TABLE);
  const read = (key) => {
    const st = db.prepare('SELECT value, metadata, expires FROM _demo_kv WHERE key = ?');
    try {
      st.bind([key]);
      if (!st.step()) return null;
      const [value, metadata, expires] = st.get();
      if (expires && expires < Date.now()) return null;
      return { value, metadata: metadata ? JSON.parse(metadata) : null };
    } finally {
      st.free();
    }
  };
  const as = (bytes, type) => {
    const t = typeof type === 'string' ? type : type?.type ?? 'text';
    if (bytes === null || bytes === undefined) return null;
    const u8 = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
    if (t === 'arrayBuffer') return u8.slice().buffer;
    if (t === 'stream') return new Response(u8).body;
    const text = new TextDecoder().decode(u8);
    return t === 'json' ? JSON.parse(text) : text;
  };
  return {
    async get(key, type) {
      const hit = read(key);
      return hit ? as(hit.value, type) : null;
    },
    async getWithMetadata(key, type) {
      const hit = read(key);
      return hit ? { value: as(hit.value, type), metadata: hit.metadata } : { value: null, metadata: null };
    },
    async put(key, value, options = {}) {
      let bytes;
      if (typeof value === 'string') bytes = new TextEncoder().encode(value);
      else if (value instanceof ArrayBuffer) bytes = new Uint8Array(value);
      else if (ArrayBuffer.isView(value)) bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      else bytes = new Uint8Array(await new Response(value).arrayBuffer());
      const expires = options.expirationTtl ? Date.now() + options.expirationTtl * 1000 : options.expiration ? options.expiration * 1000 : null;
      db.run('INSERT OR REPLACE INTO _demo_kv (key, value, metadata, expires) VALUES (?, ?, ?, ?)', [key, bytes, options.metadata ? JSON.stringify(options.metadata) : null, expires]);
      onWrite();
    },
    async delete(key) {
      db.run('DELETE FROM _demo_kv WHERE key = ?', [key]);
      onWrite();
    },
    async list(options = {}) {
      const res = db.exec('SELECT key FROM _demo_kv WHERE key LIKE ? ORDER BY key', [`${options.prefix ?? ''}%`]);
      return { keys: (res[0]?.values ?? []).map(([name]) => ({ name })), list_complete: true, cursor: '' };
    },
  };
}
