// Log in, join, password reset, email check, member dashboard, owner page editor (limits by plan), Shop products,
// notification and privacy settings, and the parent/guardian area (permissions + face-blur editor).
import { $, $$, esc, attr, S, api, ICON, setMeta, toast, sheet, closeSheet, formData, countyOptions, media, go, me, boot, store, money } from './app.js';
import { crumbs, empty } from './ui.js';
import { shrink, upload } from './v-social.js';
import { FEAT } from './v-biz.js';

const next = () => { const n = new URLSearchParams(location.search).get('next') || '/account'; return /^\/[a-z0-9/_?=&.-]*$/i.test(n) && !n.startsWith('//') ? n : '/account'; };
const pwHelp = 'At least 10 characters. A short sentence works well.';

export async function login(main) {
  setMeta('Log in', '');
  main.innerHTML = `<div class="wrap sec narrow" style="max-width:480px"><h1>Log in</h1><form id="lf" class="card pad stack">
   <label class="f">Email<input class="field" type="email" name="email" required autocomplete="email"></label>
   <label class="f">Password<input class="field" type="password" name="password" required autocomplete="current-password"></label>
   <button class="btn pri">Log in</button><p class="err" id="le" role="alert"></p><p class="small"><a href="/forgot">Forgot your password?</a> · <a href="/join">Join free</a></p></form></div>`;
  $('#lf').onsubmit = async (e) => {
    e.preventDefault(); const j = await api('/api/login', { method: 'POST', body: formData(e.target) });
    if (j.ok) { await me(true); toast('Welcome back'); go(S.me && S.me.must_change_password ? '/account/password' : next(), { replace: true }); } else $('#le').textContent = j.error || 'That didn\'t work.';
  };
}
export async function join(main) {
  setMeta('Join Wisconsin Outdoors', 'Join free.');
  const q = new URLSearchParams(location.search);
  let type = q.get('type') || 'member'; const plan = q.get('plan') || '';
  const P = (S.boot && S.boot.plans) || {}, p = P[plan];
  const F = (S.boot && S.boot.founding) || { taken: 0, cap: 50 };
  main.innerHTML = `<div class="wrap sec narrow"><h1>Join Wisconsin Outdoors</h1>
   <div class="chips" role="group" aria-label="I am joining as">${[['member', 'Community member'], ['business', 'Business'], ['nonprofit', 'Nonprofit / club'], ['creator', 'Creator'], ['podcast', 'Podcast']].map(([k, t]) => `<a class="chip ${k === type ? 'on' : ''}" href="/join?type=${k}">${t}</a>`).join('')}</div>
   ${p ? `<div class="card pad" style="margin-top:12px"><b>Plan: ${esc(p.name)}</b> · ${p.cents ? (p.founder && F.taken < F.cap ? `${money(p.founder)}/mo Founding Partner rate (regular ${money(p.cents)})` : money(p.cents) + '/mo') : 'Free'} <a class="small" href="/pricing">change</a><ul class="small" style="margin:6px 0 0;padding-left:18px">${FEAT(p).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
   <form id="jf" class="card pad stack" style="margin-top:12px">
    <label class="f">${type === 'member' ? 'Your name' : type === 'business' ? 'Business name' : type === 'nonprofit' ? 'Organization name' : 'Name of your channel or show'}<input class="field" name="name" required maxlength="160"></label>
    <label class="f">Email<input class="field" type="email" name="email" required autocomplete="email"></label>
    <label class="f">Password<input class="field" type="password" name="password" required minlength="10" autocomplete="new-password" aria-describedby="pwh"><span class="hint" id="pwh">${pwHelp}</span></label>
    <label class="f">County<select class="field" name="county" required>${countyOptions('', 'Pick your county')}<option>Outside Wisconsin</option>${type === 'business' ? '<option>Out of state</option>' : ''}</select></label>
    <label class="f" id="stf" hidden>State (2 letters)<input class="field" name="state" maxlength="2"></label>
    ${type !== 'member' ? `<label class="f">Town<input class="field" name="city"></label>` : ''}
    ${type === 'business' ? `<label class="f">Category<input class="field" name="category" list="cats"><datalist id="cats">${['Bait & tackle', 'Boats & marinas', 'Camping & RV', 'Cabins & lodging', 'Fishing guides', 'Hunting & archery', 'Outdoor gear', 'Restaurants & supper clubs', 'Kayak & canoe', 'Taxidermy'].map((c) => `<option>${c}</option>`).join('')}</datalist></label>` : ''}
    ${type !== 'member' ? `<label class="f">Short description<textarea class="field" name="description" maxlength="1500"></textarea></label>` : ''}
    <label class="check"><input type="checkbox" name="age18" required> I am 18 or older. (Kids can play the games without an account; parents share kids' achievements.)</label>
    <label class="check"><input type="checkbox" name="agree_terms" required> I agree to the <a href="/legal/terms" target="_blank">Terms</a> and <a href="/legal/privacy" target="_blank">Privacy Policy</a>.</label>
    <label class="check"><input type="checkbox" name="agree_rules" required> I'll follow the <a href="/legal/guidelines" target="_blank">community guidelines</a>${type !== 'member' ? ' and <a href="/legal/listing-rules" target="_blank">listing rules</a>' : ''}.</label>
    ${p && p.cents ? `<label class="f">Billing<select class="field" name="cycle"><option value="month">Monthly</option>${p.yearFounder || p.yearRegular ? '<option value="year">Yearly</option>' : ''}</select></label><label class="check"><input type="checkbox" name="billing_ok" required> I understand: December is a testing month, no subscription invoices go out before January 1, 2027, and nothing is charged without my agreement. Payment is by invoice.</label>` : ''}
    <input type="text" name="website_confirm" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
    <button class="btn pri">Create my account</button><p class="err" id="je" role="alert"></p></form></div>`;
  $('[name=county]').onchange = (e) => { $('#stf').hidden = !/outside|out of state/i.test(e.target.value); };
  $('#jf').onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target);
    const body = { type, plan: plan || (type === 'member' ? 'member' : type === 'nonprofit' ? 'nonprofit' : 'free'), password: f.password, agree_terms: f.agree_terms, agree_rules: f.agree_rules, age18: f.age18, cycle: f.cycle, billing_ok: f.billing_ok, website_confirm: f.website_confirm, fields: f };
    delete body.fields.password;
    const j = await api('/api/register', { method: 'POST', body });
    if (j.ok) { await me(true); main.innerHTML = `<div class="wrap sec narrow"><div class="card pad okmsg"><h1>Welcome!</h1><p>Your member number is <b>${esc(j.number || '')}</b>.${j.message ? ' ' + esc(j.message) : ''}</p><div class="row"><a class="btn pri" href="/account">My account</a><a class="btn" href="/community">Community</a></div></div></div>`; }
    else $('#je').textContent = j.error;
  };
}
export async function forgot(main) {
  setMeta('Reset your password', '');
  main.innerHTML = `<div class="wrap sec narrow" style="max-width:480px"><h1>Reset your password</h1><form id="ff" class="card pad stack"><label class="f">Your email<input class="field" type="email" name="email" required autocomplete="email"></label><button class="btn pri">Email me a reset link</button><p class="small mute">For your safety we never show whether an email has an account. Check your inbox and spam folder.</p><p class="err" id="fe"></p></form></div>`;
  $('#ff').onsubmit = async (e) => { e.preventDefault(); const j = await api('/api/password/forgot', { method: 'POST', body: formData(e.target) }); if (j.ok) $('#ff').outerHTML = `<div class="card pad okmsg">${esc(j.message || 'If that email has an account, a reset link is on its way. It works for a short time.')}</div>`; else $('#fe').textContent = j.error; };
}
export async function reset(main) {
  setMeta('Choose a new password', '');
  const t = new URLSearchParams(location.search).get('t') || new URLSearchParams(location.search).get('token') || '';
  main.innerHTML = `<div class="wrap sec narrow" style="max-width:480px"><h1>Choose a new password</h1><form id="rf" class="card pad stack"><label class="f">New password<input class="field" type="password" name="password" required minlength="10" autocomplete="new-password"><span class="hint">${pwHelp}</span></label><label class="f">Type it again<input class="field" type="password" name="confirm" required autocomplete="new-password"></label><button class="btn pri">Save new password</button><p class="err" id="re"></p></form></div>`;
  $('#rf').onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); if (f.password !== f.confirm) { $('#re').textContent = 'The two passwords don\'t match.'; return; } const j = await api('/api/password/reset', { method: 'POST', body: { token: t, password: f.password, confirm: f.confirm } }); if (j.ok) { toast('Password saved. Please log in.'); go('/login'); } else $('#re').textContent = j.error; };
}
export async function verify(main) {
  const t = new URLSearchParams(location.search).get('t') || '';
  const j = await api('/api/verify-email', { method: 'POST', body: { token: t } });
  main.innerHTML = `<div class="wrap sec narrow"><h1>${j.ok ? 'Email confirmed' : 'That link didn\'t work'}</h1><p>${esc(j.ok ? 'Thank you!' : j.error || 'It may have expired. Log in and send a new one from My account.')}</p><a class="btn pri" href="/account">My account</a></div>`;
}

// ---------- dashboard ----------
export async function dashboard(main) {
  setMeta('My account', '');
  await me(true); const a = S.me;
  if (!a) { go('/login?next=/account', { replace: true }); return; }
  const hasPage = !!a.listing_id;
  main.innerHTML = `<div class="wrap sec">${crumbs([['My account']])}<h1>Hi, ${esc(String(a.name).split(' ')[0])}</h1>
   <p class="mute">Member ${esc(a.number)} · ${esc(a.plan_name || '')}${a.founding ? ' · Founding Partner #' + esc(a.founding_no) : ''}${a.email_verified ? '' : ' · <b>email not confirmed</b>'}</p>
   ${a.must_change_password ? '<div class="card pad" style="border-color:var(--blaze)"><b>Please choose your own password.</b> <a class="btn sm pri" href="/account/password">Change password</a></div>' : ''}
   <div class="toolgrid" style="margin-top:14px">
    ${hasPage ? `<a class="card tool" href="/account/listing"><span class="ic">${ICON.biz}</span><span><b>My page</b><br><span class="small mute">Edit everything your plan includes</span></span></a><a class="card tool" href="/account/products"><span class="ic">${ICON.shop}</span><span><b>Shop products</b><br><span class="small mute">Add product cards</span></span></a>` : ''}
    <a class="card tool" href="/community/new"><span class="ic">${ICON.post}</span><span><b>New post</b></span></a>
    <a class="card tool" href="/messages"><span class="ic">${ICON.msg}</span><span><b>Messages</b></span></a>
    <a class="card tool" href="/account/saved"><span class="ic">${ICON.save}</span><span><b>Saved</b></span></a>
    <a class="card tool" href="/tools/trips"><span class="ic">${ICON.map}</span><span><b>My trips</b></span></a>
    <a class="card tool" href="/guardian"><span class="ic">${ICON.kids}</span><span><b>Parent / guardian</b><br><span class="small mute">Share kids' achievements safely</span></span></a>
    <a class="card tool" href="/account/profile"><span class="ic">${ICON.user}</span><span><b>Profile &amp; privacy</b></span></a>
    <a class="card tool" href="/account/notifications"><span class="ic">${ICON.bell}</span><span><b>Notifications</b></span></a>
    <a class="card tool" href="/account/password"><span class="ic">${ICON.check}</span><span><b>Password</b></span></a>
   </div><p style="margin-top:18px"><button class="btn ghost" id="lo">Log out</button></p></div>`;
  $('#lo').onclick = async () => { await api('/api/logout', { method: 'POST', body: {} }); await me(true); toast('Logged out'); go('/'); };
}
export async function section(main, which) {
  await me(true); if (!S.me) { go('/login?next=' + encodeURIComponent(location.pathname), { replace: true }); return; }
  const f = SECTIONS[which]; if (!f) { main.innerHTML = '<div class="wrap sec"><h1>Not found</h1></div>'; return; }
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['My account', '/account'], [f.t]])}<h1>${esc(f.t)}</h1><div id="sec"></div></div>`; setMeta(f.t, '');
  await f.run($('#sec'));
}
const SECTIONS = {
  password: { t: 'Change password', async run(box) {
    box.innerHTML = `<form id="pf" class="card pad stack"><label class="f">Current password<input class="field" type="password" name="current" required autocomplete="current-password"></label><label class="f">New password<input class="field" type="password" name="password" required minlength="10" autocomplete="new-password"><span class="hint">${pwHelp}</span></label><button class="btn pri">Save</button><p class="err" id="pe"></p></form>`;
    $('#pf').onsubmit = async (e) => { e.preventDefault(); const j = await api('/api/me/password', { method: 'POST', body: formData(e.target) }); if (j.ok) { toast('Password changed'); go('/account'); } else $('#pe').textContent = j.error; };
  } },
  profile: { t: 'Profile & privacy', async run(box) {
    const s = await api('/api/me/social'); const a = S.me, x = (s.ok && s.settings) || s;
    box.innerHTML = `<form id="sf" class="card pad stack"><label class="f">Bio<textarea class="field" name="bio" maxlength="300">${esc(x.bio || '')}</textarea></label>
     <label class="f">Who can message you<select class="field" name="dm_privacy">${[['everyone', 'Members'], ['following', 'People I follow'], ['nobody', 'Nobody']].map(([k, t]) => `<option value="${k}" ${x.dm_privacy === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
     <label class="check"><input type="checkbox" name="approve_follows" ${x.approve_follows ? 'checked' : ''}> I approve new followers</label><button class="btn pri">Save</button></form>
     <form id="lf" class="card pad stack" style="margin-top:12px"><h2 style="font-size:19px">Location</h2><label class="f">County<select class="field" name="county">${countyOptions(a.county || '', 'Pick')}</select></label><label class="f">Town (optional)<input class="field" name="town" value="${attr(a.town || '')}"></label><label class="check"><input type="checkbox" name="show_location" ${a.show_location ? 'checked' : ''}> Show my county on my posts and profile</label><button class="btn pri">Save</button></form>`;
    $('#sf').onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); const j = await api('/api/me/social', { method: 'PATCH', body: f }); toast(j.ok ? 'Saved' : j.error); };
    $('#lf').onsubmit = async (e) => { e.preventDefault(); const j = await api('/api/me/privacy', { method: 'PATCH', body: formData(e.target) }); toast(j.ok ? 'Saved' : j.error); };
  } },
  notifications: { t: 'Notifications', async run(box) {
    const s = await api('/api/me/social'); const prefs = (s.ok && (s.notify_prefs || (s.settings && s.settings.notify_prefs))) || {}; const kinds = s.notify_kinds || { replies: 'Replies', mentions: 'Mentions', follows: 'Followers', reactions: 'Reactions', messages: 'Messages', requests: 'Message requests', business: 'Business inquiries' };
    box.innerHTML = `<form id="nf" class="card pad stack">${Object.entries(kinds).map(([k, t]) => `<label class="check"><input type="checkbox" name="${k}" ${prefs[k] !== false ? 'checked' : ''}> ${esc(t)}</label>`).join('')}<button class="btn pri">Save</button></form>`;
    $('#nf').onsubmit = async (e) => { e.preventDefault(); const j = await api('/api/me/social', { method: 'PATCH', body: { notify_prefs: formData(e.target) } }); toast(j.ok ? 'Saved' : j.error); };
  } },
  saved: { t: 'Saved', async run(box) {
    const j = await api('/api/me/saved'); const I = (j.ok && j.items) || [];
    const href = (x) => ({ listing: '/business/' + x.object_id.replace(/^wo-/, ''), event: '/events/' + x.object_id, post: '/post/' + x.object_id, place: '/maps?place=' + x.object_id, product: '/shop/list' })[x.object_type] || '/';
    box.innerHTML = I.length ? `<div class="stack">${I.map((x) => `<a class="card pad" href="${attr(href(x))}" style="display:block;text-decoration:none;color:inherit"><span class="tag">${esc(x.object_type)}</span> <b>${esc(x.label || x.object_id)}</b></a>`).join('')}</div>` : empty('Nothing saved yet. Tap the bookmark on businesses, events, places and posts.');
  } },
  listing: { t: 'My page', async run(box) { return ownerEditor(box); } },
  products: { t: 'Shop products', async run(box) { return products(box); } },
};

// ---------- owner page editor (the server enforces every limit; this shows them) ----------
async function ownerEditor(box) {
  const j = await api('/api/me/listing');
  if (!j.ok) { box.innerHTML = `<p class="err">${esc(j.error)}</p>`; return; }
  const L = j.listing, lim = j.limits, used = j.used;
  const gal = [...(L.gallery || [])];
  box.innerHTML = `<div class="card pad"><b>${esc(j.planName)}</b>${j.planActive ? '' : ' · <span class="tag un">Plan starts after billing begins; until then your page shows at the free level</span>'}<br><span class="small mute">Your plan: logo + ${lim.gallery} photos · ${lim.links} links · ${lim.videos} video · ${lim.products} products. Changes are checked before they show.</span>
    <p class="small"><a href="/business/${attr(L.slug || L.id)}">See my public page</a>${L.review ? ' · ' + esc(L.review) : ''}</p></div>
   <form id="of" class="card pad stack" style="margin-top:12px">
    <label class="f">Tagline (one line)<input class="field" name="tagline" maxlength="120" value="${attr(L.tagline || '')}"></label>
    <label class="f">About<textarea class="field" name="description" maxlength="1500" rows="6">${esc(L.description || '')}</textarea></label>
    <div class="two"><label class="f">Phone<input class="field" name="phone" value="${attr(L.phone || '')}"></label><label class="f">Town<input class="field" name="town" value="${attr(L.town || '')}"></label></div>
    <label class="f">Street address<input class="field" name="address" value="${attr(L.address || '')}"></label>
    <label class="f">Map pin<select class="field" name="map_pin">${[['exact', 'Exact spot'], ['area', 'General area only (home business)'], ['none', 'No pin']].map(([k, t]) => `<option value="${k}" ${L.map_pin === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
    <label class="f">Hours<input class="field" name="hours" value="${attr(typeof L.hours === 'string' ? L.hours : '')}" placeholder="Mon–Sat 6am–6pm"></label>
    <label class="f">Website<input class="field" name="website" type="url" value="${attr(L.website || '')}"></label><label class="f">Facebook<input class="field" name="facebook" type="url" value="${attr(L.facebook || '')}"></label>
    <label class="f">More links (one per line, up to ${Math.max(0, lim.links - 2)})<textarea class="field" name="links">${esc((L.links || []).join('\n'))}</textarea></label>
    ${lim.videos ? `<label class="f">Video link (YouTube, Vimeo or Facebook)<input class="field" name="videos" value="${attr((L.videos || [])[0] || '')}"></label>` : ''}
    <h3>Logo and photos</h3><div class="row"><span>Logo:</span>${L.logo_media_id ? `<img src="${media(L.logo_media_id)}" alt="Current logo" style="height:60px;border-radius:8px">` : '<span class="mute">none</span>'}<label class="btn sm">Change logo<input type="file" accept="image/*" id="lg" hidden></label></div>
    <div class="gal" id="gl">${gal.map((id, i) => `<div><img src="${media(id)}" alt="Photo ${i + 1}"><button type="button" class="btn sm ghost" data-rm="${i}">Remove</button></div>`).join('')}</div>
    ${gal.length < lim.gallery ? `<label class="btn sm">Add photos<input type="file" accept="image/*" id="ph" multiple hidden></label>` : `<p class="small mute">Your plan's photo limit is reached.</p>`}
    ${j.growth ? `<h3>Look</h3><div class="two"><label class="f">Style<select class="field" name="template">${Object.entries(j.templates).map(([k, t]) => `<option value="${k}" ${L.template === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label><label class="f">Accent color<select class="field" name="theme">${Object.keys(j.themes).map((k) => `<option ${L.theme === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label></div>
      <div class="two"><label class="f">Fonts<select class="field" id="sfont">${j.styleOptions.font.map((k) => `<option ${(L.style || {}).font === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label><label class="f">Background<select class="field" id="sbg">${j.styleOptions.bg.filter((x) => x !== 'photo').map((k) => `<option ${(L.style || {}).bg === k ? 'selected' : ''}>${k}</option>`).join('')}</select></label></div>` : ''}
    <button class="btn pri">Save changes</button><p class="err" id="oe" role="alert"></p></form>`;
  let logo = L.logo_media_id;
  $('#lg').onchange = async (e) => { try { const r = await upload(await shrink(e.target.files[0], 800)); logo = r.id; toast('Logo added. Save to keep it.'); } catch (err) { toast(err.message); } };
  const ph = $('#ph'); if (ph) ph.onchange = async (e) => { for (const f of [...e.target.files].slice(0, lim.gallery - gal.length)) { try { const r = await upload(await shrink(f)); gal.push(r.id); } catch (err) { toast(err.message); } } toast('Photos added. Save to keep them.'); };
  $$('[data-rm]', box).forEach((b) => b.onclick = () => { gal.splice(Number(b.dataset.rm), 1); b.parentElement.remove(); });
  $('#of').onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target);
    const body = { tagline: f.tagline, description: f.description, phone: f.phone, town: f.town, address: f.address, map_pin: f.map_pin, hours: f.hours, website: f.website, facebook: f.facebook,
      links: (f.links || '').split('\n').map((x) => x.trim()).filter(Boolean), gallery: gal, logo_media_id: logo };
    if (lim.videos) body.videos = f.videos ? [f.videos] : [];
    if (j.growth) { body.template = f.template; body.theme = f.theme; body.style = { ...(L.style || {}), font: $('#sfont').value, bg: $('#sbg').value }; }
    const r = await api('/api/me/listing', { method: 'PATCH', body });
    if (r.ok) { toast(r.message || 'Saved'); boot(true); } else $('#oe').textContent = r.error;
  };
}
async function products(box) {
  const j = await api('/api/me/products');
  if (!j.ok) { box.innerHTML = `<p class="err">${esc(j.error)}</p>`; return; }
  const room = j.included + j.addonMax, used = j.products.length;
  box.innerHTML = `<div class="card pad"><b>${j.included} product cards included</b>${j.addonMax ? ` · up to ${j.addonMax} more as add-ons at ${money(j.addonCents)}/month each (added to your invoice)` : ''}.<br><span class="small mute">Buyers go to your own link. Wisconsin Outdoors never holds your money, ships or handles refunds.</span></div>
   <div class="stack" style="margin-top:12px">${j.products.map((p) => `<div class="card pad row" style="justify-content:space-between"><div>${p.image_media_id ? `<img src="${media(p.image_media_id)}" alt="" style="height:50px;border-radius:6px;vertical-align:middle">` : ''} <b>${esc(p.name)}</b> ${esc(p.price_text || '')} <span class="tag">${esc(p.status)}</span>${p.addon ? ' <span class="tag">add-on</span>' : ''}</div><button class="btn sm ghost" data-del="${attr(p.id)}">Remove</button></div>`).join('')}</div>
   ${used < room ? `<form id="pf" class="card pad stack" style="margin-top:12px"><h2 style="font-size:19px">Add a product</h2><label class="f">Name<input class="field" name="name" required maxlength="80"></label><label class="f">Price (or "contact seller")<input class="field" name="price_text" maxlength="40"></label><label class="f">Short description<textarea class="field" name="description" maxlength="600"></textarea></label><label class="f">Link where people buy it<input class="field" type="url" name="link" required></label><label class="f">Photo<input class="field" type="file" accept="image/*" id="pp"></label><button class="btn pri">Add product${used >= j.included ? ' (add-on)' : ''}</button><p class="err" id="pe"></p></form>` : `<p class="mute">You've used all ${room} product cards your plan allows.${j.addonMax === 2 ? ' Upgrade to Growth for more.' : ''}</p>`}`;
  $$('[data-del]', box).forEach((b) => b.onclick = async () => { const r = await api('/api/me/products/' + b.dataset.del, { method: 'DELETE' }); if (r.ok) products(box); else toast(r.error); });
  const f = $('#pf'); if (f) f.onsubmit = async (e) => {
    e.preventDefault(); const d = formData(e.target); const file = $('#pp').files[0];
    try { if (file) d.image_media_id = (await upload(await shrink(file, 1200))).id; } catch (err) { $('#pe').textContent = err.message; return; }
    const r = await api('/api/me/products', { method: 'POST', body: d }); if (r.ok) { toast(r.note); products(box); } else $('#pe').textContent = r.error;
  };
}

// ---------- parent / guardian ----------
export async function guardian(main) {
  setMeta('Parent / guardian', 'Share your child\'s outdoor achievements safely.');
  await me(true);
  if (!S.me) { main.innerHTML = `<div class="wrap sec narrow"><h1>Parent / guardian</h1><p>Parents and legal guardians (18+) share kids' achievements from their own account. Kids never need an account.</p><a class="btn pri" href="/login?next=/guardian">Log in</a> <a class="btn" href="/join">Join free</a></div>`; return; }
  const j = await api('/api/guardian'); if (!j.ok) { main.innerHTML = `<div class="wrap sec"><p class="err">${esc(j.error)}</p></div>`; return; }
  const P = j.perms;
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Kids & Families', '/kids'], ['Parent / guardian']])}<h1>Parent / guardian</h1>
   <div class="card pad promise">Everything starts <b>off</b>. You choose exactly what can be shared, and a person checks every form and every submission. You can change or withdraw permission any time; withdrawing hides everything for that child right away.</div>
   <h2 style="margin-top:16px">Your children</h2><div class="stack">${j.consents.map((c) => `<div class="card pad"><b>${esc(c.child_first_name)}</b> (${c.age_band === 'under13' ? 'under 13' : '13–17'}) <span class="tag">${esc(c.status)}</span>
     <div class="small" style="margin:6px 0">${Object.keys(P).map((k) => `<label class="check"><input type="checkbox" data-c="${attr(c.id)}" data-k="${k}" ${c.permissions[k] ? 'checked' : ''} ${c.status === 'revoked' ? 'disabled' : ''}> ${esc(P[k])}</label>`).join('')}</div>
     ${c.status !== 'revoked' ? `<div class="row"><button class="btn sm" data-gsave="${attr(c.id)}">Save permissions</button><button class="btn sm pri" data-gshare="${attr(c.id)}" ${c.status === 'rejected' ? 'disabled' : ''}>Share an achievement</button><button class="btn sm danger" data-revoke="${attr(c.id)}">Withdraw all permission</button></div>` : ''}</div>`).join('') || '<p class="mute">No permission forms yet.</p>'}</div>
   <h2 style="margin-top:16px">New permission form</h2><form id="gf" class="card pad stack">
    <label class="f">Child's first name or nickname only<input class="field" name="child_first_name" required maxlength="30"></label>
    <label class="f">Age group<select class="field" name="age_band" required><option value="">Pick</option><option value="under13">Under 13</option><option value="13to17">13 to 17</option></select></label>
    <label class="f">Your relationship<select class="field" name="relationship"><option>Parent</option><option>Legal guardian</option></select></label>
    <fieldset class="stack" style="border:0;padding:0"><legend class="f">What may Wisconsin Outdoors do? (all off unless you check them)</legend>${Object.entries(P).map(([k, t]) => `<label class="check"><input type="checkbox" name="p_${k}"> ${esc(t)}</label>`).join('')}</fieldset>
    <label class="check"><input type="checkbox" name="adult" required> I am 18 or older.</label><label class="check"><input type="checkbox" name="guardian" required> I am this child's parent or legal guardian and may give this permission.</label>
    <label class="f">Type your full name to sign<input class="field" name="signed_name" required maxlength="120"></label>
    <p class="small mute">Form version ${esc(j.version)}. Your signed form is kept private; only Wisconsin Outdoors staff who review permissions can see it. We never ask for a Social Security number or ID documents.</p>
    <button class="btn pri">Sign and send</button><p class="err" id="ge" role="alert"></p></form></div>`;
  $('#gf').onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target); const permissions = {}; for (const k of Object.keys(P)) permissions[k] = !!f['p_' + k];
    const r = await api('/api/guardian/consents', { method: 'POST', body: { child_first_name: f.child_first_name, age_band: f.age_band, relationship: f.relationship, adult: f.adult, guardian: f.guardian, signed_name: f.signed_name, permissions } });
    if (r.ok) { toast(r.note); guardian(main); } else $('#ge').textContent = r.error;
  };
  $$('[data-gsave]', main).forEach((b) => b.onclick = async () => { const id = b.dataset.gsave, permissions = {}; $$(`[data-c="${id}"]`, main).forEach((c) => { permissions[c.dataset.k] = c.checked; }); const r = await api('/api/guardian/consents/' + id, { method: 'PATCH', body: { permissions } }); toast(r.ok ? r.note : r.error); });
  $$('[data-revoke]', main).forEach((b) => b.onclick = () => { const s = sheet(`<h2>Withdraw all permission?</h2><p>Everything shared for this child is hidden right away. This can't be undone from here; you can send a new form later.</p><div class="row"><button class="btn danger" id="yes">Withdraw</button><button class="btn" data-close>Cancel</button></div>`); $('#yes', s).onclick = async () => { closeSheet(); const r = await api('/api/guardian/consents/' + b.dataset.revoke, { method: 'PATCH', body: { revoke: true } }); toast(r.ok ? r.note : r.error); guardian(main); }; });
  $$('[data-gshare]', main).forEach((b) => b.onclick = () => shareKid(j.consents.find((c) => c.id === b.dataset.gshare)));
}
function shareKid(c) {
  const p = c.permissions;
  const s = sheet(`<h2>Share ${esc(c.child_first_name)}'s achievement</h2><form id="kf" class="stack"><label class="f">Kind<select class="field" name="kind"><option value="first-catch">First catch</option><option value="achievement">Outdoor achievement</option>${p.wall ? '<option value="wall">Kids Wall story</option>' : ''}</select></label>
   <label class="f">Title<input class="field" name="title" required maxlength="100" placeholder="First bluegill!"></label><label class="f">Story (no school, schedule or exact spot)<textarea class="field" name="story" maxlength="1500"></textarea></label>
   ${p.show_town ? '<label class="f">Town or area (optional, broad only)<input class="field" name="town" maxlength="60"></label>' : ''}
   ${p.show_photo ? `<label class="f">Photo<input class="field" type="file" accept="image/*" id="kp"></label><div id="blur"></div>` : '<p class="small mute">Photos are off for this child. Change permissions to add one.</p>'}
   <button class="btn pri" id="ks">Send for review</button><p class="err" id="ke"></p></form>`, { label: 'Share an achievement' });
  let edit = null;
  const kp = $('#kp', s); if (kp) kp.onchange = async (e) => { const f = e.target.files[0]; if (!f) return; edit = await blurEditor($('#blur', s), f, !p.show_face); };
  $('#kf', s).onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target); $('#ks', s).disabled = true;
    try {
      let original_media_id = null, public_media_id = null, faces_blurred = false;
      if (edit) {
        if (!p.show_face && !edit.confirmed()) throw new Error('Please blur every face and check the box to confirm.');
        original_media_id = (await upload(edit.original, '/api/upload/private')).id;
        public_media_id = (await upload(await edit.result())).id; faces_blurred = edit.count() > 0;
      }
      const r = await api('/api/guardian/submissions', { method: 'POST', body: { consent_id: c.id, ...f, original_media_id, public_media_id, faces_blurred } });
      if (r.ok) { closeSheet(); toast(r.note); } else throw new Error(r.error);
    } catch (err) { $('#ke', s).textContent = err.message; $('#ks', s).disabled = false; }
  };
}
// Face-blur editor: tap or drag to cover each face, adjust strength, preview, confirm. The public copy is re-drawn from pixels,
// which also removes location and other hidden photo data. The original stays private.
async function blurEditor(box, file, required) {
  const original = await shrink(file, 2000, 0.92);
  const img = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = URL.createObjectURL(original); });
  const W = img.width, H = img.height, boxes = []; let strength = 18, drag = null;
  box.innerHTML = `<p class="small"><b>Blur faces:</b> drag a box over each face (or tap to add a round blur). ${required ? 'Faces must be blurred for this child.' : 'Optional.'}</p>
   <canvas id="bc" style="width:100%;max-height:60vh;border-radius:10px;touch-action:none;background:#000" aria-label="Photo editor: drag to blur faces"></canvas>
   <div class="row"><label class="f" style="flex:1">Blur strength<input type="range" id="bs" min="8" max="40" value="18"></label><button type="button" class="btn sm" id="bu">Undo last</button></div>
   <label class="check"><input type="checkbox" id="bok"> I checked the preview: every face that should be hidden is blurred.</label>`;
  const cv = $('#bc', box), ctx = cv.getContext('2d'); cv.width = W; cv.height = H;
  const draw = () => {
    ctx.filter = 'none'; ctx.drawImage(img, 0, 0);
    for (const b of boxes) { const s2 = Math.max(4, Math.round(Math.min(b.w, b.h) * strength / 100)); const t = document.createElement('canvas'); t.width = Math.max(1, Math.round(b.w / s2)); t.height = Math.max(1, Math.round(b.h / s2)); const tc = t.getContext('2d'); tc.drawImage(img, b.x, b.y, b.w, b.h, 0, 0, t.width, t.height); ctx.imageSmoothingEnabled = false; ctx.drawImage(t, 0, 0, t.width, t.height, b.x, b.y, b.w, b.h); ctx.imageSmoothingEnabled = true; }
    if (drag) { ctx.strokeStyle = '#ff6a13'; ctx.lineWidth = Math.max(3, W / 300); ctx.strokeRect(drag.x, drag.y, drag.w, drag.h); }
  };
  const pt = (e) => { const r = cv.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height }; };
  cv.onpointerdown = (e) => { cv.setPointerCapture(e.pointerId); const p = pt(e); drag = { sx: p.x, sy: p.y, x: p.x, y: p.y, w: 0, h: 0 }; };
  cv.onpointermove = (e) => { if (!drag) return; const p = pt(e); drag.x = Math.min(drag.sx, p.x); drag.y = Math.min(drag.sy, p.y); drag.w = Math.abs(p.x - drag.sx); drag.h = Math.abs(p.y - drag.sy); draw(); };
  cv.onpointerup = () => { if (!drag) return; let b = drag; if (b.w < 12 || b.h < 12) { const r = Math.max(W, H) / 10; b = { x: Math.max(0, b.sx - r / 2), y: Math.max(0, b.sy - r / 2), w: r, h: r }; } boxes.push({ x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.w), h: Math.round(b.h) }); drag = null; draw(); $('#bok', box).checked = false; };
  $('#bs', box).oninput = (e) => { strength = Number(e.target.value); draw(); };
  $('#bu', box).onclick = () => { boxes.pop(); draw(); };
  draw();
  return { original, count: () => boxes.length, confirmed: () => boxes.length > 0 && $('#bok', box).checked, result: () => new Promise((res) => { drag = null; draw(); cv.toBlob(res, 'image/jpeg', 0.88); }) };
}
