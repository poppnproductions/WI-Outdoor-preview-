// Wisconsin Outdoors: PUBLIC website worker.
// Serves the website files from /public and a small public API under /api/.
// There is NO admin code in this worker. The private admin is a separate worker (see /admin).

import {
  ensureSchema, json, nowIso, refCode, randomId, sha256, clean, cleanUrl, isEmail, getSettings,
  PUBLIC_LISTING_COLS, upcomingSlots, slotFromKey, weekSlotFor, monthSlotFor,
  ACCOUNT_TYPES, PLANS, planKey, createAccount, isBlocked, hashPassword, checkPassword, passwordProblem, planLimits, FORUM_BOARDS, TEMPLATES, THEMES, isGrowthPlan, emailOn, sendEmail, humanCheck, notifyOwner,
  STYLE_OPTIONS, cleanStyle, BOTM_PRODUCTS, galleryRoom, allLinks, cleanLinks, ensureSlugs, slugify,
  WI_COUNTIES, US_STATES, wiCounty, publicPlace, outsideUS, CONTENT_ITEMS,
  FOUNDING_WHERE, BILLING_STARTS, PLAN_PRICES, planPrice, centralDay, rotationEligible, rotationOrder, turnstileOn, verifyTurnstile, countSecurity,
  decide, recordDecision, isDuplicate, trustLevel, contentProblems,
} from '../../shared/core.js';
import { sitemap, robots } from './seo.js';
import { renderPage } from './pages.js';
import { adminMount } from './adminmount.js';
import { makeV28, registerV28Schema, publishedCms, activeAds, publicPlans, agentLog, carryOverLiveContent, STATIC_MEDIA } from './v28.js';
registerV28Schema();
import { isStaging, previewGate, stagingHeaders, cloneTick, cloneDone } from './staging.js';
import { makeSocial, socialTsAction } from './social.js';
import { makeApp271 } from './app271.js';
import { catalog, ACTIVITIES, TOOLS, aliasFor, aiStatus, sendResetLink } from '../../shared/v271.js';

const KINDS = {
  // kind: [label, fields that must be filled]
  feedback: ['Website feedback', ['message']],
  event: ['Event submission', ['title', 'date', 'where']],
  certificate: ['Certificate request', ['child_first_name', 'achievement', 'parent_email', 'is_parent']],
  veteran: ['Veteran nomination', ['veteran_name', 'permission']],
  volunteer: ['Volunteer sign-up', ['name', 'email', 'consent']],
  owner_change: ['Listing change waiting for review', ['listing_id']],
  sponsor: ['Sponsorship', ['name', 'email']],
  advertise: ['Ad request', ['business', 'name', 'email']],
  listing: ['New listing', ['name', 'email']],
  claim: ['Listing claim', ['listing_id', 'name', 'email', 'proof']],
  correction: ['Listing correction', ['listing_id', 'details']],
  removal: ['Removal request', ['listing_id', 'reason']],
  business_message: ['Message for a business', ['listing_id', 'message', 'email']],
  poppn: ["Popp'N Productions request", ['name', 'email']],
  buckfever: ['BuckFever', ['name', 'email']],
  creator: ['Creator / podcast', ['name', 'email']],
  general: ['General message', ['message']],
  notify: ['Tell me when accounts open', ['email']],
  decal: ['Decal order request', ['name', 'email']],
  supporter: ['Supporter membership request ($5/mo or $50/yr)', ['name', 'email', 'agree']],
  // Someone wants a post shared on the Wisconsin Outdoors Facebook page. Needs consent + typed signature.
  fbpost: ['Post for our Facebook page', ['name', 'email', 'post_text', 'consent_rights', 'consent_use', 'signature']],
  registration: ['New registration', ['name']],
};

const MAX_BODY = 20000;          // characters of form data
const MAX_PHOTO = 1500000;       // bytes per photo (the page shrinks photos before sending)
const MAX_PHOTOS = 6;
const MAX_VIDEO = 30 * 1024 * 1024; // 30 MB per video (about 30 seconds of phone video); keeps the free Worker inside its memory limit
const CHUNK = 1800000;              // bytes per stored piece of a video
const VIDEO_TYPES = /^video\/(mp4|quicktime|webm|x-m4v)$/;

export default {
  async fetch(req, env, ctx) {
    if (isStaging(env)) {
      const g = await previewGate(req, env); if (g) return g;
      if (env.PROD_SRC && !(await cloneDone(env))) {
        return new Response('<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="30"><title>Preparing preview</title><body style="font:16px system-ui;padding:24px;max-width:520px;margin:auto"><h1 style="font-size:22px">Copying the live data safely…</h1><p>The V28 preview is making its copy of the real Wisconsin Outdoors data. This page refreshes by itself. It usually takes a few minutes.</p>', { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex', 'retry-after': '30' } });
      }
      return stagingHeaders(await handle(req, env, ctx));
    }
    return handle(req, env, ctx);
  },
  async scheduled(event, env, ctx) {
    if (isStaging(env) && env.PROD_SRC && !(await cloneDone(env))) {
      for (let i = 0; i < 6; i++) { const r = await cloneTick(env); console.log('clone', r); if (r === 'done' || /^verified/.test(r)) break; }
      return;
    }
  },
};

async function handle(req, env, ctx) {
  {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        if (!env.DB) return json({ ok: false, error: 'The database is not connected yet.' }, 503);
        await ensureSchema(env.DB);
        return await api(req, env, url, ctx);
      } catch (e) {
        console.error(e);
        return json({ ok: false, error: 'Something went wrong on our side. Please try again, or email wisconsinoutdoors88@gmail.com.' }, 500);
      }
    }
    if (url.pathname.startsWith('/media/')) return media(req, env, url);
    if (url.pathname === '/robots.txt') return robots();
    if (url.pathname === '/sitemap.xml') {
      if (!env.DB) return new Response('Not ready', { status: 503 });
      try { await ensureSchema(env.DB); return await sitemap(env); } catch (e) { console.error('sitemap', e); return new Response('Not ready', { status: 503 }); }
    }
    if (/^\/admin(\/|$)/i.test(url.pathname)) return adminMount(req, env, ctx, url);
    // V28: every page address (no file extension) gets a real server-rendered page; files come from ASSETS.
    if (req.method === 'GET' && !/\.[a-z0-9]{2,5}$/i.test(url.pathname) && !url.pathname.startsWith('/api/') && env.DB) {
      if (/^\/(portal)(\/|$)/i.test(url.pathname)) return Response.redirect(url.origin + '/', 302);
      try { await ensureSchema(env.DB); } catch (e) { console.error('schema', e); }
      try { ctx.waitUntil(carryOverLiveContent(env)); } catch {}
      try { return await renderPage(req, env, url); } catch (e) {
        console.error('page', e);
        // Never a blank screen: show a simple page that reloads itself.
        return new Response(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Wisconsin Outdoors</title><body style="font:18px system-ui;padding:40px 16px;text-align:center"><h1>Wisconsin Outdoors</h1><p>The page is loading. One moment…</p><p><a href="${url.pathname}">Tap here if it doesn't open</a></p><script>setTimeout(()=>location.reload(),2500)</script>`, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'retry-after': '3' } });
      }
    }
    return env.ASSETS.fetch(req);
  }
}

// Which "are you human" action each protected request must carry. One token = one action, used once.
const SUBMIT_ACTION = { claim: 'claim', event: 'event', volunteer: 'volunteer', feedback: 'feedback', general: 'feedback',
  listing: 'listing', correction: 'listing', removal: 'listing', business_message: 'listing' };
function tsAction(p, m) {
  if (m === 'GET' || m === 'HEAD' || m === 'DELETE') return null;
  const sa = socialTsAction(p, m); if (sa !== undefined) return sa;               // reading, or removing your own item (needs your sign-in)
  if (p === '/api/logout' || p === '/api/save' || p === '/api/me/terms' || /\/like$/.test(p)) return null; // your own likes/saves (sign-in required)
  if (p === '/api/register') return 'register';
  if (p === '/api/login') return 'login';
  if (p === '/api/password/forgot' || p === '/api/password/reset') return 'password';
  if (p === '/api/posts') return 'post';
  if (/^\/api\/posts\/[^/]+\/comments$/.test(p) || /^\/api\/comments\//.test(p)) return 'comment';
  if (p === '/api/forums/topics') return 'topic';
  if (/\/replies$/.test(p)) return 'reply';
  if (p === '/api/upload') return 'upload';
  if (p === '/api/report') return 'report';
  if (p === '/api/ad-request' || p === '/api/campaigns' || p === '/api/veterans') return 'inquiry';
  if (p === '/api/submit') return 'submit';
  return 'account';
}
async function humanGate(req, env, p, m) {
  let action = tsAction(p, m);
  if (!action || !turnstileOn(env)) return null;
  if (action === 'submit') { let k = ''; try { k = (await req.clone().json()).kind || ''; } catch {} action = SUBMIT_ACTION[k] || 'inquiry'; }
  const v = await verifyTurnstile(env, req.headers.get('x-turnstile') || '', action, req.headers.get('cf-connecting-ip'));
  if (v.ok) return null;
  await countSecurity(env.DB, 'human-check:' + v.reason);
  const rl = await limited(env, req, 'tsfail', 30, 3600);
  if (rl.blocked) return json({ ok: false, error: 'Too many tries. Please wait a while and try again.' }, 429);
  return json({ ok: false, turnstile: true, error: v.reason === 'unreachable' ? 'The "are you human" check could not be reached. Please try again in a minute.' : 'Please complete the quick "are you human" check and try again.' }, 400);
}

async function api(req, env, url, ctx) {
  const p = url.pathname, m = req.method;
  let mm;
  // U.S.-only rule (Dec 3 decision) for anything that sends or changes data. The Cloudflare WAF rule blocks page views at the edge.
  if (m !== 'GET' && m !== 'HEAD' && outsideUS(req, env)) {
    await countSecurity(env.DB, 'outside-us');
    return json({ ok: false, error: 'Wisconsin Outdoors is open to visitors in the United States right now. If you are a U.S. member traveling or deployed, please use the Feedback page when you are back, or ask us about an exception.' }, 403);
  }
  const gate = await humanGate(req, env, p, m);
  if (gate) return gate;
  // v27.1 Community Feed, follows and messages (these replace the older post/comment/report routes below).
  { const sr = await social().route(req, env, p, m, url);
    if (sr) {
      // V28 moderation helper: looks at every new post and suggests holds/reviews to the admin (never deletes on its own).
      if (p === '/api/posts' && m === 'POST' && sr.ok) { try { const j = await sr.clone().json(); if (j && j.id) { const row = await env.DB.prepare(`SELECT body FROM posts WHERE id=?`).bind(j.id).first(); if (row) ctx.waitUntil(agentLog(env, 'post', j.id, row.body)); } } catch {} }
      return sr;
    } }
  // v27.1 part 2: catalog, global search, AI helpers, Veterans Wall, advertising campaigns, Featured Partners, badges.
  { const ar = await app271().route(req, env, p, m, url); if (ar) return ar; }
  // V28: site editor content, ads, Shop, merch, Live Hub, Kids & Families, contests, badges.
  { const vr = await v28().route(req, env, p, m, url); if (vr) return vr; }
  if (p === '/api/me/privacy' && m === 'PATCH') return mePrivacy(req, env);
  if (p === '/api/content-preview' && m === 'GET') return contentPreview(env, url);
  if (p === '/api/me/verify' && m === 'POST') return sendVerify(req, env);
  if (p === '/api/verify-email' && m === 'POST') return confirmVerify(req, env);
  if (p === '/api/health') return json({ ok: true, features: { submissions: true, photos: true, video: 'links', accounts: true, posts: true, payments: 'invoice' } });
  if (p === '/api/events.ics' && m === 'GET') return icsFeed(env, url);
  if (p === '/api/posts' && m === 'GET') return listPosts(req, env, url);
  if (p === '/api/posts' && m === 'POST') return newPost(req, env);
  if (p === '/api/register' && m === 'POST') return register(req, env);
  if (p === '/api/login' && m === 'POST') return login(req, env);
  if (p === '/api/logout' && m === 'POST') return logout(req, env);
  if (p === '/api/me' && m === 'GET') return me(req, env);
  if (p === '/api/me/password' && m === 'POST') return changePassword(req, env);
  if (p === '/api/me/terms' && m === 'POST') return acceptTerms(req, env);
  if (p === '/api/password/forgot' && m === 'POST') return forgotPassword(req, env);
  if (p === '/api/password/reset' && m === 'POST') return resetPassword(req, env);
  if (p === '/api/botm' && m === 'GET') return cached(req, ctx, 300, () => botmHistory(env));
  if (p === '/api/me/listing' && (m === 'GET' || m === 'PATCH')) return myListing(req, env, m);
  if (p === '/api/bootstrap' && m === 'GET') return cached(req, ctx, 120, () => bootstrap(env));
  if (p === '/api/pins' && m === 'GET') return pins(env, url);
  if ((mm = p.match(/^\/api\/preview\/([a-z0-9]{24})$/)) && m === 'GET') return previewListing(env, mm[1]);
  if (p === '/api/trips' && (m === 'GET' || m === 'POST')) return trips(req, env, m);
  if ((mm = p.match(/^\/api\/trips\/(tr-[a-z0-9]{10})$/)) && ['GET', 'PATCH', 'DELETE'].includes(m)) return trip(req, env, m, mm[1]);
  if (p === '/api/ads/calendar' && m === 'GET') return calendar(env, url.searchParams.get('product'));
  if (p === '/api/submit' && m === 'POST') return submit(req, env);
  if (p === '/api/upload' && m === 'POST') return upload(req, env);
  if (p === '/api/ad-request' && m === 'POST') return adRequest(req, env);
  // ----- v21: comments, likes, saves, reports, forums, alerts -----
  if ((mm = p.match(/^\/api\/posts\/(po-[a-z0-9]{10})$/)) && m === 'DELETE') return deletePost(req, env, mm[1]);
  if ((mm = p.match(/^\/api\/posts\/(po-[a-z0-9]{10})\/like$/)) && m === 'POST') return toggleLike(req, env, mm[1]);
  if ((mm = p.match(/^\/api\/posts\/(po-[a-z0-9]{10})\/comments$/)) && m === 'POST') return newComment(req, env, mm[1]);
  if ((mm = p.match(/^\/api\/comments\/(co-[a-z0-9]{10})$/)) && (m === 'DELETE' || m === 'PATCH')) return editComment(req, env, mm[1], m);
  if (p === '/api/report' && m === 'POST') return report(req, env);
  if (p === '/api/save' && m === 'POST') return toggleSave(req, env);
  if (p === '/api/me/saved' && m === 'GET') return mySaved(req, env);
  if (p === '/api/me/notifications' && m === 'GET') return myNotifications(req, env, url);
  if (p === '/api/forums' && m === 'GET') return forumHome(env);
  if (p === '/api/forums/topics' && m === 'GET') return forumTopics(env, url);
  if (p === '/api/forums/topics' && m === 'POST') return newTopic(req, env);
  if ((mm = p.match(/^\/api\/forums\/topics\/(ft-[a-z0-9-]{4,40})$/)) && m === 'GET') return forumTopic(req, env, mm[1]);
  if ((mm = p.match(/^\/api\/forums\/topics\/(ft-[a-z0-9-]{4,40})\/replies$/)) && m === 'POST') return newReply(req, env, mm[1]);
  if ((mm = p.match(/^\/api\/forums\/(topics|replies)\/((?:ft|fr)-[a-z0-9-]{4,40})$/)) && m === 'DELETE') return deleteForumItem(req, env, mm[1], mm[2]);
  return json({ ok: false, error: 'Not found' }, 404);
}

async function cached(req, ctx, seconds, make) {
  const cache = caches.default;
  const key = new Request(new URL(req.url).toString(), { method: 'GET' });
  let res = await cache.match(key);
  if (res) return res;
  const data = await make();
  res = new Response(JSON.stringify(data), {
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${seconds}` },
  });
  ctx.waitUntil(cache.put(key, res.clone()));
  return res;
}

async function bootstrap(env) {
  const db = env.DB;
  const now = new Date();
  try { await ensureSlugs(db); } catch (e) { console.error('slugs', e); }
  const [listings, events, sponsors, wall, founding, settings, botw, botm] = await Promise.all([
    db.prepare(`SELECT ${PUBLIC_LISTING_COLS} FROM listings WHERE status='published' ORDER BY name LIMIT 5000`).all(),
    db.prepare(`SELECT id,title,starts,ends,tz,venue,town,county,lat,lon,category,admission,price_text,fees_note,registration_url,source_url,organizer,description,last_verified
                FROM events WHERE status='published' AND COALESCE(ends,starts) >= ? ORDER BY starts LIMIT 500`).bind(now.toISOString().slice(0, 10)).all(),
    db.prepare(`SELECT id,name,tier,role_text,website,logo_media_id,starts,ends FROM sponsors
                WHERE status='active' AND (starts IS NULL OR starts<=?) AND (ends IS NULL OR ends>=?) ORDER BY name`).bind(now.toISOString(), now.toISOString()).all(),
    db.prepare(`SELECT id,first_name,age,place,year,story FROM wall WHERE status='published' ORDER BY created_at`).all(),
    db.prepare(`SELECT COUNT(*) AS n FROM accounts WHERE ${FOUNDING_WHERE}`).first(),
    getSettings(db),
    currentAd(db, weekSlotFor(now)),
    currentAd(db, monthSlotFor(now)),
  ]);
  const places = await db.prepare(`SELECT id,name,layer,county,lat,lon,description,website,audience FROM places WHERE status='published' LIMIT 6000`).all();
  // Founding Partner spots for the public numbers grid: which numbers are taken, and the business name when it has a public listing.
  const spots = await db.prepare(`SELECT a.founding_no AS no, l.name AS name, l.id AS id FROM accounts a LEFT JOIN listings l ON l.id=a.listing_id AND l.status='published'
     WHERE a.founding=1 AND a.status!='deleted' AND a.type IN ('business','creator','podcast') AND a.billing NOT IN ('comped','free','never') AND a.founding_no IS NOT NULL ORDER BY a.founding_no`).all();
  const botmId = botm && botm.booking && botm.booking.listing_id;
  // Plan limits are enforced here, on the server: a downgraded listing keeps everything it stored, but only shows what its plan allows.
  const owners = await db.prepare(`SELECT listing_id, plan, billing, status, type, paid_thru FROM accounts WHERE listing_id IS NOT NULL AND status!='deleted'`).all();
  const own = Object.fromEntries(owners.results.map((o) => [o.listing_id, o]));
  // Homepage paid-business carousel: only eligible paid listings (or ones Melissa switched on), in a fair daily order.
  const today = centralDay(now);
  const rot = await db.prepare(`SELECT id,status,rotation,rot_start,rot_end,home_featured FROM listings WHERE status='published'`).all();
  const eligible = rot.results.filter((l) => rotationEligible(l, own[l.id], today, Number(settings.grace_days || 15)));
  const rotation = await rotationOrder(eligible.map((l) => l.id), new Set(eligible.filter((l) => l.home_featured).map((l) => l.id)), today);
  for (const l of listings.results) publicTrim(l, own[l.id], botmId);
  // Site Content: published wording from the admin replaces the built-in words.
  let content = [];
  try { const { results: cr } = await db.prepare(`SELECT key, published FROM site_content WHERE published IS NOT NULL`).all();
    const pub = Object.fromEntries(cr.map((r) => [r.key, r.published]));
    content = CONTENT_ITEMS.filter((i) => pub[i.key] != null).map((i) => ({ key: i.key, find: i.find, value: pub[i.key] })); } catch {}
  return {
    content,
    ok: true, generated: now.toISOString(),
    listings: listings.results, events: events.results, sponsors: sponsors.results, wall: wall.results,
    founding: { taken: founding.n, cap: Number(settings.founding_cap || 50), spots: spots.results },
    rotation,
    billing: { starts: BILLING_STARTS, today, prices: PLAN_PRICES },
    prices: { botw: settings.botw_price || '', botm: settings.botm_price || '' },
    venmo: settings.venmo_handle || '',
    terms_version: settings.terms_version || '',
    email_on: emailOn(env), turnstile_site: turnstileOn(env) ? env.TURNSTILE_SITEKEY : '',
    ads: { botw, botm },
    places: places.results,
    priceList: {
      carousel: settings.price_carousel || '', sponsor: settings.price_sponsor || '', fbpost: settings.price_fbpost || '',
      setup: settings.price_setup || '', design: settings.price_design || '',
    },
    plans: publicPlans(),
    cms: await publishedCms(db), adSlots: await activeAds(db),
    catalog: catalog(settings),
    activities: ACTIVITIES, tools: TOOLS,
    ai: await aiStatus(env, settings).then((x) => ({ on: x.connected && x.enabled && !x.killed && x.member_helpers })).catch(() => ({ on: false })),
    styles: { templates: TEMPLATES, themes: THEMES, options: STYLE_OPTIONS },
    flags: { poppn: settings.show_poppn === '1', feed: settings.feature_feed !== '0', dm: settings.feature_dm !== '0' && settings.messaging_kill !== '1', bizmsg: settings.feature_bizmsg !== '0' && settings.messaging_kill !== '1' },
    ga: /^G-[A-Z0-9]{4,14}$/.test(settings.ga_id || '') ? settings.ga_id : '',
    ga_since: /^G-[A-Z0-9]{4,14}$/.test(settings.ga_id || '') ? (settings.ga_since || '') : '',
  };
}

// What the public may see of one listing. Plan limits are enforced here, on the server: a downgraded listing keeps
// everything it stored (nothing is deleted), but only shows what its plan allows. Restored automatically on upgrade.
export function effectivePlan(l, o) {
  // Free plans (like nonprofits) are always 'live'; paid plans count once billing has started (or Melissa comped them).
  const live = o && (['paid', 'comped', 'never'].includes(o.billing) || !(PLANS[o.plan]?.cents)) && o.status !== 'suspended';
  // No owner account yet: the plan Melissa set on the listing by hand counts (she is the only one who can set it).
  return o ? (live ? o.plan : (o.type === 'nonprofit' ? 'nonprofit' : 'free')) : (PLANS[l.plan] ? l.plan : planKey(l.plan || ''));
}
function publicTrim(l, o, botmId) {
  const plan = effectivePlan(l, o);
  const isBotm = !!botmId && l.id === botmId;
  const lim = planLimits(plan, isBotm);
  l.plan = plan;
  l.page = lim.page;
  l.tier = lim.page === 'site' ? 'growth' : (PLANS[plan]?.cents ? 'starter' : 'free');
  l.limits = { gallery: lim.gallery, total: lim.total, videos: lim.videos, products: lim.products, links: lim.links };
  if (isBotm) l.botm = 1;
  if (!lim.style) { l.template = null; l.style = null; }
  if (lim.page === 'none' || lim.page === 'profile') { l.theme = null; }
  if (lim.page === 'none') { l.tagline = null; l.hours = null; l.services = null; l.faq = null; l.description = l.description ? String(l.description).slice(0, 160) : null; }
  if (lim.page !== 'site') { l.services = null; l.faq = null; l.section_order = null; }
  const arr = (t) => { try { const v = JSON.parse(t || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const g = arr(l.gallery), v = arr(l.videos), pr = arr(l.products);
  // Free: one picture in all, the logo OR one photo.
  let logo = l.logo_media_id;
  if (lim.total <= 1 && logo) { g.length = 0; }
  const keep = g.slice(0, galleryRoom(lim, !!logo));
  l.hidden_by_plan = (g.length - keep.length) + Math.max(0, v.length - lim.videos) + Math.max(0, pr.length - lim.products);
  l.gallery = JSON.stringify(keep); l.videos = JSON.stringify(v.slice(0, lim.videos)); l.products = JSON.stringify(pr.slice(0, lim.products));
  l.image_media_id = keep.includes(l.image_media_id) ? l.image_media_id : (keep[0] || null);
  if (l.style) l.style = cleanStyle(l.style, keep);
  // Links: website, Facebook and the extra ones, up to the plan's number.
  const links = allLinks(l).slice(0, lim.links);
  l.website = links.includes(l.website) ? l.website : null;
  l.facebook = links.includes(l.facebook) ? l.facebook : null;
  l.links = JSON.stringify(links.filter((u) => u !== l.website && u !== l.facebook));
  if (lim.page !== 'site') l.reviews_url = null;
  // V28 (contract 3 + addendum B): a Free business listing shows NO uploaded logo/photo, no description, no phone and no
  // outside link: only name, category icon, city, county, Directions and Claim/Manage. Stored data is kept (shown again on upgrade).
  if (lim.total === 0) {
    l.logo_media_id = null; l.image_media_id = null; l.gallery = '[]'; l.videos = '[]'; l.products = '[]';
    l.description = null; l.phone = null; l.website = null; l.facebook = null; l.links = '[]'; l.tagline = null; l.hours = null;
  }
  // Home-based businesses choose what the map shows: exact spot, general area only, or no pin.
  if (l.map_pin === 'area') { l.address = null; if (l.lat != null) { l.lat = Math.round(l.lat * 50) / 50; l.lon = Math.round(l.lon * 50) / 50; } }
  if (l.map_pin === 'none') { l.address = null; l.lat = null; l.lon = null; }
  return l;
}

// Business of the Month: this month and the past ones (for the Business of the Month page).
async function botmHistory(env) {
  const { results } = await env.DB.prepare(`SELECT b.business,b.headline,b.blurb,b.town,b.link,b.image_media_id,b.listing_id,b.slot_key,b.slot_start,b.slot_end
     FROM bookings b WHERE b.product='botm' AND b.status='confirmed' AND b.slot_start<=? ORDER BY b.slot_start DESC LIMIT 36`).bind(nowIso()).all();
  return { ok: true, items: results };
}

async function currentAd(db, slot) {
  const b = await db.prepare(`SELECT b.business,b.headline,b.blurb,b.town,b.link,b.image_media_id,b.listing_id,b.slot_start,b.slot_end
     FROM bookings b WHERE b.product=? AND b.slot_key=? AND b.status='confirmed' LIMIT 1`).bind(slot.product, slot.key).first();
  return { slot, booking: b || null };
}

async function calendar(env, product) {
  if (product !== 'botw' && product !== 'botm') return json({ ok: false, error: 'Unknown placement' }, 400);
  const slots = upcomingSlots(product, product === 'botw' ? 16 : 8);
  const keys = slots.map((s) => s.key);
  const { results } = await env.DB.prepare(
    `SELECT slot_key, status FROM bookings WHERE product=? AND slot_key IN (${keys.map(() => '?').join(',')}) AND status IN ('requested','held','confirmed')`
  ).bind(product, ...keys).all();
  const st = {};
  for (const r of results) {
    const rank = { requested: 1, held: 2, confirmed: 3 }[r.status];
    if (!st[r.slot_key] || rank > st[r.slot_key]) st[r.slot_key] = rank;
  }
  const now = Date.now();
  return json({
    ok: true, product,
    slots: slots.map((s) => ({
      key: s.key, label: s.label, start: s.start, end: s.end,
      // Public sees only: open, requested (someone asked first), or booked. Never who.
      status: Date.parse(s.start) <= now && Date.parse(s.end) > now && !st[s.key] ? 'running' :
              st[s.key] >= 2 ? 'booked' : st[s.key] === 1 ? 'requested' : 'open',
    })),
  });
}

async function limited(env, req, bucket, max, windowSec) {
  const ip = req.headers.get('cf-connecting-ip') || 'unknown';
  const k = bucket + ':' + (await sha256((env.SALT || 'wo-salt') + ip)).slice(0, 32);
  const since = Math.floor(Date.now() / 1000) - windowSec;
  const row = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ratelimit WHERE k=? AND ts>?`).bind(k, since).first();
  if (row.n >= max) return { blocked: true, k };
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO ratelimit (k,ts) VALUES (?,?)`).bind(k, Math.floor(Date.now() / 1000)),
    env.DB.prepare(`DELETE FROM ratelimit WHERE ts<?`).bind(Math.floor(Date.now() / 1000) - 86400),
  ]);
  return { blocked: false, k };
}

async function readJson(req) {
  const t = await req.text();
  if (t.length > MAX_BODY + 5000) throw new Error('too big');
  return JSON.parse(t || '{}');
}

async function submit(req, env) {
  let body;
  try { body = await readJson(req); } catch { return json({ ok: false, error: 'That was too long. Please shorten it and try again.' }, 400); }
  // Claims create accounts, so they need the human check (when it's turned on). Other forms keep the hidden-field and rate-limit protection.
  if (clean(body.website_confirm)) return json({ ok: true, ref: refCode() });           // hidden spam trap: pretend success, save nothing
  const kind = KINDS[body.kind] ? body.kind : null;
  if (!kind) return json({ ok: false, error: 'Unknown form.' }, 400);
  const rl = await limited(env, req, 'submit', 15, 3600);
  if (rl.blocked) return json({ ok: false, error: 'Too many forms from this connection in the last hour. Please wait a bit and try again.' }, 429);

  const data = {};
  for (const [k, v] of Object.entries(body.fields || {})) {
    if (Object.keys(data).length > 60) break;
    data[clean(k, 60)] = Array.isArray(v) ? v.slice(0, 20).map((x) => clean(x, 300)) : clean(v, 4000);
  }
  if (JSON.stringify(data).length > MAX_BODY) return json({ ok: false, error: 'That was too long. Please shorten it and try again.' }, 400);
  const missing = KINDS[kind][1].filter((f) => !data[f] || data[f] === 'false');
  if (missing.length) return json({ ok: false, error: 'Please fill in: ' + missing.join(', ').replace(/_/g, ' ') + '.', missing }, 400);
  for (const f of ['email', 'parent_email']) if (data[f] && !isEmail(data[f])) return json({ ok: false, error: 'Please check the email address.' }, 400);
  if (await isBlocked(env.DB, data.email, data.parent_email)) return json({ ok: false, error: 'This email can no longer send forms on Wisconsin Outdoors.' }, 403);
  if (kind === 'fbpost') { data.signed_at = nowIso(); data.signed_from = 'website form'; }

  const mediaIds = Array.isArray(body.media) ? body.media.filter((x) => /^m_[a-z0-9]{12}$/.test(x)).slice(0, MAX_PHOTOS) : [];
  const ref = refCode();
  // Claiming a listing: the owner picks their own password now, so nobody else ever sees it.
  let pw = { hash: null, salt: null };
  if (kind === 'claim') {
    const who = await currentAccount(req, env);
    if (who) { data.account_number = who.number; }
    else {
      const bad = passwordProblem(body.password);
      if (bad) return json({ ok: false, error: bad }, 400);
      pw = await hashPassword(body.password);
    }
  }
  if (kind === 'owner_change') return json({ ok: false, error: 'Unknown form.' }, 400);
  const who0 = await currentAccount(req, env);
  if (kind === 'volunteer' && !/^(true|yes|on|1)$/i.test(String(data.consent))) return json({ ok: false, error: 'Please check the box so we may contact you about volunteering.' }, 400);
  await env.DB.prepare(`INSERT INTO submissions (ref,kind,data,media_ids,status,ip_hash,created_at,pw_hash,pw_salt,account_id) VALUES (?,?,?,?, 'new', ?, ?, ?, ?, ?)`)
    .bind(ref, kind, JSON.stringify(data), JSON.stringify(mediaIds), rl.k.slice(-16), nowIso(), pw.hash, pw.salt, who0 ? who0.id : null).run();
  if (mediaIds.length) {
    await env.DB.prepare(`UPDATE media SET submission_ref=? WHERE id IN (${mediaIds.map(() => '?').join(',')}) AND submission_ref IS NULL`)
      .bind(ref, ...mediaIds).run();
  }

  if (kind === 'claim') await notifyOwner(env, 'claim', 'a listing was claimed', `${data.listing_name || 'A listing'} was claimed by ${data.name || 'someone'}. Reference ${ref}.`);
  // Events: rules decide. Free events from a Trusted member may go live automatically when Melissa turns that on;
  // paid/ticketed events, new accounts, anything flagged and anything while automation is off wait for a person.
  let eventLive = false, decision = null;
  if (kind === 'event') {
    const who = who0;
    const paidEv = !/\bfree\b/i.test(String(data.admission || '')) || !!data.ticket_price;   // unknown admission is treated like paid: a person checks it
    const dateOk = /^\d{4}-\d{2}-\d{2}$/.test(data.date || '') && data.date >= centralDay() && data.date <= String(Number(centralDay().slice(0, 4)) + 2) + '-12-31';
    const textAll = [data.title, data.where, data.details, data.link, data.registration_url].filter(Boolean).join('\n');
    decision = !who ? { status: 'pending', rule: 'not_signed_in', reason: 'Events from visitors who are not signed in are reviewed by a person.', label: 'Needs review' }
      : !dateOk ? { status: 'pending', rule: 'date_check', reason: 'The date needs a person to check it.', label: 'Needs review' }
      : await decide(env, { kind: 'event', account: who, text: textAll, paid: paidEv });
    if (decision.status === 'published') {
      const n = nowIso(), evId = randomId('ev-', 8);
      await env.DB.prepare(`INSERT INTO events (id,title,starts,ends,venue,category,admission,price_text,description,organizer,status,last_verified,created_at,updated_at,account_id)
         VALUES (?,?,?,?,?,?,?,?,?,?,'published',?,?,?,?)`).bind(evId, data.title, `${data.date}T${data.start || '00:00'}`, data.end ? `${data.date}T${data.end}` : null,
        data.where || null, data.type || null, 'free', null, data.details || null, who.name + ' (' + who.number + ')', n, n, n, who.id).run();
      await env.DB.prepare(`UPDATE submissions SET status='done', mod_reason=? WHERE ref=?`).bind('Auto-approved: ' + decision.reason, ref).run();
      await recordDecision(env.DB, { objectType: 'event', objectId: evId, account: who, decision: 'auto_approved', rule: decision.rule, reason: decision.reason });
      eventLive = true;
    } else {
      await env.DB.prepare(`UPDATE submissions SET mod_reason=? WHERE ref=?`).bind(decision.label + ': ' + decision.reason, ref).run();
      await recordDecision(env.DB, { objectType: 'submission', objectId: ref, account: who, decision: 'queued', rule: decision.rule, reason: decision.reason });
    }
  }
  if (kind === 'event' && !eventLive) await notifyOwner(env, 'event', 'an event is waiting for approval', `${data.title || 'An event'} is waiting in your Inbox. Reference ${ref}.`);
  // A new listing sent from the website waits for a person (first submissions are always reviewed). One tap in the admin Inbox puts it live.
  let listingId = null;
  if (kind === 'listing') {
    listingId = randomId('wo-', 8);
    const n = nowIso();
    await env.DB.prepare(`INSERT INTO listings (id,name,category,town,county,website,phone,description,source,status,claimed,plan,
        out_of_state,veteran,usa_made,owner_email,created_at,updated_at,review)
        VALUES (?,?,?,?,?,?,?,?, 'submitted','hidden',0,'free',?,?,?,?,?,?,'submitted')`).bind(
      listingId, data.name, data.category || null, data.city || null, data.county || null, cleanUrl(data.website) || null,
      data.public_phone || null, data.description || null,
      data.county === 'Out of state' ? 1 : 0, data.veteran === 'true' ? 1 : 0, data.usa_made === 'true' ? 1 : 0,
      data.email || null, n, n).run();
  }
  return json({ ok: true, ref, listingId: null, listingPending: !!listingId, eventLive, status: decision ? decision.status : 'pending', label: decision ? decision.label : 'Needs review',
    reason: decision ? decision.reason : 'A person reviews it.' });
}

async function upload(req, env) {
  const rl = await limited(env, req, 'upload', 30, 3600);
  if (rl.blocked) return json({ ok: false, error: 'Too many photos from this connection in the last hour.' }, 429);
  const type = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (VIDEO_TYPES.test(type)) return uploadVideo(req, env, type);
  if (!/^image\/(jpeg|png|webp)$/.test(type)) return json({ ok: false, error: 'Photos must be JPG, PNG or WebP. Videos must be MP4, MOV or WebM.' }, 415);
  const buf = await req.arrayBuffer();
  if (buf.byteLength > MAX_PHOTO) return json({ ok: false, error: 'That photo is too large.' }, 413);
  if (!looksLikeImage(new Uint8Array(buf.slice(0, 12)), type)) return json({ ok: false, error: 'That file is not a photo.' }, 415);
  const id = randomId('m_', 12);
  const who = await currentAccount(req, env);           // a logged-in business's photos are tied to their account
  if (who) {
    // v27.1: each account has a daily photo allowance (Settings: photo_quota_day), on top of the per-connection limit.
    const quota = Number((await getSettings(env.DB)).photo_quota_day || 40), since = Math.floor(Date.now() / 1000) - 86400;
    const used = await env.DB.prepare(`SELECT COUNT(*) AS n FROM ratelimit WHERE k=? AND ts>?`).bind('photoq:' + who.id, since).first();
    if (used.n >= quota) return json({ ok: false, error: 'You\'ve added a lot of photos today. Please try again tomorrow.' }, 429);
    await env.DB.prepare(`INSERT INTO ratelimit (k,ts) VALUES (?,?)`).bind('photoq:' + who.id, Math.floor(Date.now() / 1000)).run();
  }
  await env.DB.prepare(`INSERT INTO media (id,mime,bytes,size,approved,submission_ref,created_at,kind) VALUES (?,?,?,?,0,?,?,'image')`)
    .bind(id, type, buf, buf.byteLength, who ? 'acct:' + who.id : null, nowIso()).run();
  return json({ ok: true, id, kind: 'image' });
}

// Videos: members only, stored in pieces so they fit the database.
async function uploadVideo(req, env, type) {
  // Dec 3 decision: no customer video uploads (video bytes never go into the database). Videos already saved keep playing.
  // Growth pages use an approved YouTube, Vimeo or Facebook link. Direct uploads come later, through R2, after paid plans are running.
  if (String(env.VIDEO_UPLOADS || '') !== 'on') return json({ ok: false, error: 'Direct video uploads are coming. For now, paste a YouTube, Vimeo or Facebook link.' }, 403);
  const who = await currentAccount(req, env);
  if (!who) return json({ ok: false, error: 'Please log in to add a video.' }, 401);
  if (who.status !== 'active') return json({ ok: false, error: 'Your account can\'t post right now.' }, 403);
  const rl = await limited(env, req, 'video', 8, 3600);
  if (rl.blocked) return json({ ok: false, error: 'Too many videos in the last hour. Please wait a bit.' }, 429);
  const len = Number(req.headers.get('content-length') || 0);
  if (len > MAX_VIDEO) return json({ ok: false, error: 'That video is too big. Videos can be up to 30 MB (about 30 seconds). Trim it and try again.' }, 413);
  const buf = await req.arrayBuffer();
  if (buf.byteLength > MAX_VIDEO) return json({ ok: false, error: 'That video is too big. Videos can be up to 30 MB (about 30 seconds). Trim it and try again.' }, 413);
  if (buf.byteLength < 1000 || !looksLikeVideo(new Uint8Array(buf.slice(0, 12)))) return json({ ok: false, error: 'That file is not a video we can play.' }, 415);
  const id = randomId('m_', 12), n = Math.ceil(buf.byteLength / CHUNK);
  const stmts = [];
  for (let i = 0; i < n; i++) stmts.push(env.DB.prepare(`INSERT INTO media_chunks (media_id,n,bytes) VALUES (?,?,?)`).bind(id, i, buf.slice(i * CHUNK, (i + 1) * CHUNK)));
  for (let i = 0; i < stmts.length; i += 10) await env.DB.batch(stmts.slice(i, i + 10));
  await env.DB.prepare(`INSERT INTO media (id,mime,bytes,size,approved,submission_ref,created_at,kind,chunks) VALUES (?,?,?,?,0,?,?,'video',?)`)
    .bind(id, type === 'video/x-m4v' ? 'video/mp4' : type, new Uint8Array(0), buf.byteLength, 'acct:' + who.id, nowIso(), n).run();
  return json({ ok: true, id, kind: 'video' });
}

function looksLikeVideo(b) {
  const ftyp = b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70;              // MP4 / MOV
  const ebml = b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3;              // WebM
  return ftyp || ebml;
}

function looksLikeImage(b, type) {
  if (type === 'image/jpeg') return b[0] === 0xff && b[1] === 0xd8;
  if (type === 'image/png') return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (type === 'image/webp') return b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57 && b[9] === 0x45;
  return false;
}

// Only approved photos and videos are shown publicly.
// D1 hands BLOBs back as a list of numbers, so they must be turned into bytes before sending (this was the broken-photo bug).
const toBytes = (v) => (v instanceof Uint8Array ? v : v instanceof ArrayBuffer ? new Uint8Array(v) : Uint8Array.from(v || []));
async function media(req, env, url) {
  const id = url.pathname.split('/')[2] || '';
  if (!/^m_[a-z0-9]{12}$/.test(id) || !env.DB) return new Response('Not found', { status: 404 });
  if (STATIC_MEDIA[id] && env.ASSETS) {
    const r = await env.ASSETS.fetch(new Request(new URL(STATIC_MEDIA[id], url.origin)));
    if (r.ok) return new Response(r.body, { headers: { 'content-type': /\.png$/.test(STATIC_MEDIA[id]) ? 'image/png' : 'image/jpeg', 'cache-control': 'public, max-age=604800', 'x-content-type-options': 'nosniff' } });
  }
  // Photos are cached at Cloudflare's edge after the first view, so the database is read only once per photo per location.
  const cache = globalThis.caches && caches.default, ckey = new Request(url.origin + '/media/' + id);
  if (cache && !req.headers.get('range')) { try { const hit = await cache.match(ckey); if (hit) return hit; } catch {} }
  try {
    await ensureSchema(env.DB);
    const row = await env.DB.prepare(`SELECT mime, size, kind, chunks FROM media WHERE id=? AND approved=1 AND COALESCE(private,0)=0`).bind(id).first();
    if (!row) return new Response('Not found', { status: 404 });
    const base = { 'content-type': row.mime, 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff', etag: '"' + id + '"', 'accept-ranges': row.kind === 'video' ? 'bytes' : 'none' };
    if (req.headers.get('if-none-match') === base.etag) return new Response(null, { status: 304, headers: base });
    if (row.kind !== 'video') {
      const b = await env.DB.prepare(`SELECT bytes FROM media WHERE id=?`).bind(id).first();
      const bytes = toBytes(b && b.bytes);
      if (!bytes.length) return new Response('Not found', { status: 404 });
      const res = new Response(bytes, { headers: { ...base, 'content-length': String(bytes.length) } });
      if (cache) { try { await cache.put(ckey, res.clone()); } catch {} }
      return res;
    }
    // Video: phones ask for pieces ("Range"), so only send what was asked for.
    const size = row.size;
    let start = 0, end = size - 1, partial = false;
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
    if (m) {
      partial = true;
      if (m[1] === '' && m[2] !== '') { start = Math.max(0, size - Number(m[2])); }
      else { start = Number(m[1] || 0); if (m[2] !== '') end = Math.min(size - 1, Number(m[2])); }
      if (start >= size || start > end) return new Response(null, { status: 416, headers: { ...base, 'content-range': `bytes */${size}` } });
    }
    end = Math.min(end, start + 4 * CHUNK - 1);          // send at most ~7 MB per answer; the player asks for the rest
    if (end < size - 1) partial = true;
    const first = Math.floor(start / CHUNK), last = Math.floor(end / CHUNK);
    const { results } = await env.DB.prepare(`SELECT n, bytes FROM media_chunks WHERE media_id=? AND n BETWEEN ? AND ? ORDER BY n`).bind(id, first, last).all();
    const out = new Uint8Array(end - start + 1);
    let pos = 0;
    for (const r of results) {
      const piece = toBytes(r.bytes), pieceStart = r.n * CHUNK;
      const from = Math.max(0, start - pieceStart), to = Math.min(piece.length, end - pieceStart + 1);
      if (to > from) { out.set(piece.subarray(from, to), pos); pos += to - from; }
    }
    const headers = { ...base, 'content-length': String(out.length) };
    if (partial) headers['content-range'] = `bytes ${start}-${end}/${size}`;
    return new Response(out, { status: partial ? 206 : 200, headers });
  } catch (e) {
    console.error('media error', id, e && e.message);
    return new Response('This photo could not be loaded right now.', { status: 500, headers: { 'cache-control': 'no-store' } });
  }
}

// Business of the Week / Month request. This only REQUESTS a slot.
// Melissa approves it (holds it), sends an invoice, then confirms it after payment.
async function adRequest(req, env) {
  let body;
  try { body = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  if (clean(body.website_confirm)) return json({ ok: true, ref: refCode('AD') });
  const rl = await limited(env, req, 'ad', 6, 3600);
  if (rl.blocked) return json({ ok: false, error: 'Too many requests from this connection. Please try again later.' }, 429);
  const product = body.product === 'botm' ? 'botm' : body.product === 'botw' ? 'botw' : null;
  if (!product) return json({ ok: false, error: 'Pick Business of the Week or Business of the Month.' }, 400);
  const f = body.fields || {};
  const business = clean(f.business, 120), contact = clean(f.name, 120), email = clean(f.email, 200);
  if (!business || !contact || !isEmail(email)) return json({ ok: false, error: 'Please fill in your business name, your name and a valid email.' }, 400);

  let slot;
  if (body.slot === 'next') {
    const cal = await (await calendar(env, product)).json();
    const open = cal.slots.find((s) => s.status === 'open' && Date.parse(s.start) > Date.now());
    if (!open) return json({ ok: false, error: 'No open dates in the next few months. Email us and we will find one.' }, 409);
    slot = slotFromKey(product, open.key);
  } else {
    slot = slotFromKey(product, clean(body.slot, 10));
  }
  if (!slot) return json({ ok: false, error: 'Please pick a date from the list.' }, 400);
  if (Date.parse(slot.start) <= Date.now()) return json({ ok: false, error: 'That date has already started. Please pick a later one.' }, 400);
  const taken = await env.DB.prepare(`SELECT 1 FROM bookings WHERE product=? AND slot_key=? AND status IN ('held','confirmed')`).bind(product, slot.key).first();
  if (taken) return json({ ok: false, error: 'Sorry, that date was just booked. Please pick another.' }, 409);
  const earlier = await env.DB.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE product=? AND slot_key=? AND status='requested'`).bind(product, slot.key).first();

  const ref = refCode('AD'), n = nowIso();
  const img = Array.isArray(body.media) && /^m_[a-z0-9]{12}$/.test(body.media[0] || '') ? body.media[0] : null;
  await env.DB.prepare(`INSERT INTO bookings (ref,product,slot_key,slot_start,slot_end,status,business,contact,email,headline,blurb,town,link,image_media_id,history,created_at,updated_at)
     VALUES (?,?,?,?,?, 'requested', ?,?,?,?,?,?,?,?,?,?,?)`).bind(
    ref, product, slot.key, slot.start, slot.end, business, contact, email,
    clean(f.headline, 120), clean(f.blurb, 600), clean(f.town, 80), cleanUrl(f.link), img,
    JSON.stringify([{ at: n, what: 'requested on the website' }]), n, n).run();
  await notifyOwner(env, 'ad', 'new advertising request', `${clean(f.business, 80) || 'A business'} asked for ${product === 'botm' ? 'Business of the Month' : 'Business of the Week'} (${slot.label}). Reference ${ref}.`);
  return json({ ok: true, ref, slot: { key: slot.key, label: slot.label, start: slot.start, end: slot.end }, aheadOfYou: earlier.n });
}


// =================== accounts, log-in, posts (added Nov 2026) ===================
const SESSION_DAYS = 30;
const cookieOf = (req, name) => (req.headers.get('cookie') || '').split(/;\s*/).map((c) => c.split('=')).find((c) => c[0] === name)?.[1] || '';

async function currentAccount(req, env) {
  const tok = cookieOf(req, 'wo_session');
  if (!/^[a-z0-9]{40}$/.test(tok)) return null;
  const row = await env.DB.prepare(`SELECT a.* FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.expires>?`)
    .bind(await sha256(tok), nowIso()).first();
  if (!row || ['banned', 'deleted'].includes(row.status)) return null;
  return row;
}

async function startSession(env, accountId, req) {
  const tok = randomId('', 40);
  const exp = new Date(Date.now() + SESSION_DAYS * 86400e3).toISOString();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO sessions (token_hash,account_id,expires,created_at) VALUES (?,?,?,?)`).bind(await sha256(tok), accountId, exp, nowIso()),
    env.DB.prepare(`UPDATE accounts SET last_login=? WHERE id=?`).bind(nowIso(), accountId),
    env.DB.prepare(`DELETE FROM sessions WHERE expires<?`).bind(nowIso()),
  ]);
  const secure = new URL(req.url).protocol === 'https:' ? '; Secure' : '';
  return `wo_session=${tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${secure}`;
}

// What a signed-in person may see about their own account (never price notes, comp status or Melissa's notes).
function publicAccount(a) {
  const plan = PLANS[a.plan] || PLANS.free;
  return {
    number: a.number, type: a.type, name: a.name, email: a.email, plan: a.plan, plan_name: plan.name,
    status: a.status, listing_id: a.listing_id, founding: !!a.founding, founding_no: a.founding_no,
    paid_thru: a.billing === 'paid' ? a.paid_thru : null, must_change_password: !!a.pw_temp, limits: planLimits(a.plan),
    billing_open: false, terms_version: a.terms_version || null, email_verified: !!a.email_verified, reviewed: !!(a.reviewed_at || a.email_verified),
    county: a.county || null, town: a.town || null, state: a.state || null, show_location: !!a.show_location, profile_media_id: a.profile_media_id || null, handle: a.handle || null,
  };
}

// Requests that change things must come from this website's own pages.
function sameSite(req) {
  const o = req.headers.get('origin');
  return !o || o === new URL(req.url).origin;
}

async function register(req, env) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  if (clean(b.website_confirm)) return json({ ok: true, number: 'WO-X-0000' });
  const rl = await limited(env, req, 'register', 5, 3600);
  if (rl.blocked) return json({ ok: false, error: 'Too many sign-ups from this connection. Please try again later.' }, 429);
  const f = b.fields || {};
  const type = { community: 'member', member: 'member', business: 'business', nonprofit: 'nonprofit', creator: 'creator', podcast: 'podcast' }[b.type] || 'member';
  const email = clean(f.email, 200).toLowerCase(), name = clean(f.name, 160);
  if (!name || !isEmail(email)) return json({ ok: false, error: 'Please fill in your name and a valid email.' }, 400);
  if (!b.agree_terms || !b.agree_rules) return json({ ok: false, error: 'Please check the boxes to agree to the Terms and the posting rules.' }, 400);
  if (!b.age18) return json({ ok: false, error: 'Accounts are for adults 18 and older. Please check the box to confirm.' }, 400);
  const pwBad = passwordProblem(b.password);
  if (pwBad) return json({ ok: false, error: pwBad }, 400);
  if (await isBlocked(env.DB, email)) return json({ ok: false, error: 'This email can no longer register on Wisconsin Outdoors.' }, 403);
  const dupe = await env.DB.prepare(`SELECT 1 FROM accounts WHERE lower(email)=? AND status!='deleted'`).bind(email).first();
  if (dupe) return json({ ok: false, error: 'That email already has an account. Please log in instead.' }, 409);

  // Members: Wisconsin county required (or "Outside Wisconsin" plus a U.S. state). City/town optional. All private unless they choose "Show my location".
  let memState = null, memCounty = f.county;
  if (type === 'member') {
    if (/outside wisconsin|out of state/i.test(f.county || '')) {
      memState = String(f.state || '').toUpperCase().slice(0, 2);
      if (!US_STATES[memState]) return json({ ok: false, error: 'Please pick the U.S. state you live in.' }, 400);
      memCounty = null;
    } else {
      memCounty = wiCounty(f.county);
      if (!memCounty) return json({ ok: false, error: 'Please pick your Wisconsin county, or "Outside Wisconsin" and your state.' }, 400);
      memState = 'WI';
    }
  }
  const outOfState = type === 'business' && /out of state/i.test(f.county || '');
  const realType = outOfState ? 'outofstate' : type;
  let plan = planKey(b.plan, realType);
  if (realType === 'outofstate' && !plan.startsWith('oos')) plan = plan === 'growth' ? 'oos_growth' : plan === 'starter' ? 'oos_starter' : 'free';
  const paid = (PLANS[plan]?.cents || 0) > 0;
  const n = nowIso();

  // Paid plans: the person must confirm the December beta billing terms; the plan, shown price, billing cycle, Terms version and time are recorded.
  const cycle = b.cycle === 'year' ? 'year' : 'month';
  if (paid && !b.billing_ok) return json({ ok: false, error: 'Please check the box to confirm you understand how billing works (nothing is charged without your agreement).' }, 400);
  // Every new listing is checked by a person before it goes live (a first submission from a new account is always reviewed).
  let listingId = null;
  // Creators and podcasts get a listing too, so they show in the directory and on the Creators page.
  if (realType === 'creator' || realType === 'podcast') {
    listingId = randomId('wo-', 8);
    await env.DB.prepare(`INSERT INTO listings (id,name,category,town,county,website,facebook,description,source,status,claimed,plan,owner_email,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?, 'submitted', 'hidden', 1, ?, ?, ?, ?)`).bind(
      listingId, name, realType === 'podcast' ? 'Podcast' : 'Creator', clean(f.city, 80) || null, clean(f.county, 60) || null,
      cleanUrl(f.website || f.channel || f.link) || null, cleanUrl(f.facebook) || null, clean(f.description || f.bio || f.about, 1500) || null, plan, email, n, n).run();
  }
  if (realType === 'business' || realType === 'outofstate' || realType === 'nonprofit') {
    listingId = randomId('wo-', 8);
    await env.DB.prepare(`INSERT INTO listings (id,name,category,town,county,website,phone,description,source,status,claimed,plan,out_of_state,veteran,usa_made,owner_email,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?, 'submitted', ?, 1, ?, ?, ?, ?, ?, ?, ?)`).bind(
      listingId, name, clean(f.category, 60) || (realType === 'nonprofit' ? 'Nonprofit / club' : null), clean(f.city, 80) || null, clean(f.county, 60) || null,
      cleanUrl(f.website) || null, clean(f.public_phone, 40) || null, clean(f.description, 1500) || null,
      'hidden', plan, realType === 'outofstate' ? 1 : 0, f.veteran === 'true' ? 1 : 0, f.usa_made === 'true' ? 1 : 0, email, n, n).run();
  }
  const status = realType === 'outofstate' ? 'pending' : 'active';
  const acct = await createAccount(env.DB, {
    type: realType, name, email, phone: f.public_phone, town: f.city, county: type === 'member' ? memCounty : f.county, listing_id: listingId, plan,
    // Paid plans start as "reserved": nothing is billed until Melissa opens billing for them.
    billing: paid ? 'reserved' : 'free', status, how: 'signed up on the website' + (paid ? ` (reserved ${PLANS[plan].name})` : ''),
  });
  const pw = await hashPassword(b.password);
  const terms = (await getSettings(env.DB)).terms_version || null;
  await env.DB.prepare(`UPDATE accounts SET pw_hash=?, pw_salt=?, terms_version=?, terms_at=?, social_ok=?, adult=1 WHERE id=?`).bind(pw.hash, pw.salt, terms, nowIso(), b.social_ok ? 1 : 0, acct.id).run();
  if (type === 'member') {
    // One optional profile photo (it stays private until a person approves it, like every photo from a new account).
    const pic = Array.isArray(b.media) ? b.media.find((x) => /^m_[a-z0-9]{12}$/.test(x)) : null;
    await env.DB.prepare(`UPDATE accounts SET state=?, show_location=?, profile_media_id=? WHERE id=?`).bind(memState, b.show_location ? 1 : 0, pic || null, acct.id).run();
  }
  if (listingId) await env.DB.prepare(`UPDATE listings SET review='signup' WHERE id=?`).bind(listingId).run();
  if (paid) {
    const day = centralDay(), shown = planPrice(plan, day, cycle), regular = planPrice(plan, BILLING_STARTS, cycle);
    const rec = { at: nowIso(), what: 'paid plan reserved (not billed)', plan: PLANS[plan].name, shown_price: '$' + (shown / 100).toFixed(2) + '/' + cycle,
      ['regular_price_from_' + BILLING_STARTS]: '$' + (regular / 100).toFixed(2) + '/' + cycle, cycle, terms_version: terms, confirmed_at: nowIso(),
      confirmed: 'December 2026 is a testing month. No subscription invoices before ' + BILLING_STARTS + '. Billing begins only after approval and confirmation.' };
    await env.DB.batch([
      env.DB.prepare(`UPDATE accounts SET history=json_insert(COALESCE(history,'[]'),'$[#]',json(?)) WHERE id=?`).bind(JSON.stringify(rec), acct.id),
      env.DB.prepare(`INSERT INTO audit_log (who,action,target,detail,created_at,panel) VALUES (?,?,?,?,?,?)`).bind(email, 'plan reserved', acct.number, JSON.stringify(rec).slice(0, 1000), nowIso(), 'website sign-up'),
    ]);
  }
  if (emailOn(env)) { try { await mailVerify(env, req, { id: acct.id, name, email }); } catch (e) { console.error('verify mail', e); } }
  if (listingId && (TEMPLATES[b.template] || THEMES[b.theme])) {
    await env.DB.prepare(`UPDATE listings SET template=?, theme=? WHERE id=?`).bind(TEMPLATES[b.template] ? b.template : null, THEMES[b.theme] ? b.theme : null, listingId).run();
  }
  // Growth sign-up also asks for their Facebook page, Google reviews link, a short tagline, hours and the page style.
  if (listingId) {
    const extra = { facebook: cleanUrl(f.facebook), reviews_url: cleanUrl(f.reviews_url), tagline: clean(f.tagline, 120), hours: clean(f.hours, 300) };
    const sets = [], vals = [];
    for (const [k, v] of Object.entries(extra)) if (v) { sets.push(k + '=?'); vals.push(v); }
    if (isGrowthPlan(plan) && b.style) { sets.push('style=?'); vals.push(cleanStyle(b.style, [])); }
    if (sets.length) await env.DB.prepare(`UPDATE listings SET ${sets.join(',')} WHERE id=?`).bind(...vals, listingId).run();
  }
  // Founding spots: a spot is only TAKEN once billing starts or Melissa grants it (unpaid sign-ups and test accounts never use one up).
  // The number they tapped (or the next open one) is saved as their request, and they get it when billing starts if it's still open.
  let foundingNo = null;
  if (paid && ['business', 'creator', 'podcast'].includes(realType)) {
    const want = Math.floor(Number(b.founding_pick));
    const s0 = await getSettings(env.DB), cap = Number(s0.founding_cap || 50);
    const fnd = await env.DB.prepare(`SELECT COUNT(*) AS n FROM accounts WHERE ${FOUNDING_WHERE}`).first();
    if (fnd.n < cap) {
      if (want >= 1 && want <= cap && !(await env.DB.prepare(`SELECT 1 FROM accounts WHERE founding=1 AND founding_no=? AND status!='deleted'`).bind(want).first())) foundingNo = want;
      else {
        const { results: used } = await env.DB.prepare(`SELECT founding_no FROM accounts WHERE founding=1 AND status!='deleted' AND founding_no IS NOT NULL`).all();
        const taken = new Set(used.map((r) => r.founding_no)); foundingNo = 1; while (taken.has(foundingNo)) foundingNo++;
      }
      await env.DB.prepare(`UPDATE accounts SET founding_req=? WHERE id=?`).bind(foundingNo, acct.id).run();
    }
  }
  if (listingId && f.links) {
    const lim = planLimits(plan), web = cleanUrl(f.website), fb = cleanUrl(f.facebook);
    // Free shows no outside links, but keeps them privately so they appear after an upgrade.
    const extra = cleanLinks(f.links, 10).filter((u) => u !== web && u !== fb).slice(0, lim.links === 0 ? 10 : Math.max(0, lim.links - [web, fb].filter(Boolean).length));
    await env.DB.prepare(`UPDATE listings SET links=? WHERE id=?`).bind(JSON.stringify(extra), listingId).run();
  }
  if (!listingId) await notifyOwner(env, 'registration', 'new member: ' + acct.number, `A new community member joined (${acct.number}).`);
  if (listingId) await notifyOwner(env, 'listing', 'new sign-up: ' + name, `${name} signed up (${PLANS[plan].name}). Account ${acct.number}.`);
  // Also drop a note in Melissa's inbox so nothing is missed.
  await env.DB.prepare(`INSERT INTO submissions (ref,kind,data,media_ids,status,created_at) VALUES (?,?,?,?, 'new', ?)`)
    .bind(acct.number, 'registration', JSON.stringify({ number: acct.number, type: ACCOUNT_TYPES[realType].label, name, email, plan: PLANS[plan].name,
      founding: foundingNo ? 'Asked for Founding spot #' + foundingNo + ' (taken when billing starts, if still open)' : '', note: (realType === 'outofstate' ? 'Out-of-state: check USA-made + outdoor-related, then approve in Accounts.' : realType === 'nonprofit' ? 'Nonprofit: check it is a real nonprofit/club (not a page that makes money from its content).' : paid ? 'Paid plan reserved (no invoices before ' + BILLING_STARTS + '). Tap Start billing only after you approve them and they confirm.' : 'Free.') + (listingId ? ' Their listing is hidden until you approve it: tap "Approve listing" here, or "Put back up" on their account.' : '') }),
      JSON.stringify(Array.isArray(b.media) ? b.media.filter((x) => /^m_[a-z0-9]{12}$/.test(x)).slice(0, 1) : []), n).run();
  const cookie = await startSession(env, acct.id, req);
  return json({ ok: true, number: acct.number, status, listingId: null, listingPending: !!listingId, paid, founding: foundingNo, foundingPending: !!foundingNo, nonprofitReview: realType === 'nonprofit', verifySent: emailOn(env) }, 200, { 'set-cookie': cookie });
}

async function login(req, env) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  const rl = await limited(env, req, 'login', 10, 900);
  if (rl.blocked) return json({ ok: false, error: 'Too many tries. Please wait 15 minutes and try again.' }, 429);
  const email = clean(b.email, 200).toLowerCase();
  // Safe lockout: 8 wrong passwords for one email within 30 minutes pauses that email for 15 minutes (the right password included).
  const lf = await env.DB.prepare(`SELECT * FROM login_fails WHERE email=?`).bind(email).first();
  if (lf && lf.locked_until && lf.locked_until > nowIso()) return json({ ok: false, error: 'Too many wrong passwords for this email. Please wait 15 minutes, or use "Forgot your password?".' }, 429);
  const a = await env.DB.prepare(`SELECT * FROM accounts WHERE lower(email)=? AND status!='deleted' ORDER BY created_at DESC LIMIT 1`).bind(email).first();
  const good = a && (await checkPassword(String(b.password || ''), a.pw_hash, a.pw_salt));
  if (!good && email) {
    const fresh = !lf || !lf.first_at || Date.parse(lf.first_at) < Date.now() - 30 * 60e3, cnt = fresh ? 1 : lf.n + 1;
    const lock = cnt >= 8 ? new Date(Date.now() + 15 * 60e3).toISOString() : null;
    await env.DB.prepare(`INSERT OR REPLACE INTO login_fails (email,n,first_at,locked_until) VALUES (?,?,?,?)`).bind(email, cnt, fresh ? nowIso() : lf.first_at, lock).run();
    if (lock) { await countSecurity(env.DB, 'login-lockout'); await env.DB.prepare(`INSERT INTO audit_log (who,action,target,detail,created_at,panel) VALUES (?,?,?,?,?,?)`).bind('website', 'login paused (8 wrong passwords)', a ? a.number : 'unknown email', null, nowIso(), 'website').run(); }
  }
  if (good && lf) await env.DB.prepare(`DELETE FROM login_fails WHERE email=?`).bind(email).run();
  if (!good) return json({ ok: false, error: emailOn(env) ? 'That email and password don\'t match. Forgot it? Tap "Forgot password".' : 'That email and password don\'t match. Forgot it? Email wisconsinoutdoors88@gmail.com and we\'ll reset it.' }, 401);
  if (a.status === 'banned') return json({ ok: false, error: 'This account has been closed.' }, 403);
  const cookie = await startSession(env, a.id, req);
  return json({ ok: true, account: publicAccount(a) }, 200, { 'set-cookie': cookie });
}

async function logout(req, env) {
  const tok = cookieOf(req, 'wo_session');
  if (tok) await env.DB.prepare(`DELETE FROM sessions WHERE token_hash=?`).bind(await sha256(tok)).run();
  return json({ ok: true }, 200, { 'set-cookie': 'wo_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0' });
}

async function acceptTerms(req, env) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
  const s = await getSettings(env.DB);
  await env.DB.prepare(`UPDATE accounts SET terms_version=?, history=json_insert(COALESCE(history,'[]'),'$[#]',json_object('at',?,'what',?)) WHERE id=?`)
    .bind(s.terms_version, nowIso(), 'agreed to the Terms dated ' + s.terms_version, a.id).run();
  return json({ ok: true });
}

// Forgot password: emails a one-time link (good for 1 hour). Always answers the same way so nobody can test which emails have accounts.
// Password reset (Sections 20.A and 21.N.2): one emailed, single-use, expiring link that opens a dedicated Set New Password page.
// Same neutral answer whether or not the account exists. Limits per connection and per account never lock the owner out for long.
const RESET_MSG = 'If that email has an account, a reset link is on its way. Check your inbox (and spam) for an email from Wisconsin Outdoors. The link works for 1 hour.';
async function forgotPassword(req, env) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  if (!emailOn(env)) return json({ ok: false, error: 'Password reset emails are not set up yet. Email wisconsinoutdoors88@gmail.com and we\'ll help you.' }, 503);
  const rl = await limited(env, req, 'forgot', 10, 900);
  if (rl.blocked) return json({ ok: false, error: 'Too many reset requests from this connection. Please wait 15 minutes and try again.' }, 429);
  const email = clean(b.email, 200).toLowerCase();
  const a = isEmail(email) ? await env.DB.prepare(`SELECT * FROM accounts WHERE lower(email)=? AND status NOT IN ('deleted','banned') ORDER BY created_at DESC LIMIT 1`).bind(email).first() : null;
  if (a) {
    // Per account: at most 3 links in 15 minutes (quietly; the answer stays the same so nobody can test which emails exist).
    const recent = await env.DB.prepare(`SELECT COUNT(*) AS n FROM reset_tokens WHERE account_id=? AND created_at>?`).bind(a.id, new Date(Date.now() - 900e3).toISOString()).first();
    if (recent.n < 3) await sendResetLink(env, a, new URL(req.url).origin, 'member');
  }
  return json({ ok: true, message: RESET_MSG });
}
async function resetPassword(req, env) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  const rl = await limited(env, req, 'resetuse', 20, 900);
  if (rl.blocked) return json({ ok: false, error: 'Too many tries. Please wait 15 minutes and try again.' }, 429);
  const row = await env.DB.prepare(`SELECT * FROM reset_tokens WHERE hash=?`).bind(await sha256(String(b.token || ''))).first();
  if (b.check) return json({ ok: !!(row && !row.used && Date.parse(row.expires) > Date.now()), error: row && row.used ? 'That reset link was already used. Please ask for a new one.' : 'That reset link has expired. Please ask for a new one.' });
  if (!row || row.used || Date.parse(row.expires) < Date.now()) return json({ ok: false, expired: true, error: row && row.used ? 'That reset link was already used. Please ask for a new one.' : 'That reset link has expired or is not valid. Please ask for a new one.' }, 400);
  if (String(b.password || '') !== String(b.confirm == null ? b.password : b.confirm)) return json({ ok: false, error: 'The two passwords don\'t match.' }, 400);
  const bad = passwordProblem(b.password); if (bad) return json({ ok: false, error: bad }, 400);
  const pw = await hashPassword(b.password), n = nowIso();
  const acct = await env.DB.prepare(`SELECT number FROM accounts WHERE id=?`).bind(row.account_id).first();
  await env.DB.batch([
    env.DB.prepare(`UPDATE reset_tokens SET used=1, used_at=? WHERE account_id=? AND used=0`).bind(n, row.account_id),
    env.DB.prepare(`UPDATE accounts SET pw_hash=?, pw_salt=?, pw_temp=0, updated_at=? WHERE id=?`).bind(pw.hash, pw.salt, n, row.account_id),
    env.DB.prepare(`DELETE FROM sessions WHERE account_id=?`).bind(row.account_id),
    env.DB.prepare(`DELETE FROM login_fails WHERE email=(SELECT lower(email) FROM accounts WHERE id=?)`).bind(row.account_id),
    env.DB.prepare(`INSERT INTO audit_log (who,action,target,detail,created_at) VALUES ('member','password changed with reset link',?,NULL,?)`).bind(acct ? acct.number : row.account_id, n),
  ]);
  return json({ ok: true, message: 'Your password is changed. You were signed out everywhere else. Log in with your new password.' });
}

async function me(req, env) {
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: true, account: null });
  return json({ ok: true, account: publicAccount(a) });
}

async function changePassword(req, env) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Please log in again.' }, 401);
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  if (!(await checkPassword(String(b.current || ''), a.pw_hash, a.pw_salt))) return json({ ok: false, error: 'Your current password is not right.' }, 400);
  const bad = passwordProblem(b.password); if (bad) return json({ ok: false, error: bad }, 400);
  const pw = await hashPassword(b.password);
  await env.DB.batch([
    env.DB.prepare(`UPDATE accounts SET pw_hash=?, pw_salt=?, pw_temp=0, updated_at=? WHERE id=?`).bind(pw.hash, pw.salt, nowIso(), a.id),
    env.DB.prepare(`DELETE FROM sessions WHERE account_id=?`).bind(a.id),
  ]);
  const cookie = await startSession(env, a.id, req);
  return json({ ok: true }, 200, { 'set-cookie': cookie });
}

// A business edits its OWN listing. The server checks who is logged in and which listing is theirs on every request.
const OWNER_FIELDS = ['description', 'phone', 'website', 'facebook', 'hours', 'reviews_url', 'town', 'address', 'tagline', 'map_pin'];
async function myListing(req, env, m) {
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
  if (!a.listing_id) return json({ ok: false, error: 'This account has no business listing.' }, 400);
  const l = await env.DB.prepare(`SELECT * FROM listings WHERE id=?`).bind(a.listing_id).first();
  if (!l) return json({ ok: false, error: 'Listing not found.' }, 404);
  // This month's Business of the Month gets its own page with up to 10 products for the month.
  const bm = await currentAd(env.DB, monthSlotFor(new Date()));
  const botm = !!(bm.booking && bm.booking.listing_id === l.id);
  // Owners may fill in everything their plan includes, even before billing starts.
  // The public page shows it once the plan is active (until then it shows at the free level). Nothing is ever deleted.
  const lim = planLimits(a.plan, botm);
  const live = a.billing === 'paid' || a.billing === 'comped' || a.billing === 'never' || !(PLANS[a.plan]?.cents);
  const shown = live ? lim : planLimits(a.type === 'nonprofit' ? 'nonprofit' : 'free', botm);
  const canStyle = lim.style;
  const arr = (t) => { try { const v = JSON.parse(t || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
  const counts = (row) => {
    const g = arr(row.gallery), v = arr(row.videos), p = arr(row.products), links = allLinks(row);
    return { photos: g.length, logo: row.logo_media_id ? 1 : 0, videos: v.length, products: p.length, links: links.length,
      room: galleryRoom(lim, !!row.logo_media_id) };
  };
  if (m === 'GET') {
    return json({ ok: true, limits: lim, shown, planActive: live, plan: a.plan, planName: (PLANS[a.plan] || {}).name || '', used: counts(l), listing: {
      id: l.id, slug: l.slug, name: l.name, status: l.status, description: l.description, phone: l.phone, website: l.website, facebook: l.facebook, hours: l.hours,
      reviews_url: l.reviews_url, town: l.town, address: l.address, logo_media_id: l.logo_media_id, image_media_id: l.image_media_id,
      gallery: arr(l.gallery), videos: arr(l.videos), products: arr(l.products), links: arr(l.links), services: arr(l.services), faq: arr(l.faq),
      template: l.template, theme: l.theme, tagline: l.tagline, map_pin: l.map_pin, style: l.style ? JSON.parse(cleanStyle(l.style, arr(l.gallery))) : null,
      pending: (() => { try { return JSON.parse(l.pending_owner || 'null'); } catch { return null; } })(), review: l.review || null },
      growth: canStyle, botm, templates: TEMPLATES, themes: THEMES, styleOptions: STYLE_OPTIONS });
  }
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  if (['suspended', 'disabled', 'banned'].includes(a.status)) return json({ ok: false, error: 'Your account can\'t make changes right now. Please email wisconsinoutdoors88@gmail.com.' }, 403);
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  const sets = [], vals = [], notes = [];
  for (const k of OWNER_FIELDS) {
    if (!(k in b)) continue;
    let v = k === 'map_pin' ? (['exact', 'area', 'none'].includes(b[k]) ? b[k] : 'exact') : ['website', 'facebook', 'reviews_url'].includes(k) ? cleanUrl(b[k]) : clean(b[k], k === 'description' ? 1500 : k === 'tagline' ? 120 : 300);
    sets.push(`${k}=?`); vals.push(v || null);
  }
  const ownMedia = async (ids) => {
    const list = (Array.isArray(ids) ? ids : []).filter((x) => /^m_[a-z0-9]{12}$/.test(x));
    if (!list.length) return [];
    const { results } = await env.DB.prepare(`SELECT id FROM media WHERE id IN (${list.map(() => '?').join(',')}) AND (submission_ref=? OR submission_ref IS NULL)`).bind(...list, 'acct:' + a.id).all();
    const okIds = new Set(results.map((r) => r.id));
    return list.filter((x) => okIds.has(x));
  };
  let logo = l.logo_media_id;
  if ('logo_media_id' in b) {
    const lg = (await ownMedia([b.logo_media_id]))[0] || null;
    sets.push('logo_media_id=?'); vals.push(lg); logo = lg;
    if (lg) await env.DB.prepare(`UPDATE media SET approved=1, submission_ref=? WHERE id=?`).bind('acct:' + a.id, lg).run();
  }
  if ('gallery' in b) {
    // Photos past the plan's number are refused here; ones already saved before a downgrade stay stored (hidden), never deleted.
    const room = galleryRoom(lim, !!logo), before = arr(l.gallery);
    const want = await ownMedia(b.gallery);
    // Re-ordering or removing photos that were already saved is always fine; adding new ones must fit the plan.
    const onlyOld = want.every((x) => before.includes(x));
    const g = onlyOld ? want : want.slice(0, room);
    if (want.length > g.length) notes.push(`Your plan includes ${room} photo${room === 1 ? '' : 's'}${lim.total > room ? ' besides your logo' : ''}. The extra ${want.length - g.length} were not added.`);
    sets.push('gallery=?', 'image_media_id=?'); vals.push(JSON.stringify(g), g[0] || null);
    if (g.length) await env.DB.prepare(`UPDATE media SET approved=1, submission_ref=? WHERE id IN (${g.map(() => '?').join(',')})`).bind('acct:' + a.id, ...g).run();
  }
  if ('videos' in b) {
    if (!lim.videos && (Array.isArray(b.videos) ? b.videos : []).length) notes.push('Your plan does not include a video.');
    // A video is a link (YouTube, Facebook, Vimeo, TikTok, Instagram) or a video they uploaded themselves.
    const raw = Array.isArray(b.videos) ? b.videos : [];
    // Only a video they already had saved can stay as an uploaded file; new videos are YouTube, Vimeo or Facebook links.
    const had = new Set(arr(l.videos));
    const mine = new Set((await ownMedia(raw.filter((x) => /^m_[a-z0-9]{12}$/.test(x)))).filter((x) => had.has(x)));
    const okHost = (u) => { try { return /(^|\.)(youtube\.com|youtu\.be|vimeo\.com|facebook\.com|fb\.watch)$/i.test(new URL(u).hostname); } catch { return false; } };
    const v = raw.map((x) => (mine.has(x) ? x : cleanUrl(x))).filter((x) => mine.has(x) || (x && okHost(x))).slice(0, lim.videos);
    if (raw.length && !v.length && lim.videos) notes.push('Please use a YouTube, Vimeo or Facebook link for your video.');
    sets.push('videos=?'); vals.push(JSON.stringify(v));
    const ups = v.filter((x) => mine.has(x));
    if (ups.length) await env.DB.prepare(`UPDATE media SET approved=1, submission_ref=? WHERE id IN (${ups.map(() => '?').join(',')})`).bind('acct:' + a.id, ...ups).run();
  }
  if ('links' in b || 'website' in b || 'facebook' in b) {
    // Website + Facebook + extra links must fit the plan's number of links.
    const web = 'website' in b ? cleanUrl(b.website) : l.website, fb = 'facebook' in b ? cleanUrl(b.facebook) : l.facebook;
    const base = [web, fb].filter(Boolean).length;
    const keepPrivate = lim.links === 0;
    if (keepPrivate) {
      if (base || ('links' in b && cleanLinks(b.links, 10).length)) notes.push('Free listings do not show outside links. Your links are saved privately and will show when you move up to Starter or higher.');
    } else if (base > lim.links) return json({ ok: false, error: `Your plan includes ${lim.links} link${lim.links === 1 ? '' : 's'} in all. Pick your website OR your Facebook page.` }, 400);
    if ('links' in b && keepPrivate) {
      sets.push('links=?'); vals.push(JSON.stringify(cleanLinks(b.links, 10).filter((u) => u !== web && u !== fb)));
    } else if ('links' in b) {
      const extra = cleanLinks(b.links, 10).filter((u) => u !== web && u !== fb);
      const fit = extra.slice(0, Math.max(0, lim.links - base));
      if (extra.length > fit.length) notes.push(`Your plan includes ${lim.links} link${lim.links === 1 ? '' : 's'} in all (website and Facebook count). ${extra.length - fit.length} extra link${extra.length - fit.length === 1 ? ' was' : 's were'} not added.`);
      sets.push('links=?'); vals.push(JSON.stringify(fit));
    }
  }
  if ('style' in b) {
    if (!canStyle) return json({ ok: false, error: 'Page styles come with the Growth and Creator Plus plans (and with Business of the Month).' }, 400);
    const gal = 'gallery' in b ? b.gallery : arr(l.gallery);
    sets.push('style=?'); vals.push(cleanStyle(b.style, Array.isArray(gal) ? gal : []));
  }
  if ('template' in b || 'theme' in b) {
    if ('template' in b) { sets.push('template=?'); vals.push(canStyle && TEMPLATES[b.template] ? b.template : null); }
    if ('theme' in b) { sets.push('theme=?'); vals.push(THEMES[b.theme] ? b.theme : null); }
  }
  if ('products' in b) {
    const rawP = Array.isArray(b.products) ? b.products : [];
    const pmIds = new Set(await ownMedia(rawP.map((x) => x && x.media_id).filter(Boolean)));
    const all = rawP.map((x) => ({ name: clean(x.name, 80), price: clean(x.price, 20), link: cleanUrl(x.link), ...(pmIds.has(x.media_id) ? { media_id: x.media_id } : {}) })).filter((x) => x.name);
    if (all.length > lim.products) notes.push(lim.products ? `Your plan includes ${lim.products} product links.` : 'Your plan does not include products.');
    const keep = all.slice(0, lim.products);
    sets.push('products=?'); vals.push(JSON.stringify(keep));
    const pm = keep.map((x) => x.media_id).filter(Boolean);
    // Product photos are separate from the gallery: they never count against the 10 gallery photos.
    if (pm.length) await env.DB.prepare(`UPDATE media SET approved=1, submission_ref=? WHERE id IN (${pm.map(() => '?').join(',')})`).bind('acct:' + a.id, ...pm).run();
  }

  if ('services' in b && lim.page === 'site') { sets.push('services=?'); vals.push(JSON.stringify((Array.isArray(b.services) ? b.services : []).map((x) => ({ title: clean(x.title, 80), text: clean(x.text, 400) })).filter((x) => x.title).slice(0, 8))); }
  if ('faq' in b && lim.page === 'site') { sets.push('faq=?'); vals.push(JSON.stringify((Array.isArray(b.faq) ? b.faq : []).map((x) => ({ q: clean(x.q, 160), a: clean(x.a, 600) })).filter((x) => x.q && x.a).slice(0, 10))); }
  if (!sets.length) return json({ ok: false, error: 'Nothing to save.' }, 400);
  // Outside links, the street address and an exact map pin are checked by a person before they show (v26 rule).
  // Everything else saves right away. Free listings keep links private anyway, so those save directly.
  const HELD = ['website', 'facebook', 'reviews_url', 'links', 'address', 'map_pin', 'products'];
  const hold = {}, keepSets = [], keepVals = [];
  const urlsOf = (t) => { try { return JSON.stringify((JSON.parse(t || '[]') || []).map((x) => (x && x.link) || '').filter(Boolean).sort()); } catch { return '[]'; } };
  sets.forEach((st, i) => {
    const k = st.split('=')[0], v = vals[i];
    let held = HELD.includes(k) && String(v ?? '') !== String(l[k] ?? '');
    if (held && l.review && l.status === 'hidden') held = false;                // the whole listing is still waiting for its first approval
    if (held && ['website', 'facebook', 'links'].includes(k) && lim.links === 0) held = false;
    if (held && k === 'map_pin' && v !== 'exact') held = false;                 // hiding a pin more is always fine
    if (held && k === 'address' && !v) held = false;                            // removing an address is always fine
    if (held && k === 'links' && (!v || v === '[]')) held = false;              // removing links is always fine
    if (held && k === 'products' && urlsOf(v) === urlsOf(l.products)) held = false; // only new/changed product links wait
    if (held) hold[k] = v; else { keepSets.push(st); keepVals.push(v); }
  });
  if (Object.keys(hold).length) {
    let prev = {}; try { prev = JSON.parse(l.pending_owner || '{}') || {}; } catch {}
    const merged = { ...prev, ...hold };
    keepSets.push('pending_owner=?'); keepVals.push(JSON.stringify(merged));
    const ref = refCode();
    await env.DB.prepare(`INSERT INTO submissions (ref,kind,data,media_ids,status,created_at,account_id,mod_reason) VALUES (?,?,?,'[]','new',?,?,?)`).bind(ref, 'owner_change',
      JSON.stringify({ listing_id: l.id, listing_name: l.name, account: a.number, changes: merged }), nowIso(), a.id, 'Needs review: changes to outside links, address or exact map pin are checked by a person.').run();
    await recordDecision(env.DB, { objectType: 'listing_change', objectId: ref, account: a, decision: 'queued', rule: 'owner_link_change', reason: 'Outside links, address or exact map pin changed.' });
    notes.push('Your new links, address or map pin will show after a quick review.');
  }
  keepSets.push('owner_locked=1', 'updated_at=?'); keepVals.push(nowIso());
  await env.DB.prepare(`UPDATE listings SET ${keepSets.join(',')} WHERE id=?`).bind(...keepVals, a.listing_id).run();
  const after = await env.DB.prepare(`SELECT * FROM listings WHERE id=?`).bind(a.listing_id).first();
  return json({ ok: true, limits: lim, shown, used: counts(after), notes, message: notes.length ? 'Saved. ' + notes.join(' ') : 'Saved.' });
}

let _social = null;
const social = () => _social || (_social = makeSocial({ currentAccount, sameSite, readJson, limited, shortName, canAct, inList }));
let _app271 = null;
const app271 = () => _app271 || (_app271 = makeApp271({ currentAccount, sameSite, readJson, limited }));
let _v28 = null;
const v28 = () => _v28 || (_v28 = makeV28({ currentAccount, sameSite, readJson, limited }));
const shortName = (a) => a.type === 'member' ? String(a.name).split(/\s+/)[0] + (String(a.name).split(/\s+/)[1] ? ' ' + String(a.name).split(/\s+/)[1][0] + '.' : '') : a.name;
const canAct = (a) => a && a.status === 'active';
const inList = (ids) => ids.map(() => '?').join(',');

async function listPosts(req, env, url) {
  const before = clean(url.searchParams.get('before'), 30) || '9999';
  const a = await currentAccount(req, env);
  const { results } = await env.DB.prepare(`SELECT p.id,p.account_id,p.author,p.kind,p.county,p.body,p.media_ids,p.created_at,a.show_location,a.county AS a_county,a.state AS a_state
     FROM posts p LEFT JOIN accounts a ON a.id=p.account_id WHERE p.status='published' AND p.created_at<? ORDER BY p.created_at DESC LIMIT 20`).bind(before).all();
  const posts = results.map((p) => ({ ...p, media_ids: JSON.parse(p.media_ids || '[]') }));
  if (!posts.length) return json({ ok: true, posts: [], more: false });
  const ids = posts.map((p) => p.id), mids = [...new Set(posts.flatMap((p) => p.media_ids))];
  const [likes, mine, comments, kinds, saved] = await Promise.all([
    env.DB.prepare(`SELECT post_id, COUNT(*) AS n FROM post_likes WHERE post_id IN (${inList(ids)}) GROUP BY post_id`).bind(...ids).all(),
    a ? env.DB.prepare(`SELECT post_id FROM post_likes WHERE account_id=? AND post_id IN (${inList(ids)})`).bind(a.id, ...ids).all() : { results: [] },
    env.DB.prepare(`SELECT id,post_id,account_id,author,body,edited,created_at FROM post_comments WHERE status='published' AND post_id IN (${inList(ids)}) ORDER BY created_at LIMIT 600`).bind(...ids).all(),
    mids.length ? env.DB.prepare(`SELECT id, kind FROM media WHERE id IN (${inList(mids)})`).bind(...mids).all() : { results: [] },
    a ? env.DB.prepare(`SELECT object_id FROM favorites WHERE account_id=? AND object_type='post' AND object_id IN (${inList(ids)})`).bind(a.id, ...ids).all() : { results: [] },
  ]);
  const L = Object.fromEntries(likes.results.map((r) => [r.post_id, r.n])), M = new Set(mine.results.map((r) => r.post_id));
  const K = Object.fromEntries(kinds.results.map((r) => [r.id, r.kind || 'image'])), SV = new Set(saved.results.map((r) => r.object_id));
  const C = {};
  for (const c of comments.results) (C[c.post_id] = C[c.post_id] || []).push({ id: c.id, author: c.author, body: c.body, edited: !!c.edited, created_at: c.created_at, mine: !!(a && a.id === c.account_id) });
  return json({ ok: true, more: results.length === 20, posts: posts.map((p) => ({
    id: p.id, author: p.author, author_place: publicPlace({ show_location: p.show_location, county: p.a_county, state: p.a_state }), kind: p.kind, county: p.county, body: p.body, created_at: p.created_at,
    media_ids: p.media_ids, media: p.media_ids.map((id) => ({ id, kind: K[id] || 'image' })),
    likes: L[p.id] || 0, liked: M.has(p.id), saved: SV.has(p.id), comments: C[p.id] || [], mine: !!(a && a.id === p.account_id),
  })) });
}

async function newPost(req, env) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Please log in or join free to post.' }, 401);
  if (a.status !== 'active') return json({ ok: false, error: 'Your account can\'t post right now. Please email wisconsinoutdoors88@gmail.com.' }, 403);
  { const vb = await verifyBlock(env, a); if (vb) return vb; }
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  if (!b.agree_rules) return json({ ok: false, error: 'Please check the box to agree to the posting rules.' }, 400);
  const body = clean(b.body, 3000);
  const want = (Array.isArray(b.media) ? b.media : []).filter((x) => /^m_[a-z0-9]{12}$/.test(x)).slice(0, 6);
  if (body.length < 3 && !want.length) return json({ ok: false, error: 'Please write something or add a photo or video.' }, 400);
  const rl = await limited(env, req, 'post', 10, 3600);
  if (rl.blocked) return json({ ok: false, error: 'That\'s a lot of posts. Please wait a bit.' }, 429);
  // Only this member's own uploads can be attached: up to 4 photos and 1 video.
  let media = [];
  if (want.length) {
    const { results } = await env.DB.prepare(`SELECT id, kind FROM media WHERE id IN (${inList(want)}) AND (submission_ref IS NULL OR submission_ref=?)`).bind(...want, 'acct:' + a.id).all();
    const ok = Object.fromEntries(results.map((r) => [r.id, r.kind || 'image']));
    let ph = 0, vd = 0;
    for (const id of want) { const k = ok[id]; if (!k) continue; if (k === 'video' ? vd++ < 1 : ph++ < 4) media.push(id); }
  }
  const id = randomId('po-', 10), n = nowIso();
  // Rules decide: text-only posts from a Trusted member may go live automatically (when Melissa turns it on); everything else waits for a person.
  const d = await decide(env, { kind: 'post', account: a, text: body, hasMedia: media.length > 0, dupeOf: await isDuplicate(env.DB, 'posts', a.id, body) });
  if (d.status === 'blocked') { await recordDecision(env.DB, { objectType: 'post', objectId: 'new', account: a, decision: 'blocked', rule: d.rule, reason: d.reason }); return json({ ok: false, status: 'blocked', label: d.label, error: d.reason }, 409); }
  await env.DB.prepare(`INSERT INTO posts (id,account_id,author,kind,county,body,media_ids,status,created_at,updated_at,mod_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, a.id, shortName(a), clean(b.kind, 40) || null, clean(b.county, 60) || null, body || ' ', JSON.stringify(media), d.status, n, n, d.label + ': ' + d.reason).run();
  if (media.length) await env.DB.prepare(`UPDATE media SET submission_ref=?, approved=? WHERE id IN (${inList(media)})`).bind('post:' + id, d.status === 'published' ? 1 : 0, ...media).run();
  await recordDecision(env.DB, { objectType: 'post', objectId: id, account: a, decision: d.status === 'published' ? 'auto_approved' : 'queued', rule: d.rule, reason: d.reason });
  if (d.status !== 'published') await notifyOwner(env, 'post', 'a post is waiting for review', `${shortName(a)} posted${media.length ? ' with ' + media.length + ' photo/video' : ''}. It waits in Approvals.`);
  return json({ ok: true, id, status: d.status, label: d.label, reason: d.reason });
}

async function deletePost(req, env, id) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
  const r = await env.DB.prepare(`UPDATE posts SET status='deleted', updated_at=? WHERE id=? AND account_id=? AND status='published'`).bind(nowIso(), id, a.id).run();
  return r.meta && r.meta.changes ? json({ ok: true }) : json({ ok: false, error: 'You can only delete your own posts.' }, 403);
}

async function toggleLike(req, env, postId) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Log in or join free to like posts.' }, 401);
  if (!canAct(a)) return json({ ok: false, error: 'Your account can\'t do that right now.' }, 403);
  const post = await env.DB.prepare(`SELECT account_id FROM posts WHERE id=? AND status='published'`).bind(postId).first();
  if (!post) return json({ ok: false, error: 'That post is gone.' }, 404);
  const had = await env.DB.prepare(`SELECT 1 FROM post_likes WHERE post_id=? AND account_id=?`).bind(postId, a.id).first();
  if (had) await env.DB.prepare(`DELETE FROM post_likes WHERE post_id=? AND account_id=?`).bind(postId, a.id).run();
  else {
    await env.DB.prepare(`INSERT OR IGNORE INTO post_likes (post_id,account_id,created_at) VALUES (?,?,?)`).bind(postId, a.id, nowIso()).run();
    if (post.account_id !== a.id) await notify(env, post.account_id, `${shortName(a)} liked your post.`, '#feed');
  }
  const c = await env.DB.prepare(`SELECT COUNT(*) AS n FROM post_likes WHERE post_id=?`).bind(postId).first();
  return json({ ok: true, liked: !had, likes: c.n });
}

async function newComment(req, env, postId) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Log in or join free to comment.' }, 401);
  if (!canAct(a)) return json({ ok: false, error: 'Your account can\'t comment right now.' }, 403);
  { const vb = await verifyBlock(env, a); if (vb) return vb; }
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  const body = clean(b.body, 1500);
  if (body.length < 1) return json({ ok: false, error: 'Write a comment first.' }, 400);
  const rl = await limited(env, req, 'comment', 40, 3600);
  if (rl.blocked) return json({ ok: false, error: 'That\'s a lot of comments. Please wait a bit.' }, 429);
  const post = await env.DB.prepare(`SELECT account_id FROM posts WHERE id=? AND status='published'`).bind(postId).first();
  if (!post) return json({ ok: false, error: 'That post is gone.' }, 404);
  const id = randomId('co-', 10), n = nowIso();
  const d = await decide(env, { kind: 'comment', account: a, text: body, dupeOf: await isDuplicate(env.DB, 'post_comments', a.id, body) });
  if (d.status === 'blocked') return json({ ok: false, status: 'blocked', label: d.label, error: d.reason }, 409);
  await env.DB.prepare(`INSERT INTO post_comments (id,post_id,account_id,author,body,created_at,updated_at,status,mod_reason) VALUES (?,?,?,?,?,?,?,?,?)`).bind(id, postId, a.id, shortName(a), body, n, n, d.status, d.label + ': ' + d.reason).run();
  await recordDecision(env.DB, { objectType: 'comment', objectId: id, account: a, decision: d.status === 'published' ? 'auto_approved' : 'queued', rule: d.rule, reason: d.reason });
  if (d.status === 'published' && post.account_id !== a.id) await notify(env, post.account_id, `${shortName(a)} commented on your post: "${body.slice(0, 60)}"`, '#feed');
  return json({ ok: true, status: d.status, label: d.label, reason: d.reason, comment: { id, author: shortName(a), body, edited: false, created_at: n, mine: true, pending: d.status !== 'published' } });
}

async function editComment(req, env, id, m) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
  if (m === 'DELETE') {
    const r = await env.DB.prepare(`UPDATE post_comments SET status='deleted', updated_at=? WHERE id=? AND account_id=?`).bind(nowIso(), id, a.id).run();
    return r.meta && r.meta.changes ? json({ ok: true }) : json({ ok: false, error: 'You can only delete your own comments.' }, 403);
  }
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  const body = clean(b.body, 1500);
  if (!body) return json({ ok: false, error: 'Write something first.' }, 400);
  const d = await decide(env, { kind: 'comment', account: a, text: body });
  const r = await env.DB.prepare(`UPDATE post_comments SET body=?, edited=1, updated_at=?, status=?, mod_reason=? WHERE id=? AND account_id=? AND status IN ('published','pending')`).bind(body, nowIso(), d.status === 'published' ? 'published' : 'pending', d.label + ': ' + d.reason, id, a.id).run();
  if (r.meta && r.meta.changes) await recordDecision(env.DB, { objectType: 'comment', objectId: id, account: a, decision: d.status === 'published' ? 'auto_approved' : 'queued', rule: 'edit:' + d.rule, reason: d.reason });
  return r.meta && r.meta.changes ? json({ ok: true, body, status: d.status, label: d.label, reason: d.reason }) : json({ ok: false, error: 'You can only edit your own comments.' }, 403);
}

const REPORT_TYPES = ['post', 'comment', 'topic', 'reply', 'listing', 'event'];
async function report(req, env) {
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  if (!REPORT_TYPES.includes(b.type) || !/^[a-z0-9_-]{3,40}$/i.test(String(b.id || ''))) return json({ ok: false, error: 'Something was missing.' }, 400);
  const rl = await limited(env, req, 'report', 20, 3600);
  if (rl.blocked) return json({ ok: false, error: 'Thanks. We already have your reports.' }, 429);
  const a = await currentAccount(req, env);
  await env.DB.prepare(`INSERT INTO reports (id,object_type,object_id,account_id,reason,details,created_at) VALUES (?,?,?,?,?,?,?)`)
    .bind(randomId('rp-', 10), b.type, b.id, a ? a.id : null, clean(b.reason, 60) || 'Other', clean(b.details, 500) || null, nowIso()).run();
  const own = { post: 'posts', comment: 'post_comments', topic: 'forum_topics', reply: 'forum_replies' }[b.type];
  if (own) {
    const row = await env.DB.prepare(`SELECT account_id FROM ${own} WHERE id=?`).bind(b.id).first();
    if (row && row.account_id) {
      await env.DB.prepare(`UPDATE accounts SET trust_hold=1 WHERE id=?`).bind(row.account_id).run();
      await recordDecision(env.DB, { objectType: b.type, objectId: b.id, account: row.account_id, decision: 'reported', rule: 'report_hold', reason: 'Reported, so the author is reviewed by a person until the report is closed.' });
    }
  }
  await notifyOwner(env, 'report', 'something was reported', `A ${b.type} was reported: ${clean(b.reason, 60) || 'Other'}.`);
  return json({ ok: true });
}

const SAVE_TYPES = ['place', 'business', 'post', 'event'];
async function toggleSave(req, env) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Log in or join free to save things.' }, 401);
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  if (!SAVE_TYPES.includes(b.type) || !/^[a-z0-9_:.-]{1,80}$/i.test(String(b.id || ''))) return json({ ok: false, error: 'Something was missing.' }, 400);
  const had = await env.DB.prepare(`SELECT 1 FROM favorites WHERE account_id=? AND object_type=? AND object_id=?`).bind(a.id, b.type, b.id).first();
  if (had) await env.DB.prepare(`DELETE FROM favorites WHERE account_id=? AND object_type=? AND object_id=?`).bind(a.id, b.type, b.id).run();
  else {
    const c = await env.DB.prepare(`SELECT COUNT(*) AS n FROM favorites WHERE account_id=?`).bind(a.id).first();
    if (c.n >= 1000) return json({ ok: false, error: 'You have saved the most we allow (1,000). Remove some first.' }, 400);
    await env.DB.prepare(`INSERT OR IGNORE INTO favorites (account_id,object_type,object_id,label,created_at) VALUES (?,?,?,?,?)`).bind(a.id, b.type, b.id, clean(b.label, 120) || null, nowIso()).run();
  }
  return json({ ok: true, saved: !had });
}

async function mySaved(req, env) {
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
  const { results } = await env.DB.prepare(`SELECT object_type AS type, object_id AS id, label, created_at FROM favorites WHERE account_id=? ORDER BY created_at DESC LIMIT 1000`).bind(a.id).all();
  return json({ ok: true, items: results });
}

async function notify(env, accountId, text, link) {
  try { await env.DB.prepare(`INSERT INTO notifications (id,account_id,text,link,created_at) VALUES (?,?,?,?,?)`).bind(randomId('nt-', 10), accountId, String(text).slice(0, 200), link || null, nowIso()).run(); } catch (e) { console.error(e); }
}

async function myNotifications(req, env, url) {
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
  const { results } = await env.DB.prepare(`SELECT id,text,link,seen,created_at FROM notifications WHERE account_id=? ORDER BY created_at DESC LIMIT 50`).bind(a.id).all();
  if (url.searchParams.get('mark') === 'seen') await env.DB.prepare(`UPDATE notifications SET seen=1 WHERE account_id=? AND seen=0`).bind(a.id).run();
  return json({ ok: true, items: results, unseen: results.filter((r) => !r.seen).length });
}

// ----- forums -----
async function forumHome(env) {
  const [counts, recent] = await Promise.all([
    env.DB.prepare(`SELECT board, COUNT(*) AS topics, SUM(reply_count) AS replies, MAX(last_at) AS last_at FROM forum_topics WHERE status='published' GROUP BY board`).all(),
    env.DB.prepare(`SELECT id,board,author,title,reply_count,last_at FROM forum_topics WHERE status='published' ORDER BY last_at DESC LIMIT 10`).all(),
  ]);
  const C = Object.fromEntries(counts.results.map((r) => [r.board, r]));
  return json({ ok: true, boards: FORUM_BOARDS.map(([id, name, about]) => ({ id, name, about, topics: (C[id] || {}).topics || 0, replies: (C[id] || {}).replies || 0, last_at: (C[id] || {}).last_at || null })), recent: recent.results });
}

async function forumTopics(env, url) {
  const board = url.searchParams.get('board') || '';
  const q = clean(url.searchParams.get('q'), 80);
  const page = Math.max(0, Math.min(200, Number(url.searchParams.get('page') || 0)));
  let sql = `SELECT id,board,author,title,substr(body,1,200) AS preview,pinned,locked,reply_count,last_at,created_at FROM forum_topics WHERE status='published'`;
  const vals = [];
  if (FORUM_BOARDS.some((b) => b[0] === board)) { sql += ` AND board=?`; vals.push(board); }
  if (q) { sql += ` AND (title LIKE ? OR body LIKE ?)`; vals.push('%' + q + '%', '%' + q + '%'); }
  sql += ` ORDER BY pinned DESC, last_at DESC LIMIT 26 OFFSET ?`; vals.push(page * 25);
  const { results } = await env.DB.prepare(sql).bind(...vals).all();
  return json({ ok: true, topics: results.slice(0, 25), more: results.length > 25 });
}

async function forumTopic(req, env, id) {
  const a = await currentAccount(req, env);
  const t = await env.DB.prepare(`SELECT id,board,account_id,author,title,body,pinned,locked,reply_count,last_at,created_at FROM forum_topics WHERE id=? AND status='published'`).bind(id).first();
  if (!t) return json({ ok: false, error: 'That topic is gone.' }, 404);
  const { results } = await env.DB.prepare(`SELECT id,account_id,author,body,created_at FROM forum_replies WHERE topic_id=? AND status='published' ORDER BY created_at LIMIT 500`).bind(id).all();
  const mine = (x) => !!(a && a.id === x);
  return json({ ok: true, topic: { ...t, account_id: undefined, mine: mine(t.account_id) }, replies: results.map((r) => ({ id: r.id, author: r.author, body: r.body, created_at: r.created_at, mine: mine(r.account_id) })) });
}

async function newTopic(req, env) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Log in or join free to start a topic.' }, 401);
  if (!canAct(a)) return json({ ok: false, error: 'Your account can\'t post right now.' }, 403);
  { const vb = await verifyBlock(env, a); if (vb) return vb; }
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  if (!b.agree_rules) return json({ ok: false, error: 'Please check the box to agree to the posting rules.' }, 400);
  const board = String(b.board || '');
  if (!FORUM_BOARDS.some((x) => x[0] === board)) return json({ ok: false, error: 'Pick a forum.' }, 400);
  const title = clean(b.title, 140), body = clean(b.body, 5000);
  if (title.length < 3 || body.length < 3) return json({ ok: false, error: 'Add a title and a message.' }, 400);
  const rl = await limited(env, req, 'topic', 8, 3600);
  if (rl.blocked) return json({ ok: false, error: 'That\'s a lot of topics. Please wait a bit.' }, 429);
  const id = randomId('ft-', 10), n = nowIso();
  const d = await decide(env, { kind: 'topic', account: a, text: title + '\n' + body, dupeOf: await isDuplicate(env.DB, 'forum_topics', a.id, body) });
  if (d.status === 'blocked') return json({ ok: false, status: 'blocked', label: d.label, error: d.reason }, 409);
  await env.DB.prepare(`INSERT INTO forum_topics (id,board,account_id,author,title,body,last_at,created_at,updated_at,status,mod_reason) VALUES (?,?,?,?,?,?,?,?,?,?,?)`).bind(id, board, a.id, shortName(a), title, body, n, n, n, d.status, d.label + ': ' + d.reason).run();
  await recordDecision(env.DB, { objectType: 'topic', objectId: id, account: a, decision: d.status === 'published' ? 'auto_approved' : 'queued', rule: d.rule, reason: d.reason });
  return json({ ok: true, id, status: d.status, label: d.label, reason: d.reason });
}

async function newReply(req, env, topicId) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Log in or join free to reply.' }, 401);
  if (!canAct(a)) return json({ ok: false, error: 'Your account can\'t post right now.' }, 403);
  { const vb = await verifyBlock(env, a); if (vb) return vb; }
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  const body = clean(b.body, 5000);
  if (body.length < 1) return json({ ok: false, error: 'Write a reply first.' }, 400);
  const t = await env.DB.prepare(`SELECT account_id, title, locked FROM forum_topics WHERE id=? AND status='published'`).bind(topicId).first();
  if (!t) return json({ ok: false, error: 'That topic is gone.' }, 404);
  if (t.locked) return json({ ok: false, error: 'This topic is locked, so no new replies.' }, 403);
  const rl = await limited(env, req, 'reply', 40, 3600);
  if (rl.blocked) return json({ ok: false, error: 'That\'s a lot of replies. Please wait a bit.' }, 429);
  const id = randomId('fr-', 10), n = nowIso();
  const d = await decide(env, { kind: 'reply', account: a, text: body, dupeOf: await isDuplicate(env.DB, 'forum_replies', a.id, body) });
  if (d.status === 'blocked') return json({ ok: false, status: 'blocked', label: d.label, error: d.reason }, 409);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO forum_replies (id,topic_id,account_id,author,body,created_at,updated_at,status,mod_reason) VALUES (?,?,?,?,?,?,?,?,?)`).bind(id, topicId, a.id, shortName(a), body, n, n, d.status, d.label + ': ' + d.reason),
    env.DB.prepare(`UPDATE forum_topics SET reply_count=(SELECT COUNT(*) FROM forum_replies WHERE topic_id=? AND status='published'), last_at=CASE WHEN ?='published' THEN ? ELSE last_at END WHERE id=?`).bind(topicId, d.status, n, topicId),
  ]);
  await recordDecision(env.DB, { objectType: 'reply', objectId: id, account: a, decision: d.status === 'published' ? 'auto_approved' : 'queued', rule: d.rule, reason: d.reason });
  if (d.status === 'published' && t.account_id !== a.id) await notify(env, t.account_id, `${shortName(a)} replied to your topic "${String(t.title).slice(0, 50)}"`, '#forums/' + topicId);
  return json({ ok: true, status: d.status, label: d.label, reason: d.reason, reply: { id, author: shortName(a), body, created_at: n, mine: true, pending: d.status !== 'published' } });
}

async function deleteForumItem(req, env, kind, id) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
  const table = kind === 'topics' ? 'forum_topics' : 'forum_replies';
  const r = await env.DB.prepare(`UPDATE ${table} SET status='deleted', updated_at=? WHERE id=? AND account_id=?`).bind(nowIso(), id, a.id).run();
  if (!(r.meta && r.meta.changes)) return json({ ok: false, error: 'You can only delete your own posts.' }, 403);
  if (kind === 'replies') {
    const row = await env.DB.prepare(`SELECT topic_id FROM forum_replies WHERE id=?`).bind(id).first();
    if (row) await env.DB.prepare(`UPDATE forum_topics SET reply_count=(SELECT COUNT(*) FROM forum_replies WHERE topic_id=? AND status='published') WHERE id=?`).bind(row.topic_id, row.topic_id).run();
  }
  return json({ ok: true });
}

// Calendar feed people can subscribe to in Google Calendar, Apple Calendar or Outlook.
async function icsFeed(env, url) {
  const { results } = await env.DB.prepare(`SELECT * FROM events WHERE status='published' ORDER BY starts LIMIT 800`).all();
  const esc = (t) => String(t || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const dt = (s) => String(s || '').replace(/[-:]/g, '').slice(0, 13).padEnd(13, '0') + '00';
  const fold = (line) => line.match(/.{1,73}/g).join('\r\n ');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Wisconsin Outdoors//Events//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'X-WR-CALNAME:Wisconsin Outdoors events', 'X-WR-TIMEZONE:America/Chicago', 'REFRESH-INTERVAL;VALUE=DURATION:PT6H'];
  const stamp = nowIso().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  for (const e of results) {
    const start = dt(e.starts), end = e.ends ? dt(e.ends) : start;
    lines.push('BEGIN:VEVENT', `UID:${e.id}@wisconsin-outdoors`, `DTSTAMP:${stamp}`, `DTSTART;TZID=America/Chicago:${start}`, `DTEND;TZID=America/Chicago:${end}`,
      fold(`SUMMARY:${esc(e.title)}`), fold(`LOCATION:${esc([e.venue, e.town].filter(Boolean).join(', '))}`),
      fold(`DESCRIPTION:${esc([e.description, e.admission === 'free' ? 'Free to attend.' : e.price_text, e.fees_note, e.registration_url || e.source_url].filter(Boolean).join('\n'))}`),
      e.registration_url || e.source_url ? fold(`URL:${e.registration_url || e.source_url}`) : null, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return new Response(lines.filter(Boolean).join('\r\n') + '\r\n', { headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'public, max-age=1800' } });
}

// ---------- map pins: small records for the area on screen, so the map stays quick with thousands of places ----------
async function pins(env, url) {
  const q = url.searchParams, num = (k, d) => { const v = Number(q.get(k)); return Number.isFinite(v) ? v : d; };
  const s = num('s', 42.4), w = num('w', -92.9), n = num('n', 47.1), e = num('e', -86.2);
  const kind = q.get('kind') || 'all';
  const out = { ok: true, biz: [], places: [] };
  if (kind === 'all' || kind === 'biz') {
    const { results } = await env.DB.prepare(`SELECT id,name,category,town,lat,lon,map_pin FROM listings WHERE status='published' AND lat IS NOT NULL
        AND COALESCE(map_pin,'exact')!='none' AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? LIMIT 4000`).bind(s, n, w, e).all();
    out.biz = results.map((r) => r.map_pin === 'area' ? { ...r, lat: Math.round(r.lat * 50) / 50, lon: Math.round(r.lon * 50) / 50 } : r);
  }
  if (kind === 'all' || kind === 'places') {
    const { results } = await env.DB.prepare(`SELECT id,name,layer,county,lat,lon FROM places WHERE status='published' AND lat BETWEEN ? AND ? AND lon BETWEEN ? AND ? LIMIT 6000`).bind(s, n, w, e).all();
    out.places = results;
  }
  return json(out, 200, { 'cache-control': 'public, max-age=300' });
}

// ---------- a private preview of draft changes (link made in the admin, good for 2 hours) ----------
async function previewListing(env, token) {
  const r = await env.DB.prepare(`SELECT data, expires FROM previews WHERE token=?`).bind(token).first();
  if (!r || r.expires < nowIso()) return json({ ok: false, error: 'This preview link has expired. Make a new one in the admin.' }, 404);
  const l = JSON.parse(r.data);
  const o = await env.DB.prepare(`SELECT plan, billing, status, type FROM accounts WHERE listing_id=? AND status!='deleted' LIMIT 1`).bind(l.id).first();
  publicTrim(l, o, null);
  return json({ ok: true, listing: l, preview: true }, 200, { 'x-robots-tag': 'noindex' });
}

// ---------- Saved Trip Board: members combine places, businesses and events into a trip ----------
const TRIP_TYPES = ['place', 'business', 'event', 'note'];
function cleanTripItems(v) {
  return (Array.isArray(v) ? v : []).slice(0, 60).map((x) => ({ type: TRIP_TYPES.includes(x && x.type) ? x.type : 'note', id: clean(x && x.id, 60) || null,
    label: clean(x && x.label, 160) || 'Stop', day: Math.max(1, Math.min(14, Math.floor(Number(x && x.day)) || 1)), note: clean(x && x.note, 300) || null,
    lat: Number.isFinite(Number(x && x.lat)) && x.lat !== null && x.lat !== '' ? Number(x.lat) : null, lon: Number.isFinite(Number(x && x.lon)) && x.lon !== null && x.lon !== '' ? Number(x.lon) : null,
    date: /^\d{4}-\d{2}-\d{2}/.test((x && x.date) || '') ? String(x.date).slice(0, 16) : null }));
}
async function trips(req, env, m) {
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Log in to save trips.' }, 401);
  if (m === 'GET') {
    const { results } = await env.DB.prepare(`SELECT * FROM trips WHERE account_id=? ORDER BY updated_at DESC LIMIT 50`).bind(a.id).all();
    return json({ ok: true, items: results.map((t) => ({ ...t, items: JSON.parse(t.items || '[]') })) });
  }
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  const c = await env.DB.prepare(`SELECT COUNT(*) AS n FROM trips WHERE account_id=?`).bind(a.id).first();
  if (c.n >= 50) return json({ ok: false, error: 'You have 50 trips saved. Delete one first.' }, 400);
  const id = randomId('tr-', 10), n = nowIso();
  await env.DB.prepare(`INSERT INTO trips (id,account_id,name,items,created_at,updated_at) VALUES (?,?,?,?,?,?)`)
    .bind(id, a.id, clean(b.name, 80) || 'My trip', JSON.stringify(cleanTripItems(b.items)), n, n).run();
  return json({ ok: true, id });
}
async function trip(req, env, m, id) {
  const t = await env.DB.prepare(`SELECT * FROM trips WHERE id=?`).bind(id).first();
  const a = await currentAccount(req, env);
  // A shared trip can be opened by anyone with the link (read only). Only the owner changes it.
  if (m === 'GET') {
    if (!t || (!(a && a.id === t.account_id) && !t.share)) return json({ ok: false, error: 'Trip not found.' }, 404);
    return json({ ok: true, trip: { id: t.id, name: t.name, items: JSON.parse(t.items || '[]'), mine: !!(a && a.id === t.account_id), shared: !!t.share } });
  }
  if (!a || !t || t.account_id !== a.id) return json({ ok: false, error: 'Trip not found.' }, 404);
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  if (m === 'DELETE') { await env.DB.prepare(`DELETE FROM trips WHERE id=?`).bind(id).run(); return json({ ok: true }); }
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  await env.DB.prepare(`UPDATE trips SET name=COALESCE(?,name), items=COALESCE(?,items), share=?, updated_at=? WHERE id=?`)
    .bind(clean(b.name, 80) || null, 'items' in b ? JSON.stringify(cleanTripItems(b.items)) : null, b.share ? 'yes' : (b.share === false ? null : t.share), nowIso(), id).run();
  return json({ ok: true });
}


// ----- Email verification (v26): a one-time link, good for 2 days. Needed before an account can become Trusted. -----
async function mailVerify(env, req, a) {
  const tok = randomId('', 32), n = new Date();
  await env.DB.prepare(`INSERT INTO verify_tokens (hash,account_id,expires,used,created_at) VALUES (?,?,?,0,?)`).bind(await sha256(tok), a.id, new Date(n.getTime() + 2 * 864e5).toISOString(), n.toISOString()).run();
  const site = new URL(req.url).origin;
  return sendEmail(env, { to: a.email, kind: 'verify email', subject: 'Confirm your email for Wisconsin Outdoors',
    text: `Hi ${a.name},\n\nPlease confirm this is your email address by opening this link within 2 days:\n\n${site}/#verify-${tok}\n\nIf you didn't make a Wisconsin Outdoors account, you can ignore this email.\n\nWisconsin Outdoors` });
}
async function sendVerify(req, env) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
  if (a.email_verified) return json({ ok: true, message: 'Your email is already confirmed.' });
  if (!emailOn(env)) return json({ ok: false, error: 'Confirmation emails are not set up yet. You can keep using the site; we\'ll ask again later.' }, 503);
  const rl = await limited(env, req, 'verify', 4, 3600);
  if (rl.blocked) return json({ ok: false, error: 'Too many tries. Please wait an hour.' }, 429);
  const r = await mailVerify(env, req, a);
  return r.ok ? json({ ok: true, message: 'Check your inbox (and spam) for a confirmation link.' }) : json({ ok: false, error: 'The email did not send. Please try again later.' }, 502);
}
async function confirmVerify(req, env) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  const row = await env.DB.prepare(`SELECT * FROM verify_tokens WHERE hash=?`).bind(await sha256(String(b.token || ''))).first();
  if (!row || row.used || Date.parse(row.expires) < Date.now()) return json({ ok: false, error: 'That link has expired or was already used. Log in and ask for a new one from My account.' }, 400);
  await env.DB.batch([
    env.DB.prepare(`UPDATE verify_tokens SET used=1 WHERE hash=?`).bind(row.hash),
    env.DB.prepare(`UPDATE accounts SET email_verified=1, email_verified_at=?, history=json_insert(COALESCE(history,'[]'),'$[#]',json_object('at',?,'what','confirmed their email')) WHERE id=?`).bind(nowIso(), nowIso(), row.account_id),
  ]);
  return json({ ok: true, message: 'Thanks! Your email is confirmed.' });
}


// ----- v26 Dec 3: members choose whether their county/state shows next to their name (off unless they turn it on) -----
async function mePrivacy(req, env) {
  if (!sameSite(req)) return json({ ok: false, error: 'Blocked.' }, 403);
  const a = await currentAccount(req, env);
  if (!a) return json({ ok: false, error: 'Please log in.' }, 401);
  let b; try { b = await readJson(req); } catch { return json({ ok: false, error: 'Please try again.' }, 400); }
  const sets = [], vals = [], what = [];
  if ('show_location' in b) { sets.push('show_location=?'); vals.push(b.show_location ? 1 : 0); what.push(b.show_location ? 'location shown on posts' : 'location hidden'); }
  if ('town' in b) { sets.push('town=?'); vals.push(clean(b.town, 80) || null); what.push('town updated'); }
  if ('county' in b || 'state' in b) {
    if (/outside wisconsin/i.test(b.county || '')) { const st = String(b.state || '').toUpperCase(); if (!US_STATES[st]) return json({ ok: false, error: 'Please pick your state.' }, 400); sets.push('county=?', 'state=?'); vals.push(null, st); }
    else { const c = wiCounty(b.county); if (!c) return json({ ok: false, error: 'Please pick your Wisconsin county.' }, 400); sets.push('county=?', 'state=?'); vals.push(c, 'WI'); }
    what.push('location updated');
  }
  if (!sets.length) return json({ ok: false, error: 'Nothing to save.' }, 400);
  await env.DB.prepare(`UPDATE accounts SET ${sets.join(',')}, history=json_insert(COALESCE(history,'[]'),'$[#]',json_object('at',?,'what',?)) WHERE id=?`).bind(...vals, nowIso(), what.join(', '), a.id).run();
  const after = await env.DB.prepare(`SELECT * FROM accounts WHERE id=?`).bind(a.id).first();
  return json({ ok: true, account: publicAccount(after), message: 'Saved.' });
}
// Once confirmation emails work, an account must confirm its email before posting, commenting or starting topics.
async function verifyBlock(env, a) {
  if (!a || a.email_verified || !emailOn(env)) return null;
  return json({ ok: false, needVerify: true, error: 'Please confirm your email first. Open the link we emailed you, or tap "Send the link" in My account.' }, 403);
}

// Site Content preview: a private link from the admin shows the unpublished wording (good for 2 hours).
async function contentPreview(env, url) {
  const t = String(url.searchParams.get('t') || '');
  const row = await env.DB.prepare(`SELECT v FROM settings WHERE k='content_preview'`).first();
  let ok = false; try { const p = JSON.parse(row && row.v || '{}'); ok = t.length >= 20 && p.tok === t && Date.parse(p.exp) > Date.now(); } catch {}
  if (!ok) return json({ ok: false, error: 'This preview link has expired. Make a new one in the admin.' }, 403);
  const { results } = await env.DB.prepare(`SELECT key, draft, published FROM site_content`).all();
  const by = Object.fromEntries(results.map((r) => [r.key, r.draft != null ? r.draft : r.published]));
  return json({ ok: true, content: CONTENT_ITEMS.filter((i) => by[i.key] != null).map((i) => ({ key: i.key, find: i.find, value: by[i.key] })) }, 200, { 'cache-control': 'no-store' });
}
