// A small stand-in for Cloudflare D1, built on Node's own SQLite, so the workers can be tested here.
import { DatabaseSync } from 'node:sqlite';

const conv = (v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);

// Real D1 returns BLOB columns as a plain list of numbers, not bytes. Copy that here so tests catch the broken-photo bug.
const out = (r) => { if (!r) return r; for (const k in r) if (r[k] instanceof Uint8Array) r[k] = Array.from(r[k]); return r; };
const conv2 = (v) => (Array.isArray(v) ? v : conv(v));

class Stmt {
  constructor(db, sql, args = []) { this.db = db; this.sql = sql; this.args = args; }
  bind(...a) { return new Stmt(this.db, this.sql, a.map(conv2)); }
  _s() { return this.db.prepare(this.sql); }
  async all() { const s = this._s(); return { results: /^\s*(select|with)|returning/i.test(this.sql) ? s.all(...this.args).map(out) : (s.run(...this.args), []), meta: {} }; }
  async first(col) { const r = out(this._s().get(...this.args)); return r ? (col ? r[col] : { ...r }) : null; }
  async run() { const s = this._s(); if (/returning/i.test(this.sql)) { const rows = s.all(...this.args); return { results: rows, meta: { changes: rows.length } }; } const r = s.run(...this.args); return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; }
}

export function makeD1() {
  const db = new DatabaseSync(':memory:');
  return {
    _raw: db,
    prepare: (sql) => new Stmt(db, sql),
    async batch(stmts) {
      db.exec('BEGIN');
      try { const out = []; for (const s of stmts) out.push(await s.run()); db.exec('COMMIT'); return out; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}
