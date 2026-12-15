// Shared pieces used by several pages: business cards, event cards, ad slots, section headers, simple lists.
import { esc, attr, media, fmtDate, fmtTime, directions, ICON, categoryIcon, S, api, toggleSave, share, $$ } from './app.js';

export const listings = () => (S.boot && S.boot.listings) || [];
export const events = () => (S.boot && S.boot.events) || [];
export const places = () => (S.boot && S.boot.places) || [];
export const bySlug = (s) => listings().find((l) => l.slug === s || l.id === s || l.id === 'wo-' + s);
export const bizHref = (l) => '/business/' + (l.slug || l.id);
export const isSample = (l) => /^sample|demo/i.test(l.id || '') || /\bsample\b/i.test(l.source || '');
export const arr = (t) => { if (Array.isArray(t)) return t; try { const v = JSON.parse(t || '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };

export function head(title, sub = '', more = '') {
  return `<div class="row" style="justify-content:space-between;align-items:flex-end;margin-bottom:12px"><div><h2>${esc(title)}</h2>${sub ? `<p class="mute" style="margin:4px 0 0">${sub}</p>` : ''}</div>${more}</div>`;
}
export function crumbs(items) {
  return `<nav class="crumbs" aria-label="Breadcrumb"><a href="/">Home</a>${items.map(([t, h]) => ` › ${h ? `<a href="${attr(h)}">${esc(t)}</a>` : `<span aria-current="page">${esc(t)}</span>`}`).join('')}</nav>`;
}
export function where(l) { const oos = /out[ -]of[ -]state/i.test(l.county || '') || l.out_of_state; return [l.town, oos ? (/out[ -]of[ -]state/i.test(l.category || '') ? '' : 'Ships to Wisconsin') : l.county ? l.county + ' County' : ''].filter(Boolean).join(', '); }

// Free listing: category icon only, name, city, county, Directions, Claim. Starter/Growth: logo or photo, details page.
export function bizCard(l, { compact = false } = {}) {
  const paid = l.page && l.page !== 'none';
  const pic = l.logo_media_id || l.image_media_id;
  const img = paid && pic
    ? `<a class="bizimg ${l.logo_media_id && !l.image_media_id ? 'logo' : ''}" href="${bizHref(l)}" style="background-image:url('${media(l.image_media_id || l.logo_media_id)}'),linear-gradient(140deg,#1f4a35,#14261c)" aria-label="${attr(l.name)}"></a>`
    : `<${paid ? `a href="${bizHref(l)}"` : 'div'} class="bizimg icon" aria-hidden="true">${ICON[categoryIcon(l.category, l.icon)]}</${paid ? 'a' : 'div'}>`;
  const tag = l.botm ? '<span class="badge blaze">Business of the Month</span>' : l.tier === 'growth' ? '<span class="badge">Featured partner</span>' : l.tier === 'starter' ? '<span class="badge">Partner</span>' : '';
  const dir = l.lat != null || l.address ? `<a class="btn sm" href="${attr(directions(l.lat, l.lon, l.address))}" target="_blank" rel="noopener">${ICON.pin} Directions</a>` : '';
  const owned = S.me && S.me.listing_id === l.id;
  return `<article class="card biz">${compact ? '' : img}
    <div>${tag}${isSample(l) ? ' <span class="tag">Sample</span>' : ''}<h3>${paid ? `<a href="${bizHref(l)}">${esc(l.name)}</a>` : esc(l.name)}</h3>
    <div class="mute small">${esc(l.category || 'Outdoor business')}${where(l) ? ' · ' + esc(where(l)) : ''}</div>
    ${paid && l.tagline ? `<p class="small" style="margin:6px 0 0">${esc(l.tagline)}</p>` : ''}</div>
    <div class="bizacts">${dir}${paid ? `<a class="btn sm pri" href="${bizHref(l)}">${l.page === 'site' ? 'Visit page' : 'Details'}</a>` : ''}
    ${owned ? `<a class="btn sm" href="/account/listing">Manage</a>` : !l.claimed && !paid ? `<a class="btn sm ghost" href="/claim?id=${attr(l.id)}">Claim</a>` : ''}
    <button class="btn sm ghost" data-save="listing:${attr(l.id)}" data-label="${attr(l.name)}" aria-label="Save ${attr(l.name)}">${ICON.save}</button></div></article>`;
}

const todayYmd = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' });
// A season or multi-day event that already started and is still open: shown as "Open now, to <end>", never as an old start date.
export const ongoing = (e) => String(e.starts || '').slice(0, 10) < todayYmd() && e.ends && String(e.ends).slice(0, 10) >= todayYmd();
// Upcoming dated events first, then seasons that are open now.
export const upcomingFirst = (E) => [...E.filter((e) => !ongoing(e)), ...E.filter(ongoing)];
export function eventCard(e) {
  const d = new Date(e.starts);
  const dnr = /DNR/i.test(e.organizer || '');
  return `<article class="card pad" style="display:flex;gap:12px">
    ${ongoing(e) ? `<div style="text-align:center;min-width:54px"><div class="kicker">Open</div><div style="font:800 22px/1 'Barlow Condensed',sans-serif">NOW</div><div class="small mute" style="font-size:11px;margin-top:2px">to ${esc(fmtDate(e.ends, { month: 'short', day: 'numeric' }))}</div></div>` : `<div style="text-align:center;min-width:54px"><div class="kicker">${esc(fmtDate(e.starts, { month: 'short' }))}</div><div style="font:800 28px/1 'Barlow Condensed',sans-serif">${esc(fmtDate(e.starts, { day: 'numeric' }))}</div></div>`}
    <div style="min-width:0"><h3 style="font-size:19px"><a href="/events/${encodeURIComponent(e.id)}">${esc(e.title)}</a></h3>
    <div class="mute small">${/T00:00/.test(e.starts || '') ? '' : esc(fmtTime(e.starts)) + ' · '}${esc(e.venue || e.town || 'Wisconsin')}${e.county ? ' · ' + esc(e.county) + ' County' : ''}</div>
    <div class="row" style="margin-top:6px">${e.admission === 'free' ? '<span class="badge">Free</span>' : ''}${dnr ? '<span class="tag">DNR season</span>' : ''}${e.category ? `<span class="tag">${esc(e.category)}</span>` : ''}</div></div></article>`;
}

// Ad slots: shows one live ad for the slot (fair weighted rotation), always labeled.
export function adSlot(slot) {
  const list = (S.boot && S.boot.adSlots && S.boot.adSlots[slot]) || [];
  if (!list.length) return '';
  const total = list.reduce((s, a) => s + (a.weight || 1), 0); let r = Math.random() * total, a = list[0];
  for (const x of list) { r -= x.weight || 1; if (r <= 0) { a = x; break; } }
  setTimeout(() => api('/api/ads/' + a.id + '/view', { method: 'POST', body: {} }), 800);
  const label = a.kind === 'house' ? 'From Wisconsin Outdoors' : 'Sponsored';
  return `<aside class="card pad ad" aria-label="${label}" style="display:flex;gap:12px;align-items:center;margin:16px 0">
    ${a.image_media_id ? `<img src="${media(a.image_media_id)}" alt="" style="width:84px;height:84px;object-fit:cover;border-radius:10px">` : ''}
    <div style="min-width:0;flex:1"><div class="kicker">${label}</div><b>${esc(a.title)}</b>${a.body ? `<div class="small">${esc(a.body)}</div>` : ''}</div>
    ${a.link ? `<a class="btn sm pri" href="${attr(a.link)}" data-ad="${attr(a.id)}" ${/^https?:/.test(a.link) ? 'target="_blank" rel="noopener sponsored"' : ''}>Learn more</a>` : ''}</aside>`;
}

// Shared click handling for save/share/ad buttons inside any page.
document.addEventListener('click', async (e) => {
  const s = e.target.closest('[data-save]');
  if (s) { e.preventDefault(); const [t, id] = s.dataset.save.split(':'); const on = await toggleSave(t, id, s.dataset.label || ''); if (on != null) s.setAttribute('aria-pressed', String(!!on)); return; }
  const sh = e.target.closest('[data-share]');
  if (sh) { e.preventDefault(); share(sh.dataset.share, sh.dataset.title || document.title); return; }
  const ad = e.target.closest('[data-ad]');
  if (ad) api('/api/ads/' + ad.dataset.ad + '/click', { method: 'POST', body: {} });
});

export function empty(text, action = '') { return `<div class="empty card pad"><p>${text}</p>${action}</div>`; }
export function pager(items, n, render, moreLabel = 'Show more') {
  let shown = n;
  const id = 'pg' + Math.random().toString(36).slice(2, 8);
  setTimeout(() => { const b = document.getElementById(id); if (b) b.onclick = () => { shown += n; b.previousElementSibling.innerHTML = items.slice(0, shown).map(render).join(''); if (shown >= items.length) b.remove(); }; });
  return `<div class="dir">${items.slice(0, n).map(render).join('')}</div>${items.length > n ? `<p style="text-align:center"><button class="btn" id="${id}">${moreLabel} (${items.length - n} more)</button></p>` : ''}`;
}
export function weatherIcon(short = '') { const s = short.toLowerCase(); return /snow/.test(s) ? '❄️' : /rain|shower/.test(s) ? '🌧️' : /storm|thunder/.test(s) ? '⛈️' : /cloud/.test(s) ? '☁️' : /fog/.test(s) ? '🌫️' : '☀️'; }
export function markSaved(root = document) {
  // Marks items already saved on this device.
  for (const b of $$('[data-save]', root)) { const k = b.dataset.save; try { const set = JSON.parse(localStorage.getItem('wo28_saved_local') || '[]'); if (set.includes(k)) b.setAttribute('aria-pressed', 'true'); } catch {} }
}
