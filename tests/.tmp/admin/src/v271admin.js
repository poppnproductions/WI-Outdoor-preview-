// Wisconsin Outdoors v27.1 part 2: admin API for the pieces added Dec 13, 2026.
//   /api/v271/catalog      one price list (owner only to change; prices apply to new orders only)
//   /api/v271/campaigns    Advertising & Campaigns: calendar, inventory, no double-booking, statuses, expiry, invoices, audit
//   /api/v271/veterans     Veterans Wall review (consent required)
//   /api/v271/badges       badges (only from admin records; Veteran is opt-in and labeled self-identified unless verified)
//   /api/v271/health       System Health
//   /api/v271/google       Google Setup card (GA4 ID, Search Console verification, sitemap) — no secrets shown
//   /api/v271/ai           AI helpers: status, usage, kill switch, limits, drafts waiting for a person
//   /api/v271/inbox        Inbox actions: reviewed, spam, block sender/domain, private note, delete
//   /api/v271/import       importer status, pause/resume, schedule, circuit reset, CSV/GeoJSON seed import, duplicate review
//   /api/v271/outbox       email alerts: sent / failed / last attempt, retry
//   /api/v271/merge        merge two listings safely (backup, alias, saves and claims moved)
// Each route checks the staff permission itself. Every change is written to the Activity log by the admin worker.

import { nowIso, randomId, clean, cleanUrl, isEmail, getSettings, PLANS, WI_COUNTIES, wiCounty } from '../../shared/core.js';
import { catalog, ADDONS, systemHealth, aiStatus, aiCall, saveDraft, ruleScore, findDuplicates, mergeListing, processOutbox, importAllowedNow, AI_HELPERS } from '../../shared/v271.js';

const isOwner = (who) => who.role !== 'staff';
const can = (who, perm) => isOwner(who) || !!(who.perms && who.perms[perm]);
const whoLabel = (who) => who.email + (who.role === 'staff' ? ' (staff: ' + who.name + ')' : '');
const body = async (req) => { try { return JSON.parse((await req.text()) || '{}'); } catch { return {}; } };
const only = { ok: false, error: 'Only the owner can do that.' };
const set = (db, k, v) => db.prepare(`INSERT OR REPLACE INTO settings (k,v) VALUES (?,?)`).bind(k, String(v));
async function log(db, who, action, target, oldV, newV) {
  await db.prepare(`INSERT INTO audit_log (who,action,target,detail,created_at,panel) VALUES (?,?,?,?,?,?)`)
    .bind(whoLabel(who), action, target, JSON.stringify({ old: oldV, new: newV }).slice(0, 1500), nowIso(), who.role === 'staff' ? 'staff panel' : 'owner admin').run().catch(() => {});
}
const CAMPAIGN_STATUSES = ['submitted', 'awaiting_info', 'awaiting_invoice', 'scheduled', 'live', 'paused', 'expired', 'declined', 'archived'];
const EXCLUSIVE = new Set(ADDONS.filter((a) => a.exclusive).map((a) => a.key).concat(['county', 'category']));

export async function v271AdminApi(req, env, url, who) {
  const db = env.DB, m = req.method, seg = url.pathname.split('/').filter(Boolean); // ['api','v271',part,id,act]
  if (seg[1] !== 'v271') return null;
  const part = seg[2] || '', id = seg[3] || '', act = seg[4] || '', q = url.searchParams, n = nowIso();

  // ---------------- catalog ----------------
  if (part === 'catalog') {
    const s = await getSettings(db);
    if (m === 'GET') return { ok: true, ...catalog(s), overrides: JSON.parse(s.catalog_overrides || '{}'), owner: isOwner(who) };
    if (!isOwner(who)) return only;
    const b = await body(req);
    const before = JSON.parse(s.catalog_overrides || '{}'), o = { ...before };
    for (const [k, v] of Object.entries(b.plans || {})) {
      if (!PLANS[k]) continue;
      const cur = o[k] || {};
      if (v.cents != null) cur.cents = Math.max(0, Math.round(Number(v.cents)));
      if (v.founder != null) cur.founder = Math.max(0, Math.round(Number(v.founder)));
      if (typeof v.who === 'string') cur.who = clean(v.who, 200);
      o[k] = cur;
    }
    for (const [k, v] of Object.entries(b.addons || {})) {
      if (!ADDONS.find((a) => a.key === k)) continue;
      o['addon_' + k] = { ...(o['addon_' + k] || {}), ...(typeof v.price === 'string' ? { price: clean(v.price, 60) } : {}), ...(typeof v.available === 'boolean' ? { available: v.available } : {}) };
    }
    if (b.typed !== 'CHANGE PRICES') return { ok: false, error: 'Type CHANGE PRICES to confirm. New prices apply to new orders only; accepted orders keep their price.' };
    const st = [set(db, 'catalog_overrides', JSON.stringify(o)), set(db, 'catalog_effective', clean(b.effective, 10) || n.slice(0, 10))];
    if (typeof b.video_showcase === 'boolean') st.push(set(db, 'video_showcase', b.video_showcase ? '1' : '0'));
    await db.batch(st);
    await log(db, who, 'changed prices / plan catalog', 'catalog', before, o);
    return { ok: true, message: 'Prices saved. They show everywhere right away and apply to new orders only.' };
  }

  // ---------------- advertising campaigns ----------------
  if (part === 'campaigns') {
    if (!can(who, 'listings') && !can(who, 'invoices')) return { ok: false, error: 'Your staff login can\'t open advertising.' };
    const money = can(who, 'invoices');
    const strip = (r) => { if (!money) { delete r.price_cents; delete r.private_notes; delete r.invoice_id; } return r; };
    if (m === 'GET' && !id) {
      const st = q.get('status') || 'open';
      const where = st === 'open' ? `status IN ('submitted','awaiting_info','awaiting_invoice','scheduled','live','paused')` : st === 'all' ? '1=1' : 'status=?';
      const r = await db.prepare(`SELECT * FROM campaigns WHERE ${where} ORDER BY COALESCE(starts,created_at) DESC LIMIT 200`).bind(...(st === 'open' || st === 'all' ? [] : [st])).all();
      return { ok: true, items: r.results.map(strip), statuses: CAMPAIGN_STATUSES, placements: ADDONS.map((a) => ({ key: a.key, name: a.name, price: a.price, exclusive: EXCLUSIVE.has(a.key) })) };
    }
    if (m === 'GET' && id === 'calendar') {
      const from = q.get('from') || n.slice(0, 10), to = q.get('to') || new Date(Date.now() + 120 * 864e5).toISOString().slice(0, 10);
      const r = await db.prepare(`SELECT id,ref,advertiser,placement,county,category,starts,ends,status FROM campaigns WHERE status IN ('scheduled','live','paused','awaiting_invoice') AND COALESCE(ends,'9999')>=? AND COALESCE(starts,'0000')<=? ORDER BY starts`).bind(from, to).all();
      return { ok: true, from, to, items: r.results };
    }
    if (m === 'POST' && !id) {
      const b = await body(req), addon = ADDONS.find((a) => a.key === b.placement);
      if (!addon || !clean(b.advertiser)) return { ok: false, error: 'Pick a placement and enter the advertiser.' };
      const cid = randomId('cp_', 12), ref = 'AD-' + randomId('', 6).toUpperCase();
      await db.prepare(`INSERT INTO campaigns (id,ref,listing_id,advertiser,email,placement,county,category,starts,ends,price_text,comp,status,headline,blurb,dest_url,video_url,notes,history,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'submitted',?,?,?,?,?,?,?,?)`).bind(cid, ref, clean(b.listing_id, 60) || null, clean(b.advertiser, 120), isEmail(b.email) ? b.email : null, addon.key,
        wiCounty(b.county) || null, clean(b.category, 60) || null, b.starts || null, b.ends || null, clean(b.price_text, 60) || addon.price, b.comp ? 1 : 0, clean(b.headline, 120) || null, clean(b.blurb, 600) || null,
        cleanUrl(b.dest_url) || null, cleanUrl(b.video_url) || null, clean(b.notes, 1000) || null, JSON.stringify([{ at: n, what: 'made in the admin by ' + whoLabel(who) }]), n, n).run();
      await log(db, who, 'created campaign', ref, null, b);
      return { ok: true, id: cid, ref };
    }
    if (m === 'PATCH' && id) {
      const c = await db.prepare(`SELECT * FROM campaigns WHERE id=?`).bind(id).first();
      if (!c) return { ok: false, error: 'Not found.' };
      const b = await body(req), sets = [], vals = [], changes = {};
      const put = (k, v) => { if (v !== undefined && v !== c[k]) { sets.push(k + '=?'); vals.push(v); changes[k] = [c[k], v]; } };
      if (b.status !== undefined) { if (!CAMPAIGN_STATUSES.includes(b.status)) return { ok: false, error: 'Unknown status.' }; put('status', b.status); }
      for (const k of ['starts', 'ends']) if (b[k] !== undefined) put(k, /^\d{4}-\d{2}-\d{2}$/.test(b[k]) ? b[k] : null);
      for (const k of ['headline', 'blurb', 'notes', 'category']) if (b[k] !== undefined) put(k, clean(b[k], k === 'blurb' || k === 'notes' ? 1000 : 120) || null);
      if (b.county !== undefined) put('county', wiCounty(b.county) || null);
      if (b.dest_url !== undefined) put('dest_url', cleanUrl(b.dest_url) || null);
      if (b.listing_id !== undefined) put('listing_id', clean(b.listing_id, 60) || null);
      if (money) { if (b.price_text !== undefined) put('price_text', clean(b.price_text, 60)); if (b.invoice_status !== undefined) put('invoice_status', clean(b.invoice_status, 30)); if (b.comp !== undefined) put('comp', b.comp ? 1 : 0); if (b.private_notes !== undefined) put('private_notes', clean(b.private_notes, 1000)); }
      else if (['price_text', 'invoice_status', 'comp', 'private_notes'].some((k) => k in b)) return { ok: false, error: 'Your staff login can\'t change prices or invoices.' };
      if (!sets.length) return { ok: true, message: 'Nothing changed.' };
      // No two exclusive campaigns in the same slot on overlapping dates.
      const nx = { ...c, ...Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v[1]])) };
      if (['scheduled', 'live'].includes(nx.status)) {
        if (!nx.starts || !nx.ends) return { ok: false, error: 'Set a start and end date before scheduling.' };
        if (!nx.comp && !['paid', 'not needed'].includes(String(nx.invoice_status || '').toLowerCase()) && nx.status === 'live' && !b.force) return { ok: false, error: 'This campaign is not marked paid or complimentary yet. Mark the invoice paid first (or tick "force").' };
        if (EXCLUSIVE.has(nx.placement)) {
          const clash = await db.prepare(`SELECT ref,advertiser FROM campaigns WHERE id!=? AND placement=? AND status IN ('scheduled','live') AND COALESCE(county,'')=COALESCE(?, '') AND COALESCE(category,'')=COALESCE(?, '') AND starts<=? AND ends>=? LIMIT 1`)
            .bind(id, nx.placement, nx.county || null, nx.category || null, nx.ends, nx.starts).first();
          if (clash) return { ok: false, error: `Those dates overlap ${clash.advertiser} (${clash.ref}) in the same spot. Pick other dates.` };
        }
      }
      let hist = []; try { hist = JSON.parse(c.history || '[]'); } catch {}
      hist.push({ at: n, who: whoLabel(who), what: Object.keys(changes).map((k) => k + ': ' + (k === 'private_notes' ? '(note)' : changes[k][0] + ' → ' + changes[k][1])).join('; ') });
      sets.push('history=?', 'updated_at=?'); vals.push(JSON.stringify(hist.slice(-100)), n);
      await db.prepare(`UPDATE campaigns SET ${sets.join(',')} WHERE id=?`).bind(...vals, id).run();
      await log(db, who, 'updated campaign', c.ref, Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v[0]])), Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v[1]])));
      return { ok: true, message: 'Saved.' };
    }
  }

  // ---------------- Veterans Wall ----------------
  if (part === 'veterans') {
    if (!can(who, 'moderate')) return { ok: false, error: 'Your staff login can\'t review the Veterans Wall.' };
    if (m === 'GET') { const r = await db.prepare(`SELECT * FROM veterans_wall ORDER BY (status='pending') DESC, created_at DESC LIMIT 300`).all(); return { ok: true, items: r.results }; }
    if (m === 'PATCH' && id) {
      const v = await db.prepare(`SELECT * FROM veterans_wall WHERE id=?`).bind(id).first(); if (!v) return { ok: false, error: 'Not found.' };
      const b = await body(req);
      if (b.status === 'published' && v.kind === 'living' && !v.consent) return { ok: false, error: 'A living veteran must agree before publishing.' };
      const status = ['published', 'rejected', 'pending', 'removed'].includes(b.status) ? b.status : v.status;
      await db.prepare(`UPDATE veterans_wall SET status=?, display_name=?, branch=?, era=?, tribute=?, admin_note=?, reviewed_by=?, reviewed_at=? WHERE id=?`)
        .bind(status, clean(b.display_name ?? v.display_name, 80), clean(b.branch ?? v.branch, 40) || null, clean(b.era ?? v.era, 40) || null, clean(b.tribute ?? v.tribute, 300) || null, clean(b.admin_note ?? v.admin_note, 400) || null, whoLabel(who), n, id).run();
      await log(db, who, 'Veterans Wall ' + status, v.display_name, { status: v.status }, { status });
      return { ok: true, message: status === 'published' ? 'It is on the Veterans Wall now.' : 'Saved.' };
    }
  }

  // ---------------- badges ----------------
  if (part === 'badges') {
    if (!can(who, 'accounts')) return { ok: false, error: 'Your staff login can\'t change badges.' };
    if (m === 'GET') { const r = await db.prepare(`SELECT b.*, a.number, a.name FROM badges b LEFT JOIN accounts a ON a.id=b.account_id WHERE b.status!='removed' ORDER BY (b.status='pending') DESC, b.created_at DESC LIMIT 300`).all(); return { ok: true, items: r.results }; }
    const b = await body(req);
    if (m === 'POST') {
      if (!['sponsor', 'supporter', 'mentor', 'community', 'veteran'].includes(b.kind)) return { ok: false, error: 'Founding Partner and Staff badges come from plan and staff records automatically.' };
      if (['sponsor', 'supporter'].includes(b.kind) && !isOwner(who)) return only;
      const a = await db.prepare(`SELECT id,number FROM accounts WHERE number=? OR id=?`).bind(clean(b.account, 40), clean(b.account, 40)).first();
      if (!a) return { ok: false, error: 'No account with that number.' };
      const bid = randomId('bg_', 10);
      await db.prepare(`INSERT INTO badges (id,account_id,kind,label,verified,starts,ends,status,source,created_by,created_at) VALUES (?,?,?,?,?,?,?,'active','admin',?,?)`)
        .bind(bid, a.id, b.kind, clean(b.label, 60) || null, b.verified ? 1 : 0, b.starts || null, b.ends || null, whoLabel(who), n).run();
      await log(db, who, 'gave badge ' + b.kind, a.number, null, b);
      return { ok: true, id: bid };
    }
    if (m === 'PATCH' && id) {
      const x = await db.prepare(`SELECT * FROM badges WHERE id=?`).bind(id).first(); if (!x) return { ok: false, error: 'Not found.' };
      const status = ['active', 'removed', 'pending'].includes(b.status) ? b.status : x.status;
      await db.prepare(`UPDATE badges SET status=?, verified=?, ends=?, updated_at=? WHERE id=?`).bind(status, b.verified != null ? (b.verified ? 1 : 0) : x.verified, b.ends !== undefined ? (b.ends || null) : x.ends, n, id).run();
      await log(db, who, 'badge ' + status, x.kind + ' ' + x.account_id, { status: x.status, verified: x.verified }, { status, verified: b.verified });
      return { ok: true };
    }
  }

  // ---------------- System Health, Google setup ----------------
  if (part === 'health' && m === 'GET') return systemHealth(env);
  if (part === 'google') {
    const s = await getSettings(db);
    if (m === 'GET') return { ok: true, ga_id: s.ga_id || '', ga_since: s.ga_since || '', gsc_token: s.gsc_token ? '(saved)' : '', sitemap: 'https://wisconsin-outdoors.com/sitemap.xml', robots: 'https://wisconsin-outdoors.com/robots.txt',
      steps: ['Search Console: add the Domain property wisconsin-outdoors.com and verify with the DNS TXT record in Cloudflare DNS (preferred), or paste the HTML tag code here.', 'Submit https://wisconsin-outdoors.com/sitemap.xml in Search Console > Sitemaps.',
        'Use URL Inspection on the homepage and main pages after going live. Google decides when and whether to index; it can take days or longer.', 'GA4: paste the Measurement ID (starts with G-). Admin pages never load Analytics.'] };
    if (!isOwner(who)) return only;
    const b = await body(req), st = [];
    if (b.ga_id !== undefined) { if (b.ga_id && !/^G-[A-Z0-9]{4,14}$/.test(b.ga_id)) return { ok: false, error: 'A GA4 Measurement ID looks like G-ABC123XYZ.' }; st.push(set(db, 'ga_id', b.ga_id || ''), set(db, 'ga_since', b.ga_id ? n.slice(0, 10) : '')); }
    if (b.gsc_token !== undefined) { if (b.gsc_token && !/^[A-Za-z0-9_-]{10,80}$/.test(b.gsc_token)) return { ok: false, error: 'Paste only the code inside content="…" of the Google HTML tag.' }; st.push(set(db, 'gsc_token', b.gsc_token || '')); }
    if (st.length) await db.batch(st);
    await log(db, who, 'Google setup changed', 'settings', null, { ga_id: b.ga_id, gsc_token: b.gsc_token ? 'saved' : undefined });
    return { ok: true, message: 'Saved.' };
  }

  // ---------------- AI helpers ----------------
  if (part === 'ai') {
    if (m === 'GET' && !id) {
      const st = await aiStatus(env);
      const usage = await db.prepare(`SELECT helper, COUNT(*) AS n, SUM(ok) AS ok FROM ai_calls WHERE created_at>=? GROUP BY helper`).bind(new Date(Date.now() - 7 * 864e5).toISOString()).all();
      const drafts = await db.prepare(`SELECT * FROM ai_drafts WHERE status='waiting' ORDER BY created_at DESC LIMIT 100`).all();
      return { ok: true, status: st, helpers: AI_HELPERS, usage7: usage.results, drafts: drafts.results, owner: isOwner(who),
        setup: 'Free option: in Cloudflare, open the wi-outdoor-preview Worker > Bindings > Add > Workers AI, variable name AI. Outside provider option: add Secrets AI_ENDPOINT, AI_KEY and AI_MODEL in Cloudflare yourself. Keys never go in the admin or the website.' };
    }
    if (m === 'PATCH' && !id) {
      if (!isOwner(who)) return only;
      const b = await body(req), st = [], s = await getSettings(db), before = {};
      for (const k of ['ai_enabled', 'ai_kill', 'ai_member_helpers', 'ai_business_replies']) if (typeof b[k] === 'boolean') { before[k] = s[k]; st.push(set(db, k, b[k] ? '1' : '0')); }
      for (const k of ['ai_daily_cap', 'ai_user_daily']) if (b[k] != null) { before[k] = s[k]; st.push(set(db, k, Math.max(0, Math.min(5000, Math.round(Number(b[k]) || 0))))); }
      if (st.length) await db.batch(st);
      await log(db, who, b.ai_kill === true ? 'AI KILL SWITCH ON' : 'AI settings changed', 'ai', before, b);
      return { ok: true, message: b.ai_kill === true ? 'All AI helpers are stopped.' : 'Saved.' };
    }
    if (m === 'POST' && id === 'run') {
      const b = await body(req);
      return runHelper(env, who, b);
    }
    if (m === 'PATCH' && id === 'drafts' && act) {
      const d = await db.prepare(`SELECT * FROM ai_drafts WHERE id=?`).bind(act).first(); if (!d) return { ok: false, error: 'Not found.' };
      const b = await body(req), decision = b.decision === 'approve' ? 'approved' : 'rejected';
      let applied = null;
      if (decision === 'approved') {
        let dr = {}; try { dr = JSON.parse(d.draft); } catch { dr = { text: d.draft }; }
        if (d.helper === 'seo' && d.object_type === 'listing') {
          if (!can(who, 'listings')) return { ok: false, error: 'Your staff login can\'t edit listings.' };
          const t = clean(b.title ?? dr.title, 70), ds = clean(b.desc ?? dr.desc, 160);
          await db.prepare(`UPDATE listings SET seo_title=?, seo_desc=?, updated_at=? WHERE id=?`).bind(t || null, ds || null, n, d.object_id).run(); applied = 'SEO title and description updated';
        } else if (d.helper === 'directory' && dr.dup && dr.keep) {
          if (!can(who, 'listings')) return { ok: false, error: 'Your staff login can\'t merge listings.' };
          const r = await mergeListing(db, dr.dup, dr.keep, whoLabel(who), 'approved duplicate suggestion'); applied = r.ok ? 'merged' : r.error;
        } else applied = 'marked approved (copy the reply and send it yourself; nothing is sent automatically)';
      }
      await db.prepare(`UPDATE ai_drafts SET status=?, decided_by=?, decided_at=?, decision_note=? WHERE id=?`).bind(decision, whoLabel(who), n, clean(b.note, 300) || applied, d.id).run();
      await log(db, who, 'AI draft ' + decision, d.helper + ' ' + (d.object_id || ''), null, { applied });
      return { ok: true, message: applied || 'Rejected.' };
    }
  }

  // ---------------- Inbox (feedback and messages sent to Wisconsin Outdoors) ----------------
  if (part === 'inbox') {
    if (!can(who, 'moderate') && !can(who, 'accounts')) return { ok: false, error: 'Your staff login can\'t open the Inbox.' };
    const KINDS = `('feedback','general','volunteer','poppn','sponsor','creator','notify','decal','buckfever','certificate','veteran','business_message','fbpost','advertise','listing','correction','removal')`;
    if (m === 'GET') {
      const st = q.get('status') || 'new';
      const r = await db.prepare(`SELECT id,ref,kind,data,status,flag,private_note,admin_note,created_at FROM submissions WHERE kind IN ${KINDS} AND ${st === 'all' ? '1=1' : st === 'spam' ? "status='spam'" : "status NOT IN ('spam','deleted','done')"} ORDER BY id DESC LIMIT 150`).all();
      return { ok: true, items: r.results.map((x) => { let d = {}; try { d = JSON.parse(x.data || '{}'); } catch {} const risk = ruleScore([d.message, d.details, d.notes, d.what].filter(Boolean).join(' '));
        return { ...x, data: d, risk, email: d.email || d.parent_email || null }; }) };
    }
    if (m === 'PATCH' && id) {
      const x = await db.prepare(`SELECT * FROM submissions WHERE id=?`).bind(Number(id)).first(); if (!x) return { ok: false, error: 'Not found.' };
      const b = await body(req); let d = {}; try { d = JSON.parse(x.data || '{}'); } catch {}
      const email = String(d.email || '').toLowerCase();
      if (b.action === 'reviewed') await db.prepare(`UPDATE submissions SET status='done' WHERE id=?`).bind(x.id).run();
      else if (b.action === 'spam' || b.action === 'suspicious') await db.prepare(`UPDATE submissions SET status='spam', flag=? WHERE id=?`).bind(b.action, x.id).run();
      else if (b.action === 'block') {
        if (!isEmail(email)) return { ok: false, error: 'This message has no email address to block.' };
        const target = b.domain ? '@' + email.split('@')[1] : email;
        await db.batch([db.prepare(`INSERT OR IGNORE INTO blocklist (email,reason,created_at) VALUES (?,?,?)`).bind(target, 'blocked from the Inbox by ' + whoLabel(who), n), db.prepare(`UPDATE submissions SET status='spam', flag='blocked' WHERE id=?`).bind(x.id)]);
      } else if (b.action === 'note') await db.prepare(`UPDATE submissions SET private_note=? WHERE id=?`).bind(clean(b.note, 1000), x.id).run();
      else if (b.action === 'delete') { if (!can(who, 'delete')) return { ok: false, error: 'Your staff login can\'t delete.' }; await db.prepare(`UPDATE submissions SET status='deleted', data=json_set(data,'$.deleted_by',?) WHERE id=?`).bind(whoLabel(who), x.id).run(); }
      else return { ok: false, error: 'Unknown action.' };
      await log(db, who, 'Inbox: ' + b.action, x.ref, { status: x.status }, { action: b.action });
      return { ok: true };
    }
  }

  // ---------------- importer ----------------
  if (part === 'import') {
    if (!can(who, 'listings')) return { ok: false, error: 'Your staff login can\'t manage the importer.' };
    const s = await getSettings(db);
    if (m === 'GET') {
      let circuit = {}, cs = {}; try { circuit = JSON.parse(s.import_circuit || '{}'); cs = JSON.parse(s.import_county_state || '{}'); } catch {}
      const last = await db.prepare(`SELECT * FROM import_runs WHERE status IN ('completed','zero','partial') ORDER BY id DESC LIMIT 1`).first();
      const runs = await db.prepare(`SELECT id,scope,status,added,updated,places,error,started,finished,endpoint FROM import_runs ORDER BY id DESC LIMIT 20`).all();
      const dupes = await db.prepare(`SELECT id,name,town,county,private_notes,review FROM listings WHERE review='duplicate' AND status='hidden' ORDER BY updated_at DESC LIMIT 50`).all();
      return { ok: true, paused: s.import_paused === '1', schedule: s.import_schedule || 'nightly', allowed_now: importAllowedNow(s), circuit, counties: cs, last_success: last, runs: runs.results, duplicates: dupes.results,
        attribution: 'Map and business data from OpenStreetMap: © OpenStreetMap contributors (ODbL). Official links go to the Wisconsin DNR.' };
    }
    const b = await body(req);
    if (m === 'PATCH') {
      const st = [];
      if (typeof b.paused === 'boolean') st.push(set(db, 'import_paused', b.paused ? '1' : '0'));
      if (['nightly', 'hourly'].includes(b.schedule)) st.push(set(db, 'import_schedule', b.schedule));
      if (b.reset_circuit) st.push(set(db, 'import_circuit', '{}'), set(db, 'import_next_try', ''));
      if (st.length) await db.batch(st);
      await log(db, who, 'importer settings', 'import', { paused: s.import_paused, schedule: s.import_schedule }, b);
      return { ok: true, message: 'Saved.' };
    }
    if (m === 'POST' && id === 'seed') return seedImport(db, who, b);
  }

  // ---------------- email outbox ----------------
  if (part === 'outbox') {
    if (!isOwner(who)) return only;
    if (m === 'GET') { const r = await db.prepare(`SELECT id,kind,to_addr,subject,status,tries,last_error,last_attempt,sent_at,created_at FROM outbox ORDER BY id DESC LIMIT 100`).all(); return { ok: true, items: r.results }; }
    if (m === 'POST') { await db.prepare(`UPDATE outbox SET status='retry', next_attempt=NULL, tries=CASE WHEN tries>=5 THEN 4 ELSE tries END WHERE status IN ('failed','retry')`).run(); const r = await processOutbox(env, 30); return { ok: true, message: `Tried ${r.tried}, sent ${r.sent}.` }; }
  }

  // ---------------- merge ----------------
  if (part === 'merge' && m === 'POST') {
    if (!can(who, 'listings')) return { ok: false, error: 'Your staff login can\'t merge listings.' };
    const b = await body(req);
    const r = await mergeListing(db, clean(b.dup, 60), clean(b.keep, 60), whoLabel(who), clean(b.why, 200) || 'merged by admin');
    return r;
  }
  return { ok: false, error: 'Unknown v27.1 admin request.' };
}

// Owner-approved seed data from a CSV or GeoJSON file (parsed in the browser into rows). Duplicates go to review, not live.
async function seedImport(db, who, b) {
  const rows = Array.isArray(b.rows) ? b.rows.slice(0, 500) : [];
  const kind = b.kind === 'places' ? 'places' : 'listings', n = nowIso();
  let added = 0, dupes = 0, skipped = 0;
  for (const r of rows) {
    const name = clean(r.name, 120), lat = Number(r.lat), lon = Number(r.lon);
    if (!name) { skipped++; continue; }
    if (kind === 'places') {
      if (!isFinite(lat) || !isFinite(lon) || lat < 42.4 || lat > 47.4 || lon < -93 || lon > -86.7) { skipped++; continue; }
      const pid = 'seed-' + (clean(r.source_id, 60) || randomId('', 10));
      const ex = await db.prepare(`SELECT id FROM places WHERE id=? OR (lower(name)=lower(?) AND abs(lat-?)<0.002 AND abs(lon-?)<0.002)`).bind(pid, name, lat, lon).first();
      if (ex) { dupes++; continue; }
      await db.prepare(`INSERT INTO places (id,name,layer,county,lat,lon,description,website,source,status,owner_locked,last_checked,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?,'published',1,?,?,?)`)
        .bind(pid, name, clean(r.layer || r.type, 40) || 'park', wiCounty(r.county) || null, lat, lon, clean(r.description, 400) || null, cleanUrl(r.website) || null, clean(b.source, 80) || 'owner seed file', n, n, n).run();
      added++;
    } else {
      const x = { name, address: clean(r.address, 160), phone: clean(r.phone, 40), website: cleanUrl(r.website), lat: isFinite(lat) ? lat : null, lon: isFinite(lon) ? lon : null };
      const m = await findDuplicates(db, x);
      const lid = 'seed-' + randomId('', 10);
      await db.prepare(`INSERT INTO listings (id,name,category,town,county,address,lat,lon,website,phone,source,status,review,claimed,plan,private_notes,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,'seed',?,?,0,'free',?,?,?)`).bind(lid, name, clean(r.category, 60) || null, clean(r.town, 80) || null, wiCounty(r.county) || null, x.address || null, x.lat, x.lon, x.website || null, x.phone || null,
          m.length ? 'hidden' : (b.publish ? 'published' : 'hidden'), m.length ? 'duplicate' : (b.publish ? null : 'import'), m.length ? 'Possible duplicate of ' + m.map((d) => d.name + ' (' + d.id + ', ' + d.why + ')').join('; ') : null, n, n).run();
      if (m.length) dupes++; else added++;
    }
  }
  await db.prepare(`INSERT INTO import_runs (source,scope,started,finished,added,updated,status) VALUES (?,?,?,?,?,0,'completed')`).bind(clean(b.source, 80) || 'owner seed file', kind, n, nowIso(), added).run();
  await db.prepare(`INSERT INTO audit_log (who,action,target,detail,created_at) VALUES (?,?,?,?,?)`).bind(whoLabel(who), 'seed import', kind, JSON.stringify({ added, dupes, skipped }), n).run();
  return { ok: true, message: `${added} added, ${dupes} likely duplicates sent to review, ${skipped} skipped (missing name or outside Wisconsin).` };
}

// Runs one narrow helper. Helpers draft, score or alert; a person always decides.
async function runHelper(env, who, b) {
  const db = env.DB, helper = b.helper;
  if (helper === 'directory') {
    const { results } = await db.prepare(`SELECT id,name,address,phone,website,lat,lon,source_ref,claimed FROM listings WHERE status='published' ORDER BY updated_at DESC LIMIT 300`).all();
    let made = 0; const seen = new Set();
    for (const l of results) {
      if (seen.has(l.id)) continue;
      for (const d of await findDuplicates(db, l, { exclude: l.id })) {
        if (seen.has(d.id) || d.status !== 'published') continue;
        const keep = l.claimed && !d.claimed ? l : d.claimed && !l.claimed ? d : l, dup = keep === l ? d : l;
        await saveDraft(db, { helper: 'directory', object_type: 'listing', object_id: dup.id, title: `Possible duplicate: "${dup.name}" and "${keep.name}" (${d.why})`, draft: { dup: dup.id, keep: keep.id, why: d.why } });
        seen.add(d.id); seen.add(l.id); made++; if (made >= 25) break;
      }
      if (made >= 25) break;
    }
    // Coordinates outside Wisconsin.
    const { results: bad } = await db.prepare(`SELECT id,name,lat,lon FROM listings WHERE status='published' AND out_of_state=0 AND lat IS NOT NULL AND (lat<42.4 OR lat>47.4 OR lon<-93 OR lon>-86.7) LIMIT 20`).all();
    for (const x of bad) { await saveDraft(db, { helper: 'directory', object_type: 'listing', object_id: x.id, title: `"${x.name}" has a map pin outside Wisconsin (${x.lat}, ${x.lon})`, draft: { note: 'Check the address and fix the pin in Listings.' } }); made++; }
    return { ok: true, message: made ? made + ' suggestions are waiting below. Nothing was changed.' : 'No likely duplicates or bad pins found.' };
  }
  if (helper === 'moderation') {
    const { results } = await db.prepare(`SELECT id,body,author FROM posts WHERE status='pending' ORDER BY created_at DESC LIMIT 40`).all();
    let made = 0;
    for (const p of results) {
      const r = ruleScore(p.body);
      let note = r.reasons.join('; ');
      const ai = await aiCall(env, { helper: 'moderation', who: whoLabel(who), maxTokens: 80, system: 'Rate this community post for spam, scams, harassment or unsafe content. Reply in one short line: LOW, MEDIUM or HIGH risk and why. Do not repeat private details.', prompt: String(p.body).slice(0, 1200) });
      if (ai.text) note = (note ? note + ' · ' : '') + 'AI: ' + ai.text.slice(0, 200);
      await saveDraft(db, { helper: 'moderation', object_type: 'post', object_id: p.id, title: `Post by ${p.author}: risk ${r.score}`, draft: { score: r.score, note: note || 'No problems found by the rules.', excerpt: String(p.body).slice(0, 200) }, score: r.score }); made++;
    }
    return { ok: true, message: made ? made + ' waiting posts were scored. The scores only advise; approve or reject in Posts & Comments.' : 'No posts are waiting.' };
  }
  if (helper === 'seo') {
    const l = b.listing_id ? await db.prepare(`SELECT id,name,category,town,county,description FROM listings WHERE id=?`).bind(b.listing_id).first() : null;
    const list = l ? [l] : (await db.prepare(`SELECT id,name,category,town,county,description FROM listings WHERE status='published' AND plan!='free' AND (seo_title IS NULL OR seo_desc IS NULL) LIMIT 10`).all()).results;
    let made = 0;
    for (const x of list) {
      const plain = { title: `${x.name}${x.category ? ' – ' + x.category : ''}${x.town ? ' in ' + x.town + ', WI' : ''}`.slice(0, 68), desc: (x.description || `${x.name}${x.town ? ' in ' + x.town : ''}, Wisconsin. Directions, details and contact on Wisconsin Outdoors.`).slice(0, 158) };
      const ai = await aiCall(env, { helper: 'seo', who: whoLabel(who), maxTokens: 160, system: 'Write a search title (max 60 characters) and meta description (max 155 characters) for a Wisconsin outdoor business page. Use only the facts given. No hype, no "best", no promises. Reply as two lines: TITLE: ... and DESC: ...', prompt: JSON.stringify(x) });
      let d = plain;
      if (ai.text) { const t = /TITLE:\s*(.+)/i.exec(ai.text), ds = /DESC:\s*(.+)/i.exec(ai.text); if (t && ds) d = { title: t[1].trim().slice(0, 70), desc: ds[1].trim().slice(0, 160) }; }
      await saveDraft(db, { helper: 'seo', object_type: 'listing', object_id: x.id, title: 'Search title and description for ' + x.name, draft: d }); made++;
    }
    return { ok: true, message: made + ' drafts are waiting below. Nothing changes until you approve one.' };
  }
  if (helper === 'support') {
    const { results } = await db.prepare(`SELECT id,ref,kind,data FROM submissions WHERE status='new' AND kind IN ('feedback','general','poppn','creator','sponsor') ORDER BY id DESC LIMIT 15`).all();
    let made = 0;
    for (const x of results) {
      let d = {}; try { d = JSON.parse(x.data || '{}'); } catch {}
      const msg = String(d.message || d.notes || d.what || '').slice(0, 1200);
      const risk = ruleScore(msg);
      const cat = risk.score >= 0.5 ? 'Possible spam/scam' : /claim|listing|business/i.test(msg) ? 'Listing help' : /bug|broken|error|doesn.?t work|not working/i.test(msg) ? 'Website problem' : /ad|advertis|sponsor/i.test(msg) ? 'Advertising' : 'General';
      let reply = null;
      if (risk.score < 0.5) { const ai = await aiCall(env, { helper: 'support', who: whoLabel(who), maxTokens: 220, system: 'Draft a short, friendly reply from Wisconsin Outdoors to this message. Do not promise prices, dates, approvals or fixes. Do not include links. Sign "Wisconsin Outdoors".', prompt: msg }); reply = ai.text; }
      await saveDraft(db, { helper: 'support', object_type: 'submission', object_id: String(x.id), title: `${cat}: ${x.ref}`, draft: { category: cat, risk, reply: reply || 'Thanks for reaching out to Wisconsin Outdoors. We read every message and will get back to you soon.\n\nWisconsin Outdoors' } }); made++;
    }
    return { ok: true, message: made + ' messages sorted with draft replies. Replies are never sent automatically.' };
  }
  if (helper === 'health') { const h = await systemHealth(env); const bad = h.items.filter((i) => !i.ok); return { ok: true, message: bad.length ? 'Needs attention: ' + bad.map((i) => i.label).join(', ') : 'Everything checked looks OK.', health: h }; }
  return { ok: false, error: 'Unknown helper.' };
}

// Hourly job: records that jobs ran, retries email, starts and ends campaigns on their dates.
export async function v271Cron(env) {
  const db = env.DB, n = nowIso(), today = n.slice(0, 10);
  await db.prepare(`INSERT OR REPLACE INTO meta (k,v) VALUES ('cron_last',?)`).bind(n).run();
  await db.batch([
    db.prepare(`UPDATE campaigns SET status='expired', updated_at=?, history=json_insert(COALESCE(history,'[]'),'$[#]',json_object('at',?,'what','ended automatically (end date passed)')) WHERE status IN ('live','scheduled','paused') AND ends IS NOT NULL AND ends<?`).bind(n, n, today),
    db.prepare(`UPDATE campaigns SET status='live', updated_at=?, history=json_insert(COALESCE(history,'[]'),'$[#]',json_object('at',?,'what','started automatically on its date'))
       WHERE status='scheduled' AND starts IS NOT NULL AND starts<=? AND (comp=1 OR lower(COALESCE(invoice_status,'')) IN ('paid','not needed'))`).bind(n, n, today),
  ]);
  await processOutbox(env, 20).catch(() => {});
}
