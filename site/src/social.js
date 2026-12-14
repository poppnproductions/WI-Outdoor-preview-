// Wisconsin Outdoors v27.1 (Section 21.M): Community Feed, threaded replies, follows, blocks, mutes,
// adult private messages and business messages. Everything here is checked on the server for the signed-in account.
// Private messages are stored on Wisconsin Outdoors' own database. They are NOT end-to-end encrypted, and the site never says they are.

import { json, nowIso, randomId, clean, getSettings, decide, recordDecision, isDuplicate, notifyOwner, publicPlace,
  linksIn, linkProblem, wiCounty, emailOn, slugify, planLimits, allLinks, notifyMember, commentLive } from '../../shared/core.js';

export const REACTIONS = ['like', 'nice', 'love', 'fire'];   // V28 contract 4: Like, Nice one, Love, Fire
export const FEED_CATEGORIES = ['Fishing', 'Hunting', 'Trails & hiking', 'Paddling', 'Camping', 'Wildlife', 'Ice & snow', 'Family outdoors', 'Gear', 'Conservation', 'Other'];
export const BIZ_TOPICS = ['Products', 'Services', 'Availability', 'Directions', 'Contact the business'];
export const NOTIFY_KINDS = { replies: 'Replies to my posts and comments', mentions: 'When someone @mentions me', follows: 'New followers and follow requests', reactions: 'Reactions to my posts', messages: 'New private messages', requests: 'New message requests', business: 'Business inquiries (business owners)' };
const DEFAULT_PREFS = { replies: true, mentions: true, follows: true, reactions: true, messages: true, requests: true, business: true };
const DM_PRIVACY = ['nobody', 'approved', 'verified'];

// Spam score 0-100 for a private message. 80+ is refused, 40+ is delivered with a warning.
export function spamScore(text) {
  const t = String(text || ''), links = linksIn(t);
  let s = 0;
  s += Math.min(links.length, 4) * 12;
  if (links.some((u) => linkProblem(u))) s += 25;
  if (/\b(whats\s?app|telegram|signal me|cash\s?app|gift\s?cards?|wire (the )?money|bitcoin|crypto|usdt|investment opportunit|guaranteed (profit|return)|sugar (daddy|mommy)|act now|click here|verify your account|send (me )?your (password|code))\b/i.test(t)) s += 45;
  if (t.length > 20 && t.replace(/[^A-Z]/g, '').length / t.replace(/[^A-Za-z]/g, '').length > 0.7) s += 15;
  if (/(.)\1{9,}/.test(t)) s += 15;
  if (/\$\d{3,}/.test(t) && /\b(win|won|prize|claim|reward)\b/i.test(t)) s += 30;
  return Math.min(100, s);
}
export function linkWarning(text) {
  const links = linksIn(text);
  if (!links.length) return null;
  const bad = links.map(linkProblem).find(Boolean);
  return bad ? `Careful: this message has ${bad}. Wisconsin Outdoors never asks for passwords or payment in messages.` : 'This message has a link. Only open links from people you trust.';
}
// Central Time "open now" from simple business hours: {days:[1,2,3,4,5], open:'08:00', close:'17:00'}.
export function bizOpenNow(hours, date = new Date()) {
  if (!hours || !Array.isArray(hours.days) || !hours.open || !hours.close) return null;
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(date);
  const g = (k) => f.find((x) => x.type === k).value;
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(g('weekday'));
  const hm = (g('hour') === '24' ? '00' : g('hour')) + ':' + g('minute');
  return hours.days.includes(day) && hm >= hours.open && hm < hours.close;
}

export function makeSocial(H) {
  const { currentAccount, sameSite, readJson, limited, shortName, canAct, inList } = H;
  const DB = (env) => env.DB;
  const bad = (error, status = 400, extra = {}) => json({ ok: false, error, ...extra }, status);
  const isAdult = (a) => a && Number(a.adult) === 1;
  // A member counts as verified once a person reviewed them in the admin, or once their email is confirmed.
  const isOk = (a) => !!(a && (a.email_verified || a.reviewed_at));
  const REVIEW_MSG = 'Thanks for joining! A person reviews each new member before they can post, reply or send messages. You\'ll get a notice here as soon as you\'re approved.';

  async function me(req, env, { write = true } = {}) {
    if (write && !sameSite(req)) return { r: bad('Blocked.', 403) };
    const a = await currentAccount(req, env);
    if (!a) return { r: bad('Please log in or join free first.', 401) };
    return { a };
  }
  async function body(req) { try { return await readJson(req); } catch { return null; } }
  const prefsOf = (a) => { try { return { ...DEFAULT_PREFS, ...(JSON.parse(a.notify_prefs || '{}') || {}) }; } catch { return { ...DEFAULT_PREFS }; } };

  async function ensureHandle(env, a) {
    if (a.handle) return a.handle;
    const base = (slugify(a.type === 'member' ? shortName(a).replace(/\./g, '') : a.name) || 'member').replace(/-+/g, '').slice(0, 18) || 'member';
    for (let i = 0; i < 30; i++) {
      const h = i ? base + (i < 10 ? i : Math.floor(Math.random() * 9000 + 1000)) : base;
      const r = await DB(env).prepare(`UPDATE accounts SET handle=? WHERE id=? AND handle IS NULL AND NOT EXISTS (SELECT 1 FROM accounts WHERE handle=?)`).bind(h, a.id, h).run();
      if (r.meta && r.meta.changes) { a.handle = h; return h; }
      const now = await DB(env).prepare(`SELECT handle FROM accounts WHERE id=?`).bind(a.id).first();
      if (now && now.handle) { a.handle = now.handle; return now.handle; }
    }
    return null;
  }

  // ----- relationships -----
  async function blockedEither(env, x, y) {
    if (!x || !y) return false;
    return !!(await DB(env).prepare(`SELECT 1 FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?) LIMIT 1`).bind(x, y, y, x).first());
  }
  async function follows(env, follower, followee) {
    const r = await DB(env).prepare(`SELECT status FROM follows WHERE follower_id=? AND followee_id=?`).bind(follower, followee).first();
    return r ? r.status : null;
  }
  async function hiddenAuthors(env, a) {
    if (!a) return [];
    const { results } = await DB(env).prepare(`SELECT blocked_id AS id FROM blocks WHERE blocker_id=? UNION SELECT blocker_id FROM blocks WHERE blocked_id=? UNION SELECT muted_id FROM mutes WHERE muter_id=?`).bind(a.id, a.id, a.id).all();
    return results.map((r) => r.id);
  }

  // One notice per event, never two (a retried request or job uses the same dedupe key). Respects the person's choices, blocks and mutes.
  const notify = (env, o) => notifyMember(DB(env), o);
  async function mentions(env, a, text, link, objectId) {
    const hs = [...new Set((String(text).match(/(^|[^a-z0-9_])@([a-z0-9_]{2,24})/gi) || []).map((m) => m.replace(/^[^@]*@/, '').toLowerCase()))].slice(0, 5);
    for (const h of hs) {
      const t = await DB(env).prepare(`SELECT id FROM accounts WHERE handle=? AND status='active'`).bind(h).first();
      if (t) await notify(env, { to: t.id, kind: 'mention', pref: 'mentions', actor: a.id, text: `${shortName(a)} mentioned you.`, link, dedupe: `mention:${objectId}:${t.id}` });
    }
  }

  // ----- gates -----
  async function feedGate(env, a, s) {
    if (s.feature_feed !== '1') return bad('The Community Feed is paused for a little while. You can still read posts.', 503, { paused: true });
    if (!canAct(a)) return bad('Your account can\'t do that right now. Please email wisconsinoutdoors88@gmail.com.', 403);
    if (s.terms_version && a.terms_version !== s.terms_version) return bad('Please read and agree to the updated Terms first.', 403, { needTerms: true });
    if (s.feed_require_verified === '1' && !isOk(a)) return bad(REVIEW_MSG, 403, { needReview: true });
    if (!a.email_verified && emailOn(env) && !a.reviewed_at) return bad('Please confirm your email first. Open the link we emailed you, or tap "Send the link" in My account.', 403, { needVerify: true });
    return null;
  }
  async function dmGate(env, a, s, { kind = 'dm', sending = true } = {}) {
    if (!isAdult(a)) return bad('Private messages are only for adult accounts.', 403, { adultOnly: true });
    if (!canAct(a)) return bad('Your account can\'t send messages right now.', 403);
    if (!sending) return null;
    if (s.messaging_kill === '1') return bad('Messages are paused for everyone right now. Your conversations are safe and will be back soon.', 503, { paused: true });
    if (kind === 'dm' && s.feature_dm !== '1') return bad('Private messages are paused right now. Your conversations are safe.', 503, { paused: true });
    if (kind === 'business' && s.feature_bizmsg !== '1') return bad('Business messages are paused right now. Your conversations are safe.', 503, { paused: true });
    if (Number(a.dm_suspended)) return bad('Your account can\'t send messages right now. You can appeal in My account.', 403);
    if (s.dm_require_verified === '1' && !isOk(a)) return bad(REVIEW_MSG, 403, { needReview: true });
    if (s.terms_version && a.terms_version !== s.terms_version) return bad('Please read and agree to the updated Terms first.', 403, { needTerms: true });
    return null;
  }

  // ================= FEED =================
  async function visiblePost(env, a, id) {
    const p = await DB(env).prepare(`SELECT * FROM posts WHERE id=?`).bind(id).first();
    if (!p || p.status === 'deleted') return null;
    const mine = a && a.id === p.account_id;
    if (!mine && p.status !== 'published') return null;
    if (!mine && a && await blockedEither(env, a.id, p.account_id)) return null;
    if (!mine && p.visibility === 'followers' && (!a || (await follows(env, a.id, p.account_id)) !== 'active')) return null;
    return p;
  }

  async function shapePosts(env, a, rows) {
    if (!rows.length) return [];
    const ids = rows.map((p) => p.id);
    const mids = [...new Set(rows.flatMap((p) => { try { return JSON.parse(p.media_ids || '[]'); } catch { return []; } }))];
    const hide = await hiddenAuthors(env, a);
    const myReports = a ? (await DB(env).prepare(`SELECT object_type, object_id FROM reports WHERE account_id=? AND object_type IN ('post','comment')`).bind(a.id).all()).results : [];
    const repSet = new Set(myReports.map((r) => r.object_type + ':' + r.object_id));
    const [rx, myrx, comments, kinds, saved, shares, listings] = await Promise.all([
      DB(env).prepare(`SELECT post_id, kind, COUNT(*) AS n FROM post_reactions WHERE post_id IN (${inList(ids)}) GROUP BY post_id, kind`).bind(...ids).all(),
      a ? DB(env).prepare(`SELECT post_id, kind FROM post_reactions WHERE account_id=? AND post_id IN (${inList(ids)})`).bind(a.id, ...ids).all() : { results: [] },
      DB(env).prepare(`SELECT c.id,c.post_id,c.parent_id,c.account_id,c.author,c.body,c.edited,c.created_at,c.edited_at,c.status,x.handle FROM post_comments c LEFT JOIN accounts x ON x.id=c.account_id
        WHERE c.post_id IN (${inList(ids)}) AND (c.status='published' OR (c.status='pending' AND c.account_id=?)) ORDER BY c.created_at LIMIT 2000`).bind(...ids, a ? a.id : '-').all(),
      mids.length ? DB(env).prepare(`SELECT id, kind FROM media WHERE id IN (${inList(mids)})`).bind(...mids).all() : { results: [] },
      a ? DB(env).prepare(`SELECT object_id FROM favorites WHERE account_id=? AND object_type='post' AND object_id IN (${inList(ids)})`).bind(a.id, ...ids).all() : { results: [] },
      DB(env).prepare(`SELECT post_id, COUNT(*) AS n FROM post_shares WHERE post_id IN (${inList(ids)}) GROUP BY post_id`).bind(...ids).all(),
      (() => { const ls = [...new Set(rows.map((p) => p.as_listing).filter(Boolean))]; return ls.length ? DB(env).prepare(`SELECT id,name,slug FROM listings WHERE id IN (${inList(ls)})`).bind(...ls).all() : { results: [] }; })(),
    ]);
    const R = {}; for (const r of rx.results) (R[r.post_id] = R[r.post_id] || {})[r.kind] = r.n;
    const MY = Object.fromEntries(myrx.results.map((r) => [r.post_id, r.kind]));
    const K = Object.fromEntries(kinds.results.map((r) => [r.id, r.kind || 'image'])), SV = new Set(saved.results.map((r) => r.object_id));
    const SH = Object.fromEntries(shares.results.map((r) => [r.post_id, r.n])), LS = Object.fromEntries(listings.results.map((l) => [l.id, l]));
    const C = {};
    for (const c of comments.results) {
      if (hide.includes(c.account_id) || repSet.has('comment:' + c.id)) continue;
      (C[c.post_id] = C[c.post_id] || []).push({ id: c.id, parent_id: c.parent_id || null, author: c.author, handle: c.handle || null, body: c.body, edited: !!c.edited, edited_at: c.edited_at,
        created_at: c.created_at, mine: !!(a && a.id === c.account_id), pending: c.status === 'pending' });
    }
    return rows.filter((p) => !(a && a.id !== p.account_id && (hide.includes(p.account_id) || repSet.has('post:' + p.id)))).map((p) => {
      const media = (() => { try { return JSON.parse(p.media_ids || '[]'); } catch { return []; } })();
      const rr = R[p.id] || {}, total = Object.values(rr).reduce((x, y) => x + y, 0), L = p.as_listing && LS[p.as_listing];
      return {
        id: p.id, author: L ? L.name : p.author, author_handle: p.handle || null, author_type: p.a_type || null, as_listing: L ? { id: L.id, name: L.name, slug: L.slug } : null,
        author_place: publicPlace({ show_location: p.show_location, county: p.a_county, state: p.a_state }),
        kind: p.kind, category: p.category || p.kind || null, county: p.county, place: p.place || null, visibility: p.visibility || 'public',
        body: p.body, created_at: p.created_at, edited_at: p.edited_at || null, status: p.status, pending: p.status === 'pending',
        media_ids: media, media: media.map((id) => ({ id, kind: K[id] || 'image' })),
        reactions: rr, likes: total, liked: !!MY[p.id], my_reaction: MY[p.id] || null, saved: SV.has(p.id), shares: SH[p.id] || 0,
        comments: C[p.id] || [], comment_count: (C[p.id] || []).length, mine: !!(a && a.id === p.account_id),
      };
    });
  }

  const POST_COLS = `p.*, a.show_location, a.county AS a_county, a.state AS a_state, a.handle, a.type AS a_type`;
  async function feed(req, env, url) {
    const a = await currentAccount(req, env);
    const filter = ['following', 'county', 'latest'].includes(url.searchParams.get('filter')) ? url.searchParams.get('filter') : 'latest';
    const before = clean(url.searchParams.get('before'), 30) || '9999';
    const cat = clean(url.searchParams.get('category'), 40);
    let county = clean(url.searchParams.get('county'), 60);
    const author = clean(url.searchParams.get('author'), 40);
    if (county && county !== 'Statewide') county = wiCounty(county) || county;
    if (filter === 'county' && !county && a && a.county) county = a.county;
    const where = [`p.created_at<?`, `p.deleted_at IS NULL`], args = [before];
    // Published posts everyone may see, plus my own posts (even while they wait for review).
    where.push(`(p.status='published' OR (p.status='pending' AND p.account_id=?))`); args.push(a ? a.id : '-');
    where.push(`(p.visibility='public' OR p.account_id=? OR EXISTS (SELECT 1 FROM follows f WHERE f.follower_id=? AND f.followee_id=p.account_id AND f.status='active'))`); args.push(a ? a.id : '-', a ? a.id : '-');
    if (filter === 'following') {
      if (!a) return bad('Log in to see posts from people you follow.', 401);
      where.push(`p.account_id IN (SELECT followee_id FROM follows WHERE follower_id=? AND status='active')`); args.push(a.id);
    }
    if (filter === 'county') { if (!county) return json({ ok: true, posts: [], more: false, filter, needCounty: true }); where.push(`p.county=?`); args.push(county); }
    if (cat) { where.push(`(p.category=? OR p.kind=?)`); args.push(cat, cat); }
    if (author) { where.push(`a.handle=?`); args.push(author.toLowerCase()); }
    const { results } = await DB(env).prepare(`SELECT ${POST_COLS} FROM posts p LEFT JOIN accounts a ON a.id=p.account_id WHERE ${where.map((w) => '(' + w + ')').join(' AND ')} ORDER BY p.created_at DESC LIMIT 20`).bind(...args).all();
    // Newest first ("Latest") is the default order. No engagement-only ranking.
    return json({ ok: true, filter, county: county || null, more: results.length === 20, posts: await shapePosts(env, a, results) });
  }

  async function onePost(req, env, id) {
    const a = await currentAccount(req, env);
    const p = await visiblePost(env, a, id);
    if (!p) return bad('That post is not available.', 404);
    const row = await DB(env).prepare(`SELECT ${POST_COLS} FROM posts p LEFT JOIN accounts a ON a.id=p.account_id WHERE p.id=?`).bind(id).first();
    const [shaped] = await shapePosts(env, a, [row]);
    return shaped ? json({ ok: true, post: shaped }) : bad('That post is not available.', 404);
  }

  async function createPost(req, env) {
    const { a, r } = await me(req, env); if (r) return r;
    const s = await getSettings(DB(env));
    const g = await feedGate(env, a, s); if (g) return g;
    const b = await body(req); if (!b) return bad('Please try again.');
    if (!b.agree_rules) return bad('Please check the box to agree to the posting rules.');
    const text = clean(b.body, 3000);
    const want = (Array.isArray(b.media) ? b.media : []).filter((x) => /^m_[a-z0-9]{12}$/.test(x)).slice(0, 6);
    if (text.length < 3 && !want.length) return bad('Please write something or add a photo.');
    const rl = await limited(env, req, 'post', 10, 3600);
    if (rl.blocked) return bad('That\'s a lot of posts. Please wait a bit.', 429);
    const county = b.county === 'Statewide' ? 'Statewide' : wiCounty(b.county);
    if (clean(b.county, 60) && !county) return bad('Please pick a Wisconsin county from the list (or leave it blank).');
    const category = FEED_CATEGORIES.includes(b.category) ? b.category : null;
    const visibility = b.visibility === 'followers' ? 'followers' : 'public';
    // Business, nonprofit, creator and podcast accounts may post as their own page. Members post as themselves.
    let asListing = null;
    if (b.as_page && a.listing_id && ['business', 'nonprofit', 'creator', 'podcast', 'outofstate'].includes(a.type)) asListing = a.listing_id;
    let media = [];
    if (want.length) {
      const { results } = await DB(env).prepare(`SELECT id, kind FROM media WHERE id IN (${inList(want)}) AND submission_ref=?`).bind(...want, 'acct:' + a.id).all();
      const okm = Object.fromEntries(results.map((x) => [x.id, x.kind || 'image']));
      let ph = 0, vd = 0;
      for (const id of want) { const k = okm[id]; if (!k) continue; if (k === 'video' ? vd++ < 1 : ph++ < 4) media.push(id); }
    }
    await ensureHandle(env, a);
    const id = randomId('po-', 10), n = nowIso();
    const d = await decide(env, { kind: 'post', account: a, text, hasMedia: media.length > 0, dupeOf: await isDuplicate(DB(env), 'posts', a.id, text) });
    if (d.status === 'blocked') { await recordDecision(DB(env), { objectType: 'post', objectId: 'new', account: a, decision: 'blocked', rule: d.rule, reason: d.reason }); return bad(d.reason, 409, { status: 'blocked', label: d.label }); }
    await DB(env).prepare(`INSERT INTO posts (id,account_id,author,kind,county,body,media_ids,status,created_at,updated_at,mod_reason,visibility,category,place,as_listing) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(id, a.id, shortName(a), category, county || null, text || ' ', JSON.stringify(media), d.status, n, n, d.label + ': ' + d.reason, visibility, category, clean(b.place, 80) || null, asListing).run();
    if (media.length) await DB(env).prepare(`UPDATE media SET submission_ref=?, approved=? WHERE id IN (${inList(media)})`).bind('post:' + id, d.status === 'published' ? 1 : 0, ...media).run();
    await recordDecision(DB(env), { objectType: 'post', objectId: id, account: a, decision: d.status === 'published' ? 'auto_approved' : 'queued', rule: d.rule, reason: d.reason });
    if (d.status === 'published') await mentions(env, a, text, '#post/' + id, id);
    else await notifyOwner(env, 'post', 'a post is waiting for review', `${shortName(a)} posted${media.length ? ' with ' + media.length + ' photo/video' : ''}. It waits in Approvals.`);
    return json({ ok: true, id, status: d.status, label: d.label, reason: d.reason });
  }

  async function editPost(req, env, id) {
    const { a, r } = await me(req, env); if (r) return r;
    const s = await getSettings(DB(env));
    const p = await DB(env).prepare(`SELECT * FROM posts WHERE id=?`).bind(id).first();
    if (!p || p.account_id !== a.id || ['deleted', 'removed'].includes(p.status)) return bad('You can only edit your own posts.', 403);
    const g = await feedGate(env, a, s); if (g) return g;
    const b = await body(req); if (!b) return bad('Please try again.');
    const text = b.body === undefined ? p.body : clean(b.body, 3000);
    if (!text || text.trim().length < 1) return bad('Write something first.');
    const category = b.category === undefined ? p.category : (FEED_CATEGORIES.includes(b.category) ? b.category : null);
    const county = b.county === undefined ? p.county : (b.county === 'Statewide' ? 'Statewide' : wiCounty(b.county));
    if (b.county !== undefined && clean(b.county, 60) && !county) return bad('Please pick a Wisconsin county from the list (or leave it blank).');
    const visibility = b.visibility === undefined ? p.visibility : (b.visibility === 'followers' ? 'followers' : 'public');
    const n = nowIso();
    let status = p.status;
    if (text !== p.body) {
      const d = await decide(env, { kind: 'post', account: a, text, hasMedia: p.media_ids && p.media_ids !== '[]' });
      if (d.status === 'blocked') return bad(d.reason, 409);
      // A changed post goes back through the same review as a new one (unless it was waiting anyway).
      status = d.status === 'published' && p.status === 'published' ? 'published' : (p.status === 'published' ? d.status : p.status);
      await DB(env).prepare(`INSERT INTO content_edits (object_type,object_id,account_id,old_body,new_body,created_at) VALUES ('post',?,?,?,?,?)`).bind(id, a.id, p.body, text, n).run();
      await recordDecision(DB(env), { objectType: 'post', objectId: id, account: a, decision: status === 'published' ? 'auto_approved' : 'queued', rule: 'edit:' + d.rule, reason: d.reason });
    }
    await DB(env).prepare(`UPDATE posts SET body=?, category=?, kind=?, county=?, place=?, visibility=?, status=?, edited_at=?, updated_at=? WHERE id=? AND account_id=?`)
      .bind(text, category, category, county, b.place === undefined ? p.place : (clean(b.place, 80) || null), visibility, status, n, n, id, a.id).run();
    return json({ ok: true, status, pending: status !== 'published' });
  }

  async function deletePost(req, env, id) {
    const { a, r } = await me(req, env); if (r) return r;
    const n = nowIso();
    const res = await DB(env).prepare(`UPDATE posts SET status='deleted', deleted_at=?, updated_at=? WHERE id=? AND account_id=? AND status NOT IN ('deleted','removed')`).bind(n, n, id, a.id).run();
    if (!(res.meta && res.meta.changes)) return bad('You can only delete your own posts.', 403);
    // The text stays in the database for moderation and reports (not shown anywhere public).
    await DB(env).prepare(`INSERT INTO audit_log (who,action,target,detail,created_at,panel) VALUES (?,?,?,?,?,?)`).bind('member:' + a.number, 'Member deleted own post', 'post:' + id, null, n, 'member').run();
    return json({ ok: true });
  }

  async function react(req, env, id, forced) {
    const { a, r } = await me(req, env); if (r) return r;
    const s = await getSettings(DB(env));
    if (s.feature_feed !== '1') return bad('The Community Feed is paused for a little while.', 503);
    if (!canAct(a)) return bad('Your account can\'t do that right now.', 403);
    const p = await visiblePost(env, a, id);
    if (!p || p.status !== 'published') return bad('That post is gone.', 404);
    const b = forced ? { kind: forced } : (await body(req)) || {};
    const had = await DB(env).prepare(`SELECT kind FROM post_reactions WHERE post_id=? AND account_id=?`).bind(id, a.id).first();
    let kind = REACTIONS.includes(b.kind) ? b.kind : null;
    if (forced === 'like' && had) kind = null;           // the old Like button toggles
    if (!kind || (had && had.kind === kind && !forced)) {
      await DB(env).batch([DB(env).prepare(`DELETE FROM post_reactions WHERE post_id=? AND account_id=?`).bind(id, a.id), DB(env).prepare(`DELETE FROM post_likes WHERE post_id=? AND account_id=?`).bind(id, a.id)]);
      kind = null;
    } else {
      await DB(env).prepare(`INSERT INTO post_reactions (post_id,account_id,kind,created_at) VALUES (?,?,?,?) ON CONFLICT(post_id,account_id) DO UPDATE SET kind=excluded.kind`).bind(id, a.id, kind, nowIso()).run();
      await DB(env).prepare(`INSERT OR IGNORE INTO post_likes (post_id,account_id,created_at) VALUES (?,?,?)`).bind(id, a.id, nowIso()).run();
      if (!had) await notify(env, { to: p.account_id, kind: 'reaction', pref: 'reactions', actor: a.id, text: kind === 'like' ? `${shortName(a)} liked your post.` : `${shortName(a)} reacted to your post (${kind}).`, link: '#post/' + id, dedupe: `react:${id}:${a.id}` });
    }
    const { results } = await DB(env).prepare(`SELECT kind, COUNT(*) AS n FROM post_reactions WHERE post_id=? GROUP BY kind`).bind(id).all();
    const reactions = Object.fromEntries(results.map((x) => [x.kind, x.n]));
    return json({ ok: true, my_reaction: kind, liked: !!kind, reactions, likes: Object.values(reactions).reduce((x, y) => x + y, 0) });
  }

  async function savePost(req, env, id) {
    const { a, r } = await me(req, env); if (r) return r;
    const p = await visiblePost(env, a, id);
    if (!p) return bad('That post is gone.', 404);
    const had = await DB(env).prepare(`SELECT 1 FROM favorites WHERE account_id=? AND object_type='post' AND object_id=?`).bind(a.id, id).first();
    if (had) await DB(env).prepare(`DELETE FROM favorites WHERE account_id=? AND object_type='post' AND object_id=?`).bind(a.id, id).run();
    else await DB(env).prepare(`INSERT OR IGNORE INTO favorites (account_id,object_type,object_id,label,created_at) VALUES (?,?,?,?,?)`).bind(a.id, 'post', id, String(p.body).slice(0, 80), nowIso()).run();
    return json({ ok: true, saved: !had });
  }

  async function sharePost(req, env, id) {
    if (!sameSite(req)) return bad('Blocked.', 403);
    const a = await currentAccount(req, env);
    const p = await visiblePost(env, a, id);
    if (!p || p.status !== 'published' || p.visibility !== 'public') return bad('Only public posts can be shared.', 404);
    const b = (await body(req)) || {};
    const rl = await limited(env, req, 'share', 60, 3600);
    if (!rl.blocked) await DB(env).prepare(`INSERT INTO post_shares (id,post_id,account_id,how,created_at) VALUES (?,?,?,?,?)`).bind(randomId('sh-', 10), id, a ? a.id : null, clean(b.how, 20) || 'link', nowIso()).run();
    const c = await DB(env).prepare(`SELECT COUNT(*) AS n FROM post_shares WHERE post_id=?`).bind(id).first();
    return json({ ok: true, shares: c.n, url: new URL(req.url).origin + '#post/' + id });
  }

  async function newComment(req, env, postId) {
    const { a, r } = await me(req, env); if (r) return r;
    const s = await getSettings(DB(env));
    const g = await feedGate(env, a, s); if (g) return g;
    const b = await body(req); if (!b) return bad('Please try again.');
    const text = clean(b.body, 1500);
    if (!text) return bad('Write a comment first.');
    const rl = await limited(env, req, 'comment', 40, 3600);
    if (rl.blocked) return bad('That\'s a lot of comments. Please wait a bit.', 429);
    const p = await visiblePost(env, a, postId);
    if (!p || p.status !== 'published') return bad('That post is gone.', 404);
    if (await blockedEither(env, a.id, p.account_id)) return bad('You can\'t reply here.', 403);
    let parent = null;
    if (b.parent_id) {
      parent = await DB(env).prepare(`SELECT id, parent_id, account_id, status FROM post_comments WHERE id=? AND post_id=?`).bind(String(b.parent_id), postId).first();
      if (!parent || parent.status !== 'published') return bad('That comment is gone.', 404);
      if (await blockedEither(env, a.id, parent.account_id)) return bad('You can\'t reply to that comment.', 403);
      if (parent.parent_id) parent = { ...parent, id: parent.parent_id, replyTo: parent.account_id };  // replies stay one level deep
    }
    await ensureHandle(env, a);
    const id = randomId('co-', 10), n = nowIso();
    const d = await decide(env, { kind: 'comment', account: a, text, dupeOf: await isDuplicate(DB(env), 'post_comments', a.id, text) });
    if (d.status === 'blocked') return bad(d.reason, 409, { status: 'blocked', label: d.label });
    await DB(env).prepare(`INSERT INTO post_comments (id,post_id,account_id,author,body,created_at,updated_at,status,mod_reason,parent_id) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .bind(id, postId, a.id, shortName(a), text, n, n, d.status, d.label + ': ' + d.reason, parent ? parent.id : null).run();
    await recordDecision(DB(env), { objectType: 'comment', objectId: id, account: a, decision: d.status === 'published' ? 'auto_approved' : 'queued', rule: d.rule, reason: d.reason });
    if (d.status === 'published') await commentLive(DB(env), { id, post_id: postId, account_id: a.id, author: shortName(a), body: text, reply_to: parent ? (parent.replyTo || parent.account_id) : null });
    return json({ ok: true, status: d.status, label: d.label, reason: d.reason, comment: { id, parent_id: parent ? parent.id : null, author: shortName(a), handle: a.handle, body: text, edited: false, created_at: n, mine: true, pending: d.status !== 'published' } });
  }
  async function editComment(req, env, id, m) {
    const { a, r } = await me(req, env); if (r) return r;
    const c = await DB(env).prepare(`SELECT * FROM post_comments WHERE id=?`).bind(id).first();
    if (!c || c.account_id !== a.id || ['deleted', 'removed'].includes(c.status)) return bad(m === 'DELETE' ? 'You can only delete your own comments.' : 'You can only edit your own comments.', 403);
    const n = nowIso();
    if (m === 'DELETE') {
      await DB(env).prepare(`UPDATE post_comments SET status='deleted', deleted_at=?, updated_at=? WHERE id=? AND account_id=?`).bind(n, n, id, a.id).run();
      await DB(env).prepare(`INSERT INTO audit_log (who,action,target,detail,created_at,panel) VALUES (?,?,?,?,?,?)`).bind('member:' + a.number, 'Member deleted own comment', 'comment:' + id, null, n, 'member').run();
      return json({ ok: true });
    }
    const s = await getSettings(DB(env));
    const g = await feedGate(env, a, s); if (g) return g;
    const b = await body(req); if (!b) return bad('Please try again.');
    const text = clean(b.body, 1500);
    if (!text) return bad('Write something first.');
    const d = await decide(env, { kind: 'comment', account: a, text });
    if (d.status === 'blocked') return bad(d.reason, 409);
    const status = d.status === 'published' ? 'published' : 'pending';
    await DB(env).batch([
      DB(env).prepare(`INSERT INTO content_edits (object_type,object_id,account_id,old_body,new_body,created_at) VALUES ('comment',?,?,?,?,?)`).bind(id, a.id, c.body, text, n),
      DB(env).prepare(`UPDATE post_comments SET body=?, edited=1, edited_at=?, updated_at=?, status=?, mod_reason=? WHERE id=? AND account_id=?`).bind(text, n, n, status, d.label + ': ' + d.reason, id, a.id),
    ]);
    await recordDecision(DB(env), { objectType: 'comment', objectId: id, account: a, decision: status === 'published' ? 'auto_approved' : 'queued', rule: 'edit:' + d.rule, reason: d.reason });
    return json({ ok: true, body: text, status: d.status, label: d.label, reason: d.reason });
  }

  // ================= PROFILES, FOLLOWS, BLOCKS, MUTES =================
  async function accountBy(env, key) {
    const k = String(key || '').replace(/^@/, '').toLowerCase();
    if (!/^[a-z0-9_-]{2,40}$/.test(k)) return null;
    return DB(env).prepare(`SELECT * FROM accounts WHERE (handle=? OR id=?) AND status NOT IN ('deleted','banned')`).bind(k, k).first();
  }
  async function profile(req, env, key) {
    const a = await currentAccount(req, env);
    const t = await accountBy(env, key);
    if (!t || t.status !== 'active') return bad('That profile is not available.', 404);
    if (a && a.id !== t.id && await DB(env).prepare(`SELECT 1 FROM blocks WHERE blocker_id=? AND blocked_id=?`).bind(t.id, a.id).first()) return bad('That profile is not available.', 404);
    await ensureHandle(env, t);
    const [fol, fing, posts, lst] = await Promise.all([
      DB(env).prepare(`SELECT COUNT(*) AS n FROM follows WHERE followee_id=? AND status='active'`).bind(t.id).first(),
      DB(env).prepare(`SELECT COUNT(*) AS n FROM follows WHERE follower_id=? AND status='active'`).bind(t.id).first(),
      DB(env).prepare(`SELECT COUNT(*) AS n FROM posts WHERE account_id=? AND status='published'`).bind(t.id).first(),
      t.listing_id ? DB(env).prepare(`SELECT id,name,slug FROM listings WHERE id=? AND status='published'`).bind(t.listing_id).first() : null,
    ]);
    const rel = a && a.id !== t.id ? {
      following: await follows(env, a.id, t.id), follows_you: (await follows(env, t.id, a.id)) === 'active',
      blocked: !!(await DB(env).prepare(`SELECT 1 FROM blocks WHERE blocker_id=? AND blocked_id=?`).bind(a.id, t.id).first()),
      muted: !!(await DB(env).prepare(`SELECT 1 FROM mutes WHERE muter_id=? AND muted_id=?`).bind(a.id, t.id).first()),
      can_message: (await canStart(env, a, t)).ok,
    } : null;
    return json({ ok: true, profile: { id: t.id, handle: t.handle, name: shortName(t), type: t.type, bio: t.bio || '', place: publicPlace(t), page: lst || null,
      followers: fol.n, following: fing.n, posts: posts.n, approve_follows: !!t.approve_follows, me: !!(a && a.id === t.id), rel } });
  }

  async function follow(req, env, key, m) {
    const { a, r } = await me(req, env); if (r) return r;
    if (!canAct(a)) return bad('Your account can\'t do that right now.', 403);
    const t = await accountBy(env, key);
    if (!t || t.status !== 'active' || t.id === a.id) return bad('That account is not available.', 404);
    if (m === 'DELETE') {
      await DB(env).prepare(`DELETE FROM follows WHERE follower_id=? AND followee_id=?`).bind(a.id, t.id).run();
      return json({ ok: true, following: null });
    }
    if (await blockedEither(env, a.id, t.id)) return bad('You can\'t follow this account.', 403);
    const rl = await limited(env, req, 'follow', 120, 3600);
    if (rl.blocked) return bad('That\'s a lot of follows. Please wait a bit.', 429);
    await ensureHandle(env, a);
    const status = t.approve_follows ? 'pending' : 'active';
    const had = await follows(env, a.id, t.id);
    if (!had) {
      await DB(env).prepare(`INSERT OR IGNORE INTO follows (follower_id,followee_id,status,created_at) VALUES (?,?,?,?)`).bind(a.id, t.id, status, nowIso()).run();
      await notify(env, { to: t.id, kind: 'follow', pref: 'follows', actor: a.id, link: '#u/' + a.handle, dedupe: `follow:${a.id}:${t.id}:${status}`,
        text: status === 'pending' ? `${shortName(a)} asked to follow you.` : `${shortName(a)} started following you.` });
    }
    return json({ ok: true, following: had || status });
  }

  async function followRequest(req, env, key, action) {
    const { a, r } = await me(req, env); if (r) return r;
    const t = await accountBy(env, key);
    if (!t) return bad('Not found.', 404);
    const fr = await DB(env).prepare(`SELECT status FROM follows WHERE follower_id=? AND followee_id=?`).bind(t.id, a.id).first();
    if (!fr || fr.status !== 'pending') return bad('There is no request from this account.', 404);
    if (action === 'approve') {
      await DB(env).prepare(`UPDATE follows SET status='active' WHERE follower_id=? AND followee_id=?`).bind(t.id, a.id).run();
      await ensureHandle(env, a);
      await notify(env, { to: t.id, kind: 'follow', pref: 'follows', actor: a.id, text: `${shortName(a)} approved your follow request.`, link: '#u/' + a.handle, dedupe: `followok:${t.id}:${a.id}` });
    } else await DB(env).prepare(`DELETE FROM follows WHERE follower_id=? AND followee_id=?`).bind(t.id, a.id).run();
    return json({ ok: true });
  }

  async function myFollows(req, env) {
    const { a, r } = await me(req, env, { write: false }); if (r) return r;
    const q = (sql) => DB(env).prepare(sql).bind(a.id).all().then((x) => x.results.map((y) => ({ id: y.id, handle: y.handle, name: shortName(y), type: y.type, status: y.fstatus })));
    const [following, followers, requests, blocked, muted] = await Promise.all([
      q(`SELECT x.*, f.status AS fstatus FROM follows f JOIN accounts x ON x.id=f.followee_id WHERE f.follower_id=? ORDER BY f.created_at DESC LIMIT 500`),
      q(`SELECT x.*, f.status AS fstatus FROM follows f JOIN accounts x ON x.id=f.follower_id WHERE f.followee_id=? AND f.status='active' ORDER BY f.created_at DESC LIMIT 500`),
      q(`SELECT x.*, f.status AS fstatus FROM follows f JOIN accounts x ON x.id=f.follower_id WHERE f.followee_id=? AND f.status='pending' ORDER BY f.created_at DESC LIMIT 200`),
      q(`SELECT x.*, NULL AS fstatus FROM blocks b JOIN accounts x ON x.id=b.blocked_id WHERE b.blocker_id=? ORDER BY b.created_at DESC`),
      q(`SELECT x.*, NULL AS fstatus FROM mutes m JOIN accounts x ON x.id=m.muted_id WHERE m.muter_id=? ORDER BY m.created_at DESC`),
    ]);
    return json({ ok: true, following, followers, requests, blocked, muted });
  }

  async function blockMute(req, env, key, what, m) {
    const { a, r } = await me(req, env); if (r) return r;
    const t = await accountBy(env, key);
    if (!t || t.id === a.id) return bad('That account is not available.', 404);
    const n = nowIso();
    if (what === 'block') {
      if (m === 'DELETE') await DB(env).prepare(`DELETE FROM blocks WHERE blocker_id=? AND blocked_id=?`).bind(a.id, t.id).run();
      else await DB(env).batch([
        DB(env).prepare(`INSERT OR IGNORE INTO blocks (blocker_id,blocked_id,created_at) VALUES (?,?,?)`).bind(a.id, t.id, n),
        // Blocking ends following both ways and clears their notices from the blocker's list.
        DB(env).prepare(`DELETE FROM follows WHERE (follower_id=? AND followee_id=?) OR (follower_id=? AND followee_id=?)`).bind(a.id, t.id, t.id, a.id),
        DB(env).prepare(`UPDATE notifications SET seen=1 WHERE account_id=? AND actor_id=?`).bind(a.id, t.id),
      ]);
      return json({ ok: true, blocked: m !== 'DELETE' });
    }
    if (m === 'DELETE') await DB(env).prepare(`DELETE FROM mutes WHERE muter_id=? AND muted_id=?`).bind(a.id, t.id).run();
    else await DB(env).prepare(`INSERT OR IGNORE INTO mutes (muter_id,muted_id,created_at) VALUES (?,?,?)`).bind(a.id, t.id, n).run();
    return json({ ok: true, muted: m !== 'DELETE' });
  }

  async function socialSettings(req, env, m) {
    const { a, r } = await me(req, env, { write: m !== 'GET' }); if (r) return r;
    if (m === 'GET') {
      await ensureHandle(env, a);
      const s = await getSettings(DB(env));
      let biz = null;
      if (a.listing_id && ['business', 'nonprofit', 'outofstate'].includes(a.type)) biz = await bizConfig(env, a.listing_id, true);
      return json({ ok: true, handle: a.handle, bio: a.bio || '', dm_privacy: a.dm_privacy || 'approved', approve_follows: !!a.approve_follows, notify_prefs: prefsOf(a), notify_kinds: NOTIFY_KINDS,
        adult: isAdult(a), email_verified: !!a.email_verified, reviewed: isOk(a), dm_suspended: !!Number(a.dm_suspended), business: biz,
        features: { feed: s.feature_feed === '1', dm: s.feature_dm === '1' && s.messaging_kill !== '1', business: s.feature_bizmsg === '1' && s.messaging_kill !== '1', require_verified: s.dm_require_verified === '1' } });
    }
    const b = await body(req); if (!b) return bad('Please try again.');
    const sets = [], vals = [];
    if (b.handle !== undefined) {
      const h = String(b.handle || '').replace(/^@/, '').toLowerCase();
      if (!/^[a-z0-9_]{3,24}$/.test(h)) return bad('Pick a name of 3 to 24 letters, numbers or underscores.');
      if (/^(admin|staff|moderator|wisconsinoutdoors|support|official|help)/.test(h)) return bad('That name is reserved. Please pick another.');
      const taken = await DB(env).prepare(`SELECT 1 FROM accounts WHERE handle=? AND id!=?`).bind(h, a.id).first();
      if (taken) return bad('That name is taken. Please pick another.', 409);
      sets.push('handle=?'); vals.push(h);
    }
    if (b.bio !== undefined) { sets.push('bio=?'); vals.push(clean(b.bio, 300) || null); }
    if (b.dm_privacy !== undefined) { if (!DM_PRIVACY.includes(b.dm_privacy)) return bad('Pick who can message you.'); sets.push('dm_privacy=?'); vals.push(b.dm_privacy); }
    if (b.approve_follows !== undefined) { sets.push('approve_follows=?'); vals.push(b.approve_follows ? 1 : 0); }
    if (b.notify_prefs && typeof b.notify_prefs === 'object') { const p = prefsOf(a); for (const k of Object.keys(NOTIFY_KINDS)) if (k in b.notify_prefs) p[k] = !!b.notify_prefs[k]; sets.push('notify_prefs=?'); vals.push(JSON.stringify(p)); }
    if (!sets.length) return json({ ok: true });
    await DB(env).prepare(`UPDATE accounts SET ${sets.join(',')}, updated_at=? WHERE id=?`).bind(...vals, nowIso(), a.id).run();
    return json({ ok: true, message: 'Saved.' });
  }

  async function notifications(req, env, url) {
    const { a, r } = await me(req, env, { write: false }); if (r) return r;
    const hide = await hiddenAuthors(env, a);
    const { results } = await DB(env).prepare(`SELECT id,text,link,seen,created_at,kind,actor_id FROM notifications WHERE account_id=? ORDER BY created_at DESC LIMIT 80`).bind(a.id).all();
    const items = results.filter((x) => !x.actor_id || !hide.includes(x.actor_id)).slice(0, 50).map(({ actor_id, ...x }) => x);
    if (url.searchParams.get('mark') === 'seen') await DB(env).prepare(`UPDATE notifications SET seen=1 WHERE account_id=? AND seen=0`).bind(a.id).run();
    return json({ ok: true, items, unseen: items.filter((x) => !x.seen).length });
  }

  // ================= REPORTS, WARNINGS, APPEALS =================
  const REPORT_TYPES = ['post', 'comment', 'topic', 'reply', 'listing', 'event', 'message', 'account'];
  async function report(req, env) {
    if (!sameSite(req)) return bad('Blocked.', 403);
    const b = await body(req);
    if (!b || !REPORT_TYPES.includes(b.type) || !/^[a-z0-9_-]{3,40}$/i.test(String(b.id || ''))) return bad('Something was missing.');
    const rl = await limited(env, req, 'report', 20, 3600);
    if (rl.blocked) return bad('Thanks. We already have your reports.', 429);
    const a = await currentAccount(req, env);
    if (['message', 'account'].includes(b.type) && !a) return bad('Please log in.', 401);
    let evidence = null, reported = null;
    const own = { post: 'posts', comment: 'post_comments', topic: 'forum_topics', reply: 'forum_replies' }[b.type];
    if (own) {
      const row = await DB(env).prepare(`SELECT * FROM ${own} WHERE id=?`).bind(b.id).first();
      if (!row) return bad('That item is gone.', 404);
      reported = row.account_id || null;
      evidence = { body: row.body, title: row.title || null, author: row.author, created_at: row.created_at, status: row.status, media: row.media_ids || null };
    } else if (b.type === 'message') {
      const msg = await DB(env).prepare(`SELECT m.* FROM messages m JOIN conversation_members cm ON cm.conv_id=m.conv_id AND cm.account_id=? WHERE m.id=?`).bind(a.id, b.id).first();
      if (!msg) return bad('You can only report messages sent to you.', 403);
      if (msg.sender_id === a.id) return bad('That is your own message.', 400);
      reported = msg.sender_id;
      // Freeze the reported message and the ones just before it, so a moderator can see them even if the conversation is hidden or changed.
      const { results } = await DB(env).prepare(`SELECT id, sender_id, as_business, body, created_at, spam_score, link_warning, auto FROM messages WHERE conv_id=? AND created_at<=? ORDER BY created_at DESC LIMIT 15`).bind(msg.conv_id, msg.created_at).all();
      evidence = { conv_id: msg.conv_id, reported_message: msg.id, messages: results.reverse() };
    } else if (b.type === 'account') {
      const t = await accountBy(env, b.id);
      if (!t) return bad('That account is gone.', 404);
      reported = t.id; evidence = { name: t.name, handle: t.handle, bio: t.bio };
    }
    const id = randomId('rp-', 10);
    await DB(env).prepare(`INSERT INTO reports (id,object_type,object_id,account_id,reason,details,created_at,reported_account,evidence) VALUES (?,?,?,?,?,?,?,?,?)`)
      .bind(id, b.type, b.id, a ? a.id : null, clean(b.reason, 60) || 'Other', clean(b.details, 500) || null, nowIso(), reported, evidence ? JSON.stringify(evidence).slice(0, 60000) : null).run();
    if (reported && ['post', 'comment', 'topic', 'reply'].includes(b.type)) await DB(env).prepare(`UPDATE accounts SET trust_hold=1 WHERE id=?`).bind(reported).run();
    await recordDecision(DB(env), { objectType: b.type, objectId: b.id, account: reported, decision: 'reported', rule: 'member_report', reason: clean(b.reason, 60) || 'Other' });
    // The alert never includes private message text.
    await notifyOwner(env, 'report', 'something was reported', `A ${b.type === 'message' ? 'private message' : b.type} was reported (${clean(b.reason, 60) || 'Other'}). Open Moderation in the admin.`);
    if (a && reported && b.also_block) await DB(env).prepare(`INSERT OR IGNORE INTO blocks (blocker_id,blocked_id,created_at) VALUES (?,?,?)`).bind(a.id, reported, nowIso()).run();
    return json({ ok: true, id, message: 'Thanks. A moderator will look at it. You won\'t see this item anymore.' });
  }

  async function myModeration(req, env) {
    const { a, r } = await me(req, env, { write: false }); if (r) return r;
    const [w, ap, removed] = await Promise.all([
      DB(env).prepare(`SELECT id, reason, created_at, seen_at FROM mod_warnings WHERE account_id=? ORDER BY created_at DESC LIMIT 50`).bind(a.id).all(),
      DB(env).prepare(`SELECT id, object_type, object_id, text, status, decision_note, created_at, decided_at FROM appeals WHERE account_id=? ORDER BY created_at DESC LIMIT 50`).bind(a.id).all(),
      DB(env).prepare(`SELECT 'post' AS type, id, body, updated_at FROM posts WHERE account_id=? AND status IN ('removed','rejected') UNION ALL SELECT 'comment', id, body, updated_at FROM post_comments WHERE account_id=? AND status IN ('removed','rejected') ORDER BY updated_at DESC LIMIT 50`).bind(a.id, a.id).all(),
    ]);
    await DB(env).prepare(`UPDATE mod_warnings SET seen_at=? WHERE account_id=? AND seen_at IS NULL`).bind(nowIso(), a.id).run();
    return json({ ok: true, warnings: w.results, appeals: ap.results, removed: removed.results, dm_suspended: !!Number(a.dm_suspended) });
  }

  async function appeal(req, env) {
    const { a, r } = await me(req, env); if (r) return r;
    const b = await body(req); if (!b) return bad('Please try again.');
    const type = ['post', 'comment', 'warning', 'messaging'].includes(b.object_type) ? b.object_type : null;
    const text = clean(b.text, 1500);
    if (!type || !text) return bad('Tell us what you\'d like us to look at again.');
    const oid = clean(b.object_id, 40) || a.id;
    if (type === 'post' && !(await DB(env).prepare(`SELECT 1 FROM posts WHERE id=? AND account_id=?`).bind(oid, a.id).first())) return bad('You can only appeal your own items.', 403);
    if (type === 'comment' && !(await DB(env).prepare(`SELECT 1 FROM post_comments WHERE id=? AND account_id=?`).bind(oid, a.id).first())) return bad('You can only appeal your own items.', 403);
    if (type === 'warning' && !(await DB(env).prepare(`SELECT 1 FROM mod_warnings WHERE id=? AND account_id=?`).bind(oid, a.id).first())) return bad('You can only appeal your own items.', 403);
    const open = await DB(env).prepare(`SELECT 1 FROM appeals WHERE account_id=? AND object_id=? AND status='open'`).bind(a.id, oid).first();
    if (open) return bad('You already have an appeal waiting for this. We\'ll answer it soon.', 409);
    const id = randomId('ap-', 10);
    await DB(env).prepare(`INSERT INTO appeals (id,account_id,object_type,object_id,text,created_at) VALUES (?,?,?,?,?,?)`).bind(id, a.id, type, oid, text, nowIso()).run();
    await notifyOwner(env, 'report', 'an appeal is waiting', `${shortName(a)} appealed a moderation decision. Open Moderation > Appeals.`);
    return json({ ok: true, id, message: 'Sent. A person will look at it again.' });
  }

  // ================= PRIVATE MESSAGES =================
  // Can account a start (or keep sending in) a conversation with t?
  async function canStart(env, a, t) {
    const no = (why) => ({ ok: false, why });
    if (!a || !t || a.id === t.id) return no('Not available.');
    if (!isAdult(a)) return no('Private messages are only for adult accounts.');
    if (!isAdult(t) || t.status !== 'active') return no('This account can\'t receive private messages.');
    if (await blockedEither(env, a.id, t.id)) return no('You can\'t message this account.');
    const pv = t.dm_privacy || 'approved';
    if (pv === 'nobody') return no('This member isn\'t accepting private messages.');
    const theyFollow = (await follows(env, t.id, a.id)) === 'active';
    if (theyFollow) return { ok: true, direct: true };
    if (pv === 'approved') return no('This member only accepts messages from people they follow.');
    const s = await getSettings(DB(env));
    if (s.dm_require_verified === '1' && !isOk(a)) return no('Your account is waiting for a quick review before you can message new people.');
    return { ok: true, direct: false };
  }

  async function sendInto(env, a, conv, text, { clientKey, topic = null, asBusiness = 0 } = {}) {
    const s = await getSettings(DB(env));
    if (clientKey) {
      // A retry of the same send returns the first message and does not notify again.
      const prev = await DB(env).prepare(`SELECT * FROM messages WHERE sender_id=? AND client_key=?`).bind(a.id, clientKey).first();
      if (prev) return { ok: true, message: prev, duplicateRetry: true };
    }
    const now = Date.now(), n = new Date(now).toISOString();
    const minute = await DB(env).prepare(`SELECT COUNT(*) AS n FROM messages WHERE sender_id=? AND created_at>? AND auto IS NULL`).bind(a.id, new Date(now - 60e3).toISOString()).first();
    if (minute.n >= Number(s.dm_per_minute || 12)) return { error: 'You\'re sending messages very fast. Please wait a minute.', status: 429 };
    const day = await DB(env).prepare(`SELECT COUNT(*) AS n FROM messages WHERE sender_id=? AND created_at>? AND auto IS NULL`).bind(a.id, new Date(now - 864e5).toISOString()).first();
    if (day.n >= Number(s.dm_per_day || 300)) return { error: 'You\'ve reached today\'s message limit. Please try again tomorrow.', status: 429 };
    // The same text sent into 3+ other conversations in 10 minutes looks like a mass message.
    const same = await DB(env).prepare(`SELECT COUNT(DISTINCT conv_id) AS n FROM messages WHERE sender_id=? AND body=? AND conv_id!=? AND created_at>?`).bind(a.id, text, conv.id, new Date(now - 600e3).toISOString()).first();
    if (text.length >= 8 && same.n >= 3) return { error: 'This looks like the same message sent to many people. Please write to each person yourself.', status: 429, rule: 'duplicate' };
    const score = spamScore(text);
    if (score >= 80) {
      await DB(env).prepare(`INSERT INTO moderation (object_type,object_id,account_id,decision,rule,reason,created_at) VALUES ('message',?,?,?,?,?,?)`).bind(conv.id, a.id, 'blocked', 'spam_score', 'score ' + score, n).run();
      return { error: 'This message looks like spam, so it was not sent. Please remove payment requests, shortened links or contact-me-elsewhere wording.', status: 422, rule: 'spam' };
    }
    const id = randomId('ms-', 12);
    await DB(env).prepare(`INSERT INTO messages (id,conv_id,sender_id,as_business,body,topic,spam_score,link_warning,client_key,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)`)
      .bind(id, conv.id, a.id, asBusiness ? 1 : 0, text, topic, score, linkWarning(text), clientKey || null, n).run();
    await DB(env).batch([
      DB(env).prepare(`UPDATE conversations SET last_at=? WHERE id=?`).bind(n, conv.id),
      DB(env).prepare(`UPDATE conversation_members SET last_read_at=? WHERE conv_id=? AND account_id=?`).bind(n, conv.id, a.id),
      DB(env).prepare(`UPDATE conversation_members SET hidden_at=NULL WHERE conv_id=?`).bind(conv.id),
    ]);
    const msg = await DB(env).prepare(`SELECT * FROM messages WHERE id=?`).bind(id).first();
    // Notify the others: one notice per unread stretch (not one per message). Requests notify once only.
    const { results: others } = await DB(env).prepare(`SELECT * FROM conversation_members WHERE conv_id=? AND account_id!=?`).bind(conv.id, a.id).all();
    for (const o of others) {
      if (o.muted) continue;
      const label = conv.kind === 'business' ? (asBusiness ? (await bizName(env, conv.listing_id)) : shortName(a)) : shortName(a);
      if (conv.status === 'request') await notify(env, { to: o.account_id, kind: 'request', pref: 'requests', actor: a.id, text: `New message request from ${shortName(a)}.`, link: '#messages/requests', dedupe: `req:${conv.id}` });
      else await notify(env, { to: o.account_id, kind: 'message', pref: conv.kind === 'business' && o.role === 'business' ? 'business' : 'messages', actor: a.id,
        text: conv.kind === 'business' && !asBusiness ? `New inquiry from ${label}.` : `New message from ${label}.`, link: '#messages/' + conv.id, dedupe: `msg:${conv.id}:${o.account_id}:${o.last_read_at || 'never'}` });
    }
    return { ok: true, message: msg };
  }
  const bizName = async (env, lid) => { const l = await DB(env).prepare(`SELECT name FROM listings WHERE id=?`).bind(lid).first(); return l ? l.name : 'the business'; };

  async function startDm(req, env) {
    const { a, r } = await me(req, env); if (r) return r;
    const s = await getSettings(DB(env));
    const g = await dmGate(env, a, s); if (g) return g;
    const b = await body(req); if (!b) return bad('Please try again.');
    const t = await accountBy(env, b.to);
    if (!t) return bad('That account is not available.', 404);
    const text = clean(b.body, 2000);
    if (!text) return bad('Write a message first.');
    const cs = await canStart(env, a, t);
    if (!cs.ok) return bad(cs.why, 403);
    const pair = 'dm:' + [a.id, t.id].sort().join(':');
    let conv = await DB(env).prepare(`SELECT * FROM conversations WHERE pair_key=?`).bind(pair).first();
    if (conv && conv.status === 'declined') {
      if (conv.requested_by === a.id) return bad('This member didn\'t accept your message request.', 403);
      await DB(env).prepare(`UPDATE conversations SET status=?, requested_by=? WHERE id=?`).bind(cs.direct ? 'active' : 'request', a.id, conv.id).run();
      conv = await DB(env).prepare(`SELECT * FROM conversations WHERE id=?`).bind(conv.id).first();
    }
    if (!conv) {
      const today = await DB(env).prepare(`SELECT COUNT(*) AS n FROM conversations WHERE requested_by=? AND created_at>?`).bind(a.id, new Date(Date.now() - 864e5).toISOString()).first();
      if (today.n >= Number(s.dm_new_per_day || 15)) return bad('You\'ve started a lot of new conversations today. Please try again tomorrow.', 429);
      const id = randomId('cv-', 12), n = nowIso();
      await DB(env).batch([
        DB(env).prepare(`INSERT OR IGNORE INTO conversations (id,kind,status,requested_by,pair_key,created_at,last_at) VALUES (?,?,?,?,?,?,?)`).bind(id, 'dm', cs.direct ? 'active' : 'request', a.id, pair, n, n),
        DB(env).prepare(`INSERT OR IGNORE INTO conversation_members (conv_id,account_id,role,joined_at,last_read_at) VALUES (?,?,?,?,?)`).bind(id, a.id, 'member', n, n),
        DB(env).prepare(`INSERT OR IGNORE INTO conversation_members (conv_id,account_id,role,joined_at) VALUES (?,?,?,?)`).bind(id, t.id, 'member', n),
      ]);
      conv = await DB(env).prepare(`SELECT * FROM conversations WHERE pair_key=?`).bind(pair).first();
    }
    return postInto(env, a, conv, text, b);
  }

  async function postInto(env, a, conv, text, b) {
    if (conv.status === 'request' && conv.requested_by === a.id) {
      const sent = await DB(env).prepare(`SELECT COUNT(*) AS n FROM messages WHERE conv_id=? AND sender_id=?`).bind(conv.id, a.id).first();
      if (sent.n >= 1 && !(b.client_key && await DB(env).prepare(`SELECT 1 FROM messages WHERE sender_id=? AND client_key=?`).bind(a.id, clean(b.client_key, 60)).first()))
        return bad('Your message request is waiting. You can send more once they accept it.', 403, { waiting: true });
    }
    if (conv.status === 'declined') return bad('This conversation is closed.', 403);
    const out = await sendInto(env, a, conv, text, { clientKey: clean(b.client_key, 60) || null, topic: b.topic || null, asBusiness: b.asBusiness || 0 });
    if (out.error) return bad(out.error, out.status || 400, { rule: out.rule });
    return json({ ok: true, conversation: conv.id, status: conv.status, message: shapeMsg(out.message, a.id), retry: !!out.duplicateRetry });
  }
  const shapeMsg = (m, meId) => ({ id: m.id, mine: m.sender_id === meId, as_business: !!m.as_business, body: m.status === 'removed' ? 'This message was removed by a moderator.' : m.body,
    removed: m.status === 'removed', auto: m.auto || null, topic: m.topic || null, created_at: m.created_at, warning: m.sender_id === meId ? null : (m.link_warning || (m.spam_score >= 40 ? 'This message may be spam. Be careful.' : null)) });

  async function conversations(req, env, url) {
    const { a, r } = await me(req, env, { write: false }); if (r) return r;
    const s = await getSettings(DB(env));
    const g = await dmGate(env, a, s, { sending: false }); if (g) return g;
    const box = ['requests', 'inbox', 'business', 'sent'].includes(url.searchParams.get('box')) ? url.searchParams.get('box') : 'inbox';
    const q = clean(url.searchParams.get('q'), 80).toLowerCase();
    const { results } = await DB(env).prepare(`SELECT c.*, cm.last_read_at, cm.muted, cm.hidden_at, cm.role FROM conversations c JOIN conversation_members cm ON cm.conv_id=c.id AND cm.account_id=?
       WHERE c.status!='declined' OR c.requested_by=? ORDER BY c.last_at DESC LIMIT 300`).bind(a.id, a.id).all();
    const hide = await hiddenAuthors(env, a);
    const out = [];
    let unread = 0, requests = 0;
    for (const c of results) {
      if (c.hidden_at && c.last_at <= c.hidden_at) continue;
      const other = await DB(env).prepare(`SELECT x.id,x.name,x.type,x.handle,x.listing_id, cm.role FROM conversation_members cm JOIN accounts x ON x.id=cm.account_id WHERE cm.conv_id=? AND cm.account_id!=?`).bind(c.id, a.id).first();
      if (!other) continue;
      const isReq = c.status === 'request' && c.requested_by !== a.id;
      if (isReq && hide.includes(other.id)) continue;
      const last = await DB(env).prepare(`SELECT * FROM messages WHERE conv_id=? ORDER BY created_at DESC LIMIT 1`).bind(c.id).first();
      const un = await DB(env).prepare(`SELECT COUNT(*) AS n FROM messages WHERE conv_id=? AND sender_id!=? AND created_at>?`).bind(c.id, a.id, c.last_read_at || '').first();
      if (isReq) requests++; else if (!c.muted) unread += un.n;
      const title = c.kind === 'business' ? (c.role === 'business' ? shortName(other) + ' (customer)' : await bizName(env, c.listing_id)) : shortName(other);
      const item = { id: c.id, kind: c.kind, status: c.status, request: isReq, waiting: c.status === 'request' && c.requested_by === a.id, title, handle: other.handle, muted: !!c.muted,
        unread: un.n, last_at: c.last_at, preview: last ? (last.status === 'removed' ? 'Removed by a moderator' : String(last.body).slice(0, 90)) : '', role: c.role };
      if (box === 'requests' ? !isReq : box === 'business' ? c.kind !== 'business' : isReq) continue;
      if (q && !(title.toLowerCase().includes(q) || (other.handle || '').includes(q) || (await DB(env).prepare(`SELECT 1 FROM messages WHERE conv_id=? AND lower(body) LIKE ? AND status='sent' LIMIT 1`).bind(c.id, '%' + q.replace(/[%_]/g, '') + '%').first()))) continue;
      out.push(item);
    }
    return json({ ok: true, box, items: out, unread, requests, paused: s.messaging_kill === '1' || s.feature_dm !== '1', not_encrypted_note: 'Messages are private between you and the other person. They are stored securely by Wisconsin Outdoors, but they are not end-to-end encrypted.' });
  }

  async function memberOf(env, a, convId) {
    const c = await DB(env).prepare(`SELECT c.*, cm.last_read_at, cm.muted, cm.hidden_at, cm.role FROM conversations c JOIN conversation_members cm ON cm.conv_id=c.id AND cm.account_id=? WHERE c.id=?`).bind(a.id, convId).first();
    return c || null;
  }

  async function readConversation(req, env, convId) {
    const { a, r } = await me(req, env, { write: false }); if (r) return r;
    const s = await getSettings(DB(env));
    const g = await dmGate(env, a, s, { sending: false }); if (g) return g;
    const c = await memberOf(env, a, convId);
    if (!c) return bad('Conversation not found.', 404);
    const other = await DB(env).prepare(`SELECT x.id,x.name,x.type,x.handle FROM conversation_members cm JOIN accounts x ON x.id=cm.account_id WHERE cm.conv_id=? AND cm.account_id!=?`).bind(c.id, a.id).first();
    const { results } = await DB(env).prepare(`SELECT * FROM messages WHERE conv_id=? AND created_at>? ORDER BY created_at LIMIT 500`).bind(c.id, c.hidden_at || '').all();
    const isReq = c.status === 'request' && c.requested_by !== a.id;
    // Opening a request does not mark it as read or tell the sender anything.
    if (!isReq) await DB(env).prepare(`UPDATE conversation_members SET last_read_at=? WHERE conv_id=? AND account_id=?`).bind(nowIso(), c.id, a.id).run();
    const listing = c.kind === 'business' ? await DB(env).prepare(`SELECT ${'id,name,slug,website,phone,facebook,links,plan'} FROM listings WHERE id=?`).bind(c.listing_id).first() : null;
    const blocked = other ? await blockedEither(env, a.id, other.id) : false;
    return json({ ok: true, conversation: { id: c.id, kind: c.kind, status: c.status, request: isReq, waiting: c.status === 'request' && c.requested_by === a.id, muted: !!c.muted, role: c.role,
      title: c.kind === 'business' ? (c.role === 'business' ? shortName(other) + ' (customer)' : listing && listing.name) : other && shortName(other), other: other ? { handle: other.handle, name: shortName(other) } : null,
      blocked, business: listing && c.role !== 'business' ? { name: listing.name, slug: listing.slug, buttons: bizButtons(listing, await bizRow(env, listing.id)) } : null,
      can_send: !blocked && c.status !== 'declined' && !(c.status === 'request' && c.requested_by === a.id) },
      messages: results.map((m) => shapeMsg(m, a.id)), paused: s.messaging_kill === '1' });
  }

  async function sendMessage(req, env, convId) {
    const { a, r } = await me(req, env); if (r) return r;
    const s = await getSettings(DB(env));
    const c = await memberOf(env, a, convId);
    if (!c) return bad('Conversation not found.', 404);
    const g = await dmGate(env, a, s, { kind: c.kind }); if (g) return g;
    const other = await DB(env).prepare(`SELECT x.* FROM conversation_members cm JOIN accounts x ON x.id=cm.account_id WHERE cm.conv_id=? AND cm.account_id!=?`).bind(c.id, a.id).first();
    if (!other || await blockedEither(env, a.id, other.id)) return bad('You can\'t message this account.', 403);
    if (c.kind === 'dm') {
      if (!isAdult(other) || other.status !== 'active') return bad('This account can\'t receive private messages.', 403);
      if (c.status === 'request' && c.requested_by !== a.id) return bad('Accept the request first to reply.', 403);
    }
    if (c.kind === 'business') {
      const bm = await bizRow(env, c.listing_id);
      if (!bm || !bm.enabled) return bad('This business has turned messages off.', 403);
    }
    const b = await body(req); if (!b) return bad('Please try again.');
    const text = clean(b.body, 2000);
    if (!text) return bad('Write a message first.');
    return postInto(env, a, c, text, { ...b, asBusiness: c.kind === 'business' && c.role === 'business' ? 1 : 0 });
  }

  async function convAction(req, env, convId, action) {
    const { a, r } = await me(req, env); if (r) return r;
    if (!isAdult(a)) return bad('Private messages are only for adult accounts.', 403);
    const c = await memberOf(env, a, convId);
    if (!c) return bad('Conversation not found.', 404);
    const n = nowIso();
    const other = await DB(env).prepare(`SELECT account_id FROM conversation_members WHERE conv_id=? AND account_id!=?`).bind(c.id, a.id).first();
    if (action === 'accept' || action === 'decline') {
      if (c.status !== 'request' || c.requested_by === a.id) return bad('There is no request to answer.', 400);
      await DB(env).prepare(`UPDATE conversations SET status=? WHERE id=?`).bind(action === 'accept' ? 'active' : 'declined', c.id).run();
      if (action === 'accept') await DB(env).prepare(`UPDATE conversation_members SET last_read_at=? WHERE conv_id=? AND account_id=?`).bind(n, c.id, a.id).run();
      return json({ ok: true, status: action === 'accept' ? 'active' : 'declined' });
    }
    if (action === 'mute' || action === 'unmute') { await DB(env).prepare(`UPDATE conversation_members SET muted=? WHERE conv_id=? AND account_id=?`).bind(action === 'mute' ? 1 : 0, c.id, a.id).run(); return json({ ok: true, muted: action === 'mute' }); }
    if (action === 'hide') {
      // Hides it from MY list only. Nothing is erased, so reported messages stay available to moderators.
      await DB(env).prepare(`UPDATE conversation_members SET hidden_at=? WHERE conv_id=? AND account_id=?`).bind(n, c.id, a.id).run();
      if (c.status === 'request' && c.requested_by !== a.id) await DB(env).prepare(`UPDATE conversations SET status='declined' WHERE id=?`).bind(c.id).run();
      return json({ ok: true, hidden: true });
    }
    if (action === 'read') { await DB(env).prepare(`UPDATE conversation_members SET last_read_at=? WHERE conv_id=? AND account_id=?`).bind(n, c.id, a.id).run(); return json({ ok: true }); }
    if (action === 'block' && other) {
      await DB(env).batch([
        DB(env).prepare(`INSERT OR IGNORE INTO blocks (blocker_id,blocked_id,created_at) VALUES (?,?,?)`).bind(a.id, other.account_id, n),
        DB(env).prepare(`DELETE FROM follows WHERE (follower_id=? AND followee_id=?) OR (follower_id=? AND followee_id=?)`).bind(a.id, other.account_id, other.account_id, a.id),
        DB(env).prepare(`UPDATE notifications SET seen=1 WHERE account_id=? AND actor_id=?`).bind(a.id, other.account_id),
      ]);
      return json({ ok: true, blocked: true });
    }
    return bad('Unknown action.', 400);
  }

  async function unreadCounts(req, env) {
    const a = await currentAccount(req, env);
    if (!a) return json({ ok: true, unread: 0, requests: 0, notices: 0 });
    const notices = await DB(env).prepare(`SELECT COUNT(*) AS n FROM notifications WHERE account_id=? AND seen=0 AND (actor_id IS NULL OR actor_id NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id=?))`).bind(a.id, a.id).first();
    if (!isAdult(a)) return json({ ok: true, unread: 0, requests: 0, notices: notices.n, adult: false });
    const un = await DB(env).prepare(`SELECT
        SUM(CASE WHEN c.status='request' AND c.requested_by!=? THEN 0 WHEN cm.muted=1 THEN 0 ELSE (SELECT COUNT(*) FROM messages m WHERE m.conv_id=c.id AND m.sender_id!=? AND m.created_at>COALESCE(cm.last_read_at,'')) END) AS unread,
        SUM(CASE WHEN c.status='request' AND c.requested_by!=? AND (cm.hidden_at IS NULL OR c.last_at>cm.hidden_at) THEN 1 ELSE 0 END) AS requests
      FROM conversations c JOIN conversation_members cm ON cm.conv_id=c.id AND cm.account_id=? WHERE c.status!='declined'`).bind(a.id, a.id, a.id, a.id).first();
    return json({ ok: true, unread: un.unread || 0, requests: un.requests || 0, notices: notices.n, adult: true });
  }

  // ================= BUSINESS MESSAGES =================
  const bizRow = (env, lid) => DB(env).prepare(`SELECT * FROM biz_messaging WHERE listing_id=?`).bind(lid).first();
  function bizButtons(l, bm) {
    const want = (() => { try { return JSON.parse((bm && bm.buttons) || '[]'); } catch { return []; } })();
    const lim = planLimits(l.plan), out = [];
    const links = allLinks(l);
    // Buttons follow the listing plan: a free listing shows its phone only; paid plans add their approved website/store links.
    if (want.includes('phone') && l.phone) out.push({ kind: 'phone', label: 'Call', value: l.phone });
    if (lim.links > 0) {
      if (want.includes('website') && links[0]) out.push({ kind: 'website', label: 'Website', value: links[0] });
      if (want.includes('store') && links[1]) out.push({ kind: 'store', label: 'Store', value: links[1] });
    }
    return out;
  }
  async function bizConfig(env, lid, owner = false) {
    const l = await DB(env).prepare(`SELECT id,name,slug,plan,website,phone,facebook,links,status FROM listings WHERE id=?`).bind(lid).first();
    if (!l) return null;
    const bm = await bizRow(env, lid);
    const hours = (() => { try { return JSON.parse((bm && bm.hours) || 'null'); } catch { return null; } })();
    const menu = (() => { try { return JSON.parse((bm && bm.menu) || 'null'); } catch { return null; } })() || BIZ_TOPICS;
    const openNow = bm && bm.away_mode === 'on' ? false : bm && bm.away_mode === 'off' ? true : bizOpenNow(hours);
    const base = { listing_id: l.id, name: l.name, enabled: !!(bm && bm.enabled), greeting: (bm && bm.greeting) || '', away: (bm && bm.away) || '', away_mode: (bm && bm.away_mode) || 'hours',
      hours, menu, open_now: openNow, buttons: bizButtons(l, bm), topics_all: BIZ_TOPICS,
      notice: 'Wisconsin Outdoors passes your message to the business. We do not take payment, guarantee availability or sell anything here.' };
    if (owner) { base.button_choices = (() => { try { return JSON.parse((bm && bm.buttons) || '[]'); } catch { return []; } })(); base.plan_links = planLimits(l.plan).links; }
    return base;
  }
  async function ownsListing(env, a) { return a && a.listing_id && ['business', 'nonprofit', 'outofstate', 'creator', 'podcast'].includes(a.type) && a.status === 'active'; }

  async function bizSettings(req, env, m) {
    const { a, r } = await me(req, env, { write: m !== 'GET' }); if (r) return r;
    if (!(await ownsListing(env, a))) return bad('Only a business owner signed in to their own listing can change this.', 403);
    if (m === 'GET') return json({ ok: true, settings: await bizConfig(env, a.listing_id, true) });
    const b = await body(req); if (!b) return bad('Please try again.');
    const menu = (Array.isArray(b.menu) ? b.menu : BIZ_TOPICS).filter((x) => BIZ_TOPICS.includes(x)).slice(0, 5);
    const buttons = (Array.isArray(b.buttons) ? b.buttons : []).filter((x) => ['phone', 'website', 'store'].includes(x));
    let hours = null;
    if (b.hours && Array.isArray(b.hours.days) && /^\d\d:\d\d$/.test(b.hours.open || '') && /^\d\d:\d\d$/.test(b.hours.close || '')) hours = { days: b.hours.days.map(Number).filter((d) => d >= 0 && d <= 6), open: b.hours.open, close: b.hours.close };
    const greeting = clean(b.greeting, 500), away = clean(b.away, 500);
    for (const t of [greeting, away]) if (t && (/\b(guarantee|we accept payment|pay (here|now)|in stock for sure)\b/i.test(t))) return bad('Automatic messages can\'t promise availability or ask for payment. Please reword it.');
    await DB(env).prepare(`INSERT INTO biz_messaging (listing_id,enabled,greeting,away,away_mode,hours,menu,buttons,updated_at,updated_by) VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(listing_id) DO UPDATE SET enabled=excluded.enabled, greeting=excluded.greeting, away=excluded.away, away_mode=excluded.away_mode, hours=excluded.hours, menu=excluded.menu, buttons=excluded.buttons, updated_at=excluded.updated_at, updated_by=excluded.updated_by`)
      .bind(a.listing_id, b.enabled ? 1 : 0, greeting || null, away || null, ['hours', 'on', 'off'].includes(b.away_mode) ? b.away_mode : 'hours', hours ? JSON.stringify(hours) : null, JSON.stringify(menu.length ? menu : BIZ_TOPICS), JSON.stringify(buttons), nowIso(), a.id).run();
    await DB(env).prepare(`INSERT INTO audit_log (who,action,target,detail,created_at,panel,listing_id) VALUES (?,?,?,?,?,?,?)`).bind('member:' + a.number, b.enabled ? 'Business turned messages on / changed message settings' : 'Business turned messages off', 'listing:' + a.listing_id, null, nowIso(), 'member', a.listing_id).run();
    return json({ ok: true, settings: await bizConfig(env, a.listing_id, true), message: b.enabled ? 'Saved. Customers can now message your business.' : 'Saved. Messages are off for your business.' });
  }

  async function bizPublic(req, env, lid) {
    const s = await getSettings(DB(env));
    const c = await bizConfig(env, lid);
    if (!c) return bad('Not found.', 404);
    const paused = s.feature_bizmsg !== '1' || s.messaging_kill === '1';
    return json({ ok: true, messaging: { listing_id: c.listing_id, name: c.name, enabled: c.enabled && !paused, paused, greeting: c.enabled ? c.greeting : '', menu: c.menu, open_now: c.open_now, buttons: c.buttons, notice: c.notice } });
  }

  async function bizInquiry(req, env, lid) {
    const { a, r } = await me(req, env); if (r) return r;
    const s = await getSettings(DB(env));
    const g = await dmGate(env, a, s, { kind: 'business' }); if (g) return g;
    const bm = await bizRow(env, lid);
    const l = await DB(env).prepare(`SELECT id,name,status FROM listings WHERE id=?`).bind(lid).first();
    if (!l || l.status !== 'published' || !bm || !bm.enabled) return bad('This business isn\'t taking messages here right now.', 403);
    const owner = await DB(env).prepare(`SELECT * FROM accounts WHERE listing_id=? AND status='active' AND type IN ('business','nonprofit','outofstate','creator','podcast') ORDER BY created_at LIMIT 1`).bind(lid).first();
    if (!owner) return bad('This business isn\'t taking messages here right now.', 403);
    if (owner.id === a.id) return bad('This is your own business.', 400);
    if (await blockedEither(env, a.id, owner.id)) return bad('You can\'t message this business.', 403);
    const b = await body(req); if (!b) return bad('Please try again.');
    const menu = (() => { try { return JSON.parse(bm.menu || 'null'); } catch { return null; } })() || BIZ_TOPICS;
    const topic = menu.includes(b.topic) ? b.topic : null;
    if (!topic) return bad('Pick what your question is about.');
    const text = clean(b.body, 2000);
    if (!text) return bad('Write your question first.');
    const pair = 'biz:' + lid + ':' + a.id;
    let conv = await DB(env).prepare(`SELECT * FROM conversations WHERE pair_key=?`).bind(pair).first();
    let fresh = false;
    if (!conv) {
      const today = await DB(env).prepare(`SELECT COUNT(*) AS n FROM conversations WHERE requested_by=? AND created_at>?`).bind(a.id, new Date(Date.now() - 864e5).toISOString()).first();
      if (today.n >= Number(s.dm_new_per_day || 15)) return bad('You\'ve started a lot of new conversations today. Please try again tomorrow.', 429);
      const id = randomId('cv-', 12), n = nowIso();
      await DB(env).batch([
        DB(env).prepare(`INSERT OR IGNORE INTO conversations (id,kind,listing_id,status,requested_by,pair_key,created_at,last_at) VALUES (?,?,?,?,?,?,?,?)`).bind(id, 'business', lid, 'active', a.id, pair, n, n),
        DB(env).prepare(`INSERT OR IGNORE INTO conversation_members (conv_id,account_id,role,joined_at,last_read_at) VALUES (?,?,?,?,?)`).bind(id, a.id, 'member', n, n),
        DB(env).prepare(`INSERT OR IGNORE INTO conversation_members (conv_id,account_id,role,joined_at) VALUES (?,?,?,?)`).bind(id, owner.id, 'business', n),
      ]);
      conv = await DB(env).prepare(`SELECT * FROM conversations WHERE pair_key=?`).bind(pair).first();
      fresh = true;
    }
    const res = await postInto(env, a, conv, text, { client_key: b.client_key, topic });
    if (res.status !== 200) return res;
    // Owner-written automatic messages (no AI). Shown as "Automatic message from <business>".
    const cfg = await bizConfig(env, lid);
    const autos = [];
    if (fresh && cfg.greeting) autos.push(['greeting', cfg.greeting]);
    if (cfg.open_now === false && cfg.away) {
      const last = await DB(env).prepare(`SELECT created_at FROM messages WHERE conv_id=? AND auto='away' ORDER BY created_at DESC LIMIT 1`).bind(conv.id).first();
      if (!last || Date.now() - Date.parse(last.created_at) > 6 * 3600e3) autos.push(['away', cfg.away]);
    }
    for (const [kind, t] of autos) {
      await DB(env).prepare(`INSERT INTO messages (id,conv_id,sender_id,as_business,body,auto,created_at) VALUES (?,?,?,?,?,?,?)`).bind(randomId('ms-', 12), conv.id, owner.id, 1, t, kind, new Date(Date.now() + 1).toISOString()).run();
    }
    const j = await res.json();
    return json({ ...j, autos: autos.map((x) => x[0]) });
  }

  // ================= ROUTER =================
  async function route(req, env, p, m, url) {
    let mm;
    if (p === '/api/feed' && m === 'GET') return feed(req, env, url);
    if (p === '/api/posts' && m === 'GET') return feed(req, env, url);
    if (p === '/api/posts' && m === 'POST') return createPost(req, env);
    if ((mm = p.match(/^\/api\/posts\/(po-[a-z0-9]{10})$/))) {
      if (m === 'GET') return onePost(req, env, mm[1]);
      if (m === 'PATCH') return editPost(req, env, mm[1]);
      if (m === 'DELETE') return deletePost(req, env, mm[1]);
    }
    if ((mm = p.match(/^\/api\/posts\/(po-[a-z0-9]{10})\/(like|react|save|share|comments)$/)) && m === 'POST') {
      const [, id, act] = mm;
      if (act === 'like') return react(req, env, id, 'like');
      if (act === 'react') return react(req, env, id);
      if (act === 'save') return savePost(req, env, id);
      if (act === 'share') return sharePost(req, env, id);
      return newComment(req, env, id);
    }
    if ((mm = p.match(/^\/api\/comments\/(co-[a-z0-9]{10})$/)) && (m === 'DELETE' || m === 'PATCH')) return editComment(req, env, mm[1], m);
    if (p === '/api/report' && m === 'POST') return report(req, env);
    if (p === '/api/me/notifications' && m === 'GET') return notifications(req, env, url);
    if (p === '/api/me/social' && (m === 'GET' || m === 'PATCH')) return socialSettings(req, env, m);
    if (p === '/api/me/follows' && m === 'GET') return myFollows(req, env);
    if (p === '/api/me/moderation' && m === 'GET') return myModeration(req, env);
    if (p === '/api/appeals' && m === 'POST') return appeal(req, env);
    if (p === '/api/me/counts' && m === 'GET') return unreadCounts(req, env);
    if ((mm = p.match(/^\/api\/profiles\/([a-z0-9_@-]{2,41})$/i)) && m === 'GET') return profile(req, env, mm[1]);
    if ((mm = p.match(/^\/api\/follow\/([a-z0-9_@-]{2,41})$/i)) && (m === 'POST' || m === 'DELETE')) return follow(req, env, mm[1], m);
    if ((mm = p.match(/^\/api\/follow-requests\/([a-z0-9_@-]{2,41})\/(approve|decline)$/i)) && m === 'POST') return followRequest(req, env, mm[1], mm[2]);
    if ((mm = p.match(/^\/api\/(block|mute)\/([a-z0-9_@-]{2,41})$/i)) && (m === 'POST' || m === 'DELETE')) return blockMute(req, env, mm[2], mm[1], m);
    if (p === '/api/messages' && m === 'GET') return conversations(req, env, url);
    if (p === '/api/messages/start' && m === 'POST') return startDm(req, env);
    if ((mm = p.match(/^\/api\/messages\/(cv-[a-z0-9]{12})$/))) {
      if (m === 'GET') return readConversation(req, env, mm[1]);
      if (m === 'POST') return sendMessage(req, env, mm[1]);
    }
    if ((mm = p.match(/^\/api\/messages\/(cv-[a-z0-9]{12})\/(accept|decline|mute|unmute|hide|read|block)$/)) && m === 'POST') return convAction(req, env, mm[1], mm[2]);
    if (p === '/api/me/business-messages' && (m === 'GET' || m === 'PATCH')) return bizSettings(req, env, m);
    if ((mm = p.match(/^\/api\/business\/([a-z0-9_-]{2,60})\/messaging$/i)) && m === 'GET') return bizPublic(req, env, mm[1]);
    if ((mm = p.match(/^\/api\/business\/([a-z0-9_-]{2,60})\/inquiry$/i)) && m === 'POST') return bizInquiry(req, env, mm[1]);
    return null;
  }
  return { route, spamScore };
}

// Which requests need the quiet "are you human" check. Starting something new does; using your own account does not.
export function socialTsAction(p, m) {
  if (p === '/api/messages/start' || /^\/api\/business\/[^/]+\/inquiry$/.test(p)) return 'message';
  if (/^\/api\/posts\/[^/]+\/(react|save|share|like)$/.test(p) || /^\/api\/posts\/po-[a-z0-9]{10}$/.test(p)) return null;
  if (/^\/api\/(follow|follow-requests|block|mute)\//.test(p) || /^\/api\/messages\/cv-/.test(p) || p === '/api/me/social' || p === '/api/me/business-messages') return null;
  if (p === '/api/appeals') return 'report';
  return undefined; // not a social path: use the normal rules
}
