// Checks that a request really came through Cloudflare Access and belongs to an allowed admin email.
// Fails closed: if anything is missing or wrong, the answer is "no".

let certCache = { at: 0, keys: null, team: '' };

const b64urlToBytes = (s) => {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const b64urlToJson = (s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

function tokenFrom(req) {
  const h = req.headers.get('cf-access-jwt-assertion');
  if (h) return h;
  const c = req.headers.get('cookie') || '';
  const m = c.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return m ? m[1] : '';
}

async function getKeys(team, fetcher) {
  if (certCache.keys && certCache.team === team && Date.now() - certCache.at < 3600e3) return certCache.keys;
  const res = await fetcher(`${team}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error('certs unavailable');
  const { keys } = await res.json();
  certCache = { at: Date.now(), keys, team };
  return keys;
}

export async function checkAdmin(req, env, fetcher = fetch) {
  const team = (env.ACCESS_TEAM_DOMAIN || '').replace(/\/+$/, '');
  const aud = env.ACCESS_AUD || '';
  const allowed = (env.ADMIN_EMAILS || '').toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(team) || !aud || !allowed.length) {
    return { ok: false, why: 'Admin login is not set up yet (missing Cloudflare Access settings).' };
  }
  const token = tokenFrom(req);
  const parts = token.split('.');
  if (parts.length !== 3) return { ok: false, why: 'Not signed in.' };
  let header, payload;
  try { header = b64urlToJson(parts[0]); payload = b64urlToJson(parts[1]); } catch { return { ok: false, why: 'Bad sign-in token.' }; }
  if (header.alg !== 'RS256') return { ok: false, why: 'Bad sign-in token.' };
  let keys;
  try { keys = await getKeys(team, fetcher); } catch { return { ok: false, why: 'Could not check the sign-in right now.' }; }
  const jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) { certCache.keys = null; return { ok: false, why: 'Sign-in key not recognized.' }; }
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const good = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]),
    new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!good) return { ok: false, why: 'Sign-in token failed the check.' };
  const now = Math.floor(Date.now() / 1000);
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) return { ok: false, why: 'Sign-in is for a different app.' };
  if (!payload.exp || payload.exp < now - 30) return { ok: false, why: 'Sign-in expired. Reload the page.' };
  if (payload.nbf && payload.nbf > now + 30) return { ok: false, why: 'Sign-in not valid yet.' };
  if (payload.iss && payload.iss !== team) return { ok: false, why: 'Sign-in came from the wrong place.' };
  const email = String(payload.email || '').toLowerCase();
  // Melissa's own emails are owners. Anyone else must be on the Staff list (checked by the admin worker).
  if (!allowed.includes(email)) return { ok: false, why: 'This email is not on the admin or staff list.', signedIn: !!email, email };
  return { ok: true, email, role: 'owner' };
}
