// Local preview server for browser tests: runs the real site + admin code against an in-memory SQLite database.
// Usage: node tests/serve.mjs [port]   — never touches Cloudflare or any real database.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { makeD1 } from './d1shim.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..'), tmp = path.join(here, '.srv');
fs.rmSync(tmp, { recursive: true, force: true });
for (const d of ['shared', 'site/src', 'admin/src']) { fs.mkdirSync(path.join(tmp, d), { recursive: true }); for (const f of fs.readdirSync(path.join(root, d))) if (/\.(js|json)$/.test(f)) fs.copyFileSync(path.join(root, d, f), path.join(tmp, d, f)); }
fs.writeFileSync(path.join(tmp, 'admin/src/worker.js'), fs.readFileSync(path.join(root, 'admin/src/worker.js'), 'utf8')
  .replace("import ADMIN_HTML from './admin.html';", 'const ADMIN_HTML = ' + JSON.stringify(fs.readFileSync(path.join(root, 'admin/src/admin.html'), 'utf8')) + ';')
  .replace("import V28_ADMIN_HTML from './v28admin.html';", 'const V28_ADMIN_HTML = ' + JSON.stringify(fs.readFileSync(path.join(root, 'admin/src/v28admin.html'), 'utf8')) + ';'));
globalThis.caches = { default: { match: async () => null, put: async () => {} } };
const site = (await import(path.join(tmp, 'site/src/worker.js'))).default;
const PUB = path.join(root, 'site/public');
const TYPES = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml' };
const ASSETS = { fetch: async (r) => { const u = new URL(r.url); const f = path.join(PUB, decodeURIComponent(u.pathname)); if (f.startsWith(PUB) && fs.existsSync(f) && fs.statSync(f).isFile()) return new Response(fs.readFileSync(f), { headers: { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' } }); return new Response('Not found', { status: 404 }); } };
const code = 'local-admin-code';
const env = { DB: makeD1(), ASSETS, SALT: 'local', STAGING: '1', ADMIN_EMAILS: 'owner@example.test', STAGING_ADMIN_HASH: crypto.createHash('sha256').update('wo-sadmin-code:' + code).digest('hex'), PREVIEW_GATE_HASH: crypto.createHash('sha256').update('wo-gate:local-gate').digest('hex') };
// Local tests skip the preview gate by sending its cookie (the gate itself is tested in tests/run.mjs).
const gateCookie = 'wo_preview=' + crypto.createHash('sha256').update('wo-cookie:' + env.PREVIEW_GATE_HASH).digest('hex');
// A few sample map places (local only).
const ctx = { waitUntil: (p) => p, passThroughOnException() {} };
await site.fetch(new Request('http://localhost/api/health', { headers: { cookie: gateCookie } }), env, ctx);
const n = new Date().toISOString();
for (const [id, name, layer, county, lat, lon] of [['pl-1', 'Waukau Boat Launch', 'boat', 'Winnebago', 44.04, -88.79], ['pl-2', 'High Cliff State Park', 'park', 'Calumet', 44.16, -88.29], ['pl-3', 'Wiouwash Trailhead', 'trail', 'Winnebago', 44.18, -88.6], ['pl-4', 'Winneconne Archery Range', 'range', 'Winnebago', 44.11, -88.71], ['pl-5', 'Lake Poygan Access', 'boat', 'Winnebago', 44.15, -88.83]])
  await env.DB.prepare(`INSERT OR IGNORE INTO places (id,name,layer,county,lat,lon,status,source,created_at,updated_at) VALUES (?,?,?,?,?,?,'published','test',?,?)`).bind(id, name, layer, county, lat, lon, n, n).run().catch((e) => console.error('place', e.message));
const port = Number(process.argv[2] || 8788);
http.createServer(async (req, res) => {
  try {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const headers = new Headers(); for (const [k, v] of Object.entries(req.headers)) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    headers.set('cf-connecting-ip', '127.0.0.1'); headers.set('cookie', [headers.get('cookie'), gateCookie].filter(Boolean).join('; '));
    const r = await site.fetch(new Request('http://localhost:' + port + req.url, { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : body }), env, ctx);
    const h = {}; r.headers.forEach((v, k) => { if (k === 'set-cookie') return; h[k] = v; });
    const sc = r.headers.getSetCookie ? r.headers.getSetCookie() : []; if (sc.length) h['set-cookie'] = sc.map((c) => c.replace(/; Secure/i, ''));
    res.writeHead(r.status, h); res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) { console.error(e); res.writeHead(500); res.end('error ' + e.message); }
}).listen(port, () => console.log('Local preview on http://localhost:' + port + ' (admin code: ' + code + ')'));
