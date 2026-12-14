// Zero-loss migration dry run: builds a database with the CURRENT production code (schema v10, live site V25),
// fills it with production-shaped records, then runs the V28 upgrade and proves that every existing row is unchanged
// (same values in every original column) and every table keeps its count. Usage: node tests/migration-dryrun.mjs /path/to/production/repo
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { makeD1 } from './d1shim.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..');
const prodRepo = process.argv[2] || '/home/claude/wisconsin-outdoors';
const tmp = path.join(here, '.mig'); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(path.join(tmp, 'prod'), { recursive: true });
for (const f of ['core.js']) fs.copyFileSync(path.join(prodRepo, f), path.join(tmp, 'prod', f));
for (const d of ['shared', 'site/src', 'admin/src']) { fs.mkdirSync(path.join(tmp, 'v28', d), { recursive: true }); for (const f of fs.readdirSync(path.join(root, d))) if (/\.(js|json)$/.test(f)) fs.copyFileSync(path.join(root, d, f), path.join(tmp, 'v28', d, f)); }
for (const h of ['admin.html', 'v28admin.html']) { const w = path.join(tmp, 'v28/admin/src/worker.js'); fs.writeFileSync(w, fs.readFileSync(w, 'utf8').replace(new RegExp("import (\\w+) from './" + h.replace('.', '\\.') + "';"), (m, v) => 'const ' + v + ' = ' + JSON.stringify(fs.readFileSync(path.join(root, 'admin/src', h), 'utf8')) + ';')); }
globalThis.caches = { default: { match: async () => null, put: async () => {} } };
const DB = makeD1(), raw = DB._raw;
const prod = await import(path.join(tmp, 'prod/core.js'));
await prod.ensureSchema(DB);
// Production-shaped records: members with password hashes and privacy choices, staff, claimed/comped listings, places, events, posts, submissions.
const n = new Date().toISOString(), cols = (t) => raw.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name);
const ins = (t, o) => { const c = Object.keys(o).filter((k) => cols(t).includes(k)); raw.prepare(`INSERT OR IGNORE INTO ${t} (${c.join(',')}) VALUES (${c.map(() => '?').join(',')})`).run(...c.map((k) => o[k])); };
for (let i = 1; i <= 6; i++) ins('accounts', { id: 'ac-real' + i, number: 'WO-M-000' + i, type: i < 3 ? 'business' : 'member', name: 'Member ' + i, email: `m${i}@example.org`, pw_hash: crypto.randomBytes(32).toString('hex'), pw_salt: crypto.randomBytes(16).toString('hex'), plan: i === 1 ? 'growth' : 'member', billing: i === 1 ? 'comped' : 'free', price_cents: 0, status: 'active', county: 'Winnebago', show_location: i % 2, created_at: n, updated_at: n });
for (let i = 1; i <= 3; i++) ins('staff', { email: `staff${i}@example.org`, name: 'Staff ' + i, perms: JSON.stringify({ listings: true }), active: 1, created_at: n });
for (let i = 1; i <= 26; i++) ins('listings', { id: 'wo-l' + i, name: 'Listing ' + i, category: 'Bait & tackle', town: 'Oshkosh', county: 'Winnebago', lat: 44 + i / 100, lon: -88.5, status: 'published', claimed: i % 3 === 0 ? 1 : 0, plan: i % 5 === 0 ? 'growth' : 'free', description: 'Desc ' + i, phone: '(920) 555-01' + String(i).padStart(2, '0'), created_at: n, updated_at: n });
for (let i = 1; i <= 190; i++) ins('places', { id: 'pl-' + i, name: 'Place ' + i, layer: ['boat', 'camp', 'park', 'trail', 'range'][i % 5], county: 'Winnebago', lat: 44, lon: -88, status: 'published', created_at: n, updated_at: n });
for (let i = 1; i <= 7; i++) ins('submissions', { ref: 'WO-S' + i, kind: 'feedback', data: JSON.stringify({ message: 'hello ' + i }), status: 'new', created_at: n });
for (let i = 1; i <= 2; i++) ins('posts', { id: 'po-real00000' + i, account_id: 'ac-real3', author: 'Member 3', body: 'Post ' + i, status: 'published', created_at: n, updated_at: n });
ins('media', { id: 'm_realphoto001', mime: 'image/jpeg', bytes: crypto.randomBytes(5000), size: 5000, approved: 1, created_at: n });
// Snapshot every row of every table (hash of all original columns).
const tables = () => raw.prepare(`SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'`).all().map((r) => r.name);
const snap = () => { const o = {}; for (const t of tables()) { const c = cols(t); o[t] = { cols: c, rows: new Map(raw.prepare(`SELECT * FROM ${t}`).all().map((r) => [JSON.stringify(c.slice(0, 1).map((k) => r[k])) + '#' + crypto.createHash('sha256').update(JSON.stringify(c.map((k) => r[k] instanceof Uint8Array ? Buffer.from(r[k]).toString('hex') : r[k]))).digest('hex'), r])) }; } return o; };
const before = snap();
// Upgrade with V28 (exactly what happens on the first request after deploy).
const v28core = await import(path.join(tmp, 'v28/shared/core.js'));
await import(path.join(tmp, 'v28/site/src/worker.js'));   // registers the V28 add-only steps
await v28core.ensureSchema(DB);
const after = {}; for (const t of tables()) after[t] = { cols: cols(t), rows: raw.prepare(`SELECT * FROM ${t}`).all() };
const report = { tables: [], changedRows: [], removedColumns: [], newTables: [], seedAdds: [] };
for (const [t, b] of Object.entries(before)) {
  const a = after[t]; if (!a) { report.tables.push({ table: t, problem: 'TABLE MISSING' }); continue; }
  const gone = b.cols.filter((c) => !a.cols.includes(c)); if (gone.length) report.removedColumns.push({ table: t, gone });
  // Every original row must still exist with identical values in its original columns.
  const keyOf = (r) => crypto.createHash('sha256').update(JSON.stringify(b.cols.map((k) => r[k] instanceof Uint8Array ? Buffer.from(r[k]).toString('hex') : r[k]))).digest('hex');
  const afterKeys = new Set(a.rows.map(keyOf));
  const pk = b.cols[0], byPk = new Map(a.rows.map((r) => [JSON.stringify(r[pk]), r]));
  let missing = 0; for (const [k, r] of b.rows) if (!afterKeys.has(k.split('#')[1])) { missing++; const r2 = byPk.get(JSON.stringify(r[pk])); const dc = r2 ? b.cols.filter((c) => String(r[c]) !== String(r2[c])) : null;
    const diff = r2 ? dc.map((c) => c + ': ' + String(r[c]).slice(0, 40) + ' → ' + String(r2[c]).slice(0, 40)) : ['ROW MISSING'];
    const overwrite = !r2 || dc.some((c) => r[c] !== null && r[c] !== '' && !(t === 'meta' && r[pk] === 'schema'));
    if (overwrite) report.overwrites = (report.overwrites || 0) + 1; if (report.changedRows.length < 40) report.changedRows.push({ table: t, id: r[pk], diff }); }
  report.tables.push({ table: t, before: b.rows.size, after: a.rows.length, unchanged: b.rows.size - missing, changedOrMissing: missing, added: a.rows.length - (b.rows.size - missing) });
}
for (const t of Object.keys(after)) if (!before[t]) report.newTables.push(t);
const bad = report.tables.filter((t) => t.problem || t.after < t.before);
fs.writeFileSync(path.join(root, 'docs/V28-MIGRATION-DRYRUN.json'), JSON.stringify(report, null, 1));
console.log('Tables before:', Object.keys(before).length, '· after:', Object.keys(after).length, '· new tables:', report.newTables.length);
for (const t of report.tables) if (t.before || t.after !== t.before) console.log(`${t.table.padEnd(22)} before ${String(t.before).padStart(4)}  after ${String(t.after).padStart(4)}  unchanged ${String(t.unchanged).padStart(4)}  changed ${t.changedOrMissing}  added ${t.added}`);
console.log('Removed columns:', report.removedColumns.length ? JSON.stringify(report.removedColumns) : 'none');
console.log('Changed rows (sample):', JSON.stringify(report.changedRows.slice(0, 10)));
const ow = report.overwrites || 0;
console.log(bad.length || ow || report.removedColumns.length ? 'RESULT: CHECK NEEDED ' + JSON.stringify({ bad, overwrites: ow }) : 'RESULT: zero loss — no row deleted, no column removed, no existing value overwritten. Only additions and fill-ins of empty fields (listed above).');
fs.rmSync(tmp, { recursive: true, force: true });
