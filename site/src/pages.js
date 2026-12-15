// V28 server-rendered pages: every public URL returns real HTML (title, description, canonical, Open Graph, JSON-LD and
// the main text), so Google and share previews work. The app script then takes over navigation in the browser.
import { PLANS, slugify } from '../../shared/core.js';
import { ownerPlans, planOf } from './seo.js';

// Old addresses keep working.
const MOVED = { '/plans': '/pricing', '/plan-an-adventure': '/tools', '/map': '/maps', '/feed': '/community', '/founding': '/founding-partners', '/botm': '/business-of-the-month' };

const SITE = 'https://wisconsin-outdoors.com';
const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cut = (t, n) => { t = String(t || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…' : t; };
const OG = '/img/hero-backyard.jpg';

// Static routes: [title, description, h1, short intro]. Unique titles and descriptions for each public page.
export const STATIC_PAGES = {
  '/': ['Wisconsin Outdoors: Fish. Hunt. Play. Everything outdoors in Wisconsin', 'Find Wisconsin places, outdoor businesses, events and conditions, plan trips with free branded planners, share outdoor life with the community and play Fish. Hunt. Play.', 'Everything outdoors in Wisconsin. Everyone\'s invited.', 'Maps, events, local businesses, free trip tools, community and games — one place for Wisconsin outdoors.'],
  '/community': ['Community: Wisconsin outdoor posts, catches and reports', 'Catches, hunting stories, trail and ice reports and photos shared by the Wisconsin Outdoors community.', 'Community', 'Share outdoor life with Wisconsin outdoors people.'],
  '/explore': ['Explore Wisconsin: regions, lakes, trails and activities', 'Explore Wisconsin by region and activity: Northwoods, lakes and rivers, fishing, hunting, camping, trails, paddling, ATV/UTV, snowmobile, food, shops and guides.', 'Explore Wisconsin', 'Pick a region or activity to see places, businesses, events and posts.'],
  '/maps': ['Wisconsin Outdoor Maps: boat launches, parks, trails and public land', 'Map of Wisconsin boat launches, parks, campgrounds, ranges, trails and local outdoor businesses, with directions and layers.', 'Wisconsin outdoor maps', 'Boat access, parks, camping, ranges, trails and businesses on one map.'],
  '/events': ['Wisconsin Outdoor Events Calendar', 'Fishing tournaments, hunting season dates, free events, kids and veterans events across Wisconsin, on one calendar.', 'Events', 'One calendar for Wisconsin outdoor events and official season dates.'],
  '/directory': ['Wisconsin Outdoor Business Directory', 'Find Wisconsin bait shops, guides, outfitters, campgrounds, cabins, ranges, marinas and other outdoor businesses by county and category.', 'Business directory', 'Local Wisconsin outdoor businesses, free to list.'],
  '/tools': ['Free Wisconsin Trip Planning Tools', 'Ask Wisconsin Outdoors plus free tools: what to do today, near me, this weekend, road-trip planner with branded PDF, conditions, packing list, accessible outdoors and rules finder.', 'Free tools', 'Plan Wisconsin outdoor trips with real places, events and official sources.'],
  '/games': ['Fish. Hunt. Play. Free Wisconsin outdoor games', 'Free 3D Wisconsin fishing and hunting games: backyard dock, Lake Winnebago, Wolf River, ice fishing and safe, non-graphic hunting with DNR safety rules.', 'Fish. Hunt. Play.', 'Two free Wisconsin outdoor games for kids and adults.'],
  '/business-of-the-month': ['Business of the Month | Wisconsin Outdoors', 'This month\'s featured Wisconsin outdoor business and past winners.', 'Business of the Month', 'A Wisconsin outdoor business recognized for helping the community.'],
  '/business-of-the-week': ['Business of the Week | Wisconsin Outdoors', 'This week\'s featured Wisconsin outdoor business.', 'Business of the Week', 'A featured Wisconsin outdoor business.'],
  '/pricing': ['Plans & Prices for Wisconsin Outdoor Businesses, Creators and Podcasts', 'Free listing, Wisconsin Starter and Growth, out-of-state plans, creator and podcast plans, Founding Partner prices and Shop product add-ons.', 'Plans and pricing', 'Free to list. Paid plans help you stand out.'],
  '/founding-partners': ['Founding Partners | Wisconsin Outdoors', 'The first 50 paid Wisconsin businesses, creators and podcasts keep their Founding Partner rate while subscribed.', 'Founding Partners', 'The first 50 Wisconsin partners.'],
  '/supporters': ['Hall of Supporters | Wisconsin Outdoors', 'The Founding Partners, sponsors and supporters who help Wisconsin Outdoors grow.', 'Hall of Supporters', 'Thank you to the people and businesses who help.'],
  '/add-business': ['Add a New Business | Wisconsin Outdoors', 'Add a Wisconsin outdoor business that is not in the directory yet. Free to list.', 'Add a new business', 'For a business that is not listed yet.'],
  '/claim': ['Find and Claim an Existing Listing | Wisconsin Outdoors', 'Search the directory, select your exact business and start ownership verification.', 'Find and claim an existing listing', 'Already listed? Claim it.'],
  '/advertise': ['Advertise on Wisconsin Outdoors', 'Featured placements, Business of the Week and Month, sponsorships, event boosts and more, clearly labeled and fairly rotated.', 'Advertise', 'Reach Wisconsin outdoor people.'],
  '/sponsors': ['Sponsors | Wisconsin Outdoors', 'The sponsors who help pay for kids\' gear, veteran outings, community events and BuckFever.', 'Sponsors', 'Thank you to our sponsors.'],
  '/shop': ['Shop Wisconsin Outdoors and local makers', 'Wisconsin Outdoors decals and gear plus products from participating Wisconsin businesses, creators and podcasts.', 'Shop', 'Products from Wisconsin Outdoors and participating businesses.'],
  '/creators': ['Wisconsin Outdoor Creators and Podcasts', 'Wisconsin outdoor creators, podcasts and pages, all welcome.', 'Creators and podcasts', 'Wisconsin outdoor voices.'],
  '/samples': ['Sample Listings | Wisconsin Outdoors', 'See what Free, Starter, Growth, creator and podcast listings look like.', 'Sample listings', 'Every sample is labeled Sample.'],
  '/designer': ['Micro-site Designer | Wisconsin Outdoors', 'Try the Growth micro-site looks, backgrounds, fonts and buttons.', 'Micro-site designer', 'Try the looks.'],
  '/forums': ['Forums: Wisconsin fishing, hunting, ice and trails', 'Topic boards for longer conversations about Wisconsin fishing, hunting, ice, trails, camping and more.', 'Forums', 'Longer conversations by topic.'],
  '/kids': ['Kids & Families | Wisconsin Outdoors', 'Games, first-catch certificates, family activities and parent-submitted achievements, with strong child-safety protections.', 'Kids & Families', 'Getting kids outdoors, safely.'],
  '/veterans': ['Veterans | Wisconsin Outdoors', 'Veteran recognition, Thank-You Thursday, veteran outings and veteran-owned businesses.', 'Veterans', 'Thank you for your service.'],
  '/volunteer': ['Volunteer | Wisconsin Outdoors', 'Help at outings and events with Wisconsin Outdoors.', 'Volunteer', 'Help get people outdoors.'],
  '/buckfever': ['BuckFever | Wisconsin Outdoors', 'BuckFever: Wisconsin Outdoors\' hunting-season buck contest, honoring outdoorsmen we\'ve lost.', 'BuckFever', 'All hunting-season bucks count.'],
  '/scoring': ['Trophy Scoring Basics (Estimates Only) | Wisconsin Outdoors', 'How Boone and Crockett and Pope and Young scoring work, how to photograph a rack and where to find a certified measurer.', 'Trophy scoring basics', 'Estimates only. Official scores come from certified measurers.'],
  '/live': ['Live Hub | Wisconsin Outdoors', 'Scheduled live shows, tutorials and event replays from Wisconsin Outdoors.', 'Live Hub', 'Live tutorials and events.'],
  '/badges': ['Badges and Recognition | Wisconsin Outdoors', 'What each Wisconsin Outdoors badge means and how it is verified.', 'Badges', 'Recognition, explained.'],
  '/dnr-licensing': ['Wisconsin DNR, Licenses and Rules (Official Links)', 'Official Wisconsin DNR links for fishing and hunting licenses, regulations, seasons, boating, ATV, snowmobile and parks.', 'DNR & licensing', 'Official links. Official DNR rules always control.'],
  '/poppn-productions': ['Need a Website? Popp\'N Productions', 'Popp\'N Productions helps Wisconsin outdoor businesses with video, social media, websites and SEO, with member discounts.', 'Need a website?', 'Popp\'N Productions member discounts.'],
  '/facebook-post': ['Share a Post on the Wisconsin Outdoors Facebook Page', 'Send a post for the Wisconsin Outdoors Facebook page. Community posts are free.', 'Share a post on Facebook', 'Community posts are free.'],
  '/about': ['About Wisconsin Outdoors', 'Wisconsin Outdoors is a statewide community and discovery platform for everything outdoors in Wisconsin, and everyone is invited.', 'About Wisconsin Outdoors', 'Fish. Hunt. Play.'],
  '/feedback': ['Feedback and Contact | Wisconsin Outdoors', 'Tell Wisconsin Outdoors what to fix or add.', 'Feedback and contact', 'Every message is read.'],
  '/legal': ['Policies | Wisconsin Outdoors', 'Terms, privacy, community guidelines, listing rules, events, refunds, ads and copyright policies.', 'Policies', 'The rules for using Wisconsin Outdoors.'],
  '/more': ['Everything on Wisconsin Outdoors', 'Every section of Wisconsin Outdoors in one place.', 'More', 'Everything on Wisconsin Outdoors.'],
  '/search': ['Search Wisconsin Outdoors', 'Search places, businesses, events, posts and tools.', 'Search', ''],
  '/login': ['Log in | Wisconsin Outdoors', 'Log in to Wisconsin Outdoors.', 'Log in', ''],
  '/join': ['Join Wisconsin Outdoors (free)', 'Join free as a community member, business, nonprofit, creator or podcast.', 'Join Wisconsin Outdoors', ''],
};
const NOINDEX = /^\/(account|messages|notifications|login|join|forgot|reset|verify|guardian|community\/new|shop\/list|offline|search)(\/|$)/;

function shell({ path, title, desc, h1, intro, body = '', ld = null, og = OG, noindex = false, staging }) {
  const canonical = SITE + (path === '/' ? '/' : path);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">${noindex ? '' : `<link rel="canonical" href="${esc(canonical)}">`}
${noindex || staging ? '<meta name="robots" content="noindex,nofollow">' : ''}
<meta property="og:type" content="website"><meta property="og:site_name" content="Wisconsin Outdoors"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${esc(canonical)}"><meta property="og:image" content="${esc(og.startsWith('http') ? og : SITE + og)}"><meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#1f4a35"><link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/img/icon-192.png"><link rel="apple-touch-icon" href="/img/icon-192.png">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Alfa+Slab+One&family=Barlow+Condensed:wght@600;700;800&family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/app/app.css?v=${VERSION}">
${ld ? `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>` : ''}
</head><body><div id="shell-top"><header class="top"><div class="wrap bar"><a href="/"><img src="/img/logo-white.png" alt="Wisconsin Outdoors" width="63" height="40"></a></div></header></div>
<main id="main" tabindex="-1" data-ssr="${esc(path)}"><div class="wrap sec"><h1>${esc(h1)}</h1>${intro ? `<p>${esc(intro)}</p>` : ''}${body}<noscript><p>Wisconsin Outdoors works best with JavaScript turned on.</p></noscript></div></main>
<div id="shell-foot"></div><div id="shell-bottom"></div>
<script type="module" src="/app/app.js"></script></body></html>`;
}
export const VERSION = '28.0.1';

export async function renderPage(req, env, url) {
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const staging = env.STAGING === '1';
  const html = (o, status = 200) => new Response(shell({ path, staging, noindex: NOINDEX.test(path), ...o }), { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'referrer-policy': 'strict-origin-when-cross-origin' } });
  let m;
  if (MOVED[path]) return Response.redirect(url.origin + MOVED[path] + url.search, 301);
  if ((m = path.match(/^\/category\/([a-z0-9-]+)$/))) {
    const name = m[1].replace(/-/g, ' ').replace(/\b\w/g, (x) => x.toUpperCase());
    return html({ title: `${name} in Wisconsin | Wisconsin Outdoors Directory`, desc: `Wisconsin ${name.toLowerCase()} businesses by county, with directions.`, h1: name, intro: '', ld: breadcrumbs([['Directory', '/directory'], [name, path]]) });
  }
  if (STATIC_PAGES[path]) {
    const [title, desc, h1, intro] = STATIC_PAGES[path];
    const ld = path === '/' ? { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Wisconsin Outdoors', url: SITE, potentialAction: { '@type': 'SearchAction', target: SITE + '/search?q={q}', 'query-input': 'required name=q' } } : breadcrumbs([[h1, path]]);
    return html({ title, desc, h1, intro, ld });
  }
  if ((m = path.match(/^\/business\/([a-z0-9-]+)$/))) {
    const l = await env.DB.prepare(`SELECT id,name,category,town,county,address,lat,lon,description,tagline,slug,plan,phone,website,claimed,status FROM listings WHERE (slug=? OR id=? OR id=?) AND status='published'`).bind(m[1], m[1], 'wo-' + m[1]).first();
    if (!l) {
      const al = await env.DB.prepare(`SELECT l.slug FROM listing_aliases a JOIN listings l ON l.id=a.new_id WHERE (a.old_slug=? OR a.old_id=?) AND l.status='published'`).bind(m[1], m[1]).first().catch(() => null);
      if (al && al.slug && al.slug !== m[1]) return Response.redirect(url.origin + '/business/' + al.slug, 301);
      return html({ title: 'Business not found | Wisconsin Outdoors', desc: 'This listing is not available.', h1: 'Business not found', intro: 'It may have moved or been removed.', noindex: true }, 404);
    }
    if (l.slug && m[1] !== l.slug) return Response.redirect(url.origin + '/business/' + l.slug, 301);
    const plan = planOf(l, await ownerPlans(env.DB));
    const paid = (PLANS[plan] || {}).page && PLANS[plan].page !== 'none';
    const oos = !!l.out_of_state || /out[ -]of[ -]state/i.test(l.county || '');
    const where = [l.town, oos ? 'ships to Wisconsin' : l.county ? l.county + ' County' : ''].filter(Boolean).join(', ');
    const desc = paid && l.description ? cut(l.description, 155) : `${l.name}${l.category ? ', ' + l.category : ''}${where ? ', ' + where : ''}${oos ? '' : ', Wisconsin'}. Directions and details on Wisconsin Outdoors.`;
    const ld = paid ? { '@context': 'https://schema.org', '@type': 'LocalBusiness', name: l.name, description: l.description || undefined, url: SITE + '/business/' + l.slug,
      address: { '@type': 'PostalAddress', streetAddress: l.address || undefined, addressLocality: l.town || undefined, addressRegion: oos ? undefined : 'WI', addressCountry: 'US' }, image: l.image_media_id || l.logo_media_id ? SITE + '/media/' + (l.image_media_id || l.logo_media_id) : undefined,
      geo: l.lat != null ? { '@type': 'GeoCoordinates', latitude: l.lat, longitude: l.lon } : undefined, telephone: l.phone || undefined } : breadcrumbs([['Directory', '/directory'], [l.name, path]]);
    return html({ title: `${l.name}${where ? ' – ' + where : ''} | Wisconsin Outdoors`, desc, h1: l.name, intro: [l.category, where].filter(Boolean).join(' · '), body: paid && l.description ? `<p>${esc(cut(l.description, 400))}</p>` : '', ld, noindex: !paid, ...(paid && (l.image_media_id || l.logo_media_id) ? { og: '/media/' + (l.image_media_id || l.logo_media_id) } : {}) });
  }
  if ((m = path.match(/^\/events\/([^/]+)$/))) {
    const e = await env.DB.prepare(`SELECT * FROM events WHERE id=? AND status='published'`).bind(m[1]).first().catch(() => null);
    if (!e) return html({ title: 'Event not found | Wisconsin Outdoors', desc: 'This event is not available.', h1: 'Event not found', intro: '', noindex: true }, 404);
    const ld = { '@context': 'https://schema.org', '@type': 'Event', name: e.title, startDate: e.starts, endDate: e.ends || undefined, description: e.description || undefined,
      location: { '@type': 'Place', name: e.venue || e.town || 'Wisconsin', address: { '@type': 'PostalAddress', addressLocality: e.town || undefined, addressRegion: 'WI', addressCountry: 'US' } },
      isAccessibleForFree: e.admission === 'free' ? true : undefined, url: SITE + path };
    return html({ title: `${e.title} | Wisconsin Outdoors Events`, desc: cut(e.description || `${e.title}${e.town ? ' in ' + e.town : ''}, Wisconsin.`, 155), h1: e.title, intro: [e.starts && e.starts.slice(0, 10), e.town, e.county && e.county + ' County'].filter(Boolean).join(' · '), ld });
  }
  if ((m = path.match(/^\/post\/(po-[a-z0-9]+)$/))) {
    const p = await env.DB.prepare(`SELECT id,author,body,created_at FROM posts WHERE id=? AND status='published'`).bind(m[1]).first().catch(() => null);
    if (!p) return html({ title: 'Post not available | Wisconsin Outdoors', desc: 'This post is not available.', h1: 'Post not available', intro: '', noindex: true }, 404);
    return html({ title: `${cut(p.body, 60)} | Wisconsin Outdoors Community`, desc: cut(p.body, 155), h1: 'Post by ' + p.author, intro: cut(p.body, 300) });
  }
  if ((m = path.match(/^\/county\/([a-z0-9-]+)$/))) {
    const c = m[1].replace(/-county$/, '').replace(/-/g, ' ').replace(/\b\w/g, (x) => x.toUpperCase()).replace(/^St /, 'St. ');
    const [L, P] = await Promise.all([
      env.DB.prepare(`SELECT name,slug,category,town FROM listings WHERE status='published' AND lower(county)=lower(?) ORDER BY name LIMIT 200`).bind(c).all(),
      env.DB.prepare(`SELECT name,layer FROM places WHERE status='published' AND lower(county)=lower(?) ORDER BY name LIMIT 200`).bind(c).all()]);
    const body = (L.results.length ? `<h2>Businesses</h2><ul>${L.results.map((l) => `<li><a href="/business/${esc(l.slug)}">${esc(l.name)}</a>${l.category ? ' – ' + esc(l.category) : ''}${l.town ? ', ' + esc(l.town) : ''}</li>`).join('')}</ul>` : '')
      + (P.results.length ? `<h2>Places</h2><ul>${P.results.slice(0, 60).map((p) => `<li>${esc(p.name)}${p.layer ? ' – ' + esc(p.layer) : ''}</li>`).join('')}</ul>` : '');
    return html({ title: `${c} County, Wisconsin: outdoor places, businesses and events`, desc: `Outdoor places, boat access, parks, businesses and events in ${c} County, Wisconsin.`, h1: `${c} County`, intro: '', body, ld: breadcrumbs([['Explore', '/explore'], [c + ' County', path]]) });
  }
  if ((m = path.match(/^\/p\/([a-z0-9-]+)$/))) { const it = (((await env.DB.prepare(`SELECT published FROM cms WHERE key='pages'`).first().catch(() => null)) || {}).published || '{"items":[]}'); let P = []; try { P = JSON.parse(it).items || []; } catch {} const pg = P.find((x) => x.slug === m[1] && x.on !== false); if (pg) return html({ title: pg.title + ' | Wisconsin Outdoors', desc: cut(pg.body, 155), h1: pg.title, intro: cut(pg.body, 300) }); }
  if ((m = path.match(/^\/legal\/([a-z-]+)$/))) return html({ title: `${m[1].replace(/-/g, ' ').replace(/\b\w/g, (x) => x.toUpperCase())} | Wisconsin Outdoors`, desc: 'Wisconsin Outdoors policy.', h1: m[1].replace(/-/g, ' '), intro: '' });
  if ((m = path.match(/^\/(tools|explore|games|forums|samples|badges|live)\/([a-z0-9-]+)(?:\/.*)?$/))) {
    const base = STATIC_PAGES['/' + m[1]];
    const name = m[2].replace(/-/g, ' ').replace(/\b\w/g, (x) => x.toUpperCase());
    return html({ title: `${name} | ${base ? base[2] : 'Wisconsin Outdoors'} | Wisconsin Outdoors`, desc: base ? base[1] : '', h1: name, intro: '' });
  }
  if (/^\/(account|messages|notifications|forgot|reset|verify|guardian|community\/new|shop\/list|offline|u\/|forums\/|trip\/|messages\/)/.test(path)) return html({ title: 'Wisconsin Outdoors', desc: 'Wisconsin Outdoors', h1: '', intro: '', noindex: true });
  return html({ title: 'Page not found | Wisconsin Outdoors', desc: 'This page is not on Wisconsin Outdoors.', h1: 'That page isn\'t here', intro: 'It may have moved.', noindex: true }, 404);
}
function breadcrumbs(items) {
  return { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [['Home', '/'], ...items].map(([n, u], i) => ({ '@type': 'ListItem', position: i + 1, name: n, item: SITE + u })) };
}
