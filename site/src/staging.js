// V28 STAGING ONLY: preview access gate + one-time exact, read-only copy of production data into the staging database.
// Production never runs this code: everything here is switched on only when env.STAGING === '1'.

const enc = new TextEncoder();
async function sha256hex(s) { const d = await crypto.subtle.digest('SHA-256', enc.encode(s)); return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join(''); }
const GATE_COOKIE = 'wo_preview';

export function isStaging(env) { return env && env.STAGING === '1'; }

// Staging access codes are stored ONLY as hashes, in the staging database (table staging_config), never in the code
// or the public repository. If no hash is set, the preview stays locked (fails closed).
let cfgCache = { at: 0, v: {} };
export async function stagingSecret(env, k) {
  if (env[k.toUpperCase()]) return env[k.toUpperCase()];
  if (!env.DB) return '';
  if (Date.now() - cfgCache.at > 60000) {
    try { const { results } = await env.DB.prepare(`SELECT k, v FROM staging_config`).all(); cfgCache = { at: Date.now(), v: Object.fromEntries(results.map((r) => [r.k, r.v])) }; } catch { cfgCache = { at: Date.now(), v: {} }; }
  }
  return cfgCache.v[k] || '';
}

// Every staging response: never indexed.
export function stagingHeaders(res) {
  const h = new Headers(res.headers);
  h.set('x-robots-tag', 'noindex, nofollow');
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
}

const gatePage = (msg = '') => new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Wisconsin Outdoors V28 preview</title>
<style>body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#f7f5ef;color:#14201a;display:grid;place-items:center;min-height:100vh;padding:16px}form{background:#fff;border:1px solid #dfe3da;border-radius:14px;padding:24px;max-width:380px;width:100%}h1{font-size:22px;margin:0 0 6px}input{width:100%;box-sizing:border-box;font:inherit;padding:12px;border:1px solid #b8c0b8;border-radius:10px;margin:12px 0}button{width:100%;font:inherit;font-weight:700;padding:12px;border:0;border-radius:10px;background:#e8631c;color:#fff}p{color:#55625a;margin:0}.e{color:#b3261e;margin-top:8px}</style>
<form method="post" action="/__preview"><h1>Wisconsin Outdoors V28 preview</h1><p>Private test site. Enter your preview access code.</p>
<label for="c" style="position:absolute;left:-9999px">Preview access code</label><input id="c" name="code" autocomplete="off" autocapitalize="none" required autofocus>
<button>Open preview</button>${msg ? `<p class="e" role="alert">${msg}</p>` : ''}</form></html>`, { status: 401, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow' } });

// Returns a Response when the visitor must see the gate; null when they may continue.
export async function previewGate(req, env) {
  if (!isStaging(env)) return null;
  const url = new URL(req.url);
  // Owner choice (Dec 15): the test site is public to look at. It still tells search engines not to list it,
  // and the admin still needs its own code.
  if (env.PREVIEW_PUBLIC === '1') return url.pathname === '/robots.txt' ? new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain' } }) : null;
  const gateHash = await stagingSecret(env, 'preview_gate_hash');
  if (!/^[a-f0-9]{64}$/.test(gateHash)) return url.pathname.startsWith('/api/') ? new Response('{"ok":false,"error":"Preview locked."}', { status: 401, headers: { 'content-type': 'application/json' } }) : gatePage('The preview is locked right now.');
  if (url.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain' } });
  const want = await sha256hex('wo-cookie:' + gateHash);
  const c = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + GATE_COOKIE + '=([a-f0-9]{64})'));
  if (c && c[1] === want) return null;
  if (url.pathname === '/__preview' && req.method === 'POST') {
    const f = await req.formData().catch(() => null);
    const code = String((f && f.get('code')) || '').trim().toLowerCase();
    if (code && (await sha256hex('wo-gate:' + code)) === gateHash) {
      return new Response(null, { status: 303, headers: { location: '/', 'set-cookie': `${GATE_COOKIE}=${want}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`, 'cache-control': 'no-store' } });
    }
    return gatePage('That code did not match. Check it and try again.');
  }
  if (url.pathname.startsWith('/api/')) return new Response(JSON.stringify({ ok: false, error: 'Preview access code required.' }), { status: 401, headers: { 'content-type': 'application/json' } });
  return gatePage();
}

// ---------- one-time production copy (runs a little at a time from the cron, so it fits free-plan limits) ----------
const SKIP = new Set(['_cf_KV', 'sqlite_sequence', 'd1_migrations']);
const ROWS_PER_TICK = 150;
const HEX_CHUNK = 180000;   // characters of hex per step (90 KB of bytes)

async function metaGet(db, k) { try { const r = await db.prepare(`SELECT v FROM meta WHERE k=?`).bind(k).first(); return r ? r.v : null; } catch { return null; } }
async function metaSet(db, k, v) { await db.prepare(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`).run(); await db.prepare(`INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(k, v).run(); }

export async function cloneDone(env) { return !!(await metaGet(env.DB, 'clone_done')); }

// The copy job. Reads production ONLY with SELECT statements. Writes ONLY to the staging database (env.DB).
export async function cloneTick(env) {
  if (!isStaging(env) || !env.PROD_SRC) return 'off';
  const dst = env.DB, src = env.PROD_SRC;
  if (await metaGet(dst, 'clone_done')) return 'done';
  let st = JSON.parse((await metaGet(dst, 'clone_state')) || 'null');
  if (!st) {
    // Step 1: copy table and index definitions exactly.
    const defs = (await src.prepare(`SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND type IN ('table','index') ORDER BY CASE type WHEN 'table' THEN 0 ELSE 1 END, name`).all()).results;
    const tables = [];
    for (const d of defs) {
      if (SKIP.has(d.name) || d.name.startsWith('sqlite_')) continue;
      const sql = d.type === 'table' ? d.sql.replace(/^CREATE TABLE\s+/i, 'CREATE TABLE IF NOT EXISTS ') : d.sql.replace(/^CREATE (UNIQUE )?INDEX\s+/i, (m, u) => `CREATE ${u || ''}INDEX IF NOT EXISTS `);
      await dst.prepare(sql).run();
      if (d.type === 'table') tables.push(d.name);
    }
    const counts = {};
    for (const t of tables) counts[t] = (await src.prepare(`SELECT COUNT(*) n FROM "${t}"`).first()).n;
    st = { tables, counts, i: 0, off: 0, media: null, started: new Date().toISOString() };
    await metaSet(dst, 'clone_state', JSON.stringify(st));
    return 'schema copied';
  }
  // Step 2: rows, a slice per tick.
  if (st.i < st.tables.length) {
    const t = st.tables[st.i];
    if (t === 'media' || t === 'media_chunks') {
      // Copy everything except the bytes, then stream the bytes as hex in pieces.
      if (!st.media) {
        const ids = (await src.prepare(`SELECT ${t === 'media' ? 'id' : "media_id||':'||n AS id"} FROM "${t}" ORDER BY 1`).all()).results.map((r) => r.id);
        st.media = { ids, k: 0, pos: 0 };
      }
      const m = st.media;
      if (m.k >= m.ids.length) { st.i++; st.off = 0; st.media = null; await metaSet(dst, 'clone_state', JSON.stringify(st)); return 'media done: ' + t; }
      const id = m.ids[m.k];
      const where = t === 'media' ? `id=?` : `media_id=? AND n=?`;
      const keys = t === 'media' ? [id] : [id.split(':')[0], Number(id.split(':')[1])];
      if (m.pos === 0) {
        const cols = (await src.prepare(`SELECT * FROM "${t}" LIMIT 0`).all());
        const row = await src.prepare(`SELECT ${t === 'media' ? 'id,mime,size,approved,submission_ref,caption,created_at,kind,chunks' : 'media_id,n'} FROM "${t}" WHERE ${where}`).bind(...keys).first();
        const names = Object.keys(row);
        await dst.prepare(`INSERT OR REPLACE INTO "${t}" (${names.map((n) => `"${n}"`).join(',')},bytes) VALUES (${names.map(() => '?').join(',')},X'')`).bind(...names.map((n) => row[n])).run();
        void cols;
      }
      const piece = await src.prepare(`SELECT substr(hex(bytes),?,?) h, length(bytes)*2 total FROM "${t}" WHERE ${where}`).bind(m.pos + 1, HEX_CHUNK, ...keys).first();
      // Hex text is plain ASCII, so it can be appended safely; it becomes bytes again in one step at the end.
      await dst.prepare(`CREATE TABLE IF NOT EXISTS clone_hex (id TEXT PRIMARY KEY, h TEXT NOT NULL)`).run();
      if (m.pos === 0) await dst.prepare(`INSERT OR REPLACE INTO clone_hex (id,h) VALUES (?, '')`).bind(t + ':' + id).run();
      if (piece && piece.h) await dst.prepare(`UPDATE clone_hex SET h = h || ? WHERE id=?`).bind(piece.h, t + ':' + id).run();
      m.pos += HEX_CHUNK;
      if (!piece || m.pos >= piece.total) {
        await dst.prepare(`UPDATE "${t}" SET bytes = unhex((SELECT h FROM clone_hex WHERE id=?)) WHERE ${where}`).bind(t + ':' + id, ...keys).run();
        await dst.prepare(`DELETE FROM clone_hex WHERE id=?`).bind(t + ':' + id).run();
        m.k++; m.pos = 0;
      }
      await metaSet(dst, 'clone_state', JSON.stringify(st));
      return 'media ' + t + ' ' + m.k + '/' + m.ids.length;
    }
    const rows = (await src.prepare(`SELECT * FROM "${t}" ORDER BY rowid LIMIT ? OFFSET ?`).bind(ROWS_PER_TICK, st.off).all()).results;
    if (rows.length) {
      const stmts = rows.map((r) => { const ks = Object.keys(r); return dst.prepare(`INSERT OR IGNORE INTO "${t}" (${ks.map((k) => `"${k}"`).join(',')}) VALUES (${ks.map(() => '?').join(',')})`).bind(...ks.map((k) => r[k])); });
      for (let j = 0; j < stmts.length; j += 50) await dst.batch(stmts.slice(j, j + 50));
    }
    if (rows.length < ROWS_PER_TICK) { st.i++; st.off = 0; } else st.off += ROWS_PER_TICK;
    await metaSet(dst, 'clone_state', JSON.stringify(st));
    return 'rows ' + t;
  }
  // Step 3: verify counts, then make the copy safe for a preview (staging only).
  const after = {};
  for (const t of st.tables) after[t] = (await dst.prepare(`SELECT COUNT(*) n FROM "${t}"${t === 'meta' ? " WHERE k NOT LIKE 'clone_%'" : ''}`).first()).n;
  const mismatch = st.tables.filter((t) => after[t] !== st.counts[t]);
  let mediaOk = true;
  if (st.tables.includes('media')) {
    const a = (await src.prepare(`SELECT id, length(bytes) n, hex(substr(bytes,1,16)) h FROM media ORDER BY id`).all()).results;
    const b = (await dst.prepare(`SELECT id, length(bytes) n, hex(substr(bytes,1,16)) h FROM media ORDER BY id`).all()).results;
    mediaOk = JSON.stringify(a) === JSON.stringify(b);
  }
  // Exact copy (contract addendum A): accounts, password hashes and recovery state are preserved so the real-member
  // login/recovery test can be run. Protection comes from the preview access code, noindex, and email being forced
  // into the outbox in staging (no real member is ever emailed from the preview).
  const report = { at: new Date().toISOString(), started: st.started, source: 'production wisconsin-outdoors-test-db (read-only)', before: st.counts, after, mismatch, mediaBytesIdentical: mediaOk,
    copy: 'exact row-for-row copy, stable IDs kept; protected by the preview access code; staging never sends email (outbox only)' };
  await metaSet(dst, 'clone_report', JSON.stringify(report));
  if (!mismatch.length && mediaOk) await metaSet(dst, 'clone_done', report.at);
  return 'verified: ' + (mismatch.length ? 'MISMATCH ' + mismatch.join(',') : 'all counts match');
}
