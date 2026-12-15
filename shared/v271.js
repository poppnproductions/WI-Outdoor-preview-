// Wisconsin Outdoors v27.1 part 2 (Dec 13, 2026): the pieces from Sections 14-21 that were still missing.
//   - one price catalog (plans + add-ons) used by every page, the admin and enforcement (20.H, 16.G)
//   - Popp'N Productions seeded claim test (18.G), Critters duplicate merge (20.B), 716 sponsor record (20.G)
//   - duplicate checks for imports (20.B / 21.F), importer circuit breaker (20.D)
//   - email outbox with retries and no duplicates (20.I)
//   - provider-neutral AI helpers with an owner kill switch, usage limits and a log of every call (21.E / 21.L)
//   - one global search (19 / 21.N.4), badges (21.N.7), system health (21.N.3)
// Plain code, no outside packages. Business rules, permissions and data stay in Wisconsin Outdoors' own backend.

import { PLANS, nowIso, randomId, clean, isEmail, getSettings, sendEmail, slugify, WI_COUNTIES, SCHEMA_STEPS, contentProblems, linksIn, sha256 } from './core.js';

// ---------------------------------------------------------------------------------------------------------------------
// 1. PRICE CATALOG (one source of truth)
// ---------------------------------------------------------------------------------------------------------------------
const money = (c) => c == null ? '' : '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100));
// What each plan includes, in the words Melissa approved (Section 2). The limits themselves live in PLANS (enforced on the server).
export const PLAN_COPY = {
  // V28: wording matches the locked plan table in shared/core.js (PLANS). Numbers come from PLANS.
  free: { group: 'business', who: 'Every Wisconsin outdoor business: bait shops, guides, restaurants, supper clubs, gift shops, cabins, campgrounds',
    includes: ['Directory card and map pin with a category icon', 'No uploaded logo or photos', 'Directions (Google Maps link) and Claim', 'No outside website or social-media links',
      'No separate details page or micro-site', 'Does not count as a Founding Partner'] },
  starter: { group: 'business', who: 'Wisconsin businesses that want their logo, photos, links and hours',
    includes: ['Expanded listing details page', 'Logo + up to 5 photos', 'Up to 3 outside links', 'Hours, contact information and events', 'No video; up to 2 Shop product cards as add-ons',
      'Homepage partner rotation', 'Can hold a Founding Partner rate'] },
  growth: { group: 'business', who: 'Your own branded page inside Wisconsin Outdoors. Great if you don\'t have a website.', best: true,
    includes: ['Your own customizable micro-site', 'Logo + up to 10 photos', '1 video link (YouTube, Vimeo or Facebook)', 'Up to 5 links and 5 Shop product cards (up to 3 more as add-ons)',
      'Homepage partner rotation and priority placements', 'Can hold a Founding Partner rate'] },
  oos_starter: { group: 'oos', who: 'Businesses outside Wisconsin that serve Wisconsin outdoors people',
    includes: ['Same as Wisconsin Starter: details page, logo + 5 photos, 3 links, hours, contact and events', 'Homepage partner rotation', 'Not a Founding Partner rate'] },
  oos_growth: { group: 'oos', who: 'Out-of-state businesses that want a full micro-site',
    includes: ['Same as Wisconsin Growth: micro-site, logo + 10 photos, 1 video link, 5 links + 5 Shop product cards', 'Priority placements', 'Not a Founding Partner rate'] },
  creator: { group: 'creator', who: 'Wisconsin outdoor creators who want a profile',
    includes: ['Profile page', 'Logo + up to 5 photos', 'Up to 3 links (channel, show, socials)', 'No video; up to 2 Shop product cards as add-ons', 'Can hold a Founding Partner rate'] },
  creator_plus: { group: 'creator', who: 'Creators who want a customizable micro-site',
    includes: ['Your own creator micro-site with style choices', 'Logo + up to 10 photos', '1 featured video link', 'Up to 7 links and 5 Shop product cards (merch)', 'Priority placement + homepage rotation'] },
  podcast: { group: 'creator', who: 'Wisconsin outdoor podcasts that want a profile',
    includes: ['Show profile page', 'Cover art + up to 5 photos', 'Up to 3 links (where to listen)', 'No video; up to 2 Shop product cards as add-ons', 'Can hold a Founding Partner rate'] },
  podcast_plus: { group: 'creator', who: 'Podcasts that want a micro-site',
    includes: ['Your own show micro-site with style choices', 'Cover art + up to 10 photos', '1 featured episode or video link', 'Up to 7 links and 5 Shop product cards (merch)', 'Priority placement + homepage rotation'] },
  nonprofit: { group: 'free', who: 'Nonprofits, conservation clubs, rod & gun clubs, Legions, VFWs, ATV & snowmobile clubs',
    includes: ['Organization profile', '4 images in all: your logo + up to 3 photos', '1 video embed', 'Up to 3 links', 'Free event listings', 'Nonprofit / Community badge', 'Checked before it goes live'] },
};
// Optional paid placements (Sections 14, 16.B). Kept separate from the listing plans. "available: false" = shown as coming later, never sold.
export const ADDONS = [
  { key: 'botw', name: 'Business of the Week', price: '$25 per week', where: 'Top of the homepage, labeled Sponsored', length: 'Monday 6 a.m. to the next Monday 6 a.m. (Central)', send: 'Photo or logo, headline, short description, link', exclusive: true, calendar: 'botw' },
  { key: 'botm', name: 'Sponsored Business Spotlight (month)', price: '$75 per month', where: 'Homepage and its own page for the month, labeled Sponsored', length: 'The 1st at 6 a.m. to the 1st of next month', send: 'Photo or logo, headline, short description, link', exclusive: true, calendar: 'botm',
    note: 'Business of the Month itself is chosen by disclosed community criteria and is never sold as an award. A paid month is labeled "Sponsored Business Spotlight".' },
  { key: 'carousel', name: 'Reserved homepage carousel spot', price: '$15 per month', where: 'Featured Wisconsin Outdoor Businesses carousel', length: 'Monthly', send: 'Nothing extra: uses your listing', note: 'Starter and Growth listings already rotate automatically. This reserves a spot.' },
  { key: 'county', name: 'County sponsor spot', price: '$5 per month', where: 'Top of your county page and matching results', length: 'Monthly', send: 'Logo or photo, one line, link to your listing' },
  { key: 'category', name: 'Category sponsor spot', price: '$5 per month', where: 'Top of a directory category (bait shops, guides, cabins, restaurants, marinas...)', length: 'Monthly', send: 'Logo or photo, one line, link to your listing' },
  { key: 'feedpost', name: 'Sponsored community post', price: '$10 per week', where: 'Community feed, labeled Sponsored', length: '7 days', send: 'Post text, up to 4 photos, link' },
  { key: 'eventpaid', name: 'Paid event listing (business or ticketed event)', price: '$5 per event', where: 'Events calendar', length: 'Until the event ends', send: 'Event details', note: 'Free community events are always free to list.' },
  { key: 'eventboost', name: 'Event homepage boost', price: '$5–15 per event', where: '"What\'s happening" on the homepage and event areas', length: 'Up to the event date', send: 'An approved event' },
  { key: 'seasonal', name: 'Seasonal promotion', price: '$15–50 per campaign', where: 'Seasonal guides (openers, ice season, camping season, holidays)', length: 'The season', send: 'Photo, offer text, link' },
  { key: 'product', name: 'Featured product spotlight', price: '$5–15 per campaign', where: 'Featured Partners page and one matching spot', length: 'Up to 30 days', send: 'Product photo, short description, link to where it is sold', note: 'Wisconsin Outdoors does not sell, ship, warrant or refund the product.' },
  { key: 'video', name: 'Video / commercial spotlight', price: '$15 per month', where: 'Featured Partners page (click to play, never autoplay)', length: 'Monthly', send: 'A YouTube, Vimeo or Facebook video link, thumbnail, captions', showcase: true },
  { key: 'giveaway', name: 'Sponsored giveaway', price: 'Custom quote', where: 'Community feed and Featured Partners page', length: 'Agreed in writing', send: 'Prize, written rules', note: 'Needs written rules. No pay-to-enter or lottery-style giveaways.' },
  { key: 'fbpost', name: 'Post on the Wisconsin Outdoors Facebook page', price: '$25 per post', where: 'Wisconsin Outdoors Facebook page', length: 'One post', send: 'Post text, photos, link', social: true },
  { key: 'toolsponsor', name: 'Free-tool or guide sponsor', price: 'Custom quote', where: '"Sponsored by" line on one free tool or seasonal guide', length: 'Agreed in writing', send: 'Logo, link', note: 'Never changes the tool\'s results.' },
  { key: 'custom', name: 'Custom campaign bundle', price: 'Written quote', where: 'Two or more placements together', length: 'Agreed in writing', send: 'Tell us what you want to promote' },
];
export const VIDEO_SHOWCASE = [
  { key: 'vs_standard', name: 'Video Showcase – Standard', price: '$15 per month or $150 per year' },
  { key: 'vs_featured', name: 'Featured Video Showcase', price: '$30 per month or $300 per year' },
  { key: 'vs_home', name: 'Homepage Featured Commercial', price: '$25 per week or $75 per month' },
  { key: 'vs_extra', name: 'Additional approved video', price: '$5 per month each' },
];
export const SOCIAL_PLATFORMS = ['Wisconsin Outdoors website', 'Wisconsin Outdoors Facebook Page', 'Wisconsin Outdoors Facebook Group', 'Instagram', 'TikTok'];
export const SPONSOR_LEVELS = [
  { key: 'bronze', name: 'Bronze', price: '$25+', gets: ['Name on the Sponsors wall', 'Thank-you post on Facebook'] },
  { key: 'silver', name: 'Silver', price: '$50+', gets: ['Everything in Bronze', 'Logo on the Sponsors wall', 'Mention in one event recap'] },
  { key: 'gold', name: 'Gold', price: '$100+', gets: ['Everything in Silver', 'Logo on one event page', '1 free Starter month'] },
  { key: 'platinum', name: 'Platinum', price: '$250+', gets: ['Everything in Gold', 'Homepage sponsor spot for a month', 'Named sponsor of one event'] },
];
// The whole catalog, as every page and the admin show it.
export function catalog(s = {}) {
  let o = {}; try { o = JSON.parse(s.catalog_overrides || '{}') || {}; } catch {}
  const plans = Object.entries(PLAN_COPY).map(([key, c]) => {
    const p = PLANS[key];
    const year = p.yearRegular || null;          // V28 locked plan table
    const founderYear = p.yearFounder || null;
    return { key, name: p.name, group: c.group, who: (o[key] && o[key].who) || c.who, includes: (o[key] && Array.isArray(o[key].includes) && o[key].includes) || c.includes, best: !!c.best,
      cents: p.cents, founder: p.founder || null, year, founder_year: founderYear,
      price: p.cents ? money(p.cents) + '/mo' : 'Free', founder_price: p.founder ? money(p.founder) + '/mo' : null,
      year_price: year ? money(year) + '/yr' : founderYear ? money(founderYear) + '/yr founding' : null,
      limits: { photos: p.gallery, total: p.total, videos: p.videos, products: p.products, links: p.links, page: p.page } };
  });
  const addons = ADDONS.map((a) => { const v = o['addon_' + a.key] || {};
    return { ...a, price: v.price || (a.key === 'botw' ? s.botw_price : a.key === 'botm' ? s.botm_price : a.key === 'carousel' && s.price_carousel ? s.price_carousel : a.key === 'fbpost' && s.price_fbpost ? s.price_fbpost : a.price) || a.price,
      available: v.available === false ? false : (a.showcase ? s.video_showcase === '1' : true) }; });
  return { plans, addons, video_showcase: { on: s.video_showcase === '1', items: VIDEO_SHOWCASE }, sponsor_levels: SPONSOR_LEVELS, platforms: SOCIAL_PLATFORMS,
    billing_note: 'December 2026 is our public testing month. No subscription invoices will be issued before January 1, 2027. Paid listings submitted during December are reviewed and reserved. Billing begins only after approval and confirmation. Nothing is automatically charged without your agreement.',
    founding_note: 'Approved Wisconsin businesses, creators and podcasts that reserve one of the first 50 paid spots keep the displayed founding rate while continuously subscribed. If the subscription ends, the founding rate ends.',
    oos_note: 'Out-of-state prices are the regular prices. December is the free public testing month; billing begins only after approval and confirmation, on or after January 1, 2027. Out-of-state listings are not Founding Partners.',
    change_note: 'Prices may change as Wisconsin Outdoors grows. Current members get at least 30 days\' notice by email, and founding rates stay locked while continuously subscribed.' };
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. DUPLICATES AND MERGES
// ---------------------------------------------------------------------------------------------------------------------
const STOP = /\b(the|inc|llc|co|company|corp|ltd|and|&|of)\b/g;
export const normName = (t) => String(t || '').toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(STOP, ' ').replace(/\s+/g, ' ').trim();
const domainOf = (u) => { if (!u) return ''; try { return new URL(/^https?:/i.test(u) ? u : 'https://' + u).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const digits = (p) => String(p || '').replace(/\D/g, '').slice(-10);
const normAddr = (a) => String(a || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\b(street)\b/g, 'st').replace(/\b(road)\b/g, 'rd').replace(/\b(avenue)\b/g, 'ave').replace(/\b(west)\b/g, 'w').replace(/\b(east)\b/g, 'e').replace(/\b(north)\b/g, 'n').replace(/\b(south)\b/g, 's').replace(/\s+/g, ' ').trim();
const km = (a, b) => { if (a.lat == null || b.lat == null) return 99; const R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLon = (b.lon - a.lon) * Math.PI / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLon / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
export const dedupeKey = (l) => normName(l.name) + '|' + (normAddr(l.address).split(' ').slice(0, 3).join(' ') || (l.lat != null ? l.lat.toFixed(3) + ',' + Number(l.lon).toFixed(3) : ''));
// Never name alone (20.B): a match needs the same name AND (address, phone, website, close coordinates or source id), or strong signals without the name.
export function sameBusiness(a, b) {
  if (a.source_ref && b.source_ref && a.source_ref === b.source_ref) return { match: true, why: 'same source id' };
  const n = normName(a.name) && normName(a.name) === normName(b.name);
  const nearlyName = n || (normName(a.name).length > 6 && (normName(a.name).includes(normName(b.name)) || normName(b.name).includes(normName(a.name))) && normName(b.name).length > 6);
  const phone = digits(a.phone) && digits(a.phone) === digits(b.phone);
  const site = domainOf(a.website) && domainOf(a.website) === domainOf(b.website) && !/facebook\.com$/.test(domainOf(a.website));
  const addr = normAddr(a.address) && normAddr(a.address) === normAddr(b.address);
  const close = km(a, b) < 0.25;
  if (nearlyName && (phone || site || addr || close)) return { match: true, why: [n ? 'same name' : 'similar name', phone && 'same phone', site && 'same website', addr && 'same address', close && 'within 250 m'].filter(Boolean).join(', ') };
  if (phone && site) return { match: true, why: 'same phone and website' };
  return { match: false };
}
export async function findDuplicates(db, x, { exclude = null } = {}) {
  const words = normName(x.name).split(' ').filter((w) => w.length > 3).slice(0, 2);
  if (!words.length && !digits(x.phone)) return [];
  const like = words.map(() => `lower(name) LIKE ?`).join(' AND ') || '1=0';
  const { results } = await db.prepare(`SELECT id,name,address,phone,website,lat,lon,source_ref,status,claimed,owner_locked FROM listings
      WHERE status!='merged' AND (${like} OR (phone IS NOT NULL AND ?!='' AND replace(replace(replace(replace(phone,'(',''),')',''),'-',''),' ','') LIKE ?)) LIMIT 40`)
    .bind(...words.map((w) => '%' + w + '%'), digits(x.phone), '%' + digits(x.phone)).all();
  return results.filter((r) => r.id !== exclude).map((r) => ({ ...r, ...sameBusiness(x, r) })).filter((r) => r.match);
}
// Merge one record into another without deleting anything (20.B): backup, move saves and claims, keep an alias so old links work.
export async function mergeListing(db, dupId, keepId, who = 'system', why = 'duplicate') {
  if (dupId === keepId) return { ok: false, error: 'Same record.' };
  const dup = await db.prepare(`SELECT * FROM listings WHERE id=?`).bind(dupId).first();
  const keep = await db.prepare(`SELECT * FROM listings WHERE id=?`).bind(keepId).first();
  if (!dup || !keep) return { ok: false, error: 'Not found.' };
  if (dup.status === 'merged') return { ok: true, already: true };
  const n = nowIso();
  const fill = ['website', 'phone', 'facebook', 'address', 'hours', 'description', 'lat', 'lon', 'town', 'county', 'logo_media_id', 'image_media_id'].filter((k) => (keep[k] == null || keep[k] === '') && dup[k] != null && dup[k] !== '');
  const st = [
    db.prepare(`INSERT INTO listing_backups (listing_id,data,why,created_at) VALUES (?,?,?,?)`).bind(dupId, JSON.stringify(dup), 'before merge into ' + keepId, n),
    db.prepare(`INSERT INTO listing_backups (listing_id,data,why,created_at) VALUES (?,?,?,?)`).bind(keepId, JSON.stringify(keep), 'before merge of ' + dupId, n),
    db.prepare(`INSERT OR REPLACE INTO listing_aliases (old_id,old_slug,new_id,merged_at,who) VALUES (?,?,?,?,?)`).bind(dupId, dup.slug || null, keepId, n, who),
    db.prepare(`UPDATE OR IGNORE favorites SET object_id=? WHERE object_type IN ('business','listing') AND object_id=?`).bind(keepId, dupId),
    db.prepare(`DELETE FROM favorites WHERE object_type IN ('business','listing') AND object_id=?`).bind(dupId),
    db.prepare(`UPDATE submissions SET data=json_set(data,'$.listing_id',?,'$.merged_from',?) WHERE kind IN ('claim','owner_change') AND json_extract(data,'$.listing_id')=?`).bind(keepId, dupId, dupId),
    db.prepare(`UPDATE accounts SET listing_id=? WHERE listing_id=? AND NOT EXISTS (SELECT 1 FROM accounts WHERE listing_id=?)`).bind(keepId, dupId, keepId),
    db.prepare(`UPDATE listings SET status='merged', merged_into=?, slug=NULL, private_notes=COALESCE(private_notes,'')||?, updated_at=? WHERE id=?`).bind(keepId, ` [Merged into ${keepId} on ${n.slice(0, 10)} by ${who}: ${why}]`, n, dupId),
    db.prepare(`INSERT INTO audit_log (who,action,target,detail,created_at) VALUES (?,?,?,?,?)`).bind(who, 'merge listing', dupId + ' -> ' + keepId, JSON.stringify({ why, filled: fill }), n),
  ];
  if (fill.length) st.push(db.prepare(`UPDATE listings SET ${fill.map((k) => k + '=?').join(',')}, updated_at=? WHERE id=?`).bind(...fill.map((k) => dup[k]), n, keepId));
  await db.batch(st);
  return { ok: true, filled: fill };
}
export async function aliasFor(db, idOrSlug) {
  try { return await db.prepare(`SELECT new_id FROM listing_aliases WHERE old_id=? OR old_slug=?`).bind(idOrSlug, idOrSlug).first(); } catch { return null; }
}

// ---------------------------------------------------------------------------------------------------------------------
// 3. ONE-TIME DATA STEPS (run when the schema version goes up; safe to run again)
// ---------------------------------------------------------------------------------------------------------------------
const POPPN_DESC = 'Popp\'N Productions is a Wisconsin-based media, creative consulting and digital systems company helping businesses, creators and community brands become more visible, trusted and memorable. Services include content and campaign strategy, video and commercial production, website and app planning, website development, digital systems, podcast and publishing support, brand visibility and long-term growth planning.';
const POPPN_SERVICES = [
  ['Creative consulting and project strategy', 'Plans that fit your business, budget and timeline.'],
  ['Website and app planning/development', 'Planning and building websites and apps.'],
  ['Website repairs, hosting and ongoing care', 'Fixes, hosting and care after launch.'],
  ['Video editing and commercial production', 'Editing and commercial video for your business.'],
  ['Content, visibility and brand campaigns', 'Campaigns that help people find and remember you.'],
  ['Podcast launch and media planning', 'Getting a show started and planned.'],
  ['Writing, proposals and publishing support', 'Help with writing, proposals and publishing.'],
  ['Custom digital workflows and systems', 'Digital systems built around how you work.'],
].map(([title, text]) => ({ title, text }));
SCHEMA_STEPS.push(async function seedPoppn(db) {
  const n = nowIso();
  // Seeded hidden (Melissa turns it on with the admin switch "Show Popp'N Productions"). Complete, Unclaimed, no owner account, not a Founding Partner. Oshkosh only (no street address).
  await db.prepare(`INSERT OR IGNORE INTO listings (id,name,category,town,county,lat,lon,website,description,source,status,claimed,plan,map_pin,services,links,origin,tagline,slug,created_at,updated_at)
     VALUES ('wo-poppn','Popp''N Productions','Media production, creative consulting and digital services','Oshkosh','Winnebago',44.02,-88.54,'https://poppnproductions.com',?,'manual','hidden',0,'growth','area',?,?,'admin',
     'Media, creative consulting and digital systems for Wisconsin businesses','poppn-productions',?,?)`)
    .bind(POPPN_DESC, JSON.stringify(POPPN_SERVICES), JSON.stringify([]), n, n).run();
  await db.prepare(`INSERT OR IGNORE INTO meta (k,v) VALUES ('poppn_contact','hello@poppnproductions.com')`).run();
});
SCHEMA_STEPS.push(async function mergeCritters(db) {
  const done = await db.prepare(`SELECT v FROM meta WHERE k='v271_critters_merge'`).first();
  if (done) return;
  const keep = await db.prepare(`SELECT id,name,address,phone,website,lat,lon FROM listings WHERE id='wo-critters'`).first();
  if (keep) {
    const { results } = await db.prepare(`SELECT id,name,address,phone,website,lat,lon,source_ref FROM listings WHERE id!='wo-critters' AND status!='merged' AND lower(name) LIKE '%critters%'`).all();
    for (const r of results) {
      const m = sameBusiness(keep, r);
      if (m.match || normName(r.name).startsWith('critters')) await mergeListing(db, r.id, 'wo-critters', 'v27.1 migration', 'duplicate Critters Wolf River Sports record (' + (m.why || 'same business name in Winneconne') + ')');
    }
  }
  await db.prepare(`INSERT OR IGNORE INTO meta (k,v) VALUES ('v271_critters_merge',?)`).bind(nowIso()).run();
});
SCHEMA_STEPS.push(async function sponsor716(db) {
  const done = await db.prepare(`SELECT v FROM meta WHERE k='v271_716_sponsor'`).first();
  if (done) return;
  const n = nowIso();
  // Public: "Community Sponsor". Private: $125 contributed in 2025 (date not confirmed yet), complimentary listing through at least Dec 8, 2027.
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO sponsors (id,name,tier,role_text,website,starts,ends,status,private_notes,created_at,updated_at)
       VALUES ('sp-716reaper','716 Reaper Lures','Community Sponsor','Community Sponsor','/business/716-reaper-lures',NULL,NULL,'active',
       'Contribution: $125 in 2025 (exact date to be confirmed by the owner). Amount stays private unless the business gives permission.',?,?)`).bind(n, n),
    db.prepare(`UPDATE listings SET comp=? WHERE id='wo-716reaper' AND (comp IS NULL OR comp='')`).bind(JSON.stringify({ by: 'owner', start: n.slice(0, 10), until: '2027-12-08', reason: 'private', extendable: true })),
    db.prepare(`INSERT INTO audit_log (who,action,target,detail,created_at) VALUES ('v27.1 migration','sponsor record','wo-716reaper',?,?)`).bind('Community Sponsor; private contribution $125 (2025); complimentary listing through at least 2027-12-08', n),
    db.prepare(`INSERT OR IGNORE INTO meta (k,v) VALUES ('v271_716_sponsor',?)`).bind(n),
  ]);
});

// Section 21.D: the Dec 12 "Tourist Grove" directory-outreach message is unverified. Mark it Suspicious; never reply or open its link.
SCHEMA_STEPS.push(async function touristGrove(db) {
  await db.prepare(`UPDATE submissions SET status='spam', flag='suspicious', private_note=COALESCE(private_note,'')||' Unverified directory outreach (Section 21.D). Do not reply, click its link or share credentials.'
     WHERE (lower(data) LIKE '%tourist grove%' OR lower(data) LIKE '%touristgrove%') AND COALESCE(flag,'')!='suspicious'`).run();
});

// ---------------------------------------------------------------------------------------------------------------------
// 4. EMAIL OUTBOX (20.I): every alert is recorded, retried on temporary failures, never sent twice
// ---------------------------------------------------------------------------------------------------------------------
export async function queueEmail(env, { kind = 'other', to, subject, body, dedupe = null }) {
  const db = env.DB, n = nowIso();
  if (!isEmail(to)) return { ok: false };
  const key = dedupe || null;
  const r = await db.prepare(`INSERT OR IGNORE INTO outbox (kind,to_addr,subject,body,dedupe,status,created_at,next_attempt) VALUES (?,?,?,?,?,'queued',?,?) RETURNING id`)
    .bind(kind, to, clean(subject, 200), String(body || '').slice(0, 20000), key, n, n).first();
  if (!r) return { ok: true, duplicate: true };
  return deliver(env, r.id);
}
async function deliver(env, id) {
  const db = env.DB, row = await db.prepare(`SELECT * FROM outbox WHERE id=?`).bind(id).first();
  if (!row || row.status === 'sent') return { ok: true };
  let ok = false, err = null;
  try { const r = await sendEmail(env, { to: row.to_addr, subject: row.subject, text: row.body, kind: row.kind, who: 'outbox' }); ok = !!(r && r.ok !== false); err = r && r.error || null; }
  catch (e) { err = String(e.message || e).slice(0, 200); }
  const tries = row.tries + 1, n = nowIso();
  const next = ok ? null : tries >= 5 ? null : new Date(Date.now() + 5 * 60e3 * 2 ** tries).toISOString();
  await db.prepare(`UPDATE outbox SET status=?, tries=?, last_error=?, last_attempt=?, next_attempt=?, sent_at=? WHERE id=?`)
    .bind(ok ? 'sent' : tries >= 5 ? 'failed' : 'retry', tries, ok ? null : (err || 'email is not set up yet'), n, next, ok ? n : null, id).run();
  return { ok };
}
export async function processOutbox(env, max = 20) {
  const { results } = await env.DB.prepare(`SELECT id FROM outbox WHERE status IN ('queued','retry') AND (next_attempt IS NULL OR next_attempt<=?) ORDER BY id LIMIT ?`).bind(nowIso(), max).all();
  let sent = 0; for (const r of results) { const x = await deliver(env, r.id); if (x.ok) sent++; }
  return { tried: results.length, sent };
}

// ---------------------------------------------------------------------------------------------------------------------
// 5. AI HELPERS (21.E / 21.L) — provider-neutral, server-only, owner kill switch, usage limits, every call logged
// ---------------------------------------------------------------------------------------------------------------------
// Two ways to connect, both set by Melissa in Cloudflare (never in this code or the browser):
//   a) env.AI = a Cloudflare Workers AI binding (no outside key). Model: env.AI_MODEL or a small default.
//   b) env.AI_ENDPOINT + env.AI_KEY (+ env.AI_MODEL, optional env.AI_HEADERS JSON, env.AI_FORMAT 'chat' | 'messages') = any outside provider.
// Switching providers later only changes those settings, not the site.
export const AI_HELPERS = {
  trip: 'Trip helper (members)', write: 'Writing helper (members)', moderation: 'Moderation scoring', directory: 'Directory steward',
  seo: 'SEO steward', support: 'Support triage', health: 'Site health', business: 'Business auto-reply',
};
export function aiProvider(env) {
  if (env && env.AI_ENDPOINT && env.AI_KEY) return { kind: 'endpoint', model: env.AI_MODEL || 'default' };
  if (env && env.AI && typeof env.AI.run === 'function') return { kind: 'workers-ai', model: env.AI_MODEL || '@cf/meta/llama-3.1-8b-instruct' };
  return null;
}
export async function aiStatus(env, s) {
  s = s || await getSettings(env.DB);
  const day = nowIso().slice(0, 10);
  const used = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ai_calls WHERE created_at>=?`).bind(day).first().catch(() => ({ n: 0 }));
  const p = aiProvider(env);
  return { connected: !!p, provider: p ? p.kind : null, model: p ? p.model : null, enabled: s.ai_enabled === '1', killed: s.ai_kill === '1',
    member_helpers: s.ai_member_helpers === '1', business_replies: s.ai_business_replies === '1', used_today: used ? used.n : 0, daily_cap: Number(s.ai_daily_cap || 400), user_daily: Number(s.ai_user_daily || 15) };
}
// Returns { text } from the model, or { text: null, reason } when AI is off, over the limit or not connected (callers then use the plain fallback).
export async function aiCall(env, { helper, system, prompt, account = null, who = null, maxTokens = 500 }) {
  const db = env.DB, s = await getSettings(db), st = await aiStatus(env, s);
  if (!st.connected) return { text: null, reason: 'not connected' };
  if (st.killed || !st.enabled) return { text: null, reason: 'switched off' };
  if (st.used_today >= st.daily_cap) return { text: null, reason: 'daily limit reached' };
  if (account) {
    const mine = await db.prepare(`SELECT COUNT(*) AS n FROM ai_calls WHERE account_id=? AND created_at>=?`).bind(account, nowIso().slice(0, 10)).first();
    if (mine.n >= st.user_daily) return { text: null, reason: 'You have used today\'s helper limit. Try again tomorrow.' };
  }
  const p = aiProvider(env), t0 = Date.now();
  let text = null, error = null;
  try {
    if (p.kind === 'workers-ai') {
      const r = await env.AI.run(p.model, { messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }], max_tokens: maxTokens });
      text = r && (r.response || (r.result && r.result.response)) || null;
    } else {
      let extra = {}; try { extra = JSON.parse(env.AI_HEADERS || '{}'); } catch {}
      const fmt = env.AI_FORMAT === 'messages' ? 'messages' : 'chat';
      const payload = fmt === 'messages'
        ? { model: p.model, max_tokens: maxTokens, system, messages: [{ role: 'user', content: prompt }] }
        : { model: p.model, max_tokens: maxTokens, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }] };
      const headers = { 'content-type': 'application/json', ...extra };
      if (!Object.keys(extra).some((k) => /key|authorization/i.test(k))) headers.authorization = 'Bearer ' + env.AI_KEY;
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 25000);
      const r = await fetch(env.AI_ENDPOINT, { method: 'POST', headers, body: JSON.stringify(payload), signal: ctl.signal }).finally(() => clearTimeout(timer));
      const j = await r.json().catch(() => null);
      if (!r.ok) throw new Error('provider error ' + r.status);
      text = fmt === 'messages' ? (j && Array.isArray(j.content) ? j.content.map((c) => c.text || '').join('') : null) : (j && j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || null;
    }
  } catch (e) { error = String(e.message || e).slice(0, 200); }
  try {
    await db.prepare(`INSERT INTO ai_calls (helper,account_id,who,provider,model,input_chars,output_chars,ms,ok,error,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(helper, account, who, p.kind, p.model, (system || '').length + (prompt || '').length, (text || '').length, Date.now() - t0, text ? 1 : 0, error, nowIso()).run();
  } catch {}
  return text ? { text: String(text).trim() } : { text: null, reason: error || 'no answer' };
}
export async function saveDraft(db, { helper, object_type, object_id, title, draft, score = null }) {
  const id = randomId('ad_', 12);
  await db.prepare(`INSERT INTO ai_drafts (id,helper,object_type,object_id,title,draft,score,status,created_at) VALUES (?,?,?,?,?,?,?,'waiting',?)`)
    .bind(id, helper, object_type || null, object_id || null, clean(title, 200), typeof draft === 'string' ? draft : JSON.stringify(draft), score, nowIso()).run();
  return id;
}
// Moderation scoring (rules first, AI second). Returns a 0-1 risk score and reasons. It only ADVISES: a person decides.
const SCAM = /\b(wire transfer|gift ?cards?|crypto|bitcoin|western union|cash ?app me|dm me for (price|deal)|guaranteed (income|profit)|act now|limited time|click (here|this link)|verify your account|free money|whatsapp)\b/i;
export function ruleScore(text) {
  const t = String(text || ''), reasons = [];
  let score = 0;
  const probs = contentProblems(t) || [];
  for (const p of (Array.isArray(probs) ? probs : [probs])) if (p) { score += 0.3; reasons.push(typeof p === 'string' ? p : (p.reason || p.label || 'flagged words')); }
  if (SCAM.test(t)) { score += 0.5; reasons.push('looks like a scam or spam offer'); }
  const links = linksIn(t); if (links.length > 2) { score += 0.2; reasons.push(links.length + ' links'); }
  if (/(.)\1{7,}/.test(t) || (t.length > 40 && t === t.toUpperCase() && /[A-Z]/.test(t))) { score += 0.15; reasons.push('shouting or repeated characters'); }
  return { score: Math.min(1, Math.round(score * 100) / 100), reasons };
}

// ---------------------------------------------------------------------------------------------------------------------
// 6. ONE GLOBAL SEARCH (19.3, 21.N.4)
// ---------------------------------------------------------------------------------------------------------------------
export const ACTIVITIES = [
  ['fishing', 'Fishing', '🎣'], ['ice-fishing', 'Ice fishing', '🧊'], ['hunting', 'Hunting', '🦌'], ['boating', 'Boating & launches', '🚤'], ['paddling', 'Paddling', '🛶'],
  ['camping', 'Camping', '🏕️'], ['hiking', 'Hiking & trails', '🥾'], ['biking', 'Biking', '🚴'], ['atv', 'ATV & UTV', '🛻'], ['snowmobile', 'Snowmobiling', '🛷'],
  ['parks', 'State parks', '🌲'], ['wildlife', 'Wildlife watching', '🦅'], ['archery', 'Archery & ranges', '🏹'], ['kids', 'Kids & families', '🧒'], ['accessible', 'Accessible outdoors', '♿'],
];
export const TOOLS = [
  ['near-me', 'Near me today', '📍'], ['this-weekend', 'This weekend in Wisconsin', '📅'], ['road-trip', 'Road-trip planner', '🛣️'], ['trips', 'Saved trip board', '🗺️'],
  ['conditions', 'Outdoor conditions', '🌡️'], ['packing', 'Packing checklist', '🎒'], ['family', 'Family & kids finder', '🧒'], ['accessible', 'Veterans, adaptive & accessible finder', '♿'], ['dnr', 'DNR & licensing links', '📜'],
];
const LAYER_ACT = { launch: 'boating', boat: 'boating', fishing: 'fishing', pier: 'fishing', campground: 'camping', camp: 'camping', trail: 'hiking', trailhead: 'hiking', park: 'parks',
  hunting: 'hunting', public: 'hunting', range: 'archery', shooting: 'archery', canoe: 'paddling', paddle: 'paddling', atv: 'atv', snowmobile: 'snowmobile' };
export const activityOfLayer = (layer) => { const l = String(layer || '').toLowerCase(); for (const k of Object.keys(LAYER_ACT)) if (l.includes(k)) return LAYER_ACT[k]; return null; };
export async function search(db, q, { limit = 6 } = {}) {
  const term = clean(q, 80).toLowerCase().trim();
  if (term.length < 2) return { q: term, groups: [] };
  const like = '%' + term.replace(/[%_]/g, '') + '%';
  const [biz, places, events, posts, people] = await Promise.all([
    db.prepare(`SELECT id,name,category,town,county,slug,claimed,plan FROM listings WHERE status='published' AND (lower(name) LIKE ? OR lower(category) LIKE ? OR lower(town) LIKE ? OR lower(county) LIKE ?)
      ORDER BY (lower(name) LIKE ?) DESC, (plan!='free') DESC, name LIMIT ?`).bind(like, like, like, like, term + '%', limit).all(),
    db.prepare(`SELECT id,name,layer,county,lat,lon FROM places WHERE status='published' AND (lower(name) LIKE ? OR lower(layer) LIKE ? OR lower(county) LIKE ?) ORDER BY (lower(name) LIKE ?) DESC, name LIMIT ?`).bind(like, like, like, term + '%', limit).all(),
    db.prepare(`SELECT id,title,starts,town,county,category,admission FROM events WHERE status='published' AND COALESCE(ends,starts)>=? AND (lower(title) LIKE ? OR lower(town) LIKE ? OR lower(county) LIKE ? OR lower(category) LIKE ?)
      ORDER BY starts LIMIT ?`).bind(nowIso().slice(0, 10), like, like, like, like, limit).all(),
    db.prepare(`SELECT p.id,p.body,p.author,p.county,p.category,p.created_at FROM posts p WHERE p.status='published' AND COALESCE(p.visibility,'public')='public' AND p.deleted_at IS NULL AND (lower(p.body) LIKE ? OR lower(p.county) LIKE ? OR lower(p.category) LIKE ?)
      ORDER BY p.created_at DESC LIMIT ?`).bind(like, like, like, limit).all().catch(() => ({ results: [] })),
    db.prepare(`SELECT id,name,type,handle,county FROM accounts WHERE status='active' AND type IN ('creator','podcast') AND (lower(name) LIKE ? OR lower(handle) LIKE ?) LIMIT ?`).bind(like, like, limit).all().catch(() => ({ results: [] })),
  ]);
  const counties = WI_COUNTIES.filter((c) => c.toLowerCase().includes(term.replace(/\s*county$/, ''))).slice(0, 4).map((c) => ({ id: slugify(c), title: c + ' County', url: '/county/' + slugify(c) + '-county', icon: '📍' }));
  const acts = ACTIVITIES.filter(([k, n]) => n.toLowerCase().includes(term) || k.includes(term)).slice(0, 4).map(([k, n, i]) => ({ id: k, title: n, url: '/explore/' + k, icon: i }));
  const tools = TOOLS.filter(([k, n]) => n.toLowerCase().includes(term) || k.includes(term)).slice(0, 3).map(([k, n, i]) => ({ id: k, title: n, url: k === 'dnr' ? '/dnr-licensing' : '/tools/' + k, icon: i }));
  const groups = [
    { key: 'places', label: 'Places & access points', items: places.results.map((p) => ({ id: p.id, title: p.name, sub: [p.layer, p.county && p.county + ' County'].filter(Boolean).join(' · '), url: '/maps?place=' + encodeURIComponent(p.id), icon: '📍' })) },
    { key: 'activities', label: 'Activities', items: acts },
    { key: 'counties', label: 'Counties', items: counties },
    { key: 'businesses', label: 'Businesses', items: biz.results.map((b) => ({ id: b.id, title: b.name, sub: [b.category, b.town].filter(Boolean).join(' · ') + (b.claimed ? '' : ' · Unclaimed'), url: '/business/' + (b.slug || b.id), icon: '🏪' })) },
    { key: 'events', label: 'Events', items: events.results.map((e) => ({ id: e.id, title: e.title, sub: [String(e.starts).slice(0, 10), e.town || e.county].filter(Boolean).join(' · '), url: '/events/' + encodeURIComponent(e.id), icon: '📅' })) },
    { key: 'posts', label: 'Community posts', items: posts.results.map((p) => ({ id: p.id, title: String(p.body).slice(0, 80), sub: p.author + (p.county ? ' · ' + p.county : ''), url: '/post/' + p.id, icon: '💬' })) },
    { key: 'creators', label: 'Creators & podcasts', items: people.results.map((a) => ({ id: a.id, title: a.name, sub: a.type === 'podcast' ? 'Podcast' : 'Creator', url: a.handle ? '/u/' + a.handle : '/creators', icon: a.type === 'podcast' ? '🎙️' : '🎬' })) },
    { key: 'tools', label: 'Tools & official resources', items: tools },
  ];
  return { q: term, groups, total: groups.reduce((a, g) => a + g.items.length, 0) };
}

// ---------------------------------------------------------------------------------------------------------------------
// 7. BADGES (21.N.7): only from admin records (sponsor dates, paid Founding plans, staff permissions); Veteran is opt-in
// ---------------------------------------------------------------------------------------------------------------------
export const BADGE_KINDS = { veteran: '🎖️ Veteran', sponsor: '🤝 Sponsor', supporter: '💚 Supporter', founding: '🏅 Founding Partner', staff: '🛡️ Staff', moderator: '🛡️ Moderator', mentor: '🎣 Mentor', community: '⭐ Community Good' };
export async function badgesFor(db, ids) {
  const out = {}; ids = [...new Set((ids || []).filter(Boolean))].slice(0, 200);
  if (!ids.length) return out;
  const q = ids.map(() => '?').join(','), today = nowIso().slice(0, 10);
  const add = (id, kind, label) => { (out[id] = out[id] || []); if (!out[id].some((b) => b.kind === kind)) out[id].push({ kind, label }); };
  try {
    const { results: b } = await db.prepare(`SELECT account_id,kind,label,verified FROM badges WHERE status='active' AND account_id IN (${q}) AND (starts IS NULL OR starts<=?) AND (ends IS NULL OR ends>=?)`).bind(...ids, today, today).all();
    for (const r of b) add(r.account_id, r.kind, r.kind === 'veteran' ? (r.verified ? '🎖️ Veteran (verified)' : '🎖️ Veteran (self-identified)') : (r.label || BADGE_KINDS[r.kind] || r.kind));
    const { results: f } = await db.prepare(`SELECT id,founding_no FROM accounts WHERE id IN (${q}) AND founding=1 AND billing NOT IN ('comped','free','never')`).bind(...ids).all();
    for (const r of f) add(r.id, 'founding', '🏅 Founding Partner' + (r.founding_no ? ' #' + r.founding_no : ''));
  } catch (e) { /* tables not ready */ }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// 8. SYSTEM HEALTH (21.N.3)
// ---------------------------------------------------------------------------------------------------------------------
export async function systemHealth(env) {
  const db = env.DB, s = await getSettings(db), day = new Date(Date.now() - 86400e3).toISOString();
  const one = async (sql, ...b) => { try { return await db.prepare(sql).bind(...b).first(); } catch { return null; } };
  const [mail, out, reset, media, run, lastOk, places, listings, cron, ai] = await Promise.all([
    one(`SELECT SUM(ok=1) AS ok, SUM(ok=0) AS bad, MAX(created_at) AS last FROM sent_emails WHERE created_at>=?`, day),
    one(`SELECT SUM(status='failed') AS failed, SUM(status IN ('queued','retry')) AS waiting FROM outbox`),
    one(`SELECT COUNT(*) AS n, SUM(used=1) AS used FROM reset_tokens WHERE created_at>=?`, day),
    one(`SELECT COUNT(*) AS n, SUM(size) AS bytes FROM media`),
    one(`SELECT scope, status, error, finished FROM import_runs ORDER BY id DESC LIMIT 1`),
    one(`SELECT scope, finished, added, updated FROM import_runs WHERE status IN ('completed','zero','partial') ORDER BY id DESC LIMIT 1`),
    one(`SELECT COUNT(*) AS n, MAX(last_checked) AS fresh FROM places WHERE status='published'`),
    one(`SELECT COUNT(*) AS n, SUM(claimed=1) AS claimed FROM listings WHERE status='published'`),
    one(`SELECT v FROM meta WHERE k='cron_last'`),
    aiStatus(env, s).catch(() => null),
  ]);
  let circuit = {}; try { circuit = JSON.parse(s.import_circuit || '{}'); } catch {}
  const items = [
    { key: 'database', label: 'Database', ok: true, detail: (listings ? listings.n : 0) + ' published listings, ' + (places ? places.n : 0) + ' map places' },
    { key: 'email', label: 'Email alerts', ok: !!(env.EMAIL || env.ALERTS || env.RESEND_API_KEY) && !(out && out.failed), warn: !(env.EMAIL || env.ALERTS || env.RESEND_API_KEY),
      detail: (env.EMAIL || env.ALERTS || env.RESEND_API_KEY) ? `${mail && mail.ok || 0} sent, ${mail && mail.bad || 0} failed in 24 h; ${out && out.waiting || 0} waiting to retry, ${out && out.failed || 0} gave up` : 'Not connected yet. Every item still waits in the admin.' },
    { key: 'reset', label: 'Password reset', ok: !!(env.EMAIL || env.RESEND_API_KEY), warn: !(env.EMAIL || env.RESEND_API_KEY), detail: (reset ? reset.n : 0) + ' reset links sent in 24 h, ' + (reset ? reset.used || 0 : 0) + ' used' },
    { key: 'storage', label: 'Photo storage', ok: true, detail: (media ? media.n : 0) + ' files, ' + Math.round(((media && media.bytes) || 0) / 1048576) + ' MB' },
    { key: 'importer', label: 'Business & place importer', ok: !(circuit.open_until && circuit.open_until > nowIso()) && !(run && run.status === 'failed'), warn: s.import_paused === '1',
      detail: (s.import_paused === '1' ? 'Paused by the owner. ' : '') + (circuit.open_until && circuit.open_until > nowIso() ? 'Resting after repeated failures until ' + circuit.open_until.slice(0, 16).replace('T', ' ') + ' UTC. ' : '') +
        (lastOk ? 'Last success: ' + lastOk.scope + ' County, ' + String(lastOk.finished || '').slice(0, 16).replace('T', ' ') + ' UTC (' + (lastOk.added || 0) + ' added, ' + (lastOk.updated || 0) + ' updated)' : 'No successful run yet') },
    { key: 'maps', label: 'Map data', ok: (places && places.n > 0), detail: (places ? places.n : 0) + ' places; newest check ' + (places && places.fresh ? String(places.fresh).slice(0, 10) : 'none') },
    { key: 'jobs', label: 'Scheduled jobs', ok: !!(cron && cron.v && Date.now() - Date.parse(cron.v) < 3 * 3600e3), warn: !(cron && cron.v), detail: cron && cron.v ? 'Last ran ' + cron.v.slice(0, 16).replace('T', ' ') + ' UTC' : 'Has not run yet (runs every hour once deployed)' },
    { key: 'ai', label: 'AI helpers', ok: !!(ai && ai.connected && !ai.killed), warn: !(ai && ai.connected) || (ai && ai.killed),
      detail: !ai ? 'Unknown' : !ai.connected ? 'Not connected. Rule-based helpers are running instead.' : ai.killed ? 'Switched OFF by the owner (kill switch).' : `${ai.provider} · ${ai.used_today} of ${ai.daily_cap} calls used today` },
  ];
  return { ok: true, checked: nowIso(), items };
}

// ---------------------------------------------------------------------------------------------------------------------
// 9. IMPORTER CIRCUIT BREAKER (20.D): after 5 failed runs in a row the importer rests (1 day, then longer, up to a week),
// one alert when it fails, one when it recovers. Nightly and off-peak by default.
// ---------------------------------------------------------------------------------------------------------------------
export function importAllowedNow(s, d = new Date()) {
  if (s.import_paused === '1') return { ok: false, why: 'paused' };
  let c = {}; try { c = JSON.parse(s.import_circuit || '{}'); } catch {}
  if (c.open_until && c.open_until > d.toISOString()) return { ok: false, why: 'resting' };
  if ((s.import_schedule || 'nightly') === 'nightly') {
    const hr = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', hour: 'numeric', hourCycle: 'h23' }).format(d));
    if (hr < 1 || hr > 4) return { ok: false, why: 'off-peak only (1–5 a.m. Central)' };
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(d);
    if (s.import_last_day === today) return { ok: false, why: 'already ran tonight' };
  }
  return { ok: true };
}
export async function recordImportOutcome(env, status, error) {
  const db = env.DB, s = await getSettings(db);
  let c = {}; try { c = JSON.parse(s.import_circuit || '{}'); } catch {}
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());
  const n = nowIso(), set = (k, v) => db.prepare(`INSERT OR REPLACE INTO settings (k,v) VALUES (?,?)`).bind(k, v);
  const st = [set('import_last_day', today)];
  if (status === 'failed') {
    c.fails = (c.fails || 0) + 1; c.last_error = String(error || '').slice(0, 200);
    if (c.fails >= 5 && !(c.open_until && c.open_until > n)) {
      c.opened = (c.opened || 0) + 1; c.open_until = new Date(Date.now() + Math.min(7, 2 ** (c.opened - 1)) * 86400e3).toISOString();
      if (!c.alerted) { c.alerted = true; await queueEmail(env, { kind: 'alert import', to: (s.notify_email || 'wisconsinoutdoors88@gmail.com').split(/[,\s;]+/)[0], dedupe: 'import-fail-' + n.slice(0, 10),
        subject: 'Wisconsin Outdoors: the business importer is resting after repeated failures',
        body: `The county importer failed ${c.fails} times in a row, so it paused itself until ${c.open_until.slice(0, 16).replace('T', ' ')} UTC instead of hammering the free map servers.\n\nLast problem: ${c.last_error}\n\nNothing else on the site is affected. You can resume it any time in Admin > Import & Maps. You'll get one more email when it works again.` }); }
    }
  } else if (status) {
    const wasDown = c.alerted;
    c = { fails: 0, last_ok: n };
    if (wasDown) await queueEmail(env, { kind: 'alert import', to: (s.notify_email || 'wisconsinoutdoors88@gmail.com').split(/[,\s;]+/)[0], dedupe: 'import-ok-' + n.slice(0, 13),
      subject: 'Wisconsin Outdoors: the business importer is working again', body: 'The county importer finished a run successfully, so it is back on its normal nightly schedule. No action needed.' });
  }
  st.push(set('import_circuit', JSON.stringify(c)));
  await db.batch(st);
  return c;
}

// ---------------------------------------------------------------------------------------------------------------------
// 10. PASSWORD RESET LINK (20.A): used by Forgot Password AND by the admin's "Send password reset". Nobody ever sees a password.
// ---------------------------------------------------------------------------------------------------------------------
export async function sendResetLink(env, a, origin, who = 'member') {
  const tok = randomId('', 40), n = new Date();
  await env.DB.batch([
    env.DB.prepare(`UPDATE reset_tokens SET used=1, used_at=? WHERE account_id=? AND used=0`).bind(n.toISOString(), a.id),
    env.DB.prepare(`INSERT INTO reset_tokens (hash,account_id,expires,used,created_at) VALUES (?,?,?,0,?)`).bind(await sha256(tok), a.id, new Date(n.getTime() + 3600e3).toISOString(), n.toISOString()),
    env.DB.prepare(`INSERT INTO audit_log (who,action,target,detail,created_at) VALUES (?,?,?,?,?)`).bind(who, 'password reset link sent', a.number || a.id, null, n.toISOString()),
  ]);
  const site = /^https:\/\/(www\.)?wisconsin-outdoors\.com$|^https:\/\/[a-z0-9-]+\.poppnproductions\.workers\.dev$|^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin) ? origin : 'https://wisconsin-outdoors.com';
  return sendEmail(env, { to: a.email, kind: 'password reset', who, subject: 'Reset your Wisconsin Outdoors password',
    text: `Hi ${a.name},\n\nSomeone asked to reset the password for your Wisconsin Outdoors account. If it was you, open this link within 1 hour to choose a new password:\n\n${site}/reset?t=${tok}\n\nThe link works once. If it wasn't you, ignore this email: your password stays the same.\n\nWisconsin Outdoors` });
}
