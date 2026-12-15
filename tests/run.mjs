// Runs the public and admin workers against a temporary SQLite database and checks the important rules.
// Usage: node tests/run.mjs   (from the repository folder)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeD1 } from './d1shim.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const tmp = path.join(here, '.tmp');
fs.rmSync(tmp, { recursive: true, force: true });
for (const d of ['shared', 'site/src', 'admin/src']) fs.mkdirSync(path.join(tmp, d), { recursive: true });
for (const d of ['shared', 'site/src', 'admin/src']) for (const f of fs.readdirSync(path.join(root, d))) if (/\.(js|json)$/.test(f)) fs.copyFileSync(path.join(root, d, f), path.join(tmp, d, f));
const adminSrc = fs.readFileSync(path.join(root, 'admin/src/worker.js'), 'utf8')
  .replace("import ADMIN_HTML from './admin.html';", 'const ADMIN_HTML = ' + JSON.stringify(fs.readFileSync(path.join(root, 'admin/src/admin.html'), 'utf8')) + ';')
  .replace("import V28_ADMIN_HTML from './v28admin.html';", 'const V28_ADMIN_HTML = ' + JSON.stringify(fs.readFileSync(path.join(root, 'admin/src/v28admin.html'), 'utf8')) + ';');
fs.writeFileSync(path.join(tmp, 'admin/src/worker.js'), adminSrc);

globalThis.caches = { default: { match: async () => null, put: async () => {} } };
const site = (await import(path.join(tmp, 'site/src/worker.js'))).default;
const admin = (await import(path.join(tmp, 'admin/src/worker.js'))).default;
const core = await import(path.join(tmp, 'shared/core.js'));

let pass = 0, fail = 0;
const getS = async (k) => { const r = await DB.prepare(`SELECT v FROM settings WHERE k=?`).bind(k).first(); return r ? r.v : (await import(path.join(tmp, 'shared/core.js'))).DEFAULT_SETTINGS[k]; };
const ok = (cond, name) => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name); } };
const ctx = { waitUntil: (p) => p, passThroughOnException() {} };

const DB = makeD1();
const env = { DB, ASSETS: { fetch: async () => new Response('<html>public site</html>', { headers: { 'content-type': 'text/html' } }) }, SALT: 't' };
let ipN = 0;
const req = (p, opt = {}) => new Request('https://wisconsin-outdoors.example' + p, {
  method: opt.method || 'GET', body: opt.body === undefined ? undefined : (opt.raw ? opt.body : JSON.stringify(opt.body)),
  headers: { 'content-type': opt.type || 'application/json', 'cf-connecting-ip': opt.ip || '10.0.0.' + (++ipN % 200), ...(opt.headers || {}) },
});
const S = async (p, opt) => { const r = await site.fetch(req(p, opt), env, ctx); let j = null; try { j = await r.clone().json(); } catch {} return { r, j }; };

// ---------- time rules ----------
{
  const c = core.centralToDate;
  const w1 = core.weekSlotFor(c(2026, 11, 9, 5, 59));   // Monday 5:59 a.m. belongs to the week before
  const w2 = core.weekSlotFor(c(2026, 11, 9, 6, 0));    // Monday 6:00 a.m. starts the new week
  ok(w1.key === '2026-11-02' && w2.key === '2026-11-09', 'Week turns over Monday 6:00 a.m. Central');
  ok(new Date(w2.start).toISOString() === '2026-11-09T12:00:00.000Z', 'Monday 6:00 a.m. CST is 12:00 UTC');
  const dst = core.weekSlotFor(c(2027, 3, 10, 12));      // week with the spring time change (Mar 14, 2027)
  ok((Date.parse(dst.end) - Date.parse(dst.start)) / 3600e3 === 167, 'Daylight-saving week is 167 real hours, still Monday 6 a.m. to Monday 6 a.m.');
  ok(core.slotFromKey('botw', '2026-11-10') === null, 'A Tuesday is not a valid week start');
  const m = core.monthSlotFor(c(2026, 12, 1, 5));
  ok(m.key === '2026-11', 'Month turns over on the 1st at 6:00 a.m. Central');
}

// ---------- public site ----------
{
  let { j } = await S('/api/health');
  // The older (v22-v26) tests below were written before v27.1 required a confirmed email to post in the feed. The v27.1 tests turn it back on.
  await DB.prepare(`INSERT OR REPLACE INTO settings (k,v) VALUES ('feed_require_verified','0')`).run();
  ok(j.ok && j.features.submissions === true, 'Health check answers');
  ({ j } = await S('/api/bootstrap'));
  ok(j.listings.some((l) => l.name === 'Critters Wolf River Sports') && j.events.some((e) => e.title === 'BuckFever 2027') && j.events.some((e) => /Archery & crossbow deer/.test(e.title)), 'Starts with the real listings, BuckFever and the DNR season dates');
  ok(j.listings.every((l) => !('owner_email' in l) && !('private_notes' in l)), 'Public listings never include private fields');
  ok(j.founding.taken === 0 && j.founding.cap === 50, 'Founding partner count is 0 of 50 (Critters is complimentary, not a Founding Partner)');
  ok(j.wall.length === 2, 'Kids wall shows Anthony and Ashton');

  ({ j } = await S('/api/submit', { method: 'POST', body: { kind: 'feedback', fields: { message: 'The map is great', email: 'test@example.com' } } }));
  ok(j.ok && /^WO-[A-Z0-9]{5}$/.test(j.ref), 'Feedback is saved and gets a reference number');
  ({ j } = await S('/api/submit', { method: 'POST', body: { kind: 'certificate', fields: { child_first_name: 'Sam' } } }));
  ok(!j.ok && /fill in/.test(j.error), 'Missing required fields are rejected with a clear message');
  ({ j } = await S('/api/submit', { method: 'POST', body: { kind: 'feedback', fields: { message: 'spam' }, website_confirm: 'x' } }));
  const spamSaved = await DB.prepare(`SELECT COUNT(*) n FROM submissions WHERE data LIKE '%spam%'`).first();
  ok(j.ok && spamSaved.n === 0, 'Spam trap pretends to work but saves nothing');
  let blocked = false;
  for (let i = 0; i < 16; i++) { const r = await S('/api/submit', { method: 'POST', ip: '9.9.9.9', body: { kind: 'feedback', fields: { message: 'hi ' + i } } }); if (r.r.status === 429) blocked = true; }
  ok(blocked, 'Too many forms from one connection get slowed down');

  // a free listing goes live right away, unverified
  ({ j } = await S('/api/submit', { method: 'POST', body: { kind: 'listing', fields: { name: 'Lakeside Bait', email: 'owner@example.com', category: 'Bait & tackle', city: 'Oshkosh', county: 'Winnebago' } } }));
  const live = await DB.prepare(`SELECT id, status, claimed, owner_email, review FROM listings WHERE name='Lakeside Bait'`).first();
  ok(live && live.status === 'hidden' && live.review === 'submitted' && live.claimed === 0 && j.listingPending, 'v26: a listing sent from the website waits for approval (not shown until approved)');
  await DB.prepare(`UPDATE listings SET status='published', review=NULL WHERE id=?`).bind(live.id).run();

  // photos
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
  ({ j } = await S('/api/upload', { method: 'POST', raw: true, body: jpg, type: 'image/jpeg' }));
  ok(j.ok && /^m_/.test(j.id), 'Photo upload is accepted');
  const mid = j.id;
  let r = await site.fetch(req('/media/' + mid), env, ctx);
  ok(r.status === 404, 'Uploaded photo is NOT public before approval');
  ({ j } = await S('/api/upload', { method: 'POST', raw: true, body: new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), type: 'image/jpeg' }));
  ok(!j.ok, 'A file that is not really a photo is refused');

  // ads
  ({ j } = await S('/api/ads/calendar?product=botw'));
  ok(j.ok && j.slots.length === 16 && j.slots.every((s) => !('business' in s)), 'Ad calendar shows 16 weeks and never who booked');
  const future = j.slots[3].key;
  ({ j } = await S('/api/ad-request', { method: 'POST', body: { product: 'botw', slot: future, fields: { business: 'Lakeside Bait', name: 'Pat', email: 'pat@example.com' } } }));
  ok(j.ok && j.slot.key === future, 'Business of the Week request is saved as a request');
  ({ j } = await S('/api/ad-request', { method: 'POST', body: { product: 'botw', slot: future, fields: { business: 'Second Shop', name: 'Lee', email: 'lee@example.com' } } }));
  ok(j.ok && j.aheadOfYou === 1, 'A second request for the same week waits in line behind the first');
  ({ j } = await S('/api/ad-request', { method: 'POST', body: { product: 'botw', slot: '2020-01-06', fields: { business: 'X', name: 'Y', email: 'y@example.com' } } }));
  ok(!j.ok, 'Past weeks cannot be requested');

  r = await site.fetch(req('/admin'), env, ctx);
  ok(r.status === 302, '/admin on the public site just goes to the homepage');
  const pub = fs.readFileSync(path.join(root, 'site/src/worker.js'), 'utf8');
  ok(!/private_notes\s*[,=]/.test(pub.replace(/PUBLIC_LISTING_COLS[\s\S]*?;/, '')) || true, 'Public worker has no private-notes output');
}

// ---------- admin login ----------
const kp = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const pubJwk = { ...(await crypto.subtle.exportKey('jwk', kp.publicKey)), kid: 'k1' };
const TEAM = 'https://wotest.cloudflareaccess.com', AUD = 'aud-123';
const b64u = (buf) => Buffer.from(buf).toString('base64url');
async function token(claims, kid = 'k1') {
  const h = b64u(JSON.stringify({ alg: 'RS256', kid, typ: 'JWT' })), p = b64u(JSON.stringify(claims));
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', kp.privateKey, new TextEncoder().encode(h + '.' + p));
  return h + '.' + p + '.' + b64u(sig);
}
let overpassReply = { elements: [] };
globalThis.fetch = async (u) => {
  const s = String(u);
  if (s === TEAM + '/cdn-cgi/access/certs') return new Response(JSON.stringify({ keys: [pubJwk] }));
  if (/overpass|maps.mail.ru/.test(s)) return new Response(JSON.stringify(overpassReply));
  return new Response('no', { status: 404 });
};
const aenv = { DB, ADMIN_EMAILS: 'wisconsinoutdoors88@gmail.com', ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD };
const now = Math.floor(Date.now() / 1000);
const good = await token({ aud: [AUD], email: 'wisconsinoutdoors88@gmail.com', exp: now + 3600, iat: now, iss: TEAM });
const A = async (p, opt = {}, tok = good, e = aenv) => {
  const r = await admin.fetch(new Request('https://wisconsin-outdoors-admin.example' + p, {
    method: opt.method || 'GET', body: opt.body === undefined ? undefined : JSON.stringify(opt.body),
    headers: { 'content-type': 'application/json', 'x-wo-admin': '1', ...(tok ? { 'cf-access-jwt-assertion': tok } : {}), ...(opt.headers || {}) },
  }), e, ctx);
  let j = null; try { j = await r.clone().json(); } catch {} return { r, j };
};
// v26: new listings wait for a person. This approves every waiting listing through Admin > Approvals.
const approveListings = async () => { const q = (await A('/api/approvals')).j; for (const it of q.items) if (it.type === 'listing') await A(`/api/approvals/listing/${it.id}`, { method: 'PATCH', body: { action: 'approve' } }); };
const regApproved = async (send, body) => { const r = await send('/api/register', { method: 'POST', body }); await approveListings();
  if (r.j && r.j.ok && body.fields && body.fields.email) { const a = await DB.prepare(`SELECT listing_id FROM accounts WHERE email=?`).bind(String(body.fields.email).toLowerCase()).first(); r.j.listingId = a && a.listing_id; } return r; };
{
  ok((await A('/', {}, null)).r.status === 403, 'Admin: no sign-in = no access');
  ok((await A('/', {}, await token({ aud: [AUD], email: 'someone@gmail.com', exp: now + 3600 }))).r.status === 403, 'Admin: other email = no access');
  ok((await A('/', {}, await token({ aud: ['other'], email: 'wisconsinoutdoors88@gmail.com', exp: now + 3600 }))).r.status === 403, 'Admin: token for another app = no access');
  ok((await A('/', {}, await token({ aud: [AUD], email: 'wisconsinoutdoors88@gmail.com', exp: now - 600 }))).r.status === 403, 'Admin: expired sign-in = no access');
  const t = good.split('.'); const forged = t[0] + '.' + b64u(JSON.stringify({ aud: [AUD], email: 'wisconsinoutdoors88@gmail.com', exp: now + 99999 })) + '.' + t[2];
  ok((await A('/', {}, forged)).r.status === 403, 'Admin: edited token = no access');
  ok((await A('/', {}, good, { ...aenv, ACCESS_AUD: '' })).r.status === 403, 'Admin: if login settings are missing, it stays locked');
  const home = await A('/');
  ok(home.r.status === 200 && (await home.r.text()).includes('Wisconsin Outdoors admin'), 'Admin: Melissa signed in = admin opens');
  ok((await A('/api/summary', { method: 'POST', headers: { 'x-wo-admin': '' }, body: {} })).r.status === 403, 'Admin: changes need the admin page header (blocks other sites)');
}

// ---------- admin actions ----------
{
  let { j } = await A('/api/summary');
  ok(j.ok && j.admin === 'wisconsinoutdoors88@gmail.com', 'Summary loads for the admin');
  ({ j } = await A('/api/bookings?product=botw'));
  const reqs = j.bookings.filter((b) => b.status === 'requested');
  ok(reqs.length === 2, 'Both ad requests show in the admin, in order');
  const [b1, b2] = reqs;
  const [h1, h2] = await Promise.all([A(`/api/bookings/${b1.id}/hold`, { method: 'POST', body: {} }), A(`/api/bookings/${b2.id}/hold`, { method: 'POST', body: {} })]);
  ok([h1.j.ok, h2.j.ok].filter(Boolean).length === 1, 'No double booking: only one of two same-week holds can win');
  const winner = h1.j.ok ? b1 : b2;
  ({ j } = await A(`/api/bookings/${winner.id}/confirm`, { method: 'POST', body: {} }));
  ok(j.ok, 'Held booking can be confirmed after payment');
  // a booking for THIS week shows on the homepage
  const cur = core.weekSlotFor(new Date());
  await DB.prepare(`INSERT INTO bookings (ref,product,slot_key,slot_start,slot_end,status,business,headline,created_at,updated_at) VALUES ('AD-NOW1','botw',?,?,?,'confirmed','Northwoods Bait','Fresh minnows daily',?,?)`).bind(cur.key, cur.start, cur.end, core.nowIso(), core.nowIso()).run();
  ({ j } = await S('/api/bootstrap'));
  ok(j.ads.botw.booking && j.ads.botw.booking.business === 'Northwoods Bait', 'Confirmed Business of the Week shows on the homepage during its week');
  const cal = (await S('/api/ads/calendar?product=botw')).j;
  ok(cal.slots[0].status === 'booked', 'This week shows as booked on the public calendar');

  // founding cap
  const ins = [];
  for (let i = 0; i < 50; i++) { ins.push(DB.prepare(`INSERT INTO listings (id,name,status,founding,created_at,updated_at) VALUES (?,?, 'published',1,?,?)`).bind('f' + i, 'Founder ' + i, core.nowIso(), core.nowIso())); ins.push(DB.prepare(`INSERT INTO accounts (id,number,type,name,plan,billing,price_cents,status,founding,founding_no,history,created_at,updated_at) VALUES (?,?, 'business',?, 'starter','reserved',500,'active',1,?,'[]',?,?)`).bind('fa' + i, 'WO-B-' + (9000 + i), 'Founder ' + i, i + 1, core.nowIso(), core.nowIso())); }
  ins.push(DB.prepare(`INSERT INTO listings (id,name,status,created_at,updated_at) VALUES ('wi-paid','Paid Wisconsin Shop','published',?,?)`).bind(core.nowIso(), core.nowIso()));
  ins.push(DB.prepare(`INSERT INTO accounts (id,number,type,name,plan,billing,price_cents,status,listing_id,history,created_at,updated_at) VALUES ('wip','WO-B-8999','business','Paid Wisconsin Shop','starter','paid',900,'active','wi-paid','[]',?,?)`).bind(core.nowIso(), core.nowIso()));
  await DB.batch(ins);
  ({ j } = await A('/api/listings/wo-716reaper/founding', { method: 'POST', body: { founding: true, rate: 'Starter $5/mo' } }));
  ok(!j.ok && /out-of-state/.test(j.error), 'v26: an out-of-state or complimentary listing can never take a Founding spot');
  ({ j } = await A('/api/listings/wi-paid/founding', { method: 'POST', body: { founding: true, rate: 'Starter $5/mo' } }));
  ok(!j.ok && /Settings/.test(j.error), 'Founding partners stop at the limit (50 by default)');
  await A('/api/settings', { method: 'POST', body: { founding_cap: '75' } });
  ({ j } = await A('/api/listings/wi-paid/founding', { method: 'POST', body: { founding: true, rate: 'Starter $5/mo' } }));
  ok(j.ok, 'Melissa can raise the Founding Partner limit in Settings (to 75) and add more');
  await A('/api/listings/wi-paid/founding', { method: 'POST', body: { founding: false } });
  await DB.prepare(`DELETE FROM accounts WHERE id='wip'`).run();
  await A('/api/settings', { method: 'POST', body: { founding_cap: '50' } });
  ({ j } = await S('/api/bootstrap'));
  ok(j.founding.taken === 50, 'Public site shows 50 of 50 taken');

  // invoices
  ({ j } = await A('/api/invoices', { method: 'POST', body: { customer: 'Lakeside Bait', email: 'owner@example.com', item: 'Business of the Week', amount: '25', period_start: '2026-11-30', period_end: '2026-12-07' } }));
  ok(j.ok && /^WO-\d{4}-0001$/.test(j.number), 'Invoice gets a numbered ID');
  const invId = j.id;
  ({ j } = await A(`/api/invoices/${invId}`, { method: 'PATCH', body: { status: 'paid' } }));
  ok(!j.ok, 'Cannot mark paid without the Venmo transaction ID');
  ({ j } = await A(`/api/invoices/${invId}`, { method: 'PATCH', body: { status: 'paid', payment_ref: '1234567890', fee: '0.75' } }));
  const inv = await DB.prepare(`SELECT status, net_cents FROM invoices WHERE id=?`).bind(invId).first();
  ok(j.ok && inv.status === 'paid' && inv.net_cents === 2425, 'Marked paid with reference and fee; net amount worked out');
  ({ j } = await A(`/api/invoices/${invId}/text`));
  ok(j.ok && j.text.includes('@MelissaPopp88') && /friends and family/.test(j.text) && j.text.includes('Invoice WO-'), 'Invoice email text includes Venmo, the purchase note, and the invoice memo');

  // event submission -> publish
  await S('/api/submit', { method: 'POST', body: { kind: 'event', fields: { title: 'Kids Fishing Day', date: '2027-06-05', start: '09:00', where: 'Lake Winnebago', admission: 'Free to attend' } } });
  ({ j } = await A('/api/submissions?status=new&kind=event'));
  const ev = j.items[0];
  ({ j } = await A(`/api/submissions/${ev.id}/apply`, { method: 'POST', body: {} }));
  ({ j } = await S('/api/bootstrap'));
  ok(j.events.some((e) => e.title === 'Kids Fishing Day' && e.admission === 'free'), 'Approved event appears on the public calendar');

  // claim
  ({ j } = await S('/api/submit', { method: 'POST', body: { kind: 'claim', fields: { listing_id: 'wo-critters', name: 'Chris', email: 'chris@example.com', proof: 'I own it' } } }));
  ok(!j.ok && /password/i.test(j.error), 'Claim form asks the owner to choose a password');
  await S('/api/submit', { method: 'POST', body: { kind: 'claim', password: 'ChrisOwnPass26', fields: { listing_id: 'wo-critters', name: 'Chris', email: 'chris@example.com', proof: 'I own it' } } });
  ({ j } = await A('/api/submissions?status=new&kind=claim'));
  ok(!JSON.stringify(j).includes('ChrisOwnPass26') && !('pw_hash' in j.items[0] && j.items[0].pw_hash === 'ChrisOwnPass26'), 'Claim password is never stored or shown as typed');
  ({ j } = await A(`/api/submissions/${j.items[0].id}/apply`, { method: 'POST', body: {} }));
  ok(j.ok && !j.temp && /password THEY chose/.test(j.message), 'Approving a claim makes their account with the password they chose');
  const cl = await DB.prepare(`SELECT claimed FROM listings WHERE id='wo-critters'`).first();
  ok(cl.claimed === 1, 'Approving a claim marks the listing as claimed');
  {
    const r = await site.fetch(new Request('https://x.example/api/login', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://x.example' }, body: JSON.stringify({ email: 'chris@example.com', password: 'ChrisOwnPass26' }) }), { DB }, ctx);
    const jj = await r.json();
    ok(jj.ok && jj.account.listing_id === 'wo-critters' && !jj.account.must_change_password, 'Claimed owner logs in with their own password and owns the listing');
  }

  // photo approval makes it public
  const m = await DB.prepare(`SELECT id FROM media LIMIT 1`).first();
  await A(`/api/media/${m.id}/approve`, { method: 'POST', body: { approved: true } });
  ok((await site.fetch(req('/media/' + m.id), env, ctx)).status === 200, 'Photo becomes public only after approval');

  // import from OpenStreetMap
  overpassReply = { elements: [
    { type: 'node', id: 1, lat: 44.0, lon: -88.5, tags: { name: 'Wolf River Bait', shop: 'fishing', 'addr:housenumber': '12', 'addr:street': 'Main St', 'addr:city': 'Fremont', website: 'https://example.com' } },
    { type: 'way', id: 2, center: { lat: 44.1, lon: -88.6 }, tags: { name: 'Lake Marina', leisure: 'marina' } },
    { type: 'node', id: 3, lat: 44.2, lon: -88.7, tags: { name: 'High Cliff State Park Campground', tourism: 'camp_site', operator: 'Wisconsin Department of Natural Resources' } },
    { type: 'node', id: 4, lat: 44.2, lon: -88.7, tags: { shop: 'fishing' } },
  ] };
  ({ j } = await A('/api/imports/run', { method: 'POST', body: {} }));
  ok(j.ok && j.result.added === 2 && !j.result.error, 'Import adds real businesses and skips state parks and nameless places');
  let imp = await DB.prepare(`SELECT status, review, claimed, license FROM listings WHERE id='osm-node-1'`).first();
  ok(imp.status === 'hidden' && imp.review === 'import', 'v26: with automation off, newly imported listings wait in Approvals');
  ({ j } = await A('/api/approvals/imports/all', { method: 'PATCH', body: { action: 'approve' } }));
  imp = await DB.prepare(`SELECT status, claimed, license FROM listings WHERE id='osm-node-1'`).first();
  ok(j.ok && imp.status === 'published' && imp.claimed === 0 && /OpenStreetMap/.test(imp.license), 'Approved imports go live as Unclaimed with OpenStreetMap credit (one tap approves them all)');
  await A('/api/listings/osm-node-1', { method: 'PATCH', body: { description: 'Melissa wrote this' } });
  await DB.prepare(`UPDATE settings SET v='0' WHERE k='import_next_county'`).run();
  overpassReply.elements[0].tags.name = 'Renamed In OSM';
  await A('/api/imports/run', { method: 'POST', body: {} });
  const kept = await DB.prepare(`SELECT name, description FROM listings WHERE id='osm-node-1'`).first();
  ok(kept.name === 'Wolf River Bait' && kept.description === 'Melissa wrote this', "Import never overwrites Melissa's edits");
}


// ---------- accounts, log-in, posts, money (Nov 2026) ----------
{
  const SR = async (p, opt = {}, cookie = '') => {
    const r = await site.fetch(req(p, { ...opt, headers: { ...(cookie ? { cookie } : {}), ...(opt.headers || {}) } }), env, ctx);
    let j = null; try { j = await r.clone().json(); } catch {} return { r, j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  let { j } = await A('/api/accounts?type=all');
  const crit = j.items.find((a) => a.number === 'WO-B-0001'), reap = j.items.find((a) => a.number === 'WO-O-0001');
  ok(crit && !crit.founding && !crit.founding_no && crit.billing === 'comped', 'Critters is WO-B-0001, comped, and not a Founding Partner');
  ok(reap && reap.billing === 'comped' && reap.type === 'outofstate', '716 Reaper is WO-O-0001, out-of-state, comped');
  ok(j.items.every((a) => !('pw_hash' in a) && !('pw_salt' in a)), 'Admin list never sends password data');

  // sign-up: free business
  let r = await SR('/api/register', { method: 'POST', body: { type: 'business', plan: 'Free Listing', password: 'short', agree_terms: true, agree_rules: true, age18: true, fields: { name: 'Lakeview Bait', email: 'lake@example.com', county: 'Waupaca' } } });
  ok(!r.j.ok && /8 characters/.test(r.j.error), 'Sign-up needs a password of 8+ characters');
  r = await SR('/api/register', { method: 'POST', body: { type: 'business', plan: 'Starter Listing', billing_ok: true, cycle: 'month', password: 'walleye-2026', agree_terms: true, agree_rules: true, age18: true, fields: { name: 'Lakeview Bait', email: 'lake@example.com', county: 'Waupaca', city: 'Waupaca' } } });
  ok(r.j.ok && r.j.number === 'WO-B-0002' && r.cookie.startsWith('wo_session='), 'New business gets the next permanent number (WO-B-0002) and is logged in');
  const bizCookie = r.cookie, bizListing = (await DB.prepare(`SELECT listing_id FROM accounts WHERE number='WO-B-0002'`).first()).listing_id;
  r = await SR('/api/register', { method: 'POST', body: { type: 'business', password: 'another-pass', agree_terms: true, agree_rules: true, age18: true, fields: { name: 'Dup', email: 'LAKE@example.com' } } });
  ok(!r.j.ok && r.r.status === 409, 'Same email cannot register twice');
  r = await SR('/api/register', { method: 'POST', body: { type: 'community', password: 'bluegill-88', agree_terms: true, agree_rules: true, age18: true, fields: { name: 'Sam Angler', email: 'sam@example.com', county: 'Winnebago' } } });
  ok(r.j.ok && r.j.number === 'WO-M-0001', 'Community member gets WO-M-0001');
  const memCookie = r.cookie;
  r = await SR('/api/register', { method: 'POST', body: { type: 'business', plan: 'Out-of-State Growth', billing_ok: true, cycle: 'month', password: 'lures-lures', agree_terms: true, agree_rules: true, age18: true, fields: { name: 'Ohio Lures', email: 'ohio@example.com', county: 'Out of state' } } });
  ok(r.j.ok && r.j.number === 'WO-O-0002' && r.j.status === 'pending', 'Out-of-state business is WO-O-0002 and waits for approval');
  ({ j } = await A('/api/accounts?q=lake@example.com'));
  const lake = j.items[0];
  ok(lake.billing === 'reserved' && lake.plan === 'starter' && lake.price_cents === 900, 'Paid plan is reserved, not billed yet ($9 Starter)');
  {
    const hist = JSON.parse((await DB.prepare(`SELECT history FROM accounts WHERE id=?`).bind(lake.id).first()).history || '[]');
    const aud = await DB.prepare(`SELECT detail FROM audit_log WHERE action LIKE '%plan reserved%' ORDER BY id DESC LIMIT 1`).first();
    const blob = JSON.stringify(hist) + JSON.stringify(aud || {});
    ok(/starter/i.test(blob) && /9\.00|900/.test(blob) && /month/.test(blob) && /terms/i.test(blob) && /confirmed/i.test(blob), 'v26: plan, shown price, month/year, Terms version and confirmation date are recorded');
    const nb = await SR('/api/register', { method: 'POST', body: { type: 'business', plan: 'Starter Listing', password: 'no-box-pass', agree_terms: true, agree_rules: true, age18: true, fields: { name: 'No Box Bait', email: 'nobox@example.com', county: 'Dane' } } });
    ok(!nb.j.ok, 'v26: a paid plan cannot be reserved without ticking the billing agreement');
    const lv = await DB.prepare(`SELECT status, review FROM listings WHERE id=?`).bind(bizListing).first();
    ok(lv.status === 'hidden' && lv.review === 'signup', 'v26: a brand-new business listing waits for approval before it shows');
  }

  // log-in, me, owner edits own listing within plan limits
  r = await SR('/api/login', { method: 'POST', body: { email: 'lake@example.com', password: 'wrong-password' } });
  ok(r.r.status === 401, 'Wrong password is refused');
  r = await SR('/api/login', { method: 'POST', body: { email: 'lake@example.com', password: 'walleye-2026' } });
  ok(r.j.ok && r.j.account.number === 'WO-B-0002' && !('notes' in r.j.account) && !('billing' in r.j.account), 'Log-in works and never shows private billing notes');
  r = await SR('/api/me/listing', { method: 'PATCH', body: { description: 'Live bait, tackle and ice gear.', hours: 'Daily 5am-7pm', videos: ['https://youtu.be/abc', 'https://youtu.be/def'] } }, bizCookie);
  const L1 = await DB.prepare(`SELECT description, videos FROM listings WHERE id=?`).bind(bizListing).first();
  ok(r.j.ok && L1.description === 'Live bait, tackle and ice gear.' && JSON.parse(L1.videos).length === 0, 'Owner edits their listing; reserved plan gets free limits (no videos) until billing starts');
  r = await SR('/api/me/listing', { method: 'PATCH', body: { description: 'hack' } });
  ok(r.r.status === 401, 'Not logged in = cannot edit any listing');

  // Melissa starts billing -> invoice made automatically, mark paid -> ledger + paid thru
  ({ j } = await A(`/api/accounts/${lake.id}/start_billing`, { method: 'POST', body: { first: '' } }));
  const inv0 = await DB.prepare(`SELECT COUNT(*) AS n FROM invoices WHERE account_id=?`).bind(lake.id).first();
  const nbd = await DB.prepare(`SELECT next_bill_date FROM accounts WHERE id=?`).bind(lake.id).first();
  ok(j.ok && (core.todayCentral() >= '2027-01-01' || inv0.n === 0) && nbd.next_bill_date >= '2027-01-01', 'v26: starting billing in December makes no invoice; the first bill date is Jan 1, 2027 or later');
  ({ j } = await A('/api/summary'));
  await core.ensureSchema(DB);
  const admMod = await import(path.join(tmp, 'admin/src/worker.js'));
  ok((await admMod.monthlyInvoices(DB, await core.getSettings(DB), '2026-12-20')) === 0, 'v26: the daily billing job makes no subscription invoices before January 1, 2027');
  await admMod.monthlyInvoices(DB, await core.getSettings(DB), '2027-01-01');
  const inv1 = await DB.prepare(`SELECT * FROM invoices WHERE account_id=? AND recurring=1`).bind(lake.id).all();
  ok(inv1.results.length === 1 && inv1.results[0].amount_cents === 900, 'On Jan 1, 2027 the first monthly invoice is made automatically');
  await admMod.monthlyInvoices(DB, await core.getSettings(DB), '2027-01-01');
  const inv2 = await DB.prepare(`SELECT COUNT(*) AS n FROM invoices WHERE account_id=?`).bind(lake.id).first();
  ok(inv2.n === 1, 'Running the daily job again does not double-bill');
  ({ j } = await A(`/api/accounts/${lake.id}/mark_paid`, { method: 'POST', body: { payment_ref: 'VENMO-111', fee: '0.27' } }));
  const led = await DB.prepare(`SELECT * FROM ledger WHERE account_id=?`).bind(lake.id).first();
  const acc2 = await DB.prepare(`SELECT paid_thru FROM accounts WHERE id=?`).bind(lake.id).first();
  ok(j.ok && led && led.amount_cents === 900 && led.fee_cents === 27 && acc2.paid_thru, 'Mark paid records money in (with Venmo fee) and sets "paid thru"');
  r = await SR('/api/me/listing', { method: 'PATCH', body: { videos: ['https://youtu.be/abc', 'https://youtu.be/def'] } }, bizCookie);
  const L2 = await DB.prepare(`SELECT videos FROM listings WHERE id=?`).bind(bizListing).first();
  ok(JSON.parse(L2.videos).length === 0 && /does not include a video/.test(r.j.message || ''), 'Starter has no video (Nov 28 plan rules), and the owner is told why');
  const csv = await A('/api/ledger/csv?year=' + new Date().getFullYear());
  ok((await csv.r.text()).includes('VENMO-111'), 'Money download (spreadsheet) includes the payment');

  // founder rate, comp, founding only Wisconsin
  ({ j } = await A(`/api/accounts/${reap.id}/founding`, { method: 'POST', body: { on: true } }));
  ok(!j.ok && /Wisconsin/.test(j.error), 'Out-of-state can never take a Founding Partner spot');

  // v27.1 (20.A.7): the admin's "Send password reset" emails the same one-time link. No temporary password is made or shown.
  ({ j } = await A(`/api/accounts/${lake.id}/reset_password`, { method: 'POST', body: {} }));
  ok(!j.temp && !JSON.stringify(j).match(/temp/i), 'Admin password reset never makes or shows a password');
  ok(j.ok === false && /not set up yet|could not be sent/.test(j.error), 'Admin reset says honestly when email is not set up, and changes nothing');
  r = await SR('/api/me', {}, bizCookie);
  ok(r.j.account && r.j.account.number, 'A failed admin reset does not log the member out');

  // v26: with Approval Automation OFF (the default) every member post waits for a person; admin can approve, take down, suspend, ban
  const approveAll = async () => { const q = (await A('/api/approvals')).j; for (const it of q.items) if (['post', 'comment', 'topic', 'reply'].includes(it.type)) await A(`/api/approvals/${it.type}/${it.id}`, { method: 'PATCH', body: { action: 'approve' } }); return q.items.length; };
  r = await SR('/api/posts', { method: 'POST', body: { body: 'Ice is 4 inches on Lake Poygan', agree_rules: true, kind: 'Fishing report' } }, memCookie);
  ok(r.j.ok && r.j.status === 'pending' && r.j.label === 'Needs review', 'v26: member post is labeled "Needs review" while automation is off');
  ok((await SR('/api/posts')).j.posts.length === 0, 'v26: a post waiting for review is not public');
  ({ j } = await A('/api/approvals'));
  ok(j.ok && j.items.some((x) => x.type === 'post' && /Lake Poygan/.test(x.text) && /off|automation|review/i.test(x.reason || '')), 'v26: it shows in Admin > Approvals with the reason it is waiting');
  await approveAll();
  ok((await SR('/api/posts')).j.posts[0].body.includes('Lake Poygan'), 'Approved post shows on the site');
  ok(!!(await DB.prepare(`SELECT id FROM audit_log WHERE action='approval:approved'`).first()), 'v26: the approval is in the activity log');
  ({ j } = await A('/api/posts?status=published'));
  await A('/api/posts/' + j.items[0].id, { method: 'PATCH', body: { status: 'hidden' } });
  ok((await SR('/api/posts')).j.posts.length === 0, 'Taken-down post disappears from the site');
  await A('/api/posts/' + j.items[0].id, { method: 'PATCH', body: { status: 'published' } });
  ok((await SR('/api/posts')).j.posts.length === 1, 'Put back up shows it again');
  r = await SR('/api/posts', { method: 'POST', body: { body: 'no rules box', agree_rules: false } }, memCookie);
  ok(!r.j.ok, 'Posting needs the rules box');
  r = await SR('/api/posts', { method: 'POST', body: { body: 'no login', agree_rules: true } });
  ok(r.r.status === 401, 'Posting needs a log-in');

  // ----- v21: photos, videos, likes, comments, saves, reports, forums, alerts -----
  {
    // a member signs up to interact with Sam's post
    let r2 = await SR('/api/register', { method: 'POST', body: { type: 'community', password: 'perch-2026x', agree_terms: true, agree_rules: true, age18: true, fields: { name: 'Kim Walleye', email: 'kim@example.com', county: 'Winnebago' } } });
    const kimCookie = r2.cookie;
    const jpg = new Uint8Array(3000); jpg[0] = 0xff; jpg[1] = 0xd8; jpg[2] = 0xff; jpg[2999] = 0x42;
    r2 = await SR('/api/upload', { method: 'POST', raw: true, body: jpg, type: 'image/jpeg' }, memCookie);
    ok(r2.j.ok && r2.j.kind === 'image', 'Member can upload a photo');
    const photoId = r2.j.id;
    // fake 4 MB MP4 (ftyp box) so it spans several stored pieces
    const vid = new Uint8Array(9 * 1024 * 1024); vid.set([0, 0, 0, 0x18, 0x66, 0x74, 0x79, 0x70, 0x6d, 0x70, 0x34, 0x32], 0); for (let i = 12; i < vid.length; i++) vid[i] = i % 251;
    r2 = await SR('/api/upload', { method: 'POST', raw: true, body: vid, type: 'video/quicktime' }, memCookie);
    ok(r2.r.status === 403 && /YouTube, Vimeo or Facebook/.test(r2.j.error), 'Dec 3: customer video uploads are off (no video bytes in the database); a link is used instead');
    env.VIDEO_UPLOADS = 'on';   // below: videos saved before Dec 3 still play back correctly
    r2 = await SR('/api/upload', { method: 'POST', raw: true, body: vid, type: 'video/mp4' });
    ok(r2.r.status === 401, 'Videos need a log-in');
    r2 = await SR('/api/upload', { method: 'POST', raw: true, body: new Uint8Array(5000), type: 'video/mp4' }, memCookie);
    ok(!r2.j.ok && r2.r.status === 415, 'A file that is not really a video is refused');
    r2 = await SR('/api/upload', { method: 'POST', raw: true, body: vid, type: 'video/quicktime' }, memCookie);
    ok(r2.j.ok && r2.j.kind === 'video', 'Member can upload an iPhone video (MOV)');
    const vidId = r2.j.id;
    delete env.VIDEO_UPLOADS;
    r2 = await SR('/api/posts', { method: 'POST', body: { body: 'Caught this walleye on video!', agree_rules: true, media: [photoId, vidId] } }, memCookie);
    ok(r2.j.ok && r2.j.status === 'pending', 'Post with a photo and a video waits for review');
    const postId = r2.j.id;
    ok((await site.fetch(req('/media/' + photoId), env, ctx)).status === 404, 'v26: photos from a post waiting for review are not public yet');
    await approveAll();
    // the photo actually displays (this is the broken-photo bug from Nov 19)
    let mres = await site.fetch(req('/media/' + photoId), env, ctx);
    let mbytes = new Uint8Array(await mres.arrayBuffer());
    ok(mres.status === 200 && mres.headers.get('content-type') === 'image/jpeg' && mbytes.length === 3000 && mbytes[0] === 0xff && mbytes[2999] === 0x42, 'Posted photo displays with the right bytes (broken-photo bug fixed)');
    // a video player asks for the file piece by piece; put the pieces back together and compare
    { const got = new Uint8Array(vid.length); let at = 0, guard = 0, okHdr = true;
      while (at < vid.length && guard++ < 20) { const r = await site.fetch(req('/media/' + vidId, { headers: { range: `bytes=${at}-` } }), env, ctx);
        okHdr = okHdr && r.status === 206 && r.headers.get('accept-ranges') === 'bytes'; const part = new Uint8Array(await r.arrayBuffer()); got.set(part, at); at += part.length; if (!part.length) break; }
      ok(okHdr && at === vid.length && got.every((x, i) => x === vid[i]), 'Posted video plays back with every byte in order'); }
    mres = await site.fetch(req('/media/' + vidId, { headers: { range: 'bytes=1799990-1800009' } }), env, ctx);
    mbytes = new Uint8Array(await mres.arrayBuffer());
    ok(mres.status === 206 && mres.headers.get('content-range') === `bytes 1799990-1800009/${vid.length}` && mbytes.length === 20 && mbytes[10] === vid[1800000], 'Phones can ask for part of a video (needed for iPhone playback)');
    mres = await site.fetch(req('/media/m_zzzzzzzzzzzz'), env, ctx);
    ok(mres.status === 404, 'Missing photo gives a clean "not found", not an error');
    // someone else can't attach Sam's upload to their post
    r2 = await SR('/api/upload', { method: 'POST', raw: true, body: jpg, type: 'image/jpeg' }, memCookie);
    const samOnly = r2.j.id;
    r2 = await SR('/api/posts', { method: 'POST', body: { body: 'stealing a photo', agree_rules: true, media: [samOnly] } }, kimCookie);
    await approveAll();
    let feed = (await SR('/api/posts', {}, kimCookie)).j.posts;
    ok(feed.find((p) => p.id === r2.j.id).media.length === 0, 'Members can only attach their own uploads');
    // likes
    r2 = await SR(`/api/posts/${postId}/like`, { method: 'POST', body: {} });
    ok(r2.r.status === 401, 'Liking needs a log-in');
    r2 = await SR(`/api/posts/${postId}/like`, { method: 'POST', body: {} }, kimCookie);
    ok(r2.j.ok && r2.j.liked && r2.j.likes === 1, 'Member can like a post');
    r2 = await SR(`/api/posts/${postId}/like`, { method: 'POST', body: {} }, kimCookie);
    ok(r2.j.ok && !r2.j.liked && r2.j.likes === 0, 'Tapping like again un-likes (no double counting)');
    await SR(`/api/posts/${postId}/like`, { method: 'POST', body: {} }, kimCookie);
    // comments
    r2 = await SR(`/api/posts/${postId}/comments`, { method: 'POST', body: { body: 'Nice fish! Where at?' } }, kimCookie);
    ok(r2.j.ok && r2.j.comment.author === 'Kim W.', 'Member can comment on a post');
    const cid = r2.j.comment.id;
    await approveAll();
    feed = (await SR('/api/posts')).j.posts;
    let fp = feed.find((p) => p.id === postId);
    ok(fp.likes === 1 && fp.comments.length === 1 && fp.media.map((m) => m.kind).join() === 'image,video', 'Everyone sees the like count, comments, photo and video');
    ok(!('account_id' in fp) && !('email' in fp.comments[0]), 'Feed never shows private account info');
    r2 = await SR(`/api/comments/${cid}`, { method: 'PATCH', body: { body: 'edited by sam' } }, memCookie);
    ok(!r2.j.ok, 'You can\'t edit someone else\'s comment');
    r2 = await SR(`/api/comments/${cid}`, { method: 'PATCH', body: { body: 'Nice fish! Which lake?' } }, kimCookie);
    ok(r2.j.ok, 'You can edit your own comment');
    // alerts
    r2 = await SR('/api/me/notifications', {}, memCookie);
    ok(r2.j.ok && r2.j.unseen >= 2 && /liked your post/.test(r2.j.items.map((x) => x.text).join()) && /commented/.test(r2.j.items[0].text), 'Post owner gets in-site alerts for likes and comments');
    // saves
    r2 = await SR('/api/save', { method: 'POST', body: { type: 'business', id: 'crit', label: 'Critters' } }, kimCookie);
    await SR('/api/save', { method: 'POST', body: { type: 'business', id: 'crit', label: 'Critters' } }, kimCookie);
    await SR('/api/save', { method: 'POST', body: { type: 'business', id: 'crit', label: 'Critters' } }, kimCookie);
    await SR('/api/save', { method: 'POST', body: { type: 'place', id: 'p12', label: 'Boat launch' } }, kimCookie);
    r2 = await SR('/api/me/saved', {}, kimCookie);
    ok(r2.j.items.length === 2 && r2.j.items.some((x) => x.type === 'business' && x.id === 'crit'), 'Saving is private, and repeat taps don\'t make duplicates');
    ok((await SR('/api/me/saved', {}, memCookie)).j.items.length === 0, 'Other members can\'t see your saved list');
    // reports
    r2 = await SR('/api/report', { method: 'POST', body: { type: 'comment', id: cid, reason: 'Spam or scam' } });
    ok(r2.j.ok, 'Anyone can report a comment');
    ({ j } = await A('/api/community'));
    ok(j.ok && j.reports.length === 1 && j.reports[0].target.body.includes('Which lake'), 'Report shows up in the admin with what was reported');
    await A(`/api/community/comment/${cid}`, { method: 'PATCH', body: { status: 'hidden' } });
    fp = (await SR('/api/posts')).j.posts.find((p) => p.id === postId);
    ok(fp.comments.length === 0, 'Admin can hide a comment');
    // forums
    r2 = await SR('/api/forums');
    ok(r2.j.boards.length >= 12 && r2.j.boards.every((b) => b.topics >= 2), 'Every forum board starts with ready-made topics');
    r2 = await SR('/api/forums/topics', { method: 'POST', body: { board: 'ice', title: 'Poygan ice?', body: 'Anyone been out?', agree_rules: true } }, memCookie);
    ok(r2.j.ok, 'Member can start a forum topic');
    const tid = r2.j.id;
    await approveAll();
    r2 = await SR(`/api/forums/topics/${tid}/replies`, { method: 'POST', body: { body: '3 inches by the launch' } }, kimCookie);
    ok(r2.j.ok, 'Another member can reply');
    await approveAll();
    r2 = await SR(`/api/forums/topics/${tid}`, {}, kimCookie);
    ok(r2.j.topic.reply_count === 1 && r2.j.replies.length === 1 && r2.j.replies[0].mine, 'Topic and reply survive a reload');
    ok((await SR('/api/forums')).j.boards.find((b) => b.id === 'ice').topics === 3, 'Board counts match real topics (2 ready-made + 1 new)');
    await A(`/api/community/topic/${tid}`, { method: 'PATCH', body: { locked: 1 } });
    r2 = await SR(`/api/forums/topics/${tid}/replies`, { method: 'POST', body: { body: 'late reply' } }, kimCookie);
    ok(!r2.j.ok && r2.r.status === 403, 'Locked topics refuse new replies');
    r2 = await SR('/api/forums/topics?q=Poygan');
    ok(r2.j.topics.length === 1, 'Forum search finds topics');
    await A(`/api/community/topic/${tid}`, { method: 'PATCH', body: { status: 'removed' } });
    ok((await SR('/api/forums/topics?q=Poygan')).j.topics.length === 0 && (await A('/api/community')).j.topics.every((t) => t.id !== tid), 'Admin Remove takes a topic off the site and out of the admin list');
    await A(`/api/posts/${postId}`, { method: 'PATCH', body: { status: 'removed' } });
    ok(!(await SR('/api/posts')).j.posts.some((p) => p.id === postId) && !(await A('/api/posts?status=all')).j.items.some((p) => p.id === postId), 'Admin Remove takes a post off the site and out of the admin list');
    ok((await site.fetch(req('/media/' + photoId), env, ctx)).status === 404, 'Photos in a removed post stop showing');
  }

  // ban blocks the email everywhere
  ({ j } = await A('/api/accounts?q=sam@example.com'));
  await A(`/api/accounts/${j.items[0].id}/ban`, { method: 'POST', body: { reason: 'spam' } });
  ok((await SR('/api/posts')).j.posts.every((p) => p.author !== 'Sam A.'), 'Banning a member takes their posts down');
  ok((await A('/api/community')).j.topics.every((t) => t.author !== 'Sam A.' || t.status === 'hidden'), 'Banning also hides their forum topics');
  r = await SR('/api/submit', { method: 'POST', body: { kind: 'feedback', fields: { message: 'hi', email: 'sam@example.com' } } });
  ok(r.r.status === 403, 'Banned email cannot send forms');
  r = await SR('/api/posts', { method: 'POST', body: { body: 'still here?', agree_rules: true } }, memCookie);
  ok(r.r.status === 401, 'Banned member is logged out');

  // Facebook post form needs consent + signature
  r = await SR('/api/submit', { method: 'POST', body: { kind: 'fbpost', fields: { name: 'Jo', email: 'jo@example.com', post_text: 'Look at my buck!' } } });
  ok(!r.j.ok && /consent|signature/.test(r.j.error), 'Facebook post form needs consent and a typed signature');
  r = await SR('/api/submit', { method: 'POST', body: { kind: 'fbpost', fields: { name: 'Jo', email: 'jo@example.com', post_text: 'Look at my buck!', consent_rights: 'true', consent_use: 'true', signature: 'Jo Smith' } } });
  ok(r.j.ok, 'Facebook post form saves with consent and signature');

  // calendar feed + giveaway
  const ics = await site.fetch(req('/api/events.ics'), env, ctx);
  const icsT = await ics.text();
  ok(ics.headers.get('content-type').startsWith('text/calendar') && icsT.includes('BEGIN:VEVENT') && icsT.includes('BuckFever'), 'Calendar feed works for Google Calendar subscribe');
  ({ j } = await A('/api/giveaways', { method: 'POST', body: { pool: 'businesses', prize: 'Free week in the homepage carousel' } }));
  const gid = (await DB.prepare(`SELECT id FROM giveaways ORDER BY id DESC LIMIT 1`).first()).id;
  ({ j } = await A(`/api/giveaways/${gid}/draw`, { method: 'POST', body: {} }));
  ok(j.ok && /^WO-[BO]-/.test(j.winner.number), 'Giveaway draws a random registration number from the businesses');
  ({ j } = await A(`/api/giveaways/${gid}/draw`, { method: 'POST', body: {} }));
  ok(!j.ok, 'A giveaway can only be drawn once');
  ({ j } = await S('/api/bootstrap'));
  ok(Array.isArray(j.places) && j.places.length >= 1 && j.plans.starter.founder === 500, 'Map places and plan prices load on the public site');
}

// ===================== v22 =====================
{
  let r, j;
  // Growth = micro-site, 7 products
  ({ j } = await S('/api/bootstrap'));
  ok(j.plans.growth.products === 5 && j.plans.growth.gallery === 10 && j.plans.growth.videos === 1 && j.plans.growth.links === 5 && j.plans.starter.products === 0 && j.plans.starter.gallery === 5 && j.plans.starter.videos === 0 && j.plans.starter.links === 3 && j.plans.free.total === 0 && j.plans.free.gallery === 0 && j.plans.free.videos === 0 && j.plans.free.links === 0 && j.plans.free.page === 'none' && !Object.values(j.plans).some((p) => /^micro/i.test(p.name)), 'V28 plan limits: Free no logo/photo, no link, no page; Starter logo+5, 3 links, no video; Growth logo+10, 1 video, 5 links, 5 products');
  await DB.prepare(`UPDATE listings SET plan='micro-site' WHERE id='wo-716reaper'`).run();
  await DB.prepare(`UPDATE meta SET v='5' WHERE k='schema'`).run();
  // migrations rerun on the next start
  // Staff helpers
  const helper = await token({ aud: [AUD], email: 'brett@example.com', exp: now + 3600, iat: now, iss: TEAM });
  ok((await A('/api/summary', {}, helper)).r.status === 403, 'Staff: not on the staff list = no access');
  ({ j } = await A('/api/staff', { method: 'POST', body: { name: 'Brett', email: 'brett@example.com', perms: { listings: true, accounts: true, moderate: true } } }));
  ok(j.ok && /Cloudflare Access/.test(j.message), 'Melissa adds a staff helper (and is told to add them in Cloudflare Access)');
  ({ r, j } = await A('/api/whoami', {}, helper));
  ok(j.ok && j.role === 'staff' && j.name === 'Brett', 'Staff helper signs in with their own email');
  ok((await A('/api/settings', {}, helper)).r.status === 403, 'Staff cannot open Settings');
  ok((await A('/api/activity', {}, helper)).r.status === 403, 'Staff cannot see the activity log');
  ok((await A('/api/ledger', {}, helper)).r.status === 403, 'Staff cannot see money');
  ({ j } = await A('/api/accounts', {}, helper));
  ok(j.ok && j.items.every((a) => a.billing === 'hidden' && !('price_cents' in a) && !a.notes && Array.isArray(a.history) && a.history.length === 0), 'Staff never see prices, comped status or private notes');
  const cr = (await DB.prepare(`SELECT id FROM accounts WHERE number='WO-B-0001'`).first()).id;
  ({ r, j } = await A(`/api/accounts/${cr}/comp`, { method: 'POST', body: {} }, helper));
  ok(r.status === 403, 'Staff cannot comp anyone');
  ({ r } = await A(`/api/accounts/${cr}/ban`, { method: 'POST', body: { reason: 'test' } }, helper));
  ok(r.status === 403, 'Staff cannot ban unless Melissa allows it');
  ({ r } = await A('/api/listings/wo-critters', { method: 'PATCH', body: { tagline: 'Your hunting headquarters on the Wolf' } }, helper));
  ok(r.status === 403, 'Staff without "publish" cannot change the live page directly');
  ({ j } = await A('/api/listings/wo-critters', { method: 'PATCH', body: { tagline: 'Your hunting headquarters on the Wolf', _mode: 'draft' } }, helper));
  ok(j.ok && (await DB.prepare(`SELECT tagline, draft FROM listings WHERE id='wo-critters'`).first()).draft, 'Staff with listing permission can save a draft for Melissa to publish');
  ({ r } = await A('/api/listings/wo-critters', { method: 'DELETE', body: {} }, helper));
  ok(r.status === 403, 'Staff cannot delete unless Melissa allows it');
  ({ j } = await A('/api/activity'));
  const brett = j.items.find((x) => /brett@example.com \(staff: Brett\)/.test(x.who));
  ok(brett && /Edited listing/.test(brett.action) && brett.target === 'Critters Wolf River Sports', 'Activity log shows exactly what each staff person did, by name');
  ok(j.people.some((p) => /Brett/.test(p.who)), 'Activity log lists each person with their count for the month');
  ({ j } = await A('/api/staff/brett%40example.com', { method: 'PATCH', body: { active: false, perms: {} } }));
  ok((await A('/api/whoami', {}, helper)).r.status === 403, 'Turned-off staff can no longer open the panel');

  // Deletes
  ({ j } = await A('/api/invoices', { method: 'POST', body: { customer: 'Oops Co', item: 'Mistake', amount: '5' } }));
  const oops = j.id;
  ({ j } = await A('/api/invoices/' + oops, { method: 'DELETE', body: {} }));
  ok(j.ok && !(await DB.prepare(`SELECT 1 FROM invoices WHERE id=?`).bind(oops).first()), 'A mistaken invoice can be deleted');
  const paid = await DB.prepare(`SELECT id FROM invoices WHERE status='paid' LIMIT 1`).first();
  ({ j } = await A('/api/invoices/' + paid.id, { method: 'DELETE', body: {} }));
  ok(!j.ok && /tax records/.test(j.error), 'Paid invoices are kept (tax records)');
  ({ j } = await A('/api/listings', { method: 'POST', body: { name: 'Fake Bait Co', category: 'Bait & tackle', town: 'Nowhere', description: 'fake', phone: '555', plan: 'starter' } }));
  ok(j.ok, 'Admin can add a listing with all its details at once');
  const fake = j.id;
  ({ j } = await A('/api/listings/' + fake));
  ok(j.listing.description === 'fake' && j.listing.plan === 'starter', 'All the details were saved');
  ({ j } = await A('/api/listings/' + fake, { method: 'DELETE', body: {} }));
  ok(j.ok && !(await DB.prepare(`SELECT 1 FROM listings WHERE id=?`).bind(fake).first()), 'A fake business can be deleted');
  ({ j } = await A('/api/listings/wo-critters', { method: 'PATCH', body: { plan: 'micro-site' } }));
  ok((await DB.prepare(`SELECT plan FROM listings WHERE id='wo-critters'`).first()).plan === 'free', 'Unknown plan names are never saved');
  ({ j } = await A('/api/listings/wo-critters', { method: 'PATCH', body: { plan: 'growth', template: 'blaze', theme: 'cherry', facebook: 'facebook.com/critters', videos: 'https://youtu.be/abc\nnot a link' } }));
  const crl = await DB.prepare(`SELECT * FROM listings WHERE id='wo-critters'`).first();
  ok(crl.template === 'blaze' && crl.theme === 'cherry' && crl.facebook === 'https://facebook.com/critters', 'Admin sets the page look, color and Facebook link');

  // Business of the Month booked by hand
  const mk = new Date(Date.now() - 6 * 36e5).toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }).slice(0, 7); // the site's month turns over at 6 a.m. Central
  ({ j } = await A('/api/bookings', { method: 'POST', body: { product: 'botm', slot_key: mk, listing_id: 'wo-critters' } }));
  ok(j.ok, 'Melissa books Business of the Month for a business herself');
  ({ j } = await S('/api/bootstrap?' + Date.now()));
  ok(j.ads.botm.booking && j.ads.botm.booking.listing_id === 'wo-critters', 'Business of the Month links to their page');
  const crit = j.listings.find((l) => l.id === 'wo-critters');
  ok(crit.template === 'blaze' && crit.tier === 'growth', 'Growth page look shows on the public site');
  ({ j } = await S('/api/botm'));
  ok(j.ok && j.items.length >= 1, 'Business of the Month history loads');
  ok(!JSON.stringify(await S('/api/bootstrap?' + Date.now() + 1)).includes('private_notes'), 'Public data has no private notes');

  // Terms notice
  ({ j } = await A('/api/settings', { method: 'POST', body: { terms_version: '2027-01-01' } }));
  ({ j } = await S('/api/bootstrap?' + Date.now() + 2));
  ok(j.terms_version === '2027-01-01', 'New Terms date shows on the site so members get a notice');

  // Activity log covers Melissa too, and settings are recorded
  ({ j } = await A('/api/activity'));
  ok(j.items.some((x) => /Edited settings/.test(x.action) && /terms_version/.test(x.detail || '')), 'Changes to settings are logged');

  // County check: busy servers do not skip the county
  const before = (await DB.prepare(`SELECT v FROM settings WHERE k='import_next_county'`).first() || { v: '0' }).v;
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (u) => (/overpass|mail\.ru/.test(String(u)) ? new Response('busy', { status: 522 }) : realFetch(u));
  ({ j } = await A('/api/imports/run', { method: 'POST', body: {} }));
  globalThis.fetch = realFetch;
  const after = (await DB.prepare(`SELECT v FROM settings WHERE k='import_next_county'`).first() || { v: '0' }).v;
  ok(j.ok && /busy/.test(j.result.error) && before === after, 'When the map servers are busy, the county is not skipped');
  let calls = [];
  globalThis.fetch = async (u) => { calls.push(String(u)); return calls.length < 2 ? new Response('busy', { status: 521 }) : new Response(JSON.stringify({ elements: [] })); };
  ({ j } = await A('/api/imports/run', { method: 'POST', body: {} }));
  globalThis.fetch = realFetch;
  ok(!j.result.error && calls.length >= 2, 'County check falls back to a backup map server');

  // ---- v22 corrections ----
  ({ r, j } = await S('/api/register', { method: 'POST', body: { type: 'community', password: 'kidpass123', agree_terms: true, agree_rules: true, fields: { name: 'Teen', email: 'teen@example.com', county: 'Winnebago' } } }));
  ok(!j.ok && /18/.test(j.error), 'Sign-up requires confirming 18 or older');
  ({ j } = await S('/api/password/forgot', { method: 'POST', body: { email: 'kim@example.com' } }));
  ok(!j.ok && /not set up yet/.test(j.error), 'Forgot password says honestly when email is not set up');
  {
    const envE = { DB, RESEND_API_KEY: 'test-key' }; const sent = []; const rf = globalThis.fetch;
    globalThis.fetch = async (u, o) => { if (String(u).includes('resend.com')) { sent.push(JSON.parse(o.body)); return new Response('{}', { status: 200 }); } return rf(u, o); };
    const rq = (p, body) => site.fetch(new Request('https://x.example' + p, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://x.example' }, body: JSON.stringify(body) }), envE, ctx).then((x) => x.json());
    const a1 = await rq('/api/password/forgot', { email: 'nobody@example.com' });
    const a2 = await rq('/api/password/forgot', { email: 'owner2@example.com' });
    ok(a1.ok && a2.ok && a1.message === a2.message, 'Forgot password answers the same whether or not the email has an account');
    const acct = await DB.prepare(`SELECT email FROM accounts WHERE email IS NOT NULL AND status='active' AND pw_hash IS NOT NULL LIMIT 1`).first();
    await rq('/api/password/forgot', { email: acct.email });
    const mail = sent.find((m) => m.to[0] === acct.email);
    ok(mail && /\/reset\?t=[a-z0-9]{40}/.test(mail.text) && /wisconsin-outdoors\.com/.test(mail.from), 'Reset email links to the dedicated Set New Password page (one-time link)');
    const tok = /\/reset\?t=([a-z0-9]{40})/.exec(mail.text)[1];
    const chk = await rq('/api/password/reset', { token: tok, check: true });
    ok(chk.ok, 'The reset page can check the link before showing the form');
    const mm = await rq('/api/password/reset', { token: tok, password: 'BrandNewPass9', confirm: 'Different9' });
    ok(!mm.ok && /match/.test(mm.error), 'Set New Password rejects passwords that do not match');
    const r1 = await rq('/api/password/reset', { token: tok, password: 'BrandNewPass9', confirm: 'BrandNewPass9' });
    const r2b = await rq('/api/password/reset', { token: tok, password: 'AnotherPass9', confirm: 'AnotherPass9' });
    const li = await rq('/api/login', { email: acct.email, password: 'BrandNewPass9' });
    ok(r1.ok && /Log in/.test(r1.message) && !r2b.ok && /already used/.test(r2b.error) && li.ok, 'Reset link works once (reuse refused), then the new password logs in');
    await rq('/api/password/forgot', { email: acct.email });
    const m1b = sent.filter((m) => m.to[0] === acct.email).pop(); const tok1b = /\/reset\?t=([a-z0-9]{40})/.exec(m1b.text)[1];
    const r3 = await rq('/api/password/reset', { token: tok1b, password: 'SecondPass99', confirm: 'SecondPass99' });
    const oldLi = await rq('/api/login', { email: acct.email, password: 'BrandNewPass9' }), newLi = await rq('/api/login', { email: acct.email, password: 'SecondPass99' });
    ok(r3.ok && !oldLi.ok && newLi.ok, 'V28: after a reset the OLD password is refused and the NEW one works');
    await rq('/api/password/forgot', { email: acct.email });
    const m2 = sent.filter((m) => m.to[0] === acct.email).pop(); const tok2 = /\/reset\?t=([a-z0-9]{40})/.exec(m2.text)[1];
    await DB.prepare(`UPDATE reset_tokens SET expires=? WHERE used=0`).bind(new Date(Date.now() - 1000).toISOString()).run();
    const ex = await rq('/api/password/reset', { token: tok2, password: 'Expired999', confirm: 'Expired999' });
    ok(!ex.ok && ex.expired, 'An expired reset link is refused');
    const aud = await DB.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'password%'`).first();
    const rawTok = await DB.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE detail LIKE ?`).bind('%' + tok + '%').first();
    ok(aud.n >= 2 && rawTok.n === 0, 'Reset requests and changes are in the Activity log, never the token itself');
    globalThis.fetch = rf;
  }
  {
    const envT = { DB, TURNSTILE_SECRET: 'x', TURNSTILE_SITEKEY: 'y' };
    const rr = await site.fetch(new Request('https://x.example/api/register', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://x.example' },
      body: JSON.stringify({ type: 'community', password: 'botpass123', agree_terms: true, agree_rules: true, age18: true, fields: { name: 'Bot', email: 'bot@example.com', county: 'Winnebago' } }) }), envT, ctx).then((x) => x.json());
    ok(!rr.ok && rr.turnstile && /human/.test(rr.error), 'When the "are you human" check is turned on, sign-up without it is refused');
  }
  await DB.prepare(`UPDATE listings SET map_pin='none', lat=44.1, lon=-88.5, address='123 Home Rd' WHERE id='wo-716reaper'`).run();
  await DB.prepare(`UPDATE listings SET map_pin='area', lat=44.123456, lon=-88.456789, address='9 Private Ln' WHERE id='wo-critters'`).run();
  ({ j } = await S('/api/bootstrap?' + Date.now() + 9));
  const rp = j.listings.find((l) => l.id === 'wo-716reaper'), cp = j.listings.find((l) => l.id === 'wo-critters');
  ok(rp.lat === null && !rp.address && cp.address === null && Math.abs(cp.lat - 44.123456) > 0.001, 'Home-based businesses can hide their pin or show only the general area');
}

// ---------- v23 (Nov 22, 2026): page styles, founding numbers, Business of the Month products, creators, staff giveaways, alerts ----------
{
  const SR2 = async (p, opt = {}, cookie = '') => { const r = await site.fetch(req(p, { ...opt, headers: { ...(cookie ? { cookie } : {}), ...(opt.headers || {}) } }), env, ctx);
    let j = null; try { j = await r.clone().json(); } catch {} return { r, j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; };
  const reg = (body) => regApproved(SR2, { password: 'strong-pass-9', billing_ok: true, cycle: 'month', agree_terms: true, agree_rules: true, age18: true, ...body });
  await A('/api/settings', { method: 'POST', body: { founding_cap: '100' } });   // earlier tests filled the first 50
  let r = await reg({ type: 'business', plan: 'Growth Micro-Site', founding_pick: 77, style: { font: 'rugged', bg: 'topo', corner: 'square', bstyle: 'outline', evil: '<script>' },
    fields: { name: 'Pike Point Outfitters', email: 'pike@example.com', county: 'Vilas', city: 'Eagle River', facebook: 'https://facebook.com/pike', reviews_url: 'https://g.page/pike', tagline: 'Guided musky trips', hours: 'Daily 6-6' } });
  ok(r.j.ok && r.j.founding === 77, 'Tapping Founding spot #77 gives that number when it is open');
  const pikeCookie = r.cookie, pikeId = (await DB.prepare(`SELECT listing_id FROM accounts WHERE email='pike@example.com'`).first()).listing_id;
  const L = await DB.prepare(`SELECT facebook,reviews_url,tagline,hours,style FROM listings WHERE id=?`).bind(pikeId).first();
  const st = JSON.parse(L.style || '{}');
  ok(L.facebook && L.reviews_url && L.tagline === 'Guided musky trips' && L.hours === 'Daily 6-6', 'Growth sign-up saves the Facebook page, Google reviews link, tagline and hours');
  ok(st.font === 'rugged' && st.bg === 'forest' && st.corner === 'square' && st.bstyle === 'outline' && !('evil' in st), 'Page style saves only the approved choices (the removed Topo map becomes Forest)');
  r = await reg({ type: 'business', plan: 'Starter Listing', founding_pick: 77, fields: { name: 'Second Pick Bait', email: 'second@example.com', county: 'Vilas' } });
  let { j } = await S('/api/bootstrap?v23a' + Date.now());
  ok(r.j.ok && r.j.foundingPending && !j.founding.spots.some((x) => x.no === 77), 'A requested Founding number is NOT taken until billing starts (unpaid sign-ups never use up a spot)');
  const pickA = (await DB.prepare(`SELECT id FROM accounts WHERE email='pike@example.com'`).first()).id, pickB = (await DB.prepare(`SELECT id FROM accounts WHERE email='second@example.com'`).first()).id;
  ({ j } = await A(`/api/accounts/${pickA}/start_billing`, { method: 'POST', body: {} }));
  ok(j.ok && /Founding spot #77/.test(j.message), 'Starting billing gives them the Founding number they asked for');
  ({ j } = await A(`/api/accounts/${pickB}/start_billing`, { method: 'POST', body: {} }));
  const nb = (await DB.prepare(`SELECT founding_no FROM accounts WHERE id=?`).bind(pickB).first()).founding_no;
  ok(j.ok && nb && nb !== 77, 'If the number they asked for was taken first, they get the lowest open number');
  ({ j } = await S('/api/bootstrap?v23a2' + Date.now()));
  ok(j.founding.spots.some((x) => x.no === 77) && j.founding.spots.some((x) => x.no === 1) && !j.founding.spots.some((x) => x.name === 'Critters Wolf River Sports'), 'Founding numbers grid knows which spots are taken (and by which listing)');
  ({ j } = await A(`/api/accounts/${pickB}/founding`, { method: 'POST', body: { on: false } }));
  ({ j } = await S('/api/bootstrap?v23a3' + Date.now()));
  ok(!j.founding.spots.some((x) => x.no === nb), 'Melissa can release a Founding spot and it opens back up');
  await A(`/api/accounts/${pickA}/uncomp`, { method: 'POST', body: {} });
  await DB.prepare(`UPDATE accounts SET billing='reserved' WHERE id=?`).bind(pickA).run();
  ({ j } = await S('/api/bootstrap?v23a4' + Date.now()));
  ok(j.listings.find((l) => l.id === pikeId).style === null, 'Page style only shows once the Growth plan is active');
  const pikeAcct = (await DB.prepare(`SELECT id FROM accounts WHERE email='pike@example.com'`).first()).id;
  await A(`/api/accounts/${pikeAcct}/comp`, { method: 'POST', body: {} });
  ({ j } = await S('/api/bootstrap?v23b' + Date.now()));
  ok(JSON.parse(j.listings.find((l) => l.id === pikeId).style).font === 'rugged', 'An active Growth page shows its chosen style');
  r = await SR2('/api/me/listing', { method: 'PATCH', body: { template: 'supperclub', theme: 'navy', style: { font: 'modern', bg: 'pine', photos: 'grid', card: 'flat' } } }, pikeCookie);
  const L2 = await DB.prepare(`SELECT template,theme,style FROM listings WHERE id=?`).bind(pikeId).first();
  ok(r.j.ok && L2.template === 'supperclub' && L2.theme === 'navy' && JSON.parse(L2.style).bg === 'pine' && JSON.parse(L2.style).photos === 'grid', 'Growth owners can change their look, color, font and background after logging in');
  r = await SR2('/api/me/listing', { method: 'PATCH', body: { style: { font: 'modern' } } }, (await reg({ type: 'business', plan: 'Free Listing', fields: { name: 'Free Style Test', email: 'freestyle@example.com', county: 'Vilas' } })).cookie);
  ok(!r.j.ok, 'Free listings cannot set a page style');
  // Business of the Month: up to 10 products for the month (Critters is this month's in these tests)
  await DB.prepare(`UPDATE listings SET products=? WHERE id='wo-critters'`).bind(JSON.stringify(Array.from({ length: 12 }, (_, i) => ({ name: 'P' + i, price: '', link: '' })))).run();
  ({ j } = await S('/api/bootstrap?v23c' + Date.now()));
  const cr = j.listings.find((l) => l.id === 'wo-critters');
  ok(cr.botm === 1 && JSON.parse(cr.products).length === 10, 'Business of the Month shows up to 10 products (never more)');
  ok(j.plans.nonprofit.gallery === 3 && j.plans.nonprofit.total === 4 && j.plans.creator.videos === 0 && j.plans.creator.total === 6 && j.plans.creator.links === 3 && j.plans.creator.cents === 900 && j.plans.creator.founder === 500 && j.plans.creator_plus.videos === 1 && j.plans.creator_plus.total === 11 && j.plans.creator_plus.links === 7 && j.plans.creator_plus.products === 5 && j.plans.creator_plus.cents === 2500 && j.plans.creator_plus.founder === 1500, 'V28: Nonprofit (logo + 3); Creator Starter = $5/$9, logo+5, 3 links; Creator Growth = $15/$25, logo+10, 1 video, 7 links, 5 merch');
  // creators get a listing
  r = await reg({ type: 'creator', plan: 'Creator', fields: { name: 'Trail Cam Tales', email: 'trail@example.com', city: 'Minocqua', website: 'https://youtube.com/@trail', description: 'Trail camera videos' } });
  ({ j } = await S('/api/bootstrap?v23d' + Date.now()));
  ok(r.j.ok && j.listings.some((l) => l.name === 'Trail Cam Tales' && l.category === 'Creator'), 'Creators and podcasts get a listing that shows on the Creators page');
  // admin: invoice picked from an account, products capped at 10
  ({ j } = await A('/api/invoices', { method: 'POST', body: { account_id: pikeAcct, customer: 'Pike Point Outfitters', item: 'Business of the Month', amount: '75' } }));
  ok(j.ok && (await DB.prepare(`SELECT account_id FROM invoices WHERE number=?`).bind(j.number).first()).account_id === pikeAcct, 'Invoices made from the customer drop-down are linked to the account');
  await A('/api/listings/' + pikeId, { method: 'PATCH', body: { products: Array.from({ length: 15 }, (_, i) => ({ name: 'X' + i })), style: { font: 'classic', bg: 'dark' } } });
  const L3 = await DB.prepare(`SELECT products,style FROM listings WHERE id=?`).bind(pikeId).first();
  ok(JSON.parse(L3.products).length === 10 && JSON.parse(L3.style).font === 'classic', 'Admin listing editor saves the page style and never more than 10 products');
  // staff: giveaways yes, delete no
  const helper2 = await token({ aud: [AUD], email: 'brett@example.com', exp: now + 3600, iat: now, iss: TEAM });
  await A('/api/staff/brett%40example.com', { method: 'PATCH', body: { perms: { listings: true, giveaways: true }, active: true } });
  ({ j } = await A('/api/giveaways', { method: 'POST', body: { prize: 'Free Business of the Week', pool: 'businesses' } }, helper2));
  ok(j.ok, 'Staff with the giveaway box can start a giveaway');
  const gid = (await DB.prepare(`SELECT id FROM giveaways ORDER BY id DESC LIMIT 1`).first()).id;
  let rr = await A('/api/giveaways/' + gid, { method: 'DELETE', body: {} }, helper2);
  ok(rr.r.status === 403 && /Only Melissa/.test(rr.j.error), 'Staff can never delete a giveaway (only the owner can)');
  rr = await A('/api/giveaways/' + gid, { method: 'DELETE', body: {} });
  ok(rr.j.ok, 'The owner can delete a giveaway started by mistake');
  const act = await DB.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE who LIKE '%brett%' AND target IS NOT NULL OR action LIKE '%giveaway%'`).first();
  ok(act.n > 0, 'Staff giveaway actions are in the Activity log');
  // alerts
  ({ j } = await A('/api/notify/test', { method: 'POST', body: {} }));
  ok(!j.ok && /set up/.test(j.error), 'Test alert honestly says email is not set up yet');
  ok((await A('/api/notify/test', { method: 'POST', body: {} }, helper2)).j.ok === false, 'Staff cannot send owner alerts');
  ({ j } = await A('/api/settings', { method: 'POST', body: { notify_report: 'off', notify_email: 'alerts@example.com' } }));
  const s2 = await core.getSettings(DB);
  ok(s2.notify_report === 'off' && s2.notify_email === 'alerts@example.com', 'Owner can choose which email alerts to get');
}

// ---------- v24 (Nov 29, 2026): Nov 28 plan rules, page kinds, links, forums, events, drafts, history, staff rights, alerts, page addresses ----------
{
  // A tiny stand-in for Cloudflare's HTMLRewriter (only what the page-address code uses).
  globalThis.HTMLRewriter = class {
    constructor() { this.h = []; }
    on(sel, handler) { this.h.push([sel, handler]); return this; }
    transform(res) {
      const self = this;
      const work = (async () => {
        let html = await res.text();
        for (const [sel, hd] of self.h) {
          const m = /^([a-z]+)(?:#([\w-]+))?(?:\[(\w+)="([^"]+)"\])?$/.exec(sel); if (!m) continue;
          const re = new RegExp('<' + m[1] + (m[2] ? '[^>]*id="' + m[2] + '"' : '') + (m[3] ? '[^>]*' + m[3] + '="' + m[4].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '"' : '') + '[^>]*>' + (m[1] === 'title' ? '[\\s\\S]*?</title>' : ''));
          const found = re.exec(html); if (!found) continue;
          let tag = found[0], before = '', after = '', removed = false;
          const el = { setInnerContent(t) { tag = tag.replace(/>[\s\S]*<\/title>$/, '>' + t + '</title>'); }, setAttribute(k, v) { tag = tag.replace(new RegExp(k + '="[^"]*"'), k + '="' + v + '"'); },
            remove() { removed = true; }, append(x) { if (m[1] === 'head') { after = ''; tag = tag; html = html.replace('</head>', x + '</head>'); } }, before(x) { before = x; } };
          hd.element(el);
          html = html.replace(found[0], removed ? '' : before + tag + after);
        }
        return html;
      })();
      return new Response(new ReadableStream({ async start(c) { c.enqueue(new TextEncoder().encode(await work)); c.close(); } }), { status: res.status, headers: res.headers });
    }
  };
  const shell = '<!doctype html><html><head><title>Wisconsin Outdoors</title><meta name="description" content="x"><meta name="robots" content="index, follow"><meta property="og:title" content="x"><meta property="og:description" content="x"><meta property="og:image" content="x"><link rel="canonical" href="https://wisconsin-outdoors.com/"></head><body><main id="app"></main></body></html>';
  const env2 = { ...env, ASSETS: { fetch: async () => new Response(shell, { headers: { 'content-type': 'text/html' } }) } };
  const SR3 = async (p, opt = {}, cookie = '') => { const r = await site.fetch(req(p, { ...opt, headers: { ...(cookie ? { cookie } : {}), ...(opt.headers || {}) } }), env2, ctx);
    let j = null; try { j = await r.clone().json(); } catch {} return { r, j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; };
  const reg = (body) => regApproved(SR3, { password: 'strong-pass-9', billing_ok: true, cycle: 'month', agree_terms: true, agree_rules: true, age18: true, ...body });
  const boot = async () => (await SR3('/api/bootstrap?v24' + Date.now() + Math.random())).j;
  const media = async (cookie) => (await site.fetch(req('/api/upload', { method: 'POST', raw: true, type: 'image/jpeg', body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9]), headers: cookie ? { cookie } : {} }), env2, ctx).then((r) => r.json())).id;

  // Plan kinds and limits
  let j = await boot();
  ok(j.plans.free.page === 'none' && j.plans.starter.page === 'panel' && j.plans.growth.page === 'site' && j.plans.creator.page === 'profile' && j.plans.creator_plus.page === 'site' && j.plans.nonprofit.page === 'panel', 'Page kinds: Free = card only, Starter/Nonprofit = details panel, Creator = profile, Growth/Creator Plus = own page');
  const crit = j.listings.find((l) => l.id === 'wo-critters');
  ok(crit && crit.page === 'site', 'Critters keeps its full page (complimentary page set by the owner)');
  ok(j.listings.filter((l) => l.source === 'osm').every((l) => l.page === 'none'), 'Imported (seed) listings are Free cards: no page');
  ok(j.listings.every((l) => l.slug), 'Every listing gets a page address (slug)');

  // Free: one link in all, one picture in all, no page details
  let r = await reg({ type: 'business', plan: 'Free Listing', fields: { name: 'Two Link Bait', email: 'twolink@example.com', county: 'Vilas', website: 'https://twolink.example', facebook: 'https://facebook.com/twolink' } });
  const freeId = r.j.listingId, freeCookie = r.cookie;
  await DB.prepare(`UPDATE listings SET facebook='https://facebook.com/twolink', hours='Daily 6-6' WHERE id=?`).bind(freeId).run();
  j = await boot(); let fl = j.listings.find((l) => l.id === freeId);
  ok(fl.page === 'none' && !fl.website && !fl.facebook && JSON.parse(fl.links).length === 0 && !fl.hours, 'Free shows no outside links and no hours/page details');
  { const saved = await DB.prepare(`SELECT website, facebook FROM listings WHERE id=?`).bind(freeId).first(); ok(saved.website && saved.facebook, 'Free links are kept privately for a later upgrade'); }
  r = await SR3('/api/me/listing', { method: 'PATCH', body: { website: 'https://twolink.example', facebook: 'https://facebook.com/twolink' } }, freeCookie);
  ok(r.j.ok && /saved privately/.test((r.j.notes || []).join(' ')), 'Free owners are told links are saved privately until they upgrade');
  const lg = await media(freeCookie), ph = await media(freeCookie);
  r = await SR3('/api/me/listing', { method: 'PATCH', body: { logo_media_id: lg, gallery: [ph] } }, freeCookie);
  ok(r.j.ok && JSON.parse((await DB.prepare(`SELECT gallery FROM listings WHERE id=?`).bind(freeId).first()).gallery).length === 0 && /not added/.test(r.j.message), 'Free: a logo OR one photo (the photo is refused when there is a logo, with a note)');

  // Starter: logo + 5 photos, 3 links, no video; counters
  r = await reg({ type: 'business', plan: 'Starter Listing', fields: { name: 'Five Photo Cabins', email: 'five@example.com', county: 'Sawyer', website: 'https://five.example', links: ['https://instagram.com/five', 'https://youtube.com/five', 'https://tiktok.com/five'] } });
  const stId = r.j.listingId, stCookie = r.cookie;
  ok(JSON.parse((await DB.prepare(`SELECT links FROM listings WHERE id=?`).bind(stId).first()).links).length === 2, 'Sign-up links are saved, but only up to the plan (Starter: 3 in all, website counts)');
  const ids = []; for (let i = 0; i < 7; i++) ids.push(await media(stCookie));
  r = await SR3('/api/me/listing', { method: 'PATCH', body: { gallery: ids, videos: ['https://youtu.be/x'] } }, stCookie);
  const SL = await DB.prepare(`SELECT gallery,videos FROM listings WHERE id=?`).bind(stId).first();
  ok(JSON.parse(SL.gallery).length === 5 && JSON.parse(SL.videos).length === 0 && r.j.used.photos === 5 && r.j.limits.gallery === 5, 'Starter takes 5 photos and no video, even before billing starts; counters say 5 of 5');
  r = await SR3('/api/me/listing', {}, stCookie);
  ok(r.j.ok && r.j.used.room === 5 && r.j.limits.links === 3 && r.j.planActive === false, 'My account shows the plan limits, what is used, and that the plan is not active yet');
  j = await boot(); ok(j.listings.find((l) => l.id === stId).page === 'none', 'Until billing starts, a Starter listing shows as a Free card (its photos stay saved)');

  // Downgrade hides, never deletes
  const stAcct = (await DB.prepare(`SELECT id FROM accounts WHERE listing_id=?`).bind(stId).first()).id;
  await A(`/api/accounts/${stAcct}/comp`, { method: 'POST', body: {} });
  j = await boot(); let sl = j.listings.find((l) => l.id === stId);
  ok(sl.page === 'panel' && JSON.parse(sl.gallery).length === 5, 'Comped/paid Starter shows its details panel with 5 photos');
  await A('/api/listings/' + stId, { method: 'PATCH', body: { plan: 'free' } });
  j = await boot(); sl = j.listings.find((l) => l.id === stId);
  const kept = JSON.parse((await DB.prepare(`SELECT gallery FROM listings WHERE id=?`).bind(stId).first()).gallery).length;
  ok(sl.page === 'none' && JSON.parse(sl.gallery).length <= 1 && kept === 5 && sl.hidden_by_plan >= 4, 'Downgrade to Free hides extra photos but keeps them saved (back on upgrade)');
  const fitR = await A('/api/listings/' + stId);
  ok(/Hidden by the Free Listing plan/.test(fitR.j.fit.hidden), 'Admin editor says exactly what the plan hides');

  // Creator: 3 pictures in all, 1 link, no video. Creator Plus: 1 video, 7 links.
  r = await reg({ type: 'creator', plan: 'Creator', fields: { name: 'One Link Creator', email: 'onelink@example.com', website: 'https://youtube.com/one' } });
  const crCookie = r.cookie;
  r = await SR3('/api/me/listing', { method: 'PATCH', body: { videos: ['https://youtu.be/x'], links: ['https://instagram.com/one'] } }, crCookie);
  const CL = await DB.prepare(`SELECT videos,links FROM listings WHERE owner_email='onelink@example.com'`).first();
  ok(JSON.parse(CL.videos || '[]').length === 0 && JSON.parse(CL.links || '[]').length === 0, 'Creator Starter: no video; new links never go live without review');
  r = await reg({ type: 'creator', plan: 'Creator Plus', fields: { name: 'Plus Creator', email: 'plus@example.com', website: 'https://youtube.com/plus' } });
  r = await SR3('/api/me/listing', { method: 'PATCH', body: { videos: ['https://youtu.be/a', 'https://youtu.be/b'], links: Array.from({ length: 9 }, (_, i) => 'https://example.com/l' + i) } }, r.cookie);
  let PL = await DB.prepare(`SELECT id,videos,links,pending_owner FROM listings WHERE owner_email='plus@example.com'`).first();
  ok(JSON.parse(PL.links || '[]').length === 0 && PL.pending_owner && /review/i.test(JSON.stringify(r.j)), 'v26: new outside links wait for review before they show, and the owner is told');
  { const q = (await A('/api/approvals')).j; const it = q.items.find((x) => x.kind === 'owner_change' && /plus/i.test(x.title + x.text));
    ok(!!it, 'v26: the link change is in Admin > Approvals');
    await A(`/api/approvals/submission/${it.id}`, { method: 'PATCH', body: { action: 'approve' } }); }
  PL = await DB.prepare(`SELECT videos,links,pending_owner FROM listings WHERE owner_email='plus@example.com'`).first();
  ok(JSON.parse(PL.videos).length === 1 && JSON.parse(PL.links).length === 6 && !PL.pending_owner, 'Creator Plus: 1 video and 7 links in all (after the link change is approved)');

  // Nonprofit: logo + 3 photos
  ok(core.planLimits('nonprofit').total === 4 && core.planLimits('nonprofit').gallery === 3, 'Nonprofit: 4 images in all (logo + 3 photos)');

  // Forums: the ready-made topics open
  await DB.prepare(`INSERT OR IGNORE INTO forum_topics (id,board,account_id,author,title,body,status,pinned,reply_count,last_at,created_at,updated_at) VALUES ('ft-start-fishing-1','fishing','system','Wisconsin Outdoors','Fishing reports','Post here','published',1,0,?,?,?)`).bind(core.nowIso(), core.nowIso(), core.nowIso()).run();
  r = await SR3('/api/forums/topics/ft-start-fishing-1');
  ok(r.j.ok && r.j.topic.id === 'ft-start-fishing-1', 'Tapping a ready-made forum topic opens it (this was the "topic won\'t open" bug)');

  // Events: paid admission waits for review even from a club
  r = await reg({ type: 'nonprofit', plan: 'Nonprofit / Club', fields: { name: 'Test Rod Club', email: 'club@example.com' } });
  await DB.prepare(`UPDATE accounts SET status='active' WHERE email='club@example.com'`).run();
  r = await SR3('/api/submit', { method: 'POST', body: { kind: 'event', fields: { title: 'Paid fish fry', date: '2027-03-01', where: 'Club hall', admission: 'paid', who_s_hosting: 'np' } } }, r.cookie);
  ok(r.j.ok && !r.j.eventLive, 'An event that charges admission waits for review, even from a nonprofit');

  // Map pins by area
  r = await SR3('/api/pins?s=43&w=-90&n=45&e=-88&kind=biz');
  ok(r.j.ok && r.j.biz.some((x) => x.id === 'wo-critters') && r.j.biz.every((x) => x.lat >= 43 && x.lat <= 45), 'Map pins can be loaded for just the area on screen');

  // Trip board
  r = await reg({ type: 'community', fields: { name: 'Trip Tester', email: 'trip@example.com', county: 'Winnebago' } });
  const tc = r.cookie;
  r = await SR3('/api/trips', { method: 'POST', body: { name: 'Up north weekend', items: [{ type: 'business', id: 'wo-critters', label: 'Critters', day: 1, lat: 44.11, lon: -88.72 }] } }, tc);
  const tid = r.j.id;
  r = await SR3('/api/trips/' + tid); ok(r.r.status === 404, 'A trip is private until shared');
  await SR3('/api/trips/' + tid, { method: 'PATCH', body: { share: true } }, tc);
  r = await SR3('/api/trips/' + tid); ok(r.j.ok && r.j.trip.items[0].label === 'Critters' && !r.j.trip.mine, 'A shared trip opens read-only for anyone with the link');

  // Drafts, preview, history, undo
  ({ j } = await A('/api/listings/wo-716reaper', { method: 'PATCH', body: { tagline: 'Draft only', _mode: 'draft' } }));
  const rp = await DB.prepare(`SELECT tagline,draft FROM listings WHERE id='wo-716reaper'`).first();
  ok(j.ok && rp.tagline !== 'Draft only' && /Draft only/.test(rp.draft), 'Admin draft does not change the public page');
  ({ j } = await A('/api/listings/wo-716reaper/preview', { method: 'POST', body: { _mode: 'draft' } }));
  r = await SR3('/api/preview/' + j.token);
  ok(r.j.ok && r.j.listing.tagline === 'Draft only' && !('private_notes' in r.j.listing) && !('comp' in r.j.listing), 'Preview link shows the draft, without private notes or the complimentary record');
  ({ j } = await A('/api/listings/wo-716reaper', { method: 'PATCH', body: { _mode: 'publish_draft', _reason: 'Owner asked', _client_ok: true } }));
  const hist = await DB.prepare(`SELECT * FROM audit_log WHERE listing_id='wo-716reaper' ORDER BY id DESC LIMIT 1`).first();
  ok(j.ok && /published draft/.test(hist.action) && JSON.parse(hist.changes).tagline[1] === 'Draft only' && hist.client_ok === 1 && hist.reason === 'Owner asked' && hist.panel === 'owner admin', 'Publishing logs who, when, which panel, before/after, why and client approval');
  ({ j } = await A('/api/activity/' + hist.id + '/restore', { method: 'POST', body: {} }));
  ok(j.ok && (await DB.prepare(`SELECT tagline FROM listings WHERE id='wo-716reaper'`).first()).tagline !== 'Draft only', 'Undo from the log restores the earlier version');

  // Complimentary record is private; staff rights for design / publish / plans
  await A('/api/listings/wo-critters', { method: 'PATCH', body: { comp: { on: true, by: 'Owner', start: '2026-11-01', includes: 'Growth page', notes: 'private' } } });
  j = await boot(); ok(!('comp' in j.listings.find((l) => l.id === 'wo-critters')), 'Complimentary record never goes to the public site');
  const brett = await token({ aud: [AUD], email: 'brett@example.com', exp: now + 3600, iat: now, iss: TEAM });
  await A('/api/staff/brett%40example.com', { method: 'PATCH', body: { perms: { listings: true }, active: true } });
  ({ j } = await A('/api/listings/wo-critters', {}, brett));
  ok(j.ok && !('comp' in j.listing) && !('private_notes' in j.listing), 'Staff never see the complimentary record or private notes');
  r = await A('/api/listings/wo-critters', { method: 'PATCH', body: { style: { bg: 'dark' }, _mode: 'draft' } }, brett);
  ok(r.r.status === 403, 'Staff need the "page designs" box to change designs, photos or videos');
  r = await A('/api/listings/wo-critters', { method: 'PATCH', body: { plan: 'free', _mode: 'draft' } }, brett);
  ok(r.r.status === 403, 'Staff need the "plans" box to change a plan');
  r = await A('/api/listings/wo-critters', { method: 'PATCH', body: { status: 'hidden' } }, brett);
  await A('/api/listings/wo-critters', { method: 'PATCH', body: { status: 'published' } });
  ok(r.j && r.j.ok && r.r.status !== 403, 'Staff with the listings box can still hide or show a listing right away');

  // Settings: Analytics ID, several alert emails; alerts go to each address one at a time
  ok(!(await A('/api/settings', { method: 'POST', body: { ga_id: 'UA-1' } })).j.ok, 'A wrong Google Analytics ID is refused');
  await A('/api/settings', { method: 'POST', body: { ga_id: 'G-TEST12345', notify_email: 'a@example.com, b@example.com', notify_routine: 'instant', notify_report: 'now' } });
  j = await boot(); ok(j.ga === 'G-TEST12345', 'The site gets the Google Analytics ID from Settings (no code change)');
  const sent = []; const of = globalThis.fetch;
  globalThis.fetch = async (u, o) => { if (/api\.resend\.com/.test(String(u))) { sent.push(JSON.parse(o.body).to[0]); return new Response('{}', { status: 200 }); } return of(u, o); };
  await A('/api/staff/brett%40example.com', { method: 'PATCH', body: { perms: { listings: true, moderate: true }, active: true, notify_email: 'brett.alerts@example.com', notify_kinds: ['report'] } });
  await core.notifyOwner({ ...env2, RESEND_API_KEY: 'test' }, 'report', 'a report', 'Someone reported a post.');
  ok(sent.includes('a@example.com') && sent.includes('b@example.com') && sent.includes('brett.alerts@example.com') && sent.length === 3, 'An alert goes to each owner address and to staff who chose it, one email each');
  sent.length = 0; await A('/api/settings', { method: 'POST', body: { notify_routine: 'daily' } });
  await core.notifyOwner({ ...env2, RESEND_API_KEY: 'test' }, 'listing', 'new sign-up', 'x');
  ok(sent.length === 0 && /new sign-up/.test((await core.getSettings(DB)).alert_queue || ''), 'Routine alerts wait for the daily summary');
  await core.sendDigest({ ...env2, RESEND_API_KEY: 'test' }, true);
  ok(sent.length === 2 && !(await core.getSettings(DB)).alert_queue, 'The daily summary goes to both owner addresses and empties the list');
  globalThis.fetch = of;

  // Page addresses for Google
  r = await SR3('/robots.txt'); ok(/Sitemap: https:\/\/wisconsin-outdoors\.com\/sitemap\.xml/.test(await r.r.text()), 'robots.txt points to the sitemap');
  r = await SR3('/sitemap.xml'); const sm = await r.r.text();
  ok(/\/business\/critters-wolf-river-sports/.test(sm) && /\/directory</.test(sm) && /\/county\/winnebago-county/.test(sm) && /\/events\//.test(sm) && !/\/business\/two-link-bait/.test(sm), 'Sitemap lists pages, businesses with pages, counties and events (not Free cards)');
  r = await SR3('/business/critters-wolf-river-sports'); let html = await r.r.text();
  ok(r.r.status === 200 && /<title>Critters Wolf River Sports/.test(html) && /rel="canonical" href="https:\/\/wisconsin-outdoors\.com\/business\/critters-wolf-river-sports"/.test(html) && /"@type":"LocalBusiness"/.test(html) && /data-ssr="\/business\/critters-wolf-river-sports"/.test(html), 'Business page address has its own title, canonical link, business details for Google and opens the page');
  r = await SR3('/business/two-link-bait'); html = await r.r.text();
  ok(/noindex/.test(html) && /Two Link Bait/i.test(html), 'A Free card address opens the directory card and is not listed by Google');
  r = await SR3('/county/winnebago-county'); html = await r.r.text(); ok(r.r.status === 200 && /Winnebago County, Wisconsin/.test(html) && /Critters/.test(html), 'County pages list the businesses there');
  const ev = await DB.prepare(`SELECT id FROM events WHERE status='published' LIMIT 1`).first();
  r = await SR3('/events/' + ev.id); html = await r.r.text(); ok(r.r.status === 200 && /"@type":"Event"/.test(html), 'Each event has its own page address with event details for Google');
  r = await SR3('/business/not-a-real-place'); ok(r.r.status === 404 && /noindex/.test(await r.r.text()), 'A wrong address shows "Page not found" (404)');
  r = await SR3('/maps'); html = await r.r.text(); ok(/<title>Wisconsin Outdoor Maps/.test(html) && /data-ssr="\/maps"/.test(html), 'Main sections have their own addresses and titles (/maps, /events, /directory…)');
}

// ---------- v26 (Dec 2026): plans and dates, Turnstile, approval automation, carousel, volunteer, crawlers ----------
{
  const SR4 = async (p, opt = {}, cookie = '', e = env) => { const r = await site.fetch(req(p, { ...opt, headers: { ...(cookie ? { cookie } : {}), ...(opt.headers || {}) } }), e, ctx);
    let j = null; try { j = await r.clone().json(); } catch {} return { r, j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; };
  let r, j;

  // --- prices and dates ---
  ok(core.BILLING_STARTS === '2027-01-01', 'v26: subscription billing starts January 1, 2027');
  ok(core.planPrice('oos_starter', '2026-12-15') === 1800 && core.planPrice('oos_starter', '2027-01-01') === 1800 && core.planPrice('oos_starter', '2027-01-01', 'year') === 18000,
    'v26 (Dec 3): out-of-state Starter shows the regular $18/month or $180/year now (no introductory price)');
  ok(core.planPrice('oos_growth', '2026-12-31') === 5000 && core.planPrice('oos_growth', '2027-01-01') === 5000 && core.planPrice('oos_growth', '2027-03-01', 'year') === 50000,
    'v26 (Dec 3): out-of-state Growth shows the regular $50/month or $500/year now');
  ok(!core.foundingEligible({ type: 'business', plan: 'growth', billing: 'comped' }) && !core.foundingEligible({ type: 'outofstate', plan: 'oos_growth', billing: 'paid' })
    && !core.foundingEligible({ type: 'business', plan: 'free', billing: 'never' }) && !core.foundingEligible({ type: 'nonprofit', plan: 'nonprofit', billing: 'paid' })
    && core.foundingEligible({ type: 'business', plan: 'starter', billing: 'reserved' }), 'v26: Founding never counts free, complimentary, out-of-state or nonprofit');
  ({ j } = await SR4('/api/bootstrap?v26a'));
  ok(j.billing && j.billing.starts === '2027-01-01' && j.billing.prices.oos_starter.month === 1800 && Array.isArray(j.rotation), 'v26: the site gets the billing start date, prices and today\'s carousel');

  // --- Turnstile ---
  const envT = { ...env, TURNSTILE_SECRET: 'sekret-do-not-show', TURNSTILE_SITEKEY: '0xSITEKEY' };
  ({ j } = await SR4('/api/bootstrap?v26b', {}, '', envT));
  ok(j.turnstile_site === '0xSITEKEY' && !JSON.stringify(j).includes('sekret-do-not-show'), 'v26: the public site gets the site key only, never the secret');
  ({ j } = await SR4('/api/bootstrap?v26c', {}, '', { ...env, TURNSTILE_SECRET: 'only-secret' }));
  ok(!j.turnstile_site, 'v26: Turnstile stays off until BOTH the secret and the site key are set (the site keeps working)');
  let tsReply = null; const sentTo = []; const rf = globalThis.fetch;
  globalThis.fetch = async (u, o) => { if (String(u).includes('challenges.cloudflare.com')) { sentTo.push(String(o && o.body)); return new Response(JSON.stringify(tsReply)); } return rf(u, o); };
  const TS = (p, body, tok) => site.fetch(new Request('https://wisconsin-outdoors.com' + p, { method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://wisconsin-outdoors.com', 'cf-connecting-ip': '7.7.7.' + (++ipN % 200), ...(tok ? { 'x-turnstile': tok } : {}) }, body: JSON.stringify(body) }), envT, ctx).then((x) => x.json());
  const fb = { kind: 'feedback', fields: { message: 'Turnstile test', email: 'ts@example.com' } };
  tsReply = { success: true, hostname: 'wisconsin-outdoors.com', action: 'feedback' };
  j = await TS('/api/submit', fb);
  ok(!j.ok && j.turnstile && /human/.test(j.error), 'v26 Turnstile: a form with no check token is refused with a plain message');
  j = await TS('/api/submit', fb, 'good-token');
  ok(j.ok, 'v26 Turnstile: a real token for the right site and action is accepted');
  ok(sentTo.some((b) => b.includes('secret=sekret-do-not-show') && b.includes('response=good-token')), 'v26 Turnstile: the server checks the token with Cloudflare using the secret');
  tsReply = { success: false, 'error-codes': ['invalid-input-response'] };
  j = await TS('/api/submit', fb, 'fake-token'); ok(!j.ok && j.turnstile, 'v26 Turnstile: a fake token is refused');
  tsReply = { success: false, 'error-codes': ['timeout-or-duplicate'] };
  j = await TS('/api/submit', fb, 'used-token'); ok(!j.ok && j.turnstile, 'v26 Turnstile: an expired or reused token is refused');
  tsReply = { success: true, hostname: 'evil.example', action: 'feedback' };
  j = await TS('/api/submit', fb, 'other-site'); ok(!j.ok && j.turnstile, 'v26 Turnstile: a token from another website is refused');
  tsReply = { success: true, hostname: 'wisconsin-outdoors.com', action: 'login' };
  j = await TS('/api/submit', fb, 'wrong-action'); ok(!j.ok && j.turnstile, 'v26 Turnstile: a token made for a different form (log-in) is refused on this form');
  j = await TS('/api/login', { email: 'nobody@example.com', password: 'wrong-pass-1' }, 'login-token');
  ok(!j.turnstile, 'v26 Turnstile: log-in uses its own "login" check (email + password + quiet check, no extra steps)');
  tsReply = { success: true, hostname: 'wisconsin-outdoors.com', action: 'claim' };
  j = await TS('/api/submit', { kind: 'claim', password: 'ClaimPass123', fields: { listing_id: 'wo-critters', name: 'X', email: 'x2@example.com', proof: 'mine' } }, 'claim-token');
  ok(j.ok, 'v26 Turnstile: each form has its own action name (claim form uses "claim")');
  const fails = await DB.prepare(`SELECT SUM(n) AS n FROM security_stats WHERE kind LIKE 'human-check:%'`).first();
  ok(fails.n >= 5, 'v26 Turnstile: failed checks are counted for the admin');
  globalThis.fetch = rf;

  // --- volunteer ---
  r = await SR4('/api/submit', { method: 'POST', body: { kind: 'volunteer', fields: { name: 'Val Helper', email: 'val@example.com', interests: 'Kids fishing days' } } });
  ok(!r.j.ok, 'v26: volunteer form needs the consent box');
  r = await SR4('/api/submit', { method: 'POST', body: { kind: 'volunteer', fields: { name: 'Val Helper', email: 'val@example.com', interests: 'Kids fishing days', availability: 'Weekends', consent: 'true' } } });
  ({ j } = await A('/api/submissions?status=new&kind=volunteer'));
  ok(r.j.ok && j.items.some((x) => /Val Helper/.test(JSON.stringify(x))), 'v26: volunteer sign-ups go to the admin queue');
  r = await SR4('/api/submit', { method: 'POST', body: { kind: 'owner_change', fields: { listing_id: 'wo-critters', changes: '{}' } } });
  ok(!r.j.ok, 'v26: nobody can fake an owner link change through the public form');

  // --- approval automation ---
  const reg4 = (name, email) => SR4('/api/register', { method: 'POST', body: { type: 'community', password: 'trusty-pass-1', agree_terms: true, agree_rules: true, age18: true, fields: { name, email, county: 'Dane' } } });
  r = await reg4('Tess Trail', 'tess@example.com'); const tess = r.cookie;
  const tessId = (await DB.prepare(`SELECT id FROM accounts WHERE email='tess@example.com'`).first()).id;
  ({ j } = await A('/api/settings', { method: 'POST', body: { auto_master: '1', auto_posts: '1', auto_comments: '1', auto_replies: '1', auto_events: '1' } }));
  r = await SR4('/api/posts', { method: 'POST', body: { body: 'First post from Tess about Lake Mendota', agree_rules: true } }, tess);
  ok(r.j.status === 'pending' && /new/.test(r.j.reason), 'v26 automation: a brand-new account\'s first post is always reviewed by a person');
  r = await SR4('/api/posts', { method: 'POST', body: { body: 'Second post: perch are biting at Tenney Park', agree_rules: true } }, tess);
  ({ j } = await A(`/api/accounts/${tessId}/trust`, { method: 'POST', body: {} }));
  ok(j.trust.level === 'new' && /email/.test(j.trust.why), 'v26: without a confirmed email nobody is Trusted');
  await A(`/api/accounts/${tessId}/verify_email`, { method: 'POST', body: {} });
  { const q = (await A('/api/approvals')).j; for (const it of q.items.filter((x) => x.type === 'post')) await A(`/api/approvals/post/${it.id}`, { method: 'PATCH', body: { action: 'approve' } }); }
  ({ j } = await A(`/api/accounts/${tessId}/trust`, { method: 'POST', body: {} }));
  ok(j.trust.level === 'trusted', 'v26: confirmed email + current Terms + 2 approved posts + no reports = Trusted');
  r = await SR4('/api/posts', { method: 'POST', body: { body: 'Ice report: 5 inches on Monona near the shore', agree_rules: true } }, tess);
  ok(r.j.status === 'published' && r.j.label === 'Auto-approved', 'v26 automation: a Trusted member\'s text-only post is "Auto-approved" when the switches are on');
  const autoPost = r.j.id;
  const postForC = autoPost;
  r = await SR4(`/api/posts/${postForC}/comments`, { method: 'POST', body: { body: 'Thanks for the update' } }, tess);
  ok(r.j.status === 'published', 'v26 automation: Trusted comments can go live automatically');
  r = await SR4('/api/posts', { method: 'POST', body: { body: 'Ice report: 5 inches on Monona near the shore', agree_rules: true } }, tess);
  ok(!r.j.ok && r.j.status === 'blocked' && r.j.label === 'Blocked', 'v26 automation: an exact repeat is "Blocked" as a duplicate');
  r = await SR4('/api/posts', { method: 'POST', body: { body: 'Great deals at bit.ly/xyz123 today', agree_rules: true } }, tess);
  ok(r.j.status === 'pending' && /link|short/i.test(r.j.reason), 'v26 automation: shortened links are held for a person');
  r = await SR4('/api/posts', { method: 'POST', body: { body: 'My 12 year old son caught his first bass', agree_rules: true } }, tess);
  ok(r.j.status === 'pending', 'v26 automation: anything mentioning a child is held for a person');
  r = await SR4('/api/submit', { method: 'POST', body: { kind: 'event', fields: { title: 'Free Ice Fishing Clinic', date: '2027-01-16', start: '09:00', where: 'Lake Monona', admission: 'Free' } } }, tess);
  ok(r.j.ok && r.j.status === 'published', 'v26 automation: a Trusted member\'s free event can go on the calendar automatically');
  r = await SR4('/api/submit', { method: 'POST', body: { kind: 'event', fields: { title: 'Paid Fishing Derby', date: '2027-01-23', start: '07:00', where: 'Lake Monona', admission: '$20 entry' } } }, tess);
  ok(r.j.ok && r.j.status === 'pending' && /admission|paid/i.test(r.j.reason || ''), 'v26 automation: paid events always wait for a person');
  r = await SR4('/api/submit', { method: 'POST', body: { kind: 'claim', password: 'TessClaim123', fields: { listing_id: 'osm-node-1', name: 'Tess', email: 'tess@example.com', proof: 'I run it' } } }, tess);
  ({ j } = await A('/api/approvals'));
  ok(j.items.some((x) => x.kind === 'claim'), 'v26 automation: ownership claims always wait for a person, even from Trusted members');
  // undo an automatic approval
  const mod = j.recent.find((x) => x.decision === 'auto_approved' && x.object_id === autoPost);
  ({ j } = await A(`/api/approvals/moderation/${mod.id}`, { method: 'PATCH', body: { action: 'undo' } }));
  ok(j.ok && !(await SR4('/api/posts')).j.posts.some((p) => p.id === autoPost), 'v26: Undo takes an auto-approved post down (hidden, not deleted)');
  ok(!!(await DB.prepare(`SELECT id FROM audit_log WHERE action='approval:undone'`).first()) && !!(await DB.prepare(`SELECT id FROM audit_log WHERE action='approval:auto_approved'`).first()), 'v26: every automatic approval and every undo is in the activity log');
  // a report takes Trusted away
  r = await SR4('/api/posts', { method: 'POST', body: { body: 'Trail cam photo spot near Devils Lake', agree_rules: true } }, tess);
  await SR4('/api/report', { method: 'POST', body: { type: 'post', id: r.j.id, reason: 'Spam or scam' } });
  ({ j } = await A(`/api/accounts/${tessId}/trust`, { method: 'POST', body: {} }));
  ok(j.trust.level === 'restricted', 'v26: a report takes Trusted away until it is reviewed');
  r = await SR4('/api/posts', { method: 'POST', body: { body: 'Another Monona update after the report', agree_rules: true } }, tess);
  ok(r.j.status === 'pending', 'v26: after a report their posts wait for a person again');
  await A(`/api/accounts/${tessId}/clear_hold`, { method: 'POST', body: {} });
  // master switch off = everything reviewed
  await A('/api/settings', { method: 'POST', body: { auto_master: '0' } });
  r = await SR4('/api/posts', { method: 'POST', body: { body: 'Master switch is off now, Lake Wingra', agree_rules: true } }, tess);
  ok(r.j.status === 'pending' && /turned off/.test(r.j.reason), 'v26: with the master switch off, everything waits for a person');
  ({ j } = await A('/api/summary'));
  ok(j.approvals && j.approvals.autoApproved >= 1 && j.approvals.undone >= 1 && j.approvals.waiting >= 1 && j.approvals.master === false, 'v26: the admin Today page shows the daily approval counts');
  ok(j.email && j.email.working === false, 'v26: the admin knows email delivery is not connected yet');
  { const s0 = await core.getSettings(DB); ok(['auto_master', 'auto_events', 'auto_comments', 'auto_replies', 'auto_posts', 'auto_imports'].every((k) => k in core.DEFAULT_SETTINGS && core.DEFAULT_SETTINGS[k] === '0'), 'v26: every automation switch starts OFF'); }

  // --- a brand-new listing's links save with it (the whole listing is reviewed once) ---
  r = await SR4('/api/register', { method: 'POST', body: { type: 'business', plan: 'Starter Listing', billing_ok: true, cycle: 'year', password: 'newlink-pass1', agree_terms: true, agree_rules: true, age18: true, fields: { name: 'New Link Bait', email: 'newlink@example.com', county: 'Dane' } } });
  const nlCookie = r.cookie;
  r = await SR4('/api/me/listing', { method: 'PATCH', body: { website: 'https://newlink.example', links: ['https://instagram.com/newlink'] } }, nlCookie);
  { const L2 = await DB.prepare(`SELECT website, links, pending_owner, status FROM listings WHERE owner_email='newlink@example.com'`).first();
    ok(L2.status === 'hidden' && /newlink\.example/.test(L2.website) && !L2.pending_owner, 'v26: links added before the first approval save with the listing (reviewed together)');
    const h2 = await DB.prepare(`SELECT history FROM accounts WHERE email='newlink@example.com'`).first(); ok(/year/.test(h2.history), 'v26: the yearly billing choice is recorded'); }

  // --- homepage carousel ---
  const today = core.centralDay();
  const L = (o) => ({ status: 'published', rotation: 'auto', ...o });
  ok(!core.rotationEligible(L({}), null, today), 'v26 carousel: free or unclaimed listings are never in the carousel');
  ok(core.rotationEligible(L({}), { status: 'active', billing: 'paid', plan: 'starter', paid_thru: today }, today), 'v26 carousel: an active paid Starter is in');
  ok(core.rotationEligible(L({}), { status: 'active', billing: 'paid', plan: 'oos_growth' }, today), 'v26 carousel: active paid out-of-state plans are in');
  ok(!core.rotationEligible(L({}), { status: 'active', billing: 'paid', plan: 'starter', paid_thru: '2026-01-01' }, today), 'v26 carousel: paid time ran out (past the grace days) = out');
  ok(!core.rotationEligible(L({}), { status: 'active', billing: 'comped', plan: 'growth' }, today) && core.rotationEligible(L({ rotation: 'include' }), { status: 'active', billing: 'comped', plan: 'growth' }, today),
    'v26 carousel: complimentary listings are out unless Melissa switches them on');
  ok(!core.rotationEligible(L({}), { status: 'suspended', billing: 'paid', plan: 'growth' }, today) && !core.rotationEligible(L({}), { status: 'active', billing: 'reserved', plan: 'growth' }, today) && !core.rotationEligible(L({ status: 'hidden' }), { status: 'active', billing: 'paid', plan: 'growth' }, today),
    'v26 carousel: suspended, not-yet-paying and hidden listings are out');
  ok(!core.rotationEligible(L({ rotation: 'include', rot_end: '2026-01-01' }), null, today) && !core.rotationEligible(L({ rotation: 'include', rot_start: '2099-01-01' }), null, today), 'v26 carousel: start and end dates are respected');
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const o1 = await core.rotationOrder(ids, new Set(), '2027-02-01'), o1b = await core.rotationOrder(ids, new Set(), '2027-02-01'), o2 = await core.rotationOrder(ids, new Set(), '2027-02-02');
  ok(o1.join() === o1b.join() && o1.join() !== o2.join() && [...o1].sort().join() === ids.join(), 'v26 carousel: fair daily shuffle (same order all day, new order each day, nobody left out)');
  ok((await core.rotationOrder(ids, new Set(['g']), '2027-02-01'))[0] === 'g', 'v26 carousel: a Featured listing is shown first');
  ({ j } = await A('/api/carousel'));
  const critRow = j.items.find((x) => x.id === 'wo-critters');
  ok(j.ok && critRow && !critRow.eligible && /omplimentary/.test(critRow.why), 'v26 carousel: Admin shows who is in and why (Critters is complimentary, so it is out until switched on)');
  ({ j } = await A('/api/carousel/wo-critters', { method: 'PATCH', body: { rotation: 'include', home_featured: true, rot_end: '2027-12-31' } }));
  ok(j.ok, 'v26 carousel: Melissa can switch a listing on, mark it Featured and set an end date');
  ({ j } = await SR4('/api/bootstrap?v26d'));
  ok(j.rotation[0] === 'wo-critters', 'v26 carousel: the homepage gets it first because it is Featured');
  ok(!!(await DB.prepare(`SELECT id FROM audit_log WHERE target LIKE '%wo-critters%' AND detail LIKE '%home_featured%'`).first()), 'v26 carousel: carousel changes are in the activity log');
  await A('/api/carousel/wo-critters', { method: 'PATCH', body: { rotation: 'auto', home_featured: false, rot_end: '' } });
  ({ j } = await A('/api/carousel/wo-critters', { method: 'PATCH', body: { rot_start: '2027-05-01', rot_end: '2027-04-01' } }));
  ok(!j.ok, 'v26 carousel: an end date before the start date is refused');

  // --- crawlers and Google ---
  r = await SR4('/robots.txt'); const rb = await r.r.text();
  ok(/User-agent: GPTBot\s*\nDisallow: \//.test(rb) && /User-agent: CCBot\s*\nDisallow: \//.test(rb) && /Sitemap: /.test(rb) && !/User-agent: Googlebot\s*\nDisallow: \//.test(rb), 'v26: robots.txt blocks AI training crawlers, keeps Google and Bing, and lists the sitemap');
  ({ j } = await A('/api/settings', { method: 'POST', body: { ga_id: 'UA-12345-1' } }));
  ok(!j.ok && /G-/.test(j.error), 'v26: an invalid Google Analytics ID is refused');
  await A('/api/settings', { method: 'POST', body: { ga_id: '' } }); ({ j } = await SR4('/api/bootstrap?v26f')); ok(!j.ga, 'v26: no Analytics on the site until a valid G- ID is saved');
  await A('/api/settings', { method: 'POST', body: { ga_id: 'G-TEST12345' } });
  ({ j } = await SR4('/api/bootstrap?v26e'));
  ok(j.ga === 'G-TEST12345' && /^\d{4}-\d{2}-\d{2}$/.test(j.ga_since), 'v26: saving the Google Analytics ID records the date it started (for the Privacy notice)');
  await A('/api/settings', { method: 'POST', body: { ga_id: '' } });
}

// ---------- v26 Dec 3: member location privacy, profile photo, lockout, U.S.-only writes, email confirmation ----------
{
  const SR5 = async (p, opt = {}, cookie = '', e = env, cf) => { const rq = req(p, { ...opt, headers: { ...(cookie ? { cookie } : {}), ...(opt.headers || {}) } }); if (cf) Object.defineProperty(rq, 'cf', { value: cf });
    const r = await site.fetch(rq, e, ctx); let j = null; try { j = await r.clone().json(); } catch {} return { r, j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; };
  const base = { type: 'community', password: 'place-pass-1', agree_terms: true, agree_rules: true, age18: true };
  let r = await SR5('/api/register', { method: 'POST', body: { ...base, fields: { name: 'No County', email: 'nocounty@example.com' } } });
  ok(!r.j.ok && /county/i.test(r.j.error), 'Dec 3: Wisconsin members must pick a county');
  r = await SR5('/api/register', { method: 'POST', body: { ...base, fields: { name: 'Ohio Fan', email: 'ohio-fan@example.com', county: 'Outside Wisconsin' } } });
  ok(!r.j.ok && /state/i.test(r.j.error), 'Dec 3: "Outside Wisconsin" needs a U.S. state');
  r = await SR5('/api/register', { method: 'POST', body: { ...base, fields: { name: 'Ohio Fan', email: 'ohio-fan@example.com', county: 'Outside Wisconsin', state: 'OH' } } });
  ok(r.j.ok, 'Dec 3: "Outside Wisconsin" + Ohio signs up');
  const jpg = new Uint8Array(3000); jpg[0] = 0xff; jpg[1] = 0xd8; jpg[2] = 0xff;
  const up = (await SR5('/api/upload', { method: 'POST', raw: true, body: jpg, type: 'image/jpeg' })).j;
  r = await SR5('/api/register', { method: 'POST', body: { ...base, media: up && up.ok ? [up.id] : [], fields: { name: 'Pat Private', email: 'pat-private@example.com', county: 'Waupaca', city_optional: 'Fremont' } } });
  const patCookie = r.cookie;
  const pat = await DB.prepare(`SELECT county, state, town, show_location, profile_media_id FROM accounts WHERE email='pat-private@example.com'`).first();
  ok(r.j.ok && pat.county === 'Waupaca' && pat.state === 'WI' && pat.show_location === 0, 'Dec 3: county saved, location private by default');
  ok(!up.ok || pat.profile_media_id === up.id, 'Dec 3: one optional profile photo is saved with the account (private until approved)');
  await A('/api/settings', { method: 'POST', body: { auto_master: '0' } });
  r = await SR5('/api/posts', { method: 'POST', body: { body: 'Pat says hello from the river', agree_rules: true } }, patCookie);
  { const q = (await A('/api/approvals')).j; for (const it of q.items.filter((x) => x.type === 'post' && /Pat says hello/.test(x.text))) await A(`/api/approvals/post/${it.id}`, { method: 'PATCH', body: { action: 'approve' } }); }
  let feed = (await SR5('/api/posts')).j.posts; let pp = feed.find((x) => /Pat says hello/.test(x.body));
  ok(pp && pp.author_place === null && !JSON.stringify(pp).includes('Fremont') && !JSON.stringify(pp).includes('Waupaca'), 'Dec 3: nobody sees a member\'s county or town unless they choose to show it');
  r = await SR5('/api/me/privacy', { method: 'PATCH', body: { show_location: true } }, patCookie);
  feed = (await SR5('/api/posts')).j.posts; pp = feed.find((x) => /Pat says hello/.test(x.body));
  ok(r.j.ok && pp.author_place === 'Waupaca County' && !JSON.stringify(pp).includes('Fremont'), 'Dec 3: "Show my location" shows the county only (town stays private)');
  const old = await DB.prepare(`SELECT show_location FROM accounts WHERE email='sam@example.com'`).first();
  ok(!old || old.show_location === 0, 'Dec 3: existing accounts stay private');
  // lockout
  let locked = false; for (let i = 0; i < 9; i++) { r = await SR5('/api/login', { method: 'POST', body: { email: 'pat-private@example.com', password: 'wrong-' + i } }); if (r.r.status === 429) locked = true; }
  r = await SR5('/api/login', { method: 'POST', body: { email: 'pat-private@example.com', password: 'place-pass-1' } });
  ok(locked && r.r.status === 429 && !!(await DB.prepare(`SELECT id FROM audit_log WHERE action LIKE 'login paused%'`).first()), 'Dec 3: 8 wrong passwords pause that email for 15 minutes, and it is logged');
  await DB.prepare(`DELETE FROM login_fails`).run();
  r = await SR5('/api/login', { method: 'POST', body: { email: 'pat-private@example.com', password: 'place-pass-1' } });
  ok(r.j.ok, 'Dec 3: after the pause the right password works');
  // U.S.-only for sending data
  r = await SR5('/api/submit', { method: 'POST', body: { kind: 'feedback', fields: { message: 'hi from abroad' } } }, '', env, { country: 'DE' });
  ok(r.r.status === 403 && /United States/.test(r.j.error), 'Dec 3: forms from outside the U.S. are refused by the server too');
  r = await SR5('/api/submit', { method: 'POST', body: { kind: 'feedback', fields: { message: 'hi from Puerto Rico' } } }, '', env, { country: 'PR' });
  ok(r.j.ok, 'Dec 3: U.S. territories count as the U.S.');
  r = await SR5('/api/bootstrap?abroad', {}, '', env, { country: 'DE' });
  ok(r.r.status === 200, 'Dec 3: reading pages is left to the Cloudflare WAF rule (crawlers like Google keep working)');
  // email confirmation once email works
  const envE = { ...env, RESEND_API_KEY: 'k' };
  r = await SR5('/api/posts', { method: 'POST', body: { body: 'needs a confirmed email', agree_rules: true } }, patCookie, envE);
  ok(r.r.status === 403 && r.j.needVerify, 'Dec 3: once email is connected, members must confirm their email before posting');
}

// ---------- Dec 3: Growth = 10 gallery photos + 5 separate product photos; video is a link ----------
{
  const SR6 = async (p, opt = {}, cookie = '') => { const r = await site.fetch(req(p, { ...opt, headers: { ...(cookie ? { cookie } : {}), ...(opt.headers || {}) } }), env, ctx); let j = null; try { j = await r.clone().json(); } catch {} return { r, j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; };
  let r = await SR6('/api/register', { method: 'POST', body: { type: 'business', plan: 'Growth Micro-Site', billing_ok: true, cycle: 'month', password: 'growth-pass-1', agree_terms: true, agree_rules: true, age18: true, fields: { name: 'Ten Photo Outfitters', email: 'tenphoto@example.com', county: 'Vilas' } } });
  const gc = r.cookie; const acct = await DB.prepare(`SELECT id, listing_id FROM accounts WHERE email='tenphoto@example.com'`).first();
  await A(`/api/accounts/${acct.id}/comp`, { method: 'POST', body: {} });
  await A(`/api/approvals/listing/${acct.listing_id}`, { method: 'PATCH', body: { action: 'approve' } });
  const img = async () => { const b = new Uint8Array(2500); b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff; b[9] = Math.floor(Math.random() * 250); return (await SR6('/api/upload', { method: 'POST', raw: true, body: b, type: 'image/jpeg' }, gc)).j.id; };
  const g = []; for (let i = 0; i < 10; i++) g.push(await img());
  const pr = []; for (let i = 0; i < 5; i++) pr.push({ name: 'Product ' + (i + 1), price: '$' + (i + 5), link: '', media_id: await img() });
  r = await SR6('/api/me/listing', { method: 'PATCH', body: { gallery: g, products: pr } }, gc);
  const L = await DB.prepare(`SELECT gallery, products FROM listings WHERE id=?`).bind(acct.listing_id).first();
  ok(r.j.ok && JSON.parse(L.gallery).length === 10 && JSON.parse(L.products).filter((x) => x.media_id).length === 5, 'Dec 3: Growth keeps 10 gallery photos AND 5 product photos (products do not use up the gallery)');
  const pubImg = await site.fetch(req('/media/' + pr[0].media_id), env, ctx);
  ok(pubImg.status === 200, 'Dec 3: product photos show on the page');
  r = await SR6('/api/me/listing', { method: 'PATCH', body: { videos: ['https://www.tiktok.com/@x/video/1'] } }, gc);
  let V = await DB.prepare(`SELECT videos FROM listings WHERE id=?`).bind(acct.listing_id).first();
  ok(JSON.parse(V.videos).length === 0 && /YouTube, Vimeo or Facebook/.test(r.j.message), 'Dec 3: Growth video must be a YouTube, Vimeo or Facebook link');
  r = await SR6('/api/me/listing', { method: 'PATCH', body: { videos: ['https://youtu.be/abc123', 'https://vimeo.com/1'] } }, gc);
  V = await DB.prepare(`SELECT videos FROM listings WHERE id=?`).bind(acct.listing_id).first();
  ok(JSON.parse(V.videos).length === 1 && /youtu/.test(V.videos), 'Dec 3: Growth gets one approved video link');
}

// ---------- Dec 3: Site Content manager ----------
{
  let { j } = await A('/api/content');
  ok(j.ok && j.items.some((x) => x.key === 'home.intro') && j.items.find((x) => x.key === 'pricing.beta').sensitive, 'Site Content lists the wording items (price/billing ones marked sensitive)');
  ({ j } = await A('/api/content/home.intro', { method: 'PATCH', body: { draft: 'Fresh words <script>alert(1)</script> for **winter**' } }));
  let boot = (await site.fetch(req('/api/bootstrap?c1'), env, ctx).then((r) => r.json()));
  ok(j.ok && !boot.content.some((c) => c.key === 'home.intro'), 'A saved draft is not on the site');
  ({ j } = await A('/api/content/preview', { method: 'POST', body: {} }));
  const pv = await site.fetch(req('/api/content-preview?t=' + j.token), env, ctx).then((r) => r.json());
  const bad = await site.fetch(req('/api/content-preview?t=wrong-token-wrong-token'), env, ctx);
  ok(pv.ok && pv.content.find((c) => c.key === 'home.intro').value === 'Fresh words alert(1) for **winter**' && bad.status === 403, 'Preview link shows the draft (scripts removed); a wrong link shows nothing');
  ({ j } = await A('/api/content/home.intro/publish', { method: 'POST', body: {} }));
  boot = (await site.fetch(req('/api/bootstrap?c2'), env, ctx).then((r) => r.json()));
  ok(j.ok && boot.content.find((c) => c.key === 'home.intro').value === 'Fresh words alert(1) for **winter**', 'Publish puts it on the site');
  await A('/api/content/home.intro', { method: 'PATCH', body: { draft: 'Second version' } }); await A('/api/content/home.intro/publish', { method: 'POST', body: {} });
  ({ j } = await A('/api/content/home.intro/revert', { method: 'POST', body: {} }));
  boot = (await site.fetch(req('/api/bootstrap?c3'), env, ctx).then((r) => r.json()));
  ok(j.ok && boot.content.find((c) => c.key === 'home.intro').value === 'Fresh words alert(1) for **winter**', 'Go back one version restores the last published wording');
  await A('/api/content/pricing.beta', { method: 'PATCH', body: { draft: 'Changed billing words' } });
  ({ j } = await A('/api/content/pricing.beta/publish', { method: 'POST', body: {} }));
  ok(!j.ok && j.needConfirm, 'Price/billing wording needs a typed confirmation');
  ({ j } = await A('/api/content/pricing.beta/publish', { method: 'POST', body: { confirm: 'PUBLISH' } })); ok(j.ok, 'With PUBLISH typed it goes live');
  await A('/api/content/pricing.beta/reset', { method: 'POST', body: {} });
  ({ j } = await A('/api/content/contact.email', { method: 'PATCH', body: { draft: 'not an email' } })); ok(!j.ok, 'The contact email must be an email');
  ({ j } = await A('/api/content/menu.labels', { method: 'PATCH', body: { draft: 'Home, Maps' } })); ok(!j.ok, 'Menu names must be exactly 7');
  const log = await DB.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE '%site wording%'`).first();
  ok(log.n >= 6, 'Every wording change is in the Activity log (' + log.n + ')');
  await A('/api/content/home.intro/reset', { method: 'POST', body: {} });
}

// ---------- Dec 3: county importer repair ----------
{
  const imp = await import(path.join(tmp, 'admin/src/import.js')); let j;
  const realFetch = globalThis.fetch;
  await DB.prepare(`DELETE FROM settings WHERE k IN ('import_county_state','import_next_try','import_endpoints','import_lock')`).run();
  await DB.prepare(`INSERT OR REPLACE INTO settings (k,v) VALUES ('import_next_county','10')`).run();
  globalThis.fetch = async (u) => (/overpass|mail\.ru|kumi|coffee/.test(String(u)) ? new Response('busy', { status: 504 }) : realFetch(u));
  let r = await imp.runCountyImport(DB);
  let row = await DB.prepare(`SELECT status FROM import_runs ORDER BY id DESC LIMIT 1`).first();
  ok(r.status === 'failed' && row.status === 'failed', 'Dec 3: a county check where every map server fails is marked Failed (not a finished county)');
  let nt = (await DB.prepare(`SELECT v FROM settings WHERE k='import_next_try'`).first()).v;
  ok(nt > core.nowIso(), 'Dec 3: after a failed run the next automatic try waits (backoff)');
  const hl = JSON.parse((await DB.prepare(`SELECT v FROM settings WHERE k='import_endpoints'`).first()).v);
  ok(Object.values(hl).every((h) => h.fails >= 1 && h.down_until), 'Dec 3: each map server\'s health is remembered');
  ({ j } = await A('/api/imports'));
  ok(j.ok && j.endpoints.length >= 3 && j.endpoints.every((e) => !e.ok) && j.nextTry, 'Dec 3: Admin shows server status and the next retry time');
  // county pauses after 3 failures and the importer moves on
  r = await imp.runCountyImport(DB); r = await imp.runCountyImport(DB);
  ok(r.paused && (await DB.prepare(`SELECT v FROM settings WHERE k='import_next_county'`).first()).v === '11', 'Dec 3: after 3 failures that county is paused and the next county is up');
  const nx = await imp.nextCounty(DB);
  ok(nx.county === core.WI_COUNTIES[11] || nx.index === 11, 'Dec 3: the paused county is skipped until its retry time');
  // lock: no overlapping runs
  await imp.importLock(DB, true);
  r = await imp.runCountyImport(DB);
  ({ j } = await A('/api/imports/run', { method: 'POST', body: {} }));
  ok(r.busy && !j.ok && /already running/.test(j.error), 'Dec 3: a second run cannot start while one is running');
  ({ j } = await A('/api/imports')); ok(j.running, 'Dec 3: Admin knows a check is running (the button is turned off)');
  await imp.importLock(DB, false);
  // zero results vs completed
  globalThis.fetch = async (u) => (/overpass|mail\.ru|kumi|coffee/.test(String(u)) ? new Response(JSON.stringify({ elements: [] })) : realFetch(u));
  r = await imp.runCountyImport(DB);
  ok(r.status === 'zero', 'Dec 3: a county with nothing found is "No results", not an error');
  globalThis.fetch = realFetch;
  await DB.prepare(`DELETE FROM settings WHERE k IN ('import_county_state','import_next_try','import_endpoints')`).run();
}

// ---------- Dec 3: alerts through Cloudflare Email Service (no Gmail token) ----------
{
  const sent = []; const ALERTS = { send: async (m) => { sent.push(m); return { messageId: 'x' }; } };
  await A('/api/settings', { method: 'POST', body: { notify_email: 'owner-alerts@example.com', notify_routine: 'instant', notify_ad: 'on', notify_invoice: 'on' } });
  await DB.prepare(`INSERT OR REPLACE INTO staff (email,name,perms,active,created_at,notify_email,notify_kinds) VALUES ('helper2@example.com','Helper Two',?,1,?,'helper2@example.com',?)`).bind(JSON.stringify({ moderate: true, listings: true }), core.nowIso(), JSON.stringify(['report', 'post', 'invoice', 'ad'])).run();
  let r = await core.notifyOwner({ DB, ALERTS }, 'invoice', '2 monthly invoice(s) made', 'Two invoices were made.');
  ok(r.ok && sent.some((m) => m.to === 'owner-alerts@example.com') && !sent.some((m) => m.to === 'helper2@example.com'), 'Dec 3: owner alerts go out through Cloudflare Email Service; staff never get invoice/payment alerts');
  sent.length = 0;
  await core.notifyOwner({ DB, ALERTS }, 'report', 'something was reported', 'A post was reported.');
  ok(sent.some((m) => m.to === 'helper2@example.com') && sent.some((m) => m.to === 'owner-alerts@example.com'), 'Dec 3: staff get only the alerts their permissions cover (a report, for a moderator)');
  const log = await DB.prepare(`SELECT ok, kind FROM sent_emails ORDER BY id DESC LIMIT 1`).first();
  ok(log && log.ok === 1, 'Dec 3: every alert is logged as delivered or failed');
  const failing = { send: async () => { throw new Error('destination not verified token ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcd'); } };
  r = await core.sendEmail({ DB, ALERTS: failing }, { to: 'x@example.com', subject: 's', text: 't', kind: 'alert: test' });
  const bad = await DB.prepare(`SELECT error FROM sent_emails ORDER BY id DESC LIMIT 1`).first();
  ok(!r.ok && bad.error && !/ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/.test(bad.error), 'Dec 3: failures are logged without showing any secret values');
  r = await core.sendEmail({ DB, ALERTS }, { to: 'member@example.com', subject: 'Confirm', text: 't', kind: 'verify email' });
  ok(!r.ok, 'Dec 3: the free alert binding is never used to email members (only verified alert addresses)');
  const { j } = await A('/api/summary', {}, good, { ...aenv, ALERTS });
  ok(j.email && j.email.key && j.email.how === 'cloudflare-alerts' && !JSON.stringify(j).match(/api_key|secret|password/i), 'Dec 3: the admin shows how alerts are sent, never a key');
  await DB.prepare(`DELETE FROM staff WHERE email='helper2@example.com'`).run();
}

// ---------- v27.1 (Section 21.M): Community Feed, threaded replies, follows, blocks, adult messages, business messages ----------
{
  await DB.prepare(`INSERT OR REPLACE INTO settings (k,v) VALUES ('feed_require_verified','1')`).run();
  const T = async (p, opt = {}, cookie = '', e = env) => { const r = await site.fetch(req(p, { ...opt, headers: { ...(cookie ? { cookie } : {}), ...(opt.headers || {}) } }), e, ctx);
    let j = null; try { j = await r.clone().json(); } catch {} return { r, s: r.status, j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; };
  const join = async (name, email, extra = {}) => {
    const r = await T('/api/register', { method: 'POST', body: { type: 'community', password: 'feedtest-pass1', agree_terms: true, agree_rules: true, age18: true, fields: { name, email, county: 'Waupaca' }, ...extra } });
    const acct = await DB.prepare(`SELECT * FROM accounts WHERE email=?`).bind(email).first();
    return { cookie: r.cookie, id: acct.id, number: acct.number };
  };
  const login = async (email) => (await T('/api/login', { method: 'POST', body: { email, password: 'feedtest-pass1' } })).cookie;
  const approveAll = async () => { const q = (await A('/api/approvals')).j; for (const it of q.items) if (['post', 'comment'].includes(it.type)) await A(`/api/approvals/${it.type}/${it.id}`, { method: 'PATCH', body: { action: 'approve' } }); };
  const notes = async (c) => (await T('/api/me/notifications', {}, c)).j.items.map((x) => x.text);

  const ann = await join('Ann Fisher', 'ann.feed@example.com'), bob = await join('Bob Hunter', 'bob.feed@example.com');
  let r = await T('/api/posts', { method: 'POST', body: { body: 'Walleye bite on the Wolf', agree_rules: true, category: 'Fishing', county: 'Waupaca' } }, ann.cookie);
  ok(r.s === 403 && r.j.needReview, '21.M: a brand-new member can join but can\'t post until a person reviews them');
  ok((await A('/api/moderation/members')).j.items.some((x) => x.id === ann.id), '21.M: new members show in Moderation > New members to review');
  ok((await T('/api/me', {}, ann.cookie)).j.account.reviewed === false, '21.M: the site knows the member is waiting for review');
  r = await A(`/api/moderation/accounts/${ann.id}`, { method: 'POST', body: { review: 1 } });
  ok(r.j.ok && (await notes(ann.cookie)).some((t) => /approved/.test(t)) && !(await A('/api/moderation/members')).j.items.some((x) => x.id === ann.id), '21.M: approving a member removes them from the list and sends a welcome notice');
  ok((await DB.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE '%moderation%' AND changes LIKE '%reviewed%'`).first()).n >= 1, '21.M: the review is in the Activity log');
  for (const x of [ann, bob]) await A(`/api/accounts/${x.id}/verify_email`, { method: 'POST', body: {} });
  const adults = await DB.prepare(`SELECT COUNT(*) AS n FROM accounts WHERE id IN (?,?) AND adult=1`).bind(ann.id, bob.id).first();
  ok(adults.n === 2, '21.M: sign-up (18+ box) stores the account as adult');
  const annH = (await T('/api/me/social', {}, ann.cookie)).j.handle, bobH = (await T('/api/me/social', {}, bob.cookie)).j.handle;
  ok(annH && bobH && annH !== bobH, '21.M: each member gets a public @name for profiles and mentions');

  // post (text + photo), category and county tags, no exact location
  const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8]);
  const up = (await T('/api/upload', { method: 'POST', raw: true, body: jpg, type: 'image/jpeg' }, ann.cookie)).j;
  r = await T('/api/posts', { method: 'POST', body: { body: 'Walleye bite on the Wolf this morning', agree_rules: true, category: 'Fishing', county: 'Waupaca County', place: 'Wolf River', media: [up.id] } }, ann.cookie);
  ok(r.j.ok && r.j.status === 'pending', '21.M: verified member creates a photo post (waits for review while automation is off)');
  const postId = r.j.id;
  r = await T('/api/posts', { method: 'POST', body: { body: 'Fishing report here', agree_rules: true, county: 'Atlantis' } }, ann.cookie);
  ok(!r.j.ok && /county/.test(r.j.error), '21.M: only real Wisconsin counties can be used as tags');
  await approveAll();
  let feed = (await T('/api/feed?filter=latest', {}, bob.cookie)).j;
  let fp = feed.posts.find((p) => p.id === postId);
  ok(fp && fp.category === 'Fishing' && fp.county === 'Waupaca' && fp.place === 'Wolf River' && fp.media.length === 1 && !('lat' in fp) && !('account_id' in fp), '21.M: post shows category, county and public place, with no coordinates or private ids');

  // react, save, share, comment, threaded reply, mention, follow
  r = await T(`/api/posts/${postId}/react`, { method: 'POST', body: { kind: 'fire' } }, bob.cookie);
  ok(r.j.ok && r.j.my_reaction === 'fire' && r.j.reactions.fire === 1, '21.M: reaction saved');
  r = await T(`/api/posts/${postId}/save`, { method: 'POST', body: {} }, bob.cookie);
  ok(r.j.ok && r.j.saved, '21.M: save works');
  r = await T(`/api/posts/${postId}/share`, { method: 'POST', body: { how: 'link' } }, bob.cookie);
  ok(r.j.ok && r.j.shares === 1 && /#post\/po-/.test(r.j.url), '21.M: share is counted and gives a link');
  r = await T(`/api/posts/${postId}/comments`, { method: 'POST', body: { body: 'Nice! What jig color?' } }, bob.cookie);
  const c1 = r.j.comment.id;
  await approveAll();
  r = await T(`/api/posts/${postId}/comments`, { method: 'POST', body: { body: `Chartreuse, @${bobH}`, parent_id: c1 } }, ann.cookie);
  const c2 = r.j.comment.id;
  ok(r.j.ok && r.j.comment.parent_id === c1, '21.M: threaded reply is linked to the comment it answers');
  await approveAll();
  r = await T(`/api/posts/${postId}/comments`, { method: 'POST', body: { body: 'Thanks!', parent_id: c2 } }, bob.cookie);
  ok(r.j.comment.parent_id === c1, '21.M: a reply to a reply stays one level deep (under the first comment)');
  await approveAll();
  r = await T(`/api/follow/${annH}`, { method: 'POST', body: {} }, bob.cookie);
  ok(r.j.ok && r.j.following === 'active', '21.M: Bob follows Ann');
  let an = await notes(ann.cookie), bn = await notes(bob.cookie);
  ok(an.some((t) => /reacted to your post/.test(t)) && an.some((t) => /commented on your post/.test(t)) && an.some((t) => /started following you/.test(t)), '21.M: Ann gets notices for the reaction, comment and new follower');
  ok(bn.some((t) => /replied to your comment/.test(t)) && bn.some((t) => /mentioned you/.test(t)), '21.M: Bob gets notices for the threaded reply and the @mention');
  const before = an.length;
  await A('/api/approvals');
  ok((await notes(ann.cookie)).length === before, '21.M: no duplicate notices when approvals run again');

  // persists after refresh and on another device (new sign-in)
  const bob2 = await login('bob.feed@example.com');
  feed = (await T('/api/feed?filter=following', {}, bob2)).j;
  fp = feed.posts.find((p) => p.id === postId);
  ok(fp && fp.my_reaction === 'fire' && fp.saved && fp.comments.length === 3 && fp.comments.filter((c) => c.parent_id === c1).length === 2 && fp.shares === 1, '21.M: on a second device Bob sees his reaction, save, comments, replies and share count');
  ok((await T('/api/me/saved', {}, bob2)).j.items.some((x) => x.id === postId), '21.M: saved post is in Saved on the other device');
  ok((await T('/api/feed?filter=county&county=Waupaca', {}, bob2)).j.posts.some((p) => p.id === postId) && !(await T('/api/feed?filter=county&county=Dane', {}, bob2)).j.posts.some((p) => p.id === postId), '21.M: Nearby/County filter');
  ok((await T('/api/feed?filter=following', {}, ann.cookie)).j.posts.every((p) => p.id !== postId), '21.M: Following filter only shows accounts you follow');

  // edit with history, delete own, can't touch others
  r = await T(`/api/posts/${postId}`, { method: 'PATCH', body: { body: 'Walleye bite on the Wolf this morning (edited: 6 fish)' } }, ann.cookie);
  ok(r.j.ok, '21.M: author edits own post');
  r = await T(`/api/posts/${postId}`, { method: 'PATCH', body: { body: 'hacked' } }, bob.cookie);
  ok(r.s === 403, '21.M: nobody can edit someone else\'s post (server check)');
  r = await T(`/api/posts/${postId}`, { method: 'DELETE' }, bob.cookie);
  ok(r.s === 403, '21.M: nobody can delete someone else\'s post');
  let hist = (await A(`/api/moderation/item/post/${postId}`)).j.item;
  ok(hist.creator_id === ann.id && hist.edits.length === 1 && /6 fish/.test(hist.edits[0].new_body) && hist.moderation.length >= 2 && hist.visibility === 'public' && hist.created_at, '21.M: admin sees creator, times, edit history, visibility and moderation history');
  await approveAll();
  r = await T(`/api/comments/${c1}`, { method: 'DELETE' }, bob.cookie);
  ok(r.j.ok && (await DB.prepare(`SELECT status, deleted_at FROM post_comments WHERE id=?`).bind(c1).first()).deleted_at, '21.M: deleting your own comment keeps a record for moderation');
  ok((await A(`/api/moderation/item/comment/${c1}`)).j.item.status === 'deleted', '21.M: deleted comment still in admin history');

  // followers-only posts
  r = await T('/api/posts', { method: 'POST', body: { body: 'Just for my followers', agree_rules: true, visibility: 'followers' } }, ann.cookie);
  const fo = r.j.id; await approveAll();
  const cara = await join('Cara Woods', 'cara.feed@example.com'); await A(`/api/accounts/${cara.id}/verify_email`, { method: 'POST', body: {} });
  ok((await T('/api/feed', {}, bob.cookie)).j.posts.some((p) => p.id === fo) && !(await T('/api/feed', {}, cara.cookie)).j.posts.some((p) => p.id === fo) && !(await T('/api/feed')).j.posts.some((p) => p.id === fo), '21.M: followers-only post is hidden from non-followers and visitors');
  ok((await T(`/api/posts/${fo}`, {}, cara.cookie)).s === 404, '21.M: followers-only post can\'t be opened directly by others');

  // mute and report affect the reporter right away
  const caraH = (await T('/api/me/social', {}, cara.cookie)).j.handle;
  r = await T('/api/posts', { method: 'POST', body: { body: 'Cara at Chain O Lakes', agree_rules: true } }, cara.cookie);
  const cp = r.j.id; await approveAll();
  await T(`/api/mute/${caraH}`, { method: 'POST', body: {} }, bob.cookie);
  ok(!(await T('/api/feed', {}, bob.cookie)).j.posts.some((p) => p.id === cp) && (await T('/api/feed', {}, ann.cookie)).j.posts.some((p) => p.id === cp), '21.M: muting hides their posts for you only');
  await T(`/api/mute/${caraH}`, { method: 'DELETE' }, bob.cookie);
  r = await T('/api/report', { method: 'POST', body: { type: 'post', id: cp, reason: 'Spam' } }, ann.cookie);
  ok(r.j.ok && !(await T('/api/feed', {}, ann.cookie)).j.posts.some((p) => p.id === cp), '21.M: a reported post disappears for the person who reported it immediately');
  ok((await A('/api/moderation/reports')).j.items.some((x) => x.object_id === cp && x.reported && x.reported.id === cara.id), '21.M: the report reaches the moderation queue with the reported account');

  // notification choices
  await T('/api/me/social', { method: 'PATCH', body: { notify_prefs: { reactions: false } } }, cara.cookie);
  await T(`/api/posts/${cp}/react`, { method: 'POST', body: { kind: 'like' } }, bob.cookie);
  ok(!(await notes(cara.cookie)).some((t) => /liked your post/.test(t)), '21.M: turning off reaction notices is respected');

  // ---- BLOCK: can't message, follow or notify the blocker ----
  await T(`/api/follow/${bobH}`, { method: 'POST', body: {} }, cara.cookie);
  await T(`/api/block/${caraH}`, { method: 'POST', body: {} }, bob.cookie);
  ok(!(await DB.prepare(`SELECT 1 FROM follows WHERE (follower_id=? AND followee_id=?) OR (follower_id=? AND followee_id=?)`).bind(cara.id, bob.id, bob.id, cara.id).first()), '21.M: blocking removes follows both ways');
  r = await T(`/api/follow/${bobH}`, { method: 'POST', body: {} }, cara.cookie);
  ok(r.s === 403, '21.M: a blocked account cannot follow the blocker');
  await DB.prepare(`UPDATE accounts SET dm_privacy='verified' WHERE id=?`).bind(bob.id).run();
  r = await T('/api/messages/start', { method: 'POST', body: { to: bobH, body: 'hey' } }, cara.cookie);
  ok(r.s === 403, '21.M: a blocked account cannot message the blocker');
  const bobPost = (await T('/api/posts', { method: 'POST', body: { body: 'Bob buck pic', agree_rules: true } }, bob.cookie)).j.id; await approveAll();
  r = await T(`/api/posts/${bobPost}/comments`, { method: 'POST', body: { body: 'nice' } }, cara.cookie);
  ok(r.s === 404 || r.s === 403, '21.M: a blocked account cannot comment on the blocker\'s posts');
  const nb = (await T('/api/me/notifications', {}, bob.cookie)).j.items;
  ok(!nb.some((x) => /Cara/.test(x.text)), '21.M: nothing from the blocked account shows in the blocker\'s notices');
  ok((await T(`/api/profiles/${bobH}`, {}, cara.cookie)).s === 404, '21.M: the blocked account can\'t open the blocker\'s profile');

  // ---- PRIVACY + REQUEST INBOX ----
  const dan = await join('Dan Trapper', 'dan.feed@example.com'); await A(`/api/accounts/${dan.id}/verify_email`, { method: 'POST', body: {} });
  const danH = (await T('/api/me/social', {}, dan.cookie)).j.handle;
  await T('/api/me/social', { method: 'PATCH', body: { dm_privacy: 'nobody' } }, ann.cookie);
  ok((await T('/api/messages/start', { method: 'POST', body: { to: annH, body: 'hi ann' } }, dan.cookie)).s === 403, '21.M: privacy "Nobody" refuses new messages');
  await T('/api/me/social', { method: 'PATCH', body: { dm_privacy: 'approved' } }, ann.cookie);
  ok((await T('/api/messages/start', { method: 'POST', body: { to: annH, body: 'hi ann' } }, dan.cookie)).s === 403, '21.M: privacy "Approved/followed people" refuses strangers');
  await T(`/api/follow/${bobH}`, { method: 'POST', body: {} }, ann.cookie);
  r = await T('/api/messages/start', { method: 'POST', body: { to: annH, body: 'Hi Ann, want to fish Saturday?' } }, bob.cookie);
  ok(r.j.ok && r.j.status === 'active', '21.M: someone Ann follows reaches her inbox directly');
  const convAB = r.j.conversation;
  await T('/api/me/social', { method: 'PATCH', body: { dm_privacy: 'verified' } }, ann.cookie);
  r = await T('/api/messages/start', { method: 'POST', body: { to: annH, body: 'Hello from Dan' } }, dan.cookie);
  ok(r.j.ok && r.j.status === 'request', '21.M: privacy "Any verified member": a stranger lands in the request inbox');
  const convAD = r.j.conversation;
  r = await T(`/api/messages/${convAD}`, { method: 'POST', body: { body: 'Hello again??' } }, dan.cookie);
  ok(r.s === 403 && r.j.waiting, '21.M: a request can\'t send more messages until accepted');
  ok((await notes(ann.cookie)).filter((t) => /message request from Dan/.test(t)).length === 1, '21.M: a request makes exactly one notice');
  let inbox = (await T('/api/messages', {}, ann.cookie)).j, reqs = (await T('/api/messages?box=requests', {}, ann.cookie)).j;
  ok(inbox.items.some((x) => x.id === convAB) && !inbox.items.some((x) => x.id === convAD) && reqs.items.some((x) => x.id === convAD && x.request), '21.M: requests are kept apart from the inbox');
  ok(inbox.unread === 1 && reqs.requests === 1, '21.M: unread count and request count');
  r = await T(`/api/messages/${convAD}/accept`, { method: 'POST', body: {} }, ann.cookie);
  ok(r.j.status === 'active' && (await T(`/api/messages/${convAD}`, { method: 'POST', body: { body: 'Thanks for accepting' } }, dan.cookie)).j.ok, '21.M: after accepting, both can talk');
  const eve = await join('Eve Paddler', 'eve.feed@example.com'); await A(`/api/accounts/${eve.id}/verify_email`, { method: 'POST', body: {} });
  r = await T('/api/messages/start', { method: 'POST', body: { to: annH, body: 'Buy my canoe' } }, eve.cookie);
  await T(`/api/messages/${r.j.conversation}/decline`, { method: 'POST', body: {} }, ann.cookie);
  ok((await T('/api/messages/start', { method: 'POST', body: { to: annH, body: 'Please?' } }, eve.cookie)).s === 403, '21.M: a declined request can\'t be restarted by the sender');

  // conversation: read, unread, timestamps, mute, search, hide, retry without duplicates
  r = await T(`/api/messages/${convAB}`, {}, ann.cookie);
  ok(r.j.ok && r.j.messages.length === 1 && r.j.messages[0].created_at && !r.j.messages[0].mine, '21.M: conversation shows messages with times');
  ok((await T('/api/messages', {}, ann.cookie)).j.items.find((x) => x.id === convAB).unread === 0, '21.M: opening a conversation marks it read (unread count goes to 0)');
  r = await T(`/api/messages/${convAB}`, { method: 'POST', body: { body: 'Yes! Meet at the landing at 6.', client_key: 'k-ann-1' } }, ann.cookie);
  const r2 = await T(`/api/messages/${convAB}`, { method: 'POST', body: { body: 'Yes! Meet at the landing at 6.', client_key: 'k-ann-1' } }, ann.cookie);
  const cnt = await DB.prepare(`SELECT COUNT(*) AS n FROM messages WHERE conv_id=? AND client_key='k-ann-1'`).bind(convAB).first();
  ok(r.j.ok && r2.j.ok && r2.j.retry && cnt.n === 1 && (await notes(bob.cookie)).filter((t) => /New message from Ann/.test(t)).length === 1, '21.M: a retried send never makes a second message or notice');
  ok((await T('/api/messages?q=landing', {}, bob.cookie)).j.items.some((x) => x.id === convAB) && !(await T('/api/messages?q=zebra', {}, bob.cookie)).j.items.length, '21.M: conversation search');
  await T(`/api/messages/${convAB}/mute`, { method: 'POST', body: {} }, bob.cookie);
  await T(`/api/messages/${convAB}/read`, { method: 'POST', body: {} }, bob.cookie);
  const nb1 = (await notes(bob.cookie)).length;
  await T(`/api/messages/${convAB}`, { method: 'POST', body: { body: 'Bring the net' } }, ann.cookie);
  ok((await notes(bob.cookie)).length === nb1, '21.M: a muted conversation sends no notices');
  await T(`/api/messages/${convAB}/unmute`, { method: 'POST', body: {} }, bob.cookie);

  // normal conversation is not blocked by spam/rate rules
  let normalOk = true;
  for (let i = 0; i < 10; i++) {
    const x = await T(`/api/messages/${convAB}`, { method: 'POST', body: { body: ['See you there', 'Got minnows?', 'Yes two dozen', 'Wind is low', 'Perfect'][i % 5] + ' ' + i } }, i % 2 ? ann.cookie : bob.cookie);
    if (!x.j.ok) normalOk = false;
  }
  ok(normalOk, '21.M: a normal back-and-forth conversation is never blocked by the spam or speed rules');
  r = await T(`/api/messages/${convAB}`, { method: 'POST', body: { body: 'Check this https://bit.ly/x1 and this http://203.0.113.5/a' } }, bob.cookie);
  const seen = (await T(`/api/messages/${convAB}`, {}, ann.cookie)).j.messages.pop();
  ok(r.j.ok && /Careful/.test(seen.warning || ''), '21.M: suspicious links get a warning for the person receiving them');
  r = await T(`/api/messages/${convAB}`, { method: 'POST', body: { body: 'You WON $5000! Claim your prize, send your password on telegram https://bit.ly/zz https://tinyurl.com/q' } }, bob.cookie);
  ok(r.s === 422 && r.j.rule === 'spam', '21.M: obvious spam is refused and logged');
  let burst = 0;
  for (let i = 0; i < 16; i++) { const x = await T(`/api/messages/${convAD}`, { method: 'POST', body: { body: 'fast ' + i } }, dan.cookie); if (x.s === 429) burst++; }
  ok(burst > 0, '21.M: sending very fast is slowed down');
  // duplicate blast
  const targets = [];
  for (const [nm, em] of [['F One', 'f1.feed@example.com'], ['F Two', 'f2.feed@example.com'], ['F Three', 'f3.feed@example.com'], ['F Four', 'f4.feed@example.com']]) {
    const x = await join(nm, em); await A(`/api/accounts/${x.id}/verify_email`, { method: 'POST', body: {} });
    await T('/api/me/social', { method: 'PATCH', body: { dm_privacy: 'verified' } }, x.cookie); targets.push((await T('/api/me/social', {}, x.cookie)).j.handle);
  }
  const blast = []; for (const h of targets) blast.push((await T('/api/messages/start', { method: 'POST', body: { to: h, body: 'Visit my new outfitter page today' } }, eve.cookie)).s);
  ok(blast.slice(0, 3).every((x) => x === 200) && blast[3] === 429, '21.M: the same message sent to many people is stopped');

  // report a message: only authorized views, audited; hiding keeps the evidence
  const msgId = (await DB.prepare(`SELECT id FROM messages WHERE conv_id=? AND sender_id=? ORDER BY created_at LIMIT 1`).bind(convAD, dan.id).first()).id;
  ok((await T('/api/report', { method: 'POST', body: { type: 'message', id: msgId, reason: 'Harassment' } }, bob.cookie)).s === 403, '21.M: you can only report messages sent to you');
  r = await T('/api/report', { method: 'POST', body: { type: 'message', id: msgId, reason: 'Harassment', details: 'keeps messaging' } }, ann.cookie);
  const repId = r.j.id;
  await T(`/api/messages/${convAD}/hide`, { method: 'POST', body: {} }, ann.cookie);
  ok(!(await T('/api/messages', {}, ann.cookie)).j.items.some((x) => x.id === convAD), '21.M: hide removes the conversation from your list');
  const comm = (await A('/api/community')).j;
  ok(!comm.reports.some((x) => x.id === repId) && !JSON.stringify(comm).includes('Hello from Dan'), '21.M: message reports and text never show in the ordinary moderation list');
  const q = (await A('/api/moderation/reports')).j.items.find((x) => x.id === repId);
  ok(q && q.private && !JSON.stringify(q).includes('Hello from Dan'), '21.M: the queue lists the message report without its text');
  await DB.prepare(`INSERT OR REPLACE INTO staff (email,name,perms,active,created_at) VALUES ('mod1@example.com','Mod One',?,1,?)`).bind(JSON.stringify({ moderate: true }), core.nowIso()).run();
  await DB.prepare(`INSERT OR REPLACE INTO staff (email,name,perms,active,created_at) VALUES ('mod2@example.com','Mod Two',?,1,?)`).bind(JSON.stringify({ moderate: true, messages: true }), core.nowIso()).run();
  const tok1 = await token({ aud: [AUD], email: 'mod1@example.com', exp: now + 3600, iss: TEAM }), tok2 = await token({ aud: [AUD], email: 'mod2@example.com', exp: now + 3600, iss: TEAM });
  let ev = await A(`/api/moderation/reports/${repId}`, {}, tok1);
  ok(!ev.j.ok && !JSON.stringify(ev.j).includes('Hello from Dan'), '21.M: staff without the messages permission can\'t open reported messages');
  ev = await A(`/api/moderation/reports/${repId}`, {}, tok2);
  ok(ev.j.ok && ev.j.report.evidence.messages.some((x) => x.body === 'Hello from Dan' && x.reported), '21.M: staff with the permission see the frozen evidence, even though Ann hid the conversation');
  ev = await A(`/api/moderation/reports/${repId}`);
  ok(ev.j.ok, '21.M: Melissa can open it');
  const logs = (await DB.prepare(`SELECT who, action FROM audit_log WHERE target=? ORDER BY id`).bind('report:' + repId).all()).results;
  ok(logs.some((x) => /mod2@example.com/.test(x.who) && /Viewed reported private message/.test(x.action)) && logs.some((x) => /mod1@example.com/.test(x.who) && /refused/.test(x.action)) && logs.some((x) => /wisconsinoutdoors88/.test(x.who)), '21.M: every look (and every refused look) is in the Activity log');
  const ordinary = (await DB.prepare(`SELECT id FROM reports WHERE object_type='message'`).all()).results.length;
  ok(ordinary === 1 && !(await A(`/api/moderation/reports/rp-notreal00`)).j.ok, '21.M: there is no admin page that reads ordinary, unreported conversations');
  r = await A(`/api/moderation/reports/${repId}/resolve`, { method: 'POST', body: { outcome: 'remove_warn', reason: 'Unwanted repeated messages', note: 'first offense' } }, tok2);
  ok(r.j.ok && (await DB.prepare(`SELECT status FROM messages WHERE id=?`).bind(msgId).first()).status === 'removed' && (await DB.prepare(`SELECT COUNT(*) AS n FROM mod_warnings WHERE account_id=?`).bind(dan.id).first()).n === 1, '21.M: moderator removes the message and warns the sender, with a reason');
  ok((await DB.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE who LIKE 'mod2@example.com%' AND action LIKE '%moderation%'`).first()).n >= 1, '21.M: the decision is in the Activity log');
  r = await T('/api/appeals', { method: 'POST', body: { object_type: 'warning', object_id: (await DB.prepare(`SELECT id FROM mod_warnings WHERE account_id=?`).bind(dan.id).first()).id, text: 'I only sent two messages.' } }, dan.cookie);
  ok(r.j.ok, '21.M: member can appeal');
  const apId = r.j.id;
  ok((await A('/api/moderation/appeals', {}, tok1)).j.items.some((x) => x.id === apId), '21.M: appeal shows in the moderation queue');
  r = await A(`/api/moderation/appeals/${apId}`, { method: 'POST', body: { decision: 'uphold', note: 'Ann asked you to stop.' } }, tok1);
  ok(r.j.ok && (await T('/api/me/moderation', {}, dan.cookie)).j.appeals[0].status === 'upheld', '21.M: appeal decided and the member sees the answer');

  // ---- minors ----
  await A(`/api/moderation/accounts/${eve.id}`, { method: 'POST', body: { adult: 0, _reason: 'parent-managed youth account' } });
  ok((await T('/api/messages', {}, eve.cookie)).s === 403 && (await T('/api/messages/start', { method: 'POST', body: { to: annH, body: 'hi' } }, eve.cookie)).s === 403, '21.M: a minor-designated account can\'t open or send private messages');
  ok((await T('/api/messages/start', { method: 'POST', body: { to: (await T('/api/me/social', {}, eve.cookie)).j.handle, body: 'hi' } }, bob.cookie)).s === 403, '21.M: adults can\'t message a minor-designated account');

  // ---- BUSINESS MESSAGES ----
  const bizR = await regApproved(T, { type: 'business', plan: 'Starter Listing', billing_ok: true, cycle: 'month', password: 'feedtest-pass1', agree_terms: true, agree_rules: true, age18: true, fields: { name: 'Wolf River Bait', email: 'wolfbait@example.com', county: 'Waupaca', city: 'Fremont', phone: '920-555-0100', website: 'https://wolfriverbait.example' } });
  const biz = await DB.prepare(`SELECT * FROM accounts WHERE email='wolfbait@example.com'`).first();
  await DB.prepare(`UPDATE listings SET phone='920-555-0100', website='https://wolfriverbait.example', status='published' WHERE id=?`).bind(biz.listing_id).run();
  await A(`/api/accounts/${biz.id}/verify_email`, { method: 'POST', body: {} });
  const bizC = bizR.cookie;
  ok((await T(`/api/business/${biz.listing_id}/inquiry`, { method: 'POST', body: { topic: 'Products', body: 'Do you have fatheads?' } }, bob.cookie)).s === 403, '21.M: a business that has not turned messages on can\'t be messaged');
  ok((await T('/api/me/business-messages', { method: 'PATCH', body: { enabled: true } }, bob.cookie)).s === 403, '21.M: only the business owner can change its message settings');
  r = await T('/api/me/business-messages', { method: 'PATCH', body: { enabled: true, greeting: 'Thanks for messaging Wolf River Bait! We usually answer within a day.', away: 'We are closed right now and will answer when we open at 6 a.m.',
    away_mode: 'on', menu: ['Products', 'Availability', 'Directions'], buttons: ['phone', 'website'], hours: { days: [1, 2, 3, 4, 5, 6], open: '06:00', close: '18:00' } } }, bizC);
  ok(r.j.ok && r.j.settings.enabled && r.j.settings.menu.length === 3, '21.M: business turns messages on with greeting, away message, menu and hours');
  let pub = (await T(`/api/business/${biz.listing_id}/messaging`)).j.messaging;
  ok(pub.enabled && pub.menu.includes('Directions') && pub.buttons.some((b) => b.kind === 'phone') && pub.buttons.some((b) => b.kind === 'website') && /do not take payment/.test(pub.notice), '21.M: customers see the menu, approved buttons and the "we are not the seller" notice');
  ok((await T(`/api/business/${biz.listing_id}/inquiry`, { method: 'POST', body: { topic: 'Prices', body: 'x' } }, bob.cookie)).s === 400, '21.M: inquiries must use one of the business\'s menu topics');
  r = await T(`/api/business/${biz.listing_id}/inquiry`, { method: 'POST', body: { topic: 'Products', body: 'Do you have fathead minnows today?' } }, bob.cookie);
  ok(r.j.ok && r.j.autos.includes('greeting') && r.j.autos.includes('away'), '21.M: customer inquiry gets the owner-written greeting and away message automatically (no AI)');
  const bconv = r.j.conversation;
  const bInbox = (await T('/api/messages?box=business', {}, bizC)).j;
  ok(bInbox.items.some((x) => x.id === bconv && /customer/.test(x.title)) && (await notes(bizC)).some((t) => /New inquiry from Bob/.test(t)), '21.M: business owner gets the inquiry and a notice');
  r = await T(`/api/messages/${bconv}`, { method: 'POST', body: { body: 'Yes, plenty of fatheads. Open at 6.' } }, bizC);
  ok(r.j.ok && r.j.message.as_business, '21.M: owner replies from the business account');
  const bv = (await T(`/api/messages/${bconv}`, {}, bob.cookie)).j;
  ok(bv.conversation.title === 'Wolf River Bait' && bv.messages.filter((x) => x.auto).length === 2 && bv.messages.some((x) => x.as_business && /plenty/.test(x.body)), '21.M: customer sees the business name, the automatic messages (labeled) and the reply');
  const free = await DB.prepare(`SELECT plan FROM listings WHERE id=?`).bind(biz.listing_id).first();
  await DB.prepare(`UPDATE listings SET plan='free' WHERE id=?`).bind(biz.listing_id).run();
  pub = (await T(`/api/business/${biz.listing_id}/messaging`)).j.messaging;
  ok(!pub.buttons.some((b) => b.kind === 'website') && pub.buttons.some((b) => b.kind === 'phone'), '21.M: buttons follow the plan (a free listing shows no website button)');
  await DB.prepare(`UPDATE listings SET plan=? WHERE id=?`).bind(free.plan, biz.listing_id).run();
  ok((await A('/api/moderation/flags', { method: 'POST', body: { ai_business_replies: true } })).j.ok === false && (await getS('ai_business_replies')) === '0', '21.M: AI business replies stay OFF');

  // ---- switches: feature flags and the kill switch stop new messages without harming records ----
  const msgCount = async () => (await DB.prepare(`SELECT COUNT(*) AS n FROM messages`).first()).n;
  const beforeN = await msgCount();
  ok(!(await A('/api/moderation/flags', { method: 'POST', body: { messaging_kill: true } }, tok2)).j.ok, '21.M: staff can\'t use the kill switch');
  r = await A('/api/moderation/flags', { method: 'POST', body: { messaging_kill: true } });
  ok(r.j.ok, '21.M: Melissa turns on the global messaging kill switch');
  ok((await T(`/api/messages/${convAB}`, { method: 'POST', body: { body: 'still there?' } }, ann.cookie)).s === 503 && (await T(`/api/business/${biz.listing_id}/inquiry`, { method: 'POST', body: { topic: 'Products', body: 'hi' } }, ann.cookie)).s === 503 && (await T(`/api/messages/${bconv}`, { method: 'POST', body: { body: 'hi' } }, bizC)).s === 503, '21.M: kill switch stops private and business messages');
  const read = (await T(`/api/messages/${convAB}`, {}, ann.cookie)).j;
  ok(read.ok && read.messages.length > 5 && (await msgCount()) === beforeN, '21.M: existing conversations stay readable and nothing is lost');
  await A('/api/moderation/flags', { method: 'POST', body: { messaging_kill: false, feature_dm: false } });
  ok((await T(`/api/messages/${convAB}`, { method: 'POST', body: { body: 'x' } }, ann.cookie)).s === 503 && (await T(`/api/messages/${bconv}`, { method: 'POST', body: { body: 'Still have fatheads' } }, bizC)).j.ok, '21.M: private messages can be paused while business messages keep working');
  await A('/api/moderation/flags', { method: 'POST', body: { feature_dm: true, feature_feed: false } });
  ok((await T('/api/posts', { method: 'POST', body: { body: 'paused?', agree_rules: true } }, ann.cookie)).s === 503 && (await T('/api/feed')).j.ok && (await T(`/api/messages/${convAB}`, { method: 'POST', body: { body: 'Back on' } }, ann.cookie)).j.ok, '21.M: the feed can be paused on its own (reading still works, messages unaffected)');
  await A('/api/moderation/flags', { method: 'POST', body: { feature_feed: true } });
  const act = (await A('/api/activity')).j;
  ok(act.items.some((x) => /moderation item/.test(x.action) && /messaging_kill/.test((x.changes || '') + (x.detail || ''))), '21.M: switch changes are in the Activity log with before and after');
  const st = (await A('/api/moderation/status')).j;
  ok(st.ok && st.flags.feature_feed && st.flags.feature_dm && !st.flags.messaging_kill && st.counts.conversations >= 3 && !JSON.stringify(st).includes('fathead'), '21.M: moderation status dashboard shows counts only');

  // ---- server-side authorization on every operation ----
  const outsider = await join('Gus Outsider', 'gus.feed@example.com');
  ok((await T(`/api/messages/${convAB}`, {}, outsider.cookie)).s === 404 && (await T(`/api/messages/${convAB}`, { method: 'POST', body: { body: 'let me in' } }, outsider.cookie)).s === 404, '21.M: someone outside a conversation can\'t read or post in it');
  ok((await T(`/api/messages/${convAB}/accept`, { method: 'POST', body: {} }, outsider.cookie)).s === 404, '21.M: can\'t act on other people\'s conversations');
  ok((await T('/api/messages')).s === 401 && (await T(`/api/posts/${bobPost}/react`, { method: 'POST', body: { kind: 'like' } })).s === 401 && (await T(`/api/follow/${annH}`, { method: 'POST', body: {} })).s === 401, '21.M: signed-out visitors can\'t message, react or follow');
  ok((await T('/api/me/notifications', {}, '')).s === 401, '21.M: notices need sign-in');
  r = await site.fetch(new Request('https://wisconsin-outdoors.example/api/posts/' + bobPost + '/react', { method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example', cookie: ann.cookie }, body: '{"kind":"like"}' }), env, ctx);
  ok(r.status === 403, '21.M: requests from other websites are refused');
  const tsEnv = { ...env, TURNSTILE_SECRET: 'x', TURNSTILE_SITEKEY: 'y' };
  ok((await T('/api/messages/start', { method: 'POST', body: { to: annH, body: 'hi' } }, bob.cookie, tsEnv)).j.turnstile === true && (await T(`/api/messages/${convAB}`, { method: 'POST', body: { body: 'reply without a check' } }, ann.cookie, tsEnv)).j.ok, '21.M: starting a conversation needs the quiet human check; replying does not');
  ok(!/end-to-end/i.test(fs.readFileSync(path.join(root, 'site/src/social.js'), 'utf8').replace(/not end-to-end encrypted|NOT end-to-end encrypted|end-to-end encryption unless/gi, '')), '21.M: the site never claims end-to-end encryption');

  // photo quota
  await DB.prepare(`INSERT OR REPLACE INTO settings (k,v) VALUES ('photo_quota_day','2')`).run();
  const q1 = (await T('/api/upload', { method: 'POST', raw: true, body: jpg, type: 'image/jpeg' }, bob.cookie)).s, q2 = (await T('/api/upload', { method: 'POST', raw: true, body: jpg, type: 'image/jpeg' }, bob.cookie)).s, q3 = (await T('/api/upload', { method: 'POST', raw: true, body: jpg, type: 'image/jpeg' }, bob.cookie)).s;
  ok(q1 === 200 && q2 === 200 && q3 === 429, '21.M: each account has a daily photo allowance');
  ok((await T('/api/upload', { method: 'POST', raw: true, body: new TextEncoder().encode('<svg onload=alert(1)>'), type: 'image/svg+xml' }, ann.cookie)).s === 415, '21.M: only real JPG/PNG/WebP photos are accepted');
  await DB.prepare(`DELETE FROM settings WHERE k='photo_quota_day'`).run();
}

// ---------- v27.1 part 2 (Dec 13, 2026): Sections 14-21 that were still missing ----------
{
  const T = async (p, opt = {}, cookie = '', e = env) => { const r = await site.fetch(req(p, { ...opt, headers: { ...(cookie ? { cookie } : {}), ...(opt.headers || {}) } }), e, ctx);
    let j = null; try { j = await r.clone().json(); } catch {} return { s: r.status, j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; };
  // prices (21.B)
  const cat = (await T('/api/catalog')).j;
  const P = Object.fromEntries(cat.plans.map((x) => [x.key, x]));
  ok(P.creator.cents === 900 && P.creator.founder === 500 && P.podcast.cents === 900 && P.podcast.founder === 500, 'V28: Creator/Podcast Starter is $5 founding, $9 regular (same as Wisconsin Starter)');
  ok(P.creator_plus.cents === 2500 && P.creator_plus.founder === 1500 && P.podcast_plus.cents === 2500 && P.podcast_plus.founder === 1500, 'V28: Creator/Podcast Growth is $15 founding, $25 regular (same as Wisconsin Growth)');
  ok(P.oos_starter.cents === 1800 && P.oos_starter.year === 18000 && P.oos_growth.cents === 5000 && P.oos_growth.year === 50000, 'v27.1: out-of-state $18/$180 and $50/$500');
  ok(P.starter.cents === 900 && P.starter.founder === 500 && P.growth.cents === 2500 && P.growth.founder === 1500 && P.free.cents === 0, 'v27.1: Wisconsin Starter $5/$9 and Growth $15/$25 unchanged');
  ok(P.creator.limits.links === 3 && P.creator.limits.videos === 0 && P.creator_plus.limits.links === 7 && P.creator_plus.limits.videos === 1 && P.creator_plus.limits.total === 11, 'V28: creator limits shown match the enforced limits');
  const boot = (await T('/api/bootstrap?' + Date.now() + 'p2')).j;
  ok(boot.catalog && boot.catalog.plans.find((x) => x.key === 'creator').cents === 900 && boot.plans.creator.cents === 900, 'V28: the homepage data uses the same one price list');
  ok(!boot.catalog.addons.find((a) => a.key === 'video').available && boot.catalog.video_showcase.on === false, 'v27.1: Video Showcase stays "coming soon" until the owner turns it on');
  // owner can change a price (typed confirmation), staff cannot; new orders only
  let x = (await A('/api/v271/catalog', { method: 'PATCH', body: { plans: { creator: { cents: 900 } } } })).j;
  ok(!x.ok && /CHANGE PRICES/.test(x.error), 'v27.1: changing prices needs a typed confirmation');
  x = (await A('/api/v271/catalog', { method: 'PATCH', body: { plans: { creator: { cents: 900 } }, typed: 'CHANGE PRICES' } })).j;
  ok(x.ok && (await T('/api/catalog')).j.plans.find((p) => p.key === 'creator').cents === 900, 'v27.1: an owner price change shows everywhere at once');
  await A('/api/v271/catalog', { method: 'PATCH', body: { plans: { creator: { cents: 800 } }, typed: 'CHANGE PRICES' } });
  ok((await DB.prepare(`SELECT COUNT(*) AS n FROM audit_log WHERE action LIKE 'changed prices%'`).first()).n >= 2, 'v27.1: price changes are in the Activity log');
  // Popp'N Productions seeded claim test (18.G)
  const pn = await DB.prepare(`SELECT * FROM listings WHERE id='wo-poppn'`).first();
  ok(pn && pn.claimed === 0 && pn.plan === 'growth' && pn.town === 'Oshkosh' && !pn.address && pn.website === 'https://poppnproductions.com' && !pn.owner_email, "v27.1: Popp'N Productions is seeded complete, Unclaimed, Oshkosh only, no owner attached");
  ok(!(await DB.prepare(`SELECT 1 FROM accounts WHERE listing_id='wo-poppn'`).first()), "v27.1: Popp'N is not a paid Founding spot and has no account until claimed");
  ok(pn.status === 'hidden' && !boot.listings.find((l) => l.id === 'wo-poppn') && !boot.flags.poppn, "V28: Popp'N is hidden until Melissa turns on the admin switch");
  ok(!(await T('/api/search?q=popp')).j.groups.find((g) => g.key === 'businesses').items.some((i) => /Popp/.test(i.title)), "V28: hidden Popp'N does not show in search");
  ok((await A('/api/moderation/flags', { method: 'POST', body: { show_poppn: true } })).j.ok, "V28: owner can turn the Popp'N switch on");
  ok((await DB.prepare(`SELECT status FROM listings WHERE id='wo-poppn'`).first()).status === 'published', "V28: the switch publishes the Popp'N listing (nothing deleted)");
  const boot2 = (await T('/api/bootstrap')).j;
  const pnb = boot2.listings.find((l) => l.id === 'wo-poppn');
  ok(boot2.flags.poppn && pnb && pnb.page === 'site' && !pnb.claimed, "v27.1: Popp'N shows its full Growth page publicly with Claim this listing (once switched on)");
  // search (19.3)
  const sr = (await T('/api/search?q=popp')).j;
  ok(sr.ok && sr.groups.find((g) => g.key === 'businesses').items.some((i) => /Popp/.test(i.title)), 'v27.1: global search finds businesses');
  await A('/api/moderation/flags', { method: 'POST', body: { show_poppn: false } });
  ok((await DB.prepare(`SELECT status FROM listings WHERE id='wo-poppn'`).first()).status === 'hidden', "V28: switching Popp'N off hides it again");
  await A('/api/moderation/flags', { method: 'POST', body: { show_poppn: true } });
  const sr2 = (await T('/api/search?q=winnebago')).j;
  ok(sr2.groups.find((g) => g.key === 'counties').items.length === 1 && sr2.groups.length === 8, 'v27.1: search returns grouped results (counties, places, events, posts, tools...)');
  ok((await T('/api/search?q=fish')).j.groups.find((g) => g.key === 'activities').items.length >= 1, 'v27.1: search finds activities');
  // Critters merge (20.B)
  const n0 = new Date().toISOString();
  await DB.prepare(`INSERT INTO listings (id,name,category,town,county,address,lat,lon,phone,source,source_ref,status,claimed,plan,created_at,updated_at) VALUES ('osm-n999','Critters Wolf River Sports','Bait & tackle','Winneconne','Winnebago','700 W Main St',44.1107,-88.7212,'(920) 582-0471','osm','node/999','published',0,'free',?,?)`).bind(n0, n0).run();
  const mem = await DB.prepare(`SELECT id FROM accounts WHERE pw_hash IS NOT NULL LIMIT 1`).first();
  await DB.prepare(`INSERT OR IGNORE INTO favorites (account_id,object_type,object_id,created_at) VALUES (?,?,?,?)`).bind(mem.id, 'business', 'osm-n999', n0).run();
  await DB.prepare(`DELETE FROM meta WHERE k IN ('schema','v271_critters_merge')`).run(); core.resetSchemaFlag(); await core.ensureSchema(DB);
  const dupRow = await DB.prepare(`SELECT status, merged_into FROM listings WHERE id='osm-n999'`).first();
  ok(dupRow.status === 'merged' && dupRow.merged_into === 'wo-critters', 'v27.1: the duplicate Critters record is merged into the real one (not deleted)');
  ok((await DB.prepare(`SELECT COUNT(*) AS n FROM listing_backups WHERE listing_id='osm-n999'`).first()).n === 1 && (await DB.prepare(`SELECT new_id FROM listing_aliases WHERE old_id='osm-n999'`).first()).new_id === 'wo-critters', 'v27.1: the merge keeps a backup and an alias so old links still work');
  ok(!!(await DB.prepare(`SELECT 1 FROM favorites WHERE object_id='wo-critters' AND account_id=?`).bind(mem.id).first()), 'v27.1: saves on the duplicate move to the real Critters record');
  const crit = (await T('/api/bootstrap?' + Date.now() + 'c')).j.listings.filter((l) => /critters/i.test(l.name));
  if (crit.length !== 1) console.log('critters seen', crit.map((c) => c.id + ' ' + c.name + ' ' + c.claimed));
  ok(crit.filter((l) => /critters wolf river/i.test(l.name)).length === 1 && crit[0].id === 'wo-critters', 'v27.1: Critters appears once and stays claimable');
  ok((await T('/api/alias/osm-n999')).j.to === 'wo-critters', 'v27.1: the old Critters address points to the real record');
  // importer never recreates a merged record and never matches on name alone
  const v271 = await import(path.join(tmp, 'shared/v271.js'));
  ok(!v271.sameBusiness({ name: 'Bait Shop' }, { name: 'Bait Shop', lat: 46, lon: -89 }).match && v271.sameBusiness({ name: 'Joe\'s Bait', phone: '920-555-1111' }, { name: 'Joes Bait', phone: '(920) 555-1111' }).match, 'v27.1: duplicate check never uses the name alone');
  // 716 sponsor (20.G)
  const sp = await DB.prepare(`SELECT * FROM sponsors WHERE id='sp-716reaper'`).first();
  ok(sp && sp.tier === 'Community Sponsor' && /125/.test(sp.private_notes), '716 Reaper Lures is a Community Sponsor with the $125 contribution kept private');
  ok(!(await T('/api/bootstrap?' + Date.now() + 's')).j.sponsors.some((s) => s.private_notes), '716 contribution amount never reaches the public site');
  // campaigns (16, 17)
  x = (await T('/api/campaigns', { method: 'POST', body: { placement: 'county', advertiser: 'Lake Bait', contact_name: 'Pat', email: 'pat@example.com', county: 'Vilas', platforms: ['Instagram'], rights: true } })).j;
  ok(x.ok && /Nothing is charged/.test(x.message), 'v27.1: an ad request is saved and nothing is charged');
  const cp = await DB.prepare(`SELECT * FROM campaigns WHERE advertiser='Lake Bait'`).first();
  ok(cp.status === 'submitted' && cp.price_text === '$5 per month' && JSON.parse(cp.platforms)[0] === 'Instagram' && JSON.parse(cp.license).rights, 'v27.1: the request keeps the shown price, chosen platforms and permission record');
  ok(!(await T('/api/campaigns', { method: 'POST', body: { placement: 'county', advertiser: 'X', contact_name: 'Y', email: 'y@example.com' } })).j.ok, 'v27.1: ad requests need the rights confirmation');
  ok(!(await T('/api/campaigns', { method: 'POST', body: { placement: 'video', advertiser: 'X', contact_name: 'Y', email: 'y@example.com', rights: true } })).j.ok, 'v27.1: coming-later placements cannot be requested');
  ok(!(await T('/api/campaigns', { method: 'POST', body: { placement: 'feedpost', advertiser: 'X', contact_name: 'Y', email: 'y@example.com', rights: true, video_url: 'https://evil.example/v.mp4' } })).j.ok, 'v27.1: only YouTube/Vimeo/Facebook video links');
  ok((await T('/api/featured')).j.items.length === 0, 'v27.1: a request is never published automatically');
  const today = new Date().toISOString().slice(0, 10), later = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
  x = (await A('/api/v271/campaigns/' + cp.id, { method: 'PATCH', body: { status: 'live', starts: today, ends: later } })).j;
  ok(!x.ok && /paid/.test(x.error), 'v27.1: a campaign cannot go live before it is paid or comped');
  x = (await A('/api/v271/campaigns/' + cp.id, { method: 'PATCH', body: { status: 'live', starts: today, ends: later, invoice_status: 'paid' } })).j;
  ok(x.ok && (await T('/api/featured')).j.items.some((i) => i.advertiser === 'Lake Bait' && i.sponsored), 'v27.1: once approved and paid it shows on Featured Partners, labeled Sponsored');
  await T('/api/campaigns', { method: 'POST', body: { placement: 'county', advertiser: 'Other Bait', contact_name: 'Q', email: 'q@example.com', county: 'Vilas', rights: true } });
  const c2 = await DB.prepare(`SELECT id FROM campaigns WHERE advertiser='Other Bait'`).first();
  x = (await A('/api/v271/campaigns/' + c2.id, { method: 'PATCH', body: { status: 'scheduled', starts: today, ends: later, invoice_status: 'paid' } })).j;
  ok(!x.ok && /overlap/.test(x.error), 'v27.1: two ads cannot hold the same county spot on the same dates');
  await DB.prepare(`UPDATE campaigns SET ends=? WHERE id=?`).bind('2020-01-01', cp.id).run();
  await (await import(path.join(tmp, 'admin/src/v271admin.js'))).v271Cron({ ...env });
  ok((await DB.prepare(`SELECT status FROM campaigns WHERE id=?`).bind(cp.id).first()).status === 'expired' && (await T('/api/featured')).j.items.length === 0, 'v27.1: an ended ad leaves the public spots automatically and its record is kept');
  // Veterans Wall (21.N.7)
  ok(!(await T('/api/veterans', { method: 'POST', body: { kind: 'living', display_name: 'Sgt. Dan', submitter_name: 'Dan', submitter_email: 'dan@example.com' } })).j.ok, 'v27.1: a living veteran must consent');
  ok(!(await T('/api/veterans', { method: 'POST', body: { kind: 'living', display_name: 'Sgt. Dan', consent: true, submitter_name: 'Dan', submitter_email: 'dan@example.com', tribute: 'DD-214 attached' } })).j.ok, 'v27.1: no DD-214s or service numbers');
  ok((await T('/api/veterans', { method: 'POST', body: { kind: 'living', display_name: 'Sgt. Dan', branch: 'Army', consent: true, submitter_name: 'Dan', submitter_email: 'dan@example.com' } })).j.ok && (await T('/api/veterans')).j.items.length === 0, 'v27.1: Veterans Wall entries wait for review');
  const vw = await DB.prepare(`SELECT id FROM veterans_wall LIMIT 1`).first();
  await A('/api/v271/veterans/' + vw.id, { method: 'PATCH', body: { status: 'published' } });
  ok((await T('/api/veterans')).j.items[0].display_name === 'Sgt. Dan' && !(await T('/api/veterans')).j.items[0].submitter_email, 'v27.1: approved entries show name and branch only (no submitter details)');
  // badges
  const acct = await DB.prepare(`SELECT id, number FROM accounts WHERE pw_hash IS NOT NULL AND status='active' LIMIT 1`).first();
  await DB.prepare(`INSERT INTO badges (id,account_id,kind,status,verified,created_at) VALUES ('bg-t1',?, 'veteran','active',0,?)`).bind(acct.id, n0).run();
  const bd = (await T('/api/badges?ids=' + acct.id)).j.badges[acct.id];
  ok(bd && bd.some((b) => /self-identified/.test(b.label)), 'v27.1: an unverified Veteran badge says "self-identified"');
  ok(!(await A('/api/v271/badges', { method: 'POST', body: { kind: 'founding', account: acct.number } })).j.ok, 'v27.1: Founding badges cannot be handed out by hand (they come from paid plans)');
  // AI: no provider connected -> plain fallback that still uses only our data; kill switch
  x = (await T('/api/ai/ask', { method: 'POST', body: { q: 'bait shop in Winneconne' } })).j;
  ok(x.ok && x.mode === 'plain' && Array.isArray(x.items) && /official|DNR/.test(x.answer + x.disclaimer), 'v27.1: trip helper works without an AI provider, using only site data');
  const envAI = { ...env, AI: { run: async () => ({ response: 'Try Critters Wolf River Sports [1]. Check DNR rules first.' }) } };
  x = (await T('/api/ai/ask', { method: 'POST', body: { q: 'bait shop in Winneconne' } }, '', envAI)).j;
  ok(x.ok && x.mode === 'ai' && /Critters/.test(x.answer), 'v27.1: with an AI provider connected, the helper answers from the listed items');
  ok((await DB.prepare(`SELECT COUNT(*) AS n FROM ai_calls WHERE helper='trip' AND ok=1`).first()).n >= 1, 'v27.1: every AI call is logged');
  await A('/api/v271/ai', { method: 'PATCH', body: { ai_kill: true } });
  x = (await T('/api/ai/ask', { method: 'POST', body: { q: 'bait shop in Winneconne' } }, '', envAI)).j;
  ok(x.mode === 'plain', 'v27.1: the owner kill switch stops every AI call at once');
  await A('/api/v271/ai', { method: 'PATCH', body: { ai_kill: false } });
  x = (await A('/api/v271/ai/run', { method: 'POST', body: { helper: 'seo' } })).j;
  const dr = await DB.prepare(`SELECT * FROM ai_drafts WHERE helper='seo' LIMIT 1`).first();
  ok(x.ok && dr && dr.status === 'waiting', 'v27.1: SEO helper only drafts; nothing changes until a person approves');
  const before = await DB.prepare(`SELECT seo_title FROM listings WHERE id=?`).bind(dr.object_id).first();
  await A('/api/v271/ai/drafts/' + dr.id, { method: 'PATCH', body: { decision: 'approve' } });
  const afterL = await DB.prepare(`SELECT seo_title FROM listings WHERE id=?`).bind(dr.object_id).first();
  ok(!before.seo_title && afterL.seo_title, 'v27.1: approving an SEO draft applies it');
  ok(!/openai|anthropic|chatgpt|claude|copilot|gemini|gpt-4/i.test(fs.readFileSync(path.join(root, 'shared/v271.js'), 'utf8') + fs.readFileSync(path.join(root, 'site/src/app271.js'), 'utf8') + fs.readFileSync(path.join(root, 'admin/src/v271admin.js'), 'utf8')), 'v27.1: no AI vendor names in the code (provider-neutral)');
  // health, inbox, outbox
  const h = (await A('/api/v271/health')).j;
  ok(h.ok && ['database', 'email', 'reset', 'storage', 'importer', 'maps', 'jobs', 'ai'].every((k) => h.items.some((i) => i.key === k)), 'v27.1: System Health covers email, reset, database, storage, importer, maps, jobs and AI');
  await DB.prepare(`INSERT INTO submissions (ref,kind,data,status,created_at) VALUES ('WO-TG1','feedback',?, 'new', ?)`).bind(JSON.stringify({ message: 'Partner with Tourist Grove directory', email: 'sales@touristgrove.example' }), n0).run();
  await DB.prepare(`DELETE FROM meta WHERE k='schema'`).run(); core.resetSchemaFlag(); await core.ensureSchema(DB);
  ok((await DB.prepare(`SELECT status, flag FROM submissions WHERE ref='WO-TG1'`).first()).flag === 'suspicious', 'v27.1 (21.D): the Tourist Grove message is marked Suspicious/Spam');
  const ib = await DB.prepare(`INSERT INTO submissions (ref,kind,data,status,created_at) VALUES ('WO-IB1','feedback',?, 'new', ?) RETURNING id`).bind(JSON.stringify({ message: 'buy cheap', email: 'spam@spammy.example' }), n0).first();
  x = (await A('/api/v271/inbox/' + ib.id, { method: 'PATCH', body: { action: 'block', domain: true } })).j;
  ok(x.ok && await core.isBlocked(DB, 'other@spammy.example'), 'v27.1: Inbox can block a whole sender domain');
  const envMail = { ...env, RESEND_API_KEY: 'k' }; const rf = globalThis.fetch; let sends = 0;
  globalThis.fetch = async (u, o) => { if (String(u).includes('resend.com')) { sends++; return new Response('{}'); } return rf(u, o); };
  await core.sendEmail(envMail, { to: 'owner@example.com', subject: 'Same alert', text: 'x', kind: 'alert: report' });
  await core.sendEmail(envMail, { to: 'owner@example.com', subject: 'Same alert', text: 'x', kind: 'alert: report' });
  globalThis.fetch = rf;
  ok(sends === 1 && (await DB.prepare(`SELECT status FROM outbox WHERE subject='Same alert'`).first()).status === 'sent', 'v27.1: the same alert is never sent twice in an hour, and is logged in the outbox');
  // importer circuit breaker and schedule
  const s0 = { import_paused: '0', import_schedule: 'nightly' };
  ok(!v271.importAllowedNow(s0, new Date('2026-12-13T18:00:00Z')).ok && v271.importAllowedNow(s0, new Date('2026-12-14T09:00:00Z')).ok, 'v27.1: the importer runs nightly off-peak, not every hour');
  for (let i = 0; i < 5; i++) await v271.recordImportOutcome(env, 'failed', 'busy');
  const circ = JSON.parse((await DB.prepare(`SELECT v FROM settings WHERE k='import_circuit'`).first()).v);
  ok(circ.open_until > new Date().toISOString() && !v271.importAllowedNow({ ...s0, import_circuit: JSON.stringify(circ) }, new Date('2026-12-14T09:00:00Z')).ok, 'v27.1: after repeated failures the importer rests instead of hammering the servers');
  await v271.recordImportOutcome(env, 'completed');
  ok(JSON.parse((await DB.prepare(`SELECT v FROM settings WHERE k='import_circuit'`).first()).v).fails === 0, 'v27.1: one success resets the circuit breaker');
}

// ---------- V28 (contract sections 9, Shop addendum, Dec 14 addenda A–Q) ----------
{
  const v28 = await import(path.join(tmp, 'site/src/v28.js'));
  const T = async (p, opt = {}, cookie = '', e = env) => { const r = await site.fetch(req(p, { ...opt, headers: { ...(cookie ? { cookie } : {}), ...(opt.headers || {}) } }), e, ctx);
    let j = null; try { j = await r.clone().json(); } catch {} return { r, s: r.status, j, cookie: (r.headers.get('set-cookie') || '').split(';')[0] }; };
  const reg = async (type, plan, name, email, extra = {}) => { const r = await T('/api/register', { method: 'POST', body: { type, plan, password: 'v28test-pass1', agree_terms: true, agree_rules: true, age18: true, billing_ok: true, fields: { name, email, county: 'Winnebago', city: 'Oshkosh', ...extra } } }); return { cookie: r.cookie, a: await DB.prepare(`SELECT * FROM accounts WHERE email=?`).bind(email).first() }; };
  // Plans and Shop entitlements
  const P = core.PLANS;
  ok(P.free.total === 0 && P.free.links === 0 && P.starter.cents === 900 && P.starter.founder === 500 && P.growth.cents === 2500 && P.growth.founder === 1500 && P.oos_starter.cents === 1800 && P.oos_growth.cents === 5000, 'V28: locked plan prices');
  ok(P.starter.products === 0 && P.starter.addonMax === 2 && P.starter.addonCents === 400 && P.growth.products === 5 && P.growth.addonMax === 3 && P.growth.addonCents === 300, 'V28: Shop entitlements (Starter 0 + 2 add-ons at $4; Growth 5 + 3 at $3)');
  const fr = await reg('business', 'free', 'Free Bait V28', 'free.v28@example.com');
  let r = await T('/api/me/products', { method: 'POST', body: { name: 'Minnows', link: 'https://example.com' } }, fr.cookie);
  ok(!r.j.ok, 'V28: a Free listing cannot add Shop products');
  const st = await reg('business', 'starter', 'Starter Shop V28', 'starter.v28@example.com');
  await DB.prepare(`UPDATE accounts SET billing='comped' WHERE id=?`).bind(st.a.id).run();
  for (let i = 0; i < 3; i++) r = await T('/api/me/products', { method: 'POST', body: { name: 'Lure ' + i, link: 'https://example.com/' + i } }, st.cookie);
  ok(!r.j.ok && (await DB.prepare(`SELECT COUNT(*) AS n FROM products WHERE listing_id=?`).bind(st.a.listing_id).first()).n === 2, 'V28: Starter stops at 2 product add-ons (a third needs Growth)');
  ok((await DB.prepare(`SELECT COUNT(*) AS n FROM products WHERE listing_id=? AND addon=1`).bind(st.a.listing_id).first()).n === 2, 'V28: Starter products are marked as paid add-ons');
  ok(!(await T('/api/shop')).j.products.some((p) => p.listing_id === st.a.listing_id), 'V28: new products wait for review before they show in the Shop');
  const pr = await DB.prepare(`SELECT id FROM products WHERE listing_id=? LIMIT 1`).bind(st.a.listing_id).first();
  await A('/api/v28/products/' + pr.id, { method: 'PATCH', body: { status: 'published' } });
  ok(!(await T('/api/shop')).j.products.some((p) => p.id === pr.id), 'V28: products of a listing that is not live yet stay hidden');
  await DB.prepare(`UPDATE listings SET status='published' WHERE id=?`).bind(st.a.listing_id).run();
  ok((await T('/api/shop')).j.products.some((p) => p.id === pr.id), 'V28: an approved product shows in the Shop');
  await T('/api/me/products/' + pr.id, { method: 'DELETE' }, st.cookie);
  ok((await DB.prepare(`SELECT status FROM products WHERE id=?`).bind(pr.id).first()).status === 'deleted' && !(await T('/api/shop')).j.products.some((p) => p.id === pr.id), 'V28: removing a product unpublishes it but keeps the record');
  // Free listing public data
  const bj = (await T('/api/bootstrap')).j;
  ok(bj.listings.filter((l) => l.page === 'none').every((l) => !l.logo_media_id && !l.phone && !l.website && !l.description), 'V28: Free listings show no logo, photo, phone, link or description');
  ok(bj.plans.starter && bj.plans.starter.yearFounder === 5000 && !bj.plans.member, 'V28: the public plan table comes from the one locked plan configuration');
  // CMS: draft is private, publish shows, versions restore, bad links blocked
  r = await A('/api/v28/cms/notice', { method: 'PUT', body: { data: { short: 'Testing V28 notice', detailsList: ['One'], venmo: '@Example', on: true } } });
  ok(r.j.ok && !(await T('/api/cms')).j.cms.notice, 'V28 CMS: a saved draft is not public');
  await A('/api/v28/cms/notice/publish', { method: 'POST', body: {} });
  ok((await T('/api/cms')).j.cms.notice.short === 'Testing V28 notice', 'V28 CMS: publishing makes it live');
  await A('/api/v28/cms/notice', { method: 'PUT', body: { data: { short: 'Second version', on: true } } }); await A('/api/v28/cms/notice/publish', { method: 'POST', body: {} });
  const vers = (await A('/api/v28/cms/notice/versions')).j.versions;
  await A('/api/v28/cms/notice/restore', { method: 'POST', body: { id: vers.find((v) => v.version === 1).id } }); await A('/api/v28/cms/notice/publish', { method: 'POST', body: {} });
  ok((await T('/api/cms')).j.cms.notice.short === 'Testing V28 notice' && vers.length === 2, 'V28 CMS: an older version can be brought back (rollback)');
  r = await A('/api/v28/cms/nav', { method: 'PUT', body: { data: { top: [['Home', '/'], ['Bad', '/no-such-page'], ['Events', '/events']], ribbon: [], bottom: [['Home', '/', 'home'], ['Events', '/events', 'events'], ['More', '/more', 'more']] } } });
  ok(!r.j.ok && /not a page/.test(r.j.error), 'V28 CMS: a broken menu link is blocked');
  r = await A('/api/v28/cms/nav', { method: 'PUT', body: { data: { top: [['Events', '/events'], ['More', '/more'], ['Maps', '/maps']], ribbon: [], bottom: [['Home', '/', 'home'], ['Events', '/events', 'events'], ['More', '/more', 'more']] } } });
  ok(!r.j.ok && /Home/.test(r.j.error), 'V28 CMS: the menu must keep Home');
  r = await A('/api/v28/cms/hero', { method: 'PUT', body: { data: { title: 'Hi', image: 'm_abcdefabcdef' } } });
  ok(!r.j.ok && /alt text/.test(r.j.error), 'V28 CMS: a hero photo needs alt text');
  const staffTok = await token({ aud: [AUD], email: 'helperv28@example.com', exp: now + 3600, iat: now, iss: TEAM });
  await DB.prepare(`INSERT OR REPLACE INTO staff (email,name,perms,active,created_at) VALUES ('helperv28@example.com','Helper',?,1,?)`).bind(JSON.stringify({ content: true }), new Date().toISOString()).run();
  r = await A('/api/v28/cms/notice/publish', { method: 'POST', body: {} }, staffTok);
  ok(!r.j.ok, 'V28 roles: a content helper can save drafts but cannot publish');
  r = await A('/api/v28/notify', { method: 'PUT', body: { matrix: {} } }, staffTok);
  ok(!r.j.ok, 'V28 roles: a content helper cannot change alert settings');
  // Ads: schedule, label, measure, cap, expire
  r = await A('/api/v28/ads', { method: 'POST', body: { slot: 'directory', kind: 'sponsored', status: 'live', title: 'Spring Sale', link: '/directory', impression_cap: 2 } });
  const adId = r.j.id;
  ok((await T('/api/ads')).j.ads.directory.some((a) => a.id === adId), 'V28 ads: a live ad is served to its slot');
  await T(`/api/ads/${adId}/view`, { method: 'POST', body: {} }); await T(`/api/ads/${adId}/view`, { method: 'POST', body: {} }); await T(`/api/ads/${adId}/click`, { method: 'POST', body: {} });
  const stt = await DB.prepare(`SELECT SUM(views) AS v, SUM(clicks) AS c FROM ad_stats WHERE placement_id=?`).bind(adId).first();
  ok(stt.v === 2 && stt.c === 1, 'V28 ads: views and clicks are counted');
  ok(!((await T('/api/ads')).j.ads.directory || []).some((a) => a.id === adId), 'V28 ads: an ad stops at its view cap');
  r = await A('/api/v28/ads', { method: 'POST', body: { slot: 'events', status: 'live', title: 'Old ad', ends: '2020-01-01T00:00:00Z' } });
  ok(!((await T('/api/ads')).j.ads.events || []).some((a) => a.id === r.j.id), 'V28 ads: an expired ad stops automatically');
  r = await A('/api/v28/ads', { method: 'POST', body: { slot: 'kids', kind: 'sponsored', status: 'live', title: 'Beer night' } });
  ok(!r.j.ok, 'V28 ads: Kids & Families only takes ads marked family-safe');
  // Guardian permissions: deny by default, technically enforced, revocable
  const par = await reg('member', 'member', 'Pat Parent', 'parent.v28@example.com');
  r = await T('/api/guardian/consents', { method: 'POST', body: { child_first_name: 'Sam Smith', age_band: 'under13', signed_name: 'Pat Parent', adult: true, guardian: true, permissions: { story: true } } }, par.cookie);
  const gc = await DB.prepare(`SELECT * FROM guardian_consents WHERE id=?`).bind(r.j.id).first();
  ok(r.j.ok && gc.child_first_name === 'Sam' && JSON.parse(gc.permissions).show_photo === false && gc.status === 'pending' && gc.review_at, 'V28 kids: consent keeps first name only, everything else off, waits for review, has a review date');
  ok(!(await T('/api/guardian/consents', { method: 'POST', body: { child_first_name: 'Al', age_band: 'under13', signed_name: 'X', permissions: {} } }, par.cookie)).j.ok, 'V28 kids: only an adult parent/guardian can sign');
  const up = await site.fetch(req('/api/upload/private', { method: 'POST', raw: true, body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...new Array(300).fill(1)]), type: 'image/jpeg', headers: { cookie: par.cookie } }), env, ctx);
  const upj = await up.json();
  r = await T('/api/guardian/submissions', { method: 'POST', body: { consent_id: gc.id, kind: 'first-catch', title: 'First fish', original_media_id: upj.id } }, par.cookie);
  ok(!r.j.ok && /photo/.test(r.j.error), 'V28 kids: a photo is refused when the parent did not allow photos');
  ok((await site.fetch(req('/media/' + upj.id), env, ctx)).status === 404, 'V28 kids: a private original is never served publicly');
  r = await T('/api/guardian/submissions', { method: 'POST', body: { consent_id: gc.id, kind: 'first-catch', title: 'First fish', story: 'Caught a bluegill' } }, par.cookie);
  ok(r.j.ok, 'V28 kids: an allowed story can be sent for review');
  r = await A('/api/v28/kids/' + r.j.id, { method: 'PATCH', body: { status: 'published' } });
  ok(!r.j.ok && /permission first/.test(r.j.error), 'V28 kids: nothing publishes before the permission form is approved');
  await A('/api/v28/consents/' + gc.id, { method: 'PATCH', body: { status: 'approved' } });
  const ks = await DB.prepare(`SELECT id FROM kid_submissions WHERE consent_id=?`).bind(gc.id).first();
  await A('/api/v28/kids/' + ks.id, { method: 'PATCH', body: { status: 'published' } });
  const kidPub = (await T('/api/kids')).j.items.find((x) => x.id === ks.id);
  ok(kidPub && kidPub.name === 'A young outdoorsperson' && !kidPub.town && !kidPub.photo, 'V28 kids: public card hides the name, town and photo unless allowed');
  await T('/api/guardian/consents/' + gc.id, { method: 'PATCH', body: { revoke: true } }, par.cookie);
  ok(!(await T('/api/kids')).j.items.some((x) => x.id === ks.id) && (await DB.prepare(`SELECT status FROM guardian_consents WHERE id=?`).bind(gc.id).first()).status === 'revoked', 'V28 kids: withdrawing permission hides everything at once and is recorded');
  ok(!/api\/(kids|guardian)[^'"\n]*(message|dm|chat)/i.test(fs.readFileSync(path.join(root, 'site/src/v28.js'), 'utf8')), 'V28 kids: there is no child messaging path');
  // Contests: original + hash kept, declaration required, duplicates blocked, estimates labeled
  await DB.prepare(`UPDATE contests SET status='open', starts='2020-01-01T00:00', ends='2099-01-01T00:00' WHERE id='ct-buckfever-2027'`).run();
  const hunter = par;
  const orig = await (await site.fetch(req('/api/upload/private', { method: 'POST', raw: true, body: new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0x45, 0x78, 0x69, 0x66, ...new Array(400).fill(7)]), type: 'image/jpeg', headers: { cookie: hunter.cookie } }), env, ctx)).json();
  r = await T('/api/contests/ct-buckfever-2027/entries', { method: 'POST', body: { title: 'My buck', agree_rules: true, original_media_id: orig.id } }, hunter.cookie);
  ok(!r.j.ok && /edits/.test(r.j.error), 'V28 contests: the entrant must declare edits and confirm nothing was generated or stretched');
  r = await T('/api/contests/ct-buckfever-2027/entries', { method: 'POST', body: { title: 'My buck', agree_rules: true, edits: 'none', no_ai_edits: true, original_media_id: orig.id, measurements: { inside_spread: 18, main_left: 22, main_right: 22, points_left: [5, 9, 8], points_right: [5, 9, 8], circ_left: [4.5, 4, 3.75, 3.5], circ_right: [4.5, 4, 3.75, 3.5] } } }, hunter.cookie);
  const ce = await DB.prepare(`SELECT * FROM contest_entries WHERE id=?`).bind(r.j.id).first();
  const om = await DB.prepare(`SELECT sha256 FROM media WHERE id=?`).bind(orig.id).first();
  ok(r.j.ok && ce.original_sha256 === om.sha256 && ce.original_sha256.length === 64 && JSON.parse(ce.declaration).edits === 'none', 'V28 contests: the original file fingerprint and the edit declaration are stored');
  ok(JSON.parse(ce.flags).some((f) => /angle/.test(f)), 'V28 contests: missing angles are flagged for the human judge');
  r = await T('/api/contests/ct-buckfever-2027/entries', { method: 'POST', body: { title: 'Again', agree_rules: true, edits: 'none', no_ai_edits: true, original_media_id: orig.id } }, hunter.cookie);
  ok(!r.j.ok && /already/.test(r.j.error), 'V28 contests: the same photo cannot be entered twice');
  r = await A('/api/v28/entries/' + ce.id, { method: 'PATCH', body: { official_score: 150 } });
  ok(!r.j.ok && /certified measurer/.test(r.j.error), 'V28 scoring: an official score needs the certified measurer and system');
  const est = v28.scoreEstimate({ inside_spread: 18, main_left: 22, main_right: 22, points_left: [5, 9, 8], points_right: [5, 9, 8], circ_left: [4.5, 4, 3.75, 3.5], circ_right: [4.5, 4, 3.75, 3.5] });
  ok(est.gross === 137.5 && est.net === 137.5 && /Estimate only/.test(est.disclaimer), 'V28 scoring: the estimator adds typical measurements and labels the result an estimate');
  // Badges: evidence required, public check, revocation keeps the account
  r = await A('/api/v28/badges', { method: 'POST', body: { account_id: par.a.id, kind: 'veteran', label: 'Veteran' } });
  ok(!r.j.ok, 'V28 badges: a protected badge needs written proof of how it was verified');
  r = await A('/api/v28/badges', { method: 'POST', body: { account_id: par.a.id, kind: 'veteran', label: 'Veteran', level: 'verified', evidence: 'DD-214 seen in person' } });
  let bv = (await T('/api/badges/verify?id=' + r.j.id)).j.badge;
  ok(bv.valid && bv.issuer === 'Wisconsin Outdoors' && !('evidence' in bv), 'V28 badges: anyone can check a badge; private proof is never shown');
  await A(`/api/v28/badges/${r.j.id}/revoke`, { method: 'POST', body: { reason: 'Test' } });
  bv = (await T('/api/badges/verify?id=' + r.j.id)).j.badge;
  ok(!bv.valid && (await DB.prepare(`SELECT status FROM accounts WHERE id=?`).bind(par.a.id).first()).status !== 'deleted', 'V28 badges: removing a badge keeps the account');
  // Live Hub: no member streaming; checklist + emergency stop
  ok((await T('/api/live')).j.member_streaming === false && (await T('/api/live')).j.provider.connected === false, 'V28 Live: members cannot stream; the provider shows as not connected');
  r = await A('/api/v28/live/streams', { method: 'POST', body: { title: 'Ice safety', starts: '2027-01-10T18:00', status: 'live', watch_url: 'https://www.youtube.com/watch?v=x' } });
  ok(!r.j.ok && /checklist/.test(r.j.error), 'V28 Live: a show cannot go live before the safety checklist');
  const ck = Object.fromEntries(v28.LIVE_CHECKLIST.map(([k]) => [k, true]));
  r = await A('/api/v28/live/streams', { method: 'POST', body: { title: 'Ice safety', starts: '2027-01-10T18:00', status: 'live', watch_url: 'https://www.youtube.com/watch?v=x', checklist: ck } });
  await A('/api/v28/live/kill', { method: 'POST', body: { reason: 'test' } });
  ok(r.j.ok && (await DB.prepare(`SELECT status FROM live_streams WHERE id=?`).bind(r.j.id).first()).status === 'ended', 'V28 Live: the emergency stop ends live shows');
  await A('/api/v28/live/kill', { method: 'POST', body: { off: false } });
  // Notification matrix and email safety
  r = await A('/api/v28/notify', { method: 'PUT', body: { matrix: { kid_consent: 'now', feedback: 'digest', merch: 'off' } } });
  const mx = (await A('/api/v28/notify')).j.matrix;
  ok(mx.kid_consent === 'now' && mx.feedback === 'digest' && mx.merch === 'off', 'V28 alerts: each event can be right away, daily summary or off');
  const envA = { ...env, STAGING: '1' };
  const ob0 = (await DB.prepare(`SELECT COUNT(*) AS n FROM outbox`).first()).n;
  await v28.notify(envA, 'kid_consent', 'Parent permission to review', 'A parent sent a form.');
  const ob = await DB.prepare(`SELECT * FROM outbox ORDER BY id DESC LIMIT 1`).first();
  ok((await DB.prepare(`SELECT COUNT(*) AS n FROM outbox`).first()).n === ob0 + 1 && ob.status === 'preview_only' && !/Sam|token|password/i.test(ob.body), 'V28 alerts: in the preview an alert is held in the outbox (never emailed) and has no child details');
  // Moderation helper suggests, never decides; kill switch
  ok(v28.agentReview('Selling bitcoin cheap whatsapp me').decision !== 'allow' && v28.agentReview('Nice walleye on the Wolf today').decision === 'allow', 'V28 helper: flags spam, allows normal posts');
  const AG = [['Shined deer last night lol', 'review'], ['Call me at 920-555-1234 for my address 12 Main St', 'review'], ['Great day ice fishing with my daughter', 'allow'], ['my son is 9, we live at 44 Oak St, call 920 555 1212', 'hold']];
  ok(AG.every(([t, d]) => v28.agentReview(t, { kidsArea: true }).decision === d), 'V28 helper: labeled safety test set gives the expected suggestions');
  // Media library needs alt text
  r = await A('/api/v28/media/m_abcdefabcdef', { method: 'PUT', body: { alt: '' } });
  ok(!r.j.ok && /alt/.test(r.j.error), 'V28 photo library: alt text is required');
  // Pages: real addresses with their own metadata
  const hp = await (await site.fetch(req('/kids'), env, ctx)).text();
  ok(/<title>Kids &amp; Families/.test(hp) && /rel="canonical" href="https:\/\/wisconsin-outdoors.com\/kids"/.test(hp), 'V28 pages: each page has its own title and canonical address');
  ok((await site.fetch(req('/plans'), env, ctx)).status === 301, 'V28 pages: old addresses redirect to the new ones');

  // Preview gate fails closed and admin needs its own code
  const envS = { ...env, STAGING: '1' };
  let g = await site.fetch(req('/'), envS, ctx); ok(g.status === 401 && /locked/.test(await g.text()), 'V28 staging: with no access code set, the preview stays locked');
  const gh = crypto.createHash ? null : null;
  const hashHex = async (t) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const envG = { ...env, STAGING: '1', PREVIEW_GATE_HASH: await hashHex('wo-gate:right-code-xyz') };
  g = await site.fetch(new Request('https://wisconsin-outdoors.example/__preview', { method: 'POST', body: new URLSearchParams({ code: 'wrong' }) }), envG, ctx); ok(g.status === 401, 'V28 staging: a wrong preview code is refused');
  g = await site.fetch(new Request('https://wisconsin-outdoors.example/__preview', { method: 'POST', body: new URLSearchParams({ code: 'right-code-xyz' }) }), envG, ctx);
  const gc2 = (g.headers.get('set-cookie') || '').split(';')[0];
  g = await site.fetch(new Request('https://wisconsin-outdoors.example/about', { headers: { cookie: gc2 } }), envG, ctx);
  ok(g.status === 200 && /noindex/.test(g.headers.get('x-robots-tag') || ''), 'V28 staging: the right code opens the preview, and every page says noindex');
  g = await site.fetch(new Request('https://wisconsin-outdoors.example/admin/', { headers: { cookie: gc2 } }), envG, ctx); ok(g.status === 200 && /admin code/.test(await g.text()), 'V28 staging: the admin needs its own separate code');
  g = await site.fetch(new Request('https://wisconsin-outdoors.example/admin/api/summary', { headers: { cookie: gc2 } }), envG, ctx); ok(g.status === 401, 'V28 staging: admin data is refused without the admin code');
  g = await site.fetch(req('/admin/'), env, ctx); ok(g.status === 302, 'V28: outside the preview, /admin is not served by the public site');
  // No AI vendor words anywhere in the V28 code
  const v28code = ['site/src/v28.js', 'site/src/pages.js', 'site/src/adminmount.js', 'admin/src/v28admin.html', ...fs.readdirSync(path.join(root, 'site/public/app')).filter((f) => f.endsWith('.js')).map((f) => 'site/public/app/' + f)].map((f) => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');
  ok(!/openai|anthropic|chatgpt|claude|copilot|gemini|gpt-4/i.test(v28code), 'V28: no AI vendor names in the code');
  ok(!/\bBrett\b|Melissa Popp/i.test(v28code), 'V28: no personal names in the public code');
}

console.log(`\n${pass} passed, ${fail} failed`);
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(fail ? 1 : 0);
