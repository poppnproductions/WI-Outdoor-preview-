// Community feed, posting, profiles, messages, notifications, forums, Kids & Families (parent-controlled), veterans, volunteer,
// BuckFever and contests, trophy scoring basics, Live Hub, badges.
import { $, $$, esc, attr, S, api, ICON, setMeta, fmtDate, fmtTime, ago, store, toast, sheet, closeSheet, needLogin, formData, countyOptions, media, go, share, me, fundCard } from './app.js';
import { head, crumbs, empty, adSlot, eventCard, events } from './ui.js';

// Carried over unchanged from the live site (real records, shared with permission).
const KID_WALL = [
  { n: 'Anthony', age: 12, where: 'Florida', yr: 2023, what: 'Kept fishing and kept going through a really tough 2023. Proof that the outdoors heals.' },
  { n: 'Ashton', where: 'Ohio', what: 'Got a monster buck and was featured in hunting magazines for it. He heads out every season with his dad and sister.' },
];
const KID_NOTES = [
  { q: 'Wisconsin Outdoors not only voted but shared his post then messaged weeks later to see if he won or not. When they found out he lost they were so kind to make him a certificate and email it to me to have printed off and hanging by his 17 point. We are forever grateful for Wisconsin Outdoors. The person running the page seems like a really down to earth person and we need more people like that in this world.', by: 'Jessica H., Michigan · Facebook recommendation' },
  { q: 'A huge thank you to Wisconsin Outdoors for the support and achievement award. It really cheered me up.. thank you!!', by: 'A young angler, Michigan' },
];
const CATS = ['Fishing', 'Hunting', 'Trails & hiking', 'Paddling', 'Camping', 'Wildlife', 'Ice & snow', 'Family outdoors', 'Gear', 'Conservation', 'Other'];
const RX = [['like', '👍', 'Like'], ['nice', '🎣', 'Nice one'], ['love', '❤️', 'Love'], ['fire', '🔥', 'Fire']];
const fixLink = (l) => String(l || '').replace(/^#post\//, '/post/').replace(/^#biz-(?:wo-)?/, '/business/').replace(/^#/, '/');

// ---------- photos ----------
export async function shrink(file, max = 1600, q = 0.85) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const s = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src);
  return new Promise((res) => c.toBlob(res, 'image/jpeg', q));
}
export async function upload(blob, path = '/api/upload') {
  const j = await api(path, { method: 'POST', body: blob, raw: true, type: blob.type || 'image/jpeg' });
  if (!j.ok) throw new Error(j.error || 'Upload failed'); return j;
}

// ---------- feed ----------
export async function community(main) {
  setMeta('Community', 'Catches, hunting stories, trail and ice reports and photos from Wisconsin outdoors people.');
  const q = new URLSearchParams(location.search);
  let filter = q.get('f') || 'latest', county = q.get('county') || store.get('feed_county', ''), category = q.get('cat') || '';
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Community']])}<div class="row" style="justify-content:space-between"><h1>Community</h1><a class="btn pri" href="/community/new">${ICON.post} Post</a></div>
   <div class="chips" id="ff" role="group" aria-label="Show">${[['latest', 'Latest'], ['following', 'Following'], ['county', 'My county']].map(([k, t]) => `<button class="chip" aria-pressed="${k === filter}" data-f="${k}">${t}</button>`).join('')}</div>
   <div class="row" style="margin:10px 0"><select class="field" id="fc" style="max-width:220px" aria-label="County">${countyOptions(county, 'Any county')}</select><select class="field" id="fk" style="max-width:220px" aria-label="Topic"><option value="">All topics</option>${CATS.map((c) => `<option ${c === category ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
   <div class="promise card" style="margin-bottom:12px"><b>Our promise:</b> no endless scroll tricks, no selling your data, and a person reviews reports. <a href="/legal/guidelines">Community guidelines</a></div>
   ${adSlot('community')}<div class="feed stack" id="feed"><div class="loading">Loading…</div></div><p style="text-align:center"><button class="btn" id="more" hidden>Show older posts</button></p></div>`;
  let before = '';
  const load = async (reset) => {
    if (reset) { before = ''; $('#feed').innerHTML = '<div class="loading">Loading…</div>'; }
    if (filter === 'following' && !S.me) { $('#feed').innerHTML = empty('Log in to see posts from people you follow.', '<a class="btn pri" href="/login?next=/community">Log in</a>'); $('#more').hidden = true; return; }
    const u = new URLSearchParams({ filter }); if (county) u.set('county', county); if (category) u.set('category', category); if (before) u.set('before', before);
    const j = await api('/api/feed?' + u);
    if (!j.ok) { $('#feed').innerHTML = `<p class="err">${esc(j.error)}</p>`; return; }
    if (j.needCounty) { $('#feed').innerHTML = empty('Pick your county above to see posts near you.'); return; }
    const html = j.posts.map(postCard).join('');
    if (reset) $('#feed').innerHTML = html || empty('No posts here yet. Be the first!', '<a class="btn pri" href="/community/new">Share something</a>'); else $('#feed').insertAdjacentHTML('beforeend', html);
    if (j.posts.length) before = j.posts[j.posts.length - 1].created_at; $('#more').hidden = !j.more;
  };
  $('#ff').onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b) return; filter = b.dataset.f; $$('#ff .chip').forEach((c) => c.setAttribute('aria-pressed', String(c === b))); load(true); };
  $('#fc').onchange = (e) => { county = e.target.value; store.set('feed_county', county); load(true); };
  $('#fk').onchange = (e) => { category = e.target.value; load(true); };
  $('#more').onclick = () => load(false);
  wirePosts(main);
  load(true);
}
export function postCard(p, { full = false } = {}) {
  const imgs = (p.media || []).filter((m) => m.kind !== 'video');
  return `<article class="card post" data-post="${attr(p.id)}"><div class="ph"><span class="av" aria-hidden="true">${esc((p.author || '?')[0])}</span><div style="min-width:0;flex:1">
     <b>${p.as_listing ? `<a href="/business/${attr(p.as_listing.slug || p.as_listing.id)}">${esc(p.author)}</a>` : p.author_handle ? `<a href="/u/${attr(p.author_handle)}">${esc(p.author)}</a>` : esc(p.author)}</b>
     <div class="small mute">${esc(ago(p.created_at))}${p.county ? ' · ' + esc(p.county) + ' County' : ''}${p.category ? ' · ' + esc(p.category) : ''}${p.pending ? ' · <span class="tag un">Waiting for review</span>' : ''}</div></div>
     <button class="btn sm ghost" data-more="${attr(p.id)}" aria-label="More options">⋯</button></div>
   <div class="pbody" style="white-space:pre-line">${linkify(full ? p.body : String(p.body).slice(0, 600))}${!full && String(p.body).length > 600 ? `… <a href="/post/${attr(p.id)}">more</a>` : ''}</div>
   ${imgs.length ? `<div class="gal" style="margin-top:8px">${imgs.slice(0, 4).map((m) => `<a href="${media(m.id)}" target="_blank" rel="noopener"><img class="pimg" src="${media(m.id)}" alt="Photo shared by ${attr(p.author)}" loading="lazy"></a>`).join('')}</div>` : ''}
   <div class="react" role="group" aria-label="Reactions">${RX.map(([k, e, t]) => `<button class="rb" data-rx="${k}" aria-pressed="${p.my_reaction === k}" aria-label="${t}${p.reactions[k] ? ', ' + p.reactions[k] : ''}">${e} ${p.reactions[k] || ''}</button>`).join('')}</div>
   <div class="acts"><a href="/post/${attr(p.id)}#comments">${ICON.msg} ${p.comment_count || ''} Comment</a><button data-save="post:${attr(p.id)}" aria-pressed="${!!p.saved}">${ICON.save} Save</button><button data-pshare="${attr(p.id)}">${ICON.share} Share</button></div>
   ${full ? comments(p) : ''}</article>`;
}
function linkify(t) { return esc(t).replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" target="_blank" rel="noopener nofollow ugc">$1</a>').replace(/(^|\s)@([a-z0-9_]{2,30})/gi, '$1<a href="/u/$2">@$2</a>'); }
function comments(p) {
  const top = p.comments.filter((c) => !c.parent_id), kids = (id) => p.comments.filter((c) => c.parent_id === id);
  const one = (c, nested) => `<div class="c1" style="${nested ? 'margin-left:28px' : ''}"><b>${c.handle ? `<a href="/u/${attr(c.handle)}">${esc(c.author)}</a>` : esc(c.author)}</b> <span class="small mute">${esc(ago(c.created_at))}${c.pending ? ' · waiting for review' : ''}</span><div style="white-space:pre-line">${linkify(c.body)}</div>
     <div class="row small">${!nested ? `<button class="btn sm ghost" data-reply="${attr(c.id)}">Reply</button>` : ''}${c.mine ? `<button class="btn sm ghost" data-cdel="${attr(c.id)}">Delete</button>` : `<button class="btn sm ghost" data-creport="${attr(c.id)}">Report</button>`}</div></div>`;
  return `<section id="comments" class="cm"><h2 style="font-size:18px">Comments</h2>${top.map((c) => one(c) + kids(c.id).map((k) => one(k, true)).join('')).join('') || '<p class="mute small">No comments yet.</p>'}
   <form class="row" id="cf" style="margin-top:8px"><input type="hidden" name="parent_id"><label class="sr" for="cb">Write a comment</label><input class="field" id="cb" name="body" style="flex:1" placeholder="${S.me ? 'Write a comment' : 'Log in to comment'}" maxlength="2000"><button class="btn sm pri">Send</button></form></section>`;
}
function wirePosts(root) {
  root.addEventListener('click', async (e) => {
    const rb = e.target.closest('[data-rx]');
    if (rb) {
      if (needLogin('Log in to react to posts.')) return;
      const card = rb.closest('[data-post]'), id = card.dataset.post, kind = rb.getAttribute('aria-pressed') === 'true' ? null : rb.dataset.rx;
      const j = await api(`/api/posts/${id}/react`, { method: 'POST', body: { kind } });
      if (j.ok) $$('[data-rx]', card).forEach((b) => { b.setAttribute('aria-pressed', String(b.dataset.rx === j.my_reaction)); const n = j.reactions[b.dataset.rx]; b.innerHTML = RX.find((x) => x[0] === b.dataset.rx)[1] + ' ' + (n || ''); }); else toast(j.error);
      return;
    }
    const ps = e.target.closest('[data-pshare]'); if (ps) { api(`/api/posts/${ps.dataset.pshare}/share`, { method: 'POST', body: {} }); share('/post/' + ps.dataset.pshare, 'A post on Wisconsin Outdoors'); return; }
    const mo = e.target.closest('[data-more]');
    if (mo) {
      const id = mo.dataset.more, card = mo.closest('[data-post]'), mine = card && /Delete/.test(card.dataset.mine || '');
      const s = sheet(`<h2>Post options</h2><div class="stack"><button class="btn" data-o="copy">Copy link</button><button class="btn" data-o="report">Report this post</button><button class="btn" data-o="del">Delete (if it's mine)</button></div>`, { label: 'Post options' });
      s.onclick = async (ev) => { const o = ev.target.closest('[data-o]'); if (!o) return; closeSheet();
        if (o.dataset.o === 'copy') share('/post/' + id, 'Wisconsin Outdoors post');
        if (o.dataset.o === 'report') report('post', id);
        if (o.dataset.o === 'del') { const j = await api('/api/posts/' + id, { method: 'DELETE' }); if (j.ok) { toast('Deleted'); card && card.remove(); } else toast(j.error); } };
      return;
    }
    const rp = e.target.closest('[data-reply]'); if (rp) { const f = $('#cf'); f.parent_id.value = rp.dataset.reply; $('#cb').placeholder = 'Write a reply'; $('#cb').focus(); return; }
    const cd = e.target.closest('[data-cdel]'); if (cd) { const j = await api('/api/comments/' + cd.dataset.cdel, { method: 'DELETE' }); if (j.ok) cd.closest('.c1').remove(); else toast(j.error); return; }
    const cr = e.target.closest('[data-creport]'); if (cr) report('comment', cr.dataset.creport);
  });
}
function report(type, id) {
  if (needLogin('Log in to report something.')) return;
  const s = sheet(`<h2>Report</h2><form id="rf" class="stack"><label class="f">What's wrong?<select class="field" name="reason"><option>Spam or scam</option><option>Harassment or hate</option><option>Unsafe or illegal (game laws, trespass)</option><option>Child safety</option><option>Private information</option><option>Something else</option></select></label><label class="f">Details (optional)<textarea class="field" name="details" maxlength="1000"></textarea></label><button class="btn pri">Send report</button></form>`, { label: 'Report' });
  $('#rf', s).onsubmit = async (e) => { e.preventDefault(); const j = await api('/api/report', { method: 'POST', body: { type, id, ...formData(e.target) } }); closeSheet(); toast(j.ok ? (j.message || 'Thanks. A moderator will look at it.') : j.error); };
}
export async function post(main, id) {
  const j = await api('/api/posts/' + id);
  if (!j.ok) { main.innerHTML = `<div class="wrap sec narrow"><h1>Post not available</h1><p>${esc(j.error)}</p><a class="btn" href="/community">Community</a></div>`; return; }
  const p = j.post; setMeta(String(p.body).slice(0, 60), String(p.body).slice(0, 150));
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Community', '/community'], ['Post']])}${postCard(p, { full: true })}</div>`;
  wirePosts(main);
  $('#cf').onsubmit = async (e) => {
    e.preventDefault(); if (needLogin('Log in to comment.')) return; const f = formData(e.target); if (!f.body) return;
    const r = await api(`/api/posts/${id}/comments`, { method: 'POST', body: { body: f.body, parent_id: f.parent_id || null, agree_rules: true } });
    if (r.ok) { toast(r.status === 'published' ? 'Comment posted' : 'Sent. It shows after a quick review.'); post(main, id); } else toast(r.error);
  };
}
export async function compose(main) {
  setMeta('New post', 'Share with the Wisconsin Outdoors community.');
  if (!S.me) { await me(); }
  if (!S.me) { main.innerHTML = `<div class="wrap sec narrow"><h1>Share something</h1><p>Log in or join free to post.</p><a class="btn pri" href="/login?next=/community/new">Log in</a> <a class="btn" href="/join">Join free</a></div>`; return; }
  const draft = store.get('post_draft', {});
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Community', '/community'], ['New post']])}<h1>Share something</h1><form id="pf" class="card pad stack">
   <label class="f">What's happening?<textarea class="field" name="body" required maxlength="5000" rows="6">${esc(draft.body || '')}</textarea></label>
   <div class="two"><label class="f">Topic<select class="field" name="category">${CATS.map((c) => `<option ${c === draft.category ? 'selected' : ''}>${c}</option>`).join('')}</select></label><label class="f">County (optional)<select class="field" name="county">${countyOptions(draft.county || '', 'No county')}</select></label></div>
   <label class="f">Photos (up to 4)<input class="field" type="file" id="ph" accept="image/jpeg,image/png,image/webp" multiple></label><div class="gal" id="phs"></div>
   <p class="small mute">Don't share exact secret spots, kids' faces without a parent's OK, or other people's private info. Photos taken on your phone may hold the location; we remove it when we shrink the photo.</p>
   ${S.me.listing_id ? `<label class="check"><input type="checkbox" name="as_page"> Post as my business page</label>` : ''}
   <label class="check"><input type="checkbox" name="agree_rules" required> I follow the <a href="/legal/guidelines" target="_blank">community guidelines</a> and game laws.</label>
   <button class="btn pri" id="pb">Post</button><p class="err" id="pe" role="alert"></p></form></div>`;
  const ids = [];
  $('#pf').oninput = () => { const f = formData($('#pf')); store.set('post_draft', { body: f.body, category: f.category, county: f.county }); };
  $('#ph').onchange = async (e) => {
    for (const file of [...e.target.files].slice(0, 4 - ids.length)) {
      try { const b = await shrink(file); const j = await upload(b); ids.push(j.id); $('#phs').insertAdjacentHTML('beforeend', `<img src="${URL.createObjectURL(b)}" alt="Photo to post">`); } catch (err) { toast(err.message); }
    }
    e.target.value = '';
  };
  $('#pf').onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target); $('#pb').disabled = true;
    const j = await api('/api/posts', { method: 'POST', body: { ...f, media: ids, visibility: 'public' } });
    $('#pb').disabled = false;
    if (j.ok) { store.set('post_draft', {}); toast(j.status === 'published' ? 'Posted!' : 'Sent! It shows after a quick review.'); go(j.status === 'published' ? '/post/' + j.id : '/community'); } else $('#pe').textContent = j.error;
  };
}
export async function profile(main, handle) {
  const [j, f] = await Promise.all([api('/api/profiles/' + handle), api('/api/feed?filter=latest&author=' + encodeURIComponent(handle))]);
  if (!j.ok) { main.innerHTML = `<div class="wrap sec narrow"><h1>Profile not found</h1></div>`; return; }
  const p = j.profile; setMeta(p.name, p.bio || '');
  main.innerHTML = `<div class="wrap sec narrow"><div class="card pad"><div class="row"><span class="av" style="width:64px;height:64px;font-size:28px">${esc(p.name[0])}</span><div><h1 style="font-size:28px">${esc(p.name)}</h1><div class="mute">@${esc(p.handle)}${p.place ? ' · ' + esc(p.place) : ''}</div></div></div>${p.bio ? `<p>${esc(p.bio)}</p>` : ''}
   <div class="row">${S.me && S.me.handle !== p.handle ? `<button class="btn pri" id="fol">${p.following ? 'Following' : 'Follow'}</button><button class="btn" id="dm">${ICON.msg} Message</button><button class="btn ghost" id="blk">Block</button>` : ''}${p.page ? `<a class="btn" href="/business/${attr(p.page.slug || p.page.id)}">Their page</a>` : ''}</div></div>
   <h2 style="margin-top:16px">Posts</h2><div class="stack">${(f.posts || []).map((x) => postCard(x)).join('') || '<p class="mute">No posts yet.</p>'}</div></div>`;
  wirePosts(main);
  const fol = $('#fol'); if (fol) fol.onclick = async () => { const on = fol.textContent !== 'Follow'; const r = await api('/api/follow/' + p.handle, { method: on ? 'DELETE' : 'POST', body: {} }); if (r.ok) fol.textContent = r.following ? (r.following === 'requested' ? 'Requested' : 'Following') : 'Follow'; else toast(r.error); };
  const dm = $('#dm'); if (dm) dm.onclick = () => startDm(p.handle, p.name);
  const blk = $('#blk'); if (blk) blk.onclick = async () => { const r = await api('/api/block/' + p.handle, { method: 'POST', body: {} }); toast(r.ok ? 'Blocked. You won\'t see each other.' : r.error); };
}
function startDm(handle, name) {
  const s = sheet(`<h2>Message ${esc(name)}</h2><form id="dmf" class="stack"><textarea class="field" name="body" required maxlength="2000" placeholder="Write a message"></textarea><p class="small mute">Messages are private between you two. They are not end-to-end encrypted. Never send passwords or card numbers.</p><button class="btn pri">Send</button><p class="err" id="dme"></p></form>`);
  $('#dmf', s).onsubmit = async (e) => { e.preventDefault(); const j = await api('/api/messages/start', { method: 'POST', body: { to: handle, body: formData(e.target).body } }); if (j.ok) { closeSheet(); go('/messages/' + j.conversation); } else $('#dme', s).textContent = j.error; };
}
export async function messages(main) {
  setMeta('Messages', '');
  if (!S.me) await me(); if (!S.me) { main.innerHTML = `<div class="wrap sec narrow"><h1>Messages</h1><a class="btn pri" href="/login?next=/messages">Log in</a></div>`; return; }
  const box = new URLSearchParams(location.search).get('box') || 'inbox';
  const j = await api('/api/messages?box=' + box);
  main.innerHTML = `<div class="wrap sec narrow"><h1>Messages</h1><div class="chips">${[['inbox', 'Inbox'], ['requests', 'Requests' + (j.requests ? ' (' + j.requests + ')' : '')], ['business', 'Business']].map(([k, t]) => `<a class="chip ${k === box ? 'on' : ''}" href="/messages?box=${k}">${t}</a>`).join('')}</div>
   ${j.ok ? `<div class="stack" style="margin-top:12px">${j.items.map((c) => `<a class="card pad" href="/messages/${attr(c.id)}" style="display:block;text-decoration:none;color:inherit"><b>${esc(c.title)}</b>${c.unread ? ` <span class="badge blaze">${c.unread}</span>` : ''}<br><span class="small mute">${esc(c.preview)} · ${esc(ago(c.last_at))}</span></a>`).join('') || '<p class="mute">No conversations.</p>'}</div><p class="small mute">${esc(j.not_encrypted_note || '')}</p>` : `<p class="err">${esc(j.error)}</p>`}</div>`;
}
export async function conversation(main, id) {
  const j = await api('/api/messages/' + id);
  if (!j.ok) { main.innerHTML = `<div class="wrap sec narrow"><h1>Conversation</h1><p class="err">${esc(j.error)}</p></div>`; return; }
  const c = j.conversation;
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Messages', '/messages'], [c.title || 'Conversation']])}<h1 style="font-size:24px">${esc(c.title || 'Conversation')}</h1>
   ${c.request ? `<div class="card pad"><p>This person wants to message you.</p><div class="row"><button class="btn pri" data-a="accept">Accept</button><button class="btn" data-a="decline">Decline</button><button class="btn ghost" data-a="block">Block</button></div></div>` : ''}
   <div class="chat" id="msgs">${j.messages.map((m) => `<div class="bub ${m.mine ? 'me' : 'ai'}">${m.warning ? `<div class="small" style="color:#a3261b">${esc(m.warning)}</div>` : ''}${esc(m.body)}<div class="small" style="opacity:.75">${esc(ago(m.created_at))}</div></div>`).join('')}</div>
   ${c.request ? '' : `<form id="mf" class="row" style="margin-top:12px"><label class="sr" for="mb">Message</label><input id="mb" class="field" style="flex:1" maxlength="2000" required><button class="btn pri">Send</button></form>`}
   <p class="small"><button class="btn sm ghost" data-a="mute">Mute</button> <button class="btn sm ghost" id="rep">Report</button></p></div>`;
  $$('[data-a]', main).forEach((b) => b.onclick = async () => { const r = await api(`/api/messages/${id}/${b.dataset.a}`, { method: 'POST', body: {} }); if (r.ok) conversation(main, id); else toast(r.error); });
  $('#rep').onclick = () => report('message', id);
  const f = $('#mf'); if (f) f.onsubmit = async (e) => { e.preventDefault(); const body = $('#mb').value.trim(); if (!body) return; const r = await api('/api/messages/' + id, { method: 'POST', body: { body, client_key: Math.random().toString(36).slice(2) } }); if (r.ok) conversation(main, id); else toast(r.error); };
  $('#msgs').lastElementChild?.scrollIntoView();
}
export async function notifications(main) {
  setMeta('Notifications', '');
  if (!S.me) await me(); if (!S.me) { main.innerHTML = `<div class="wrap sec narrow"><h1>Notifications</h1><a class="btn pri" href="/login?next=/notifications">Log in</a></div>`; return; }
  const j = await api('/api/me/notifications?mark=seen');
  main.innerHTML = `<div class="wrap sec narrow"><h1>Notifications</h1><div class="stack">${(j.items || []).map((n) => `<a class="card pad" href="${attr(fixLink(n.link) || '/')}" style="display:block;text-decoration:none;color:inherit;${n.seen ? '' : 'border-color:var(--blaze)'}">${esc(n.text)}<br><span class="small mute">${esc(ago(n.created_at))}</span></a>`).join('') || '<p class="mute">Nothing new.</p>'}</div><p><a href="/account/notifications">Choose what you get notified about</a></p></div>`;
  if (S.counts) { S.counts.notifications = 0; }
}

// ---------- forums ----------
export async function forums(main) {
  setMeta('Forums', 'Longer conversations by topic.');
  const j = await api('/api/forums');
  main.innerHTML = `<div class="wrap sec">${crumbs([['Forums']])}<h1>Forums</h1><div class="dir">${(j.boards || []).map((b) => `<a class="card pad" href="/forums/${attr(b.id)}" style="display:block;text-decoration:none;color:inherit"><h3>${esc(b.name)}</h3><p class="small mute">${esc(b.about)}</p><span class="small">${b.topics} topics · ${b.replies} replies</span></a>`).join('')}</div></div>`;
}
export async function board(main, id) {
  const [f, j] = await Promise.all([api('/api/forums'), api('/api/forums/topics?board=' + id)]);
  const b = (f.boards || []).find((x) => x.id === id) || { name: id };
  setMeta(b.name + ' forum', b.about || '');
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Forums', '/forums'], [b.name]])}<div class="row" style="justify-content:space-between"><h1>${esc(b.name)}</h1><button class="btn pri" id="nt">New topic</button></div>
   <div class="stack">${(j.topics || []).map((t) => `<a class="card pad" href="/forums/topic/${attr(t.id)}" style="display:block;text-decoration:none;color:inherit">${t.pinned ? '<span class="tag">Pinned</span> ' : ''}<b>${esc(t.title)}</b><br><span class="small mute">${esc(t.author)} · ${t.reply_count} replies · ${esc(ago(t.last_at))}</span></a>`).join('') || '<p class="mute">No topics yet.</p>'}</div></div>`;
  $('#nt').onclick = () => {
    if (needLogin('Log in to start a topic.')) return;
    const s = sheet(`<h2>New topic</h2><form id="tf" class="stack"><label class="f">Title<input class="field" name="title" required maxlength="140"></label><label class="f">Message<textarea class="field" name="body" required maxlength="5000"></textarea></label><label class="check"><input type="checkbox" name="agree_rules" required> I follow the community guidelines.</label><button class="btn pri">Post topic</button><p class="err" id="te"></p></form>`);
    $('#tf', s).onsubmit = async (e) => { e.preventDefault(); const r = await api('/api/forums/topics', { method: 'POST', body: { ...formData(e.target), board: id } }); if (r.ok) { closeSheet(); toast(r.status === 'published' ? 'Posted' : 'Sent for review'); board(main, id); } else $('#te', s).textContent = r.error; };
  };
}
export async function topic(main, id) {
  const j = await api('/api/forums/topics/' + id);
  if (!j.ok) { main.innerHTML = `<div class="wrap sec narrow"><h1>Topic not found</h1></div>`; return; }
  const t = j.topic; setMeta(t.title, String(t.body).slice(0, 150));
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Forums', '/forums'], [t.board, '/forums/' + t.board], [t.title]])}<h1 style="font-size:28px">${esc(t.title)}</h1><div class="card pad"><b>${esc(t.author)}</b> <span class="small mute">${esc(ago(t.created_at))}</span><p style="white-space:pre-line">${linkify(t.body)}</p></div>
   <div class="stack" style="margin-top:10px">${j.replies.map((r) => `<div class="card pad"><b>${esc(r.author)}</b> <span class="small mute">${esc(ago(r.created_at))}</span><p style="white-space:pre-line">${linkify(r.body)}</p></div>`).join('')}</div>
   ${t.locked ? '<p class="mute">This topic is locked.</p>' : `<form id="rf" class="card pad stack" style="margin-top:12px"><label class="f">Reply<textarea class="field" name="body" required maxlength="5000"></textarea></label><label class="check"><input type="checkbox" name="agree_rules" required> I follow the community guidelines.</label><button class="btn pri">Reply</button></form>`}</div>`;
  const f = $('#rf'); if (f) f.onsubmit = async (e) => { e.preventDefault(); if (needLogin('Log in to reply.')) return; const r = await api(`/api/forums/topics/${id}/replies`, { method: 'POST', body: formData(e.target) }); if (r.ok) { toast(r.status === 'published' ? 'Posted' : 'Sent for review'); topic(main, id); } else toast(r.error); };
}

// ---------- Kids & Families ----------
export async function kids(main) {
  setMeta('Kids & Families', 'Getting kids outdoors, safely.');
  const j = await api('/api/kids'); const items = (j.ok && j.items) || [];
  const wall = (S.boot && S.boot.wall) || [];
  const E = events().filter((e) => /kid|family|youth|free fishing/i.test(e.title + ' ' + (e.category || ''))).slice(0, 4);
  main.innerHTML = `<div class="wrap sec">${crumbs([['Kids & Families']])}<h1>Kids &amp; Families</h1><p>Getting kids outdoors, safely. Parents control everything. Children never have accounts, messages or public profiles here.</p>
   <div class="card pad promise"><b>Our child-safety rules:</b> a parent or guardian (18+) fills in a permission form first; everything is OFF until the parent turns it on and a person approves it; faces are blurred unless the parent allows them; we never show a child's last name, school or exact location, and age only with the parent's OK; the parent can withdraw permission any time and everything is hidden at once.</div>
   <div class="row" style="margin:14px 0"><a class="btn pri" href="/guardian">Parent: share an achievement</a><a class="btn" href="/games">Play Fish. Hunt. Play.</a><a class="btn" href="/tools/family">Family places</a></div>
   ${adSlot('kids')}
   <section class="sec">${head('First catches & achievements')}${items.length ? `<div class="dir">${items.map((k) => `<article class="card pad">${k.photo ? `<img src="${media(k.photo)}" alt="Photo shared by a parent" style="width:100%;height:200px;object-fit:cover;border-radius:10px" loading="lazy">` : ''}<div class="kicker">${esc(k.kind.replace('-', ' '))}</div><h3>${esc(k.title)}</h3><p class="small">${esc(k.name)}${k.town ? ' · ' + esc(k.town) : ''}</p>${k.story ? `<p class="small">${esc(k.story)}</p>` : ''}</article>`).join('')}</div>` : empty('Parents can share a first catch or outdoor achievement here.', '<a class="btn" href="/guardian">Share one</a>')}</section>
   <section class="sec">${head('Young Outdoorsmen Wall')}<p class="small mute">Handmade certificates for real kids. Parents choose what gets shared, and we never show kids' faces.</p><div class="dir">${[...KID_WALL, ...wall.map((w) => ({ n: w.first_name, where: w.place, yr: w.year, what: w.story }))].map((w) => `<div class="card pad" style="text-align:center;border:2px solid #c9a227;background:linear-gradient(#fffdf5,#fff6dc);color:#2a2a2a"><div style="font-size:28px;color:#c9a227" aria-hidden="true">★</div><div class="kicker" style="color:#8a6d12">Certificate of Achievement</div><h3 style="margin:4px 0">${esc(w.n)}${w.age ? ', ' + esc(w.age) : ''}</h3><div class="small" style="color:#555">${esc(w.where || '')}${w.yr ? ' · ' + esc(w.yr) : ''}</div><p class="small" style="margin:6px 0 0">${esc(w.what || '')}</p></div>`).join('')}</div></section>
   ${E.length ? `<section class="sec">${head('Family events')}<div class="two">${E.map(eventCard).join('')}</div></section>` : ''}
   <section class="sec"><div class="two"><div class="card pad stack"><span class="kicker">From the parents</span>${KID_NOTES.map((n) => `<blockquote style="margin:0;border-left:4px solid var(--blaze);padding-left:12px">“${esc(n.q)}”<div class="small mute" style="margin-top:6px">${esc(n.by)}</div></blockquote>`).join('')}</div>
    <div class="card pad stack" style="border:2px solid var(--lake, #2b6a87)"><span class="kicker">In the works</span><h2 style="margin:0">First Cast</h2><p style="margin:0">First Cast is something we are working to build: getting kids out fishing who don't usually get the chance, like inner-city kids or kids whose parents never learned, along with grown-ups who have never been. The goal is for every kid to go home with a quality rod and a tackle box stocked with the basics. We plan to start with shore fishing, add boat days, and grow into hunting and other youth projects over time.</p><p style="margin:0"><b>How you can help:</b> sponsor gear, or chip in toward gear. We are also looking for mentors: experienced shore anglers, and qualified boaters with a boat who can take kids and first-timers out on the water.</p><div class="row"><a class="btn pri" href="/volunteer?role=mentor">Volunteer as a mentor</a><a class="btn" href="/sponsors">Sponsor gear</a></div></div></div></section>
   <section class="sec"><div class="card pad"><h3>Youth hunts &amp; special needs outings</h3><p class="small" style="margin:0">Juvenile hunts, learn-to-fish days, and accessible outings for kids and adults with special needs. Event dates show up on the <a href="/events">calendar</a> under "Kids".</p></div></section>
   ${fundCard()}
   <section class="sec"><h2>Request a certificate</h2><p>Every certificate is made by hand for one kid and one achievement, at any age, from anywhere. Free, always. Tell us what your child did. We make the certificate and email it to you to print.</p><button class="btn pri" id="cert">Request a certificate</button></section></div>`;
  $('#cert').onclick = () => {
    const s = sheet(`<h2>Request a certificate</h2><form id="cfm" class="stack"><label class="f">Child's first name only<input class="field" name="child_first_name" required maxlength="30"></label><label class="f">Age<input class="field" name="age" type="number" min="1" max="17"></label><label class="f">Town or county<input class="field" name="where" maxlength="60"></label><label class="f">What did they do?<textarea class="field" name="achievement" required rows="3" placeholder="First fish, first deer, passed hunter safety, cleaned up a trail…"></textarea></label><label class="f">Parent's email<input class="field" type="email" name="parent_email" required></label><label class="check"><input type="checkbox" name="wall_ok"> Yes, you may put their first name, age, county and achievement on the Young Outdoorsmen Wall.</label><label class="check"><input type="checkbox" name="is_parent" required> I am this child's parent or legal guardian (18+)</label><button class="btn pri">Send</button><p class="err" id="cfe"></p></form>`);
    $('#cfm', s).onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); const r = await api('/api/submit', { method: 'POST', body: { kind: 'certificate', fields: { ...f, is_parent: String(f.is_parent), wall_ok: String(!!f.wall_ok) } } }); if (r.ok) { closeSheet(); toast('Request sent. We\'ll email the certificate.'); } else $('#cfe', s).textContent = r.error; };
  };
}

// ---------- veterans, volunteer ----------
export async function veterans(main) {
  setMeta('Veterans', 'Veteran recognition and outings.');
  const j = await api('/api/veterans'); const V = (j.ok && j.items) || [];
  main.innerHTML = `<div class="wrap sec">${crumbs([['Veterans']])}<span class="kicker">Veterans</span><h1>Thank you for your service</h1><p style="max-width:66ch">Wisconsin Outdoors comes from a family of veterans, from a great-grandfather who lost a leg in World War I to grandfathers who served in Korea and beyond. Every week we take a moment to thank the people who served.</p>
   <div class="dir" style="margin:14px 0"><div class="card pad stack"><h3 style="margin:0">Veterans Thank-You Thursday</h3><span class="small">Every Thursday, share a photo of a veteran who got you outdoors and tell their story.</span><a class="btn sm" href="https://www.facebook.com/share/g/1CFf2qywBZ/" target="_blank" rel="noopener">Share in the Facebook group</a></div>
    <div class="card pad stack"><h3 style="margin:0">Veteran outings</h3><span class="small">Free hunts, fishing trips and outings for veterans, run with local clubs, Legions and VFWs.</span><a class="btn sm" href="/events">See events</a></div>
    <div class="card pad stack"><h3 style="margin:0">Veteran-owned businesses</h3><span class="small">Veteran-owned businesses get a badge on their listing.</span><a class="btn sm" href="/add-business">List yours free</a></div></div>
   <div class="row"><button class="btn pri" id="vn">Nominate or honor a veteran</button><a class="btn" href="/directory?q=veteran">Veteran-owned businesses</a><a class="btn" href="/tools/accessible">Adaptive &amp; accessible</a></div>
   ${fundCard()}
   <section class="sec">${head('Wall of Honor')}<div class="dir">${V.map((v) => `<div class="card pad"><b>${esc(v.display_name)}</b>${v.kind === 'memorial' ? ' <span class="tag">In memory</span>' : ''}<br><span class="small mute">${esc([v.branch, v.era].filter(Boolean).join(' · '))}</span>${v.tribute ? `<p class="small">${esc(v.tribute)}</p>` : ''}</div>`).join('') || '<p class="mute">Be the first to honor a veteran.</p>'}</div></section></div>`;
  $('#vn').onclick = () => {
    const s = sheet(`<h2>Honor a veteran</h2><form id="vf" class="stack"><label class="f">Kind<select class="field" name="kind"><option value="living">A living veteran (with their OK)</option><option value="memorial">In memory</option></select></label><label class="f">Name to show<input class="field" name="display_name" required maxlength="80"></label><div class="two"><label class="f">Branch<input class="field" name="branch"></label><label class="f">Era<input class="field" name="era"></label></div><label class="f">A few words<textarea class="field" name="tribute" maxlength="300"></textarea></label><label class="f">How you know them<input class="field" name="relationship"></label><label class="f">Your name<input class="field" name="submitter_name" required></label><label class="f">Your email<input class="field" type="email" name="submitter_email" required></label><label class="check"><input type="checkbox" name="consent"> The veteran agreed to have their name shown (required for living veterans)</label><button class="btn pri">Send</button><p class="err" id="ve"></p></form>`);
    $('#vf', s).onsubmit = async (e) => { e.preventDefault(); const r = await api('/api/veterans', { method: 'POST', body: formData(e.target) }); if (r.ok) { closeSheet(); toast('Thank you. A person checks it before it shows.'); } else $('#ve', s).textContent = r.error; };
  };
}
export async function volunteer(main) {
  setMeta('Volunteer', 'Help at outings and events.');
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Volunteer']])}<span class="kicker">Get involved</span><h1>Help keep Wisconsin outdoors</h1><p>Volunteers run this. Money from ads and listings pays to run and grow the site, and a part goes back into the community: First Cast gear, kids' events and veteran outings. Volunteers with a business get free promotion in return. Volunteers who work with kids are screened first.</p>
   <form id="vf" class="card pad stack"><label class="f">Name<input class="field" name="name" required></label><label class="f">Email<input class="field" type="email" name="email" required></label><label class="f">County<select class="field" name="county">${countyOptions('', 'Pick a county')}</select></label><label class="f">I can help with<select class="field" name="role">${['Moderating posts', 'First Cast fishing mentor', 'Boat days (I have a boat)', 'Events & BuckFever', 'Veteran outings', 'Photos & content', 'Adding places to the maps'].map((r) => `<option${new URLSearchParams(location.search).get('role') === 'mentor' && r.startsWith('First Cast') ? ' selected' : ''}>${esc(r)}</option>`).join('')}</select></label><label class="f">Anything else?<textarea class="field" name="help"></textarea></label><label class="check"><input type="checkbox" name="business_thanks"> I own a business and would like a free promoted listing as a thank-you.</label>
   <label class="check"><input type="checkbox" name="adult" required> I am 18 or older</label><label class="check"><input type="checkbox" name="consent" required> Wisconsin Outdoors may contact me about volunteering. I understand helping with kids requires a background check.</label><button class="btn pri">Sign up</button><p class="err" id="ve"></p></form>
   <div class="two" style="margin-top:14px"><div class="card pad stack"><h3 style="margin:0">Sponsor or advertise</h3><span class="small">BuckFever 2027 prizes, First Cast gear for kids, homepage ads, category or county spotlights, podcast or creator features.</span><div class="row"><a class="btn sm" href="/sponsors">Sponsor</a><a class="btn sm" href="/advertise">Advertise</a></div></div>
    <div class="card pad stack"><h3 style="margin:0">Creators &amp; podcasts</h3><span class="small">There are no competitors here. Outdoor podcasts, YouTubers and Facebook groups from Wisconsin all get a free profile, and can add a small monthly feature to show up on the homepage.</span><a class="btn sm" href="/creators">Creator options</a></div></div></div>`;
  $('#vf').onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); const r = await api('/api/submit', { method: 'POST', body: { kind: 'volunteer', fields: { ...f, consent: String(f.consent), adult: String(f.adult), business_thanks: String(!!f.business_thanks) } } }); if (r.ok) $('#vf').outerHTML = '<div class="card pad okmsg">Thank you! We\'ll be in touch.</div>'; else $('#ve').textContent = r.error; };
}

// ---------- BuckFever, contests and scoring ----------
export async function buckfever(main) {
  setMeta('BuckFever', 'Wisconsin Outdoors\' hunting-season buck contest.');
  const j = await api('/api/contests'); const C = (j.contests || []).filter((c) => c.kind === 'buckfever'), E = j.entries || [];
  const open = C.find((c) => c.status === 'open');
  main.innerHTML = `<div class="wrap sec">${crumbs([['BuckFever']])}<div class="card pad" style="background:linear-gradient(135deg,#1f3a2b,#3b2a1a);color:#fff;border:0"><span class="kicker" style="color:#ffb27a">Wisconsin Outdoors presents · 3rd annual</span><h1 style="color:#fff;margin:4px 0">BuckFever 2027</h1><p style="margin:0;max-width:60ch">All hunting-season bucks count. Submit from November 1 to 30, 2027. Winners announced in December.</p>${bfCountdown()}
    <div class="dir" style="margin-top:12px"><div><b>What to send</b><div class="small">Full name, date harvested, county, and a photo or video. Under 18 needs a parent's OK.</div></div><div><b>Prizes</b><div class="small">From Wisconsin sponsors. In 2023, a local taxidermist and a local artist donated the prizes, including a shoulder mount ($575 value) and a European mount ($165 value).</div></div><div><b>Every year</b><div class="small">The event honors outdoorsmen we've lost. 2023 was dedicated to Aaron Backhaus.</div></div></div>
    <div class="row" style="margin-top:12px"><a class="btn pri" href="/sponsors">Become a 2027 sponsor</a><a class="btn" style="background:#fff;color:#1f3a2b" href="${'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent('BuckFever 2027 entries open') + '&dates=20271101/20271102&details=' + encodeURIComponent('Submit your buck at ' + location.origin + '/buckfever')}" target="_blank" rel="noopener">Remind me Nov 1</a></div></div>
   <p class="small" style="margin-top:10px">Follow every Wisconsin DNR rule, including registration.</p>
   <div class="card pad stack" style="margin-top:10px"><h3 style="margin:0">Past winners</h3><span><b>2022</b> · Allen Straub, 2nd place, Fond du Lac County</span><span><b>2022</b> · Wesley Janda, Racine County</span><span><b>2022</b> · Nichole Fettig's daughter, Waupaca County</span></div>
   ${open ? `<div class="card pad"><b>${esc(open.name)}</b> is open until ${esc(fmtDate(open.ends))}. <button class="btn pri" id="enter">Enter your buck</button></div>` : `<div class="card pad">${C[0] ? `<b>${esc(C[0].name)}</b> opens ${esc(fmtDate(C[0].starts))}.` : 'The next BuckFever opens in November.'}</div>`}
   <p class="small mute">Scores shown are ESTIMATES unless marked official. Official Boone and Crockett or Pope and Young scores come only from a certified measurer after the 60-day drying period. <a href="/scoring">How scoring works</a></p>
   <section class="sec">${head('Entries')}${E.length ? `<div class="dir">${E.filter((e) => C.some((c) => c.id === e.contest_id)).map(entryCard).join('')}</div>` : empty('Entries show here after review.')}</section></div>`;
  const b = $('#enter'); if (b) b.onclick = () => contestForm(open);
}
function bfCountdown() { const t = new Date('2027-11-01T00:00:00-05:00') - new Date(), d = Math.max(0, Math.floor(t / 864e5)), h = Math.max(0, Math.floor(t / 36e5) % 24); return `<div class="row" style="gap:10px;margin-top:10px">${[[d, 'days'], [h, 'hours'], ['Nov 1–30', '2027']].map(([a, b]) => `<div style="background:rgba(255,255,255,.12);border-radius:10px;padding:8px 14px;text-align:center"><b style="font-size:22px;display:block">${a}</b><span class="small">${b}</span></div>`).join('')}</div>`; }
function entryCard(e) { return `<article class="card pad">${e.display_media_id ? `<img src="${media(e.display_media_id)}" alt="Contest entry photo" style="width:100%;height:200px;object-fit:cover;border-radius:10px" loading="lazy">` : ''}<h3>${esc(e.title)}</h3><p class="small">${esc(e.author || '')}${e.county ? ' · ' + esc(e.county) + ' County' : ''}</p>${e.official_score != null ? `<b>Official: ${e.official_score}</b> <span class="small">(${esc(e.official_system || '')})</span>` : e.estimate != null ? `<span>Estimate: ${e.estimate}</span>` : ''}</article>`; }
function contestForm(c) {
  if (needLogin('Log in to enter.')) return;
  const s = sheet(`<h2>Enter ${esc(c.name)}</h2><form id="ef" class="stack"><label class="f">Title<input class="field" name="title" required maxlength="100" placeholder="My 10-point, Waupaca County"></label><label class="f">County<select class="field" name="county">${countyOptions('', 'Pick a county')}</select></label>
   <label class="f">Original photo (kept unchanged and private for judging)<input class="field" type="file" id="eph" accept="image/jpeg,image/png,image/webp" required></label>
   ${c.scoring !== 'none' ? `<details><summary>Add measurements for an estimate (optional, inches)</summary><div class="two"><label class="f">Inside spread<input class="field" name="inside_spread" inputmode="decimal"></label><label class="f">Main beam left<input class="field" name="main_left" inputmode="decimal"></label><label class="f">Main beam right<input class="field" name="main_right" inputmode="decimal"></label></div><label class="f">Points left (comma list)<input class="field" name="points_left"></label><label class="f">Points right (comma list)<input class="field" name="points_right"></label><label class="f">Circumferences left (4)<input class="field" name="circ_left"></label><label class="f">Circumferences right (4)<input class="field" name="circ_right"></label></details>` : ''}
   <label class="check"><input type="checkbox" name="agree_rules" required> I took this buck legally, registered it, and agree to the contest rules.</label><button class="btn pri">Send entry</button><p class="err" id="ee"></p></form>`, { label: 'Contest entry' });
  $('#ef', s).onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target), file = $('#eph', s).files[0]; if (!file) return;
    if (file.size > 2_000_000) { $('#ee', s).textContent = 'The original must be under 2 MB. Try a smaller photo from your phone.'; return; }
    try {
      const orig = await upload(new Blob([await file.arrayBuffer()], { type: file.type }), '/api/upload/private');
      const disp = await upload(await shrink(file, 1200, 0.8));
      const nums = (v) => String(v || '').split(',').map((x) => Number(x.trim())).filter((x) => x > 0);
      const meas = { inside_spread: f.inside_spread, main_left: f.main_left, main_right: f.main_right, points_left: nums(f.points_left), points_right: nums(f.points_right), circ_left: nums(f.circ_left), circ_right: nums(f.circ_right) };
      const r = await api(`/api/contests/${c.id}/entries`, { method: 'POST', body: { title: f.title, county: f.county, species: 'Whitetail deer', agree_rules: f.agree_rules, original_media_id: orig.id, display_media_id: disp.id, measurements: meas } });
      if (r.ok) { closeSheet(); toast(r.note); } else $('#ee', s).textContent = r.error;
    } catch (err) { $('#ee', s).textContent = err.message; }
  };
}
export async function scoring(main) {
  setMeta('Trophy scoring basics (estimates only)', 'How Boone and Crockett and Pope and Young scoring work.');
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Trophy scoring basics']])}<h1>Trophy scoring basics</h1>
   <div class="card pad promise"><b>Estimates only.</b> This page helps you learn. It is not an official score. Official Boone and Crockett and Pope and Young scores come only from a certified measurer, after the antlers dry for at least 60 days.</div>
   <h2>How a typical whitetail is measured</h2><ol><li>Inside spread of the main beams.</li><li>Length of each main beam.</li><li>Length of each typical point (G1, G2, G3…).</li><li>Four circumference measurements on each side (H1–H4).</li><li>Gross score adds them up; net score subtracts the differences between the left and right sides and any abnormal points.</li></ol>
   <p>Minimums for typical whitetails: Boone and Crockett awards 160 (all-time records 170); Pope and Young (archery) 125.</p>
   <h2>Try the estimator</h2><form id="sf" class="card pad stack"><label class="f">System<select class="field" name="system"><option value="bc_estimate">Boone and Crockett (estimate)</option><option value="pu_estimate">Pope and Young (estimate)</option></select></label><div class="two"><label class="f">Inside spread<input class="field" name="inside_spread" inputmode="decimal"></label><label class="f">Main beam left<input class="field" name="main_left" inputmode="decimal"></label><label class="f">Main beam right<input class="field" name="main_right" inputmode="decimal"></label></div>
    <label class="f">Typical points left (comma list, inches)<input class="field" name="points_left" placeholder="5, 9.5, 8"></label><label class="f">Typical points right<input class="field" name="points_right"></label><label class="f">Circumferences left (H1–H4)<input class="field" name="circ_left" placeholder="4.5, 4, 3.75, 3.5"></label><label class="f">Circumferences right<input class="field" name="circ_right"></label><label class="f">Abnormal points (comma list)<input class="field" name="abnormal"></label>
    <button class="btn pri">Estimate</button><div id="sr" role="status"></div></form>
   <h2>Find a certified measurer</h2><ul><li><a href="https://www.boone-crockett.org/" target="_blank" rel="noopener">Boone and Crockett Club</a></li><li><a href="https://www.pope-young.org/" target="_blank" rel="noopener">Pope and Young Club</a></li><li><a href="https://www.wisconsinbuckanddeerclub.org/" target="_blank" rel="noopener">Wisconsin Buck and Bear Club</a></li></ul>
   <h2>Photographing a rack</h2><p>Use plain background, shoot straight on and from the side, keep the tape measure visible, and never edit the original photo. Contest originals are kept unchanged.</p></div>`;
  $('#sf').onsubmit = async (e) => { e.preventDefault(); const f = formData(e.target); const nums = (v) => String(v || '').split(',').map((x) => Number(x.trim())).filter((x) => x > 0);
    const r = await api('/api/scoring/estimate', { method: 'POST', body: { ...f, points_left: nums(f.points_left), points_right: nums(f.points_right), circ_left: nums(f.circ_left), circ_right: nums(f.circ_right), abnormal: nums(f.abnormal) } });
    $('#sr').innerHTML = r.ok ? `<p><b>Gross: ${r.gross}</b> · <b>Net: ${r.net}</b> (${esc(r.system)} minimum ${r.minimum})</p><p class="small">${esc(r.disclaimer)}</p>` : `<p class="err">${esc(r.error)}</p>`; };
}

// ---------- Live Hub ----------
export async function live(main) {
  setMeta('Live Hub', 'Scheduled live shows, tutorials and event replays.');
  const j = await api('/api/live'); const now = new Date().toISOString();
  const up = (j.streams || []).filter((s) => s.status === 'live' || (s.status === 'scheduled' && s.starts >= now.slice(0, 16))).sort((a, b) => a.starts.localeCompare(b.starts));
  const past = (j.streams || []).filter((s) => s.status === 'ended' && s.replay_url);
  main.innerHTML = `<div class="wrap sec">${crumbs([['Live Hub']])}<h1>Live Hub</h1><p>Live tutorials, event coverage and Q&amp;A. Videos open on the video site and never play by themselves.</p>${adSlot('live')}
   <section class="sec">${head('Live and coming up')}${up.length ? `<div class="stack">${up.map(stream).join('')}</div>` : empty('Nothing scheduled right now. Check back soon.')}</section>
   ${past.length ? `<section class="sec">${head('Replays')}<div class="stack">${past.map(stream).join('')}</div></section>` : ''}
   <section class="sec"><div class="two"><div class="card pad stack"><h3 style="margin:0">What's coming to the Live Hub</h3><ul class="small" style="margin:0;padding-left:18px"><li>How-to tutorials: rigging, ice safety, cleaning fish, tree-stand safety</li><li>Event coverage: BuckFever, First Cast days and tournaments</li><li>Q&amp;A with Wisconsin guides, shops and creators</li></ul><p class="small mute" style="margin:0">Shows are announced here and in the Facebook group first.</p></div>
    <div class="card pad stack"><h3 style="margin:0">Don't miss one</h3><p class="small" style="margin:0">Join the Wisconsin Outdoors Facebook group to hear when we go live, and turn on notifications in your account.</p><div class="row"><a class="btn sm" href="https://www.facebook.com/share/g/1CFf2qywBZ/" target="_blank" rel="noopener">Join the Facebook group</a><a class="btn sm" href="/account/notifications">Notification settings</a></div><p class="small mute" style="margin:0">Want to go live with us? <a href="/creators">Creators &amp; podcasts</a></p></div></div></section></div>`;
}
function stream(s) {
  return `<article class="card pad row" style="justify-content:space-between"><div style="min-width:0">${s.status === 'live' ? '<span class="badge blaze">LIVE NOW</span> ' : ''}<b>${esc(s.title)}</b><br><span class="small mute">${esc(fmtDate(s.starts, { weekday: 'short', month: 'short', day: 'numeric' }))} · ${esc(fmtTime(s.starts))}</span>${s.description ? `<p class="small">${esc(s.description)}</p>` : ''}</div>
   ${s.status === 'live' && s.watch_url ? `<a class="btn pri" href="${attr(s.watch_url)}" target="_blank" rel="noopener">▶ Watch</a>` : s.replay_url ? `<a class="btn" href="${attr(s.replay_url)}" target="_blank" rel="noopener">▶ Replay</a>` : s.watch_url ? `<a class="btn" href="${attr(s.watch_url)}" target="_blank" rel="noopener">Set a reminder</a>` : ''}</article>`;
}
export async function channel(main) { return live(main); }

// ---------- badges ----------
export async function badges(main, which) {
  setMeta('Badges', 'What each badge means and how it is verified.');
  const id = new URLSearchParams(location.search).get('id') || '';
  const B = [['Veteran', 'Shown only when the member asks for it and a person checked proof of service.'], ['Founding Partner', 'One of the first 50 paid Wisconsin partners, from billing records.'], ['Sponsor', 'An active sponsor, with dates from the sponsor record.'], ['Supporter', 'Helped Wisconsin Outdoors grow.'], ['Mentor', 'Helps new outdoors people; checked by a person.'], ['Community Good', 'Recognized for helping the community.'], ['Verified business', 'Ownership checked by a person.']];
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Badges']])}<h1>Badges</h1><p>Badges are given by a person after checking proof. They can expire or be removed, and every badge has a number you can check.</p>
   <div class="stack">${B.map(([t, d]) => `<div class="card pad"><b>${esc(t)}</b><br><span class="small">${esc(d)}</span></div>`).join('')}</div>
   <h2 style="margin-top:16px">Check a badge</h2><form id="bf" class="row"><label class="sr" for="bid">Badge number</label><input id="bid" class="field" style="flex:1" placeholder="bd-…" value="${attr(id)}"><button class="btn pri">Check</button></form><div id="br" role="status"></div></div>`;
  const check = async (v) => { const r = await api('/api/badges/verify?id=' + encodeURIComponent(v)); $('#br').innerHTML = r.ok ? `<div class="card pad" style="margin-top:10px">${r.badge.valid ? '✅ <b>Valid</b>' : '⚠️ <b>Not valid</b>'} · ${esc(r.badge.label || r.badge.kind)} ${esc(r.badge.level || '')}<br><span class="small">Issued by ${esc(r.badge.issuer || 'Wisconsin Outdoors')}${r.badge.ends ? ' · until ' + esc(fmtDate(r.badge.ends)) : ''}${r.badge.revoked_at ? ' · removed ' + esc(fmtDate(r.badge.revoked_at)) : ''}</span></div>` : `<p class="err">${esc(r.error)}</p>`; };
  $('#bf').onsubmit = (e) => { e.preventDefault(); const v = $('#bid').value.trim(); if (v) check(v); };
  if (id) check(id);
}
