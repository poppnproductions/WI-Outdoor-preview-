// Directory, business pages (Free panel / Starter page / Growth micro-site), add & claim, plans & pricing, Founding Partners,
// supporters, Business of the Month/Week, advertising, sponsors, Shop, creators, samples, designer, Popp'N, Facebook post requests.
import { $, $$, esc, attr, S, api, ICON, setMeta, fmtDate, money, store, toast, sheet, closeSheet, needLogin, formData, directions, countyOptions, media, slugify, go, categoryIcon, share, fundCard, supporterSheet, SUPPORTER_PERKS } from './app.js';
import { listings, bySlug, bizCard, bizHref, adSlot, head, crumbs, empty, where, pager, arr, markSaved, isSample } from './ui.js';

const CATS = ['Bait & tackle', 'Boats & marinas', 'Camping & RV', 'Cabins & lodging', 'Fishing guides & charters', 'Hunting & archery', 'Outdoor gear', 'Restaurants & supper clubs', 'Kayak & canoe', 'ATV & snowmobile', 'Taxidermy', 'Ranges', 'Creators & podcasts', 'Nonprofits & clubs', 'Other'];
const plans = () => (S.boot && S.boot.plans) || {};

// ---------- directory ----------
export async function directory(main) {
  setMeta('Business directory', 'Wisconsin outdoor businesses by county and category.');
  const q = new URLSearchParams(location.search);
  const L = listings();
  const cats = [...new Set(L.map((l) => l.category).filter(Boolean))].sort();
  main.innerHTML = `<div class="wrap sec">${crumbs([['Directory']])}<div class="row" style="justify-content:space-between"><h1>Business directory</h1><div class="row"><a class="btn pri" href="/add-business">Add a business</a><a class="btn" href="/claim">Claim a listing</a></div></div>
   <p class="mute">Free to list. Partners with paid plans have full pages.</p>
   <form class="filters card pad" id="df" role="search"><label class="sr" for="dq">Search</label><input id="dq" class="field" name="q" placeholder="Name or town" value="${attr(q.get('q') || '')}">
    <label class="sr" for="dc">County</label><select id="dc" class="field" name="county">${countyOptions(q.get('county') || '', 'All counties')}<option ${q.get('county') === 'Out of state' ? 'selected' : ''}>Out of state</option></select>
    <label class="sr" for="dt">Category</label><select id="dt" class="field" name="cat"><option value="">All categories</option>${cats.map((c) => `<option ${c === q.get('cat') ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select>
    <label class="check"><input type="checkbox" id="dp" ${q.get('partners') ? 'checked' : ''}> Partners only</label></form>
   ${adSlot('directory')}<p class="mute small" id="dn"></p><div id="dl"></div></div>`;
  const paint = () => {
    const f = ($('#dq').value || '').toLowerCase(), c = $('#dc').value, t = $('#dt').value, p = $('#dp').checked;
    const R = L.filter((l) => (!f || (l.name + ' ' + (l.town || '')).toLowerCase().includes(f)) && (!c || l.county === c || (c === 'Out of state' && l.out_of_state)) && (!t || l.category === t) && (!p || (l.page && l.page !== 'none')))
      .sort((a, b) => (b.page !== 'none') - (a.page !== 'none') || a.name.localeCompare(b.name));
    $('#dn').textContent = R.length + (R.length === 1 ? ' business' : ' businesses');
    $('#dl').innerHTML = R.length ? pager(R, 24, (l) => bizCard(l)) : `<div class="empty card pad"><p>No match. Is a business missing?</p><a class="btn pri" href="/add-business">Add it free</a></div>`;
    markSaved(main);
    const u = new URLSearchParams(); if (f) u.set('q', f); if (c) u.set('county', c); if (t) u.set('cat', t); if (p) u.set('partners', '1'); history.replaceState({}, '', '/directory' + (u.toString() ? '?' + u : ''));
  };
  $('#df').oninput = paint; $('#df').onsubmit = (e) => { e.preventDefault(); paint(); };
  paint();
}

// ---------- business page ----------
const FONTS = { modern: ['Inter', 'Inter'], outdoor: ['"Barlow Condensed"', 'Inter'], rugged: ['"Alfa Slab One"', 'Inter'], classic: ['Georgia', 'Georgia'], clean: ['Inter', 'Inter'], northwoods: ['"Alfa Slab One"', 'Georgia'],
  lakeshore: ['"Barlow Condensed"', 'Georgia'], heritage: ['Georgia', 'Inter'], editorial: ['Georgia', 'Inter'], supper: ['Georgia', 'Georgia'] };
const BGS = { sand: '#efe6d3', slate: '#dfe4e8', forest: '#203b2b', lake: '#1f4f6e', light: '#f7f7f4', dark: '#1a1d1b', barnwood: "url('/wood-barnwood.jpg')", rustic: "url('/wood-rustic.jpg')", pine: "url('/wood-pine.jpg')", darkwood: "url('/wood-darkwood.jpg')", reclaimed: "url('/wood-reclaimed.jpg')" };
const DARK_BG = ['forest', 'lake', 'dark', 'barnwood', 'rustic', 'darkwood', 'reclaimed'];
function styleOf(l) {
  let st = {}; try { st = typeof l.style === 'string' ? JSON.parse(l.style || '{}') : l.style || {}; } catch {}
  const themes = (S.boot && S.boot.styles && S.boot.styles.themes) || {};
  const accent = themes[l.theme] || '#e5631b';
  const [hf, bf] = FONTS[st.font] || FONTS.modern;
  const rad = { square: '2px', moderate: '10px', rounded: '20px' }[st.corner] || '10px';
  const bg = st.bg === 'photo' && st.bgPhoto ? `url('${media(st.bgPhoto)}')` : BGS[st.bg] || '';
  const dark = DARK_BG.includes(st.bg) || (st.bg === 'photo');
  return { st, accent, hf, bf, rad, bg, dark };
}
export async function listing(main, slug) {
  const l = bySlug(slug) || Object.values(SAMPLES).find((x) => x.slug === slug);
  if (!l) {
    // Maybe an old address: ask the server for the new one.
    const a = await api('/api/alias/' + encodeURIComponent(slug));
    if (a.ok && a.slug && a.slug !== slug) { go('/business/' + a.slug, { replace: true }); return; }
    main.innerHTML = `<div class="wrap sec narrow"><h1>Business not found</h1><p>It may have moved or been removed.</p><a class="btn" href="/directory">Directory</a></div>`; return;
  }
  setMeta(l.name + (where(l) ? ' – ' + where(l) : ''), l.tagline || l.description || `${l.name}, ${l.category || 'outdoor business'} in Wisconsin.`);
  if (!l.page || l.page === 'none') return freePanel(main, l);
  const isSite = l.page === 'site';
  const s = styleOf(l);
  const gal = arr(l.gallery), vids = arr(l.videos), links = [l.website, l.facebook, ...arr(l.links)].filter(Boolean);
  const services = arr(l.services), faq = arr(l.faq);
  let hours = null; try { hours = typeof l.hours === 'string' && l.hours.trim().startsWith('{') ? JSON.parse(l.hours) : l.hours; } catch { hours = l.hours; }
  const owned = S.me && S.me.listing_id === l.id;
  const heroImg = l.image_media_id || gal[0];
  const prodP = l._products ? Promise.resolve({ ok: true, products: l._products.map(([name, price_text], i) => ({ id: 'sp' + i, name: name + ' (sample)', price_text, image_media_id: l.gallery[i % l.gallery.length] })) }) : isSite ? api('/api/business/' + encodeURIComponent(l.slug || l.id) + '/products') : Promise.resolve({ ok: false });
  const msgP = isSample(l) ? Promise.resolve({ ok: false }) : api('/api/business/' + encodeURIComponent(l.id) + '/messaging');
  const btn = `border-radius:${s.rad};`;
  main.innerHTML = `<div class="ms" style="--acc:${s.accent};font-family:${s.bf},Inter,system-ui,sans-serif;${s.bg ? `background:${s.bg} center/cover fixed;` : ''}">
   <section class="ms-hero" style="${heroImg ? `background-image:url('${media(heroImg)}')` : `background:linear-gradient(135deg,${s.accent},#14261c)`}"><div class="wrap">
     ${crumbs([['Directory', '/directory'], [l.name]]).replace('class="crumbs"', 'class="crumbs" style="color:#fff"')}
     <div class="row" style="align-items:flex-end;gap:16px">${l.logo_media_id ? `<span class="ms-logo" style="background-image:url('${media(l.logo_media_id)}');border-radius:${s.rad}" role="img" aria-label="${attr(l.name)} logo"></span>` : ''}
     <div style="min-width:0"><div class="row">${l.botm ? '<span class="badge blaze">Business of the Month</span>' : ''}${isSite ? '<span class="badge">Featured partner</span>' : '<span class="badge">Partner</span>'}${l.veteran ? '<span class="badge">Veteran-owned</span>' : ''}${l.usa_made ? '<span class="badge">USA-made</span>' : ''}${isSample(l) ? '<span class="tag">Sample</span>' : ''}</div>
     <h1 style="font-family:${s.hf},Inter,sans-serif;color:#fff;font-size:clamp(30px,5vw,52px)">${esc(l.name)}</h1><p style="margin:4px 0 0;color:#eef">${esc([l.category, where(l)].filter(Boolean).join(' · '))}</p>${l.tagline ? `<p style="font-size:19px;margin:6px 0 0">${esc(l.tagline)}</p>` : ''}</div></div>
     <div class="row" style="margin-top:14px">${l.lat != null || l.address ? `<a class="btn pri" style="${btn}background:var(--acc);border-color:var(--acc)" href="${attr(directions(l.lat, l.lon, l.address))}" target="_blank" rel="noopener">${ICON.pin} Directions</a>` : ''}
      ${l.phone ? `<a class="btn" style="${btn}" href="tel:${attr(l.phone.replace(/[^0-9+]/g, ''))}">Call ${esc(l.phone)}</a>` : ''}${l.website ? `<a class="btn" style="${btn}" href="${attr(l.website)}" target="_blank" rel="noopener">Website</a>` : ''}
      <span id="msgbtn"></span><button class="btn ghost" style="${btn};color:#fff" data-share="${attr(bizHref(l))}" data-title="${attr(l.name)}">${ICON.share} Share</button><button class="btn ghost" style="${btn};color:#fff" data-save="listing:${attr(l.id)}" data-label="${attr(l.name)}">${ICON.save} Save</button>
      ${owned ? `<a class="btn" style="${btn}" href="/account/listing">Edit my page</a>` : ''}</div></div>${heroImg ? '<span class="cap">' + (isSample(l) ? 'Sample photo: Wisconsin Outdoors' : 'Photo: ' + esc(l.name)) + '</span>' : ''}</section>
   <div class="wrap sec" style="${s.dark && s.bg ? '' : ''}"><div class="${isSite ? 'two' : ''}" style="gap:18px;align-items:start">
    <div class="stack">${l.description ? `<div class="card pad" style="border-radius:${s.rad}"><h2 style="font-family:${s.hf},Inter,sans-serif">About</h2><p style="white-space:pre-line">${esc(l.description)}</p></div>` : ''}
     ${services.length ? `<div class="card pad" style="border-radius:${s.rad}"><h2 style="font-family:${s.hf},Inter,sans-serif">Services</h2>${services.map((x) => `<h3>${esc(x.title)}</h3><p>${esc(x.text)}</p>`).join('')}</div>` : ''}
     ${gal.length ? `<div class="card pad" style="border-radius:${s.rad}"><h2 style="font-family:${s.hf},Inter,sans-serif">Photos</h2><div class="gal">${gal.map((id) => `<a href="${media(id)}" target="_blank" rel="noopener"><img src="${media(id)}" alt="Photo from ${attr(l.name)}" loading="lazy" style="border-radius:${s.rad}"></a>`).join('')}</div></div>` : ''}
     ${vids.length ? `<div class="card pad" style="border-radius:${s.rad}"><h2 style="font-family:${s.hf},Inter,sans-serif">Video</h2>${vids.map((u) => `<p><a class="btn" href="${attr(u)}" target="_blank" rel="noopener">▶ Watch the video</a></p>`).join('')}<p class="small mute">Opens on the video site. Videos never play by themselves.</p></div>` : ''}
     <div id="prods"></div>
     ${faq.length ? `<div class="card pad" style="border-radius:${s.rad}"><h2 style="font-family:${s.hf},Inter,sans-serif">Questions</h2>${faq.map((x) => `<details><summary><b>${esc(x.q)}</b></summary><p>${esc(x.a)}</p></details>`).join('')}</div>` : ''}</div>
    <aside class="stack"><div class="card pad" style="border-radius:${s.rad}"><h2 style="font-size:20px">Visit</h2>${l.address ? `<p>${esc(l.address)}</p>` : `<p>${esc(where(l))}</p>`}
      ${hours ? `<p><b>Hours:</b> ${esc(typeof hours === 'object' && hours.days ? hoursText(hours) : String(hours))}</p>` : ''}${l.phone ? `<p><b>Phone:</b> ${esc(l.phone)}</p>` : ''}
      ${links.length ? `<h3>Links</h3><ul style="padding-left:18px">${links.map((u) => `<li><a href="${attr(u)}" target="_blank" rel="noopener">${esc(host(u))}</a></li>`).join('')}</ul>` : ''}${l.reviews_url ? `<p><a href="${attr(l.reviews_url)}" target="_blank" rel="noopener">Read reviews</a></p>` : ''}</div>
     ${!l.claimed && !owned ? `<div class="card pad"><b>Is this your business?</b><p class="small">Claim it to manage this page.</p><a class="btn sm" href="/claim?id=${attr(l.id)}">Claim it</a></div>` : ''}
     <p class="small report"><a href="/feedback?about=${attr(l.id)}">Report a problem with this listing</a></p></aside></div></div></div>`;
  markSaved(main);
  prodP.then((j) => { const P = (j.ok && j.products) || []; if (P.length) $('#prods').innerHTML = `<div class="card pad" style="border-radius:${s.rad}"><h2 style="font-family:${s.hf},Inter,sans-serif">Products</h2><div class="dir">${P.map((p) => productCard({ ...p, business: l.name, slug: l.slug })).join('')}</div><p class="small mute">You buy directly from ${esc(l.name)}. Wisconsin Outdoors does not sell, ship or refund their products.</p></div>`; });
  msgP.then((j) => { if (j.ok && j.messaging && j.messaging.enabled) { $('#msgbtn').innerHTML = `<button class="btn" style="${btn}" id="ask">${ICON.msg} Message</button>`; $('#ask').onclick = () => askBiz(l, j.messaging); } });
}
function host(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } }
function hoursText(h) { const D = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']; return (h.days || []).map((d) => D[d]).join(', ') + ' ' + h.open + '–' + h.close; }
function askBiz(l, m) {
  if (needLogin('Log in to message this business.')) return;
  const s = sheet(`<h2>Message ${esc(l.name)}</h2>${m.greeting ? `<p>${esc(m.greeting)}</p>` : ''}<form id="bq" class="stack"><label class="f">About<select class="field" name="topic">${(m.menu || []).map((t) => `<option>${esc(t)}</option>`).join('')}</select></label><label class="f">Your question<textarea class="field" name="body" required maxlength="2000"></textarea></label><button class="btn pri">Send</button><p class="err" id="bqe"></p></form>`, { label: 'Message the business' });
  $('#bq', s).onsubmit = async (e) => { e.preventDefault(); const j = await api('/api/business/' + l.id + '/inquiry', { method: 'POST', body: formData(e.target) }); if (j.ok) { closeSheet(); toast('Sent. Replies show in Messages.'); } else $('#bqe', s).textContent = j.error; };
}
function freePanel(main, l) {
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Directory', '/directory'], [l.name]])}<article class="card pad" style="display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap">
   <div class="bizimg icon" style="width:110px;height:110px" aria-hidden="true">${ICON[categoryIcon(l.category, l.icon)]}</div>
   <div style="flex:1;min-width:220px"><h1 style="font-size:30px">${esc(l.name)}</h1><p class="mute">${esc([l.category, where(l)].filter(Boolean).join(' · '))}</p>
   <div class="row">${l.lat != null || l.address ? `<a class="btn pri" href="${attr(directions(l.lat, l.lon, l.address))}" target="_blank" rel="noopener">${ICON.pin} Directions</a>` : ''}
   ${S.me && S.me.listing_id === l.id ? '<a class="btn" href="/account/listing">Manage</a>' : !l.claimed ? `<a class="btn" href="/claim?id=${attr(l.id)}">Claim this listing</a>` : ''}<button class="btn ghost" data-save="listing:${attr(l.id)}" data-label="${attr(l.name)}">${ICON.save} Save</button></div></div></article>
   <p class="small mute" style="margin-top:12px">This is a free listing. ${!l.claimed ? 'Own it? Claim it free; paid plans add your logo, photos, links and a full page.' : ''} <a href="/pricing">See plans</a></p>
   <p class="small"><a href="/feedback?about=${attr(l.id)}">Report a problem with this listing</a></p></div>`;
  markSaved(main);
}
export function productCard(p) {
  return `<article class="card biz">${p.image_media_id ? `<img src="${media(p.image_media_id)}" alt="" style="width:100%;height:170px;object-fit:cover;border-radius:10px" loading="lazy">` : ''}<div><h3>${esc(p.name)}</h3>${p.price_text ? `<b>${esc(p.price_text)}</b>` : ''}${p.business ? `<div class="small mute">${p.slug ? `<a href="/business/${attr(p.slug)}">${esc(p.business)}</a>` : esc(p.business)}</div>` : ''}${p.description ? `<p class="small">${esc(p.description)}</p>` : ''}
   ${(p.sizes || []).length ? `<div class="small">Sizes: ${esc(p.sizes.join(', '))}</div>` : ''}${(p.colors || []).length ? `<div class="small">Colors: ${esc(p.colors.join(', '))}</div>` : ''}</div>
   <div class="bizacts">${p.seller === 'wo' ? `<button class="btn sm pri" data-merch="${attr(p.id)}" data-name="${attr(p.name)}" data-sizes="${attr((p.sizes || []).join(','))}" data-colors="${attr((p.colors || []).join(','))}">Request this</button>` : p.link ? `<a class="btn sm pri" href="${attr(p.link)}" target="_blank" rel="noopener">Buy from seller</a>` : ''}
   <button class="btn sm ghost" data-save="product:${attr(p.id)}" data-label="${attr(p.name)}">${ICON.save} Save to list</button></div></article>`;
}

// ---------- add & claim ----------
export async function add(main) {
  setMeta('Add a new business', 'Add a Wisconsin outdoor business that is not listed yet.');
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Directory', '/directory'], ['Add a business']])}<h1>Add a new business</h1>
   <div class="card pad" style="margin-bottom:12px"><b>Already listed?</b> Search first so you don't make a copy: <form class="row" id="chk" style="margin-top:6px"><input class="field" style="flex:1" id="cq" placeholder="Business name"><button class="btn sm">Check</button></form><div id="chkr"></div></div>
   <p>Pick how you want to be listed. <b>Free is always free.</b> Paid plans add your logo, photos, links and a full page. <a href="/pricing">Compare plans</a>.</p>
   <div class="stack">${['free', 'starter', 'growth', 'oos_starter', 'oos_growth', 'nonprofit', 'creator', 'creator_plus', 'podcast', 'podcast_plus'].map((k) => { const p = plans()[k]; if (!p) return ''; return `<a class="card pad" href="/join?type=${/creator/.test(k) ? 'creator' : /podcast/.test(k) ? 'podcast' : k === 'nonprofit' ? 'nonprofit' : 'business'}&plan=${k}" style="display:flex;justify-content:space-between;gap:10px;text-decoration:none;color:inherit"><span><b>${esc(p.name)}</b><br><span class="small mute">${esc(p.who || '')}</span></span><b>${p.cents ? money(p.founder && S.boot.founding.taken < S.boot.founding.cap ? p.founder : p.cents) + '/mo' : 'Free'}</b></a>`; }).join('')}</div>
   <p class="small mute" style="margin-top:12px">Just want to tell us about a business you don't own? <a href="/feedback?kind=listing">Suggest it</a>.</p></div>`;
  $('#chk').onsubmit = (e) => { e.preventDefault(); const f = $('#cq').value.toLowerCase().trim(); const R = listings().filter((l) => l.name.toLowerCase().includes(f)).slice(0, 6); $('#chkr').innerHTML = f ? (R.length ? R.map((l) => `<div class="row" style="justify-content:space-between;margin-top:6px"><span>${esc(l.name)} <span class="small mute">${esc(where(l))}</span></span>${l.claimed ? '<span class="small mute">Claimed</span>' : `<a class="btn sm" href="/claim?id=${attr(l.id)}">Claim it</a>`}</div>`).join('') : '<p class="small">Not listed yet. Add it below.</p>') : ''; };
}
export async function claim(main) {
  setMeta('Find and claim an existing listing', 'Claim your Wisconsin Outdoors listing.');
  const id = new URLSearchParams(location.search).get('id');
  const l = id && listings().find((x) => x.id === id);
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Directory', '/directory'], ['Claim a listing']])}<h1>Find and claim an existing listing</h1>
   ${l ? '' : `<p>Search, then pick your exact business.</p><input class="field" id="cq" placeholder="Business name or town"><div id="cr" class="stack" style="margin-top:8px"></div>`}<div id="cf"></div></div>`;
  const form = (x) => {
    if (x.claimed) { $('#cf').innerHTML = `<div class="card pad"><b>${esc(x.name)}</b> is already claimed. If that's wrong, <a href="/feedback?about=${attr(x.id)}">tell us</a>.</div>`; return; }
    $('#cf').innerHTML = `<form class="card pad stack" id="clf"><h2>Claim ${esc(x.name)}</h2><p class="small mute">${esc(where(x))}</p>
     <label class="f">Your name<input class="field" name="name" required autocomplete="name"></label><label class="f">Email<input class="field" type="email" name="email" required autocomplete="email"></label>
     <label class="f">How can we confirm you run it? (your role, a business email or website, anything that helps)<textarea class="field" name="proof" required></textarea></label>
     <label class="f">Choose a password for your new account<input class="field" type="password" name="password" required minlength="10" autocomplete="new-password"></label>
     <label class="check"><input type="checkbox" name="age18" required> I am 18 or older</label><label class="check"><input type="checkbox" name="agree" required> I agree to the <a href="/legal/terms" target="_blank">Terms</a> and <a href="/legal/listing-rules" target="_blank">Listing Rules</a></label>
     <input type="text" name="website_confirm" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
     <button class="btn pri">Send claim</button><p class="err" id="cle" role="alert"></p></form>`;
    $('#clf').onsubmit = async (e) => {
      e.preventDefault(); const f = formData(e.target);
      const j = await api('/api/submit', { method: 'POST', body: { kind: 'claim', website_confirm: f.website_confirm, password: f.password, fields: { listing_id: x.id, name: f.name, email: f.email, proof: f.proof, age18: String(f.age18), agree: String(f.agree) } } });
      if (j.ok) $('#cf').innerHTML = `<div class="card pad okmsg"><h2>Claim sent</h2><p>Reference ${esc(j.ref || '')}. A person checks every claim, usually within a few days. You'll get an email when it's approved.</p></div>`; else $('#cle').textContent = j.error;
    };
  };
  if (l) form(l);
  else $('#cq').oninput = (e) => { const f = e.target.value.toLowerCase().trim(); const R = f.length < 2 ? [] : listings().filter((x) => (x.name + ' ' + (x.town || '')).toLowerCase().includes(f)).slice(0, 10); $('#cr').innerHTML = R.map((x) => `<button class="card pad" style="text-align:left" data-id="${attr(x.id)}"><b>${esc(x.name)}</b><br><span class="small mute">${esc([x.category, where(x)].filter(Boolean).join(' · '))}${x.claimed ? ' · already claimed' : ''}</span></button>`).join('') || (f.length >= 2 ? '<p>Not listed. <a href="/add-business">Add it free</a>.</p>' : ''); $$('#cr [data-id]').forEach((b) => b.onclick = () => form(listings().find((y) => y.id === b.dataset.id))); };
}

// ---------- pricing ----------
export const FEAT = (p) => [p.page === 'none' ? 'Directory card and map pin with a category icon' : p.page === 'site' ? 'Your own customizable micro-site page' : p.page === 'profile' ? 'Profile page' : 'Details page',
  p.total ? `Logo + up to ${p.gallery} photos` : 'No logo or photos (icon only)', p.links ? `Up to ${p.links} outside links` : 'No outside links', p.videos ? `${p.videos} video link` : 'No video',
  p.products ? `${p.products} Shop products included` : 'No Shop products included', p.addonMax ? (p.products ? `Add up to ${p.addonMax} more products: ${money(p.addonCents)}/month or ${money(p.addonYear)}/year each` : `Optional add-on: 1 product for ${money(p.addonCents)}/month or ${money(p.addonYear)}/year; maximum ${p.addonMax}`) : '', p.cents ? 'Homepage partner rotation' : 'Directions and Claim', p.founderEligible ? 'Can hold a Founding Partner rate' : ''].filter(Boolean);
export async function pricing(main) {
  setMeta('Plans & pricing', 'Free listing, Starter and Growth plans, creator and podcast plans, Founding Partner rates.');
  const P = plans(), F = (S.boot && S.boot.founding) || { taken: 0, cap: 50 }, open = F.taken < F.cap;
  const col = (k) => { const p = P[k]; if (!p) return ''; const fp = p.founder && open; return `<article class="card price ${k === 'growth' ? 'best' : ''}">${k === 'growth' ? '<span class="badge blaze">Most popular</span>' : ''}<h3>${esc(p.name)}</h3><p class="small mute">${esc(p.who || '')}</p>
    <div class="amt">${p.cents ? (fp ? `${money(p.founder)}<span class="small">/mo</span> <span class="reg">${money(p.cents)}</span>` : `${money(p.cents)}<span class="small">/mo</span>`) : 'Free'}</div>
    ${fp ? `<div class="small"><b>Founding Partner rate</b> while subscribed${p.yearFounder ? ` · or ${money(p.yearFounder)}/year` : ''}</div>` : p.yearRegular ? `<div class="small">or ${money(p.yearRegular)}/year</div>` : ''}
    <ul>${FEAT(p).map((x) => `<li>${esc(x)}</li>`).join('')}</ul><a class="btn ${k === 'growth' ? 'pri' : ''}" href="/join?type=${/creator/.test(k) ? 'creator' : /podcast/.test(k) ? 'podcast' : k === 'nonprofit' ? 'nonprofit' : 'business'}&plan=${k}">${p.cents ? 'Choose ' + esc(p.short || p.name) : 'List free'}</a></article>`; };
  main.innerHTML = `<div class="wrap sec">${crumbs([['Plans & pricing']])}<h1>Plans &amp; pricing</h1><p>Free to list. Paid plans help you stand out. ${open ? `<b>Founding Partner rates:</b> ${F.cap - F.taken} of ${F.cap} spots left.` : ''}</p>
   <p class="small mute">December is a testing month: no subscription invoices are issued before January 1, 2027. Nothing is charged without your agreement. Payment is by invoice; we never store card numbers.</p>
   <h2 class="sec" style="padding-bottom:0">Wisconsin businesses</h2><div class="prices">${['free', 'starter', 'growth'].map(col).join('')}</div>
   <h2 class="sec" style="padding-bottom:0">Creators &amp; podcasts</h2><div class="prices">${['creator', 'creator_plus', 'podcast', 'podcast_plus'].map(col).join('')}</div>
   <h2 class="sec" style="padding-bottom:0">Out-of-state businesses</h2><div class="prices">${['oos_starter', 'oos_growth'].map(col).join('')}</div>
   <h2 class="sec" style="padding-bottom:0">Nonprofits &amp; clubs</h2><div class="prices">${col('nonprofit')}</div>
   <h2 class="sec" style="padding-bottom:0">For outdoors people</h2><div class="prices"><article class="card price"><h3>Wisconsin Outdoors Supporter</h3><p class="small mute">Anyone who loves the Wisconsin outdoors. Joining as a member stays free.</p><div class="amt">$5<span class="small">/mo</span></div><div class="small">or $50/year</div><ul>${SUPPORTER_PERKS.map((x) => `<li>${esc(x)}</li>`).join('')}</ul><button class="btn" id="supbtn">Become a Supporter</button></article></div>
   ${fundCard()}
   <section class="sec"><h2>Compare</h2><div class="scrollx"><table class="t"><tr><th>Plan</th><th>Monthly</th><th>Founding</th><th>Pictures</th><th>Links</th><th>Video</th><th>Shop products</th><th>Page</th></tr>${Object.entries(P).filter(([k]) => k !== 'member').map(([k, p]) => `<tr><td>${esc(p.name)}</td><td>${p.cents ? money(p.cents) : 'Free'}</td><td>${p.founder ? money(p.founder) : '—'}</td><td>${p.total ? `Logo + ${p.gallery} photos` : 'Icon only'}</td><td>${p.links || '—'}</td><td>${p.videos || '—'}</td><td>${p.products ? p.products + ' included' + (p.addonMax ? `; up to ${p.addonMax} more at ${money(p.addonCents)}/mo or ${money(p.addonYear)}/yr each` : '') : p.addonMax ? `None included; optional 1 for ${money(p.addonCents)}/mo or ${money(p.addonYear)}/yr, max ${p.addonMax}` : '—'}</td><td>${esc(p.page === 'site' ? 'Micro-site' : p.page === 'none' ? 'Card' : 'Page')}</td></tr>`).join('')}</table></div></section>
   <p><a href="/advertise">Advertising and add-ons</a> · <a href="/founding-partners">Founding Partners</a> · <a href="/legal/refunds">Refund &amp; cancellation policy</a></p></div>`;
  $('#supbtn').onclick = supporterSheet;
}
export async function founding(main) {
  setMeta('Founding Partners', 'The first 50 paid Wisconsin businesses, creators and podcasts.');
  const F = (S.boot && S.boot.founding) || { taken: 0, cap: 50, spots: [] };
  const spots = Array.from({ length: F.cap }, (_, i) => F.spots.find((s) => s.no === i + 1));
  main.innerHTML = `<div class="wrap sec">${crumbs([['Founding Partners']])}<h1>Founding Partners</h1><p>The first ${F.cap} paid Wisconsin businesses, creators and podcasts keep their Founding Partner rate while they stay subscribed. <b>${F.cap - F.taken} spots left.</b></p>
   <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(110px,1fr))">${spots.map((s, i) => `<div class="card pad" style="text-align:center;${s ? 'border-color:var(--blaze)' : ''}"><div class="kicker">#${i + 1}</div>${s ? (s.id ? `<a href="/business/${attr((listings().find((l) => l.id === s.id) || {}).slug || s.id)}" class="small">${esc(s.name || 'Partner')}</a>` : '<span class="small">Taken</span>') : '<span class="small mute">Open</span>'}</div>`).join('')}</div>
   <p style="margin-top:14px"><a class="btn pri" href="/pricing">See plans</a></p><p class="small mute">Founding Partner spots are for paid Wisconsin plans. Out-of-state plans and free listings do not take a spot.</p></div>`;
}
export async function supporters(main) {
  setMeta('Hall of Supporters', 'Thank you to our Founding Partners, sponsors and supporters.');
  const sp = (S.boot && S.boot.sponsors) || [], F = (S.boot && S.boot.founding) || { spots: [] };
  main.innerHTML = `<div class="wrap sec">${crumbs([['Hall of Supporters']])}<h1>Hall of Supporters</h1><p>Thank you. These businesses and people help get kids, veterans and families outdoors.</p>
   <h2>Sponsors</h2><div class="dir">${sp.map((s) => `<div class="card pad">${s.logo_media_id ? `<img src="${media(s.logo_media_id)}" alt="" style="max-height:70px">` : ''}<b>${esc(s.name)}</b>${s.tier ? `<br><span class="badge">${esc(s.tier)}</span>` : ''}${s.role_text ? `<p class="small">${esc(s.role_text)}</p>` : ''}${s.website ? `<a class="small" href="${attr(s.website)}" target="_blank" rel="noopener">Website</a>` : ''}</div>`).join('') || '<p class="mute">Be the first sponsor.</p>'}</div>
   <h2 class="sec" style="padding-bottom:0">Founding Partners</h2><div class="row">${F.spots.filter((s) => s.name).map((s) => `<span class="badge">#${s.no} ${esc(s.name)}</span>`).join('') || '<span class="mute">Spots are open.</span>'}</div>
   <div class="stack" style="margin-top:18px">${HALL.map(([ic, t, d, bg]) => `<div class="card pad" style="background:${bg};color:#2a2a2a"><h2 style="font-size:20px;margin:0 0 6px;color:#2a2a2a"><span aria-hidden="true">${ic}</span> ${esc(t)}</h2><i>${esc(d)}</i><div class="small" style="margin-top:6px">Contact wisconsinoutdoors88@gmail.com to learn about recognition.</div></div>`).join('')}</div>
   ${fundCard()}<p style="margin-top:16px"><a class="btn pri" href="/sponsors">Become a sponsor</a> <button class="btn" id="supbtn">Become a Supporter ($5/mo or $50/yr)</button></p></div>`;
  $('#supbtn').onclick = supporterSheet;
}
// Carried over from the live site.
const HALL = [['🏅', 'Legacy Partners', 'Legacy partners will be recognized here for their long-term support of Wisconsin Outdoors.', '#fff8e6'], ['⚓', 'Veteran Supporters', 'Veteran supporters and veteran hunt program partners will be recognized here.', '#eef3fb'], ['❤️', 'Sponsors & Community Supporters', 'Sponsors and community supporters will be recognized here. BuckFever 2023 prizes were donated by a local taxidermist and a local artist.', '#fbeff0'], ['🌿', 'Conservation Partners', 'Conservation partners, clubs and organizations will be recognized here.', '#eff8ef'], ['👥', 'Volunteers & Ambassadors', 'Community volunteers and Wisconsin Outdoors ambassadors will be recognized here.', '#ecf8f7'], ['🛡', 'Youth Outdoor Supporters', "Supporters of youth outdoor programs, education, First Cast and kids' events will be recognized here.", '#efeffb']];
export async function botm(main) {
  setMeta('Business of the Month', 'This month\'s featured Wisconsin outdoor business and past winners.');
  const j = await api('/api/botm'); const items = (j.ok && j.items) || [];
  const L = listings(), cur = L.find((l) => l.botm);
  main.innerHTML = `<div class="wrap sec">${crumbs([['Business of the Month']])}<h1>Business of the Month</h1><p class="mute">Chosen for helping the community. A paid month is labeled "Sponsored Business Spotlight"; Business of the Month itself is never sold as an award.</p>
   ${cur ? `<div class="card pad" style="border-color:var(--blaze)"><div class="kicker">${esc(fmtDate(new Date(), { month: 'long', year: 'numeric' }))}</div>${bizCard(cur, { compact: false })}</div>` : '<p class="mute">This month\'s pick is coming soon.</p>'}
   <div class="card pad" style="margin-top:14px"><h2 style="font-size:20px;margin:0 0 6px">What Business of the Month gets</h2><ul style="margin:0;padding-left:18px"><li>Its own page for the month, with up to 10 products</li><li>A big photo on the homepage</li><li>The top spot in the directory and a gold pin on the map</li><li>A place in the year's <b>Class of Businesses of the Month</b></li></ul><p class="small" style="margin:8px 0 0"><a href="/samples/botm">See a Business of the Month sample page</a></p></div>
   ${items.length ? `<h2 class="sec" style="padding-bottom:0">Class of ${esc(String(new Date().getFullYear()))}</h2><div class="dir">${items.map((b) => `<div class="card pad">${b.image_media_id ? `<img src="${media(b.image_media_id)}" alt="" style="width:100%;height:140px;object-fit:cover;border-radius:10px">` : ''}<div class="kicker">${esc(fmtDate(b.slot_start, { month: 'long', year: 'numeric' }))}</div><b>${esc(b.business)}</b><p class="small">${esc(b.blurb || '')}</p>${b.listing_id ? `<a class="small" href="/business/${attr((L.find((l) => l.id === b.listing_id) || {}).slug || b.listing_id)}">See their page</a>` : ''}</div>`).join('')}</div>` : ''}
   <p style="margin-top:16px"><a class="btn" href="/feedback?kind=botm">Nominate a business</a></p></div>`;
  markSaved(main);
}
export async function botw(main) {
  setMeta('Business of the Week', 'This week\'s featured Wisconsin outdoor business.');
  const b = S.boot && S.boot.ads && S.boot.ads.botw && S.boot.ads.botw.booking, l = b && listings().find((x) => x.id === b.listing_id);
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Business of the Week']])}<h1>Business of the Week</h1>${b ? `<div class="card pad"><div class="kicker">Sponsored</div>${b.image_media_id ? `<img src="${media(b.image_media_id)}" alt="" style="width:100%;max-height:320px;object-fit:cover;border-radius:12px">` : ''}<h2>${esc(b.headline || b.business)}</h2><p>${esc(b.blurb || '')}</p>${l ? `<a class="btn pri" href="${bizHref(l)}">See their page</a>` : b.link ? `<a class="btn pri" href="${attr(b.link)}" target="_blank" rel="noopener sponsored">Visit</a>` : ''}</div>` : '<p>This week\'s spot is open.</p>'}
   <p><a class="btn" href="/advertise#botw">Book Business of the Week</a></p></div>`;
}
export async function advertise(main) {
  setMeta('Advertise', 'Featured placements, sponsorships and event boosts.');
  const cat = (S.boot && S.boot.catalog) || {};
  const adds = cat.addons || [];
  main.innerHTML = `<div class="wrap sec">${crumbs([['Advertise']])}<h1>Advertise on Wisconsin Outdoors</h1><p>Every paid spot is clearly labeled and fairly rotated. Kids &amp; Families only takes family-safe ads. No pay-to-enter giveaways.</p>
   <div class="dir">${adds.map((a) => `<article class="card pad" id="${attr(a.key)}"><h3>${esc(a.name)}</h3><div class="amt" style="font-size:22px">${esc(a.price)}</div><p class="small"><b>Where:</b> ${esc(a.where)}<br><b>How long:</b> ${esc(a.length)}<br><b>You send:</b> ${esc(a.send)}</p>${a.note ? `<p class="small mute">${esc(a.note)}</p>` : ''}${a.available === false ? '<span class="tag">Coming later</span>' : `<button class="btn sm pri" data-req="${attr(a.key)}" data-name="${attr(a.name)}">Request this</button>`}</article>`).join('') || '<p class="mute">Ad options are loading.</p>'}</div>
   ${cat.video_showcase && cat.video_showcase.on ? `<h2 class="sec" style="padding-bottom:0">Video showcase</h2><div class="dir">${cat.video_showcase.items.map((v) => `<div class="card pad"><b>${esc(v.name)}</b><br>${esc(v.price)}</div>`).join('')}</div>` : ''}</div>`;
  $$('[data-req]').forEach((b) => b.onclick = () => adRequest(b.dataset.req, b.dataset.name));
}
function adRequest(key, name) {
  const s = sheet(`<h2>Request: ${esc(name)}</h2><form id="arf" class="stack"><label class="f">Business<input class="field" name="business" required></label><label class="f">Your name<input class="field" name="name" required></label><label class="f">Email<input class="field" type="email" name="email" required></label><label class="f">What you'd like to promote and when<textarea class="field" name="message"></textarea></label><p class="small mute">Nothing is charged now. We confirm dates and send an invoice first.</p><button class="btn pri">Send request</button><p class="err" id="are"></p></form>`, { label: 'Ad request' });
  $('#arf', s).onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); const j = await api('/api/submit', { method: 'POST', body: { kind: 'advertise', fields: { ...f, product: key, product_name: name } } }); if (j.ok) { closeSheet(); toast('Request sent. We\'ll email you.'); } else $('#are', s).textContent = j.error; };
}
export async function sponsors(main) {
  setMeta('Sponsors', 'Sponsor kids\' gear, veteran outings and community events.');
  const lv = ((S.boot && S.boot.catalog) || {}).sponsor_levels || [];
  const venmo = (S.cms && S.cms.notice && S.cms.notice.venmo) || '';
  main.innerHTML = `<div class="wrap sec">${crumbs([['Sponsors']])}<h1>Sponsors</h1><p>Sponsorships help pay for kids' gear, veteran outings, community events and BuckFever. Wisconsin Outdoors is not a nonprofit, so sponsorships are not tax-deductible donations.</p>
   ${((S.boot && S.boot.sponsors) || []).length ? `<h2 style="font-size:20px">Thank you to our sponsors</h2><div class="dir" style="margin-bottom:14px">${S.boot.sponsors.map((x) => { const l = listings().find((y) => y.id === x.listing_id || y.name === x.name); return `<a class="card pad" style="display:block;text-decoration:none;color:inherit;border-color:var(--blaze)" href="${l && l.page && l.page !== 'none' ? attr(bizHref(l)) : attr(x.website || '/supporters')}">${x.logo_media_id ? `<img src="${media(x.logo_media_id)}" alt="" style="max-height:60px">` : l && l.logo_media_id ? `<img src="${media(l.logo_media_id)}" alt="" style="max-height:60px;border-radius:8px">` : ''}<b style="display:block">${esc(x.name)}</b><span class="small">${esc(x.tier || 'Sponsor')}</span>${x.role_text && x.role_text !== x.tier ? `<p class="small" style="margin:4px 0 0">${esc(x.role_text)}</p>` : ''}</a>`; }).join('')}</div>` : ''}
   ${fundCard()}
   <div class="prices">${lv.map((l) => `<article class="card price"><h3>${esc(l.name)}</h3><div class="amt">${esc(l.price)}</div><ul>${l.gets.map((g) => `<li>${esc(g)}</li>`).join('')}</ul><button class="btn" data-sp="${attr(l.key)}">Become a ${esc(l.name)} sponsor</button></article>`).join('')}</div>
   ${venmo ? `<p class="small mute" style="margin-top:14px">Prefer to chip in a little? Venmo ${esc(venmo)}. Totally optional.</p>` : ''}<p><a href="/supporters">See our supporters</a></p></div>`;
  $$('[data-sp]').forEach((b) => b.onclick = () => { const s = sheet(`<h2>Sponsorship</h2><form id="spf" class="stack"><label class="f">Name or business<input class="field" name="name" required></label><label class="f">Email<input class="field" type="email" name="email" required></label><label class="f">Message<textarea class="field" name="message"></textarea></label><button class="btn pri">Send</button><p class="err" id="spe"></p></form>`); $('#spf', s).onsubmit = async (e) => { e.preventDefault(); const j = await api('/api/submit', { method: 'POST', body: { kind: 'sponsor', fields: { ...formData(e.target), level: b.dataset.sp } } }); if (j.ok) { closeSheet(); toast('Thank you! We\'ll email you.'); } else $('#spe', s).textContent = j.error; }; });
}

// ---------- Shop ----------
export async function shop(main) {
  setMeta('Shop', 'Wisconsin Outdoors gear and products from participating Wisconsin businesses.');
  main.innerHTML = `<div class="wrap sec">${crumbs([['Shop']])}<div class="row" style="justify-content:space-between"><h1>Shop</h1><a class="btn" href="/shop/list">${ICON.save} My saved list</a></div><p class="mute">Wisconsin Outdoors merch is made to order. Products from businesses are bought directly from the business; Wisconsin Outdoors never holds their money.</p><div id="sh"><div class="loading">Loading products…</div></div></div>`;
  const j = await api('/api/shop'); const P = (j.ok && j.products) || [];
  const wo = P.filter((p) => p.seller === 'wo'), biz = P.filter((p) => p.seller !== 'wo');
  $('#sh').innerHTML = (wo.length ? `<section class="sec">${head('Wisconsin Outdoors gear', 'Made to order: S, M, L. White is the lowest price. Nothing is charged until we confirm with you in writing.')}<div class="dir">${wo.map(productCard).join('')}</div></section>` : `<section class="sec">${head('Wisconsin Outdoors gear')}<p class="mute">Decals and shirts are coming soon.</p></section>`)
    + `<section class="sec">${head('From Wisconsin businesses')}${biz.length ? `<div class="dir">${biz.map(productCard).join('')}</div>` : empty('Partner products will show here. Growth plans include 5 product cards.', '<a class="btn" href="/pricing">See plans</a>')}</section>`;
  markSaved(main); wireMerch(main);
}
function wireMerch(root) {
  $$('[data-merch]', root).forEach((b) => b.onclick = () => {
    const sizes = b.dataset.sizes ? b.dataset.sizes.split(',') : [], colors = b.dataset.colors ? b.dataset.colors.split(',') : [];
    const s = sheet(`<h2>Request: ${esc(b.dataset.name)}</h2><form id="mf" class="stack">${sizes.length ? `<label class="f">Size<select class="field" name="size">${sizes.map((x) => `<option>${esc(x)}</option>`).join('')}</select></label>` : ''}${colors.length ? `<label class="f">Color<select class="field" name="color">${colors.map((x) => `<option>${esc(x)}</option>`).join('')}</select></label>` : ''}
      <label class="f">How many<input class="field" type="number" name="qty" min="1" max="20" value="1"></label><label class="f">Your name<input class="field" name="name" required value="${attr((S.me && S.me.name) || '')}"></label><label class="f">Email<input class="field" type="email" name="email" required value="${attr((S.me && S.me.email) || '')}"></label><label class="f">Notes<textarea class="field" name="notes"></textarea></label>
      <label class="check"><input type="checkbox" name="agree" required> I understand this is a request: nothing is charged until Wisconsin Outdoors confirms price, size and timing with me in writing.</label><button class="btn pri">Send request</button><p class="err" id="mfe"></p></form>`);
    $('#mf', s).onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); const j = await api('/api/merch', { method: 'POST', body: { ...f, product_id: b.dataset.merch, item: b.dataset.name } }); if (j.ok) { closeSheet(); toast(j.note || 'Request sent'); } else $('#mfe', s).textContent = j.error; };
  });
}
export async function shopList(main) {
  setMeta('My saved list', 'Products you saved.');
  let keys = [];
  if (S.me) { const j = await api('/api/me/saved'); keys = ((j.ok && j.items) || []).filter((x) => x.object_type === 'product').map((x) => x.object_id); }
  else keys = (store.get('saved_local', [])).filter((k) => k.startsWith('product:')).map((k) => k.slice(8));
  const j = await api('/api/shop'); const P = ((j.ok && j.products) || []).filter((p) => keys.includes(p.id));
  main.innerHTML = `<div class="wrap sec">${crumbs([['Shop', '/shop'], ['My saved list']])}<h1>My saved list</h1>${P.length ? `<div class="dir">${P.map(productCard).join('')}</div>` : empty('Nothing saved yet. Tap "Save to list" on any product.', '<a class="btn" href="/shop">Go to the Shop</a>')}${S.me ? '' : '<p class="small mute">Saved on this device. Log in to keep your list everywhere.</p>'}</div>`;
  markSaved(main); wireMerch(main);
}
export async function creators(main) {
  setMeta('Creators & podcasts', 'Wisconsin outdoor creators and podcasts.');
  const L = listings().filter((l) => /creator|podcast/i.test(l.category || '') || /creator|podcast/.test(l.plan || ''));
  main.innerHTML = `<div class="wrap sec">${crumbs([['Creators & podcasts']])}<div class="row" style="justify-content:space-between"><div><span class="kicker">Creators &amp; podcasts</span><h1 style="margin:0">Wisconsin outdoor voices</h1></div><a class="btn pri" href="/join?type=creator">Join as a creator</a></div><p class="mute" style="max-width:62ch">No competitors here. Every Wisconsin outdoor creator, podcast and page is welcome. Everyone grows together.</p><div class="row" style="margin-bottom:12px"><a class="btn sm" href="/samples/creator">See a creator sample</a><a class="btn sm" href="/samples/podcast">See a podcast sample</a><a class="btn sm" href="/join?type=podcast">Add your podcast</a></div>${L.length ? `<div class="dir">${L.map((l) => bizCard(l)).join('')}</div>` : empty('Wisconsin outdoor creators and podcasts will be listed here.', '<a class="btn" href="/pricing">Creator plans</a>')}</div>`;
}
// Full sample pages for every listing type (every one labeled Sample; not real businesses). Photos: Wisconsin Outdoors sample photos.
const PH = (n) => '/img/owner/owner-' + n + '.jpg';
const SBASE = { lat: 44.02, lon: -88.54, claimed: 1, source: 'sample', town: 'Oshkosh', county: 'Winnebago' };
export const SAMPLES = {
  free: { ...SBASE, id: 'sample-free', slug: 'sample-free', name: 'Pine Lake Bait (sample)', category: 'Bait & tackle', town: 'Fremont', county: 'Waupaca', page: 'none', tier: 'free', claimed: 0 },
  starter: { ...SBASE, id: 'sample-starter', slug: 'sample-starter', name: 'Muskie Point Cabins (sample)', category: 'Cabins & lodging', town: 'Hayward', county: 'Sawyer', lat: 46.01, lon: -91.48, page: 'panel', tier: 'starter', theme: 'forest',
    tagline: 'Lakefront cabins on the Chippewa Flowage', description: 'A made-up cabin rental that shows a Starter listing: a logo, up to 5 photos, up to 3 outside links, hours and a details page. Starter includes no Shop products; one or two can be added for $4/month or $40/year each.',
    logo_media_id: '/img/logo.png', image_media_id: PH(2), gallery: [PH(1), PH(3), PH(6), PH(9), PH(12)], hours: 'Check-in 3 p.m. · Check-out 11 a.m. · Open all year', phone: '(715) 555-0100', website: 'https://example.com', links: ['https://example.com/rates'] },
  growth: { ...SBASE, id: 'sample-growth', slug: 'sample-growth', name: 'Wolf River Guide Co. (sample)', category: 'Guides & outfitters', town: 'Fremont', county: 'Waupaca', page: 'site', tier: 'growth', template: 'lodge', theme: 'blaze',
    tagline: 'Walleye and white bass trips on the Wolf River', description: 'A made-up guide service that shows a Growth micro-site: its own customizable page with a look and color, a logo plus up to 10 photos, up to 5 links, one video, services, questions and 5 Shop products included.',
    logo_media_id: '/img/logo.png', image_media_id: PH(3), gallery: [PH(1), PH(2), PH(4), PH(5), PH(6), PH(9), PH(11), PH(12), PH(13), PH(10)], videos: ['https://www.youtube.com/'], website: 'https://example.com', facebook: 'https://www.facebook.com/',
    services: [{ title: 'Half-day walleye trip', text: 'Four hours on the river with all tackle and bait included.' }, { title: 'White bass run', text: 'Spring trips timed to the run, for 1–3 people.' }],
    faq: [{ q: 'Do I need a fishing license?', a: 'Yes, anyone 16 or older needs a Wisconsin fishing license. Buy one on Go Wild.' }, { q: 'What should I bring?', a: 'Layers, rain gear, snacks and water. We bring the rest.' }],
    _products: [['Half-day trip gift card', '$250'], ['Hand-tied jig 6-pack', '$18'], ['Guide-service hat', '$25'], ['Wolf River map print', '$30'], ['Walleye rig kit', '$12']] },
  botm: { ...SBASE, id: 'sample-botm', slug: 'sample-botm', name: 'Northwoods Tackle Co. (sample)', category: 'Bait & tackle', town: 'Eagle River', county: 'Vilas', lat: 45.92, lon: -89.24, page: 'site', tier: 'growth', template: 'blaze', theme: 'blaze', botm: true,
    tagline: 'Hand-poured jigs and lures for Wisconsin water', description: 'A made-up tackle shop that shows a Business of the Month page. For one month this business gets its own page like this one with up to 10 products, a big photo on the homepage, the top spot in the directory and a place in the year\'s Class of Businesses of the Month.',
    logo_media_id: '/img/logo.png', image_media_id: PH(12), gallery: [PH(1), PH(3), PH(9), PH(11)], hours: 'Every day 5 a.m. – 8 p.m.',
    _products: [['Firetiger crankbait', '$9'], ['Walleye jig, 1/4 oz', '$4'], ['Blue shad swimbait', '$7'], ['Gold flutter spoon', '$6'], ['Slip bobber 3-pack', '$5'], ['Glow ice jig', '$4'], ['Perch pattern minnow', '$8'], ['Silver casting spoon', '$6'], ['Purple musky tube', '$12'], ['Shop hat', '$22']] },
  creator: { ...SBASE, id: 'sample-creator', slug: 'sample-creator', name: 'Up North Trails (sample creator)', category: 'Creator', town: 'Minocqua', county: 'Oneida', page: 'panel', tier: 'starter', theme: 'forest',
    tagline: 'Wisconsin trail and fishing videos', description: 'A made-up outdoor creator that shows a Creator profile: logo, photos, links to their channels and a profile page. Creator Growth adds a micro-site, a featured video and merch links.',
    logo_media_id: '/img/logo.png', image_media_id: PH(11), gallery: [PH(3), PH(10), PH(6)], website: 'https://www.youtube.com/', links: ['https://www.facebook.com/', 'https://www.instagram.com/'] },
  podcast: { ...SBASE, id: 'sample-podcast', slug: 'sample-podcast', name: 'Hooked on Wisconsin (sample podcast)', category: 'Podcast', page: 'panel', tier: 'starter', theme: 'lake',
    tagline: 'Weekly stories from Wisconsin water', description: 'A made-up podcast that shows a Podcast profile. Recent episodes: Walleye run on the Wolf · Sturgeon spearing 101 · Gun deer opener stories.',
    logo_media_id: '/img/logo.png', image_media_id: PH(9), gallery: [PH(2)], website: 'https://example.com' },
  nonprofit: { ...SBASE, id: 'sample-nonprofit', slug: 'sample-nonprofit', name: 'Wolf River Rod & Gun Club (sample)', category: 'Nonprofit / club', town: 'New London', county: 'Waupaca', page: 'panel', tier: 'nonprofit', theme: 'forest',
    tagline: 'Youth fishing days and hunter safety classes', description: 'A made-up club that shows a free Nonprofit / Club listing: a logo, up to 3 photos, up to 3 links and one video link.',
    logo_media_id: '/img/logo.png', image_media_id: PH(9), gallery: [PH(1), PH(4)], hours: 'Meetings: 2nd Tuesday, 7 p.m.', website: 'https://example.com' },
};
const SAMPLE_LABEL = { free: 'Free listing', starter: 'Wisconsin Starter', growth: 'Wisconsin Growth (micro-site)', botm: 'Business of the Month', creator: 'Creator', podcast: 'Podcast', nonprofit: 'Nonprofit / Club' };
export async function samples(main, which) {
  if (which && SAMPLES[which]) { history.replaceState({}, '', '/business/' + SAMPLES[which].slug); return listing(main, SAMPLES[which].slug); }
  setMeta('Sample listings', 'See exactly what each listing type looks like.');
  main.innerHTML = `<div class="wrap sec">${crumbs([['Sample listings']])}<h1>Sample listings</h1><p class="mute">Tap any sample to open its full page. Every sample is labeled Sample. These are not real businesses.</p>
   <div class="dir">${Object.entries(SAMPLES).map(([k, l]) => `<div><div class="kicker">${esc(SAMPLE_LABEL[k])}</div>${bizCard(l)}${l.page === 'none' ? '<p class="small mute">Free listings have no page of their own: a card with an icon, name, town, Directions and Claim.</p>' : ''}</div>`).join('')}</div>
   <p style="margin-top:14px"><a class="btn" href="/designer">Try the micro-site looks</a> <a class="btn pri" href="/pricing">Plans</a></p></div>`;
}
export async function designer(main) {
  setMeta('Micro-site designer', 'Try the Growth micro-site looks.');
  const st = (S.boot && S.boot.styles) || { templates: {}, themes: {}, options: {} };
  const cur = store.get('designer', { theme: 'blaze', font: 'northwoods', corner: 'moderate', bg: 'barnwood' });
  const paint = () => {
    const s = styleOf({ theme: cur.theme, style: { font: cur.font, corner: cur.corner, bg: cur.bg } });
    $('#prev').innerHTML = `<div style="--acc:${s.accent};${s.bg ? `background:${s.bg} center/cover;` : 'background:#f3efe6;'}padding:18px;border-radius:14px"><div class="card pad" style="border-radius:${s.rad}"><span class="tag">Sample</span><h2 style="font-family:${s.hf},Inter,sans-serif;font-size:32px">Sample Growth Outfitters</h2><p style="font-family:${s.bf},Inter,sans-serif">Guided walleye trips on the Wolf River and Lake Winnebago.</p><div class="row"><span class="btn pri" style="border-radius:${s.rad};background:var(--acc);border-color:var(--acc)">Directions</span><span class="btn" style="border-radius:${s.rad}">Website</span></div></div></div>`;
    store.set('designer', cur);
  };
  const sel = (k, opts, label) => `<label class="f">${label}<select class="field" data-k="${k}">${opts.map((o) => `<option ${o === cur[k] ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select></label>`;
  main.innerHTML = `<div class="wrap sec">${crumbs([['Micro-site designer']])}<h1>Micro-site designer</h1><p class="mute">Growth plans can pick these looks any time from their account.</p><div class="two" style="gap:18px;align-items:start"><div class="card pad stack">${sel('theme', Object.keys(st.themes || {}), 'Accent color')}${sel('font', (st.options || {}).font || [], 'Fonts')}${sel('corner', (st.options || {}).corner || [], 'Corners')}${sel('bg', ((st.options || {}).bg || []).filter((x) => x !== 'photo'), 'Background')}</div><div id="prev"></div></div></div>`;
  $$('[data-k]', main).forEach((s2) => s2.onchange = () => { cur[s2.dataset.k] = s2.value; paint(); });
  paint();
}
export async function poppn(main) {
  if (!(S.boot && S.boot.flags && S.boot.flags.poppn)) { setMeta('Page not found'); main.innerHTML = '<div class="wrap sec narrow"><h1>This page isn\'t open yet</h1><p><a class="btn" href="/more">See everything on Wisconsin Outdoors</a></p></div>'; return; }
  setMeta('Need a website?', 'Popp\'N Productions member discounts.');
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Need a website?']])}<h1>Need a website?</h1><p>Popp'N Productions helps Wisconsin outdoor businesses with video, social media, websites and search (SEO). Wisconsin Outdoors partners get member discounts.</p>
   <div class="card pad stack"><b>What they do</b><ul><li>Promotional and event video</li><li>Social media setup and content</li><li>Websites and search visibility</li></ul><a class="btn pri" href="/feedback?kind=poppn">Ask about a discount</a></div>
   <div class="card pad stack" style="margin-top:12px"><h2 style="margin:0;font-size:20px">Wisconsin Outdoors member discounts</h2><div class="row" style="gap:10px">${[['25% off', 'Growth businesses'], ['15% off', 'Starter businesses'], ['10% off', 'Free listings']].map(([a, b]) => `<div class="card pad" style="flex:1;min-width:120px;text-align:center"><b style="font-size:22px;color:var(--blaze)">${a}</b><div class="small">${b}</div></div>`).join('')}</div><span class="small mute">Mention your Wisconsin Outdoors account number (it starts with WO-) when you ask.</span></div><p class="small mute">A Growth micro-site on Wisconsin Outdoors is a great start if you don't have a website yet. <a href="/pricing">See plans</a>.</p></div>`;
}
export async function fbpost(main) {
  setMeta('Share a post on Facebook', 'Send a post for the Wisconsin Outdoors Facebook page.');
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Share a post on Facebook']])}<h1>Share a post on the Wisconsin Outdoors Facebook page</h1><p>Community posts (a catch, a lost-and-found, a free event) are free. Business promotion is $25 per post (labeled sponsored).</p>
   <form id="fbf" class="card pad stack"><label class="f">Kind<select class="field" name="post_kind"><option>Community post (free)</option><option>Business promotion ($25, invoiced after approval)</option></select></label><label class="f">Post text<textarea class="field" name="post_text" required maxlength="1500"></textarea></label><label class="f">Link (optional)<input class="field" name="link" type="url"></label><label class="f">Your name<input class="field" name="name" required></label><label class="f">Email<input class="field" type="email" name="email" required></label>
   <label class="check"><input type="checkbox" name="consent_rights" required> I own or have permission to share everything in this post.</label><label class="check"><input type="checkbox" name="consent_use" required> Wisconsin Outdoors may post it on its Facebook page and website.</label><label class="f">Type your full name as your signature<input class="field" name="signature" required></label><button class="btn pri">Send</button><p class="err" id="fbe"></p></form></div>`;
  $('#fbf').onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); const j = await api('/api/submit', { method: 'POST', body: { kind: 'fbpost', fields: { ...f, consent_rights: String(f.consent_rights), consent_use: String(f.consent_use) } } }); if (j.ok) $('#fbf').outerHTML = '<div class="card pad okmsg">Thank you! A person checks every post before it goes on Facebook.</div>'; else $('#fbe').textContent = j.error; };
}
