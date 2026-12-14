// Wisconsin Outdoors v27.1 part 2: public API for the new app (catalog, global search, AI helpers, Veterans Wall,
// advertising campaigns, Featured Partners, badges). Every write checks the signed-in person on the server.
import { json, nowIso, randomId, refCode, clean, cleanUrl, isEmail, getSettings, notifyOwner, WI_COUNTIES, wiCounty } from '../../shared/core.js';
import { catalog, search, aiCall, aiStatus, saveDraft, ruleScore, badgesFor, ACTIVITIES, TOOLS, SOCIAL_PLATFORMS, ADDONS, aliasFor } from '../../shared/v271.js';

const VIDEO_HOSTS = /^(www\.)?(youtube\.com|youtu\.be|m\.youtube\.com|vimeo\.com|player\.vimeo\.com|facebook\.com|fb\.watch|m\.facebook\.com)$/i;
export const videoOk = (u) => { try { const h = new URL(u).hostname; return VIDEO_HOSTS.test(h); } catch { return false; } };

export function makeApp271(H) {
  const { currentAccount, sameSite, readJson, limited } = H;
  const bad = (error, status = 400) => json({ ok: false, error }, status);

  async function route(req, env, p, m, url) {
    const db = env.DB;
    if (p === '/api/catalog' && m === 'GET') return json({ ok: true, ...catalog(await getSettings(db)) });
    if (p === '/api/search' && m === 'GET') return json({ ok: true, ...(await search(db, url.searchParams.get('q') || '', { limit: Number(url.searchParams.get('n')) === 3 ? 3 : 6 })) });
    if (p === '/api/badges' && m === 'GET') return json({ ok: true, badges: await badgesFor(db, String(url.searchParams.get('ids') || '').split(',').slice(0, 100)) });
    if (p === '/api/ai/status' && m === 'GET') { const s = await aiStatus(env); return json({ ok: true, on: s.connected && s.enabled && !s.killed && s.member_helpers, connected: s.connected }); }
    if (p === '/api/ai/ask' && m === 'POST') return aiAsk(req, env);
    if (p === '/api/ai/write' && m === 'POST') return aiWrite(req, env);
    if (p === '/api/veterans' && m === 'GET') return veteransList(env);
    if (p === '/api/veterans' && m === 'POST') return veteransSubmit(req, env);
    if (p === '/api/me/veteran' && m === 'POST') return veteranBadge(req, env);
    if (p === '/api/campaigns' && m === 'POST') return campaignRequest(req, env);
    if (p === '/api/me/campaigns' && m === 'GET') return myCampaigns(req, env);
    if (p === '/api/featured' && m === 'GET') return featured(env, url);
    let mm;
    if ((mm = p.match(/^\/api\/featured\/([a-z0-9_]{6,40})\/click$/)) && m === 'POST') { await db.prepare(`UPDATE campaigns SET clicks=clicks+1 WHERE id=? AND status='live'`).bind(mm[1]).run(); return json({ ok: true }); }
    if ((mm = p.match(/^\/api\/alias\/([a-z0-9_-]{2,120})$/)) && m === 'GET') { const a = await aliasFor(db, mm[1]); return json({ ok: true, to: a ? a.new_id : null }); }
    if ((mm = p.match(/^\/api\/business\/([a-z0-9_-]{3,80})\/assistant$/)) && m === 'POST') return bizAssistant(req, env, mm[1]);
    return null;
  }

  // ---------- AI: trip helper. Answers ONLY from Wisconsin Outdoors' own places, events and businesses. ----------
  async function aiAsk(req, env) {
    if (!sameSite(req)) return bad('Blocked.', 403);
    let b; try { b = await readJson(req); } catch { return bad('Please try again.'); }
    const q = clean(b.q, 300);
    if (q.length < 3) return bad('Tell me a little more about what you want to do.');
    const rl = await limited(env, req, 'aiask', 20, 3600); if (rl.blocked) return bad('Too many questions from this connection. Please try again in a while.', 429);
    const a = await currentAccount(req, env);
    // Find what we actually have: pull out a county and an activity, then search our own data.
    const lower = q.toLowerCase();
    const county = WI_COUNTIES.find((c) => lower.includes(c.toLowerCase()));
    const act = ACTIVITIES.find(([k, n]) => lower.includes(k.replace('-', ' ')) || lower.includes(n.toLowerCase().split(' ')[0]));
    const terms = [county, act && act[1].split(' ')[0], ...q.split(/\s+/).filter((w) => w.length > 4).slice(0, 3)].filter(Boolean);
    const seen = new Set(), items = [];
    for (const t of terms) {
      const r = await search(env.DB, t, { limit: 5 });
      for (const g of r.groups) for (const it of g.items) { if (['tools', 'activities', 'counties'].includes(g.key) && items.length > 6) continue; const k = g.key + it.id; if (!seen.has(k)) { seen.add(k); items.push({ ...it, group: g.label }); } }
      if (items.length >= 14) break;
    }
    const top = items.slice(0, 12);
    const facts = top.map((it, i) => `[${i + 1}] ${it.group}: ${it.title}${it.sub ? ' (' + it.sub + ')' : ''}`).join('\n');
    let answer = null, mode = 'plain';
    if (top.length) {
      const r = await aiCall(env, { helper: 'trip', account: a ? a.id : null, who: a ? a.number : 'visitor', maxTokens: 350,
        system: 'You are the Wisconsin Outdoors trip helper. Use ONLY the numbered items provided. Never invent places, prices, hours, conditions, regulations or availability. ' +
          'Suggest a short plan in plain, friendly words (under 130 words), mention items by name with their [number], and end by reminding the person to check official Wisconsin DNR rules and current conditions before they go. ' +
          'If the items do not answer the question, say so honestly and suggest using the map or events calendar.',
        prompt: `Question: ${q}\n\nItems from Wisconsin Outdoors:\n${facts}` });
      if (r.text) { answer = r.text; mode = 'ai'; }
    }
    if (!answer) {
      answer = top.length ? `Here's what Wisconsin Outdoors has that matches "${q}". Tap any of them for details and directions. Always check current conditions and Wisconsin DNR rules before you go.`
        : `I couldn't find anything on Wisconsin Outdoors that matches "${q}" yet. Try a county name or an activity (like "fishing in Vilas County"), or open the map.`;
    }
    return json({ ok: true, answer, mode, items: top, disclaimer: 'Helper answers come only from listings on this site and can be incomplete. They are not official, real-time or legal advice.' });
  }

  // ---------- AI: writing helper for a member's OWN post. Returns a suggestion; nothing is posted until they press Post. ----------
  async function aiWrite(req, env) {
    if (!sameSite(req)) return bad('Blocked.', 403);
    const a = await currentAccount(req, env);
    if (!a) return bad('Please log in first.', 401);
    let b; try { b = await readJson(req); } catch { return bad('Please try again.'); }
    const text = clean(b.text, 1500), goal = ['clearer', 'shorter', 'friendlier', 'title'].includes(b.goal) ? b.goal : 'clearer';
    if (text.length < 10) return bad('Write a sentence or two first, then ask for help.');
    const risk = ruleScore(text);
    const r = await aiCall(env, { helper: 'write', account: a.id, who: a.number, maxTokens: 300,
      system: 'You help members of a Wisconsin outdoor community polish their own posts. Keep their meaning, facts and voice. Do not add facts, places, prices, claims or hashtags they did not write. ' +
        'Never include exact private locations. Reply with ONLY the improved text.',
      prompt: (goal === 'title' ? 'Suggest one short title (under 8 words) for this post:\n\n' : 'Make this ' + goal + ':\n\n') + text });
    if (!r.text) return json({ ok: true, suggestion: null, reason: r.reason === 'not connected' || r.reason === 'switched off' ? 'The writing helper is not turned on right now.' : r.reason, risk });
    return json({ ok: true, suggestion: r.text.slice(0, 1500), risk, note: 'Suggestion only. Edit it any way you like; nothing posts until you press Post.' });
  }

  // ---------- Business auto-reply assistant (OFF by default; owner-approved info only; always labeled automated) ----------
  async function bizAssistant(req, env, listingId) {
    if (!sameSite(req)) return bad('Blocked.', 403);
    const s = await getSettings(env.DB);
    const bm = await env.DB.prepare(`SELECT * FROM biz_messaging WHERE listing_id=? AND enabled=1`).bind(listingId).first();
    if (s.ai_business_replies !== '1' || !bm) return json({ ok: true, answer: null, reason: 'off' });
    let b; try { b = await readJson(req); } catch { return bad('Please try again.'); }
    const q = clean(b.q, 400);
    const l = await env.DB.prepare(`SELECT name,category,town,hours,description,website,phone FROM listings WHERE id=? AND status='published'`).bind(listingId).first();
    if (!l || !q) return bad('Please try again.');
    const info = [`Business: ${l.name}`, l.category && 'Type: ' + l.category, l.town && 'Town: ' + l.town, l.hours && 'Hours: ' + l.hours, l.description && 'About: ' + l.description, bm.greeting && 'Greeting: ' + bm.greeting].filter(Boolean).join('\n');
    const r = await aiCall(env, { helper: 'business', maxTokens: 220,
      system: 'You are an automated assistant for one small business. Answer ONLY from the approved business information. Never quote a price, promise availability, take payment, accept an order or change anything. ' +
        'If the information does not answer it, say the owner will reply and suggest the contact options. Start with "Automated assistant:".', prompt: `Approved business information:\n${info}\n\nCustomer question: ${q}` });
    return json({ ok: true, answer: r.text || null, automated: true });
  }

  // ---------- Veterans Wall (21.N.7): consent and review; never DD-214s, service numbers or addresses ----------
  async function veteransList(env) {
    const { results } = await env.DB.prepare(`SELECT id,kind,display_name,branch,era,tribute,reviewed_at FROM veterans_wall WHERE status='published' ORDER BY reviewed_at DESC LIMIT 300`).all();
    return json({ ok: true, items: results });
  }
  async function veteransSubmit(req, env) {
    if (!sameSite(req)) return bad('Blocked.', 403);
    let b; try { b = await readJson(req); } catch { return bad('Please try again.'); }
    if (clean(b.website_confirm)) return json({ ok: true });
    const rl = await limited(env, req, 'vet', 5, 3600); if (rl.blocked) return bad('Too many tries. Please wait and try again.', 429);
    const kind = b.kind === 'memorial' ? 'memorial' : 'living';
    const name = clean(b.display_name, 80), sub = clean(b.submitter_name, 80), email = clean(b.submitter_email, 200).toLowerCase();
    if (!name) return bad('Please enter the name to show on the wall.');
    if (!sub || !isEmail(email)) return bad('Please enter your name and email so we can check with you before anything is shown.');
    if (kind === 'living' && !b.consent) return bad('A living veteran must agree before their name is shown. Please check the consent box.');
    if (kind === 'memorial' && !clean(b.relationship, 80)) return bad('Please tell us how you knew them (for example: son, friend, fellow soldier).');
    const tribute = clean(b.tribute, 300);
    if (/\b\d{3}-?\d{2}-?\d{4}\b|dd-?214|service number/i.test(tribute)) return bad('Please leave out service numbers, DD-214 details and other private records.');
    const a = await currentAccount(req, env);
    await env.DB.prepare(`INSERT INTO veterans_wall (id,kind,display_name,branch,era,tribute,consent,submitter_name,submitter_email,relationship,account_id,status,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?, 'pending', ?)`)
      .bind(randomId('vw_', 10), kind, name, clean(b.branch, 40) || null, clean(b.era, 40) || null, tribute || null, b.consent ? 1 : 0, sub, email, clean(b.relationship, 80) || null, a ? a.id : null, nowIso()).run();
    await notifyOwner(env, 'report', 'new Veterans Wall submission', `${kind === 'memorial' ? 'Memorial' : 'Living veteran'}: ${name}. It waits for review in Admin > Veterans/Recognition.`);
    return json({ ok: true, message: 'Thank you. A person reviews every entry before it appears on the Veterans Wall.' });
  }
  async function veteranBadge(req, env) {
    if (!sameSite(req)) return bad('Blocked.', 403);
    const a = await currentAccount(req, env); if (!a) return bad('Please log in first.', 401);
    let b; try { b = await readJson(req); } catch { return bad('Please try again.'); }
    const n = nowIso();
    if (b.on) {
      await env.DB.batch([env.DB.prepare(`UPDATE accounts SET veteran_self=1, updated_at=? WHERE id=?`).bind(n, a.id),
        env.DB.prepare(`INSERT OR IGNORE INTO badges (id,account_id,kind,label,verified,status,source,created_by,created_at) VALUES (?,?,'veteran',NULL,0,'pending','self','member',?)`).bind('bg_vet_' + a.id, a.id, n)]);
      return json({ ok: true, message: 'Thanks for your service. Your Veteran badge shows after a quick review, labeled "self-identified" unless it is verified.' });
    }
    await env.DB.batch([env.DB.prepare(`UPDATE accounts SET veteran_self=0, updated_at=? WHERE id=?`).bind(n, a.id), env.DB.prepare(`UPDATE badges SET status='removed', updated_at=? WHERE account_id=? AND kind='veteran'`).bind(n, a.id)]);
    return json({ ok: true, message: 'Veteran badge removed.' });
  }

  // ---------- Advertising request (16, 17): nothing is charged or published automatically ----------
  async function campaignRequest(req, env) {
    if (!sameSite(req)) return bad('Blocked.', 403);
    let b; try { b = await readJson(req); } catch { return bad('Please try again.'); }
    if (clean(b.website_confirm)) return json({ ok: true, ref: refCode('AD') });
    const rl = await limited(env, req, 'campaign', 6, 3600); if (rl.blocked) return bad('Too many requests from this connection. Please try again later.', 429);
    const s = await getSettings(env.DB), cat = catalog(s);
    const addon = cat.addons.find((x) => x.key === b.placement);
    if (!addon) return bad('Please pick a placement.');
    if (!addon.available) return bad('That placement is coming later and cannot be requested yet.');
    const advertiser = clean(b.advertiser, 120), name = clean(b.contact_name, 120), email = clean(b.email, 200).toLowerCase();
    if (!advertiser || !name || !isEmail(email)) return bad('Please fill in the business name, your name and a valid email.');
    if (!b.rights) return bad('Please confirm you own or have permission to use the photos, logos, video and words you send.');
    const platforms = (Array.isArray(b.platforms) ? b.platforms : []).filter((x) => SOCIAL_PLATFORMS.includes(x));
    if (addon.social && !platforms.length) platforms.push('Wisconsin Outdoors Facebook Page');
    const video = cleanUrl(b.video_url);
    if (video && !videoOk(video)) return bad('Video links must be YouTube, Vimeo or Facebook. Direct video uploads are not offered.');
    const a = await currentAccount(req, env);
    const license = { platforms, may_edit_caption: !!b.may_edit_caption, may_crop: b.may_crop !== false, archive_after: !!b.archive_after, rights: true, agreed_at: nowIso(),
      words: 'I own or have permission to use everything I send, and everyone shown agreed. Wisconsin Outdoors may display it in the placements and platforms I selected, for the dates agreed, and may resize, crop or compress it to fit. I keep ownership. Ads are labeled as sponsored. Results are not guaranteed.' };
    const id = randomId('cp_', 12), ref = refCode('AD'), n = nowIso();
    const county = wiCounty(b.county) || null;
    await env.DB.prepare(`INSERT INTO campaigns (id,ref,listing_id,account_id,advertiser,contact_name,email,placement,county,category,platforms,starts,ends,price_text,status,headline,blurb,creative,video_url,dest_url,license,notes,history,created_at,updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?, 'submitted', ?,?,?,?,?,?,?,?,?,?)`)
      .bind(id, ref, clean(b.listing_id, 60) || (a && a.listing_id) || null, a ? a.id : null, advertiser, name, email, addon.key, county, clean(b.category, 60) || null, JSON.stringify(platforms),
        /^\d{4}-\d{2}-\d{2}$/.test(b.starts || '') ? b.starts : null, /^\d{4}-\d{2}-\d{2}$/.test(b.ends || '') ? b.ends : null, addon.price,
        clean(b.headline, 120) || null, clean(b.blurb, 600) || null, JSON.stringify((Array.isArray(b.media) ? b.media : []).filter((x) => /^m_[a-z0-9]{12}$/.test(x)).slice(0, 4)),
        video || null, cleanUrl(b.dest_url) || null, JSON.stringify(license), clean(b.notes, 1000) || null, JSON.stringify([{ at: n, what: 'requested on the website at the shown price ' + addon.price }]), n, n).run();
    await notifyOwner(env, 'ad', 'new advertising request', `${advertiser} asked for "${addon.name}" (${addon.price}). Reference ${ref}. It waits in Admin > Advertising.`);
    return json({ ok: true, ref, message: `Request ${ref} received. Nothing is charged. We'll email you to confirm dates and what's included; you get an invoice only after approval.` });
  }
  async function myCampaigns(req, env) {
    const a = await currentAccount(req, env); if (!a) return bad('Please log in first.', 401);
    const { results } = await env.DB.prepare(`SELECT id,ref,placement,advertiser,status,starts,ends,price_text,headline,invoice_status,impressions,clicks,dest_url,created_at FROM campaigns
       WHERE account_id=? OR (email IS NOT NULL AND lower(email)=lower(?)) ORDER BY created_at DESC LIMIT 50`).bind(a.id, a.email || '').all();
    const names = Object.fromEntries(ADDONS.map((x) => [x.key, x.name]));
    return json({ ok: true, items: results.map((r) => ({ ...r, placement_name: names[r.placement] || r.placement })) });
  }
  // Featured Partners & Promotions: only live, paid/approved campaigns inside their dates. Labeled Sponsored on the page.
  async function featured(env, url) {
    const today = nowIso().slice(0, 10);
    const where = [`c.status='live'`, `(c.starts IS NULL OR c.starts<=?)`, `(c.ends IS NULL OR c.ends>=?)`], bind = [today, today];
    const pl = url.searchParams.get('placement'), county = url.searchParams.get('county'), cat = url.searchParams.get('category');
    if (pl) { where.push('c.placement=?'); bind.push(pl); }
    if (county) { where.push('(c.county IS NULL OR c.county=?)'); bind.push(county); }
    if (cat) { where.push('(c.category IS NULL OR lower(c.category)=lower(?))'); bind.push(cat); }
    const { results } = await env.DB.prepare(`SELECT c.id,c.placement,c.advertiser,c.headline,c.blurb,c.creative,c.video_url,c.dest_url,c.county,c.category,c.listing_id,l.slug,l.name AS listing_name
       FROM campaigns c LEFT JOIN listings l ON l.id=c.listing_id WHERE ${where.join(' AND ')} ORDER BY c.starts DESC LIMIT 60`).bind(...bind).all();
    if (results.length) { const ids = results.map((r) => r.id); await env.DB.prepare(`UPDATE campaigns SET impressions=impressions+1 WHERE id IN (${ids.map(() => '?').join(',')})`).bind(...ids).run(); }
    return json({ ok: true, items: results.map((r) => ({ ...r, creative: (() => { try { return JSON.parse(r.creative || '[]'); } catch { return []; } })(), sponsored: true })) });
  }

  return { route };
}
export { ACTIVITIES, TOOLS };
