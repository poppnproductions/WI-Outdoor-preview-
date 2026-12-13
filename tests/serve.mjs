// Local test server. node tests/serve.mjs <folder> <port> [api]
// Without "api": plain files only (like the drag-and-drop upload). With "api": also runs the public worker + a test database.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeD1 } from './d1shim.mjs';

const [dir, port, mode] = process.argv.slice(2);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
let site = null, env = null;
if (mode === 'api') {
  globalThis.caches = { default: { match: async () => null, put: async () => {} } };
  const here = path.dirname(fileURLToPath(import.meta.url));
  site = (await import(path.join(here, '../site/src/worker.js'))).default;
  env = { DB: makeD1(), SALT: 'x' };
  const core = await import(path.join(here, '../shared/core.js'));
  await core.ensureSchema(env.DB);
  const n = core.nowIso();
  const demo = [['osm-node-1', 'Lakeshore Bait & Tackle', 'Bait & tackle', 'Oshkosh', 'Winnebago', 44.02, -88.54], ['osm-node-2', 'Northwoods Marina', 'Boats & marinas', 'Minocqua', 'Oneida', 45.87, -89.71], ['osm-node-3', 'Driftless Outfitters', 'Outdoor gear', 'Viroqua', 'Vernon', 43.56, -90.89]];
  for (const d of demo) await env.DB.prepare(`INSERT INTO listings (id,name,category,town,county,lat,lon,description,source,license,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?, 'osm','ODbL', 'published',?,?)`).bind(...d, d[2] + ' in ' + d[3] + ', Wisconsin.', n, n).run();
  await env.DB.prepare(`INSERT INTO sponsors (id,name,tier,role_text,status,created_at,updated_at) VALUES ('sp1','Test Sponsor Co','Gold','Supports First Cast','active',?,?)`).bind(n, n).run();
}
http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost');
  if (site && (u.pathname.startsWith('/api/') || u.pathname.startsWith('/media/'))) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const body = chunks.length ? Buffer.concat(chunks) : undefined;
    const r = await site.fetch(new Request('http://' + req.headers.host + req.url, { method: req.method, headers: req.headers, body: req.method === 'GET' ? undefined : body }), { ...env, ASSETS: null }, { waitUntil() {} });
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
  }
  let p = path.join(dir, decodeURIComponent(u.pathname));
  if (!fs.existsSync(p) || fs.statSync(p).isDirectory()) p = path.join(dir, 'index.html');   // like Cloudflare's single-page fallback
  res.writeHead(200, { 'content-type': types[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
}).listen(+port, () => console.log('serving', dir, port, mode || 'static'));
