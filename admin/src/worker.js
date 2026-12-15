// Wisconsin Outdoors: PRIVATE admin worker.
// Lives on its own address, protected by Cloudflare Access, and checks the sign-in again on EVERY request.
// Nothing here is part of the public website files.

import { ensureSchema, json, nowIso, randomId, clean, cleanUrl, isEmail, getSettings, upcomingSlots, slotFromKey,
  ACCOUNT_TYPES, PLANS, alertsOn, createAccount, hashPassword, tempPassword, addMonth, todayCentral, parseCents, TEMPLATES, THEMES, isGrowthPlan, emailOn, sendEmail, cleanStyle, BOTM_PRODUCTS, notifyOwner,
  planLimits, galleryRoom, allLinks, cleanLinks, slugify, ensureSlugs, sendDigest, planKey,
  FOUNDING_WHERE, foundingEligible, BILLING_STARTS, OOS_OLD_INTRO, CONTENT_ITEMS, CONTENT_SECTIONS, cleanContent, planPrice, centralDay, rotationEligible, rotationOrder, turnstileOn, trustLevel, recordDecision, commentLive, notifyMember } from '../../shared/core.js';
import { checkAdmin } from './auth.js';
import { sendResetLink, importAllowedNow, recordImportOutcome } from '../../shared/v271.js';
import { v271AdminApi, v271Cron } from './v271admin.js';
import { moderationApi } from './moderation.js';
import { v28Admin, registerV28Schema } from '../../site/src/v28.js';
import V28_ADMIN_HTML from './v28admin.html';
registerV28Schema();
import { runCountyImport, COUNTIES, LICENSE, OVERPASS_MIRRORS } from './import.js';
import ADMIN_HTML from './admin.html';

const SEC_HEADERS = {
  'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
  'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow',
};

export default {
  async fetch(req, env, ctx) {
    globalThis.__woEnv = env;   // so background jobs (monthly invoices) can send owner alerts
    // V28 staging: the preview's own owner sign-in (set by site/src/adminmount.js after checking the staging owner code).
    const pre = env.STAGING === '1' && globalThis.__WO_STAGING_WHO && globalThis.__WO_STAGING_WHO.get(req);
    let who = pre || await checkAdmin(req, env);
    // Staff helpers: signed in with their own email code, and on Melissa's Staff list.
    if (!who.ok && who.signedIn && env.DB) {
      await ensureSchema(env.DB);
      const st = await env.DB.prepare(`SELECT * FROM staff WHERE lower(email)=? AND active=1`).bind(who.email).first();
      if (st) {
        who = { ok: true, email: who.email, role: 'staff', name: st.name, perms: parsePerms(st.perms) };
        await env.DB.prepare(`UPDATE staff SET last_seen=? WHERE email=?`).bind(nowIso(), st.email).run();
      }
    }
    if (!who.ok) {
      return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Not signed in</title>
        <body style="font:16px system-ui;margin:40px;max-width:520px">
        <h1 style="font-size:22px">Wisconsin Outdoors admin</h1><p>${who.why}</p>
        <p>Only the Wisconsin Outdoors admin and staff emails can open this page.</p></body>`,
        { status: 403, headers: { 'content-type': 'text/html; charset=utf-8', ...SEC_HEADERS } });
    }
    if (!env.DB) return json({ ok: false, error: 'Database not connected.' }, 503, SEC_HEADERS);
    await ensureSchema(env.DB);
    const url = new URL(req.url);
    try {
      if (url.pathname === '/' || url.pathname === '/index.html') {
        return new Response(ADMIN_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', ...SEC_HEADERS,
          'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'" } });
      }
      if (url.pathname === '/site-editor') {
        return new Response(V28_ADMIN_HTML, { headers: { 'content-type': 'text/html; charset=utf-8', ...SEC_HEADERS,
          'content-security-policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'self'" } });
      }
      if (url.pathname.startsWith('/media/')) return media(env, url);
      if (url.pathname.startsWith('/api/')) {
        // Simple protection against other sites trying to make your browser post here.
        if (req.method !== 'GET' && req.headers.get('x-wo-admin') !== '1') return json({ ok: false, error: 'Blocked' }, 403, SEC_HEADERS);
        const raw = req.method === 'GET' ? '' : await req.clone().text();
        const seg = url.pathname.split('/').filter(Boolean);
        const no = staffBlock(who, req.method, seg, raw);
        if (no) return json({ ok: false, error: no }, 403, SEC_HEADERS);
        const before = req.method === 'GET' ? null : await targetName(env.DB, seg);
        const out = await api(req, env, url, who.email, who);
        if (req.method !== 'GET' && !(out instanceof Response) && out && out.ok !== false) {
          try { await audit(env.DB, who, req.method, seg, raw, out, before); } catch (e) { console.error('audit', e); }
        }
        if (out && !(out instanceof Response)) delete out._audit;
        if (who.role === 'staff' && out && !(out instanceof Response)) hideFromStaff(seg, out);
        return out instanceof Response ? out : json(out, 200, SEC_HEADERS);
      }
      return new Response('Not found', { status: 404, headers: SEC_HEADERS });
    } catch (e) {
      console.error(e);
      const msg = /UNIQUE constraint failed: bookings/.test(String(e)) ? 'That date is already held or booked for someone else.' : 'Error: ' + String(e.message || e).slice(0, 200);
      return json({ ok: false, error: msg }, /UNIQUE/.test(String(e)) ? 409 : 500, SEC_HEADERS);
    }
  },

  // Runs on the schedule in wrangler.jsonc.
  async scheduled(event, env, ctx) {
    globalThis.__woEnv = env;
    if (!env.DB) return;
    await ensureSchema(env.DB);
    const n = nowIso();
    await env.DB.prepare(`UPDATE bookings SET status='expired', updated_at=?, history=json_insert(COALESCE(history,'[]'),'$[#]',json_object('at',?,'what','hold expired (not paid in time)'))
        WHERE status='held' AND hold_until IS NOT NULL AND hold_until<?`).bind(n, n, n).run();
    const s = await getSettings(env.DB);
    ctx.waitUntil(monthlyInvoices(env.DB, s).catch((e) => console.error('monthly invoices', e)));
    // Routine-alert summary once a day at about 7 a.m. Central (weekly ones on Mondays).
    const hr = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
    if (hr === 7) ctx.waitUntil(sendDigest(env).catch((e) => console.error('digest', e)));
    ctx.waitUntil(v271Cron(env).catch((e) => console.error('v27.1 jobs', e)));
    // v27.1 (20.D): nightly off-peak, one county per night; circuit breaker rests the importer after repeated failures.
    if (!importAllowedNow(s).ok) return;
    if (s.import_schedule === 'hourly' && s.import_next_try && s.import_next_try > n) return;
    // After the county check: if it has failed 3 times in a row, alert the owner once (alerts can be turned off in Settings).
    ctx.waitUntil(runCountyImport(env.DB).then(async (r) => {
      if (r && r.busy) return;
      // One alert when it starts failing (circuit opens), one when it recovers. Never the same failure every hour.
      await recordImportOutcome(env, r && r.status, r && r.error);
    }).catch((e) => console.error('import', e)));
  },
};

// Photos come back from D1 as a list of numbers; turn them into bytes (fixes broken photos). Videos are stored in pieces.
const toBytes = (v) => (v instanceof Uint8Array ? v : v instanceof ArrayBuffer ? new Uint8Array(v) : Uint8Array.from(v || []));
async function media(env, url) {
  const id = url.pathname.split('/')[2] || '';
  try {
    const row = /^m_[a-z0-9]{12}$/.test(id) ? await env.DB.prepare(`SELECT mime, bytes, kind, size FROM media WHERE id=?`).bind(id).first() : null;
    if (!row) return new Response('Not found', { status: 404, headers: SEC_HEADERS });
    if (row.kind === 'video') {
      // Admin preview: send the first ~14 MB, which is enough to check what it is.
      const { results } = await env.DB.prepare(`SELECT bytes FROM media_chunks WHERE media_id=? AND n<4 ORDER BY n`).bind(id).all();
      const parts = results.map((r) => toBytes(r.bytes)), total = parts.reduce((a, b) => a + b.length, 0), out = new Uint8Array(total);
      let pos = 0; for (const pc of parts) { out.set(pc, pos); pos += pc.length; }
      return new Response(out, { headers: { 'content-type': row.mime, ...SEC_HEADERS } });
    }
    return new Response(toBytes(row.bytes), { headers: { 'content-type': row.mime, ...SEC_HEADERS } });
  } catch (e) { console.error('media', id, e && e.message); return new Response('Could not load', { status: 500, headers: SEC_HEADERS }); }
}

const body = async (req) => { try { return await req.json(); } catch { return {}; } };
const PRIVATE_EDITABLE_LISTING = ['name', 'category', 'town', 'county', 'address', 'lat', 'lon', 'website', 'phone', 'facebook', 'description',
  'status', 'claimed', 'plan', 'out_of_state', 'veteran', 'usa_made', 'image_media_id', 'owner_locked', 'owner_email', 'private_notes', 'founding_rate',
  'gallery', 'logo_media_id', 'hours', 'videos', 'products', 'reviews_url', 'template', 'theme', 'tagline', 'map_pin', 'style',
  'links', 'services', 'faq', 'section_order', 'seo_title', 'seo_desc', 'slug', 'origin', 'comp', 'audience'];
// Fields a public preview may show (never private notes, owner email or the complimentary record).
const PREVIEW_FIELDS = PRIVATE_EDITABLE_LISTING.filter((k) => !['owner_email', 'private_notes', 'comp', 'owner_locked', 'founding_rate', 'origin'].includes(k));
const SECTIONS = ['about', 'photos', 'services', 'video', 'products', 'reviews', 'faq', 'visit'];
const MID = /^m_[a-z0-9]{12}$/;
function listingValue(k, v) {
  if (['claimed', 'out_of_state', 'veteran', 'usa_made', 'owner_locked'].includes(k)) return v ? 1 : 0;
  if (k === 'lat' || k === 'lon') return v === '' || v == null || isNaN(Number(v)) ? null : Number(v);
  if (k === 'status') return ['published', 'hidden', 'removed'].includes(v) ? v : 'published';
  if (k === 'plan') return PLANS[v] ? v : 'free';
  if (k === 'template') return TEMPLATES[v] ? v : null;
  if (k === 'theme') return THEMES[v] ? v : null;
  if (k === 'style') { let o = v; if (typeof o === 'string') { try { o = JSON.parse(o); } catch { o = {}; } } return cleanStyle(o, o && MID.test(o.bgPhoto || '') ? [o.bgPhoto] : []); }
  if (k === 'map_pin') return ['exact', 'area', 'none'].includes(v) ? v : 'exact';
  if (k === 'audience') { let a = v; if (typeof a === 'string') { try { a = JSON.parse(a); } catch { a = []; } } return JSON.stringify((Array.isArray(a) ? a : []).filter((x) => ['family', 'accessible'].includes(x))); }
  if (k === 'website' || k === 'facebook' || k === 'reviews_url') return cleanUrl(v) || null;
  if (k === 'gallery') return JSON.stringify((Array.isArray(v) ? v : String(v || '').split(/[\s,]+/)).filter((x) => MID.test(x)).slice(0, 40));
  if (k === 'logo_media_id' || k === 'image_media_id') return MID.test(v || '') ? v : null;
  if (k === 'videos') return JSON.stringify((Array.isArray(v) ? v : String(v || '').split(/\n+/)).map((x) => String(x).trim()).filter(Boolean)
    .map((x) => (MID.test(x) ? x : cleanUrl(x))).filter(Boolean).slice(0, 10));
  if (k === 'products') return JSON.stringify((Array.isArray(v) ? v : []).map((x) => ({ name: clean(x.name, 80), price: clean(x.price, 20), link: cleanUrl(x.link), ...(/^m_[a-z0-9]{12}$/.test(x.media_id || '') ? { media_id: x.media_id } : {}) })).filter((x) => x.name).slice(0, BOTM_PRODUCTS));
  if (k === 'links') return JSON.stringify(cleanLinks(v, 10));
  if (k === 'services') return JSON.stringify((Array.isArray(v) ? v : []).map((x) => ({ title: clean(x.title, 80), text: clean(x.text, 400) })).filter((x) => x.title).slice(0, 8));
  if (k === 'faq') return JSON.stringify((Array.isArray(v) ? v : []).map((x) => ({ q: clean(x.q, 160), a: clean(x.a, 600) })).filter((x) => x.q && x.a).slice(0, 10));
  if (k === 'section_order') { const a = (Array.isArray(v) ? v : []).filter((x) => SECTIONS.includes(x)); return a.length ? JSON.stringify([...new Set(a)]) : null; }
  if (k === 'slug') return v ? slugify(v) : null;
  if (k === 'origin') return ['owner', 'admin', 'import'].includes(v) ? v : 'admin';
  if (k === 'comp') {
    // Private record of a complimentary page: who granted it, start date, what it includes, review date, notes. Never shown publicly.
    let o = v; if (typeof o === 'string') { try { o = JSON.parse(o); } catch { o = null; } }
    if (!o || typeof o !== 'object' || !o.on) return null;
    return JSON.stringify({ on: true, by: clean(o.by, 80), start: clean(o.start, 10), review: clean(o.review, 10), includes: clean(o.includes, 200), notes: clean(o.notes, 600) });
  }
  if (k === 'seo_title') return clean(v, 70) || null;
  if (k === 'seo_desc') return clean(v, 170) || null;
  return clean(v, k === 'description' || k === 'private_notes' ? 2000 : k === 'tagline' ? 120 : 300) || null;
}

// ---------- staff permissions and the activity log ----------
export const STAFF_PERMS = { listings: 'Edit listings', accounts: 'Help with accounts (edit, suspend, reset passwords)', moderate: 'Moderate posts, comments and forums',
  invoices: 'Make and send invoices', ban: 'Ban members', delete: 'Delete things',
  giveaways: 'Start giveaways and draw winners (only Melissa can delete a giveaway)', wall: 'Edit the kids wall', sponsors: 'Edit sponsors', events: 'Add and edit events',
  design: 'Change page designs, photos and videos', publish: 'Publish listing changes (without this, their changes are saved as drafts)', plans: 'Change a listing\'s plan',
  content_home: 'Site wording: homepage', content_about: 'Site wording: About page', content_business: 'Site wording: plans, Founding & advertising (not prices or billing)', content_programs: 'Site wording: volunteer, kids, veterans, BuckFever & tools', content_contact: 'Site wording: contact & menu names',
  content: 'Site editor: save drafts (menu, homepage, pages, Live Hub)',
  messages: 'Open REPORTED private messages (each look is logged). Nobody can read ordinary private messages.' };
const parsePerms = (t) => { try { const p = JSON.parse(t || '{}'); return p && typeof p === 'object' ? p : {}; } catch { return {}; } };
const OWNER_ONLY = ['settings', 'staff', 'activity', 'ledger', 'founding', 'automation'];
// Returns a plain-English reason when a staff helper may not do this, or null when it is allowed.
export function staffBlock(who, m, seg, raw) {
  if (who.role !== 'staff') return null;
  const P = who.perms || {}, thing = seg[1] || '', act = seg[3] || '';
  let b = {}; try { b = raw ? JSON.parse(raw) : {}; } catch { b = {}; }
  const only = 'Only Melissa can do that.';
  if (OWNER_ONLY.includes(thing)) return only;
  if (thing === 'v271' || thing === 'v28') return null; // these check each staff permission themselves // v27.1 part 2: each route checks the staff permission itself (see v271admin.js)
  if (thing === 'moderation') return null; // v27.1: Moderation checks each permission itself (see moderation.js)
  // Giveaways: staff may start one and draw the winner, but only Melissa deletes (even one started by mistake).
  if (thing === 'giveaways') { if (m === 'GET') return P.giveaways ? null : only; if (m === 'DELETE') return 'Only Melissa can delete a giveaway. Ask her if one was started by mistake.'; return P.giveaways ? null : 'Your staff login can\'t run giveaways.'; }
  if (m === 'GET') return null;
  if (m === 'DELETE') return P.delete ? (thing === 'invoices' && !P.invoices ? only : null) : 'Your staff login can\'t delete things. Ask Melissa.';
  if (thing === 'listings') {
    if (act === 'founding') return only;
    if (!P.listings) return 'Your staff login can\'t edit listings.';
    if (act === 'preview') return null;
    if ('comp' in b || 'founding_rate' in b || 'private_notes' in b) return only;
    if ('plan' in b && !P.plans) return 'Your staff login can\'t change plans. Ask Melissa.';
    if (['template', 'theme', 'style', 'gallery', 'logo_media_id', 'videos', 'section_order'].some((k) => k in b) && !P.design) return 'Your staff login can\'t change page designs, photos or videos.';
    const onlyStatus = Object.keys(b).filter((k) => k[0] !== '_').every((k) => k === 'status');
    if (m === 'PATCH' && !onlyStatus && b._mode !== 'draft' && !P.publish) return 'Your staff login saves changes as drafts. Tap "Save as draft" and Melissa (or someone who can publish) will publish it.';
    return null;
  }
  if (thing === 'invoices') { if (['paid', 'refunded'].includes(b.status)) return only; return P.invoices ? null : 'Your staff login can\'t make invoices.'; }
  if (thing === 'accounts') {
    if (['delete', 'comp', 'uncomp', 'never', 'start_billing', 'cancel', 'mark_paid', 'founding'].includes(act)) return only;
    if (['ban', 'unban'].includes(act)) return P.ban ? null : 'Your staff login can\'t ban members.';
    if (act === 'invoice') return P.invoices ? null : 'Your staff login can\'t make invoices.';
    if (m === 'PATCH' && ['price', 'billing', 'plan', 'next_bill_date', 'paid_thru'].some((k) => k in b)) return only;
    return P.accounts ? null : 'Your staff login can\'t change accounts.';
  }
  if (['posts', 'community', 'reports', 'approvals'].includes(thing)) return P.moderate ? null : 'Your staff login can\'t moderate.';
  if (thing === 'carousel') return P.listings ? null : 'Your staff login can\'t change the homepage carousel.';
  if (thing === 'content') {
    const item = CONTENT_ITEMS.find((i) => i.key === decodeURIComponent(seg[2] || ''));
    if (seg[2] === 'preview') return Object.keys(CONTENT_SECTIONS).some((k) => P['content_' + k]) ? null : 'Your staff login can\'t edit site wording.';
    if (!item) return only;
    if (item.sensitive) return 'Only Melissa can change price, billing and Founding wording.';
    return P['content_' + item.section] ? null : 'Your staff login can\'t edit this part of the site wording.';
  }
  if (thing === 'email') return P.accounts ? null : 'Your staff login can\'t send emails.';
  if (thing === 'bookings' || thing === 'imports') return null;
  // Kids wall, sponsors and events: their own checkboxes (older staff logins with "Edit listings" keep working).
  if (thing === 'wall') return P.wall || P.listings ? null : 'Your staff login can\'t edit the kids wall.';
  if (thing === 'sponsors') return P.sponsors || P.listings ? null : 'Your staff login can\'t edit sponsors.';
  if (thing === 'events') return P.events || P.listings ? null : 'Your staff login can\'t edit events.';
  return P.listings ? null : only;
}
// Staff never see prices, comped status, or Melissa's private notes on accounts.
function hideFromStaff(seg, out) {
  if (seg[1] === 'listings' && out.listing) { delete out.listing.comp; delete out.listing.private_notes; delete out.listing.founding_rate; if (out.account) { delete out.account.billing; } }
  if (seg[1] === 'listings' && Array.isArray(out.items)) out.items = out.items.map(({ comp, private_notes, founding_rate, ...r }) => r);
  if (seg[1] === 'accounts' && Array.isArray(out.items)) out.items = out.items.map(({ price_cents, billing, founding_rate_cents, notes, history, ...r }) => ({ ...r, billing: 'hidden', history: [], notes: '' }));
  if (seg[1] === 'summary') { out.unpaid = null; out.late = null; }
}
async function targetName(db, seg) {
  const id = seg[2]; if (!id) return null;
  const q = { listings: `SELECT name AS t FROM listings WHERE id=?`, accounts: `SELECT name||' ('||number||')' AS t FROM accounts WHERE id=?`,
    invoices: `SELECT number||' · '||customer AS t FROM invoices WHERE id=?`, events: `SELECT title AS t FROM events WHERE id=?`,
    sponsors: `SELECT name AS t FROM sponsors WHERE id=?`, bookings: `SELECT business||' · '||slot_key AS t FROM bookings WHERE id=?`,
    submissions: `SELECT kind||' '||ref AS t FROM submissions WHERE id=?`, wall: `SELECT first_name AS t FROM wall WHERE id=?`,
    staff: `SELECT name||' ('||email||')' AS t FROM staff WHERE email=?` }[seg[1]];
  if (!q) return id;
  try { const r = await db.prepare(q).bind(decodeURIComponent(id)).first(); return r ? r.t : id; } catch { return id; }
}
const ACT_WORDS = { publish: 'published', revert: 'reverted', reset: 'reset to the built-in words', verify_email: 'marked email confirmed for', clear_hold: 'lifted the report hold for', trust: 'checked trust level of', undo: 'undid automatic approval of', reject: 'rejected', approve: 'approved', suspend: 'suspended', disable: 'disabled until paid', reactivate: 'reactivated', ban: 'BANNED', unban: 'unbanned',
  comp: 'comped', uncomp: 'ended comp', never: 'set to never charge', start_billing: 'started billing', cancel: 'cancelled plan', mark_paid: 'marked paid',
  invoice: 'made an invoice for', reset_password: 'made a new temporary password for', takedown: 'took down listing of', putback: 'put back up listing of',
  founding: 'changed Founding Partner for', delete: 'deleted', apply: 'approved', hold: 'held', confirm: 'confirmed', move: 'moved', content: 'edited ad content for',
  decline: 'declined', draw: 'drew a winner for', run: 'ran the county check' };
async function audit(db, who, m, seg, raw, out, before) {
  let b = {}; try { b = raw ? JSON.parse(raw) : {}; } catch { b = {}; }
  for (const k of Object.keys(b)) if (/pass|pw_|token|secret/i.test(k)) b[k] = '•••';
  const thing = seg[1] || '', act = seg[3] || '';
  const label = { accounts: 'account', listings: 'listing', invoices: 'invoice', events: 'event', sponsors: 'sponsor', bookings: 'ad booking', submissions: 'inbox item',
    posts: 'post', community: 'forum/comment item', reports: 'report', approvals: 'approval item', carousel: 'homepage carousel setting', content: 'site wording', automation: 'approval automation', wall: 'kids wall entry', settings: 'settings', staff: 'staff member', ledger: 'money record', email: 'email',
    giveaways: 'giveaway', media: 'photo', imports: 'county check', moderation: 'moderation item' }[thing] || thing;
  let action;
  if (m === 'DELETE') action = 'Deleted ' + label;
  else if (act && ACT_WORDS[act]) action = (ACT_WORDS[act][0].toUpperCase() + ACT_WORDS[act].slice(1)) + ' ' + label;
  else if (thing === 'settings') action = 'Edited settings';
  else if (thing === 'email') action = 'Sent an email to ' + (b.to || '') + (b.kind ? ' (' + b.kind + ')' : '');
  else if (m === 'POST' && !seg[2]) action = 'Added ' + label;
  else if ('status' in b) action = 'Set ' + label + ' to ' + String(b.status);
  else action = 'Edited ' + label;
  const keys = out && out._audit && out._audit.changes ? Object.keys(out._audit.changes) : Object.keys(b).filter((k) => k !== 'confirm' && k[0] !== '_');
  const detail = [out && out.message ? out.message : '', keys.length ? 'Changed: ' + keys.slice(0, 14).join(', ') : ''].filter(Boolean).join(' · ').slice(0, 400);
  const target = before || b.name || b.customer || b.title || b.business || (out && (out.number || out.id)) || null;
  const A = (out && out._audit) || {};
  if (A.mode) action += ' (' + A.mode + ')';
  // Before and after values (long text shortened; passwords never kept).
  let changes = null;
  if (A.changes) { const c = {}; for (const [k, [x, y]] of Object.entries(A.changes)) c[k] = [x == null ? null : String(x).slice(0, 600), y == null ? null : String(y).slice(0, 600)]; changes = JSON.stringify(c); }
  const lid = thing === 'listings' && seg[2] ? decodeURIComponent(seg[2]) : (thing === 'accounts' && out && out.listing_id) || null;
  await db.prepare(`INSERT INTO audit_log (who,action,target,detail,created_at,changes,reason,client_ok,panel,listing_id) VALUES (?,?,?,?,?,?,?,?,?,?)`)
    .bind(who.email + (who.role === 'staff' ? ' (staff: ' + who.name + ')' : ''), action, target ? String(target).slice(0, 200) : null, detail || null, nowIso(),
      changes, A.reason || clean(b._reason, 300) || null, A.client_ok || (b._client_ok ? 1 : 0), who.role === 'staff' ? 'staff panel' : 'owner admin', lid).run();
}

async function api(req, env, url, adminEmail, who = { role: 'owner', email: adminEmail }) {
  const db = env.DB, p = url.pathname, m = req.method, q = url.searchParams;
  const seg = p.split('/').filter(Boolean); // ['api', thing, id, action]
  const n = nowIso();

  { const mr = await moderationApi(req, env, url, who); if (mr) return mr; }
  { const vr = await v271AdminApi(req, env, url, who); if (vr) return vr; }
  { const v8 = await v28Admin(req, env, url, who); if (v8) return v8; }
  if (p === '/api/whoami') return { ok: true, email: who.email, role: who.role || 'owner', name: who.name || 'Melissa', perms: who.role === 'staff' ? who.perms : null, permNames: STAFF_PERMS, email_on: emailOn(env) };
  // Send an email FROM the Wisconsin Outdoors address (never from anyone's personal email). Logged with who sent it.
  if (p === '/api/email' && m === 'POST') {
    const b = await body(req);
    if (!isEmail(b.to)) return { ok: false, error: 'That email address doesn\'t look right.' };
    const r = await sendEmail(env, { to: b.to, subject: clean(b.subject, 200) || 'Wisconsin Outdoors', text: String(b.text || '').slice(0, 8000), kind: clean(b.kind, 40) || 'admin', who: who.email });
    return r.ok ? { ok: true, message: 'Sent from Wisconsin Outdoors to ' + b.to + '.' } : { ok: false, error: r.error + (emailOn(env) ? '' : ' Copy the message and send it yourself for now.') };
  }

  // ----- staff helpers (owner only) -----
  if (seg[1] === 'staff') {
    if (m === 'GET') {
      const { results } = await db.prepare(`SELECT s.*, (SELECT COUNT(*) FROM audit_log a WHERE a.who LIKE s.email||' (staff:%' AND a.created_at>=?) AS actions_30d FROM staff s ORDER BY active DESC, name`)
        .bind(new Date(Date.now() - 30 * 864e5).toISOString()).all();
      return { ok: true, items: results.map((r) => ({ ...r, perms: parsePerms(r.perms) })), permNames: STAFF_PERMS };
    }
    const b = await body(req);
    const perms = JSON.stringify(Object.fromEntries(Object.keys(STAFF_PERMS).map((k) => [k, !!(b.perms && b.perms[k])])));
    if (m === 'POST') {
      const email = clean(b.email, 200).toLowerCase();
      if (!isEmail(email) || !clean(b.name)) return { ok: false, error: 'Enter their name and email.' };
      await db.prepare(`INSERT INTO staff (email,name,perms,active,created_at,notify_email,notify_kinds) VALUES (?,?,?,1,?,?,?) ON CONFLICT(email) DO UPDATE SET name=excluded.name, perms=excluded.perms, active=1, notify_email=excluded.notify_email, notify_kinds=excluded.notify_kinds`)
        .bind(email, clean(b.name, 80), perms, n, isEmail(clean(b.notify_email, 200)) ? clean(b.notify_email, 200).toLowerCase() : null,
          JSON.stringify((Array.isArray(b.notify_kinds) ? b.notify_kinds : []).filter((k) => ['listing', 'event', 'report', 'claim', 'import'].includes(k)))).run();
      return { ok: true, message: `${clean(b.name, 80)} added. Last step: add ${email} in Cloudflare Access too, so they can get a sign-in code.` };
    }
    const email = decodeURIComponent(seg[2] || '').toLowerCase();
    if (m === 'PATCH') {
      await db.prepare(`UPDATE staff SET name=COALESCE(?,name), perms=?, active=?, notify_email=?, notify_kinds=? WHERE email=?`).bind(clean(b.name, 80) || null, perms, b.active === false ? 0 : 1,
        isEmail(clean(b.notify_email, 200)) ? clean(b.notify_email, 200).toLowerCase() : null, JSON.stringify((Array.isArray(b.notify_kinds) ? b.notify_kinds : []).filter((k) => ['listing', 'event', 'report', 'claim', 'import'].includes(k))), email).run();
      return { ok: true, message: b.active === false ? 'Turned off. They can\'t open the staff panel anymore.' : 'Saved.' };
    }
    if (m === 'DELETE') { await db.prepare(`UPDATE staff SET active=0 WHERE email=?`).bind(email).run(); return { ok: true, message: 'Removed. Their past activity stays in the log.' }; }
  }

  // ----- activity log: who did what (owner only) -----
  if (seg[1] === 'activity' && m === 'GET') {
    const month = /^\d{4}-\d{2}$/.test(q.get('month') || '') ? q.get('month') : todayCentral().slice(0, 7);
    const person = clean(q.get('who'), 200).toLowerCase();
    // Times are saved in UTC; the month is Wisconsin time, so pick a day of slack on each side and sort by Central date.
    const [yy, mm] = month.split('-').map(Number);
    const from = new Date(Date.UTC(yy, mm - 1, 1) - 864e5).toISOString(), to = new Date(Date.UTC(yy, mm, 1) + 864e5).toISOString();
    const central = (iso) => { const d = new Date(iso); return isNaN(d) ? String(iso).slice(0, 7) : d.toLocaleDateString('en-CA', { timeZone: 'America/Chicago' }).slice(0, 7); };
    const { results: rows } = await db.prepare(`SELECT * FROM audit_log WHERE created_at>=? AND created_at<? AND (?='' OR lower(who) LIKE ?) ORDER BY id DESC LIMIT 1500`)
      .bind(from, to, person, person + '%').all();
    const results = rows.filter((x) => central(x.created_at) === month).slice(0, 1000);
    const { results: all } = await db.prepare(`SELECT who, created_at FROM audit_log WHERE created_at>=? AND created_at<?`).bind(from, to).all();
    const count = {}; all.filter((x) => central(x.created_at) === month).forEach((x) => { count[x.who] = (count[x.who] || 0) + 1; });
    const people = Object.entries(count).map(([who, n]) => ({ who, n })).sort((p, q2) => q2.n - p.n);
    return { ok: true, month, items: results, people };
  }
  // Undo one listing change from the activity log: puts the "before" values back (and logs that too).
  if (seg[1] === 'activity' && seg[3] === 'restore' && m === 'POST') {
    const row = await db.prepare(`SELECT * FROM audit_log WHERE id=?`).bind(Number(seg[2])).first();
    if (!row || !row.listing_id || !row.changes) return { ok: false, error: 'That entry has nothing to restore.' };
    let c = {}; try { c = JSON.parse(row.changes); } catch { c = {}; }
    const cur = await db.prepare(`SELECT * FROM listings WHERE id=?`).bind(row.listing_id).first();
    if (!cur) return { ok: false, error: 'That listing no longer exists.' };
    const sets = [], vals = [], changes = {};
    for (const [k, [was]] of Object.entries(c)) {
      if (!PRIVATE_EDITABLE_LISTING.includes(k)) continue;
      sets.push(`${k}=?`); vals.push(was); changes[k] = [cur[k] ?? null, was];
    }
    if (!sets.length) return { ok: false, error: 'That entry has nothing to restore.' };
    await db.prepare(`UPDATE listings SET ${sets.join(',')}, updated_at=? WHERE id=?`).bind(...vals, n, row.listing_id).run();
    return { ok: true, message: 'Restored the earlier version of: ' + Object.keys(changes).join(', ') + '.', listing_id: row.listing_id,
      _audit: { changes, mode: 'restored from log entry #' + row.id } };
  }

  // ----- delete (for mistakes). Paid invoices stay: they are tax records. -----
  if (m === 'DELETE' && ['invoices', 'listings', 'events', 'sponsors', 'bookings', 'submissions', 'wall', 'giveaways', 'places'].includes(seg[1]) && seg[2]) {
    const id = decodeURIComponent(seg[2]);
    if (seg[1] === 'invoices') {
      const inv = await db.prepare(`SELECT * FROM invoices WHERE id=?`).bind(Number(id)).first();
      if (!inv) return { ok: false, error: 'Invoice not found.' };
      if (['paid', 'refunded'].includes(inv.status)) return { ok: false, error: 'Paid and refunded invoices can\'t be deleted: they are tax records. Use Void or Refunded instead.' };
      await db.prepare(`DELETE FROM invoices WHERE id=?`).bind(inv.id).run();
      if (inv.booking_id) await db.prepare(`UPDATE bookings SET invoice_id=NULL WHERE id=?`).bind(inv.booking_id).run();
      return { ok: true, message: `Invoice ${inv.number} deleted.` };
    }
    if (seg[1] === 'listings') {
      await db.prepare(`UPDATE accounts SET listing_id=NULL WHERE listing_id=?`).bind(id).run();
      await db.prepare(`UPDATE bookings SET listing_id=NULL WHERE listing_id=?`).bind(id).run();
    }
    const numeric = ['bookings', 'submissions', 'giveaways'].includes(seg[1]);
    const res = await db.prepare(`DELETE FROM ${seg[1]} WHERE id=?`).bind(numeric ? Number(id) : id).run();
    return res.meta.changes ? { ok: true, message: 'Deleted.' } : { ok: false, error: 'Not found (maybe already deleted).' };
  }

  // ----- overview -----
  if (p === '/api/summary') {
    const [subs, books, inv, fnd, lst, imp, s] = await Promise.all([
      db.prepare(`SELECT kind, COUNT(*) AS n FROM submissions WHERE status='new' GROUP BY kind`).all(),
      db.prepare(`SELECT status, COUNT(*) AS n FROM bookings WHERE status IN ('requested','held') AND slot_end>? GROUP BY status`).bind(n).all(),
      db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(amount_cents+setup_cents),0) AS c FROM invoices WHERE status='sent'`).first(),
      db.prepare(`SELECT COUNT(*) AS n FROM accounts WHERE ${FOUNDING_WHERE}`).first(),
      db.prepare(`SELECT status, COUNT(*) AS n FROM listings GROUP BY status`).all(),
      db.prepare(`SELECT * FROM import_runs ORDER BY id DESC LIMIT 1`).first(),
      getSettings(db),
    ]);
    const [acc, pp, late] = await Promise.all([
      db.prepare(`SELECT type, status, COUNT(*) AS n FROM accounts WHERE status!='deleted' GROUP BY type, status`).all(),
      db.prepare(`SELECT COUNT(*) AS n, (SELECT COUNT(*) FROM reports WHERE status='open') AS reports FROM posts WHERE status='published' AND created_at >= ?`).bind(new Date(Date.now() - 864e5).toISOString()).first(),
      db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(amount_cents+setup_cents),0) AS c FROM invoices WHERE status='sent' AND due_date IS NOT NULL AND due_date < ?`).bind(addDays(todayCentral(), -Number(s.grace_days || 7))).first(),
    ]);
    // Daily approval summary (Central day): automatic approvals, items waiting, blocked, reported and undone.
    const dayStart = new Date(Date.parse(centralDay() + 'T06:00:00Z')).toISOString();
    const [mod, waiting, mail, ts] = await Promise.all([
      db.prepare(`SELECT decision, COUNT(*) AS n FROM moderation WHERE created_at>=? GROUP BY decision`).bind(dayStart).all(),
      db.prepare(`SELECT (SELECT COUNT(*) FROM posts WHERE status='pending')+(SELECT COUNT(*) FROM post_comments WHERE status='pending')+(SELECT COUNT(*) FROM forum_topics WHERE status='pending')
         +(SELECT COUNT(*) FROM forum_replies WHERE status='pending')+(SELECT COUNT(*) FROM listings WHERE review IS NOT NULL AND status='hidden')
         +(SELECT COUNT(*) FROM submissions WHERE status='new' AND kind IN ('event','owner_change','claim')) AS n`).first(),
      db.prepare(`SELECT SUM(ok) AS good, SUM(1-ok) AS bad, MAX(CASE WHEN ok=1 THEN created_at END) AS last_good FROM sent_emails`).first(),
      db.prepare(`SELECT COALESCE(SUM(n),0) AS n FROM security_stats WHERE day=?`).bind(centralDay()).first(),
    ]);
    const undone = await db.prepare(`SELECT COUNT(*) AS n FROM moderation WHERE undone_at>=?`).bind(dayStart).first();
    const M = Object.fromEntries(mod.results.map((r) => [r.decision, r.n]));
    return { ok: true, admin: adminEmail, role: who.role || 'owner', staffName: who.name || null, newSubmissions: subs.results, bookings: books.results, unpaid: inv,
             founding: { taken: fnd.n, cap: Number(s.founding_cap || 50) }, listings: lst.results, lastImport: imp,
             accounts: acc.results, pendingPosts: pp.n, openReports: pp.reports, late,
             approvals: { autoApproved: M.auto_approved || 0, queued: M.queued || 0, blocked: M.blocked || 0, reported: M.reported || 0, undone: undone.n, waiting: waiting.n, master: s.auto_master === '1' },
             // Email: "connected" only means a key is saved; it is "working" only after a real message was delivered and logged.
             email: { key: alertsOn(env), members: emailOn(env), how: env.ALERTS && !env.EMAIL && !env.RESEND_API_KEY ? 'cloudflare-alerts' : env.EMAIL ? 'cloudflare-sending' : env.RESEND_API_KEY ? 'resend' : null, working: alertsOn(env) && !!(mail && mail.good), lastGood: mail ? mail.last_good : null, failures: mail ? (mail.bad || 0) : 0 },
             human: { on: turnstileOn(env), failedToday: ts.n }, billingStarts: BILLING_STARTS };
  }

  // ----- inbox -----
  if (seg[1] === 'submissions') {
    if (m === 'GET' && !seg[2]) {
      const st = q.get('status') || 'new', kind = q.get('kind');
      const rows = await db.prepare(`SELECT * FROM submissions WHERE (?='all' OR status=? OR (?='reviewed' AND status='done')) AND (? IS NULL OR kind=?) ORDER BY id DESC LIMIT 300`)
        .bind(st, st, st, kind, kind).all();
      return { ok: true, items: rows.results.map((r) => ({ ...r, data: JSON.parse(r.data || '{}'), media_ids: JSON.parse(r.media_ids || '[]') })) };
    }
    const id = Number(seg[2]);
    const sub = await db.prepare(`SELECT * FROM submissions WHERE id=?`).bind(id).first();
    if (!sub) return { ok: false, error: 'Not found' };
    const data = JSON.parse(sub.data || '{}');
    if (m === 'PATCH') {
      const b = await body(req);
      const st = ['new', 'reviewed', 'approved', 'published', 'suspended', 'rejected'].includes(b.status) ? b.status : b.status === 'done' ? 'reviewed' : sub.status;
      await db.prepare(`UPDATE submissions SET status=?, admin_note=? WHERE id=?`).bind(st, clean(b.admin_note ?? sub.admin_note, 2000), id).run();
      return { ok: true };
    }
    if (m === 'POST' && seg[3] === 'apply') return applySubmission(db, sub, data, await body(req));
  }

  // ----- photos -----
  if (seg[1] === 'media') {
    if (m === 'POST' && !seg[2]) {           // Melissa uploads a photo (already approved)
      const type = req.headers.get('content-type') || '';
      if (!/^image\/(jpeg|png|webp)$/.test(type)) return { ok: false, error: 'JPG, PNG or WebP only.' };
      const buf = await req.arrayBuffer();
      if (buf.byteLength > 1800000) return { ok: false, error: 'Photo too large.' };
      const mid = randomId('m_', 12);
      await db.prepare(`INSERT INTO media (id,mime,bytes,size,approved,caption,created_at) VALUES (?,?,?,?,1,?,?)`).bind(mid, type, buf, buf.byteLength, clean(q.get('caption'), 200), n).run();
      return { ok: true, id: mid };
    }
    if (m === 'POST' && seg[2] === 'video') return adminVideo(db, req, n);
    if (m === 'POST' && seg[3] === 'approve') { await db.prepare(`UPDATE media SET approved=? WHERE id=?`).bind((await body(req)).approved ? 1 : 0, seg[2]).run(); return { ok: true }; }
    if (m === 'DELETE') { await db.prepare(`DELETE FROM media WHERE id=?`).bind(seg[2]).run(); return { ok: true }; }
  }

  // ----- listings -----
  if (seg[1] === 'listings') {
    if (m === 'GET' && !seg[2]) {
      const qs = '%' + clean(q.get('q'), 80) + '%', st = q.get('status') || 'any', page = Math.max(0, Number(q.get('page') || 0));
      const rows = await db.prepare(`SELECT * FROM listings WHERE (name LIKE ? OR COALESCE(town,'') LIKE ? OR COALESCE(county,'') LIKE ?)
          AND (?='any' OR status=? OR (?='founding' AND founding=1) OR (?='claimed' AND claimed=1)) ORDER BY updated_at DESC LIMIT 100 OFFSET ?`)
        .bind(qs, qs, qs, st, st, st, st, page * 100).all();
      return { ok: true, items: rows.results };
    }
    if (m === 'POST' && !seg[2]) {
      const b = await body(req);
      if (!clean(b.name)) return { ok: false, error: 'Name is required.' };
      const id = randomId('wo-', 8);
      await db.prepare(`INSERT INTO listings (id,name,category,town,county,source,status,owner_locked,created_at,updated_at) VALUES (?,?,?,?,?,'manual','published',1,?,?)`)
        .bind(id, clean(b.name, 120), clean(b.category, 60) || null, clean(b.town, 80) || null, clean(b.county, 60) || null, n, n).run();
      const sets = [], vals = [];
      for (const k of PRIVATE_EDITABLE_LISTING) if (k in b && !['name', 'category', 'town', 'county'].includes(k)) { sets.push(`${k}=?`); vals.push(listingValue(k, b[k])); }
      if (sets.length) await db.prepare(`UPDATE listings SET ${sets.join(',')} WHERE id=?`).bind(...vals, id).run();
      return { ok: true, id, message: 'Listing added.' };
    }
    const id = seg[2];
    if (m === 'PATCH' && !seg[3]) {
      const b = await body(req), sets = [], vals = [];
      const before = await db.prepare(`SELECT * FROM listings WHERE id=?`).bind(id).first();
      if (!before) return { ok: false, error: 'Listing not found.' };
      // Save as draft: kept aside, nothing changes on the public page until Publish.
      if (b._mode === 'draft') {
        const d = {}; for (const k of PRIVATE_EDITABLE_LISTING) if (k in b) d[k] = listingValue(k, b[k]);
        await db.prepare(`UPDATE listings SET draft=?, updated_at=? WHERE id=?`).bind(JSON.stringify({ at: n, by: who.email, fields: d }), n, id).run();
        return { ok: true, message: 'Saved as a draft. The public page has not changed. Tap Preview to see it, or Publish when ready.', _audit: { changes: { draft: ['', Object.keys(d).join(', ')] }, mode: 'draft' } };
      }
      let src = b;
      if (b._mode === 'publish_draft') {
        let d = null; try { d = JSON.parse(before.draft || 'null'); } catch { d = null; }
        if (!d || !d.fields) return { ok: false, error: 'There is no draft to publish.' };
        src = d.fields;
      }
      const changes = {};
      for (const k of PRIVATE_EDITABLE_LISTING) {
        if (!(k in src)) continue;
        const v = b._mode === 'publish_draft' ? src[k] : listingValue(k, src[k]);
        if (String(before[k] ?? '') === String(v ?? '')) continue;
        sets.push(`${k}=?`); vals.push(v);
        changes[k] = [before[k] ?? null, v ?? null];
      }
      if (b._mode === 'publish_draft') { sets.push('draft=?'); vals.push(null); }
      if (!sets.length) return { ok: false, error: 'Nothing changed.' };
      // Any edit by Melissa or staff locks the listing so the automatic import never overwrites it.
      if (!('owner_locked' in src)) sets.push('owner_locked=1');
      sets.push('updated_at=?'); vals.push(n);
      await db.prepare(`UPDATE listings SET ${sets.join(',')} WHERE id=?`).bind(...vals, id).run();
      if ('gallery' in changes) {
        const g = JSON.parse(changes.gallery[1] || '[]');
        await db.prepare(`UPDATE listings SET image_media_id=? WHERE id=?`).bind(g[0] || null, id).run();
        if (g.length) await db.prepare(`UPDATE media SET approved=1 WHERE id IN (${g.map(() => '?').join(',')})`).bind(...g).run();
      }
      // Keep the owner's account on the same plan as the listing.
      if ('plan' in changes) await db.prepare(`UPDATE accounts SET plan=? WHERE listing_id=? AND status!='deleted'`).bind(changes.plan[1], id).run();
      if ('slug' in changes && !changes.slug[1]) await ensureSlugs(db);
      // Tell the admin what the plan will show, so nothing silently disappears (extra items stay saved and come back on upgrade).
      const after = await db.prepare(`SELECT * FROM listings WHERE id=?`).bind(id).first();
      return { ok: true, message: b._mode === 'publish_draft' ? 'Draft published.' : 'Saved and live.', fit: planFit(after),
        _audit: { changes, reason: clean(b._reason, 300) || null, client_ok: b._client_ok ? 1 : 0, mode: b._mode === 'publish_draft' ? 'published draft' : 'published' } };
    }
    // Preview: a private link (good for 2 hours) showing the page with the unsaved or draft changes.
    if (m === 'POST' && seg[3] === 'preview') {
      const b = await body(req), l = await db.prepare(`SELECT * FROM listings WHERE id=?`).bind(id).first();
      if (!l) return { ok: false, error: 'Listing not found.' };
      let d = {}; if (b._mode === 'draft') { try { d = (JSON.parse(l.draft || 'null') || {}).fields || {}; } catch { d = {}; } }
      else for (const k of PREVIEW_FIELDS) if (k in b) d[k] = listingValue(k, b[k]);
      const data = {}; for (const k of PREVIEW_FIELDS) data[k] = k in d ? d[k] : l[k];
      data.id = l.id; data.claimed = l.claimed; data.founding = l.founding; data.updated_at = n;
      const token = randomId('', 24);
      await db.prepare(`DELETE FROM previews WHERE expires<?`).bind(n).run();
      await db.prepare(`INSERT INTO previews (token,listing_id,data,expires) VALUES (?,?,?,?)`).bind(token, id, JSON.stringify(data), new Date(Date.now() + 2 * 3600e3).toISOString()).run();
      return { ok: true, token, url: 'https://wisconsin-outdoors.com/#preview-' + token, message: 'Preview link made (works for 2 hours, not public).' };
    }
    if (m === 'GET' && seg[2] && !seg[3]) {
      const l = await db.prepare(`SELECT * FROM listings WHERE id=?`).bind(id).first();
      if (!l) return { ok: false, error: 'Listing not found.' };
      const acct = await db.prepare(`SELECT id,number,plan,billing,founding,founding_no FROM accounts WHERE listing_id=? AND status!='deleted' LIMIT 1`).bind(id).first();
      const hist = await db.prepare(`SELECT id,who,action,detail,changes,reason,client_ok,panel,created_at FROM audit_log WHERE listing_id=? ORDER BY id DESC LIMIT 30`).bind(id).all();
      return { ok: true, listing: l, account: acct || null, fit: planFit(l), history: hist.results, templates: TEMPLATES, themes: THEMES, plans: PLANS, sections: SECTIONS };
    }
    if (m === 'POST' && seg[3] === 'founding') return setFounding(db, id, await body(req));
  }

  // ----- events -----
  if (seg[1] === 'events') {
    if (m === 'GET') return { ok: true, items: (await db.prepare(`SELECT * FROM events ORDER BY starts DESC LIMIT 300`).all()).results };
    const b = await body(req);
    const f = {
      title: clean(b.title, 160), starts: clean(b.starts, 16), ends: clean(b.ends, 16) || null, venue: clean(b.venue, 160) || null,
      town: clean(b.town, 80) || null, county: clean(b.county, 60) || null, lat: b.lat === '' || b.lat == null ? null : Number(b.lat),
      lon: b.lon === '' || b.lon == null ? null : Number(b.lon), category: clean(b.category, 60) || null,
      admission: ['free', 'paid', 'unknown'].includes(b.admission) ? b.admission : 'unknown', price_text: clean(b.price_text, 120) || null,
      fees_note: clean(b.fees_note, 300) || null, registration_url: cleanUrl(b.registration_url) || null, source_url: cleanUrl(b.source_url) || null,
      organizer: clean(b.organizer, 160) || null, description: clean(b.description, 1500) || null,
      status: ['published', 'pending', 'cancelled', 'hidden'].includes(b.status) ? b.status : 'pending',
    };
    if (!f.title || !/^\d{4}-\d{2}-\d{2}/.test(f.starts)) return { ok: false, error: 'Title and start date are required.' };
    if (m === 'POST') {
      const id = randomId('ev-', 8);
      await db.prepare(`INSERT INTO events (id,title,starts,ends,venue,town,county,lat,lon,category,admission,price_text,fees_note,registration_url,source_url,organizer,description,status,last_verified,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, ...Object.values(f), n, n, n).run();
      return { ok: true, id };
    }
    if (m === 'PATCH') {
      await db.prepare(`UPDATE events SET title=?,starts=?,ends=?,venue=?,town=?,county=?,lat=?,lon=?,category=?,admission=?,price_text=?,fees_note=?,registration_url=?,source_url=?,organizer=?,description=?,status=?,last_verified=?,updated_at=? WHERE id=?`)
        .bind(...Object.values(f), n, n, seg[2]).run();
      return { ok: true };
    }
  }

  // ----- sponsors -----
  if (seg[1] === 'sponsors') {
    if (m === 'GET') return { ok: true, items: (await db.prepare(`SELECT * FROM sponsors ORDER BY status, name`).all()).results };
    const b = await body(req);
    const f = [clean(b.name, 120), clean(b.tier, 40) || null, clean(b.role_text, 300) || null, cleanUrl(b.website) || null, clean(b.logo_media_id, 20) || null,
               clean(b.starts, 25) || null, clean(b.ends, 25) || null, ['active', 'ended', 'hidden'].includes(b.status) ? b.status : 'active', clean(b.private_notes, 1000) || null];
    if (!f[0]) return { ok: false, error: 'Sponsor name is required.' };
    if (m === 'POST') { const id = randomId('sp-', 8); await db.prepare(`INSERT INTO sponsors (id,name,tier,role_text,website,logo_media_id,starts,ends,status,private_notes,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, ...f, n, n).run(); return { ok: true, id }; }
    if (m === 'PATCH') { await db.prepare(`UPDATE sponsors SET name=?,tier=?,role_text=?,website=?,logo_media_id=?,starts=?,ends=?,status=?,private_notes=?,updated_at=? WHERE id=?`).bind(...f, n, seg[2]).run(); return { ok: true }; }
  }

  // ----- Business of the Week / Month -----
  if (seg[1] === 'bookings') {
    if (m === 'GET') {
      const product = q.get('product') === 'botm' ? 'botm' : 'botw';
      const slots = upcomingSlots(product, product === 'botw' ? 20 : 10, new Date(Date.now() - (product === 'botw' ? 14 : 31) * 86400e3));
      const { results } = await db.prepare(`SELECT * FROM bookings WHERE product=? AND slot_end>? ORDER BY slot_start, id`).bind(product, slots[0].start).all();
      return { ok: true, product, slots, bookings: results.map((r) => ({ ...r, history: JSON.parse(r.history || '[]') })) };
    }
    if (m === 'POST' && !seg[2]) {           // Melissa books a business herself
      const b = await body(req);
      const product = b.product === 'botm' ? 'botm' : 'botw', slot = slotFromKey(product, clean(b.slot_key, 10));
      if (!slot) return { ok: false, error: 'Pick a valid date.' };
      const l = b.listing_id ? await db.prepare(`SELECT id,name,town,website FROM listings WHERE id=?`).bind(clean(b.listing_id, 40)).first() : null;
      const name = clean(b.business, 120) || (l && l.name);
      if (!name) return { ok: false, error: 'Pick a business.' };
      const status = b.status === 'held' ? 'held' : 'confirmed';
      const r = await db.prepare(`INSERT INTO bookings (ref,product,slot_key,slot_start,slot_end,status,business,email,listing_id,headline,blurb,town,link,history,created_at,updated_at)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`).bind(randomId('BK-', 8).toUpperCase(), product, slot.key, slot.start, slot.end, status, name,
        isEmail(b.email) ? b.email : null, l ? l.id : null, clean(b.headline, 120) || null, clean(b.blurb, 600) || null, clean(b.town, 80) || (l && l.town) || null,
        cleanUrl(b.link) || (l && l.website) || null, JSON.stringify([{ at: n, what: 'booked by hand (' + status + ')' }]), n, n).first();
      return { ok: true, id: r.id, message: `${name} booked for ${slot.label}.` };
    }
    const id = Number(seg[2]), action = seg[3];
    const bk = await db.prepare(`SELECT * FROM bookings WHERE id=?`).bind(id).first();
    if (!bk) return { ok: false, error: 'Booking not found.' };
    const b = await body(req);
    const log = (what) => JSON.stringify([...JSON.parse(bk.history || '[]'), { at: n, what }]);
    if (action === 'hold') {
      const s = await getSettings(db);
      const days = Math.min(30, Math.max(1, Number(b.days || s.hold_days || 3)));
      const until = new Date(Math.min(Date.now() + days * 86400e3, Date.parse(bk.slot_start))).toISOString();
      await db.prepare(`UPDATE bookings SET status='held', hold_until=?, history=?, updated_at=? WHERE id=? AND status IN ('requested','expired')`)
        .bind(until, log(`approved and held until ${until} while waiting for payment`), n, id).run();
      return { ok: true };
    }
    if (action === 'confirm') {
      await db.prepare(`UPDATE bookings SET status='confirmed', hold_until=NULL, history=?, updated_at=? WHERE id=? AND status IN ('requested','held','expired')`)
        .bind(log('confirmed (paid)'), n, id).run();
      if (bk.image_media_id) await db.prepare(`UPDATE media SET approved=1 WHERE id=?`).bind(bk.image_media_id).run();
      return { ok: true };
    }
    if (action === 'cancel' || action === 'decline') {
      await db.prepare(`UPDATE bookings SET status=?, history=?, updated_at=? WHERE id=?`).bind(action === 'cancel' ? 'cancelled' : 'declined', log(action + (b.reason ? ': ' + clean(b.reason, 200) : '')), n, id).run();
      return { ok: true };
    }
    if (action === 'move') {
      const slot = slotFromKey(bk.product, clean(b.slot_key, 10));
      if (!slot) return { ok: false, error: 'Pick a valid date.' };
      await db.prepare(`UPDATE bookings SET slot_key=?, slot_start=?, slot_end=?, history=?, updated_at=? WHERE id=?`)
        .bind(slot.key, slot.start, slot.end, log(`moved from ${bk.slot_key} to ${slot.key} (owner approved)`), n, id).run();
      return { ok: true };
    }
    if (action === 'content') {
      await db.prepare(`UPDATE bookings SET business=?, headline=?, blurb=?, town=?, link=?, image_media_id=?, listing_id=?, updated_at=? WHERE id=?`)
        .bind(clean(b.business, 120) || bk.business, clean(b.headline, 120), clean(b.blurb, 600), clean(b.town, 80), cleanUrl(b.link) || null,
              clean(b.image_media_id, 20) || null, clean(b.listing_id, 40) || null, n, id).run();
      return { ok: true };
    }
  }

  // ----- invoices (private ledger) -----
  if (seg[1] === 'invoices') {
    if (m === 'GET' && !seg[2]) return { ok: true, items: (await db.prepare(`SELECT * FROM invoices ORDER BY id DESC LIMIT 300`).all()).results };
    if (m === 'POST' && !seg[2]) {
      const b = await body(req);
      const amount = Math.round(Number(b.amount) * 100), setup = Math.round(Number(b.setup || 0) * 100);
      if (!clean(b.customer) || !clean(b.item) || !(amount >= 0)) return { ok: false, error: 'Customer, item and amount are required.' };
      const number = await nextInvoiceNumber(db);
      const row = await db.prepare(`INSERT INTO invoices (number,customer,email,listing_id,booking_id,item,period_start,period_end,amount_cents,setup_cents,recurring,status,method,due_date,memo,notes,created_at,updated_at,account_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,'draft','venmo',?,?,?,?,?,?) RETURNING id`).bind(
        number, clean(b.customer, 160), isEmail(b.email) ? b.email : null, clean(b.listing_id, 40) || null, b.booking_id ? Number(b.booking_id) : null,
        clean(b.item, 200), clean(b.period_start, 10) || null, clean(b.period_end, 10) || null, amount, setup, b.recurring ? 1 : 0,
        clean(b.due_date, 10) || null, clean(b.memo, 200) || `Wisconsin Outdoors website | ${clean(b.item, 120)} | ${clean(b.period_start, 10)}${b.period_end ? '–' + clean(b.period_end, 10) : ''} | Invoice ${number}`,
        clean(b.notes, 1000) || null, n, n, clean(b.account_id, 20) || null).first();
      if (b.booking_id) await db.prepare(`UPDATE bookings SET invoice_id=? WHERE id=?`).bind(row.id, Number(b.booking_id)).run();
      return { ok: true, id: row.id, number };
    }
    const id = Number(seg[2]);
    if (m === 'PATCH') {
      const b = await body(req);
      const st = ['draft', 'sent', 'paid', 'void', 'refunded'].includes(b.status) ? b.status : null;
      if (!st) return { ok: false, error: 'Unknown status.' };
      if (st === 'paid' && !clean(b.payment_ref)) return { ok: false, error: 'Enter the Venmo transaction ID (or other payment reference) so you can prove it was paid.' };
      const fee = b.fee == null || b.fee === '' ? null : Math.round(Number(b.fee) * 100);
      const inv = await db.prepare(`SELECT * FROM invoices WHERE id=?`).bind(id).first();
      const gross = inv.amount_cents + inv.setup_cents;
      await db.prepare(`UPDATE invoices SET status=?, payment_ref=COALESCE(?,payment_ref), paid_at=CASE WHEN ?='paid' THEN COALESCE(paid_at,?) ELSE paid_at END,
          fee_cents=COALESCE(?,fee_cents), net_cents=CASE WHEN ? IS NOT NULL THEN ?-? ELSE net_cents END, notes=COALESCE(?,notes), updated_at=? WHERE id=?`)
        .bind(st, clean(b.payment_ref, 120) || null, st, n, fee, fee, gross, fee, clean(b.notes, 1000) || null, n, id).run();
      if (st === 'paid' && inv.status !== 'paid') await recordPayment(db, inv, clean(b.payment_ref, 120), fee || 0);
      if (st === 'refunded' && inv.status === 'paid') {
        await db.prepare(`INSERT INTO ledger (day,direction,amount_cents,fee_cents,category,who,account_id,invoice_id,method,ref,note,created_at) VALUES (?, 'out', ?, 0, 'Refund', ?, ?, ?, ?, ?, ?, ?)`)
          .bind(todayCentral(), gross, inv.customer, inv.account_id, inv.id, inv.method, inv.payment_ref, 'Refund of ' + inv.number, n).run();
      }
      return { ok: true };
    }
    if (m === 'GET' && seg[3] === 'text') {
      const inv = await db.prepare(`SELECT * FROM invoices WHERE id=?`).bind(id).first();
      const s = await getSettings(db);
      return { ok: true, subject: `Wisconsin Outdoors invoice ${inv.number}`, to: inv.email || '', text: invoiceText(inv, s) };
    }
  }


  // ----- accounts (businesses, members, nonprofits, creators, podcasts) -----
  if (seg[1] === 'accounts') return accountsApi(db, req, m, seg, q, n);

  // ----- community posts -----
  if (seg[1] === 'posts') {
    if (m === 'GET') {
      const st = q.get('status') || 'pending';
      const { results } = await db.prepare(`SELECT p.*, a.number, a.email, (SELECT COUNT(*) FROM post_comments c WHERE c.post_id=p.id AND c.status='published') AS comments, (SELECT COUNT(*) FROM post_likes l WHERE l.post_id=p.id) AS likes FROM posts p LEFT JOIN accounts a ON a.id=p.account_id WHERE ((?='all' AND p.status!='removed') OR p.status=?) ORDER BY p.created_at DESC LIMIT 200`).bind(st, st).all();
      const ids = [...new Set(results.flatMap((r) => JSON.parse(r.media_ids || '[]')))];
      const kinds = ids.length ? Object.fromEntries((await db.prepare(`SELECT id, kind FROM media WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all()).results.map((x) => [x.id, x.kind || 'image'])) : {};
      return { ok: true, items: results.map((r) => { const m = JSON.parse(r.media_ids || '[]'); return { ...r, media_ids: m, media: m.map((id) => ({ id, kind: kinds[id] || 'image' })) }; }) };
    }
    if (m === 'PATCH') {
      const b = await body(req);
      const st = ['published', 'rejected', 'hidden', 'pending', 'removed'].includes(b.status) ? b.status : null;
      if (!st) return { ok: false, error: 'Unknown status.' };
      const post = await db.prepare(`SELECT * FROM posts WHERE id=?`).bind(seg[2]).first();
      if (!post) return { ok: false, error: 'Post not found.' };
      await db.prepare(`UPDATE posts SET status=?, admin_note=COALESCE(?,admin_note), updated_at=? WHERE id=?`).bind(st, clean(b.admin_note, 500) || null, n, post.id).run();
      const media = JSON.parse(post.media_ids || '[]');
      if (media.length) await db.prepare(`UPDATE media SET approved=? WHERE id IN (${media.map(() => '?').join(',')})`).bind(st === 'published' ? 1 : 0, ...media).run();
      return { ok: true };
    }
  }

  // ----- comments, forums and reports (v21) -----
  if (seg[1] === 'community' && m === 'GET') {
    const [reports, comments, topics, replies] = await Promise.all([
      // v27.1: private-message reports never appear here (no message text); they are in Moderation, behind the "messages" permission.
      db.prepare(`SELECT id,object_type,object_id,account_id,reason,details,status,created_at,resolved_at FROM reports WHERE status='open' AND object_type NOT IN ('message','account') ORDER BY created_at DESC LIMIT 200`).all(),
      db.prepare(`SELECT c.*, a.number, a.email FROM post_comments c LEFT JOIN accounts a ON a.id=c.account_id WHERE c.status NOT IN ('deleted','removed') ORDER BY c.created_at DESC LIMIT 150`).all(),
      db.prepare(`SELECT t.*, a.number, a.email FROM forum_topics t LEFT JOIN accounts a ON a.id=t.account_id WHERE t.status NOT IN ('deleted','removed') ORDER BY t.last_at DESC LIMIT 150`).all(),
      db.prepare(`SELECT r.*, a.number, a.email, t.title AS topic_title FROM forum_replies r LEFT JOIN accounts a ON a.id=r.account_id LEFT JOIN forum_topics t ON t.id=r.topic_id WHERE r.status NOT IN ('deleted','removed') ORDER BY r.created_at DESC LIMIT 150`).all(),
    ]);
    // Show what each report is about.
    const look = { post: 'SELECT author, body, account_id FROM posts WHERE id=?', comment: 'SELECT author, body, account_id FROM post_comments WHERE id=?',
      topic: 'SELECT author, title || ": " || body AS body, account_id FROM forum_topics WHERE id=?', reply: 'SELECT author, body, account_id FROM forum_replies WHERE id=?',
      listing: 'SELECT name AS author, description AS body, NULL AS account_id FROM listings WHERE id=?', event: 'SELECT organizer AS author, title AS body, NULL AS account_id FROM events WHERE id=?' };
    const items = [];
    for (const r of reports.results) {
      const t = look[r.object_type] ? await db.prepare(look[r.object_type]).bind(r.object_id).first() : null;
      items.push({ ...r, target: t || null });
    }
    return { ok: true, reports: items, comments: comments.results, topics: topics.results, replies: replies.results };
  }
  if (seg[1] === 'community' && m === 'PATCH') {
    const kind = seg[2], id = seg[3], b = await body(req);
    const table = { comment: 'post_comments', topic: 'forum_topics', reply: 'forum_replies' }[kind];
    if (!table || !id) return { ok: false, error: 'Unknown item.' };
    const sets = [], vals = [];
    if (['published', 'hidden', 'removed'].includes(b.status)) { sets.push('status=?'); vals.push(b.status); }
    if (kind === 'topic' && 'pinned' in b) { sets.push('pinned=?'); vals.push(b.pinned ? 1 : 0); }
    if (kind === 'topic' && 'locked' in b) { sets.push('locked=?'); vals.push(b.locked ? 1 : 0); }
    if (b.admin_note) { sets.push('admin_note=?'); vals.push(clean(b.admin_note, 500)); }
    if (!sets.length) return { ok: false, error: 'Nothing to change.' };
    await db.prepare(`UPDATE ${table} SET ${sets.join(',')}, updated_at=? WHERE id=?`).bind(...vals, n, id).run();
    if (kind === 'reply') { const r = await db.prepare(`SELECT topic_id FROM forum_replies WHERE id=?`).bind(id).first(); if (r) await db.prepare(`UPDATE forum_topics SET reply_count=(SELECT COUNT(*) FROM forum_replies WHERE topic_id=? AND status='published') WHERE id=?`).bind(r.topic_id, r.topic_id).run(); }
    await db.prepare(`INSERT INTO audit_log (who, action, target, detail, created_at) VALUES (?,?,?,?,?)`).bind(adminEmail, 'community:' + kind, id, JSON.stringify(b).slice(0, 300), n).run();
    return { ok: true };
  }
  if (seg[1] === 'reports' && m === 'PATCH') {
    const b = await body(req);
    await db.prepare(`UPDATE reports SET status=?, resolved_at=? WHERE id=?`).bind(b.status === 'open' ? 'open' : 'closed', n, seg[2]).run();
    // Reviewed: the author's Trusted hold lifts when none of their items has an open report.
    const r = await db.prepare(`SELECT object_type, object_id FROM reports WHERE id=?`).bind(seg[2]).first();
    const own = r && { post: 'posts', comment: 'post_comments', topic: 'forum_topics', reply: 'forum_replies' }[r.object_type];
    if (b.status !== 'open' && own) {
      const row = await db.prepare(`SELECT account_id FROM ${own} WHERE id=?`).bind(r.object_id).first();
      if (row && row.account_id) {
        const a0 = { id: row.account_id };
        const still = await db.prepare(`SELECT COUNT(*) AS n FROM reports rr WHERE rr.status='open' AND ((rr.object_type='post' AND rr.object_id IN (SELECT id FROM posts WHERE account_id=?))
          OR (rr.object_type='comment' AND rr.object_id IN (SELECT id FROM post_comments WHERE account_id=?)) OR (rr.object_type='topic' AND rr.object_id IN (SELECT id FROM forum_topics WHERE account_id=?))
          OR (rr.object_type='reply' AND rr.object_id IN (SELECT id FROM forum_replies WHERE account_id=?)))`).bind(a0.id, a0.id, a0.id, a0.id).first();
        if (!still.n) await db.prepare(`UPDATE accounts SET trust_hold=0 WHERE id=?`).bind(a0.id).run();
      }
    }
    return { ok: true };
  }
  if (seg[1] === 'approvals') return approvalsApi(db, req, m, seg, q, n, who);
  if (seg[1] === 'carousel') return carouselApi(db, req, m, seg, n);
  if (seg[1] === 'content') return contentApi(db, req, m, seg, n, who);

  // ----- money in and out (for taxes) -----
  if (seg[1] === 'ledger') {
    if (m === 'GET' && seg[2] === 'csv') {
      const yr = clean(q.get('year'), 4) || todayCentral().slice(0, 4);
      const { results } = await db.prepare(`SELECT * FROM ledger WHERE day LIKE ? ORDER BY day, id`).bind(yr + '%').all();
      const cell = (v) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
      const rows = [['Date', 'In or out', 'Amount', 'Fee', 'Net', 'Category', 'Who', 'Invoice', 'Method', 'Payment reference', 'Note']]
        .concat(results.map((r) => [r.day, r.direction, (r.amount_cents / 100).toFixed(2), (r.fee_cents / 100).toFixed(2),
          ((r.direction === 'in' ? r.amount_cents - r.fee_cents : -(r.amount_cents + r.fee_cents)) / 100).toFixed(2), r.category, r.who, r.invoice_id || '', r.method, r.ref, r.note]));
      return new Response(rows.map((r) => r.map(cell).join(',')).join('\r\n'), { headers: { ...SEC_HEADERS, 'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="wisconsin-outdoors-money-${yr}.csv"` } });
    }
    if (m === 'GET') {
      const yr = clean(q.get('year'), 4) || todayCentral().slice(0, 4);
      const [rows, months] = await Promise.all([
        db.prepare(`SELECT * FROM ledger WHERE day LIKE ? ORDER BY day DESC, id DESC LIMIT 500`).bind(yr + '%').all(),
        db.prepare(`SELECT substr(day,1,7) AS month, SUM(CASE WHEN direction='in' THEN amount_cents ELSE 0 END) AS income,
            SUM(fee_cents) AS fees, SUM(CASE WHEN direction='out' THEN amount_cents ELSE 0 END) AS expenses FROM ledger WHERE day LIKE ? GROUP BY month ORDER BY month`).bind(yr + '%').all(),
      ]);
      return { ok: true, year: yr, items: rows.results, months: months.results };
    }
    if (m === 'POST') {
      const b = await body(req);
      const amt = Math.round(Number(b.amount) * 100), fee = Math.round(Number(b.fee || 0) * 100);
      if (!(amt > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(b.day || '')) return { ok: false, error: 'Date and amount are required.' };
      await db.prepare(`INSERT INTO ledger (day,direction,amount_cents,fee_cents,category,who,method,ref,note,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
        .bind(b.day, b.direction === 'out' ? 'out' : 'in', amt, fee >= 0 ? fee : 0, clean(b.category, 60) || null, clean(b.who, 120) || null,
              clean(b.method, 40) || null, clean(b.ref, 120) || null, clean(b.note, 500) || null, n).run();
      return { ok: true };
    }
    if (m === 'DELETE') { await db.prepare(`DELETE FROM ledger WHERE id=? AND invoice_id IS NULL`).bind(Number(seg[2])).run(); return { ok: true }; }
  }

  // ----- monthly giveaways -----
  if (seg[1] === 'giveaways') {
    if (m === 'GET') return { ok: true, items: (await db.prepare(`SELECT * FROM giveaways ORDER BY id DESC LIMIT 60`).all()).results };
    const b = await body(req);
    if (m === 'POST' && !seg[2]) {
      if (!clean(b.prize)) return { ok: false, error: 'What is the prize?' };
      const pool = ['businesses', 'paying', 'members', 'everyone', 'nonprofits', 'creators'].includes(b.pool) ? b.pool : 'businesses';
      await db.prepare(`INSERT INTO giveaways (month,pool,prize,details,status,created_at) VALUES (?,?,?,?, 'open', ?)`)
        .bind(clean(b.month, 7) || todayCentral().slice(0, 7), pool, clean(b.prize, 120), clean(b.details, 1000) || null, n).run();
      return { ok: true };
    }
    if (m === 'POST' && seg[3] === 'draw') {
      const g = await db.prepare(`SELECT * FROM giveaways WHERE id=?`).bind(Number(seg[2])).first();
      if (!g || g.status !== 'open') return { ok: false, error: 'This giveaway was already drawn.' };
      const where = { businesses: `type IN ('business','outofstate')`, paying: `billing='paid'`, members: `type='member'`, everyone: `1=1`,
        nonprofits: `type='nonprofit'`, creators: `type IN ('creator','podcast')` }[g.pool];
      const { results } = await db.prepare(`SELECT id, number, name FROM accounts WHERE status='active' AND ${where}`).all();
      if (!results.length) return { ok: false, error: 'Nobody is in this drawing yet.' };
      const pick = results[crypto.getRandomValues(new Uint32Array(1))[0] % results.length];
      await db.prepare(`UPDATE giveaways SET status='drawn', winner_account_id=?, winner_number=?, winner_name=?, entries=?, drawn_at=? WHERE id=?`)
        .bind(pick.id, pick.number, pick.name, results.length, n, g.id).run();
      return { ok: true, winner: pick, entries: results.length };
    }
  }

  // ----- email alerts: test (owner only) -----
  if (p === '/api/notify/test' && m === 'POST') {
    if (who.role === 'staff') return { ok: false, error: 'Only Melissa can do that.' };
    const r = await notifyOwner(env, 'test', 'test alert', 'This is a test alert from your Wisconsin Outdoors admin. If you got this, alerts work.');
    return r.ok ? { ok: true, message: 'Test alert sent. Check your email.' } : { ok: false, error: r.error === 'Email sending is not set up yet.' ? 'Email sending isn\'t set up yet (it needs the free Resend account added in Cloudflare). Alerts will start once it is.' : 'The test alert did not send: ' + r.error };
  }
  // ----- settings -----
  if (seg[1] === 'settings') {
    if (m === 'GET') return { ok: true, settings: await getSettings(db) };
    const b = await body(req);
    for (const k of ['botw_price', 'botm_price', 'venmo_handle', 'hold_days', 'import_paused', 'price_carousel', 'price_sponsor', 'price_fbpost',
                     'price_setup', 'price_design', 'invoice_days_before', 'grace_days', 'terms_version', 'founding_cap',
                     'notify_email', 'notify_listing', 'notify_report', 'notify_event', 'notify_claim', 'notify_import', 'notify_routine', 'notify_registration', 'notify_post', 'notify_ad', 'notify_invoice', 'ga_id',
                     'auto_master', 'auto_events', 'auto_comments', 'auto_replies', 'auto_posts', 'auto_imports']) {
      if (!(k in b)) continue;
      let v = clean(b[k], k === 'notify_email' ? 400 : 60);
      if (k === 'notify_email') { const list = String(v).split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(Boolean); if (list.some((x) => !isEmail(x))) return { ok: false, error: 'One of the alert email addresses doesn\'t look right.' }; v = list.slice(0, 5).join(', '); }
      if (k === 'ga_id') { v = v.toUpperCase().replace(/\s/g, ''); if (v && !/^G-[A-Z0-9]{4,14}$/.test(v)) return { ok: false, error: 'The Google Analytics ID starts with G- (for example G-AB12CD34EF). Copy it from Google Analytics > Admin > Data streams.' }; }
      if (k === 'notify_routine' && !['instant', 'daily', 'weekly'].includes(v)) v = 'instant';
      if (/^auto_/.test(k)) v = v === '1' ? '1' : '0';
      if (k === 'ga_id') { const old = (await getSettings(db)).ga_id || ''; if (v && v !== old) await db.prepare(`INSERT OR REPLACE INTO settings (k,v) VALUES ('ga_since',?)`).bind(centralDay()).run(); }
      await db.prepare(`INSERT OR REPLACE INTO settings (k,v) VALUES (?,?)`).bind(k, v).run();
    }
    return { ok: true };
  }

  // ----- business import -----
  if (seg[1] === 'imports') {
    if (m === 'GET') {
      const runs = await db.prepare(`SELECT * FROM import_runs ORDER BY id DESC LIMIT 30`).all();
      const tot = await db.prepare(`SELECT COUNT(*) AS n FROM listings WHERE source='osm'`).first();
      const next = await db.prepare(`SELECT v FROM settings WHERE k='import_next_county'`).first();
      const st = await getSettings(db), jp = (k) => { try { return JSON.parse(st[k] || '{}') || {}; } catch { return {}; } };
      const lock = st.import_lock || '', running = !!lock && lock > n, cs = jp('import_county_state'), hl = jp('import_endpoints');
      const endpoints = OVERPASS_MIRRORS.map((u) => { const h = hl[new URL(u).hostname] || {}; return { host: new URL(u).hostname, ok: !h.down_until || h.down_until < n, last_ok: h.last_ok || null, last_fail: h.last_fail || null, last_error: h.last_error || null, fails: h.fails || 0, retry_at: h.down_until || null }; });
      const paused = Object.entries(cs).filter(([, v]) => v.retry_at && v.retry_at > n).map(([c, v]) => ({ county: c, fails: v.fails, retry_at: v.retry_at, last_error: v.last_error || null }));
      return { ok: true, runs: runs.results, osmListings: tot.n, nextCounty: COUNTIES[Number(next?.v || 0) % COUNTIES.length], license: LICENSE,
        running, runningCounty: running ? (runs.results.find((r) => !r.finished) || {}).scope || null : null, nextTry: st.import_next_try || null, paused: st.import_paused === '1',
        endpoints, pausedCounties: paused, note: 'OpenStreetMap is a start, not the full statewide list. Official Wisconsin data sets can be added later.' };
    }
    if (m === 'POST' && seg[2] === 'run') { const r = await runCountyImport(db); return r.busy ? { ok: false, error: r.error } : { ok: true, result: r }; }
  }

  // ----- Young Outdoorsmen Wall -----
  if (seg[1] === 'wall') {
    if (m === 'GET') return { ok: true, items: (await db.prepare(`SELECT * FROM wall ORDER BY created_at DESC`).all()).results };
    const b = await body(req);
    if (m === 'POST') { const id = randomId('wall-', 8); await db.prepare(`INSERT INTO wall (id,first_name,age,place,year,story,status,created_at) VALUES (?,?,?,?,?,?, 'published', ?)`).bind(id, clean(b.first_name, 40), clean(b.age, 10) || null, clean(b.place, 80) || null, clean(b.year, 10) || null, clean(b.story, 400) || null, n).run(); return { ok: true, id }; }
    if (m === 'PATCH') { await db.prepare(`UPDATE wall SET status=? WHERE id=?`).bind(b.status === 'hidden' ? 'hidden' : 'published', seg[2]).run(); return { ok: true }; }
  }

  return { ok: false, error: 'Unknown admin action.' };
}

// What a listing's plan shows, against what is saved: "3 of 5 photos", and how many are hidden by the plan.
function planFit(l) {
  const lim = planLimits(PLANS[l.plan] ? l.plan : planKey(l.plan || ''));
  const arr = (t) => { try { const v = JSON.parse(t || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const g = arr(l.gallery).length, v = arr(l.videos).length, p = arr(l.products).length, k = allLinks(l).length, room = galleryRoom(lim, !!l.logo_media_id);
  const over = [];
  if (g > room) over.push(`${g - room} photo${g - room === 1 ? '' : 's'}`);
  if (v > lim.videos) over.push(`${v - lim.videos} video${v - lim.videos === 1 ? '' : 's'}`);
  if (p > lim.products) over.push(`${p - lim.products} product${p - lim.products === 1 ? '' : 's'}`);
  if (k > lim.links) over.push(`${k - lim.links} link${k - lim.links === 1 ? '' : 's'}`);
  return { limits: lim, used: { photos: g, logo: l.logo_media_id ? 1 : 0, videos: v, products: p, links: k, room },
    hidden: over.length ? 'Hidden by the ' + (PLANS[PLANS[l.plan] ? l.plan : planKey(l.plan || '')] || PLANS.free).name + ' plan (still saved, back if the plan goes up): ' + over.join(', ') + '.' : '' };
}

async function setFounding(db, id, b) {
  if (b.founding) {
    const owner = await db.prepare(`SELECT * FROM accounts WHERE listing_id=? AND status!='deleted' ORDER BY created_at LIMIT 1`).bind(id).first();
    if (!foundingEligible(owner)) return { ok: false, error: 'Founding spots are only for Wisconsin businesses, creators and podcasts on a paid plan. Free, complimentary (comped), out-of-state and nonprofit listings never use one of the spots.' };
    // Hard limit of 50 founding partners. Checked and set in one statement so two clicks can't go over.
    const res = await db.prepare(`UPDATE listings SET founding=1, founding_rate=?, founding_since=COALESCE(founding_since,?), owner_locked=1, updated_at=?
        WHERE id=? AND founding=0 AND (SELECT COUNT(*) FROM listings WHERE founding=1) < (SELECT CAST(COALESCE((SELECT v FROM settings WHERE k='founding_cap'),'50') AS INTEGER))`)
      .bind(clean(b.rate, 120) || null, nowIso(), nowIso(), id).run();
    if (!res.meta.changes) return { ok: false, error: 'Could not add: all Founding Partner spots are taken (raise the number in Settings to allow more), or this listing is already a founding partner.' };
    return { ok: true };
  }
  await db.prepare(`UPDATE listings SET founding=0, updated_at=? WHERE id=?`).bind(nowIso(), id).run();
  return { ok: true, note: 'Removed from founding partners. Their original rate and start date are kept in the record.' };
}

// Gives an account a Founding Partner spot: the number asked for if it's open, otherwise the lowest open number.
async function grantFounding(db, a, s, n, want) {
  if (!foundingEligible(a)) return { error: 'Founding spots are only for Wisconsin businesses, creators and podcasts on a paid plan (not free, complimentary, out-of-state or nonprofit).' };
  if (a.founding) return { no: a.founding_no, rate: a.founding_rate_cents || a.price_cents };
  const cap = Number(s.founding_cap || 50);
  const { results: used } = await db.prepare(`SELECT founding_no FROM accounts WHERE ${FOUNDING_WHERE} AND founding_no IS NOT NULL`).all();
  const taken = new Set(used.map((r) => r.founding_no));
  if (taken.size >= cap) return { error: 'All ' + cap + ' Founding Partner spots are taken. Raise the number in Settings to allow more.' };
  let no = want >= 1 && want <= cap && !taken.has(want) ? want : 1;
  while (taken.has(no)) no++;
  if (no > cap) return { error: 'No open Founding Partner number left.' };
  const plan = PLANS[a.plan] || PLANS.free, rate = plan.founder || plan.cents;
  await db.prepare(`UPDATE accounts SET founding=1, founding_no=?, founding_req=NULL, founding_rate_cents=?, price_cents=CASE WHEN billing IN ('comped','never') THEN price_cents ELSE ? END, updated_at=? WHERE id=?`)
    .bind(no, rate, rate, n, a.id).run();
  if (a.listing_id) await db.prepare(`UPDATE listings SET founding=1, founding_rate=?, founding_since=COALESCE(founding_since,?) WHERE id=?`).bind(`${plan.name} $${(rate / 100).toFixed(2)}/mo (founder rate)`, n, a.listing_id).run();
  return { no, rate };
}

async function applySubmission(db, sub, d, b) {
  const n = nowIso();
  // Dec 3 workflow: New → Reviewed (looked at, nothing approved) → Approved → Published (live on the site); or Suspended / Rejected.
  const done = (msg, status = 'approved') => db.prepare(`UPDATE submissions SET status=? WHERE id=?`).bind(status, sub.id).run().then(() => ({ ok: true, message: msg, status }));
  const media = JSON.parse(sub.media_ids || '[]');
  if (b.approvePhotos && media.length) {
    await db.prepare(`UPDATE media SET approved=1 WHERE id IN (${media.map(() => '?').join(',')})`).bind(...media).run();
  }
  switch (sub.kind) {
    case 'event': {
      const id = randomId('ev-', 8);
      await db.prepare(`INSERT INTO events (id,title,starts,ends,venue,category,admission,price_text,description,organizer,status,last_verified,created_at,updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,'published',?,?,?)`).bind(id, d.title, `${d.date}T${d.start || '00:00'}`, d.end ? `${d.date}T${d.end}` : null,
        d.where || null, d.type || null, /free/i.test(d.admission || '') ? 'free' : /ticket|paid|\$/i.test(d.admission || '') ? 'paid' : 'unknown',
        d.ticket_price || null, d.details || null, d.who_s_hosting || null, n, n, n).run();
      if (sub.account_id) await db.prepare(`UPDATE events SET account_id=? WHERE id=?`).bind(sub.account_id, id).run();
      await recordDecision(db, { objectType: 'event', objectId: id, account: sub.account_id, decision: 'approved', rule: 'person', reason: 'Approved in the Inbox', who: b._who || 'admin', panel: 'owner admin' });
      return done('Event published on the calendar.', 'published');
    }
    case 'claim': return approveClaim(db, sub, d, done);
    case 'removal': {
      await db.prepare(`UPDATE listings SET status='removed', owner_locked=1, private_notes=COALESCE(private_notes,'')||?, updated_at=? WHERE id=?`)
        .bind(` [Removed on request ${sub.ref}]`, n, d.listing_id).run();
      return done('Listing removed from the public site.');
    }
    case 'certificate': {
      if (b.addToWall && /yes|true/i.test(d.wall_permission || '')) {
        await db.prepare(`INSERT INTO wall (id,first_name,age,place,story,status,created_at) VALUES (?,?,?,?,?, 'published', ?)`)
          .bind(randomId('wall-', 8), String(d.child_first_name).split(/\s+/)[0], d.age || null, d.town_or_county || null, d.achievement || null, n).run();
        return done('Added to the Young Outdoorsmen Wall (first name only).');
      }
      return done('Marked approved.');
    }
    case 'listing': {
      const l = await db.prepare(`SELECT id, status, review FROM listings WHERE owner_email=? AND name=? ORDER BY created_at DESC LIMIT 1`).bind(d.email || '', d.name || '').first();
      if (l && l.review) { await db.prepare(`UPDATE listings SET status='published', review=NULL, updated_at=? WHERE id=?`).bind(n, l.id).run(); await recordDecision(db, { objectType: 'listing', objectId: l.id, decision: 'approved', rule: 'person', reason: 'Approved in the Inbox', who: b._who || 'admin', panel: 'owner admin' }); return done('Listing approved. It is live in the directory and on the map.', 'published'); }
      return done('Marked reviewed (nothing was approved).', 'reviewed');
    }
    case 'owner_change': {
      const l = await db.prepare(`SELECT * FROM listings WHERE id=?`).bind(d.listing_id).first();
      if (!l) return { ok: false, error: 'That listing no longer exists.' };
      let ch = {}; try { ch = JSON.parse(l.pending_owner || '{}') || {}; } catch {}
      const keys = Object.keys(ch).filter((k) => ['website', 'facebook', 'reviews_url', 'links', 'address', 'map_pin', 'products'].includes(k));
      if (keys.length) await db.prepare(`UPDATE listings SET ${keys.map((k) => k + '=?').join(',')}, pending_owner=NULL, updated_at=? WHERE id=?`).bind(...keys.map((k) => ch[k]), n, l.id).run();
      else await db.prepare(`UPDATE listings SET pending_owner=NULL WHERE id=?`).bind(l.id).run();
      await recordDecision(db, { objectType: 'listing_change', objectId: sub.ref, account: sub.account_id, decision: 'approved', rule: 'person', reason: 'Owner link/address change approved', who: b._who || 'admin', panel: 'owner admin' });
      return done(keys.length ? 'Approved. Their new ' + keys.join(', ').replace('reviews_url', 'reviews link') + ' now show.' : 'Nothing was waiting.', keys.length ? 'published' : 'reviewed');
    }
    case 'fbpost': {
      if (media.length) await db.prepare(`UPDATE media SET approved=1 WHERE id IN (${media.map(() => '?').join(',')})`).bind(...media).run();
      if (/business/i.test(d.who_is_posting || '') && b.invoice) {
        const s = await getSettings(db);
        const cents = parseCents(s.price_fbpost) || 2500;
        const number = await nextInvoiceNumber(db);
        await db.prepare(`INSERT INTO invoices (number,customer,email,item,amount_cents,setup_cents,recurring,status,method,due_date,memo,created_at,updated_at)
            VALUES (?,?,?,?,?,0,0,'draft','venmo',?,?,?,?)`).bind(number, d.business_name || d.name, d.email, 'Business post on the Wisconsin Outdoors Facebook page',
          cents, addDays(todayCentral(), 7), `Wisconsin Outdoors | Facebook post | Invoice ${number}`, n, n).run();
        return done(`Approved. Invoice ${number} made: post it after they pay.`);
      }
      return done('Approved. Photos are saved: post it on the Facebook page, then tap Done.');
    }
    case 'registration': {
      const acct = await db.prepare(`SELECT listing_id FROM accounts WHERE number=?`).bind(d.number || sub.ref).first();
      const l = acct && acct.listing_id ? await db.prepare(`SELECT id, review, status FROM listings WHERE id=?`).bind(acct.listing_id).first() : null;
      if (b.approveListing && l && l.review) {
        await db.prepare(`UPDATE listings SET status='published', review=NULL, updated_at=? WHERE id=?`).bind(n, l.id).run();
        await recordDecision(db, { objectType: 'listing', objectId: l.id, decision: 'approved', rule: 'person', reason: 'New sign-up approved', who: b._who || 'admin', panel: 'owner admin' });
        return done('Approved. Their listing is live.', 'published');
      }
      return done('Marked reviewed (not approved). Approve the listing here, or manage them in Accounts.', 'reviewed');
    }
    default: return done('Marked approved.');
  }
}

// A business owner proved the listing is theirs. Give them an account linked to it.
async function approveClaim(db, sub, d, done) {
  const n = nowIso();
  const l = await db.prepare(`SELECT * FROM listings WHERE id=?`).bind(d.listing_id).first();
  if (!l) return { ok: false, error: 'That listing no longer exists.' };
  const email = String(d.email || '').toLowerCase();
  await db.prepare(`UPDATE listings SET claimed=1, owner_email=?, owner_locked=1, updated_at=? WHERE id=?`).bind(email || null, n, l.id).run();
  // Melissa may already have made an account for this listing (for example a comped partner) with no email or password yet.
  const holder = await db.prepare(`SELECT * FROM accounts WHERE status!='deleted' AND listing_id=? ORDER BY created_at LIMIT 1`).bind(l.id).first();
  if (holder && (!holder.email || holder.email.toLowerCase() === email)) {
    const hist = 'claimed by ' + email;
    if (sub.pw_hash) {
      await db.prepare(`UPDATE accounts SET email=?, pw_hash=?, pw_salt=?, pw_temp=0, history=json_insert(COALESCE(history,'[]'),'$[#]',json_object('at',?,'what',?)), updated_at=? WHERE id=?`)
        .bind(email, sub.pw_hash, sub.pw_salt, n, hist, n, holder.id).run();
      await db.prepare(`UPDATE submissions SET pw_hash=NULL, pw_salt=NULL WHERE id=?`).bind(sub.id).run();
      return done(`Claimed. Their existing account ${holder.number} now has their email, and they log in with the password THEY chose. Nobody else ever saw it.`);
    }
    const temp = tempPassword(), pw = await hashPassword(temp);
    await db.prepare(`UPDATE accounts SET email=?, pw_hash=?, pw_salt=?, pw_temp=1, updated_at=? WHERE id=?`).bind(email, pw.hash, pw.salt, n, holder.id).run();
    await db.prepare(`UPDATE submissions SET status='approved' WHERE id=?`).bind(sub.id).run();
    return { ok: true, message: `Claimed. Account ${holder.number} made ready with a temporary password. Send it to them; they must change it when they log in.`, temp, email, name: l.name, number: holder.number };
  }
  const existing = await db.prepare(`SELECT * FROM accounts WHERE status!='deleted' AND (lower(email)=? OR number=?) ORDER BY created_at LIMIT 1`).bind(email, d.account_number || '').first();
  if (existing) {
    if (!existing.listing_id) await db.prepare(`UPDATE accounts SET listing_id=?, history=json_insert(COALESCE(history,'[]'),'$[#]',json_object('at',?,'what',?)) WHERE id=?`).bind(l.id, n, 'claimed ' + l.name, existing.id).run();
    return done(existing.listing_id && existing.listing_id !== l.id
      ? `Claimed. ${existing.number} already has a different listing, so this one is marked claimed but not linked. Link it in Accounts if needed.`
      : `Claimed and linked to their existing account ${existing.number}. They log in with their own password.`);
  }
  // The plan Melissa set on the listing stays, so their page doesn't change when they claim it.
  const plan = PLANS[l.plan] ? l.plan : 'free', paidPlan = (PLANS[plan].cents || 0) > 0;
  const acct = await createAccount(db, { type: l.out_of_state ? 'outofstate' : 'business', name: l.name, email, phone: l.phone, town: l.town, county: l.county,
    listing_id: l.id, plan, billing: paidPlan ? 'comped' : 'free', price_cents: paidPlan ? 0 : undefined,
    how: 'claimed their listing' + (paidPlan ? ' (kept the plan Melissa set; comped until you start billing)' : '') });
  if (sub.pw_hash) {
    await db.prepare(`UPDATE accounts SET pw_hash=?, pw_salt=?, pw_temp=0 WHERE id=?`).bind(sub.pw_hash, sub.pw_salt, acct.id).run();
    await db.prepare(`UPDATE submissions SET pw_hash=NULL, pw_salt=NULL WHERE id=?`).bind(sub.id).run();
    return done(`Claimed. Account ${acct.number} is ready. They log in with their email and the password THEY chose. Nobody else ever saw it.`);
  }
  // Older claims without a password: make a temporary one Melissa can send.
  const temp = tempPassword(), pw = await hashPassword(temp);
  await db.prepare(`UPDATE accounts SET pw_hash=?, pw_salt=?, pw_temp=1 WHERE id=?`).bind(pw.hash, pw.salt, acct.id).run();
  await db.prepare(`UPDATE submissions SET status='approved' WHERE id=?`).bind(sub.id).run();
  return { ok: true, message: `Claimed. Account ${acct.number} made with a temporary password. Send it to them; they must change it when they log in.`,
    temp, email, name: l.name, number: acct.number };
}

// Melissa uploads a video for a listing (MP4, MOV or WebM, up to 30 MB). Stored in pieces like member videos.
async function adminVideo(db, req, n) {
  const type = (req.headers.get('content-type') || '').split(';')[0];
  if (!/^video\/(mp4|quicktime|webm)$/.test(type)) return { ok: false, error: 'MP4, MOV or WebM only.' };
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.length > 30 * 1024 * 1024) return { ok: false, error: 'Video too large (30 MB max, about 30 seconds of phone video).' };
  const CH = 1800000, id = randomId('m_', 12), parts = Math.ceil(buf.length / CH);
  await db.prepare(`INSERT INTO media (id,mime,bytes,size,approved,caption,created_at,kind,chunks) VALUES (?,?,?,?,1,?,?,'video',?)`).bind(id, type, new Uint8Array(0), buf.length, 'admin upload', n, parts).run();
  const st = [];
  for (let i = 0; i < parts; i++) st.push(db.prepare(`INSERT INTO media_chunks (media_id,n,bytes) VALUES (?,?,?)`).bind(id, i, buf.slice(i * CH, (i + 1) * CH)));
  for (let i = 0; i < st.length; i += 4) await db.batch(st.slice(i, i + 4));
  return { ok: true, id };
}

function money(c) { return '$' + (c / 100).toFixed(2); }

export function invoiceText(inv, s) {
  const total = inv.amount_cents + inv.setup_cents;
  return [
    `Hi ${inv.customer},`,
    ``,
    `Thank you for supporting Wisconsin Outdoors. Here is your invoice.`,
    ``,
    `Invoice: ${inv.number}`,
    `For: ${inv.item}`,
    inv.period_start ? `Dates: ${inv.period_start}${inv.period_end ? ' to ' + inv.period_end : ''}` : null,
    inv.setup_cents ? `Setup: ${money(inv.setup_cents)}` : null,
    `${inv.recurring ? 'Monthly amount' : 'Amount'}: ${money(inv.amount_cents)}`,
    `Total due now: ${money(total)}`,
    inv.due_date ? `Please pay by: ${inv.due_date}` : null,
    ``,
    `How to pay with Venmo:`,
    `1. Send ${money(total)} to ${s.venmo_handle || '@MelissaPopp88'}. Check the name and amount before you send.`,
    `2. If Venmo shows a "purchase" option for this payment, choose it. Please do not send it as friends and family.`,
    `3. In the note, write: ${inv.memo}`,
    ``,
    `Your ad or upgrade goes live after we confirm the payment. Nothing is charged automatically.${inv.recurring ? ' We will email you a new invoice each month you keep the service.' : ''}`,
    `Questions? Just reply to this email.`,
    ``,
    `Wisconsin Outdoors`,
    `wisconsinoutdoors88@gmail.com`,
  ].filter((x) => x !== null).join('\n');
}


// =================== added Nov 2026: accounts, billing, money ===================
function addDays(ymd, n) { const t = new Date(ymd + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); }

async function nextInvoiceNumber(db) {
  const yr = todayCentral().slice(0, 4);
  const row = await db.prepare(`INSERT INTO counters (k,n) VALUES (?, COALESCE((SELECT MAX(CAST(substr(number,9) AS INTEGER)) FROM invoices WHERE number LIKE ?),0)+1)
      ON CONFLICT(k) DO UPDATE SET n=n+1 RETURNING n`).bind('INV' + yr, `WO-${yr}-%`).first();
  return `WO-${yr}-${String(row.n).padStart(4, '0')}`;
}

const logLine = (old, what) => JSON.stringify([...JSON.parse(old || '[]'), { at: nowIso(), what }].slice(-200));

// Money came in for an invoice: write it in the tax ledger and move the account's "paid through" date.
async function recordPayment(db, inv, ref, feeCents) {
  const gross = inv.amount_cents + inv.setup_cents, day = todayCentral(), n = nowIso();
  await db.prepare(`INSERT INTO ledger (day,direction,amount_cents,fee_cents,category,who,account_id,invoice_id,method,ref,note,created_at) VALUES (?, 'in', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(day, gross, feeCents || 0, inv.recurring ? 'Monthly plan' : 'Ad / service', inv.customer, inv.account_id, inv.id, inv.method || 'venmo', ref || null, inv.number + ' · ' + inv.item, n).run();
  if (inv.account_id) {
    const a = await db.prepare(`SELECT * FROM accounts WHERE id=?`).bind(inv.account_id).first();
    if (a) {
      const thru = inv.period_end || addMonth(a.paid_thru && a.paid_thru > day ? a.paid_thru : day);
      await db.prepare(`UPDATE accounts SET paid_thru=CASE WHEN paid_thru IS NULL OR paid_thru<? THEN ? ELSE paid_thru END,
          status=CASE WHEN status='disabled' THEN 'active' ELSE status END, history=?, updated_at=? WHERE id=?`)
        .bind(thru, thru, logLine(a.history, `paid ${inv.number} (${(gross / 100).toFixed(2)})`), n, a.id).run();
    }
  }
}

// Every day: make next month's invoice for every paying account, a few days before it is due.
// One invoice per account per billing period (the database refuses a second one).
export async function monthlyInvoices(db, s, todayOverride) {
  const today = todayOverride || todayCentral(), ahead = addDays(today, Number(s.invoice_days_before || 7));
  if (today < BILLING_STARTS) return 0;   // December 2026 is the testing month: no subscription invoices are issued before Jan 1, 2027
  const { results } = await db.prepare(`SELECT * FROM accounts WHERE billing='paid' AND status IN ('active','disabled') AND price_cents>0
      AND next_bill_date IS NOT NULL AND next_bill_date<=?`).bind(ahead).all();
  let made = 0;
  for (const a of results) {
    const start = a.next_bill_date < BILLING_STARTS ? BILLING_STARTS : a.next_bill_date, end = addDays(addMonth(start), -1);
    const plan = PLANS[a.plan] || PLANS.free;
    // Out-of-state: an old $10/$30 number is never billed; the regular price applies.
    if (OOS_OLD_INTRO[a.plan] && a.price_cents === OOS_OLD_INTRO[a.plan]) {
      a.price_cents = planPrice(a.plan, start);
      await db.prepare(`UPDATE accounts SET price_cents=?, history=json_insert(COALESCE(history,'[]'),'$[#]',json_object('at',?,'what',?)) WHERE id=?`).bind(a.price_cents, nowIso(), 'regular out-of-state price applied: $' + (a.price_cents / 100).toFixed(2) + '/month', a.id).run();
    }
    const number = await nextInvoiceNumber(db);
    try {
      await db.prepare(`INSERT INTO invoices (number,customer,email,listing_id,item,period_start,period_end,amount_cents,setup_cents,recurring,status,method,due_date,memo,created_at,updated_at,account_id)
          VALUES (?,?,?,?,?,?,?,?,0,1,'sent','venmo',?,?,?,?,?)`).bind(number, a.name, a.email, a.listing_id, `${plan.name} (${a.number})${a.founding ? ' · Founding Partner rate' : ''}`,
        start, end, a.price_cents, start, `Wisconsin Outdoors | ${a.number} | ${plan.name} | ${start} to ${end} | Invoice ${number}`, nowIso(), nowIso(), a.id).run();
      made++;
    } catch (e) { if (!/UNIQUE/.test(String(e))) throw e; }
    await db.prepare(`UPDATE accounts SET next_bill_date=?, updated_at=? WHERE id=?`).bind(addMonth(start), nowIso(), a.id).run();
  }
  // Accounts with an invoice more than the grace days late show as past due.
  if (made) await notifyOwner({ DB: db, ...(globalThis.__woEnv || {}) }, 'invoice', made + ' monthly invoice(s) made', made + ' monthly invoice(s) were made today. Open Invoices to send them.');
  return made;
}

const ACCT_EDIT = ['name', 'email', 'phone', 'town', 'county', 'plan', 'billing', 'price', 'featured', 'notes', 'next_bill_date', 'paid_thru', 'type'];

async function accountsApi(db, req, m, seg, q, n) {
  const s = await getSettings(db);
  const late = addDays(todayCentral(), -Number(s.grace_days || 7));
  if (m === 'GET' && !seg[2]) {
    const type = q.get('type') || 'all', st = q.get('status') || 'any', qs = '%' + clean(q.get('q'), 80).toLowerCase() + '%';
    const { results } = await db.prepare(`SELECT a.*, l.status AS listing_status,
        (SELECT COUNT(*) FROM invoices i WHERE i.account_id=a.id AND i.status IN ('draft','sent')) AS open_invoices,
        (SELECT COALESCE(SUM(i.amount_cents+i.setup_cents),0) FROM invoices i WHERE i.account_id=a.id AND i.status IN ('draft','sent')) AS owed_cents,
        (SELECT COUNT(*) FROM invoices i WHERE i.account_id=a.id AND i.status='sent' AND i.due_date<?) AS late_invoices
        FROM accounts a LEFT JOIN listings l ON l.id=a.listing_id
        WHERE a.status!='deleted' AND (?='all' OR a.type=?) AND (?='any' OR a.status=? OR (?='pastdue' AND (SELECT COUNT(*) FROM invoices i WHERE i.account_id=a.id AND i.status='sent' AND i.due_date<?)>0)
          OR (?='comped' AND a.billing='comped') OR (?='founding' AND a.founding=1) OR (?='reserved' AND a.billing='reserved'))
          AND (lower(a.name) LIKE ? OR lower(COALESCE(a.email,'')) LIKE ? OR lower(a.number) LIKE ?)
        ORDER BY a.number LIMIT 300`).bind(late, type, type, st, st, st, late, st, st, st, qs, qs, qs).all();
    const counts = await db.prepare(`SELECT type, COUNT(*) AS n FROM accounts WHERE status!='deleted' GROUP BY type`).all();
    const fnd = await db.prepare(`SELECT COUNT(*) AS n FROM accounts WHERE founding=1 AND status!='deleted'`).first();
    return { ok: true, items: results.map(({ pw_hash, pw_salt, ...r }) => ({ ...r, has_password: !!pw_hash, history: JSON.parse(r.history || '[]') })),
             counts: counts.results, plans: PLANS, types: ACCOUNT_TYPES, founding: { taken: fnd.n, cap: Number(s.founding_cap || 50) } };
  }
  if (m === 'POST' && !seg[2]) {           // Melissa adds an account by hand (for example a comped business)
    const b = await body(req);
    if (!clean(b.name)) return { ok: false, error: 'Name is required.' };
    const type = ACCOUNT_TYPES[b.type] ? b.type : 'business';
    let listingId = clean(b.listing_id, 40) || null;
    if (!listingId && (type === 'business' || type === 'outofstate' || type === 'nonprofit') && b.make_listing) {
      listingId = randomId('wo-', 8);
      await db.prepare(`INSERT INTO listings (id,name,town,county,source,status,claimed,plan,out_of_state,owner_email,owner_locked,created_at,updated_at) VALUES (?,?,?,?,'manual','published',0,?,?,?,1,?,?)`)
        .bind(listingId, clean(b.name, 120), clean(b.town, 80) || null, clean(b.county, 60) || null, PLANS[b.plan] ? b.plan : 'free', type === 'outofstate' ? 1 : 0, isEmail(b.email) ? b.email : null, n, n).run();
    }
    const plan = PLANS[b.plan] ? b.plan : 'free';
    const out = await createAccount(db, { type, name: b.name, email: b.email, phone: b.phone, town: b.town, county: b.county, listing_id: listingId, plan,
      billing: ['free', 'paid', 'comped', 'never', 'reserved'].includes(b.billing) ? b.billing : undefined,
      price_cents: b.price === '' || b.price == null ? undefined : Math.round(Number(b.price) * 100), notes: b.notes, how: 'added by Melissa' });
    if (isEmail(b.email)) {
      const temp = tempPassword(), pw = await hashPassword(temp);
      await db.prepare(`UPDATE accounts SET pw_hash=?, pw_salt=?, pw_temp=1 WHERE id=?`).bind(pw.hash, pw.salt, out.id).run();
      return { ok: true, ...out, temp, email: b.email, name: clean(b.name, 160), message: 'Account added with a temporary password. Send it to them; they must change it when they log in.' };
    }
    return { ok: true, ...out };
  }
  const id = seg[2];
  const a = await db.prepare(`SELECT * FROM accounts WHERE id=?`).bind(id).first();
  if (!a) return { ok: false, error: 'Account not found.' };
  const b = await body(req);
  const save = async (sets, vals, what) => {
    await db.prepare(`UPDATE accounts SET ${sets.concat(['history=?', 'updated_at=?']).join(',')} WHERE id=?`).bind(...vals, logLine(a.history, what), n, a.id).run();
  };
  const setListing = (status) => a.listing_id ? db.prepare(`UPDATE listings SET status=?, review=CASE WHEN ?='published' THEN NULL ELSE review END, owner_locked=1, updated_at=? WHERE id=?`).bind(status, status, n, a.listing_id).run() : null;
  const endSessions = () => db.prepare(`DELETE FROM sessions WHERE account_id=?`).bind(a.id).run();

  if (m === 'GET' && seg[3] === 'invoices') {
    return { ok: true, items: (await db.prepare(`SELECT * FROM invoices WHERE account_id=? ORDER BY id DESC`).bind(a.id).all()).results };
  }
  if (m === 'PATCH') {
    const sets = [], vals = [];
    for (const k of ACCT_EDIT) {
      if (!(k in b)) continue;
      let col = k, v = b[k];
      if (k === 'price') { col = 'price_cents'; v = Math.max(0, Math.round(Number(v || 0) * 100)); }
      else if (k === 'featured') v = v ? 1 : 0;
      else if (k === 'plan') v = PLANS[v] ? v : a.plan;
      else if (k === 'type') v = ACCOUNT_TYPES[v] ? v : a.type;
      else if (k === 'billing') v = ['free', 'paid', 'comped', 'never', 'reserved'].includes(v) ? v : a.billing;
      else if (k === 'email') v = isEmail(v) ? String(v).toLowerCase() : null;
      else if (k === 'next_bill_date' || k === 'paid_thru') v = /^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null;
      else v = clean(v, k === 'notes' ? 3000 : 200) || null;
      sets.push(`${col}=?`); vals.push(v);
    }
    if ('plan' in b && !('price' in b)) { sets.push('price_cents=?'); vals.push(a.founding && PLANS[b.plan]?.founder ? PLANS[b.plan].founder : PLANS[b.plan]?.cents || 0); }
    if (!sets.length) return { ok: false, error: 'Nothing to change.' };
    await save(sets, vals, 'edited by Melissa');
    if ('plan' in b && a.listing_id) await db.prepare(`UPDATE listings SET plan=? WHERE id=?`).bind(PLANS[b.plan] ? b.plan : a.plan, a.listing_id).run();
    return { ok: true };
  }
  if (m !== 'POST') return { ok: false, error: 'Unknown action.' };
  const act = seg[3];
  switch (act) {
    case 'approve': await save(['status=?'], ['active'], 'approved'); await setListing('published'); return { ok: true, message: 'Approved. Their listing is live.' };
    case 'suspend': await save(['status=?'], ['suspended'], 'suspended' + (b.reason ? ': ' + clean(b.reason, 200) : '')); await setListing('hidden'); await endSessions(); return { ok: true, message: 'Suspended. Listing hidden; they can\'t post or edit.' };
    case 'disable': await save(['status=?'], ['disabled'], 'disabled until paid'); await setListing('hidden'); return { ok: true, message: 'Disabled until paid. It turns back on when you mark a payment.' };
    case 'reactivate': await save(['status=?'], ['active'], 'reactivated'); await setListing('published'); return { ok: true, message: 'Active again.' };
    case 'ban': {
      await save(['status=?'], ['banned'], 'banned' + (b.reason ? ': ' + clean(b.reason, 200) : ''));
      await setListing('removed'); await endSessions();
      await db.prepare(`UPDATE posts SET status='hidden', admin_note=COALESCE(admin_note,'member banned'), updated_at=? WHERE account_id=? AND status='published'`).bind(n, a.id).run();
      for (const t of ['post_comments', 'forum_topics', 'forum_replies'])
        await db.prepare(`UPDATE ${t} SET status='hidden', admin_note=COALESCE(admin_note,'member banned'), updated_at=? WHERE account_id=? AND status='published'`).bind(n, a.id).run();
      if (a.email) await db.prepare(`INSERT OR REPLACE INTO blocklist (email,reason,created_at) VALUES (?,?,?)`).bind(a.email.toLowerCase(), clean(b.reason, 200) || a.number, n).run();
      return { ok: true, message: 'Banned. Listing removed and their email can\'t sign up or send forms.' };
    }
    case 'unban': {
      await save(['status=?'], ['active'], 'unbanned');
      if (a.email) await db.prepare(`DELETE FROM blocklist WHERE email=?`).bind(a.email.toLowerCase()).run();
      return { ok: true, message: 'Unbanned. Put their listing back up yourself if you want it live.' };
    }
    case 'comp': await save(['billing=?', 'price_cents=?'], ['comped', 0], 'comped (free)'); return { ok: true, message: 'Comped. Nobody else can see this.' };
    case 'uncomp': {
      const plan = PLANS[a.plan] || PLANS.free, price = a.founding && plan.founder ? plan.founder : plan.cents;
      await save(['billing=?', 'price_cents=?'], [price > 0 ? 'reserved' : 'free', price], 'comp ended');
      return { ok: true, message: price > 0 ? 'No longer comped. Tap "Start billing" when they should start paying.' : 'No longer comped.' };
    }
    case 'never': await save(['billing=?', 'price_cents=?'], ['never', 0], 'set to never charge'); return { ok: true };
    case 'start_billing': {
      // A requested Founding spot is taken now, when billing starts (if it's still open; otherwise the lowest open number).
      let fmsg = '';
      if (a.founding_req && !a.founding) { const g = await grantFounding(db, a, s, n, a.founding_req); if (g.no) { a.price_cents = g.rate; a.founding = 1; fmsg = ` Founding spot #${g.no} is now theirs.`; } else if (g.error) fmsg = ' ' + g.error; }
      // December 2026 is the public testing month: the first invoice is never before January 1, 2027.
      let first = /^\d{4}-\d{2}-\d{2}$/.test(b.first || '') ? b.first : todayCentral();
      if (first < BILLING_STARTS) first = BILLING_STARTS;
      const plan = PLANS[a.plan] || PLANS.free;
      // Out-of-state: the regular price (an old $10/$30 number from the Dec 2 build is never used).
      const custom = a.price_cents && !(OOS_OLD_INTRO[a.plan] && a.price_cents === OOS_OLD_INTRO[a.plan]);
      const price = custom ? a.price_cents : (a.founding && plan.founder ? plan.founder : planPrice(a.plan, first));
      if (!price) return { ok: false, error: 'This plan is free. Change the plan or price first.' };
      await save(['billing=?', 'price_cents=?', 'next_bill_date=?'], ['paid', price, first], `billing started (${(price / 100).toFixed(2)}/month from ${first})`);
      const madeNow = await monthlyInvoices(db, s);
      return { ok: true, message: (madeNow ? 'Billing started. The first invoice is in Invoices and Money.' : `Billing is set to start ${first}. No invoice is made before ${BILLING_STARTS}; the first one is made automatically then.`) + fmsg };
    }
    case 'cancel': {
      await save(['billing=?', 'next_bill_date=?', 'status=?'], [a.price_cents ? 'free' : a.billing, null, 'cancelled'], 'cancelled their paid plan' + (a.founding ? ' (founding rate ends)' : ''));
      if (a.founding) {
        await db.prepare(`UPDATE accounts SET founding=0 WHERE id=?`).bind(a.id).run();
        if (a.listing_id) await db.prepare(`UPDATE listings SET founding=0 WHERE id=?`).bind(a.listing_id).run();
      }
      return { ok: true, message: 'Cancelled.' + (a.founding ? ' Their founding rate ended and their spot opened up.' : '') };
    }
    case 'mark_paid': {
      const ref = clean(b.payment_ref, 120);
      if (!ref) return { ok: false, error: 'Enter the Venmo transaction ID (or other payment reference).' };
      const fee = Math.round(Number(b.fee || 0) * 100) || 0;
      if (a.founding_req && !a.founding) { const g = await grantFounding(db, a, s, n, a.founding_req); if (g.no) { a.price_cents = g.rate; a.founding = 1; } }
      let inv = await db.prepare(`SELECT * FROM invoices WHERE account_id=? AND status IN ('draft','sent') ORDER BY id LIMIT 1`).bind(a.id).first();
      if (!inv) {
        const amount = b.amount ? Math.round(Number(b.amount) * 100) : a.price_cents;
        if (!(amount > 0)) return { ok: false, error: 'How much did they pay?' };
        const start = a.paid_thru && a.paid_thru >= todayCentral() ? addDays(a.paid_thru, 1) : todayCentral(), end = addDays(addMonth(start), -1);
        const number = await nextInvoiceNumber(db);
        const row = await db.prepare(`INSERT INTO invoices (number,customer,email,listing_id,item,period_start,period_end,amount_cents,setup_cents,recurring,status,method,memo,created_at,updated_at,account_id)
            VALUES (?,?,?,?,?,?,?,?,0,?, 'sent','venmo',?,?,?,?) RETURNING id`).bind(number, a.name, a.email, a.listing_id, `${(PLANS[a.plan] || PLANS.free).name} (${a.number})`,
          start, end, amount, a.billing === 'paid' ? 1 : 0, `Wisconsin Outdoors | ${a.number} | Invoice ${number}`, n, n, a.id).first();
        inv = await db.prepare(`SELECT * FROM invoices WHERE id=?`).bind(row.id).first();
      }
      const gross = inv.amount_cents + inv.setup_cents;
      await db.prepare(`UPDATE invoices SET status='paid', payment_ref=?, paid_at=?, fee_cents=?, net_cents=?, updated_at=? WHERE id=?`).bind(ref, n, fee, gross - fee, n, inv.id).run();
      await recordPayment(db, inv, ref, fee);
      return { ok: true, message: `Marked paid: ${inv.number}.` };
    }
    case 'invoice': {
      const amount = b.amount ? Math.round(Number(b.amount) * 100) : a.price_cents;
      if (!(amount > 0)) return { ok: false, error: 'Enter an amount.' };
      const number = await nextInvoiceNumber(db);
      await db.prepare(`INSERT INTO invoices (number,customer,email,listing_id,item,amount_cents,setup_cents,recurring,status,method,due_date,memo,created_at,updated_at,account_id)
          VALUES (?,?,?,?,?,?,0,0,'draft','venmo',?,?,?,?,?)`).bind(number, a.name, a.email, a.listing_id, clean(b.item, 200) || (PLANS[a.plan] || PLANS.free).name,
        amount, clean(b.due_date, 10) || addDays(todayCentral(), 7), `Wisconsin Outdoors | ${a.number} | Invoice ${number}`, n, n, a.id).run();
      return { ok: true, message: `Invoice ${number} made. Open Invoices to copy the email text.`, number };
    }
    case 'reset_password': {
      // v27.1 (20.A.7): the admin sends the same emailed reset link members use. No temporary password is made or shown.
      if (!a.email) return { ok: false, error: 'This account has no email address, so a reset link cannot be sent. Add their email first.' };
      const E = { ...(globalThis.__woEnv || {}), DB: db };
      const r = await sendResetLink(E, a, E.SITE_URL || 'https://wisconsin-outdoors.com', 'admin');
      await db.prepare(`UPDATE accounts SET history=?, updated_at=? WHERE id=?`).bind(logLine(a.history, 'password reset link emailed by the admin'), n, a.id).run();
      return r && r.ok ? { ok: true, email: a.email, message: 'A reset link was emailed to ' + a.email + '. It works once, for 1 hour. You never see their password.' }
        : { ok: false, error: 'The reset email could not be sent: ' + ((r && r.error) || 'email is not set up yet') + '. Nothing was changed.' };
    }
    case 'takedown': await setListing('hidden'); await save([], [], 'listing taken down'); return { ok: true, message: 'Listing taken down.' };
    case 'putback': await setListing('published'); await save([], [], 'listing put back up'); return { ok: true, message: 'Listing is live again.' };
    // v26: email confirmed by Melissa (for example while confirmation emails are not set up), and lifting a report hold.
    case 'verify_email': await save(['email_verified=?', 'email_verified_at=?'], [1, n], 'email marked as confirmed by the admin'); return { ok: true, message: 'Email marked as confirmed.' };
    case 'clear_hold': await save(['trust_hold=?'], [0], 'report hold lifted'); return { ok: true, message: 'Hold lifted. They can become Trusted again.' };
    case 'trust': { const t = await trustLevel(db, a); return { ok: true, trust: t, email_verified: !!a.email_verified, hold: !!a.trust_hold }; }
    case 'founding': {
      if (b.on) {
        // Melissa grants a spot on purpose (for example a complimentary one). Recorded in the activity log.
        const g = await grantFounding(db, a, s, n, Math.floor(Number(b.no)) || a.founding_req || null);
        if (g.error) return { ok: false, error: g.error };
        await save([], [], `made Founding Partner #${g.no} (rate ${(g.rate / 100).toFixed(2)}/month)`);
        return { ok: true, message: `Founding Partner #${g.no} added.` };
      }
      // Release or revoke: the spot goes back to the open count.
      await save(['founding=?', 'founding_no=?', 'founding_req=?'], [0, null, null], 'removed from Founding Partners (spot ' + (a.founding_no || '?') + ' released)');
      if (a.listing_id) await db.prepare(`UPDATE listings SET founding=0 WHERE id=?`).bind(a.listing_id).run();
      return { ok: true, message: 'Removed from Founding Partners.' };
    }
    case 'delete': {
      if (b.confirm !== 'DELETE') return { ok: false, error: 'Type DELETE to confirm.' };
      await save(['status=?', 'founding=?'], ['deleted', 0], 'deleted'); await setListing('removed'); await endSessions();
      return { ok: true, message: 'Deleted. Their invoices and money records are kept for taxes.' };
    }
  }
  return { ok: false, error: 'Unknown action.' };
}


// ===================== v26: approval queue, undo, and the homepage carousel =====================
const Q_TABLES = { post: 'posts', comment: 'post_comments', topic: 'forum_topics', reply: 'forum_replies', event: 'events', listing: 'listings' };
async function approvalsApi(db, req, m, seg, q, n, who) {
  const s = await getSettings(db);
  if (m === 'GET') {
    const [posts, comments, topics, replies, listings, subs, recent] = await Promise.all([
      db.prepare(`SELECT p.id, p.author, p.body, p.media_ids, p.created_at, p.mod_reason, a.number FROM posts p LEFT JOIN accounts a ON a.id=p.account_id WHERE p.status='pending' ORDER BY p.created_at LIMIT 200`).all(),
      db.prepare(`SELECT c.id, c.post_id, c.author, c.body, c.created_at, c.mod_reason, a.number FROM post_comments c LEFT JOIN accounts a ON a.id=c.account_id WHERE c.status='pending' ORDER BY c.created_at LIMIT 200`).all(),
      db.prepare(`SELECT t.id, t.board, t.author, t.title, t.body, t.created_at, t.mod_reason, a.number FROM forum_topics t LEFT JOIN accounts a ON a.id=t.account_id WHERE t.status='pending' ORDER BY t.created_at LIMIT 200`).all(),
      db.prepare(`SELECT r.id, r.topic_id, r.author, r.body, r.created_at, r.mod_reason, a.number, t.title AS topic_title FROM forum_replies r LEFT JOIN accounts a ON a.id=r.account_id LEFT JOIN forum_topics t ON t.id=r.topic_id WHERE r.status='pending' ORDER BY r.created_at LIMIT 200`).all(),
      db.prepare(`SELECT id, name, category, town, county, plan, review, created_at FROM listings WHERE review IS NOT NULL AND status='hidden' ORDER BY created_at LIMIT 200`).all(),
      db.prepare(`SELECT id, ref, kind, data, created_at, mod_reason FROM submissions WHERE status='new' AND kind IN ('event','owner_change','claim') ORDER BY id LIMIT 200`).all(),
      db.prepare(`SELECT * FROM moderation ORDER BY id DESC LIMIT 200`).all(),
    ]);
    const items = [];
    const add = (type, r, title, text, extra = {}) => items.push({ type, id: r.id, title, text: String(text || '').slice(0, 600), author: r.author || null, number: r.number || null, at: r.created_at, reason: r.mod_reason || null, ...extra });
    posts.results.forEach((r) => add('post', r, 'Community post', r.body, { media: JSON.parse(r.media_ids || '[]').length }));
    comments.results.forEach((r) => add('comment', r, 'Comment', r.body));
    topics.results.forEach((r) => add('topic', r, 'Forum topic: ' + r.title, r.body));
    replies.results.forEach((r) => add('reply', r, 'Reply in "' + (r.topic_title || '') + '"', r.body));
    listings.results.forEach((r) => add('listing', r, 'New listing: ' + r.name, [r.category, r.town, r.county, (PLANS[r.plan] || {}).name].filter(Boolean).join(' · '), { reason: r.review === 'signup' ? 'Needs review: first listing from a new account.' : r.review === 'import' ? 'Imported from OpenStreetMap: check the name, town and category, then approve.' : 'Needs review: listing sent from the website.', review: r.review }));
    subs.results.forEach((r) => { const d = JSON.parse(r.data || '{}'); add('submission', { ...r, id: String(r.id) }, r.kind === 'event' ? 'Event: ' + (d.title || '') : r.kind === 'claim' ? 'Ownership claim: ' + (d.listing_name || d.listing_id) : 'Owner change: ' + (d.listing_name || ''),
      r.kind === 'owner_change' ? JSON.stringify(d.changes || {}) : r.kind === 'event' ? [d.date, d.where, d.admission, d.details].filter(Boolean).join(' · ') : (d.proof || ''), { kind: r.kind, reason: r.mod_reason || (r.kind === 'claim' ? 'Ownership claims are always reviewed by a person.' : null) }); });
    // One-page work queue (Dec 3): how many of each thing are waiting, with where to handle it.
    const cnt = async (sql, ...v) => { try { return (await db.prepare(sql).bind(...v).first()).n || 0; } catch { return 0; } };
    const since = new Date(Date.now() - 7 * 864e5).toISOString();
    const queues = {
      registrations: await cnt(`SELECT COUNT(*) AS n FROM submissions WHERE kind='registration' AND status='new'`),
      claims: await cnt(`SELECT COUNT(*) AS n FROM submissions WHERE kind='claim' AND status='new'`),
      events: await cnt(`SELECT COUNT(*) AS n FROM submissions WHERE kind='event' AND status='new'`),
      posts: posts.results.length + comments.results.length + topics.results.length + replies.results.length,
      reports: await cnt(`SELECT COUNT(*) AS n FROM reports WHERE status='open'`),
      invoices: who.role === 'staff' ? null : await cnt(`SELECT COUNT(*) AS n FROM invoices WHERE status IN ('draft','sent')`),
      failedImports: await cnt(`SELECT COUNT(*) AS n FROM import_runs WHERE status='failed' AND started>?`, since),
      failedEmails: await cnt(`SELECT COUNT(*) AS n FROM sent_emails WHERE ok=0 AND created_at>?`, since),
    };
    return { ok: true, queues, items, recent: recent.results, toggles: { auto_master: s.auto_master, auto_events: s.auto_events, auto_comments: s.auto_comments, auto_replies: s.auto_replies, auto_posts: s.auto_posts, auto_imports: s.auto_imports } };
  }
  if (m !== 'PATCH') return { ok: false, error: 'Unknown request.' };
  const type = seg[2], id = decodeURIComponent(seg[3] || ''), b = await body(req), act = b.action;
  if (type === 'moderation' && act === 'undo') {
    // Undo an automatic approval: the item is taken down (not deleted) and the undo is recorded.
    const row = await db.prepare(`SELECT * FROM moderation WHERE id=?`).bind(Number(id)).first();
    if (!row || row.decision !== 'auto_approved' || row.undone_at) return { ok: false, error: 'Only automatic approvals that are not undone yet can be undone.' };
    const t = Q_TABLES[row.object_type];
    if (!t) return { ok: false, error: 'Unknown item.' };
    await db.prepare(`UPDATE ${t} SET status='hidden', updated_at=? WHERE id=?`).bind(n, row.object_id).run();
    if (row.object_type === 'reply') { const r = await db.prepare(`SELECT topic_id FROM forum_replies WHERE id=?`).bind(row.object_id).first(); if (r) await db.prepare(`UPDATE forum_topics SET reply_count=(SELECT COUNT(*) FROM forum_replies WHERE topic_id=? AND status='published') WHERE id=?`).bind(r.topic_id, r.topic_id).run(); }
    await db.prepare(`UPDATE moderation SET undone_at=?, undone_by=? WHERE id=?`).bind(n, who.email, row.id).run();
    await recordDecision(db, { objectType: row.object_type, objectId: row.object_id, account: row.account_id, decision: 'undone', rule: 'person_undo', reason: clean(b.reason, 200) || 'Automatic approval undone', who: who.email, panel: who.role === 'staff' ? 'staff panel' : 'owner admin' });
    return { ok: true, message: 'Taken down. It is hidden, not deleted.' };
  }
  if (!['approve', 'reject'].includes(act)) return { ok: false, error: 'Unknown action.' };
  if (type === 'imports' && act === 'approve') {
    // One tap approves every waiting imported card (they are free cards from OpenStreetMap: no page, no outside links shown).
    const { results } = await db.prepare(`SELECT id FROM listings WHERE review='import' AND status='hidden'`).all();
    for (let i = 0; i < results.length; i += 50) await db.batch(results.slice(i, i + 50).map((r) => db.prepare(`UPDATE listings SET status='published', review=NULL, updated_at=? WHERE id=?`).bind(n, r.id)));
    await recordDecision(db, { objectType: 'listing', objectId: 'imports', decision: 'approved', rule: 'person', reason: results.length + ' imported listings approved', who: who.email, panel: who.role === 'staff' ? 'staff panel' : 'owner admin' });
    return { ok: true, message: results.length + ' imported listings approved.' };
  }
  const panel = who.role === 'staff' ? 'staff panel' : 'owner admin';
  if (type === 'submission') {
    const sub = await db.prepare(`SELECT * FROM submissions WHERE id=?`).bind(Number(id)).first();
    if (!sub) return { ok: false, error: 'Not found' };
    if (act === 'approve') return applySubmission(db, sub, JSON.parse(sub.data || '{}'), { ...b, _who: who.email });
    await db.prepare(`UPDATE submissions SET status='rejected' WHERE id=?`).bind(sub.id).run();
    if (sub.kind === 'owner_change') { const d = JSON.parse(sub.data || '{}'); await db.prepare(`UPDATE listings SET pending_owner=NULL WHERE id=?`).bind(d.listing_id).run(); }
    await recordDecision(db, { objectType: 'submission', objectId: sub.ref, account: sub.account_id, decision: 'rejected', rule: 'person', reason: clean(b.reason, 200) || 'Rejected', who: who.email, panel });
    return { ok: true, message: 'Rejected.' };
  }
  const t = Q_TABLES[type];
  if (!t || type === 'event') return { ok: false, error: 'Unknown item.' };
  const row = await db.prepare(`SELECT * FROM ${t} WHERE id=?`).bind(id).first();
  if (!row) return { ok: false, error: 'Not found' };
  if (type === 'listing') {
    await db.prepare(`UPDATE listings SET status=?, review=NULL, updated_at=? WHERE id=?`).bind(act === 'approve' ? 'published' : 'removed', n, id).run();
  } else {
    const st = act === 'approve' ? 'published' : type === 'post' ? 'rejected' : 'removed';
    await db.prepare(`UPDATE ${t} SET status=?, updated_at=? WHERE id=?`).bind(st, n, id).run();
    if (type === 'post') { const media = JSON.parse(row.media_ids || '[]'); if (media.length) await db.prepare(`UPDATE media SET approved=? WHERE id IN (${media.map(() => '?').join(',')})`).bind(act === 'approve' ? 1 : 0, ...media).run(); }
    if (type === 'reply') await db.prepare(`UPDATE forum_topics SET reply_count=(SELECT COUNT(*) FROM forum_replies WHERE topic_id=? AND status='published'), last_at=? WHERE id=?`).bind(row.topic_id, n, row.topic_id).run();
    // The same in-site alerts members get when something goes live without waiting.
    if (act === 'approve') {
      const note = (acct, text, link) => acct && acct !== row.account_id ? db.prepare(`INSERT INTO notifications (id,account_id,text,link,created_at) VALUES (?,?,?,?,?)`).bind(randomId('nt-', 10), acct, String(text).slice(0, 200), link, n).run() : null;
      if (type === 'comment') {
        // v27.1: post owner, the person replied to (threaded reply) and @mentions, with the same no-duplicate keys the website uses.
        let replyTo = null;
        if (row.parent_id) { const pc = await db.prepare(`SELECT account_id FROM post_comments WHERE id=?`).bind(row.parent_id).first(); replyTo = pc && pc.account_id; }
        await commentLive(db, { ...row, reply_to: replyTo });
      }
      if (type === 'reply') { const tp = await db.prepare(`SELECT account_id, title FROM forum_topics WHERE id=?`).bind(row.topic_id).first(); await note(tp && tp.account_id, `${row.author} replied to your topic "${String(tp && tp.title || '').slice(0, 50)}"`, '#forums/' + row.topic_id); }
      if (row.account_id) await db.prepare(`INSERT INTO notifications (id,account_id,text,link,created_at) VALUES (?,?,?,?,?)`).bind(randomId('nt-', 10), row.account_id, 'Your ' + ({ post: 'post', comment: 'comment', topic: 'forum topic', reply: 'reply' }[type] || 'item') + ' was approved and is live.', type === 'topic' ? '#forums/' + id : type === 'reply' ? '#forums/' + row.topic_id : '#feed', n).run();
    }
  }
  await recordDecision(db, { objectType: type, objectId: id, account: row.account_id || null, decision: act === 'approve' ? 'approved' : 'rejected', rule: 'person', reason: clean(b.reason, 200) || (act === 'approve' ? 'Approved' : 'Rejected'), who: who.email, panel });
  return { ok: true, message: act === 'approve' ? 'Approved. It is live.' : 'Rejected. It stays off the site.' };
}

// Homepage paid-business carousel: who is in it today, and Melissa's controls (include/exclude, featured, start and end dates).
async function carouselApi(db, req, m, seg, n) {
  const s = await getSettings(db), today = centralDay();
  if (m === 'GET') {
    const qq = clean(new URL(req.url).searchParams.get('q'), 60);
    const { results } = await db.prepare(`SELECT l.id, l.name, l.town, l.county, l.status, l.rotation, l.rot_start, l.rot_end, l.home_featured,
        a.number, a.plan, a.billing, a.status AS acct_status, a.paid_thru
      FROM listings l LEFT JOIN accounts a ON a.listing_id=l.id AND a.status!='deleted'
      WHERE l.status='published' AND (a.id IS NOT NULL OR l.rotation!='auto' OR l.home_featured=1 ${qq ? 'OR l.name LIKE ?' : ''}) ORDER BY l.name LIMIT 400`).bind(...(qq ? ['%' + qq + '%'] : [])).all();
    const rows = results.map((r) => {
      const el = rotationEligible(r, r.number ? { plan: r.plan, billing: r.billing, status: r.acct_status, paid_thru: r.paid_thru } : null, today, Number(s.grace_days || 15));
      const why = el ? (r.rotation === 'include' || r.home_featured ? 'Switched on by you' : 'Active paid plan') :
        r.rotation === 'exclude' ? 'Switched off by you' : (r.rot_start && today < r.rot_start) ? 'Starts ' + r.rot_start : (r.rot_end && today > r.rot_end) ? 'Ended ' + r.rot_end :
        !r.number ? 'No account (free or imported)' : r.billing === 'comped' ? 'Complimentary: switch on to include' : r.billing !== 'paid' ? 'Not paying (' + r.billing + ')' : 'Paid time ran out';
      return { id: r.id, name: r.name, town: r.town, county: r.county, plan: r.plan ? (PLANS[r.plan] || {}).name : null, number: r.number || null,
        rotation: r.rotation, rot_start: r.rot_start, rot_end: r.rot_end, home_featured: !!r.home_featured, eligible: el, why };
    });
    const order = await rotationOrder(rows.filter((r) => r.eligible).map((r) => r.id), new Set(rows.filter((r) => r.eligible && r.home_featured).map((r) => r.id)), today);
    return { ok: true, today, items: rows, order };
  }
  if (m !== 'PATCH') return { ok: false, error: 'Unknown request.' };
  const id = decodeURIComponent(seg[2] || ''), b = await body(req);
  const l = await db.prepare(`SELECT id, rotation, rot_start, rot_end, home_featured FROM listings WHERE id=?`).bind(id).first();
  if (!l) return { ok: false, error: 'Listing not found.' };
  const nv = {
    rotation: ['auto', 'include', 'exclude'].includes(b.rotation) ? b.rotation : l.rotation,
    rot_start: 'rot_start' in b ? (/^\d{4}-\d{2}-\d{2}$/.test(b.rot_start || '') ? b.rot_start : null) : l.rot_start,
    rot_end: 'rot_end' in b ? (/^\d{4}-\d{2}-\d{2}$/.test(b.rot_end || '') ? b.rot_end : null) : l.rot_end,
    home_featured: 'home_featured' in b ? (b.home_featured ? 1 : 0) : l.home_featured,
  };
  if (nv.rot_start && nv.rot_end && nv.rot_end < nv.rot_start) return { ok: false, error: 'The end date is before the start date.' };
  await db.prepare(`UPDATE listings SET rotation=?, rot_start=?, rot_end=?, home_featured=?, updated_at=? WHERE id=?`).bind(nv.rotation, nv.rot_start, nv.rot_end, nv.home_featured, n, id).run();
  const changes = {}; for (const k of Object.keys(nv)) if (String(nv[k] ?? '') !== String(l[k] ?? '')) changes[k] = [l[k], nv[k]];
  return { ok: true, message: 'Saved. The homepage updates within a few minutes.', _audit: { changes } };
}


// ===================== Dec 3: Site Content manager (draft, preview, publish, revert; every change in the Activity log) =====================
async function contentApi(db, req, m, seg, n, who) {
  const { results } = await db.prepare(`SELECT * FROM site_content`).all();
  const by = Object.fromEntries(results.map((r) => [r.key, r]));
  const P = who.perms || {}, staff = who.role === 'staff';
  if (m === 'GET') {
    const items = CONTENT_ITEMS.map((i) => { const r = by[i.key] || {}; return { key: i.key, section: i.section, label: i.label, sensitive: !!i.sensitive, builtin: i.find,
      draft: r.draft ?? null, published: r.published ?? null, previous: r.previous ?? null, updated_at: r.updated_at || null, updated_by: r.updated_by || null, published_at: r.published_at || null, published_by: r.published_by || null,
      canEdit: !staff || (!i.sensitive && !!P['content_' + i.section]) }; }).filter((x) => x.canEdit || !staff);
    return { ok: true, sections: CONTENT_SECTIONS, items };
  }
  const b = await body(req);
  if (seg[2] === 'preview' && m === 'POST') {
    const tok = randomId('', 32), exp = new Date(Date.now() + 2 * 3600e3).toISOString();
    await db.prepare(`INSERT OR REPLACE INTO settings (k,v) VALUES ('content_preview',?)`).bind(JSON.stringify({ tok, exp })).run();
    return { ok: true, token: tok, expires: exp, message: 'Preview link made (works for 2 hours).' };
  }
  const key = decodeURIComponent(seg[2] || ''), item = CONTENT_ITEMS.find((i) => i.key === key), act = seg[3] || '';
  if (!item) return { ok: false, error: 'Unknown wording item.' };
  const r = by[key] || {}, who2 = who.email;
  const put = (fields) => db.prepare(`INSERT INTO site_content (key,draft,published,previous,updated_at,updated_by,published_at,published_by) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(key) DO UPDATE SET draft=excluded.draft, published=excluded.published, previous=excluded.previous, updated_at=excluded.updated_at, updated_by=excluded.updated_by, published_at=excluded.published_at, published_by=excluded.published_by`)
    .bind(key, fields.draft ?? null, fields.published ?? null, fields.previous ?? null, n, who2, fields.published_at ?? r.published_at ?? null, fields.published_by ?? r.published_by ?? null).run();
  const cur = { draft: r.draft ?? null, published: r.published ?? null, previous: r.previous ?? null };
  if (m === 'PATCH' && !act) {
    const v = cleanContent(b.draft, item);
    if (String(b.draft || '').trim() && !v) return { ok: false, error: item.email ? 'That is not an email address.' : item.menu ? 'Please type exactly 7 menu names separated by commas.' : 'Please type some words.' };
    await put({ ...cur, draft: v });
    return { ok: true, message: 'Draft saved. It is not on the site until you publish it.', _audit: { changes: { [key + ' (draft)']: [cur.draft, v] } } };
  }
  if (m === 'POST' && act === 'publish') {
    if (cur.draft == null) return { ok: false, error: 'There is no draft to publish. Save a draft first.' };
    if (item.sensitive && String(b.confirm || '') !== 'PUBLISH') return { ok: false, needConfirm: true, error: 'This wording is about prices, billing or Founding Partners. Type PUBLISH to confirm.' };
    await put({ draft: null, published: cur.draft, previous: cur.published, published_at: n, published_by: who2 });
    return { ok: true, message: 'Published. The site shows it within a few minutes.', _audit: { changes: { [key]: [cur.published ?? '(built-in words)', cur.draft] } } };
  }
  if (m === 'POST' && act === 'revert') {
    if (cur.published == null) return { ok: false, error: 'Nothing published to go back from.' };
    if (item.sensitive && String(b.confirm || '') !== 'PUBLISH') return { ok: false, needConfirm: true, error: 'Type PUBLISH to confirm changing price, billing or Founding wording.' };
    await put({ draft: cur.draft, published: cur.previous, previous: cur.published, published_at: n, published_by: who2 });
    return { ok: true, message: cur.previous == null ? 'Back to the built-in words.' : 'Back to the version before.', _audit: { changes: { [key]: [cur.published, cur.previous ?? '(built-in words)'] } } };
  }
  if (m === 'POST' && act === 'reset') {
    await put({ draft: null, published: null, previous: cur.published });
    return { ok: true, message: 'Back to the built-in words.', _audit: { changes: { [key]: [cur.published, '(built-in words)'] } } };
  }
  return { ok: false, error: 'Unknown request.' };
}
