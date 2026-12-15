// Home page and site search.
import { $, $$, esc, attr, media, S, api, ICON, setMeta, fmtDate, store } from './app.js';
import { listings, events, bizCard, eventCard, adSlot, head, bizHref, empty, markSaved, upcomingFirst } from './ui.js';

export const EXPLORE_TILES = [
  ['fishing', 'Fishing', 'fish', '/img/bass-night.jpg'], ['hunting', 'Hunting', 'hunt', '/img/tree-stand.jpg'], ['camping', 'Camping & cabins', 'camp', '/img/sunset.jpg'],
  ['boating', 'Lakes & boat launches', 'boat', '/img/hero-backyard.jpg'], ['hiking', 'Trails & parks', 'trail', ''], ['paddling', 'Paddling', 'paddle', ''],
  ['atv', 'ATV & UTV', 'atv', ''], ['snowmobile', 'Snowmobile', 'snow', ''], ['ice-fishing', 'Ice fishing', 'lake', ''], ['northwoods', 'Northwoods', 'north', '/img/sunset.jpg'],
  ['food', 'Supper clubs & food', 'food', ''], ['shops', 'Bait, tackle & shops', 'bait', ''], ['guides', 'Guides & outfitters', 'guide', ''], ['ranges', 'Ranges & archery', 'range', ''],
  ['kids', 'Kids & families', 'kids', ''], ['accessible', 'Accessible outdoors', 'access', ''],
];
const TILE_BG = ['#1f4a35', '#2d5f45', '#3c4f2f', '#24475a', '#4b3a26', '#2f3f52'];
// Every tile has a photo. Melissa can replace any tile's photo, title, crop focus and alt text in Admin > Site editor > Explore tiles.
export function tile([id, t, ic, img], i) {
  const o = (((S.cms || {}).explore || {}).items || []).find((x) => x.id === id) || {};
  if (o.on === false) return '';
  const pic = o.image ? (/^m_/.test(o.image) ? media(o.image) : o.image) : img;
  const fx = o.focal_x ?? 50, fy = o.focal_y ?? 50;
  return `<a class="tile" href="/explore/${id}" style="${pic ? `background-image:linear-gradient(180deg,rgba(0,0,0,0) 35%,rgba(0,0,0,.55)),url('${attr(pic)}');background-size:cover;background-position:${fx}% ${fy}%` : `background:linear-gradient(140deg,${TILE_BG[i % TILE_BG.length]},#14261c)`}"${o.alt ? ` aria-label="${attr((o.title || t) + ': ' + o.alt)}"` : ''}><span class="ic">${ICON[ic] || ICON.pin}</span><b>${esc(o.title || t)}</b></a>`;
}

const SECTIONS_DEFAULT = ['quick', 'value', 'botw', 'featured', 'events', 'explore', 'photos', 'community', 'tools', 'games', 'kids', 'supporters'];
const OWNER_PHOTOS = [[1, 'A Wisconsin bass'], [2, 'A good day on the water'], [3, 'A bass at dusk'], [4, 'Dogs on the water'], [5, 'Fishing buddies, four legs included'], [6, 'Out on the boat'], [7, 'Hanging a tree stand'], [9, 'Sunset over the marsh'], [10, 'Keeping watch by the water'], [11, 'Night catch, with a supervisor'], [12, 'A good one from shore'], [13, 'Stump-sitting champion']];

export async function home(main) {
  setMeta('', 'Find Wisconsin places, outdoor businesses, events and conditions, plan trips with free tools, share outdoor life and play Fish. Hunt. Play.');
  const cms = S.cms || {}, today = new Date().toISOString().slice(0, 10), h0 = cms.hero || {};
  const inWindow = (!h0.starts || h0.starts.slice(0, 10) <= today) && (!h0.ends || h0.ends.slice(0, 10) >= today);
  const hero = { title: 'Fish. Hunt. Play.', subtitle: 'Everything outdoors in Wisconsin. Everyone\'s invited.', image: '/img/hero-backyard.jpg', alt: 'A Wisconsin backyard lake at sunset', focal_x: 50, focal_y: 50, cta1: ['Explore Wisconsin', '/explore'], cta2: ['Join free', '/join'], ...(inWindow ? h0 : {}) };
  const heroImg = /^m_/.test(hero.image) ? media(hero.image) : hero.image || '/img/hero-backyard.jpg';
  const order = (cms.home && cms.home.sections && cms.home.sections.length) ? cms.home.sections : SECTIONS_DEFAULT.map((id) => ({ id, on: true }));
  const T = (id, d) => { const s = order.find((x) => x.id === id); return (s && s.title) || d; };
  const out = [`<section class="hero" role="img" aria-label="${attr(hero.alt || '')}" style="background-image:url('${attr(heroImg)}');background-position:${Number(hero.focal_x) || 50}% ${Number(hero.focal_y) || 50}%"><div class="wrap">
      <h1 class="fhp">${esc(hero.title)}</h1>
      <p>${esc(hero.subtitle)}</p>
      <form class="hsearch" role="search" action="/search"><label class="sr" for="hq">Search places, businesses and events</label><input id="hq" name="q" placeholder="Try “walleye Winnebago”, “boat launch”, “bait shop”"><button class="btn pri">Search</button></form>
      <div class="row" style="margin-top:14px">${hero.cta1 ? `<a class="btn pri" href="${attr(hero.cta1[1])}">${esc(hero.cta1[0])}</a>` : ''}${hero.cta2 && !S.me ? `<a class="btn" href="${attr(hero.cta2[1])}">${esc(hero.cta2[0])}</a>` : ''}</div>
      <div class="since" style="margin-top:12px">A Wisconsin outdoor community since 2017</div></div><span class="cap">Photo: Wisconsin Outdoors</span></section>`];
  out.push(adSlot('home_top') ? `<div class="wrap">${adSlot('home_top')}</div>` : '');
  for (const s of order) { if (s.on === false) continue; const f = SECTION[s.id]; if (f) out.push(f(T)); }
  main.innerHTML = out.join('');
  markSaved(main);
  // Community preview loads after the page shows.
  const box = $('#home-feed');
  if (box) {
    const j = await api('/api/feed?filter=latest');
    const posts = (j.ok && j.posts) || [];
    box.innerHTML = posts.length ? posts.slice(0, 3).map(miniPost).join('') : empty('No posts yet. Be the first to share a catch, a trail report or a photo.', '<a class="btn pri" href="/community/new">Share something</a>');
  }
}
function miniPost(p) {
  const img = (p.media || [])[0];
  return `<a class="card pad" href="/post/${attr(p.id)}" style="display:flex;gap:12px;text-decoration:none;color:inherit">${img ? `<img src="${media(img.id || img)}" alt="" style="width:86px;height:86px;object-fit:cover;border-radius:10px">` : ''}
    <div style="min-width:0"><b>${esc(p.author)}</b> <span class="mute small">${esc(p.county || '')}</span><p class="small" style="margin:4px 0 0;overflow:hidden;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical">${esc(p.body)}</p></div></a>`;
}
function featured() {
  const L = listings(), rot = (S.boot && S.boot.rotation) || [];
  const pick = rot.map((id) => L.find((l) => l.id === id)).filter(Boolean);
  const extra = L.filter((l) => l.page && l.page !== 'none' && !pick.includes(l));
  return [...pick, ...extra].slice(0, 12);
}
const SECTION = {
  quick: () => `<div class="wrap"><nav class="quick" aria-label="Quick links">${[['Maps', '/maps', 'map'], ['Events', '/events', 'events'], ['Directory', '/directory', 'dir'], ['Free tools', '/tools', 'tools'], ['Community', '/community', 'post'], ['Games', '/games', 'games']]
    .map(([t, h, i]) => `<a href="${h}">${ICON[i]}${t}</a>`).join('')}</nav></div>`,
  value: (T) => `<section class="wrap sec"><h2 style="margin-bottom:12px">${esc(T('value', 'One place for Wisconsin outdoors'))}</h2><div class="value">
    <div class="card">${ICON.map}<h3>Find where to go</h3><p class="small">Boat launches, parks, trails, campgrounds and ranges on one map, with directions.</p><a href="/maps">Open the map</a></div>
    <div class="card">${ICON.events}<h3>Know what's happening</h3><p class="small">Tournaments, free events, kids and veterans events, plus official DNR season dates.</p><a href="/events">See events</a></div>
    <div class="card">${ICON.biz}<h3>Support local businesses</h3><p class="small">Bait shops, guides, cabins and supper clubs across all 72 counties.</p><a href="/directory">Browse the directory</a></div>
    <div class="card">${ICON.tools}<h3>Plan it free</h3><p class="small">Trip planner with a printable branded PDF, packing lists, conditions and rules links.</p><a href="/tools">Free tools</a></div></div></section>`,
  botw: (T) => {
    const ads = (S.boot && S.boot.ads) || {}, botm = ads.botm && ads.botm.booking, botw = ads.botw && ads.botw.booking;
    const L = listings(), m = L.find((l) => l.botm) || (botm && L.find((l) => l.id === botm.listing_id));
    const card = (kind, b, l, href) => `<article class="card pad" style="display:flex;gap:14px;align-items:center">${(b && b.image_media_id) || (l && (l.logo_media_id || l.image_media_id)) ? `<img src="${media((b && b.image_media_id) || l.logo_media_id || l.image_media_id)}" alt="" style="width:96px;height:96px;object-fit:cover;border-radius:12px;background:#fff">` : `<span class="bizimg icon" style="width:96px;height:96px">${ICON.award}</span>`}
      <div style="min-width:0"><div class="kicker">${kind}</div><h3>${esc((b && (b.headline || b.business)) || (l && l.name) || '')}</h3><p class="small mute" style="margin:2px 0 6px">${esc((b && b.blurb) || (l && l.tagline) || '')}</p><a class="btn sm pri" href="${attr(href)}">See their page</a></div></article>`;
    const parts = [];
    if (m || botm) parts.push(card(`Business of the Month · ${fmtDate(new Date(), { month: 'long' })}`, botm, m, m ? bizHref(m) : '/business-of-the-month'));
    if (botw) { const l = L.find((x) => x.id === botw.listing_id); parts.push(card('Business of the Week · Sponsored', botw, l, l ? bizHref(l) : (botw.link || '/business-of-the-week'))); }
    if (!parts.length) return '';
    return `<section class="wrap sec"><div class="two">${parts.join('')}</div></section>`;
  },
  featured: (T) => { const f = featured(); return f.length ? `<section class="wrap sec">${head(T('featured', 'Featured Wisconsin outdoor businesses'), 'Paid partners rotate fairly every day.', '<a href="/directory">See all</a>')}<div class="carousel">${f.map((l) => bizCard(l)).join('')}</div></section>` : ''; },
  events: (T) => { const E = upcomingFirst(events()).slice(0, 4); return `<section class="wrap sec">${head(T('events', 'What\'s happening'), '', '<a href="/events">Full calendar</a>')}${E.length ? `<div class="two">${E.map(eventCard).join('')}</div>` : empty('No upcoming events yet.', '<a class="btn" href="/events#add">Add an event</a>')}</section>${adSlot('home_mid') ? `<div class="wrap">${adSlot('home_mid')}</div>` : ''}`; },
  explore: (T) => `<section class="wrap sec">${head(T('explore', 'Explore Wisconsin'), '', '<a href="/explore">All activities</a>')}<div class="tiles">${EXPLORE_TILES.slice(0, 8).map(tile).join('')}</div></section>`,
  photos: (T) => `<section class="wrap sec">${head(T('photos', 'Out on Wisconsin water'), 'Photo: Wisconsin Outdoors')}<div class="carousel">${OWNER_PHOTOS.map(([n, c]) => `<figure class="card" style="margin:0;min-width:240px;overflow:hidden"><img src="/img/owner/owner-${n}.jpg" alt="${attr(c)}" loading="lazy" style="width:100%;height:200px;object-fit:cover;display:block"><figcaption class="small pad" style="padding:8px 12px">${esc(c)}</figcaption></figure>`).join('')}</div></section>`,
  community: (T) => `<section class="wrap sec">${head(T('community', 'From the community'), '', '<a href="/community">Open the feed</a>')}<div id="home-feed" class="stack"><div class="loading">Loading posts…</div></div></section>`,
  tools: (T) => `<section class="wrap sec">${head(T('tools', 'Free trip tools'))}<div class="toolgrid">${[['near-me', 'Near me today', 'pin'], ['this-weekend', 'This weekend', 'events'], ['road-trip', 'Road-trip planner + PDF', 'map'], ['conditions', 'Outdoor conditions', 'sun'], ['packing', 'Packing checklist', 'pack'], ['ask', 'Ask Wisconsin Outdoors', 'msg']]
    .map(([id, t, i]) => `<a class="card tool" href="/tools/${id}"><span class="ic">${ICON[i]}</span><span><b>${t}</b></span></a>`).join('')}</div></section>`,
  games: () => `<section class="wrap sec"><a class="card" href="/games" style="display:block;padding:22px;background:linear-gradient(120deg,#14261c,#1f4a35);color:#fff;text-decoration:none"><div class="gtitle">Fish. Hunt. Play.</div><p style="margin:6px 0 12px">Two free 3D Wisconsin games: backyard dock, Lake Winnebago, Wolf River, ice fishing and safe, non-graphic hunting.</p><span class="btn pri">Play free</span></a></section>`,
  kids: () => `<section class="wrap sec"><div class="card pad" style="display:flex;gap:14px;align-items:center;flex-wrap:wrap"><span class="ic" style="width:48px;height:48px;flex:0 0 48px;display:grid;place-items:center">${ICON.kids}</span><div style="flex:1;min-width:220px"><h3>Kids &amp; Families</h3><p class="small mute" style="margin:2px 0">First-catch certificates, family events and parent-approved achievements, with strong child-safety protections.</p></div><a class="btn" href="/kids">Visit Kids &amp; Families</a></div></section>`,
  supporters: () => {
    const sp = (S.boot && S.boot.sponsors) || [];
    return `<section class="wrap sec">${head('Thank you to our supporters', '', '<a href="/supporters">Hall of Supporters</a>')}<div class="row">${sp.length ? sp.slice(0, 12).map((s) => `<span class="badge">${esc(s.name)}</span>`).join('') : '<span class="mute">Founding Partners and sponsors will be listed here.</span>'}
      </div><div class="row" style="margin-top:12px"><a class="btn" href="/founding-partners">Become a Founding Partner</a><a class="btn ghost" href="/sponsors">Sponsor kids, veterans and events</a></div></section>`;
  },
};

export async function search(main) {
  const q = new URLSearchParams(location.search).get('q') || '';
  setMeta(q ? 'Search: ' + q : 'Search', 'Search places, businesses, events, posts and tools.');
  main.innerHTML = `<div class="wrap sec narrow"><h1>Search</h1><form class="hsearch card" role="search" action="/search" style="margin:12px 0"><label class="sr" for="sq">Search</label><input id="sq" name="q" value="${attr(q)}" placeholder="Places, businesses, events, counties…" autofocus><button class="btn pri">Search</button></form>
    <div id="sres">${q ? '<div class="loading">Searching…</div>' : recent()}</div></div>`;
  if (!q) return;
  const rec = store.get('recent_search', []).filter((x) => x !== q); rec.unshift(q); store.set('recent_search', rec.slice(0, 8));
  const j = await api('/api/search?q=' + encodeURIComponent(q));
  const box = $('#sres');
  if (!j.ok) { box.innerHTML = `<p class="err">${esc(j.error)}</p>`; return; }
  const groups = (j.groups || []).filter((g) => g.items.length);
  box.innerHTML = groups.length ? groups.map((g) => `<section class="sec" style="padding-top:8px"><h2 style="font-size:20px">${esc(g.label)}</h2><div class="stack">${g.items.map((it) => `<a class="card pad" style="display:flex;gap:10px;text-decoration:none;color:inherit" href="${attr(it.url)}"><span aria-hidden="true">${it.icon || ''}</span><span><b>${esc(it.title)}</b>${it.sub ? `<br><span class="mute small">${esc(it.sub)}</span>` : ''}</span></a>`).join('')}</div></section>`).join('')
    : empty(`Nothing found for “${esc(q)}”. Try a town, county, lake or kind of business.`, '<a class="btn" href="/add-business">Add a missing business</a>');
}
function recent() {
  const r = store.get('recent_search', []);
  return r.length ? `<h2 style="font-size:18px">Recent searches</h2><div class="chips">${r.map((q) => `<a class="chip" href="/search?q=${encodeURIComponent(q)}">${esc(q)}</a>`).join('')}</div>` : '<p class="mute">Search every place, business, event, county, post and tool on Wisconsin Outdoors.</p>';
}
