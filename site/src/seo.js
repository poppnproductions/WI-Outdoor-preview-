// Wisconsin Outdoors: real page addresses for search engines (Google, Bing).
// The website itself is one page that switches views. These addresses give every important view its own
// address, title, description and short text, so search engines can list them. Visitors see the same page.
//   /directory  /maps  /events  /about  /forums  /community  /plans  /plan-an-adventure  /founding-partners  /business-of-the-month
//   /business/<name>   /events/<event id>   /county/<county>-county   /category/<category>
// Plain code, no outside packages.

import { PUBLIC_LISTING_COLS, PLANS, planKey, slugify, ensureSlugs } from '../../shared/core.js';

const SITE = 'https://wisconsin-outdoors.com';
const NAME = 'Wisconsin Outdoors';

export const SEO_PATHS = /^\/(directory|maps|events|about|forums|community|plans|plan-an-adventure|founding-partners|business-of-the-month|business|county|category)(\/[^/]*)?\/?$/;

// Main sections: address -> [view in the website, title, description]
const STATIC = {
  directory: ['directory', 'Wisconsin Outdoor Business Directory', 'Find Wisconsin bait shops, fishing and hunting guides, outfitters, campgrounds, cabins, boat rentals and other local outdoor businesses, by county and category.'],
  maps: ['map', 'Wisconsin Outdoor Maps: Boat Launches, Public Land, Parks & Trails', 'Map of Wisconsin boat launches, state parks, public hunting land, lakes, trails, campgrounds and local outdoor businesses, with directions.'],
  events: ['events', 'Wisconsin Outdoor Events Calendar', 'Fishing tournaments, hunting seasons, free fishing weekends, outdoor expos, kids events and community events across Wisconsin.'],
  about: ['about', 'About Wisconsin Outdoors', 'Wisconsin Outdoors is a community for everyone who loves the Wisconsin outdoors, especially kids, veterans, people with disabilities and families getting outside for the first time.'],
  forums: ['forums', 'Wisconsin Outdoors Forums: Fishing, Hunting, Ice & Trails', 'Talk fishing, hunting, ice conditions, ATV and snowmobile trails, camping and conservation with other Wisconsin outdoor people.'],
  community: ['feed', 'Wisconsin Outdoors Community Posts', 'Catches, hunting stories, trail reports and photos shared by the Wisconsin Outdoors community.'],
  plans: ['pricing', 'Listing Plans & Prices for Wisconsin Outdoor Businesses', 'Free, Starter and Growth listings for Wisconsin outdoor businesses, plus creator, podcast and nonprofit options.'],
  'plan-an-adventure': ['tools', 'Plan an Adventure in Wisconsin: Free Trip Tools', 'Free tools: what to do today, what is near you, this weekend in Wisconsin, a trip board, outdoor conditions, packing lists, accessible outdoors and the rules and license finder.'],
  'founding-partners': ['founding', 'Founding Partners | Wisconsin Outdoors', 'The first Wisconsin businesses, creators and podcasts to join Wisconsin Outdoors.'],
  'business-of-the-month': ['botm', 'Business of the Month | Wisconsin Outdoors', 'This month\'s featured Wisconsin outdoor business and past winners.'],
};

const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cut = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; };
const countySlug = (c) => slugify(String(c || '').replace(/\s+county$/i, '')) + '-county';

// Which plans get their own page (Free listings are a directory card and map pin only).
const pageOf = (plan) => (PLANS[plan] && PLANS[plan].page) || 'none';
export async function ownerPlans(db) {
  const { results } = await db.prepare(`SELECT listing_id, plan, billing, status FROM accounts WHERE listing_id IS NOT NULL AND status!='deleted'`).all();
  const o = {};
  for (const r of results) {
    const live = ['paid', 'comped', 'never'].includes(r.billing) || !(PLANS[r.plan] && PLANS[r.plan].cents);
    o[r.listing_id] = live && r.status !== 'suspended' ? r.plan : 'free';
  }
  return o;
}
export const planOf = (l, own) => (l.id in own ? own[l.id] : (PLANS[l.plan] ? l.plan : planKey(l.plan || '')));

export function robots() {
  // Search engines may read public pages. AI-training and AI-agent crawlers are asked to stay out (Cloudflare's bot settings block them too).
  const noAi = ['GPTBot', 'OAI-SearchBot', 'CCBot', 'Google-Extended', 'PerplexityBot', 'Bytespider',
    'Amazonbot', 'Applebot-Extended', 'Meta-ExternalAgent', 'FacebookBot', 'cohere-ai', 'Diffbot', 'ImagesiftBot', 'Omgilibot', 'Timpibot', 'YouBot'];
  return new Response(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /media/\n\n` + noAi.map((b) => `User-agent: ${b}\nDisallow: /\n`).join('\n') + `\nSitemap: ${SITE}/sitemap.xml\n`,
    { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}

export async function sitemap(env) {
  const db = env.DB;
  try { await ensureSlugs(db); } catch {}
  const urls = [[SITE + '/', 'daily', '1.0']];
  const { STATIC_PAGES } = await import('./pages.js');
  for (const k of Object.keys(STATIC_PAGES)) { if (k === '/' || /^\/(login|join|search|poppn-productions)$/.test(k)) continue; urls.push([SITE + k, /events|community|forums/.test(k) ? 'daily' : 'weekly', '0.8']); }
  const own = await ownerPlans(db);
  const { results: L } = await db.prepare(`SELECT id,slug,plan,county,category,out_of_state,updated_at FROM listings WHERE status='published' AND slug IS NOT NULL LIMIT 20000`).all();
  const counties = new Set(), cats = new Set();
  for (const l of L) {
    if (l.county && !l.out_of_state && !/state/i.test(l.county)) counties.add(countySlug(l.county));
    if (l.category) cats.add(slugify(l.category));
    if (pageOf(planOf(l, own)) !== 'none') urls.push([`${SITE}/business/${l.slug}`, 'weekly', '0.7', l.updated_at]);
  }
  const { results: P } = await db.prepare(`SELECT DISTINCT county FROM places WHERE status='published' AND county IS NOT NULL`).all();
  for (const p of P) counties.add(countySlug(p.county));
  for (const c of counties) urls.push([`${SITE}/county/${c}`, 'weekly', '0.6']);
  for (const c of cats) urls.push([`${SITE}/category/${c}`, 'weekly', '0.6']);
  const { results: E } = await db.prepare(`SELECT id,updated_at FROM events WHERE status='published' AND COALESCE(ends,starts) >= ? LIMIT 2000`).bind(new Date().toISOString().slice(0, 10)).all();
  for (const e of E) urls.push([`${SITE}/events/${encodeURIComponent(e.id)}`, 'weekly', '0.6', e.updated_at]);
  const xml = '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(([u, f, p, m]) => `<url><loc>${esc(u)}</loc>${m ? `<lastmod>${esc(String(m).slice(0, 10))}</lastmod>` : ''}<changefreq>${f}</changefreq><priority>${p}</priority></url>`).join('\n') + '\n</urlset>\n';
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}

// Builds the page for one address. Returns null when the address is not one of ours.
export async function seoPage(req, env, url) {
  const m = SEO_PATHS.exec(url.pathname);
  if (!m) return null;
  const top = m[1], rest = m[2] ? decodeURIComponent(m[2].slice(1)) : '';
  const db = env.DB;
  let page = null;
  try {
    if (STATIC[top] && !rest) {
      const [view, title, desc] = STATIC[top];
      page = { title: title + (title.includes(NAME) ? '' : ' | ' + NAME), desc, canonical: `${SITE}/${top}`, route: { view },
        body: `<h1>${esc(title)}</h1><p>${esc(desc)}</p>` };
      if (top === 'events') page.body += await eventList(db);
    } else if (top === 'business' && rest) {
      page = await businessPage(db, rest);
    } else if (top === 'events' && rest) {
      page = await eventPage(db, rest);
    } else if (top === 'county' && rest) {
      page = await countyPage(db, rest);
    } else if (top === 'category' && rest) {
      page = await categoryPage(db, rest);
    }
  } catch (e) { console.error('seo', e); page = null; }
  const shell = await env.ASSETS.fetch(new Request(url.origin + '/', { headers: { accept: 'text/html' } }));
  if (!page) {
    page = { title: 'Page not found | ' + NAME, desc: 'That page is not on Wisconsin Outdoors.', canonical: null, route: { view: 'home' }, noindex: true, status: 404,
      body: '<h1>Page not found</h1><p>That page is not on Wisconsin Outdoors. <a href="/">Go to the homepage</a>.</p>' };
  }
  return render(shell, page);
}

function render(shell, page) {
  const nav = '<nav><a href="/">Home</a> · <a href="/maps">Maps</a> · <a href="/events">Events</a> · <a href="/directory">Directory</a> · <a href="/community">Community</a> · <a href="/forums">Forums</a> · <a href="/plan-an-adventure">Plan an adventure</a> · <a href="/about">About</a></nav>';
  const head = [
    page.canonical ? `<link rel="canonical" href="${esc(page.canonical)}">` : '',
    page.canonical ? `<meta property="og:url" content="${esc(page.canonical)}">` : '',
    `<meta property="og:site_name" content="${NAME}">`,
    page.image ? `<meta property="og:image" content="${esc(page.image)}">` : '',
    page.noindex ? '<meta name="robots" content="noindex, follow">' : '',
    page.ld ? `<script type="application/ld+json">${JSON.stringify(page.ld).replace(/</g, '\\u003c')}</script>` : '',
    `<script>window.WO_ROUTE=${JSON.stringify(page.route || { view: 'home' }).replace(/</g, '\\u003c')};</script>`,
  ].join('');
  const seoBlock = `<div id="woseo" class="wrap" style="padding:16px;max-width:860px">${page.body}${nav}</div>`;
  const rw = new HTMLRewriter()
    .on('title', { element(el) { el.setInnerContent(page.title); } })
    .on('meta[name="description"]', { element(el) { el.setAttribute('content', page.desc); } })
    .on('meta[property="og:title"]', { element(el) { el.setAttribute('content', page.title); } })
    .on('meta[property="og:description"]', { element(el) { el.setAttribute('content', page.desc); } })
    .on('meta[name="robots"]', { element(el) { if (page.noindex) el.remove(); } })
    .on('meta[property="og:image"]', { element(el) { if (page.image) el.remove(); } })
    .on('link[rel="canonical"]', { element(el) { el.remove(); } })
    .on('head', { element(el) { el.append(head, { html: true }); } })
    .on('main#app', { element(el) { el.before(seoBlock, { html: true }); } });
  const res = rw.transform(shell);
  const h = new Headers(res.headers);
  h.set('content-type', 'text/html; charset=utf-8');
  h.set('cache-control', 'public, max-age=300');
  h.delete('content-length'); h.delete('etag');
  return new Response(res.body, { status: page.status || 200, headers: h });
}

async function eventList(db) {
  const { results } = await db.prepare(`SELECT id,title,starts,town,county FROM events WHERE status='published' AND COALESCE(ends,starts) >= ? ORDER BY starts LIMIT 60`)
    .bind(new Date().toISOString().slice(0, 10)).all();
  if (!results.length) return '';
  return '<h2>Coming up</h2><ul>' + results.map((e) => `<li><a href="/events/${encodeURIComponent(e.id)}">${esc(e.title)}</a>, ${esc(String(e.starts).slice(0, 10))}${e.town ? ', ' + esc(e.town) : ''}${e.county ? ' (' + esc(e.county) + ' County)' : ''}</li>`).join('') + '</ul>';
}

async function businessPage(db, slug) {
  const l = await db.prepare(`SELECT ${PUBLIC_LISTING_COLS} FROM listings WHERE slug=? AND status='published'`).bind(slugify(slug)).first();
  if (!l) return null;
  const own = await ownerPlans(db), plan = planOf(l, own), kind = pageOf(plan);
  const where = [l.town, l.county && !/state/i.test(l.county) ? l.county + ' County' : null, l.out_of_state ? null : 'Wisconsin'].filter(Boolean).join(', ');
  const title = `${l.name}${l.category ? ' – ' + l.category : ''}${l.town ? ' in ' + l.town + ', WI' : ''} | ${NAME}`;
  const desc = cut(l.seo_desc || l.description || `${l.name}${l.category ? ', ' + l.category.toLowerCase() : ''}${where ? ' in ' + where : ''}. Directions, contact and details on Wisconsin Outdoors.`, 160);
  const canonical = `${SITE}/business/${l.slug}`;
  const ld = { '@context': 'https://schema.org', '@type': 'LocalBusiness', name: l.name, url: canonical,
    description: kind === 'none' ? undefined : cut(l.description, 300) || undefined,
    address: (l.address || l.town) ? { '@type': 'PostalAddress', streetAddress: l.address || undefined, addressLocality: l.town || undefined, addressRegion: l.out_of_state ? undefined : 'WI', addressCountry: 'US' } : undefined,
    geo: l.lat != null && l.map_pin !== 'none' && l.map_pin !== 'area' ? { '@type': 'GeoCoordinates', latitude: l.lat, longitude: l.lon } : undefined,
    telephone: kind === 'none' ? undefined : l.phone || undefined, sameAs: [l.website, l.facebook].filter(Boolean),
    image: l.logo_media_id || l.image_media_id ? `${SITE}/media/${l.logo_media_id || l.image_media_id}` : undefined };
  const body = `<h1>${esc(l.name)}</h1><p>${esc([l.category, where].filter(Boolean).join(' · '))}</p>` +
    (kind !== 'none' && l.description ? `<p>${esc(cut(l.description, 600))}</p>` : '') +
    (l.county && !l.out_of_state ? `<p>More in <a href="/county/${countySlug(l.county)}">${esc(l.county)} County</a>${l.category ? ` and <a href="/category/${slugify(l.category)}">${esc(l.category)}</a>` : ''}.</p>` : '');
  // Free listings are a directory card and a map pin only (no page of their own), so this address opens the directory with that card.
  return { title: cut(l.seo_title || title, 70), desc, canonical, ld, image: ld.image, noindex: kind === 'none',
    route: kind === 'none' ? { view: 'directory', open: l.id } : { view: 'biz', id: l.id }, body };
}

async function eventPage(db, id) {
  const e = await db.prepare(`SELECT * FROM events WHERE id=? AND status='published'`).bind(id).first();
  if (!e) return null;
  const when = String(e.starts).slice(0, 10), where = [e.venue, e.town, e.county ? e.county + ' County' : null].filter(Boolean).join(', ');
  const desc = cut(e.description || `${e.title} on ${when}${where ? ' at ' + where : ''}.`, 160);
  const canonical = `${SITE}/events/${encodeURIComponent(e.id)}`;
  const ld = { '@context': 'https://schema.org', '@type': 'Event', name: e.title, startDate: e.starts, endDate: e.ends || undefined,
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode', eventStatus: 'https://schema.org/EventScheduled',
    location: { '@type': 'Place', name: e.venue || e.town || 'Wisconsin', address: { '@type': 'PostalAddress', addressLocality: e.town || undefined, addressRegion: 'WI', addressCountry: 'US' } },
    description: cut(e.description, 300) || undefined, organizer: e.organizer ? { '@type': 'Organization', name: e.organizer } : undefined,
    isAccessibleForFree: e.admission === 'free' ? true : undefined, url: canonical };
  return { title: cut(`${e.title} (${when})`, 60) + ' | ' + NAME, desc, canonical, ld, route: { view: 'events', ev: e.id },
    body: `<h1>${esc(e.title)}</h1><p>${esc(when)}${where ? ' · ' + esc(where) : ''}</p>${e.description ? `<p>${esc(cut(e.description, 600))}</p>` : ''}${e.source_url ? `<p><a href="${esc(e.source_url)}" rel="nofollow">Official details</a></p>` : ''}` };
}

async function countyPage(db, slug) {
  const name0 = slug.replace(/-county$/, '');
  const { results: L } = await db.prepare(`SELECT id,name,category,town,county,slug FROM listings WHERE status='published' AND county IS NOT NULL LIMIT 20000`).all();
  const list = L.filter((l) => slugify(l.county) === name0);
  const { results: P } = await db.prepare(`SELECT name,layer,county FROM places WHERE status='published' AND county IS NOT NULL LIMIT 20000`).all();
  const places = P.filter((p) => slugify(p.county) === name0);
  if (!list.length && !places.length) return null;
  const county = (list[0] || places[0]).county.replace(/\s+county$/i, '');
  const title = `${county} County, Wisconsin: Outdoor Businesses, Boat Launches & Places`;
  const desc = cut(`Outdoor businesses, boat launches, parks and public land in ${county} County, Wisconsin, with maps and directions on Wisconsin Outdoors.`, 160);
  const body = `<h1>${esc(title)}</h1>` + (list.length ? `<h2>Businesses</h2><ul>${list.slice(0, 200).map((l) => `<li><a href="/business/${esc(l.slug)}">${esc(l.name)}</a>${l.category ? ' – ' + esc(l.category) : ''}${l.town ? ', ' + esc(l.town) : ''}</li>`).join('')}</ul>` : '') +
    (places.length ? `<h2>Places</h2><ul>${places.slice(0, 200).map((p) => `<li>${esc(p.name)}</li>`).join('')}</ul>` : '');
  return { title: cut(title, 70) + ' | ' + NAME, desc, canonical: `${SITE}/county/${countySlug(county)}`, route: { view: 'directory', county }, body };
}

async function categoryPage(db, slug) {
  const { results: L } = await db.prepare(`SELECT id,name,category,town,county,slug FROM listings WHERE status='published' AND category IS NOT NULL LIMIT 20000`).all();
  const list = L.filter((l) => slugify(l.category) === slugify(slug));
  if (!list.length) return null;
  const cat = list[0].category;
  const title = `Wisconsin ${cat}`;
  const desc = cut(`${cat} in Wisconsin: ${list.slice(0, 4).map((l) => l.name).join(', ')}${list.length > 4 ? ' and more' : ''}. Find them on the Wisconsin Outdoors directory and map.`, 160);
  const body = `<h1>${esc(title)}</h1><ul>${list.slice(0, 300).map((l) => `<li><a href="/business/${esc(l.slug)}">${esc(l.name)}</a>${l.town ? ', ' + esc(l.town) : ''}${l.county ? ' (' + esc(l.county) + (/state/i.test(l.county) ? '' : ' County') + ')' : ''}</li>`).join('')}</ul>`;
  return { title: cut(title, 60) + ' | ' + NAME, desc, canonical: `${SITE}/category/${slugify(cat)}`, route: { view: 'directory', cat }, body };
}
