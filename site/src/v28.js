// Wisconsin Outdoors V28: site editor (CMS), ad inventory, Shop products, merch requests, Live Hub, Kids & Families with
// parent-controlled permissions, contests (originals preserved), verified badges, the notification matrix and the
// moderation helper. Every change here is ADD-ONLY: new tables and new columns. Nothing existing is renamed or removed.
import { json, nowIso, randomId, clean, cleanUrl, isEmail, getSettings, notifyOwner, sendEmail, SCHEMA_STEPS, PLANS, monthSlotFor } from '../../shared/core.js';

// ---------- schema (runs once per schema version, safe to run again) ----------
export const V28_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS cms (key TEXT PRIMARY KEY, draft TEXT, published TEXT, version INTEGER NOT NULL DEFAULT 0, updated_by TEXT, updated_at TEXT, published_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS cms_versions (id INTEGER PRIMARY KEY AUTOINCREMENT, key TEXT NOT NULL, data TEXT, version INTEGER NOT NULL, who TEXT, note TEXT, at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS cms_versions_key ON cms_versions(key, version)`,
  `CREATE TABLE IF NOT EXISTS ad_placements (id TEXT PRIMARY KEY, slot TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'house', title TEXT NOT NULL, body TEXT, image_media_id TEXT, link TEXT,
     listing_id TEXT, starts TEXT, ends TEXT, status TEXT NOT NULL DEFAULT 'draft', weight INTEGER NOT NULL DEFAULT 1, price_text TEXT, notes TEXT,
     impression_cap INTEGER, fixed INTEGER NOT NULL DEFAULT 0, eligible_plan TEXT, region TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ad_stats (placement_id TEXT NOT NULL, day TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (placement_id, day))`,
  `CREATE TABLE IF NOT EXISTS products (id TEXT PRIMARY KEY, listing_id TEXT, account_id TEXT, seller TEXT NOT NULL DEFAULT 'business', name TEXT NOT NULL, price_text TEXT, description TEXT,
     image_media_id TEXT, link TEXT, sizes TEXT, colors TEXT, addon INTEGER NOT NULL DEFAULT 0, sort INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS products_listing ON products(listing_id, status)`,
  `CREATE TABLE IF NOT EXISTS merch_requests (id TEXT PRIMARY KEY, product_id TEXT, account_id TEXT, name TEXT NOT NULL, email TEXT, item TEXT NOT NULL, size TEXT, color TEXT, qty INTEGER NOT NULL DEFAULT 1,
     notes TEXT, quoted_text TEXT, status TEXT NOT NULL DEFAULT 'requested', history TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS live_channels (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT, provider TEXT NOT NULL DEFAULT 'link', channel_url TEXT, status TEXT NOT NULL DEFAULT 'active', sort INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS live_streams (id TEXT PRIMARY KEY, channel_id TEXT NOT NULL, title TEXT NOT NULL, description TEXT, starts TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'scheduled',
     watch_url TEXT, replay_url TEXT, kids_ok INTEGER NOT NULL DEFAULT 0, ends TEXT, category TEXT, checklist TEXT, host TEXT, stopped_by TEXT, stop_reason TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  // Children's permissions: deny by default. A parent/guardian (an adult account) controls every permission. The signed consent
  // record is private (admin only). Children never get accounts, messages or public profiles.
  `CREATE TABLE IF NOT EXISTS guardian_consents (id TEXT PRIMARY KEY, guardian_account_id TEXT NOT NULL, child_first_name TEXT NOT NULL, age_band TEXT NOT NULL,
     permissions TEXT NOT NULL DEFAULT '{}', consent_version TEXT NOT NULL, signed_name TEXT NOT NULL, signed_at TEXT NOT NULL, relationship TEXT,
     contact_email TEXT, effective_at TEXT, review_at TEXT, consent_media_id TEXT, history TEXT,
     status TEXT NOT NULL DEFAULT 'pending', reviewed_by TEXT, reviewed_at TEXT, revoked_at TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS kid_submissions (id TEXT PRIMARY KEY, consent_id TEXT NOT NULL, guardian_account_id TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, story TEXT,
     original_media_id TEXT, public_media_id TEXT, faces TEXT, show_town INTEGER NOT NULL DEFAULT 0, town TEXT, status TEXT NOT NULL DEFAULT 'pending', admin_note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS contests (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, rules TEXT, starts TEXT NOT NULL, ends TEXT NOT NULL, scoring TEXT NOT NULL DEFAULT 'none',
     status TEXT NOT NULL DEFAULT 'draft', created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS contest_entries (id TEXT PRIMARY KEY, contest_id TEXT NOT NULL, account_id TEXT NOT NULL, author TEXT, title TEXT NOT NULL, species TEXT, county TEXT,
     measurements TEXT, estimate REAL, official_score REAL, official_by TEXT, official_system TEXT, original_media_id TEXT, original_sha256 TEXT, original_size INTEGER,
     display_media_id TEXT, consent_id TEXT, declaration TEXT, flags TEXT, extra_media TEXT, status TEXT NOT NULL DEFAULT 'pending', admin_note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS media_library (media_id TEXT PRIMARY KEY, title TEXT, alt TEXT, caption TEXT, credit TEXT, rights TEXT, focal_x INTEGER NOT NULL DEFAULT 50, focal_y INTEGER NOT NULL DEFAULT 50,
     tags TEXT, archived INTEGER NOT NULL DEFAULT 0, created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS agent_actions (id TEXT PRIMARY KEY, object_type TEXT NOT NULL, object_id TEXT NOT NULL, decision TEXT NOT NULL, score INTEGER, reasons TEXT, policy_version TEXT,
     status TEXT NOT NULL DEFAULT 'proposed', reviewed_by TEXT, reviewed_at TEXT, created_at TEXT NOT NULL)`,
];
export const V28_MIGRATIONS = [
  `ALTER TABLE media ADD COLUMN private INTEGER NOT NULL DEFAULT 0`,        // private originals (consent files, unblurred kid photos, contest originals) are never served publicly
  `ALTER TABLE media ADD COLUMN sha256 TEXT`,
  `ALTER TABLE badges ADD COLUMN issuer TEXT`, `ALTER TABLE badges ADD COLUMN level TEXT`, `ALTER TABLE badges ADD COLUMN evidence TEXT`,
  `ALTER TABLE badges ADD COLUMN revoked_at TEXT`, `ALTER TABLE badges ADD COLUMN revoke_reason TEXT`, `ALTER TABLE badges ADD COLUMN listing_id TEXT`,
  // Curated audience tags set by admin (JSON list: "family", "accessible"). Kids & Families and Accessible pages show only tagged items.
  `ALTER TABLE listings ADD COLUMN audience TEXT`, `ALTER TABLE places ADD COLUMN audience TEXT`,
];
export const CONSENT_VERSION = 'kids-2026-12-14';
// What a parent can allow. Everything starts OFF. Messages and public profiles for children do not exist at all.
export const KID_PERMS = {
  story: 'Share a written story or achievement',
  show_first_name: 'Show my child\'s first name or nickname',
  show_photo: 'Upload and show a photo (faces blurred unless I allow faces)',
  show_face: 'Allow my child\'s face to show',
  video: 'Upload and show a video (when video uploads open)',
  show_town: 'Show a broad area only (town or county; never a street, school or exact spot)',
  wall: 'Put it on the Kids Wall / first-catch gallery',
  reshare: 'Reshare on Wisconsin Outdoors social pages (Facebook)',
  contests: 'Enter kids contests I choose',
  livestream: 'Appear in a supervised owner/staff livestream',
  updates: 'Email me about my child\'s submissions',
};
export const AD_SLOTS = { home_top: 'Homepage top', home_mid: 'Homepage middle', directory: 'Directory', maps: 'Maps & places', events: 'Events', community: 'Community feed', tools: 'Free tools & printable PDFs', county: 'County pages', region: 'Lake / river / region pages', shop: 'Shop', creators: 'Creators & podcasts', games: 'Games page', kids: 'Kids & Families (family-safe only)', live: 'Live Hub' };
// Owner-editable notification matrix: what sends an email to the owner address. Everything is also listed in the admin.
export const NOTIFY_EVENTS = {
  new_member: 'New member joined', new_business: 'New business listing or claim', paid_request: 'Paid plan request', ad_request: 'Ad or sponsorship request',
  report: 'Something was reported', kid_consent: 'Parent consent waiting for review', kid_submission: 'Kids submission waiting', contest_entry: 'Contest entry waiting',
  merch: 'Merch request', product: 'Shop product waiting for review', live: 'Live Hub change', agent: 'Moderation helper flagged something', feedback: 'Feedback message',
};
// Each event: 'now' (email right away), 'digest' (daily summary) or 'off'. Safety-sensitive events default to now.
const DIGEST_OK = ['new_member', 'merch', 'product', 'live', 'feedback'];
const DEFAULT_MATRIX = Object.fromEntries(Object.keys(NOTIFY_EVENTS).map((k) => [k, DIGEST_OK.includes(k) ? 'digest' : 'now']));
const modeOf = (v, k) => (v === true ? 'now' : v === false ? 'off' : ['now', 'digest', 'off'].includes(v) ? v : DEFAULT_MATRIX[k]);

let stepAdded = false;
export function registerV28Schema() {
  if (stepAdded) return; stepAdded = true;
  SCHEMA_STEPS.push(async (db) => {
    for (const s of V28_SCHEMA) await db.prepare(s).run();
    for (const s of V28_MIGRATIONS) { try { await db.prepare(s).run(); } catch {} }
    // Starter content: only added when missing (INSERT OR IGNORE), never over the owner's own edits.
    const n = nowIso();
    await db.prepare(`INSERT OR IGNORE INTO live_channels (id,name,description,provider,status,sort,created_at) VALUES ('lc-main','Wisconsin Outdoors Live','Tutorials, event coverage and Q&A from Wisconsin Outdoors.','link','active',0,?)`).bind(n).run();
    await db.prepare(`INSERT OR IGNORE INTO contests (id,name,kind,rules,starts,ends,scoring,status,created_at,updated_at) VALUES ('ct-buckfever-2027','BuckFever 2027','buckfever',?, '2027-11-01T00:00','2027-11-30T23:59','bc_estimate','draft',?,?)`)
      .bind('All hunting-season bucks count. Submit a clear photo and your own measurements. Scores shown here are ESTIMATES only; official Boone and Crockett or Pope and Young scores come only from certified measurers after the required drying period. Follow all Wisconsin DNR rules, including registration.', n, n).run();
  });
}

// ---------- notification matrix ----------
export async function notify(env, event, subject, text) {
  try {
    const s = await getSettings(env.DB);
    let m = DEFAULT_MATRIX; try { m = { ...DEFAULT_MATRIX, ...JSON.parse(s.notify_matrix || '{}') }; } catch {}
    const mode = modeOf(m[event], event);
    if (mode === 'off') return { ok: true, skipped: true };
    if (mode === 'digest') {
      const line = new Date().toISOString().slice(0, 16) + ' ' + subject + '\n';
      await env.DB.prepare(`INSERT INTO settings (k,v) VALUES ('alert_queue', ?) ON CONFLICT(k) DO UPDATE SET v=substr(COALESCE(settings.v,'')||?, -6000)`).bind(line, line).run();
      return { ok: true, queued: true };
    }
    // Short heads-up only: never private documents, child details or reset links. The record itself is in the admin.
    return await notifyOwner(env, 'test', subject, text);
  } catch { return { ok: false }; }
}

// ---------- site editor checks: block broken/duplicate links, missing alt text, empty required fields ----------
export const KNOWN_ROUTES = /^\/(|community(\/new)?|explore(\/[a-z0-9-]+)?|maps|events(\/[^/]+)?|directory|tools(\/[a-z0-9-]+)?|games|business-of-the-(month|week)|more|founding-partners|add-business|claim|advertise|sponsors|supporters|pricing|shop(\/list)?|creators|samples|designer|poppn-productions|facebook-post|forums(\/[a-z0-9-]+)?|kids|veterans|volunteer|buckfever|scoring|live|badges|dnr-licensing|about|feedback|legal(\/[a-z-]+)?|login|join|account|search|county\/[a-z0-9-]+|business\/[a-z0-9-]+|p\/[a-z0-9-]+|guardian)(\?[^#]*)?$/;
export function validateCms(key, v) {
  const linkOk = (h) => /^https:\/\//.test(h) || KNOWN_ROUTES.test(h);
  if (key === 'nav') {
    for (const [name, list, min, max] of [['Top menu', v.top, 3, 12], ['Ribbon', v.ribbon, 0, 8], ['Bottom bar', v.bottom, 3, 5]]) {
      if (list.length < min) return `${name} needs at least ${min} links.`;
      if (list.length > max) return `${name} can have at most ${max} links.`;
      const seen = new Set();
      for (const [t, h] of list) { if (!linkOk(h)) return `"${t}" goes to ${h}, which is not a page on the site. Use a page like /events or a full https:// link.`; if (seen.has(h)) return `${name} has the same link twice (${h}).`; seen.add(h); if (t.length > 26 && name !== 'Ribbon') return `"${t}" is too long for the menu.`; }
    }
    if (!v.top.some(([, h]) => h === '/')) return 'The top menu must keep a Home link.';
  }
  if (key === 'hero') { if (!v.title) return 'The hero needs a title.'; if (v.image && /^m_/.test(v.image) && !v.alt) return 'Add alt text for the hero photo.'; for (const c of [v.cta1, v.cta2]) if (c && !linkOk(c[1])) return `Button "${c[0]}" goes to a page that doesn't exist.`; }
  if (key === 'notice' && v.on && !v.short) return 'The notice needs a short line.';
  if (key === 'pages') { const seen = new Set(); for (const pg of v.items) { if (seen.has(pg.slug)) return `Two pages use the address /p/${pg.slug}.`; seen.add(pg.slug); if (!pg.body) return `Page "${pg.title}" has no text.`; } }
  return null;
}
export const LIVE_CHECKLIST = [['provider', 'Streaming service is connected and this stream\'s key is private'], ['moderator', 'A moderator is watching chat and reports'], ['nokill', 'No live harvest/kill and no exact hunting or fishing spot will be shown'], ['kids', 'Any child on camera has guardian livestream permission and is supervised'], ['stop', 'I know how to stop the stream and use the emergency stop']];
export const liveProvider = (env) => (env.STREAM_PROVIDER ? { name: env.STREAM_PROVIDER, connected: true } : { name: 'Not connected yet', connected: false, step: 'Choose a streaming service (for example YouTube Live or Cloudflare Stream) and add its private stream key in Cloudflare. Until then, shows can be scheduled and replays linked.' });

// ---------- helpers ----------
const arr = (t) => { try { const v = JSON.parse(t || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const obj = (t) => { try { const v = JSON.parse(t || '{}'); return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; } catch { return {}; } };
async function sha256hex(buf) { const h = await crypto.subtle.digest('SHA-256', buf); return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, '0')).join(''); }
const toBytes = (v) => (v instanceof Uint8Array ? v : v instanceof ArrayBuffer ? new Uint8Array(v) : Uint8Array.from(v || []));
const okMedia = (id) => /^m_[a-z0-9]{12}$/.test(String(id || ''));

// Publishable CMS keys and what each holds. Values are plain JSON (text, links); no code from the editor ever runs.
export const CMS_KEYS = {
  nav: 'Top menu, ribbon and bottom bar', notice: 'Growing-site notice', hero: 'Homepage hero', home: 'Homepage sections (order, on/off, titles)',
  footer: 'Footer text', explore: 'Explore tiles', tools: 'Free tools list', about: 'About page', more: 'More page', pages: 'Extra pages and policies', seo: 'Page titles and descriptions', theme: 'Colors and fonts',
};
export function cleanCms(key, v) {
  const t = (x, n = 300) => clean(x, n) || '';
  const link = (h) => { h = String(h || '').trim(); return /^\/[a-z0-9/_?=&.-]*$/i.test(h) ? h : cleanUrl(h) || ''; };
  const pairs = (a, n) => (Array.isArray(a) ? a : []).slice(0, n).map((p) => Array.isArray(p) ? [t(p[0], 40), link(p[1]), p[2] ? t(p[2], 20) : undefined].filter((x) => x !== undefined) : null).filter((p) => p && p[0] && p[1]);
  if (key === 'nav') return { top: pairs(v.top, 12), ribbon: pairs(v.ribbon, 8), bottom: pairs(v.bottom, 5) };
  if (key === 'notice') return { short: t(v.short, 160), detailsList: (Array.isArray(v.detailsList) ? v.detailsList : []).slice(0, 6).map((x) => t(x, 400)).filter(Boolean), venmo: t(v.venmo, 40), on: v.on !== false };
  if (key === 'hero') return { title: t(v.title, 80), subtitle: t(v.subtitle, 300), image: /^\/img\/[a-z0-9-]+\.(jpg|png|webp)$/.test(v.image || '') || okMedia(v.image) ? v.image : '', alt: t(v.alt, 200),
    focal_x: Math.max(0, Math.min(100, Math.round(Number(v.focal_x ?? 50)))), focal_y: Math.max(0, Math.min(100, Math.round(Number(v.focal_y ?? 50)))),
    starts: t(v.starts, 25) || null, ends: t(v.ends, 25) || null, cta1: pairs([v.cta1], 1)[0] || null, cta2: pairs([v.cta2], 1)[0] || null };
  if (key === 'home') return { sections: (Array.isArray(v.sections) ? v.sections : []).slice(0, 20).map((s) => ({ id: t(s.id, 30), on: s.on !== false, title: t(s.title, 80) })).filter((s) => s.id) };
  if (key === 'pages') return { items: (Array.isArray(v.items) ? v.items : []).slice(0, 40).map((p) => ({ slug: String(p.slug || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 50), title: t(p.title, 100), body: t(p.body, 20000), on: p.on !== false })).filter((p) => p.slug && p.title) };
  if (key === 'seo') return Object.fromEntries(Object.entries(v || {}).slice(0, 80).map(([k, x]) => [String(k).slice(0, 80), { title: t(x && x.title, 70), desc: t(x && x.desc, 170) }]));
  if (key === 'theme') return { accent: /^#[0-9a-f]{6}$/i.test(v.accent || '') ? v.accent : '', green: /^#[0-9a-f]{6}$/i.test(v.green || '') ? v.green : '' };
  if (['about', 'more', 'footer'].includes(key)) return { title: t(v.title, 100), body: t(v.body, 20000) };
  if (key === 'explore' || key === 'tools') return { items: (Array.isArray(v.items) ? v.items : []).slice(0, 30).map((x) => ({ id: t(x.id, 30), title: t(x.title, 60), text: t(x.text, 200), on: x.on !== false,
    ...(key === 'explore' ? { image: /^\/img\/[a-z0-9/_-]+\.(jpg|png|webp)$/.test(x.image || '') || okMedia(x.image) ? x.image : '', alt: t(x.alt, 200),
      focal_x: Math.max(0, Math.min(100, Math.round(Number(x.focal_x ?? 50)))), focal_y: Math.max(0, Math.min(100, Math.round(Number(x.focal_y ?? 50)))) } : {}) })).filter((x) => x.id) };
  return null;
}
export async function publishedCms(db) {
  try { const { results } = await db.prepare(`SELECT key, published FROM cms WHERE published IS NOT NULL`).all(); return Object.fromEntries(results.map((r) => [r.key, obj(r.published)])); } catch { return {}; }
}

// Active ads for each slot (labeled Sponsored on the page). House ads are Wisconsin Outdoors' own promos.
export async function activeAds(db) {
  const n = nowIso();
  try {
    // Expired ads stop by date; an ad that reached its view cap stops too. Fixed placements always show first.
    const { results } = await db.prepare(`SELECT a.id,a.slot,a.kind,a.title,a.body,a.image_media_id,a.link,a.listing_id,a.weight,a.fixed,a.region FROM ad_placements a WHERE a.status='live' AND (a.starts IS NULL OR a.starts<=?) AND (a.ends IS NULL OR a.ends>=?)
       AND (a.impression_cap IS NULL OR a.impression_cap > COALESCE((SELECT SUM(views) FROM ad_stats WHERE placement_id=a.id),0)) ORDER BY a.fixed DESC`).bind(n, n).all();
    const by = {}; for (const a of results) (by[a.slot] = by[a.slot] || []).push(a); return by;
  } catch { return {}; }
}

// ---------- public routes ----------
export function makeV28(H) {
  const { currentAccount, sameSite, readJson, limited } = H;
  async function body(req) { try { return await readJson(req); } catch { return null; } }
  const need = async (req, env) => { const a = await currentAccount(req, env); return a && a.status === 'active' ? a : null; };

  async function route(req, env, p, m, url) {
    let mm;
    if (p === '/api/cms' && m === 'GET') return json({ ok: true, cms: await publishedCms(env.DB) });
    if ((mm = p.match(/^\/api\/cms\/preview\/([a-z]+)$/)) && m === 'GET') {
      // Draft preview is for signed-in owner/staff only (checked by the admin mount, which sets this flag).
      if (!globalThis.__WO_IS_ADMIN || !(await globalThis.__WO_IS_ADMIN(req, env))) return json({ ok: false, error: 'Not allowed.' }, 403);
      const r = await env.DB.prepare(`SELECT draft FROM cms WHERE key=?`).bind(mm[1]).first();
      return json({ ok: true, draft: r ? obj(r.draft) : null });
    }
    if (p === '/api/ads' && m === 'GET') return json({ ok: true, ads: await activeAds(env.DB) });
    if ((mm = p.match(/^\/api\/ads\/([a-z0-9_-]{6,40})\/(view|click)$/)) && m === 'POST') {
      const day = new Date().toISOString().slice(0, 10), col = mm[2] === 'view' ? 'views' : 'clicks';
      const rl = await limited(env, req, 'ad' + mm[2] + mm[1], mm[2] === 'view' ? 30 : 10, 3600); if (rl.blocked) return json({ ok: true });
      await env.DB.prepare(`INSERT INTO ad_stats (placement_id,day,${col}) VALUES (?,?,1) ON CONFLICT(placement_id,day) DO UPDATE SET ${col}=${col}+1`).bind(mm[1], day).run();
      return json({ ok: true });
    }
    // Shop: Wisconsin Outdoors merch + approved products from paid listings that include products.
    if (p === '/api/shop' && m === 'GET') {
      const { results } = await env.DB.prepare(`SELECT p.id,p.listing_id,p.seller,p.name,p.price_text,p.description,p.image_media_id,p.link,p.sizes,p.colors,l.name AS business,l.slug
        FROM products p LEFT JOIN listings l ON l.id=p.listing_id WHERE p.status='published' AND (p.seller='wo' OR l.status='published') ORDER BY p.seller='wo' DESC, p.sort, p.name LIMIT 500`).all();
      return json({ ok: true, products: results.map((r) => ({ ...r, sizes: arr(r.sizes), colors: arr(r.colors) })) });
    }
    if ((mm = p.match(/^\/api\/business\/([a-z0-9-]{2,80})\/products$/)) && m === 'GET') {
      const { results } = await env.DB.prepare(`SELECT p.id,p.name,p.price_text,p.description,p.image_media_id,p.link,p.sizes,p.colors FROM products p JOIN listings l ON l.id=p.listing_id
        WHERE (l.slug=? OR l.id=?) AND p.status='published' ORDER BY p.sort, p.name LIMIT 20`).bind(mm[1], mm[1]).all();
      return json({ ok: true, products: results.map((r) => ({ ...r, sizes: arr(r.sizes), colors: arr(r.colors) })) });
    }
    if (p === '/api/me/products' && (m === 'GET' || m === 'POST')) return myProducts(req, env, m);
    if ((mm = p.match(/^\/api\/me\/products\/(pr-[a-z0-9]{10})$/)) && (m === 'PATCH' || m === 'DELETE')) return myProduct(req, env, m, mm[1]);
    if (p === '/api/merch' && m === 'POST') return merchRequest(req, env);
    // Live Hub
    if (p === '/api/live' && m === 'GET') {
      const [c, s] = await Promise.all([
        env.DB.prepare(`SELECT id,name,description,provider,channel_url FROM live_channels WHERE status='active' ORDER BY sort,name`).all(),
        env.DB.prepare(`SELECT id,channel_id,title,description,starts,status,watch_url,replay_url,kids_ok FROM live_streams WHERE status!='hidden' ORDER BY starts DESC LIMIT 100`).all()]);
      const st = await getSettings(env.DB);
      return json({ ok: true, channels: c.results, streams: s.results, provider: liveProvider(env), killed: st.live_kill === '1', member_streaming: false });
    }
    // Kids & Families
    if (p === '/api/kids' && m === 'GET') {
      const { results } = await env.DB.prepare(`SELECT k.id,k.kind,k.title,k.story,k.public_media_id,k.town,k.show_town,k.created_at,g.child_first_name,g.permissions FROM kid_submissions k JOIN guardian_consents g ON g.id=k.consent_id
        WHERE k.status='published' AND g.status='approved' ORDER BY k.created_at DESC LIMIT 100`).all();
      return json({ ok: true, items: results.map((r) => publicKid(r)) });
    }
    if (p === '/api/guardian' && m === 'GET') return guardianList(req, env);
    if (p === '/api/guardian/consents' && m === 'POST') return guardianConsent(req, env);
    if ((mm = p.match(/^\/api\/guardian\/consents\/(gc-[a-z0-9]{10})$/)) && m === 'PATCH') return guardianUpdate(req, env, mm[1]);
    if (p === '/api/guardian/submissions' && m === 'POST') return kidSubmit(req, env);
    if (p === '/api/upload/private' && m === 'POST') return privateUpload(req, env);
    // Contests
    if (p === '/api/contests' && m === 'GET') {
      const { results } = await env.DB.prepare(`SELECT id,name,kind,rules,starts,ends,scoring,status FROM contests WHERE status IN ('open','closed','judged') ORDER BY starts DESC`).all();
      const { results: e } = await env.DB.prepare(`SELECT e.id,e.contest_id,e.author,e.title,e.species,e.county,e.estimate,e.official_score,e.official_system,e.display_media_id,e.created_at FROM contest_entries e
        JOIN contests c ON c.id=e.contest_id WHERE e.status='published' ORDER BY COALESCE(e.official_score,e.estimate) DESC LIMIT 300`).all();
      return json({ ok: true, contests: results, entries: e });
    }
    if ((mm = p.match(/^\/api\/contests\/(ct-[a-z0-9-]{4,40})\/entries$/)) && m === 'POST') return contestEnter(req, env, mm[1]);
    if (p === '/api/scoring/estimate' && m === 'POST') { const b = await body(req); return json({ ok: true, ...scoreEstimate(b || {}) }); }
    if (p === '/api/badges/verify' && m === 'GET') {
      const id = url.searchParams.get('id') || '';
      const b = await env.DB.prepare(`SELECT id,kind,label,level,issuer,verified,starts,ends,status,revoked_at FROM badges WHERE id=?`).bind(id).first();
      if (!b) return json({ ok: false, error: 'No badge with that number.' }, 404);
      const valid = b.status === 'active' && !b.revoked_at && b.verified && (!b.ends || b.ends >= nowIso());
      return json({ ok: true, badge: { ...b, valid } });
    }
    if (p === '/api/plans' && m === 'GET') return json({ ok: true, plans: publicPlans() });
    return null;
  }

  // Products: the plan decides how many (Growth includes 5, Starter none; add-ons up to the plan's max, billed by invoice).
  async function myProducts(req, env, m) {
    const a = await need(req, env); if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
    if (!a.listing_id) return json({ ok: false, error: 'Products belong to a business, creator or podcast listing.' }, 400);
    const plan = PLANS[a.plan] || PLANS.free;
    const room = (plan.products || 0) + (plan.addonMax || 0);
    if (m === 'GET') {
      const { results } = await env.DB.prepare(`SELECT * FROM products WHERE listing_id=? AND status!='deleted' ORDER BY sort,name`).bind(a.listing_id).all();
      return json({ ok: true, products: results.map((r) => ({ ...r, sizes: arr(r.sizes), colors: arr(r.colors) })), included: plan.products || 0, addonMax: plan.addonMax || 0, addonCents: plan.addonCents || 0 });
    }
    if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
    const b = await body(req); if (!b) return json({ ok: false, error: 'Please try again.' }, 400);
    const used = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM products WHERE listing_id=? AND status!='deleted'`).bind(a.listing_id).first()).n;
    if (used >= room) return json({ ok: false, error: room ? `Your plan allows ${room} product cards in all.` : 'Your plan does not include Shop products. Starter can add up to 2 product cards as add-ons; Growth includes 5.' }, 400);
    const p = cleanProduct(b); if (!p.name) return json({ ok: false, error: 'Please give the product a name.' }, 400);
    const id = randomId('pr-', 10), n = nowIso(), addon = used >= (plan.products || 0) ? 1 : 0;
    await env.DB.prepare(`INSERT INTO products (id,listing_id,account_id,seller,name,price_text,description,image_media_id,link,sizes,colors,addon,sort,status,created_at,updated_at) VALUES (?,?,?,'business',?,?,?,?,?,?,?,?,?,'pending',?,?)`)
      .bind(id, a.listing_id, a.id, p.name, p.price_text, p.description, p.image_media_id, p.link, JSON.stringify(p.sizes), JSON.stringify(p.colors), addon, used, n, n).run();
    await notify(env, 'product', 'New Shop product to review', `${a.name} added "${p.name}"${addon ? ' (an add-on card)' : ''}.`);
    return json({ ok: true, id, addon: !!addon, note: 'Thanks! Products are checked before they show in the Shop.' + (addon ? ' This is an add-on card; it is added to your next invoice.' : '') });
  }
  async function myProduct(req, env, m, id) {
    const a = await need(req, env); if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
    if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
    const r = await env.DB.prepare(`SELECT * FROM products WHERE id=? AND listing_id=?`).bind(id, a.listing_id || '-').first();
    if (!r) return json({ ok: false, error: 'Not found.' }, 404);
    if (m === 'DELETE') { await env.DB.prepare(`UPDATE products SET status='deleted', updated_at=? WHERE id=?`).bind(nowIso(), id).run(); return json({ ok: true }); }
    const b = await body(req); const p = cleanProduct({ ...r, sizes: arr(r.sizes), colors: arr(r.colors), ...b });
    await env.DB.prepare(`UPDATE products SET name=?,price_text=?,description=?,image_media_id=?,link=?,sizes=?,colors=?,status='pending',updated_at=? WHERE id=?`)
      .bind(p.name, p.price_text, p.description, p.image_media_id, p.link, JSON.stringify(p.sizes), JSON.stringify(p.colors), nowIso(), id).run();
    return json({ ok: true, note: 'Saved. Changes are checked before they show.' });
  }
  // Merch: made to order. Nothing is charged online; Wisconsin Outdoors confirms price, size and timing in writing first.
  async function merchRequest(req, env) {
    if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
    const rl = await limited(env, req, 'merch', 6, 3600); if (rl.blocked) return json({ ok: false, error: 'Too many requests. Please try later.' }, 429);
    const b = await body(req); if (!b) return json({ ok: false, error: 'Please try again.' }, 400);
    const s = await getSettings(env.DB);
    if (s.merch_paused === '1') return json({ ok: false, error: 'Merch orders are paused right now (equipment is down). Please check back soon.' }, 409);
    const a = await currentAccount(req, env);
    const name = clean(b.name, 120), email = String(b.email || (a && a.email) || '').trim().toLowerCase();
    if (!name || !isEmail(email)) return json({ ok: false, error: 'Please enter your name and email.' }, 400);
    if (!b.agree) return json({ ok: false, error: 'Please confirm you understand nothing is charged until we confirm in writing.' }, 400);
    const id = randomId('mr-', 10), n = nowIso();
    await env.DB.prepare(`INSERT INTO merch_requests (id,product_id,account_id,name,email,item,size,color,qty,notes,status,history,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,'requested','[]',?,?)`)
      .bind(id, clean(b.product_id, 20), a ? a.id : null, name, email, clean(b.item, 120) || 'Merch', clean(b.size, 10), clean(b.color, 30), Math.max(1, Math.min(20, Number(b.qty) || 1)), clean(b.notes, 1000), n, n).run();
    await notify(env, 'merch', 'Merch request', `${name} asked for ${b.qty || 1} × ${clean(b.item, 120)} ${clean(b.size, 10) || ''} ${clean(b.color, 30) || ''}.`);
    return json({ ok: true, id, note: 'Request received. Nothing is charged now. We will email you a written quote and timing first.' });
  }

  // ----- guardians -----
  async function guardianList(req, env) {
    const a = await need(req, env); if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
    const { results: c } = await env.DB.prepare(`SELECT id,child_first_name,age_band,permissions,status,signed_at,revoked_at FROM guardian_consents WHERE guardian_account_id=? ORDER BY created_at`).bind(a.id).all();
    const { results: s } = await env.DB.prepare(`SELECT id,consent_id,kind,title,status,created_at FROM kid_submissions WHERE guardian_account_id=? ORDER BY created_at DESC LIMIT 100`).bind(a.id).all();
    return json({ ok: true, consents: c.map((r) => ({ ...r, permissions: obj(r.permissions) })), submissions: s, perms: KID_PERMS, version: CONSENT_VERSION });
  }
  async function guardianConsent(req, env) {
    const a = await need(req, env); if (!a) return json({ ok: false, error: 'Please log in with your own adult account.' }, 401);
    if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
    const b = await body(req); if (!b) return json({ ok: false, error: 'Please try again.' }, 400);
    if (!b.adult || !b.guardian) return json({ ok: false, error: 'Only a parent or legal guardian age 18 or older can give permission.' }, 400);
    const first = clean(b.child_first_name, 30).split(/\s+/)[0];
    const band = ['under13', '13to17'].includes(b.age_band) ? b.age_band : '';
    const signed = clean(b.signed_name, 120);
    if (!first || !band || !signed) return json({ ok: false, error: 'Please fill in your child\'s first name, age group and your typed signature.' }, 400);
    const perms = cleanPerms(b.permissions);
    const id = randomId('gc-', 10), n = nowIso(), review = new Date(Date.now() + 365 * 864e5).toISOString();
    // A printed-and-signed form can be uploaded instead; it is stored privately (never served publicly).
    const paper = okMedia(b.consent_media_id) ? (await env.DB.prepare(`SELECT id FROM media WHERE id=? AND submission_ref=? AND private=1`).bind(b.consent_media_id, 'acct:' + a.id).first()) : null;
    await env.DB.prepare(`INSERT INTO guardian_consents (id,guardian_account_id,child_first_name,age_band,permissions,consent_version,signed_name,signed_at,relationship,contact_email,effective_at,review_at,consent_media_id,history,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?)`)
      .bind(id, a.id, first, band, JSON.stringify(perms), CONSENT_VERSION, signed, n, clean(b.relationship, 40), a.email || null, n, review, paper ? paper.id : null,
        JSON.stringify([{ at: n, what: 'signed', perms }]), n, n).run();
    await notify(env, 'kid_consent', 'Parent permission to review', `A parent/guardian sent a permission form for a child (${band === 'under13' ? 'under 13' : '13–17'}).`);
    return json({ ok: true, id, note: 'Thank you. We check every permission form before anything can be shared. You can change or withdraw permission any time.' });
  }
  async function guardianUpdate(req, env, id) {
    const a = await need(req, env); if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
    if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
    const r = await env.DB.prepare(`SELECT * FROM guardian_consents WHERE id=? AND guardian_account_id=?`).bind(id, a.id).first();
    if (!r) return json({ ok: false, error: 'Not found.' }, 404);
    const b = await body(req) || {}; const n = nowIso();
    if (b.revoke) {
      // Withdrawing permission hides everything for that child right away.
      await env.DB.batch([
        env.DB.prepare(`UPDATE guardian_consents SET status='revoked', revoked_at=?, permissions='{}', history=json_insert(COALESCE(history,'[]'),'$[#]',json_object('at',?,'what','revoked by guardian')), updated_at=? WHERE id=?`).bind(n, n, n, id),
        env.DB.prepare(`UPDATE kid_submissions SET status='withdrawn', updated_at=? WHERE consent_id=? AND status!='withdrawn'`).bind(n, id),
        env.DB.prepare(`UPDATE contest_entries SET status='withdrawn', updated_at=? WHERE consent_id=?`).bind(n, id)]);
      return json({ ok: true, note: 'Permission withdrawn. Everything for this child is hidden now.' });
    }
    // Narrowing permissions takes effect at once; widening needs review again.
    const old = obj(r.permissions), next = cleanPerms(b.permissions);
    const widened = Object.keys(next).some((k) => next[k] && !old[k]);
    await env.DB.prepare(`UPDATE guardian_consents SET permissions=?, status=?, history=json_insert(COALESCE(history,'[]'),'$[#]',json(?)), updated_at=? WHERE id=?`)
      .bind(JSON.stringify(next), widened ? 'pending' : r.status, JSON.stringify({ at: n, what: widened ? 'widened (needs review)' : 'narrowed', perms: next }), n, id).run();
    // Narrowing takes effect at once: hide anything that is no longer allowed.
    if (!next.show_photo) await env.DB.prepare(`UPDATE kid_submissions SET status='withdrawn', updated_at=? WHERE consent_id=? AND public_media_id IS NOT NULL AND status IN ('pending','published')`).bind(n, id).run();
    if (!next.contests) await env.DB.prepare(`UPDATE contest_entries SET status='withdrawn', updated_at=? WHERE consent_id=? AND status IN ('pending','published')`).bind(n, id).run();
    return json({ ok: true, note: widened ? 'Saved. New permissions are checked before they apply.' : 'Saved.' });
  }
  async function kidSubmit(req, env) {
    const a = await need(req, env); if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
    if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
    const b = await body(req); if (!b) return json({ ok: false, error: 'Please try again.' }, 400);
    const c = await env.DB.prepare(`SELECT * FROM guardian_consents WHERE id=? AND guardian_account_id=? AND status IN ('approved','pending')`).bind(b.consent_id, a.id).first();
    if (!c) return json({ ok: false, error: 'Please fill in the parent permission form first.' }, 400);
    const perms = obj(c.permissions);
    if (!perms.story && (clean(b.story, 10) || b.kind === 'wall')) return json({ ok: false, error: 'Your permission settings do not allow a written story. Change them first, or send only a title.' }, 400);
    if (b.kind === 'wall' && !perms.wall) return json({ ok: false, error: 'Your permission settings do not allow the Kids Wall.' }, 400);
    if ((b.original_media_id || b.public_media_id) && !perms.show_photo) return json({ ok: false, error: 'Your permission settings do not allow a photo. Change them first, or send it without a photo.' }, 400);
    if (b.public_media_id && !perms.show_face && !b.faces_blurred) return json({ ok: false, error: 'Please blur faces before sending (your settings keep faces hidden).' }, 400);
    for (const mid of [b.original_media_id, b.public_media_id]) if (mid && !okMedia(mid)) return json({ ok: false, error: 'Bad photo.' }, 400);
    // The original photo is kept private (admin only) so it can be checked; only the blurred copy can ever be public.
    if (b.original_media_id) await env.DB.prepare(`UPDATE media SET private=1, approved=0 WHERE id=? AND submission_ref=?`).bind(b.original_media_id, 'acct:' + a.id).run();
    const id = randomId('ks-', 10), n = nowIso();
    await env.DB.prepare(`INSERT INTO kid_submissions (id,consent_id,guardian_account_id,kind,title,story,original_media_id,public_media_id,faces,show_town,town,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,'pending',?,?)`)
      .bind(id, c.id, a.id, ['first-catch', 'achievement', 'wall'].includes(b.kind) ? b.kind : 'achievement', clean(b.title, 100) || 'Outdoor achievement', clean(b.story, 1500),
        b.original_media_id || null, b.public_media_id || null, b.faces_blurred ? 'blurred' : (perms.show_face ? 'allowed' : 'none'), perms.show_town && b.town ? 1 : 0, perms.show_town ? clean(b.town, 60) : null, n, n).run();
    await notify(env, 'kid_submission', 'Kids submission to review', `A parent sent a ${b.kind || 'kids'} submission.`);
    return json({ ok: true, id, note: 'Sent! A person checks every kids submission before it shows.' });
  }
  async function privateUpload(req, env) {
    const a = await need(req, env); if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
    if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
    const rl = await limited(env, req, 'pupload', 20, 3600); if (rl.blocked) return json({ ok: false, error: 'Too many uploads. Please wait.' }, 429);
    const type = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!/^image\/(jpeg|png|webp)$/.test(type)) return json({ ok: false, error: 'Photos must be JPG, PNG or WebP.' }, 415);
    const buf = await req.arrayBuffer(); if (buf.byteLength > 2_000_000 || buf.byteLength < 100) return json({ ok: false, error: 'That photo is too large (2 MB max).' }, 413);
    const id = randomId('m_', 12), hash = await sha256hex(buf);
    await env.DB.prepare(`INSERT INTO media (id,mime,bytes,size,approved,submission_ref,created_at,kind,private,sha256) VALUES (?,?,?,?,0,?,?,'image',1,?)`).bind(id, type, buf, buf.byteLength, 'acct:' + a.id, nowIso(), hash).run();
    return json({ ok: true, id, sha256: hash });
  }
  // Contest originals: the uploaded file is kept unchanged and private with its fingerprint; a display copy may be shown.
  async function contestEnter(req, env, cid) {
    const a = await need(req, env); if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
    if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
    const c = await env.DB.prepare(`SELECT * FROM contests WHERE id=?`).bind(cid).first();
    const n = nowIso();
    if (!c || c.status !== 'open' || c.starts > n || c.ends < n) return json({ ok: false, error: 'This contest is not open for entries right now.' }, 400);
    const b = await body(req); if (!b) return json({ ok: false, error: 'Please try again.' }, 400);
    if (!b.agree_rules) return json({ ok: false, error: 'Please agree to the contest rules.' }, 400);
    const EDITS = ['none', 'crop', 'exposure', 'crop+exposure'];
    if (!EDITS.includes(b.edits) || !b.no_ai_edits) return json({ ok: false, error: 'Please say what edits you made (only crop or brightness are allowed) and confirm no added, removed, stretched or generated parts.' }, 400);
    if (!okMedia(b.original_media_id)) return json({ ok: false, error: 'Please add your original photo.' }, 400);
    const orig = await env.DB.prepare(`SELECT id,sha256,size,bytes FROM media WHERE id=? AND submission_ref=? AND private=1`).bind(b.original_media_id, 'acct:' + a.id).first();
    if (!orig) return json({ ok: false, error: 'Please upload the original photo again.' }, 400);
    if (b.consent_id) { const g = await env.DB.prepare(`SELECT permissions,status FROM guardian_consents WHERE id=? AND guardian_account_id=?`).bind(b.consent_id, a.id).first(); if (!g || g.status !== 'approved' || !obj(g.permissions).contests) return json({ ok: false, error: 'Kids entries need an approved parent permission that allows contests.' }, 400); }
    const dupe = await env.DB.prepare(`SELECT id FROM contest_entries WHERE contest_id=? AND original_sha256=?`).bind(cid, orig.sha256).first();
    if (dupe) return json({ ok: false, error: 'This exact photo was already entered.' }, 409);
    // Integrity flags for the human judge (nothing is decided automatically).
    const head = toBytes(orig.bytes).slice(0, 65536), flags = [];
    const hasExif = (() => { for (let i = 0; i < head.length - 4; i++) if (head[i] === 0x45 && head[i + 1] === 0x78 && head[i + 2] === 0x69 && head[i + 3] === 0x66) return true; return false; })();
    if (!hasExif) flags.push('no camera data in the original (may be a screenshot or edited copy)');
    if (orig.size < 150000) flags.push('small original file');
    if (b.edits !== 'none') flags.push('entrant says: ' + b.edits);
    const extra = (Array.isArray(b.extra_media) ? b.extra_media : []).filter(okMedia).slice(0, 4);
    if (c.scoring !== 'none' && extra.length < 1) flags.push('only one angle sent');
    const meas = cleanMeasurements(b.measurements), est = c.scoring === 'none' ? null : scoreEstimate({ system: c.scoring, ...meas }).estimate;
    const id = randomId('ce-', 10);
    await env.DB.prepare(`INSERT INTO contest_entries (id,contest_id,account_id,author,title,species,county,measurements,estimate,original_media_id,original_sha256,original_size,display_media_id,consent_id,declaration,flags,extra_media,status,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'pending',?,?)`)
      .bind(id, cid, a.id, String(a.name || '').split(/\s+/)[0], clean(b.title, 100) || 'Entry', clean(b.species, 40), clean(b.county, 40), JSON.stringify(meas), est, orig.id, orig.sha256, orig.size, okMedia(b.display_media_id) ? b.display_media_id : null, b.consent_id || null,
        JSON.stringify({ edits: b.edits, no_ai_edits: true, legal: true, at: n }), JSON.stringify(flags), JSON.stringify(extra), n, n).run();
    for (const x of extra) await env.DB.prepare(`UPDATE media SET private=1, approved=0 WHERE id=? AND submission_ref=?`).bind(x, 'acct:' + a.id).run();
    await notify(env, 'contest_entry', 'Contest entry to review', `New entry in ${c.name}.`);
    return json({ ok: true, id, estimate: est, note: 'Entry received. A person checks it before it shows. Any score shown is an estimate only.' });
  }
  return { route };
}

export function cleanProduct(b) {
  const list = (v, n, len) => (Array.isArray(v) ? v : String(v || '').split(',')).map((x) => clean(x, len)).filter(Boolean).slice(0, n);
  return { name: clean(b.name, 80), price_text: clean(b.price_text, 40), description: clean(b.description, 600), image_media_id: okMedia(b.image_media_id) ? b.image_media_id : null,
    link: cleanUrl(b.link) || null, sizes: list(b.sizes, 8, 8), colors: list(b.colors, 10, 24) };
}
export function cleanPerms(v) { const o = {}; for (const k of Object.keys(KID_PERMS)) o[k] = !!(v && v[k] === true); if (!o.show_photo) o.show_face = false; return o; }
export function publicKid(r) {
  const p = obj(r.permissions);
  return { id: r.id, kind: r.kind, title: r.title, story: r.story, name: p.show_first_name ? r.child_first_name : 'A young outdoorsperson',
    photo: p.show_photo ? r.public_media_id : null, town: p.show_town && r.show_town ? r.town : null, at: r.created_at };
}
export function cleanMeasurements(m = {}) {
  const num = (x) => { const n = Number(x); return Number.isFinite(n) && n >= 0 && n < 400 ? Math.round(n * 8) / 8 : null; };
  const list = (a) => (Array.isArray(a) ? a : []).slice(0, 12).map(num).filter((x) => x != null);
  return { inside_spread: num(m.inside_spread), main_left: num(m.main_left), main_right: num(m.main_right), points_left: list(m.points_left), points_right: list(m.points_right),
    circ_left: list(m.circ_left).slice(0, 4), circ_right: list(m.circ_right).slice(0, 4), abnormal: list(m.abnormal), length: num(m.length), girth: num(m.girth) };
}
// Typical whitetail gross/net ESTIMATE (Boone and Crockett and Pope and Young use the same typical whitetail method).
// This is a learning aid only: never an official score. Official entry needs a certified measurer after 60 days of drying.
export function scoreEstimate(b) {
  const m = cleanMeasurements(b);
  const sum = (a) => a.reduce((x, y) => x + y, 0);
  const sideL = (m.main_left || 0) + sum(m.points_left) + sum(m.circ_left), sideR = (m.main_right || 0) + sum(m.points_right) + sum(m.circ_right);
  const spreadCredit = Math.min(m.inside_spread || 0, Math.max(m.main_left || 0, m.main_right || 0));
  const gross = Math.round((sideL + sideR + spreadCredit) * 8) / 8;
  const pairs = (a, b2) => { let d = 0; const n = Math.max(a.length, b2.length); for (let i = 0; i < n; i++) d += Math.abs((a[i] || 0) - (b2[i] || 0)); return d; };
  const deductions = Math.abs((m.main_left || 0) - (m.main_right || 0)) + pairs(m.points_left, m.points_right) + pairs(m.circ_left, m.circ_right) + sum(m.abnormal);
  const net = Math.round((gross - deductions) * 8) / 8;
  const system = b.system === 'pu_estimate' ? 'Pope and Young' : 'Boone and Crockett';
  const min = b.system === 'pu_estimate' ? 125 : 160;   // typical whitetail minimums (Boone and Crockett awards 160 / all-time 170; Pope and Young 125)
  return { gross, net: Math.max(0, net), estimate: Math.max(0, net), system, minimum: min, likely_over_min: net >= min,
    disclaimer: `Estimate only. Not an official ${system} score. Official scores need a certified measurer after the 60-day drying period.` };
}
export function publicPlans() {
  return Object.fromEntries(Object.entries(PLANS).filter(([k]) => k !== 'member').map(([k, v]) => [k, { ...v }]));
}

// ---------- moderation helper ("agent"): suggests, never silently deletes. The owner can switch it off (agent_kill). ----------
export const AGENT_POLICY = 'v28-2026-12-14';
const BAD = [/\b(f+u+c+k+|sh[i1]t+|b[i1]tch|c+u+n+t)\b/i];
const SPAM = [/\b(crypto|bitcoin|forex|casino|viagra|cialis|loan offer|work from home|whatsapp me|telegram me|dm me for prices)\b/i, /(https?:\/\/\S+.*){3,}/i];
const RISK = [/\b(poach(ing|ed)?|over (the )?limit|shine(d|ing)? deer|no license|without a license|bait(ed|ing)? deer)\b/i];
const PRIVATE = [/\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/, /\b\d{1,5}\s+\w+\s+(st|street|rd|road|ave|avenue|ln|lane|dr|drive)\b/i];
const KIDS = [/\b(my (son|daughter|kid|child)|years? old|grade|school)\b/i];
export function agentReview(text, { kidsArea = false } = {}) {
  const t = String(text || ''), reasons = [];
  if (BAD.some((r) => r.test(t))) reasons.push('profanity');
  if (SPAM.some((r) => r.test(t))) reasons.push('spam');
  if (RISK.some((r) => r.test(t))) reasons.push('possible game-law issue');
  if (PRIVATE.some((r) => r.test(t))) reasons.push('personal contact or address');
  if (kidsArea && KIDS.some((r) => r.test(t)) && PRIVATE.some((r) => r.test(t))) reasons.push('child safety');
  const score = reasons.reduce((s, r) => s + ({ spam: 60, profanity: 40, 'child safety': 90, 'personal contact or address': 50, 'possible game-law issue': 50 }[r] || 30), 0);
  const decision = score >= 90 ? 'hold' : score >= 40 ? 'review' : 'allow';
  return { decision, score: Math.min(100, score), reasons };
}
export async function agentLog(env, type, id, text, opts) {
  try {
    const s = await getSettings(env.DB); if (s.agent_kill === '1') return { decision: 'allow', off: true };
    const r = agentReview(text, opts);
    if (r.decision !== 'allow') {
      await env.DB.prepare(`INSERT INTO agent_actions (id,object_type,object_id,decision,score,reasons,policy_version,status,created_at) VALUES (?,?,?,?,?,?,?, 'proposed', ?)`)
        .bind(randomId('ag-', 10), type, id, r.decision, r.score, JSON.stringify(r.reasons), AGENT_POLICY, nowIso()).run();
      await notify(env, 'agent', 'Moderation helper flagged something', `${type} ${id}: ${r.reasons.join(', ')}`);
    }
    return r;
  } catch { return { decision: 'allow' }; }
}

// ---------- admin routes (owner and staff with the right permission) ----------
export async function v28Admin(req, env, url, who) {
  const p = url.pathname, m = req.method; let mm;
  if (!p.startsWith('/api/v28/')) return null;
  const owner = who.role === 'owner';
  const may = (perm) => owner || (who.perms && who.perms[perm]);
  const b = m === 'GET' ? {} : await req.json().catch(() => ({}));
  const n = nowIso(), db = env.DB;
  if (p === '/api/v28/summary' && m === 'GET') {
    const q = async (s) => { try { return (await db.prepare(s).first()).n; } catch { return 0; } };
    return { ok: true, consents: await q(`SELECT COUNT(*) AS n FROM guardian_consents WHERE status='pending'`), kids: await q(`SELECT COUNT(*) AS n FROM kid_submissions WHERE status='pending'`),
      entries: await q(`SELECT COUNT(*) AS n FROM contest_entries WHERE status='pending'`), products: await q(`SELECT COUNT(*) AS n FROM products WHERE status='pending'`),
      merch: await q(`SELECT COUNT(*) AS n FROM merch_requests WHERE status='requested'`), agent: await q(`SELECT COUNT(*) AS n FROM agent_actions WHERE status='proposed'`),
      outbox: await q(`SELECT COUNT(*) AS n FROM outbox`), keys: CMS_KEYS, slots: AD_SLOTS, events: NOTIFY_EVENTS, perms: KID_PERMS };
  }
  // CMS: save draft → preview → publish; every publish is a version that can be restored.
  if (p === '/api/v28/cms' && m === 'GET') { if (!may('content')) return deny(); const { results } = await db.prepare(`SELECT * FROM cms`).all(); return { ok: true, items: results.map((r) => ({ ...r, draft: obj(r.draft), published: obj(r.published) })), keys: CMS_KEYS }; }
  if ((mm = p.match(/^\/api\/v28\/cms\/([a-z]+)$/)) && m === 'PUT') {
    if (!may('content')) return deny(); if (!CMS_KEYS[mm[1]]) return { ok: false, error: 'Unknown section.' };
    const v = cleanCms(mm[1], b.data || {}); if (!v) return { ok: false, error: 'Nothing to save.' };
    const problem = validateCms(mm[1], v); if (problem) return { ok: false, error: problem };
    await db.prepare(`INSERT INTO cms (key,draft,version,updated_by,updated_at) VALUES (?,?,0,?,?) ON CONFLICT(key) DO UPDATE SET draft=excluded.draft, updated_by=excluded.updated_by, updated_at=excluded.updated_at`).bind(mm[1], JSON.stringify(v), who.email, n).run();
    return { ok: true, draft: v, _audit: 'cms draft ' + mm[1] };
  }
  if ((mm = p.match(/^\/api\/v28\/cms\/([a-z]+)\/publish$/)) && m === 'POST') {
    if (!owner && !may('publish')) return deny();
    const r = await db.prepare(`SELECT * FROM cms WHERE key=?`).bind(mm[1]).first(); if (!r || !r.draft) return { ok: false, error: 'Save a draft first.' };
    const ver = (r.version || 0) + 1;
    await db.batch([db.prepare(`UPDATE cms SET published=draft, version=?, published_at=?, updated_by=? WHERE key=?`).bind(ver, n, who.email, mm[1]),
      db.prepare(`INSERT INTO cms_versions (key,data,version,who,note,at) VALUES (?,?,?,?,?,?)`).bind(mm[1], r.draft, ver, who.email, clean(b.note, 200), n)]);
    return { ok: true, version: ver, _audit: 'cms publish ' + mm[1] };
  }
  if ((mm = p.match(/^\/api\/v28\/cms\/([a-z]+)\/versions$/)) && m === 'GET') { const { results } = await db.prepare(`SELECT id,version,who,note,at FROM cms_versions WHERE key=? ORDER BY version DESC LIMIT 50`).bind(mm[1]).all(); return { ok: true, versions: results }; }
  if ((mm = p.match(/^\/api\/v28\/cms\/([a-z]+)\/restore$/)) && m === 'POST') {
    if (!owner && !may('publish')) return deny();
    const v = await db.prepare(`SELECT data FROM cms_versions WHERE key=? AND id=?`).bind(mm[1], Number(b.id)).first(); if (!v) return { ok: false, error: 'Version not found.' };
    await db.prepare(`UPDATE cms SET draft=?, updated_by=?, updated_at=? WHERE key=?`).bind(v.data, who.email, n, mm[1]).run();
    return { ok: true, note: 'Restored into the draft. Publish to make it live.', _audit: 'cms restore ' + mm[1] };
  }
  if ((mm = p.match(/^\/api\/v28\/cms\/([a-z]+)\/unpublish$/)) && m === 'POST') { if (!owner) return deny(); await db.prepare(`UPDATE cms SET published=NULL WHERE key=?`).bind(mm[1]).run(); return { ok: true, note: 'Back to the built-in version.' }; }
  // Ads
  if (p === '/api/v28/ads' && m === 'GET') { if (!owner) return deny(); const { results } = await db.prepare(`SELECT a.*, COALESCE((SELECT SUM(views) FROM ad_stats WHERE placement_id=a.id),0) AS views, COALESCE((SELECT SUM(clicks) FROM ad_stats WHERE placement_id=a.id),0) AS clicks FROM ad_placements a ORDER BY a.slot, a.starts DESC`).all(); return { ok: true, ads: results, slots: AD_SLOTS }; }
  if (p === '/api/v28/ads' && m === 'POST' || (mm = p.match(/^\/api\/v28\/ads\/(ad-[a-z0-9]{10})$/)) && m === 'PATCH') {
    if (!owner) return deny();
    if (!AD_SLOTS[b.slot]) return { ok: false, error: 'Pick where it shows.' };
    const f = [b.slot, ['house', 'sponsored', 'botw', 'botm'].includes(b.kind) ? b.kind : 'sponsored', clean(b.title, 80), clean(b.body, 300), okMedia(b.image_media_id) ? b.image_media_id : null,
      cleanUrl(b.link) || (/^\/[a-z0-9/_?=&-]*$/i.test(b.link || '') ? b.link : null), clean(b.listing_id, 40) || null, clean(b.starts, 25) || null, clean(b.ends, 25) || null, ['draft', 'live', 'paused', 'ended'].includes(b.status) ? b.status : 'draft', Math.max(1, Math.min(10, Number(b.weight) || 1)), clean(b.price_text, 60), clean(b.notes, 500),
      Number(b.impression_cap) > 0 ? Math.floor(Number(b.impression_cap)) : null, b.fixed ? 1 : 0, clean(b.eligible_plan, 30) || null, clean(b.region, 60) || null];
    if (!f[2]) return { ok: false, error: 'Add a title.' };
    if (b.slot === 'kids' && f[1] !== 'house' && !b.family_safe) return { ok: false, error: 'Kids & Families ads must be checked as family-safe.' };
    if (mm) { await db.prepare(`UPDATE ad_placements SET slot=?,kind=?,title=?,body=?,image_media_id=?,link=?,listing_id=?,starts=?,ends=?,status=?,weight=?,price_text=?,notes=?,impression_cap=?,fixed=?,eligible_plan=?,region=?,updated_at=? WHERE id=?`).bind(...f, n, mm[1]).run(); return { ok: true }; }
    const id = randomId('ad-', 10); await db.prepare(`INSERT INTO ad_placements (slot,kind,title,body,image_media_id,link,listing_id,starts,ends,status,weight,price_text,notes,impression_cap,fixed,eligible_plan,region,id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(...f, id, n, n).run();
    return { ok: true, id };
  }
  // Review queues
  const queue = async (table, cols, where = `status='pending'`) => { const { results } = await db.prepare(`SELECT ${cols} FROM ${table} WHERE ${where} ORDER BY created_at DESC LIMIT 200`).all(); return results; };
  if (p === '/api/v28/products' && m === 'GET') { if (!may('listings')) return deny(); return { ok: true, items: await queue('products', '*', `status!='deleted'`) }; }
  if ((mm = p.match(/^\/api\/v28\/products\/(pr-[a-z0-9]{10})$/)) && m === 'PATCH') {
    if (!may('listings')) return deny(); const st = ['published', 'pending', 'hidden', 'rejected'].includes(b.status) ? b.status : null; if (!st) return { ok: false, error: 'Pick a status.' };
    await db.prepare(`UPDATE products SET status=?, updated_at=? WHERE id=?`).bind(st, n, mm[1]).run();
    if (st === 'published') { const pr = await db.prepare(`SELECT image_media_id FROM products WHERE id=?`).bind(mm[1]).first(); if (pr && pr.image_media_id) await db.prepare(`UPDATE media SET approved=1 WHERE id=? AND COALESCE(private,0)=0`).bind(pr.image_media_id).run(); }
    return { ok: true };
  }
  if (p === '/api/v28/products' && m === 'POST') {   // Wisconsin Outdoors' own merch
    if (!owner) return deny(); const pr = cleanProduct(b); if (!pr.name) return { ok: false, error: 'Add a name.' };
    const id = randomId('pr-', 10); await db.prepare(`INSERT INTO products (id,seller,name,price_text,description,image_media_id,link,sizes,colors,status,created_at,updated_at) VALUES (?,'wo',?,?,?,?,?,?,?,'published',?,?)`)
      .bind(id, pr.name, pr.price_text, pr.description, pr.image_media_id, pr.link, JSON.stringify(pr.sizes), JSON.stringify(pr.colors), n, n).run();
    if (pr.image_media_id) await db.prepare(`UPDATE media SET approved=1 WHERE id=?`).bind(pr.image_media_id).run();
    return { ok: true, id };
  }
  if (p === '/api/v28/merch' && m === 'GET') { if (!owner) return deny(); return { ok: true, items: await queue('merch_requests', '*', '1=1') }; }
  if ((mm = p.match(/^\/api\/v28\/merch\/(mr-[a-z0-9]{10})$/)) && m === 'PATCH') {
    if (!owner) return deny(); const st = ['requested', 'quoted', 'agreed', 'making', 'ready', 'delivered', 'cancelled'].includes(b.status) ? b.status : 'requested';
    await db.prepare(`UPDATE merch_requests SET status=?, quoted_text=COALESCE(?,quoted_text), history=json_insert(COALESCE(history,'[]'),'$[#]',json_object('at',?,'status',?,'who',?)), updated_at=? WHERE id=?`).bind(st, clean(b.quoted_text, 300) || null, n, st, who.email, n, mm[1]).run();
    return { ok: true };
  }
  if (p === '/api/v28/consents' && m === 'GET') { if (!may('moderate')) return deny(); return { ok: true, items: await queue('guardian_consents', 'id,guardian_account_id,child_first_name,age_band,permissions,consent_version,signed_name,signed_at,relationship,status,created_at', '1=1'), perms: KID_PERMS }; }
  if ((mm = p.match(/^\/api\/v28\/consents\/(gc-[a-z0-9]{10})$/)) && m === 'PATCH') {
    if (!may('moderate')) return deny(); const st = ['approved', 'rejected', 'pending'].includes(b.status) ? b.status : null; if (!st) return { ok: false, error: 'Pick a status.' };
    await db.prepare(`UPDATE guardian_consents SET status=?, reviewed_by=?, reviewed_at=?, updated_at=? WHERE id=? AND status!='revoked'`).bind(st, who.email, n, n, mm[1]).run(); return { ok: true };
  }
  if (p === '/api/v28/kids' && m === 'GET') { if (!may('moderate')) return deny(); return { ok: true, items: await queue('kid_submissions', '*', `status IN ('pending','published','rejected')`) }; }
  if ((mm = p.match(/^\/api\/v28\/kids\/(ks-[a-z0-9]{10})$/)) && m === 'PATCH') {
    if (!may('moderate')) return deny();
    const k = await db.prepare(`SELECT k.*, g.status AS gstatus, g.permissions FROM kid_submissions k JOIN guardian_consents g ON g.id=k.consent_id WHERE k.id=?`).bind(mm[1]).first(); if (!k) return { ok: false, error: 'Not found.' };
    const st = ['published', 'rejected', 'pending'].includes(b.status) ? b.status : null; if (!st) return { ok: false, error: 'Pick a status.' };
    if (st === 'published' && k.gstatus !== 'approved') return { ok: false, error: 'Approve the parent permission first.' };
    if (st === 'published' && k.public_media_id && !obj(k.permissions).show_face && k.faces !== 'blurred') return { ok: false, error: 'Faces must be blurred for this child.' };
    await db.prepare(`UPDATE kid_submissions SET status=?, admin_note=?, updated_at=? WHERE id=?`).bind(st, clean(b.note, 300), n, mm[1]).run();
    if (st === 'published' && k.public_media_id) await db.prepare(`UPDATE media SET approved=1 WHERE id=? AND COALESCE(private,0)=0`).bind(k.public_media_id).run();
    return { ok: true };
  }
  if (p === '/api/v28/contests' && m === 'GET') { if (!may('moderate')) return deny(); const { results } = await db.prepare(`SELECT * FROM contests ORDER BY starts DESC`).all(); return { ok: true, contests: results, entries: await queue('contest_entries', '*', '1=1') }; }
  if ((mm = p.match(/^\/api\/v28\/contests\/(ct-[a-z0-9-]{4,40})$/)) && m === 'PATCH') {
    if (!owner) return deny();
    await db.prepare(`UPDATE contests SET name=COALESCE(?,name), rules=COALESCE(?,rules), starts=COALESCE(?,starts), ends=COALESCE(?,ends), scoring=COALESCE(?,scoring), status=COALESCE(?,status), updated_at=? WHERE id=?`)
      .bind(clean(b.name, 100) || null, clean(b.rules, 5000) || null, clean(b.starts, 25) || null, clean(b.ends, 25) || null, ['none', 'bc_estimate', 'pu_estimate', 'length'].includes(b.scoring) ? b.scoring : null, ['draft', 'open', 'closed', 'judged'].includes(b.status) ? b.status : null, n, mm[1]).run();
    return { ok: true };
  }
  if ((mm = p.match(/^\/api\/v28\/entries\/(ce-[a-z0-9]{10})$/)) && m === 'PATCH') {
    if (!may('moderate')) return deny();
    // The original file and its fingerprint are never changed; only the review fields are.
    const st = ['published', 'rejected', 'pending', 'disqualified'].includes(b.status) ? b.status : null;
    const off = b.official_score != null && b.official_score !== '' ? Number(b.official_score) : null;
    if (off != null && !(b.official_by && b.official_system)) return { ok: false, error: 'An official score needs the certified measurer\'s name and the system (Boone and Crockett or Pope and Young).' };
    await db.prepare(`UPDATE contest_entries SET status=COALESCE(?,status), official_score=COALESCE(?,official_score), official_by=COALESCE(?,official_by), official_system=COALESCE(?,official_system), admin_note=COALESCE(?,admin_note), updated_at=? WHERE id=?`)
      .bind(st, off, clean(b.official_by, 100) || null, clean(b.official_system, 40) || null, clean(b.note, 300) || null, n, mm[1]).run();
    if (st === 'published') { const e = await db.prepare(`SELECT display_media_id FROM contest_entries WHERE id=?`).bind(mm[1]).first(); if (e && e.display_media_id) await db.prepare(`UPDATE media SET approved=1 WHERE id=? AND COALESCE(private,0)=0`).bind(e.display_media_id).run(); }
    return { ok: true };
  }
  if ((mm = p.match(/^\/api\/v28\/original\/(m_[a-z0-9]{12})$/)) && m === 'GET') {
    if (!may('moderate')) return deny();
    const r = await db.prepare(`SELECT mime, bytes, sha256 FROM media WHERE id=?`).bind(mm[1]).first(); if (!r) return new Response('Not found', { status: 404 });
    return new Response(toBytes(r.bytes), { headers: { 'content-type': r.mime, 'cache-control': 'no-store', 'x-sha256': r.sha256 || '', 'x-robots-tag': 'noindex' } });
  }
  // Live Hub
  if (p === '/api/v28/live' && m === 'GET') { if (!may('content')) return deny(); const st = await getSettings(db); const [c, s2] = await Promise.all([db.prepare(`SELECT * FROM live_channels ORDER BY sort`).all(), db.prepare(`SELECT * FROM live_streams ORDER BY starts DESC LIMIT 200`).all()]); return { ok: true, channels: c.results, streams: s2.results, checklist: LIVE_CHECKLIST, killed: st.live_kill === '1', provider: liveProvider(env) }; }
  // Media library: owner-approved images with alt text, focal point, caption, credit and rights. Originals are never changed.
  if (p === '/api/v28/media' && m === 'GET') { if (!may('content')) return deny(); const { results } = await db.prepare(`SELECT l.*, m.size, m.mime FROM media_library l JOIN media m ON m.id=l.media_id ORDER BY l.archived, l.created_at DESC LIMIT 500`).all(); return { ok: true, items: results }; }
  if ((mm = p.match(/^\/api\/v28\/media\/(m_[a-z0-9]{12})$/)) && m === 'PUT') {
    if (!may('content')) return deny();
    if (!clean(b.alt, 200) && !b.archived) return { ok: false, error: 'Add alt text (a short description of the photo for people who can\'t see it).' };
    const ex = await db.prepare(`SELECT id FROM media WHERE id=? AND COALESCE(private,0)=0`).bind(mm[1]).first(); if (!ex) return { ok: false, error: 'Photo not found.' };
    const fx = Math.max(0, Math.min(100, Math.round(Number(b.focal_x ?? 50)))), fy = Math.max(0, Math.min(100, Math.round(Number(b.focal_y ?? 50))));
    await db.prepare(`INSERT INTO media_library (media_id,title,alt,caption,credit,rights,focal_x,focal_y,tags,archived,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(media_id) DO UPDATE SET title=excluded.title, alt=excluded.alt, caption=excluded.caption, credit=excluded.credit, rights=excluded.rights, focal_x=excluded.focal_x, focal_y=excluded.focal_y, tags=excluded.tags, archived=excluded.archived, updated_at=excluded.updated_at`)
      .bind(mm[1], clean(b.title, 100), clean(b.alt, 200), clean(b.caption, 300), clean(b.credit, 100) || 'Wisconsin Outdoors', clean(b.rights, 100) || 'Owner-approved', fx, fy, clean(b.tags, 200), b.archived ? 1 : 0, who.email, n, n).run();
    if (!b.archived) await db.prepare(`UPDATE media SET approved=1 WHERE id=?`).bind(mm[1]).run();
    return { ok: true };
  }
  if (p === '/api/v28/live/kill' && m === 'POST') {
    // Owner instant stop: every live show ends now and nothing can go live until switched back on.
    if (!owner && !may('moderate')) return deny();
    await db.prepare(`INSERT INTO settings (k,v) VALUES ('live_kill',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(b.off === false ? '0' : '1').run();
    if (b.off !== false) await db.prepare(`UPDATE live_streams SET status='ended', stopped_by=?, stop_reason=?, updated_at=? WHERE status='live'`).bind(who.email, clean(b.reason, 200) || 'Emergency stop', n).run();
    return { ok: true, _audit: 'live kill switch ' + (b.off === false ? 'off' : 'on') };
  }
  if (p === '/api/v28/live/streams' && m === 'POST' || (mm = p.match(/^\/api\/v28\/live\/streams\/(ls-[a-z0-9]{10})$/)) && m === 'PATCH') {
    if (!may('content')) return deny();
    if (b.status === 'live') {
      const st = await getSettings(db);
      if (st.live_kill === '1') return { ok: false, error: 'The Live emergency stop is on. Turn it off first.' };
      const ck = b.checklist || {};
      if (!LIVE_CHECKLIST.every(([k]) => ck[k])) return { ok: false, error: 'Finish the pre-show safety checklist first.' };
      if (!safeVideo(b.watch_url)) return { ok: false, error: 'Add the watch link from the streaming service first.' };
    }
    const f = [clean(b.channel_id, 20) || 'lc-main', clean(b.title, 120), clean(b.description, 1000), clean(b.starts, 25), ['scheduled', 'live', 'ended', 'hidden'].includes(b.status) ? b.status : 'scheduled', safeVideo(b.watch_url), safeVideo(b.replay_url), b.kids_ok ? 1 : 0,
      clean(b.ends, 25) || null, clean(b.category, 40) || null, JSON.stringify(b.checklist || {}), who.email];
    if (!f[1] || !f[3]) return { ok: false, error: 'Add a title and start time.' };
    if (mm) { await db.prepare(`UPDATE live_streams SET channel_id=?,title=?,description=?,starts=?,status=?,watch_url=?,replay_url=?,kids_ok=?,ends=?,category=?,checklist=?,host=?,updated_at=? WHERE id=?`).bind(...f, n, mm[1]).run(); return { ok: true }; }
    const id = randomId('ls-', 10); await db.prepare(`INSERT INTO live_streams (channel_id,title,description,starts,status,watch_url,replay_url,kids_ok,ends,category,checklist,host,id,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(...f, id, n, n).run();
    await notify(env, 'live', 'Live Hub updated', f[1]); return { ok: true, id };
  }
  // Badges: who issued it, level, evidence, expiry and revocation. Every badge has a public check page.
  if (p === '/api/v28/badges' && m === 'GET') { if (!owner) return deny(); const { results } = await db.prepare(`SELECT * FROM badges ORDER BY created_at DESC LIMIT 500`).all(); return { ok: true, badges: results }; }
  if (p === '/api/v28/badges' && m === 'POST') {
    if (!owner) return deny(); if (!b.account_id || !b.kind) return { ok: false, error: 'Pick the member and badge.' };
    if (!b.evidence) return { ok: false, error: 'Write down how this was verified (for example: DD-214 seen in person, receipt number).' };
    const id = randomId('bd-', 10);
    await db.prepare(`INSERT INTO badges (id,account_id,kind,label,verified,starts,ends,status,source,created_by,created_at,issuer,level,evidence,listing_id) VALUES (?,?,?,?,1,?,?,'active','admin',?,?,?,?,?,?)`)
      .bind(id, clean(b.account_id, 40), clean(b.kind, 30), clean(b.label, 60), clean(b.starts, 25) || n, clean(b.ends, 25) || null, who.email, n, 'Wisconsin Outdoors', clean(b.level, 30), clean(b.evidence, 500), clean(b.listing_id, 40) || null).run();
    return { ok: true, id };
  }
  if ((mm = p.match(/^\/api\/v28\/badges\/([a-z0-9_-]{4,40})\/revoke$/)) && m === 'POST') {
    if (!owner) return deny(); if (!clean(b.reason, 300)) return { ok: false, error: 'Write why it is being removed.' };
    await db.prepare(`UPDATE badges SET status='revoked', revoked_at=?, revoke_reason=? WHERE id=?`).bind(n, clean(b.reason, 300), mm[1]).run(); return { ok: true };
  }
  // Notification matrix + test email to the owner address.
  if (p === '/api/v28/notify' && m === 'GET') { if (!owner) return deny(); const s = await getSettings(db); return { ok: true, events: NOTIFY_EVENTS, matrix: Object.fromEntries(Object.keys(NOTIFY_EVENTS).map((k) => [k, modeOf({ ...DEFAULT_MATRIX, ...obj(s.notify_matrix) }[k], k)])), to: s.notify_email || 'wisconsinoutdoors88@gmail.com', staging: env.STAGING === '1' }; }
  if (p === '/api/v28/notify' && m === 'PUT') { if (!owner) return deny(); const mx = Object.fromEntries(Object.keys(NOTIFY_EVENTS).map((k) => [k, modeOf((b.matrix || {})[k], k)])); await db.prepare(`INSERT INTO settings (k,v) VALUES ('notify_matrix',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(JSON.stringify(mx)).run(); return { ok: true }; }
  if (p === '/api/v28/notify/test' && m === 'POST') { if (!owner) return deny(); const s = await getSettings(db); const r = await sendEmail(env, { to: (s.notify_email || 'wisconsinoutdoors88@gmail.com').split(/[\s,;]+/)[0], subject: 'Wisconsin Outdoors: test alert', text: 'This is a test alert from the admin. If you got it, alerts work.', kind: 'test' }); return { ok: true, sent: r.ok, preview: !!r.preview, error: r.error || null }; }
  if ((mm = p.match(/^\/api\/v28\/outbox\/(\d+)\/resend$/)) && m === 'POST') { if (!owner) return deny(); await db.prepare(`UPDATE outbox SET status='retry', next_attempt=?, tries=0 WHERE id=? AND status IN ('failed','retry','dead')`).bind(n, Number(mm[1])).run(); return { ok: true, note: 'It will be sent again within a few minutes.' }; }
  if (p === '/api/v28/outbox' && m === 'GET') { if (!owner) return deny(); const { results } = await db.prepare(`SELECT id,kind,to_addr,subject,body,status,created_at FROM outbox ORDER BY id DESC LIMIT 100`).all(); return { ok: true, items: results }; }
  // Moderation helper
  if (p === '/api/v28/agent' && m === 'GET') { if (!may('moderate')) return deny(); const s = await getSettings(db); return { ok: true, off: s.agent_kill === '1', policy: AGENT_POLICY, items: await queue('agent_actions', '*', '1=1') }; }
  if (p === '/api/v28/agent/kill' && m === 'POST') { if (!owner) return deny(); await db.prepare(`INSERT INTO settings (k,v) VALUES ('agent_kill',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(b.off ? '1' : '0').run(); return { ok: true }; }
  if ((mm = p.match(/^\/api\/v28\/agent\/(ag-[a-z0-9]{10})$/)) && m === 'PATCH') { if (!may('moderate')) return deny(); await db.prepare(`UPDATE agent_actions SET status=?, reviewed_by=?, reviewed_at=? WHERE id=?`).bind(b.status === 'agreed' ? 'agreed' : 'dismissed', who.email, n, mm[1]).run(); return { ok: true }; }
  if (p === '/api/v28/agent/test' && m === 'POST') { return { ok: true, result: agentReview(b.text, { kidsArea: !!b.kids }) }; }
  if (p === '/api/v28/settings' && m === 'PUT') {
    if (!owner) return deny();
    const allowed = { merch_paused: (v) => (v ? '1' : '0'), venmo_handle: (v) => clean(v, 40) };
    for (const [k, f] of Object.entries(allowed)) if (k in b) await db.prepare(`INSERT INTO settings (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(k, f(b[k])).run();
    return { ok: true };
  }
  return null;
  function deny() { return { ok: false, error: 'Your staff permissions do not include this.' }; }
}
const VIDEO_OK = /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|facebook\.com|fb\.watch)$/i;
export function safeVideo(u) { try { const x = new URL(String(u || '')); return x.protocol === 'https:' && VIDEO_OK.test(x.hostname) ? x.href : null; } catch { return null; } }

// ---------- one-time carry-over of content that the old live page kept inside its own code (not in the database) ----------
// The V25 live site showed Critters' and 716 Reaper Lures' logos, photos, sections and questions from inside index.html.
// V28 moves them into the database once, so they are real, editable records. It only FILLS EMPTY fields; it never overwrites.
const LIVE_CONTENT = {
  'wo-critters': {
    logo: 'critters-logo', hero: 'critters-hero',
    photos: [['critters-1', 'Indoor 3D archery range'], ['critters-2', 'Outdoor 3D archery range'], ['critters-3', 'Bow wall: Mathews, PSE, Mission'], ['critters-4', '17,000 sq. ft. showroom'], ['critters-5', 'The store and outdoor range'], ['critters-6', 'Fishing gear & tackle'], ['critters-7', 'Marine electronics sales & installs']],
    tagline: "Wisconsin's largest indoor archery range · Archery, fishing & marine pro shop", address: '700 W. Main St., Winneconne, WI 54986', website: 'https://critterssports.com/', links: ['https://critterssports.goeyello.com/'],
    services: [['Archery ranges', "Wisconsin's largest indoor archery range, plus an outdoor 3D archery range. Come shoot year-round, rain, snow or shine."],
      ['Archery pro shop', 'A complete sales and service archery pro shop with factory-trained service for any bow, crossbow or accessory: bow and crossbow service, custom string and cable sets, tune-ups, custom-cut and fletched arrows. Brands like Mathews, PSE, Mission and TenPoint.'],
      ['Fishing & live bait', 'Gear, advice and live bait (crawlers, leeches, wax worms, minnows) for the Wolf River walleye and white bass runs and Lake Winneconne. Shimano, Rapala, Abu Garcia.'],
      ['Marine electronics', 'Sales, installation and repair in an on-site service facility. Authorized Minn Kota service center; Humminbird and Lowrance.'],
      ['Hunting', 'Everything for deer and turkey season: trail cams, food plots, camo, scent control and targets.']],
    faq: [['Do you have an archery range?', "Yes. Wisconsin's largest indoor archery range, plus an outdoor 3D range."], ['Can I buy online?', 'Yes, through the Critters online shop.'], ['Is there food?', 'Woodeyes Bar and Grill is right there.']],
    about: "In Winneconne, the White Bass Capital of the World, right on the Wolf River. Critters has a 17,000 sq. ft. showroom of hunting and fishing gear, Wisconsin's largest indoor archery range, an outdoor 3D archery range, a full archery pro shop, marine electronics service, and Woodeyes Bar and Grill on site.",
  },
  'wo-716reaper': {
    logo: '716reaper-logo', hero: '716reaper-hero',
    photos: [['716reaper-1', 'Underspin jig heads with willow blades'], ['716reaper-2', 'Handcrafted soft baits, swimbaits and stick baits'], ['716reaper-3', 'Ribbed paddle-tail swimbaits'], ['716reaper-4', 'Reaper Lures display in a tackle shop'], ['716reaper-5', 'Custom painted Chameleon jig heads'], ['716reaper-6', 'Painted jig heads'], ['716reaper-7', 'Shiner jig head packs'], ['716reaper-8', '716 Reaper Lures logo']],
    tagline: 'Handcrafted soft baits, lures & jig heads', website: 'https://716reaperlures.com', facebook: 'https://www.facebook.com/share/1EshPubH4M/', links: ['https://716reaperlures.etsy.com'],
    services: [['Jig heads', 'Hand-painted jig heads in custom colors, from 1/16 oz to 1 oz: shiner heads, Chameleon heads, underspins with willow blades, ball heads and custom color orders.'],
      ['Soft baits', 'Handcrafted soft plastics with glitter and flake in colors for walleye, bass and panfish: paddle-tail and ribbed swimbaits, stick baits, minnow and split-tail baits.']],
    faq: [['How do I order?', 'Order on Etsy or message 716 Reaper Lures on Facebook.'], ['Do you do custom colors?', 'Yes, custom jig head orders are welcome.'], ['Do you ship to Wisconsin?', 'Yes.']],
    about: 'Homemade soft baits and jig heads, poured and painted by hand. Swimbaits, paddle tails, stick baits, underspins and custom-painted jig heads in colors that catch fish. Sold online and in tackle shops.',
  },
};
// Photos carried over from the old live page are also plain files on the site; serve those files directly (fast, no database work).
export const STATIC_MEDIA = {};
for (const c of Object.values(LIVE_CONTENT)) for (const name of [c.logo, c.hero, ...c.photos.map((p) => p[0])]) STATIC_MEDIA['m_' + (name.replace(/[^a-z0-9]/g, '') + 'livecontent').slice(0, 12)] = '/img/biz/' + name + '.jpg';
// Wisconsin Outdoors decals from the live Shop page (same names, prices and text).
const DECALS = [['pr-decalsmall', 'Small decal', '$12', 'About 4 inches. Truck windows, coolers, tackle boxes.', 'm_decalsmall01', '/img/logo.png'],
  ['pr-decallarge', 'Large decal', '$20', 'About 10 inches. Back windows and trailers.', 'm_decallarge01', '/img/logo-white.png'],
  ['pr-decalcustm', 'Custom decal', '$25', 'Your colors, your camo, or your name added.', 'm_decalcustm01', '/img/logo-white.png']];
for (const d of DECALS) STATIC_MEDIA[d[4]] = d[5];
let carried = false;
export async function carryOverLiveContent(env) {
  if (carried || !env.ASSETS || !env.DB) return; carried = true;
  const db = env.DB;
  try {
    // Owner decision (Dec 13): 716 Reaper Lures is Business of the Month for December 2026, as on the live site.
    if (!(await db.prepare(`SELECT v FROM meta WHERE k='v28_botm_dec2026'`).first())) {
      const slot = monthSlotFor(new Date('2026-12-15T18:00:00Z'));
      const taken = await db.prepare(`SELECT id FROM bookings WHERE product='botm' AND slot_key=? AND status IN ('held','confirmed')`).bind(slot.key).first();
      if (!taken && (await db.prepare(`SELECT id FROM listings WHERE id='wo-716reaper'`).first())) {
        await db.prepare(`INSERT INTO bookings (ref,product,slot_key,slot_start,slot_end,status,business,listing_id,headline,blurb,town,image_media_id,history,created_at,updated_at) VALUES (?,?,?,?,?,'confirmed',?,?,?,?,?,?,?,?,?)`)
          .bind('WO-BOTM-2026-12', 'botm', slot.key, slot.start, slot.end, '716 Reaper Lures', 'wo-716reaper', '716 Reaper Lures', 'Handcrafted soft baits, lures and jig heads, poured and painted by hand.', 'Western New York', 'm_716reaperher', JSON.stringify([{ at: nowIso(), what: 'Owner-chosen Business of the Month (carried over from the live site)' }]), nowIso(), nowIso()).run();
      }
      await db.prepare(`INSERT OR REPLACE INTO meta (k,v) VALUES ('v28_botm_dec2026',?)`).bind(nowIso()).run();
    }
    if (!(await db.prepare(`SELECT v FROM meta WHERE k='v28_decals'`).first())) {
      for (const [id, name, price, desc, mid] of DECALS)
        await db.prepare(`INSERT OR IGNORE INTO products (id,seller,name,price_text,description,image_media_id,sizes,colors,sort,status,created_at,updated_at) VALUES (?,'wo',?,?,?,?,'[]','[]',?,'published',?,?)`)
          .bind(id, name, price, desc + ' Our own design, custom made by hand to order. Every sale helps fund First Cast and kids\' events.', mid, DECALS.findIndex((x) => x[0] === id), nowIso(), nowIso()).run();
      await db.prepare(`INSERT OR REPLACE INTO meta (k,v) VALUES ('v28_decals',?)`).bind(nowIso()).run();
    }
    const done = await db.prepare(`SELECT v FROM meta WHERE k='v28_live_content'`).first();
    if (done) return;
    const n = nowIso(), empty = (v) => v == null || v === '' || v === '[]' || v === '{}';
    for (const [lid, c] of Object.entries(LIVE_CONTENT)) {
      const l = await db.prepare(`SELECT * FROM listings WHERE id=?`).bind(lid).first(); if (!l) continue;
      const put = async (name, alt) => {
        const id = 'm_' + (name.replace(/[^a-z0-9]/g, '') + 'livecontent').slice(0, 12);
        const ex = await db.prepare(`SELECT id FROM media WHERE id=?`).bind(id).first();
        if (!ex) {
          const r = await env.ASSETS.fetch(new Request('https://assets.local/img/biz/' + name + '.jpg'));
          if (!r.ok) return null;
          const buf = await r.arrayBuffer();
          await db.prepare(`INSERT INTO media (id,mime,bytes,size,approved,submission_ref,created_at,kind,sha256) VALUES (?,?,?,?,1,?,?,'image',?)`).bind(id, 'image/jpeg', buf, buf.byteLength, 'listing:' + lid, n, await sha256hex(buf)).run();
          await db.prepare(`INSERT OR IGNORE INTO media_library (media_id,title,alt,caption,credit,rights,created_by,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)`).bind(id, alt, alt, alt, l.name, 'From the business listing on the live site', 'carry-over', n, n).run();
        }
        return id;
      };
      const logo = await put(c.logo, l.name + ' logo'), hero = await put(c.hero, l.name);
      const gal = []; for (const [f, cap] of c.photos) { const id = await put(f, cap); if (id) gal.push(id); }
      const sets = [], vals = [];
      const fill = (col, v) => { if (v != null && empty(l[col])) { sets.push(col + '=?'); vals.push(v); } };
      fill('logo_media_id', logo); fill('image_media_id', hero); fill('gallery', JSON.stringify(gal));
      fill('tagline', c.tagline); fill('address', c.address); fill('website', c.website); fill('facebook', c.facebook); fill('links', JSON.stringify(c.links || []));
      fill('services', JSON.stringify(c.services.map(([title, text]) => ({ title, text })))); fill('faq', JSON.stringify(c.faq.map(([q, a]) => ({ q, a }))));
      fill('description', c.about);
      if (sets.length) await db.prepare(`UPDATE listings SET ${sets.join(', ')} WHERE id=?`).bind(...vals, lid).run();
      await db.prepare(`INSERT INTO audit_log (who,action,target,detail,created_at) VALUES ('system','V28 carried over live-page content',?,?,?)`).bind(lid, 'filled: ' + sets.map((s) => s.split('=')[0]).join(', '), n).run();
    }
    await db.prepare(`INSERT OR REPLACE INTO meta (k,v) VALUES ('v28_live_content',?)`).bind(n).run();
  } catch (e) { carried = false; console.error('carry-over', e); }
}
