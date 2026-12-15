// Wisconsin Outdoors V28 — app shell, router, shared helpers.
// Pages are rendered on the server first (real URLs, metadata for Google and share previews); this script then takes over navigation.
import { ICON, categoryIcon } from './icons.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const attr = esc;
export const money = (c) => (c == null ? '' : '$' + (c % 100 ? (c / 100).toFixed(2) : String(c / 100)));
export const fmtDate = (d, o = { month: 'short', day: 'numeric', year: 'numeric' }) => { try { return new Date(d).toLocaleDateString('en-US', { timeZone: 'America/Chicago', ...o }); } catch { return ''; } };
export const fmtTime = (d) => { try { return new Date(d).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
export const ago = (d) => { const s = (Date.now() - new Date(d)) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min'; if (s < 86400) return Math.floor(s / 3600) + ' h'; if (s < 604800) return Math.floor(s / 86400) + ' d'; return fmtDate(d, { month: 'short', day: 'numeric' }); };
export const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70);
export { ICON, categoryIcon };
export const store = {
  get(k, d) { try { const v = localStorage.getItem('wo28_' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('wo28_' + k, JSON.stringify(v)); } catch {} },
};
export const media = (id, w) => (!id ? '' : String(id).startsWith('/img/') ? id : '/media/' + encodeURIComponent(id) + (w ? '?w=' + w : ''));
export const COUNTIES = ['Adams', 'Ashland', 'Barron', 'Bayfield', 'Brown', 'Buffalo', 'Burnett', 'Calumet', 'Chippewa', 'Clark', 'Columbia', 'Crawford', 'Dane', 'Dodge', 'Door', 'Douglas', 'Dunn', 'Eau Claire', 'Florence', 'Fond du Lac', 'Forest', 'Grant', 'Green', 'Green Lake', 'Iowa', 'Iron', 'Jackson', 'Jefferson', 'Juneau', 'Kenosha', 'Kewaunee', 'La Crosse', 'Lafayette', 'Langlade', 'Lincoln', 'Manitowoc', 'Marathon', 'Marinette', 'Marquette', 'Menominee', 'Milwaukee', 'Monroe', 'Oconto', 'Oneida', 'Outagamie', 'Ozaukee', 'Pepin', 'Pierce', 'Polk', 'Portage', 'Price', 'Racine', 'Richland', 'Rock', 'Rusk', 'St. Croix', 'Sauk', 'Sawyer', 'Shawano', 'Sheboygan', 'Taylor', 'Trempealeau', 'Vernon', 'Vilas', 'Walworth', 'Washburn', 'Washington', 'Waukesha', 'Waupaca', 'Waushara', 'Winnebago', 'Wood'];
export const countyOptions = (sel = '', blank = 'Any county') => `<option value="">${esc(blank)}</option>` + COUNTIES.map((c) => `<option ${c === sel ? 'selected' : ''}>${c}</option>`).join('');

// ---------- API ----------
export async function api(path, opts = {}) {
  const o = { method: opts.method || 'GET', headers: { accept: 'application/json' }, credentials: 'same-origin' };
  if (opts.body !== undefined) {
    if (opts.raw) { o.body = opts.body; if (opts.type) o.headers['content-type'] = opts.type; }
    else { o.body = JSON.stringify(opts.body); o.headers['content-type'] = 'application/json'; }
  }
  if (opts.turnstile) o.headers['x-turnstile'] = opts.turnstile;
  let r;
  try { r = await fetch(path, o); } catch { return { ok: false, offline: !navigator.onLine, error: navigator.onLine ? 'Could not reach Wisconsin Outdoors. Please try again.' : 'You are offline. Your work is saved here; try again when you have signal.' }; }
  let j = null; try { j = await r.json(); } catch {}
  if (!j) j = { ok: r.ok, error: r.ok ? '' : 'Something went wrong (' + r.status + '). Please try again.' };
  j._status = r.status;
  return j;
}

// ---------- session + boot data ----------
export const S = { me: null, boot: null, counts: null, cms: {} };
// No broken pictures, ever: a picture that fails to load is removed from galleries/strips, or swapped for the logo elsewhere.
document.addEventListener('error', (e) => {
  const im = e.target; if (!im || im.tagName !== 'IMG' || im.dataset.failed) return; im.dataset.failed = '1';
  const fig = im.closest('figure, .gal, .gallery, .carousel > *');
  if (fig) fig.remove(); else { im.src = '/img/logo.png'; im.style.objectFit = 'contain'; im.style.background = '#1f4a35'; }
}, true);
// 10% commitment (Melissa, Dec 15 2026). Wisconsin Outdoors is a business, not a charity: no tax promises.
export const FUND_TEXT = '10% of every paid plan, Supporter membership and sponsorship goes to the Outdoor Access Fund: First Cast rods and tackle boxes for kids, youth fishing and hunting outings, and veteran outings. This is Wisconsin Outdoors\' own commitment (we are a business, not a charity), and the totals will be posted here.';
export const fundCard = () => `<div class="card pad" style="border:2px solid var(--blaze);margin:14px 0"><b>Outdoor Access Fund</b><p class="small" style="margin:4px 0 0">${esc(FUND_TEXT)}</p></div>`;
export function supporterSheet() {
  const s = sheet(`<h2>Become a Wisconsin Outdoors Supporter</h2><p>$5 a month or $50 a year. Payment is by invoice (no card numbers stored here), and no invoices go out before January 1, 2027.</p>
   <form id="supf" class="stack"><label class="f">Your name<input class="field" name="name" required maxlength="80"></label><label class="f">Email<input class="field" type="email" name="email" required></label>
   <label class="f">Billing<select class="field" name="billing"><option value="yearly">$50 a year</option><option value="monthly">$5 a month</option></select></label>
   <label class="check"><input type="checkbox" name="show_name"> Yes, list my first name on the Hall of Supporters.</label>
   <label class="check"><input type="checkbox" name="agree" required> I understand this is a membership with a business, not a tax-deductible donation.</label>
   <button class="btn pri">Send my request</button><p class="err" id="supe" role="alert"></p></form>`, { label: 'Supporter membership' });
  $('#supf', s).onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); const r = await api('/api/submit', { method: 'POST', body: { kind: 'supporter', fields: { ...f, show_name: String(!!f.show_name), agree: String(!!f.agree) } } }); if (r.ok) { closeSheet(); toast('Thank you! We\'ll email you to confirm.'); } else $('#supe', s).textContent = r.error; };
}
export const SUPPORTER_PERKS = ['Supporter badge on your profile', 'Your first name on the Hall of Supporters (if you want)', 'Entry into Supporter-only gear giveaways', 'First word on BuckFever, First Cast days and new features', 'You help put rods in kids\' hands and get veterans outdoors'];
let bootP = null;
export function boot(force) {
  if (!bootP || force) bootP = api('/api/bootstrap?v28=1').then((j) => { if (j && j.ok) { S.boot = j; S.cms = j.cms || {}; } return S.boot; });
  return bootP;
}
let meP = null;
export function me(force) {
  if (!meP || force) meP = api('/api/me').then((j) => { S.me = j && j.ok && j.account ? j.account : null; paintAccount(); return S.me; });
  return meP;
}
export const loggedIn = () => !!S.me;
export function needLogin(why = 'Please log in first.') {
  if (S.me) return false;
  sheet(`<h2>Log in</h2><p>${esc(why)}</p><div class="row"><a class="btn pri" href="/login?next=${encodeURIComponent(location.pathname + location.search)}">Log in</a><a class="btn" href="/join">Join free</a></div>`);
  return true;
}

// ---------- UI helpers ----------
export function toast(t, ms = 2800) {
  let e = $('#toast'); if (!e) { e = document.createElement('div'); e.id = 'toast'; e.className = 'toast'; e.setAttribute('role', 'status'); document.body.appendChild(e); }
  e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { e.hidden = true; }, ms);
}
let lastFocus = null;
export function sheet(html, { label = 'Dialog', onClose } = {}) {
  closeSheet();
  lastFocus = document.activeElement;
  const o = document.createElement('div'); o.className = 'overlay'; o.id = 'ovl';
  o.innerHTML = `<div class="sheet" role="dialog" aria-modal="true" aria-label="${attr(label)}"><button class="btn sm ghost x" data-close aria-label="Close">${ICON.close}</button>${html}</div>`;
  o.addEventListener('click', (e) => { if (e.target === o || e.target.closest('[data-close]')) { closeSheet(); onClose && onClose(); } });
  document.body.appendChild(o);
  const f = o.querySelector('input,select,textarea,button:not([data-close]),a[href]'); (f || o.querySelector('.sheet')).focus?.();
  return o.querySelector('.sheet');
}
export function closeSheet() { const o = $('#ovl'); if (o) { o.remove(); if (lastFocus && lastFocus.focus) lastFocus.focus(); } }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('#ovl')) closeSheet(); });
export function formData(form) { const o = {}; for (const el of form.elements) { if (!el.name) continue; if (el.type === 'checkbox') o[el.name] = el.checked; else if (el.type === 'radio') { if (el.checked) o[el.name] = el.value; } else o[el.name] = el.value.trim(); } return o; }
export function setMeta(title, desc) {
  document.title = title ? title + ' | Wisconsin Outdoors' : 'Wisconsin Outdoors: everything outdoors in Wisconsin';
  const m = $('meta[name=description]'); if (m && desc) m.setAttribute('content', desc);
  const c = $('link[rel=canonical]'); if (c) c.setAttribute('href', location.origin + location.pathname);
}
export async function share(url, title) {
  const full = new URL(url, location.origin).href;
  try { if (navigator.share) { await navigator.share({ title, url: full }); return; } } catch { return; }
  try { await navigator.clipboard.writeText(full); toast('Link copied'); } catch { sheet(`<h3>Share this link</h3><input class="field" value="${attr(full)}" readonly onfocus="this.select()">`); }
}
export function directions(lat, lon, addr) {
  if (lat != null && lon != null) return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lon}`;
  return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(addr || '');
}
export const saved = new Set(store.get('saved_local', []));
export async function toggleSave(type, id, label) {
  if (S.me) {
    const j = await api('/api/save', { method: 'POST', body: { object_type: type, object_id: id, label } });
    if (!j.ok) { toast(j.error || 'Could not save'); return null; }
    toast(j.saved ? 'Saved to My saved items' : 'Removed from saved'); return j.saved;
  }
  const k = type + ':' + id; saved.has(k) ? saved.delete(k) : saved.add(k); store.set('saved_local', [...saved]);
  toast(saved.has(k) ? 'Saved on this device. Log in to keep it on every device.' : 'Removed from saved'); return saved.has(k);
}

// ---------- navigation (owner can reorder/rename from Admin → Navigation; these are the approved defaults) ----------
export const NAV_DEFAULT = {
  top: [['Home', '/'], ['Community', '/community'], ['Explore', '/explore'], ['Events', '/events'], ['Directory', '/directory'], ['Free Tools', '/tools'], ['Games', '/games'], ['Business of the Month', '/business-of-the-month'], ['More', '/more']],
  ribbon: [['Founding Partners', '/founding-partners'], ['Add a Business', '/add-business'], ['Claim Existing Listing', '/claim'], ['Advertise', '/advertise'], ['Sponsors', '/sponsors']],
  bottom: [['Home', '/', 'home'], ['Explore', '/maps', 'map'], ['Post', '/community/new', 'post'], ['Events', '/events', 'events'], ['More', '/more', 'more']],
};
export function nav() { const n = (S.cms && S.cms.nav) || {}; return { top: n.top || NAV_DEFAULT.top, ribbon: n.ribbon || NAV_DEFAULT.ribbon, bottom: n.bottom || NAV_DEFAULT.bottom }; }

function paintShell() {
  const N = nav(), here = location.pathname;
  const cur = (href) => (href === '/' ? here === '/' : here === href || here.startsWith(href + '/')) ? 'aria-current="page"' : '';
  const s = (S.boot && S.boot.site) || {};
  const notice = S.cms.notice || { short: 'Wisconsin Outdoors is growing. Thanks for helping us test the new site!', details: '' };
  const hideNotice = store.get('notice_closed', 0) > Date.now();
  $('#shell-top').innerHTML = `
  <a class="skip" href="#main">Skip to content</a>
  <div class="notice" ${hideNotice ? 'hidden' : ''} id="notice"><div class="wrap"><span class="grow"><b>${esc(notice.short)}</b></span>
    <button type="button" aria-expanded="false" aria-controls="notice-more" id="notice-btn">See details</button>
    <button type="button" class="x" aria-label="Close this notice" id="notice-x">×</button></div>
    <div class="wrap more" id="notice-more" hidden>${noticeDetails(notice)}</div></div>
  <header class="top"><div class="wrap bar">
    <a class="brand" href="/" aria-label="Wisconsin Outdoors home"><img src="/img/logo-white.png" alt="Wisconsin Outdoors" width="63" height="40"></a>
    <nav class="nav" aria-label="Main">${N.top.map(([t, h]) => `<a href="${attr(h)}" ${cur(h)}>${esc(t)}</a>`).join('')}</nav>
    <form class="srch" role="search" action="/search"><span aria-hidden="true">${ICON.search}</span><label class="sr" for="q1">Search Wisconsin Outdoors</label><input id="q1" name="q" placeholder="Search Wisconsin" autocomplete="off"></form>
    <span style="flex:1" class="phone-only"></span>
    <a class="icbtn phone-only" href="/search" aria-label="Search">${ICON.search}</a>
    <span id="acct-icons"></span>
  </div>
  <nav class="mtop" aria-label="Main (phone)">${N.top.map(([t, h]) => `<a href="${attr(h)}" ${cur(h)}>${esc(t)}</a>`).join('')}</nav>
  <div class="ribbon"><div class="wrap desk">${N.ribbon.map(([t, h]) => `<a href="${attr(h)}">${esc(t)}</a>`).join('')}</div></div></header>`;
  $('#shell-bottom').innerHTML = `<nav class="bottom" aria-label="App">${N.bottom.map(([t, h, i]) => `<a href="${attr(h)}" class="${i === 'post' ? 'post' : ''}" ${cur(h)}>${i === 'post' ? `<span>${ICON.post}</span>` : ICON[i] || ''}${esc(t)}</a>`).join('')}</nav>`;
  $('#notice-btn').onclick = (e) => { const m = $('#notice-more'); m.hidden = !m.hidden; e.target.setAttribute('aria-expanded', String(!m.hidden)); e.target.textContent = m.hidden ? 'See details' : 'Hide details'; };
  $('#notice-x').onclick = () => { $('#notice').hidden = true; store.set('notice_closed', Date.now() + 14 * 86400e3); };
  paintFooter(s);
  paintAccount();
}
function noticeDetails(n) {
  const d = n.detailsList || [
    'December is a testing month. No subscription invoices are issued before January 1, 2027. Paid requests are reviewed and reserved, and nothing is charged automatically without your agreement.',
    'Found something that doesn\'t work? Tell us on the <a href="/feedback">Feedback page</a>. Every report is read.',
  ];
  const venmo = n.venmo ? `<p class="small">Want to chip in? Totally optional: Venmo <b>${esc(n.venmo)}</b>. More ways to help are on the <a href="/sponsors">Sponsors page</a>.</p>` : '';
  return d.map((x) => `<p>${x}</p>`).join('') + venmo;
}
function paintFooter() {
  const f = $('#shell-foot'); if (!f) return;
  f.innerHTML = `<footer class="site"><div class="wrap cols">
   <div><img src="/img/logo-white.png" alt="Wisconsin Outdoors" width="95" height="60"><p class="small">Fish. Hunt. Play. A Wisconsin outdoor community since 2017. Everyone's invited.</p>
     <p class="small"><a href="https://www.facebook.com/share/1GqgDcwiEM/" rel="noopener" target="_blank">Wisconsin Outdoors on Facebook</a> · <a href="https://www.facebook.com/share/g/1CFf2qywBZ/" rel="noopener" target="_blank">Facebook group</a></p></div>
   <div><h4>Explore</h4><ul><li><a href="/maps">Maps</a></li><li><a href="/events">Events</a></li><li><a href="/directory">Directory</a></li><li><a href="/tools">Free tools</a></li><li><a href="/dnr-licensing">DNR &amp; licensing</a></li><li><a href="/games">Fish. Hunt. Play.</a></li></ul></div>
   <div><h4>Community</h4><ul><li><a href="/community">Community</a></li><li><a href="/forums">Forums</a></li><li><a href="/kids">Kids &amp; Families</a></li><li><a href="/veterans">Veterans</a></li><li><a href="/buckfever">BuckFever</a></li><li><a href="/volunteer">Volunteer</a></li><li><a href="/live">Live Hub</a></li></ul></div>
   <div><h4>Businesses</h4><ul><li><a href="/pricing">Plans &amp; pricing</a></li><li><a href="/add-business">Add a business</a></li><li><a href="/claim">Claim a listing</a></li><li><a href="/advertise">Advertise</a></li><li><a href="/sponsors">Sponsors</a></li><li><a href="/shop">Shop</a></li>${S.boot && S.boot.flags && S.boot.flags.poppn ? '<li><a href="/poppn-productions">Need a website?</a></li>' : ''}</ul></div>
   <div><h4>About</h4><ul><li><a href="/about">About</a></li><li><a href="/feedback">Feedback / contact</a></li><li><a href="/legal/terms">Terms</a></li><li><a href="/legal/privacy">Privacy</a></li><li><a href="/legal/guidelines">Community guidelines</a></li><li><a href="/legal">All policies</a></li></ul></div>
  </div><div class="wrap tiny" style="padding-bottom:20px;opacity:.85">© ${new Date().getFullYear()} Wisconsin Outdoors. Photos: Wisconsin Outdoors unless credited. Map data © OpenStreetMap contributors.</div></footer>`;
}
export function paintAccount() {
  const el = $('#acct-icons'); if (!el) return;
  const c = S.counts || {};
  el.innerHTML = S.me
    ? `<a class="icbtn" href="/messages" aria-label="Messages${c.messages ? ', ' + c.messages + ' new' : ''}">${ICON.msg}${c.messages ? `<span class="dot">${c.messages}</span>` : ''}</a><a class="icbtn" href="/notifications" aria-label="Notifications${c.notifications ? ', ' + c.notifications + ' new' : ''}">${ICON.bell}${c.notifications ? `<span class="dot">${c.notifications}</span>` : ''}</a><a class="icbtn" href="/account" aria-label="My account">${ICON.user}</a>`
    : `<a class="btn sm pri" href="/login" style="min-height:38px">Log in</a>`;
}

// ---------- router ----------
const ROUTES = [
  [/^\/$/, 'home', 'home'], [/^\/search$/, 'home', 'search'], [/^\/explore$/, 'tools', 'explore'], [/^\/explore\/([a-z0-9-]+)$/, 'tools', 'exploreTile'],
  [/^\/maps$/, 'tools', 'maps'], [/^\/events$/, 'tools', 'events'], [/^\/events\/([^/]+)$/, 'tools', 'event'], [/^\/county\/([a-z0-9-]+)$/, 'tools', 'county'],
  [/^\/tools$/, 'tools', 'tools'], [/^\/tools\/([a-z0-9-]+)$/, 'tools', 'tool'], [/^\/trip\/([a-z0-9-]+)$/, 'tools', 'sharedTrip'], [/^\/dnr-licensing$/, 'tools', 'dnr'],
  [/^\/directory$/, 'biz', 'directory'], [/^\/business\/([a-z0-9-]+)$/, 'biz', 'listing'], [/^\/add-business$/, 'biz', 'add'], [/^\/claim$/, 'biz', 'claim'],
  [/^\/pricing$/, 'biz', 'pricing'], [/^\/founding-partners$/, 'biz', 'founding'], [/^\/supporters$/, 'biz', 'supporters'], [/^\/business-of-the-month$/, 'biz', 'botm'], [/^\/business-of-the-week$/, 'biz', 'botw'],
  [/^\/advertise$/, 'biz', 'advertise'], [/^\/sponsors$/, 'biz', 'sponsors'], [/^\/shop$/, 'biz', 'shop'], [/^\/shop\/list$/, 'biz', 'shopList'], [/^\/creators$/, 'biz', 'creators'], [/^\/samples(?:\/([a-z-]+))?$/, 'biz', 'samples'],
  [/^\/designer$/, 'biz', 'designer'], [/^\/poppn-productions$/, 'biz', 'poppn'], [/^\/facebook-post$/, 'biz', 'fbpost'],
  [/^\/community$/, 'social', 'community'], [/^\/community\/new$/, 'social', 'compose'], [/^\/post\/(po-[a-z0-9]+)$/, 'social', 'post'], [/^\/u\/([a-z0-9_-]+)$/, 'social', 'profile'],
  [/^\/messages$/, 'social', 'messages'], [/^\/messages\/(cv-[a-z0-9]+)$/, 'social', 'conversation'], [/^\/notifications$/, 'social', 'notifications'],
  [/^\/forums$/, 'social', 'forums'], [/^\/forums\/topic\/([a-z0-9-]+)$/, 'social', 'topic'], [/^\/forums\/([a-z0-9-]+)$/, 'social', 'board'],
  [/^\/kids$/, 'social', 'kids'], [/^\/veterans$/, 'social', 'veterans'], [/^\/volunteer$/, 'social', 'volunteer'], [/^\/buckfever$/, 'social', 'buckfever'], [/^\/scoring$/, 'social', 'scoring'],
  [/^\/live$/, 'social', 'live'], [/^\/live\/([a-z0-9-]+)$/, 'social', 'channel'], [/^\/badges(?:\/([a-z-]+))?$/, 'social', 'badges'],
  [/^\/games$/, 'games', 'hub'], [/^\/games\/(fish|hunt)$/, 'games', 'play'],
  [/^\/login$/, 'account', 'login'], [/^\/join$/, 'account', 'join'], [/^\/reset$/, 'account', 'reset'], [/^\/forgot$/, 'account', 'forgot'], [/^\/verify$/, 'account', 'verify'],
  [/^\/account$/, 'account', 'dashboard'], [/^\/account\/([a-z-]+)$/, 'account', 'section'], [/^\/guardian$/, 'account', 'guardian'],
  [/^\/more$/, 'pages', 'more'], [/^\/about$/, 'pages', 'about'], [/^\/feedback$/, 'pages', 'feedback'], [/^\/legal(?:\/([a-z-]+))?$/, 'pages', 'legal'], [/^\/offline$/, 'pages', 'offline'], [/^\/p\/([a-z0-9-]+)$/, 'pages', 'page'],
];
const MODS = { home: () => import('./v-home.js'), tools: () => import('./v-tools.js'), biz: () => import('./v-biz.js'), social: () => import('./v-social.js'), games: () => import('./v-games.js'), account: () => import('./v-account.js'), pages: () => import('./v-pages.js') };
let navSeq = 0;
export async function go(path, { replace = false, scroll = true } = {}) {
  const u = new URL(path, location.origin);
  if (u.origin !== location.origin) { location.href = u.href; return; }
  if (replace) history.replaceState({}, '', u.pathname + u.search + u.hash); else history.pushState({}, '', u.pathname + u.search + u.hash);
  await render(scroll);
}
export async function render(scroll = true) {
  const seq = ++navSeq;
  closeSheet();
  const p = location.pathname.replace(/\/+$/, '') || '/';
  let hit = null, m = null;
  for (const r of ROUTES) { m = p.match(r[0]); if (m) { hit = r; break; } }
  paintShell();
  const main = $('#main');
  if (!hit) { main.innerHTML = notFound(); setMeta('Page not found'); return; }
  const ssr = main.dataset.ssr === p; main.dataset.ssr = '';
  if (!ssr) main.innerHTML = '<div class="loading" role="status">Loading…</div>';
  try {
    const mod = await MODS[hit[1]]();
    if (seq !== navSeq) return;
    await boot();
    if (seq !== navSeq) return;
    const fn = mod[hit[2]];
    if (!fn) throw new Error('missing view ' + hit[2]);
    await fn(main, ...m.slice(1).map((x) => (x == null ? x : decodeURIComponent(x))));
  } catch (e) {
    console.error(e);
    if (seq === navSeq) main.innerHTML = `<div class="wrap sec"><h1>Something went wrong</h1><p>This page could not load. ${navigator.onLine ? 'Please try again.' : 'You appear to be offline.'}</p><p><a class="btn pri" href="${attr(location.pathname)}">Try again</a></p></div>`;
  }
  if (scroll && !location.hash) window.scrollTo(0, 0);
  if (location.hash) { const t = document.getElementById(location.hash.slice(1)); if (t) t.scrollIntoView(); }
  main.focus({ preventScroll: true });
}
export function notFound() {
  return `<div class="wrap sec narrow"><h1>That page isn't here</h1><p>It may have moved. Try one of these:</p><div class="row"><a class="btn pri" href="/">Home</a><a class="btn" href="/directory">Directory</a><a class="btn" href="/maps">Maps</a><a class="btn" href="/search">Search</a></div></div>`;
}

// Old "#hash" links from earlier versions keep working (bookmarks and shared links).
function legacyHash() {
  const h = location.hash.replace(/^#\/?/, '');
  if (!h || location.pathname !== '/') return false;
  let m;
  const map = { home: '/', directory: '/directory', maps: '/maps', map: '/maps', events: '/events', community: '/community', forums: '/forums', tools: '/tools', 'plan-an-adventure': '/tools', pricing: '/pricing', plans: '/pricing',
    founding: '/founding-partners', 'founding-partners': '/founding-partners', botm: '/business-of-the-month', advertise: '/advertise', sponsors: '/sponsors', sponsor: '/sponsors', kids: '/kids', veterans: '/veterans',
    volunteer: '/volunteer', buckfever: '/buckfever', about: '/about', feedback: '/feedback', more: '/more', dnr: '/dnr-licensing', shop: '/shop', creators: '/creators', games: '/games', join: '/join', signup: '/join', login: '/login',
    terms: '/legal/terms', privacy: '/legal/privacy', guidelines: '/legal/guidelines', 'listing-rules': '/legal/listing-rules', 'refund-policy': '/legal/refunds', poppn: '/poppn-productions', fbpost: '/facebook-post', supporters: '/supporters', samples: '/samples', looks: '/designer', claim: '/claim', add: '/add-business' };
  let to = map[h];
  if (!to && (m = h.match(/^biz-(?:wo-)?([a-z0-9-]+)$/))) to = '/business/' + m[1];
  if (!to && (m = h.match(/^post\/(po-[a-z0-9]+)$/))) to = '/post/' + m[1];
  if (!to) return false;
  history.replaceState({}, '', to); return true;
}

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (a.target === '_blank' || a.hasAttribute('download') || a.dataset.native != null) return;
  const u = new URL(a.href, location.origin);
  if (u.origin !== location.origin || /^\/(api|media|admin|vendor|games\/assets)\//.test(u.pathname) || /\.(pdf|ics|xml|txt|png|jpg|html|json)$/i.test(u.pathname)) return;
  if (u.pathname === location.pathname && u.hash && u.search === location.search) return;
  e.preventDefault(); go(u.pathname + u.search + u.hash);
});
document.addEventListener('submit', (e) => {
  const f = e.target;
  if (f.matches('form[role=search]')) { e.preventDefault(); const q = new FormData(f).get('q'); go('/search?q=' + encodeURIComponent(q || '')); }
});
window.addEventListener('popstate', () => render(false));

// PWA: service worker + "update available" prompt.
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('/sw.js').then((reg) => {
    reg.addEventListener('updatefound', () => {
      const w = reg.installing; if (!w) return;
      w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) {
        const b = document.createElement('div'); b.className = 'toast'; b.innerHTML = 'A new version of Wisconsin Outdoors is ready. <button class="btn sm" id="sw-up">Update</button>';
        document.body.appendChild(b); $('#sw-up').onclick = () => { w.postMessage('skip'); location.reload(); };
      } });
    });
  }).catch(() => {});
}

// Start.
(async function start() {
  legacyHash();
  me().then(async () => { if (S.me) { const c = await api('/api/me/counts'); if (c && c.ok) { S.counts = c; paintAccount(); } } });
  await boot();
  render(false);
})();
