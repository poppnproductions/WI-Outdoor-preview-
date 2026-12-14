// V28 STAGING ONLY: the admin opens at /admin inside the protected preview, so Melissa can test it with the preview copy.
// Production keeps its separate admin address protected by Cloudflare Access (unchanged).
// Sign-in here is a second, private owner code (only its hash is stored). Every admin page and call checks it.
import adminWorker from '../../admin/src/worker.js';
import { stagingSecret } from './staging.js';

const enc = new TextEncoder();
const sha = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const cookieOf = (req, k) => { const m = (req.headers.get('cookie') || '').match(new RegExp('(?:^|;\\s*)' + k + '=([^;]+)')); return m ? m[1] : ''; };
globalThis.__WO_STAGING_WHO = globalThis.__WO_STAGING_WHO || new WeakMap();

export async function isStagingOwner(req, env) {
  const h = env.STAGING === '1' ? await stagingSecret(env, 'staging_admin_hash') : '';
  if (!/^[a-f0-9]{64}$/.test(h)) return false;
  return cookieOf(req, 'wo_sadmin') === await sha('wo-sadmin:' + h);
}
const page = (msg = '') => new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Preview admin sign-in</title>
<body style="font:17px system-ui;margin:0;padding:40px 16px;background:#f6f3ec;color:#1d2a22"><main style="max-width:420px;margin:auto;background:#fff;border-radius:14px;padding:24px;box-shadow:0 2px 10px #0002">
<h1 style="font-size:22px;margin-top:0">Wisconsin Outdoors admin (preview)</h1><p>Type the private admin code for the preview.</p>${msg ? `<p style="color:#a11">${msg}</p>` : ''}
<form method="post" action="/admin/__login"><label>Admin code<br><input name="code" type="password" autocomplete="current-password" style="width:100%;font-size:18px;padding:10px;margin:6px 0 14px;box-sizing:border-box" required></label>
<button style="font-size:17px;padding:10px 18px;background:#1f4a35;color:#fff;border:0;border-radius:10px">Open admin</button></form></main></body>`,
  { status: msg ? 401 : 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });

export async function adminMount(req, env, ctx, url) {
  if (env.STAGING !== '1') return Response.redirect(url.origin + '/', 302);
  if (url.pathname === '/admin/__login' && req.method === 'POST') {
    const f = await req.formData().catch(() => null), code = String((f && f.get('code')) || '').trim();
    const h = await stagingSecret(env, 'staging_admin_hash');
    if (!code || !/^[a-f0-9]{64}$/.test(h) || await sha('wo-sadmin-code:' + code) !== h) { await new Promise((r) => setTimeout(r, 600)); return page('That code is not right.'); }
    return new Response(null, { status: 303, headers: { location: '/admin/', 'set-cookie': `wo_sadmin=${await sha('wo-sadmin:' + h)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=43200` } });
  }
  if (url.pathname === '/admin/__logout') return new Response(null, { status: 303, headers: { location: '/', 'set-cookie': 'wo_sadmin=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict' } });
  if (!(await isStagingOwner(req, env))) return url.pathname.startsWith('/admin/api/') ? new Response('{"ok":false,"error":"Please sign in to the admin again."}', { status: 401, headers: { 'content-type': 'application/json' } }) : page();
  const u = new URL(req.url); u.pathname = u.pathname.replace(/^\/admin/, '') || '/';
  const inner = new Request(u.toString(), req);
  globalThis.__WO_STAGING_WHO.set(inner, { ok: true, email: (env.ADMIN_EMAILS || 'owner').split(/[\s,]+/)[0], role: 'owner' });
  const res = await adminWorker.fetch(inner, env, ctx);
  const type = res.headers.get('content-type') || '';
  if (!type.includes('text/html')) return res;
  // The admin pages call /api/... and /media/...; inside the preview they live under /admin.
  let html = await res.text();
  html = html.replace(/fetch\(path,/g, "fetch((String(path)[0]==='/'?'/admin':'')+path,").replace(/fetch\("\/api\//g, 'fetch("/admin/api/').replace(/"\/media\//g, '"/admin/media/').replace(/'\/media\//g, "'/admin/media/");
  const h = new Headers(res.headers); h.delete('content-length');
  return new Response(html, { status: res.status, headers: h });
}
globalThis.__WO_IS_ADMIN = (req, env) => isStagingOwner(req, env);
