// More, About, Feedback/contact, Policies (production wording, unchanged), owner-made pages, offline.
import { $, esc, attr, S, api, ICON, setMeta, formData, toast, fundCard } from './app.js';
import { crumbs } from './ui.js';

const paras = (t) => String(t || '').split(/\n\s*\n/).map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('');
export async function more(main) {
  setMeta('More', 'Everything on Wisconsin Outdoors.');
  const G = [['Discover', [['Explore', '/explore', 'north'], ['Maps', '/maps', 'map'], ['Events', '/events', 'events'], ['Directory', '/directory', 'dir'], ['Search', '/search', 'search']]],
    ['Plan', [['Free tools', '/tools', 'tools'], ['Road-trip planner', '/tools/road-trip', 'map'], ['Conditions', '/tools/conditions', 'sun'], ['Packing list', '/tools/packing', 'pack'], ['DNR & licensing', '/dnr-licensing', 'rules']]],
    ['Community', [['Community', '/community', 'post'], ['Forums', '/forums', 'msg'], ['Kids & Families', '/kids', 'kids'], ['Veterans', '/veterans', 'flag'], ['Volunteer', '/volunteer', 'heart'], ['BuckFever', '/buckfever', 'hunt'], ['Live Hub', '/live', 'live'], ['Badges', '/badges', 'award'], ['Games', '/games', 'games']]],
    ['Businesses', [['Plans & pricing', '/pricing', 'biz'], ['Add a business', '/add-business', 'biz'], ['Claim a listing', '/claim', 'check'], ['Founding Partners', '/founding-partners', 'award'], ['Business of the Month', '/business-of-the-month', 'award'], ['Advertise', '/advertise', 'flag'], ['Sponsors', '/sponsors', 'heart'], ['Shop', '/shop', 'shop'], ['Creators & podcasts', '/creators', 'live'], ['Samples', '/samples', 'book'], ...(S.boot && S.boot.flags && S.boot.flags.poppn ? [['Need a website?', '/poppn-productions', 'tools']] : []), ['Post on our Facebook', '/facebook-post', 'share']]],
    ['About', [['About', '/about', 'book'], ['Supporters', '/supporters', 'heart'], ['Feedback & contact', '/feedback', 'msg'], ['Policies', '/legal', 'rules']]]];
  const c = S.cms.more || {};
  main.innerHTML = `<div class="wrap sec">${crumbs([['More']])}<h1>${esc(c.title || 'More')}</h1>${c.body ? paras(c.body) : ''}${G.map(([g, L]) => `<section class="sec" style="padding-bottom:4px"><h2 style="font-size:20px">${g}</h2><div class="toolgrid">${L.map(([t, h, i]) => `<a class="card tool" href="${h}"><span class="ic">${ICON[i] || ''}</span><span><b>${esc(t)}</b></span></a>`).join('')}</div></section>`).join('')}
   ${((S.cms.pages || {}).items || []).filter((p) => p.on !== false).length ? `<section class="sec"><h2 style="font-size:20px">Pages</h2><div class="toolgrid">${S.cms.pages.items.filter((p) => p.on !== false).map((p) => `<a class="card tool" href="/p/${attr(p.slug)}"><b>${esc(p.title)}</b></a>`).join('')}</div></section>` : ''}</div>`;
}
export async function about(main) {
  const c = S.cms.about || {};
  setMeta('About', 'About Wisconsin Outdoors.');
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['About']])}<h1>${esc(c.title || 'About Wisconsin Outdoors')}</h1>${c.body ? paras(c.body) : `
   <p class="fhp" style="font-size:34px">Fish. Hunt. Play.</p>
   <p style="font-size:1.2rem">Wisconsin Outdoors is a growing statewide community and discovery platform for everything outdoors in Wisconsin, and everyone is invited.</p>
   <p>The goal is to make it easier for people to find places to go, things to do, local businesses to support, events to attend, and other people who share their interests. From fishing, hunting, camping, hiking, paddling, boating, trails, parks, wildlife and winter recreation to family activities and new outdoor experiences, Wisconsin Outdoors is being built as one home for the state's outdoor community.</p>
   <p>A major part of the vision is expanding access. Wisconsin Outdoors especially cares about helping children, veterans, people with disabilities or special needs, inner-city families, and anyone who may not have had someone to take them fishing, hunting, camping or exploring. The platform will also recognize the people, organizations and businesses already doing good work in Wisconsin's outdoor communities.</p>
   <p>Wisconsin Outdoors is still growing. Community participation, local knowledge, responsible businesses and honest feedback will help shape what it becomes.</p>
   <p><b>Everything outdoors in Wisconsin. Everyone is invited.</b></p>
   <figure style="margin:0 0 14px"><img src="/img/owner/owner-9.jpg" alt="Sunset over a Wisconsin marsh" style="width:100%;border-radius:14px;display:block"><figcaption class="small mute">Photo: Wisconsin Outdoors</figcaption></figure>
   ${fundCard()}
   <h2>What we stand for</h2><ul><li>Wisconsin first: local places, local businesses, local people.</li><li>Safe and kind: a person reviews reports, and kids are protected.</li><li>Honest: paid spots are labeled, and official DNR rules always come first.</li><li>Your data is not for sale.</li></ul>`}
   <p><a class="btn pri" href="/join">Join free</a> <a class="btn" href="/directory">Browse the directory</a> <a class="btn" href="/maps">Explore the maps</a> <a class="btn ghost" href="/feedback">Contact us</a> <a class="btn ghost" href="/supporters">Our supporters</a></p></div>`;
}
export async function feedback(main) {
  setMeta('Feedback and contact', 'Tell Wisconsin Outdoors what to fix or add.');
  const q = new URLSearchParams(location.search);
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Feedback & contact']])}<h1>Feedback &amp; contact</h1><p>Found something broken, want something added, or have a question? Every message is read. We answer online (email), not by phone.</p>
   <form id="ff" class="card pad stack"><label class="f">What's it about?<select class="field" name="topic">${['Something is broken', 'Idea or request', 'A listing', 'Business of the Month nomination', 'Advertising or sponsorship', 'Privacy or safety', 'Other'].map((t) => `<option>${t}</option>`).join('')}</select></label>
    <label class="f">Message<textarea class="field" name="message" required maxlength="4000" rows="6">${q.get('about') ? 'About listing ' + esc(q.get('about')) + ': ' : ''}</textarea></label>
    <label class="f">Your name (optional)<input class="field" name="name"></label><label class="f">Email (so we can answer)<input class="field" type="email" name="email"></label>
    <input type="hidden" name="page" value="${attr(document.referrer || '')}"><input type="text" name="website_confirm" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
    <button class="btn pri">Send</button><p class="err" id="fe" role="alert"></p></form></div>`;
  $('#ff').onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); const j = await api('/api/submit', { method: 'POST', body: { kind: 'feedback', website_confirm: f.website_confirm, fields: f } }); if (j.ok) $('#ff').outerHTML = '<div class="card pad okmsg">Thank you! Your message was sent.</div>'; else $('#fe').textContent = j.error; };
}
let LEGAL = null;
const LMAP = { terms: 'terms', privacy: 'privacy', guidelines: 'guidelines', 'listing-rules': 'listing-rules', events: 'event-policy', 'event-policy': 'event-policy', refunds: 'refund-policy', 'refund-policy': 'refund-policy', ads: 'ad-disclosure', 'ad-disclosure': 'ad-disclosure', copyright: 'copyright' };
export async function legal(main, which) {
  if (!LEGAL) { try { LEGAL = await (await fetch('/app/legal.json')).json(); } catch { LEGAL = {}; } }
  const key = LMAP[which];
  if (!which || !key || !LEGAL[key]) {
    setMeta('Policies', 'Wisconsin Outdoors policies.');
    main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Policies']])}<h1>Policies</h1><div class="stack">${Object.entries(LMAP).filter(([k, v], i, a) => a.findIndex((x) => x[1] === v) === i).map(([k, v]) => LEGAL[v] ? `<a class="card pad" href="/legal/${k}" style="display:block;text-decoration:none;color:inherit"><b>${esc(LEGAL[v][0])}</b></a>` : '').join('')}</div></div>`;
    return;
  }
  const [title, secs] = LEGAL[key];
  setMeta(title, '');
  main.innerHTML = `<div class="wrap sec narrow prose">${crumbs([['Policies', '/legal'], [title]])}<h1>${esc(title)}</h1>${secs.map(([h, t]) => `<h2 style="font-size:20px">${esc(h)}</h2>${paras(t)}`).join('')}</div>`;
}
export async function page(main, slug) {
  const p = ((S.cms.pages || {}).items || []).find((x) => x.slug === slug && x.on !== false);
  if (!p) { main.innerHTML = '<div class="wrap sec narrow"><h1>Page not found</h1><a class="btn" href="/more">More</a></div>'; return; }
  setMeta(p.title, String(p.body).slice(0, 150));
  main.innerHTML = `<div class="wrap sec narrow prose">${crumbs([['More', '/more'], [p.title]])}<h1>${esc(p.title)}</h1>${paras(p.body)}</div>`;
}
export async function offline(main) {
  setMeta('Offline', '');
  main.innerHTML = `<div class="wrap sec narrow"><h1>You're offline</h1><p>No signal right now. Pages you opened before still work, and anything you typed stays saved on this device.</p><a class="btn pri" href="/">Try again</a></div>`;
}
