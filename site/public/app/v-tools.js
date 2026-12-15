// Explore, maps, events, counties, free tools (trip planner, packing, conditions, near me, weekend, ask), DNR links.
import { $, $$, esc, attr, S, api, ICON, setMeta, fmtDate, fmtTime, store, toast, sheet, closeSheet, needLogin, formData, directions, COUNTIES, countyOptions, slugify, media, go } from './app.js';
import { LAYER_INFO, categoryIcon } from './icons.js';
import { listings, places, events, bizCard, eventCard, adSlot, head, crumbs, empty, where, bizHref, pager, markSaved, weatherIcon } from './ui.js';
import { EXPLORE_TILES, tile } from './v-home.js';
import { makePdf } from './pdf.js';
import { COUNTY_SEATS } from './counties.js';

// ---------- activities ----------
const ACT = {
  fishing: { t: 'Fishing', layers: ['fish', 'boat'], cats: /bait|tackle|fish|charter|marina|boat/i, text: 'Lakes, rivers, piers and boat launches, plus the bait shops and guides who know them.' },
  'ice-fishing': { t: 'Ice fishing', layers: ['boat', 'fish'], cats: /bait|tackle|fish|guide/i, text: 'Never trust ice you have not checked. Ask local bait shops about conditions. Four inches of clear ice is the usual minimum for walking.' },
  hunting: { t: 'Hunting', layers: ['range', 'hunting'], cats: /hunt|archery|range|taxiderm|gun/i, text: 'Public hunting land, ranges and the shops that help. Always follow DNR seasons, tags and registration rules.' },
  boating: { t: 'Lakes & boat launches', layers: ['boat'], cats: /marina|boat/i, text: 'Boat access sites across Wisconsin with directions.' },
  paddling: { t: 'Paddling', layers: ['boat', 'trail'], cats: /kayak|canoe|paddl|outfit/i, text: 'Rivers and lakes for kayaks and canoes, plus outfitters and rentals.' },
  camping: { t: 'Camping & cabins', layers: ['camp'], cats: /camp|rv|cabin|resort|lodg/i, text: 'Campgrounds, RV parks, cabins and resorts.' },
  hiking: { t: 'Trails & parks', layers: ['trail', 'park'], cats: /trail|park/i, text: 'Trailheads, state parks and natural areas.' },
  biking: { t: 'Biking', layers: ['trail'], cats: /bike|cycl/i, text: 'Rail-trails and bike-friendly parks.' },
  atv: { t: 'ATV & UTV', layers: ['trail'], cats: /atv|utv|powersport/i, text: 'Check county ATV/UTV route rules and trail openings before you ride.' },
  snowmobile: { t: 'Snowmobile', layers: ['trail'], cats: /snow/i, text: 'Trail conditions change daily; check county trail reports.' },
  northwoods: { t: 'Northwoods', layers: ['camp', 'boat', 'park'], counties: ['Vilas', 'Oneida', 'Forest', 'Iron', 'Price', 'Sawyer', 'Bayfield', 'Ashland', 'Florence', 'Lincoln', 'Langlade', 'Washburn'], cats: /./, text: 'Lakes, forests and small towns of northern Wisconsin.' },
  food: { t: 'Supper clubs & food', layers: [], cats: /restaur|food|bar|grill|cafe|supper|brew/i, text: 'Supper clubs, diners and fish fries near the water.' },
  shops: { t: 'Bait, tackle & shops', layers: [], cats: /bait|tackle|gear|shop|sport|outdoor/i, text: 'Local bait shops and outdoor stores.' },
  guides: { t: 'Guides & outfitters', layers: [], cats: /guide|outfit|charter/i, text: 'Fishing and hunting guides, charters and outfitters.' },
  ranges: { t: 'Ranges & archery', layers: ['range'], cats: /archery|range|shoot/i, text: 'Public and private shooting and archery ranges.' },
  parks: { t: 'State parks', layers: ['park'], cats: /park/i, text: 'Wisconsin state parks, forests and natural areas.' },
  wildlife: { t: 'Wildlife watching', layers: ['park', 'trail'], cats: /nature|wildlife/i, text: 'Quiet places to see eagles, cranes, deer and more.' },
  kids: { t: 'Kids & families', layers: ['park', 'fish'], tag: 'family', text: 'Easy, family-friendly places: piers, parks and short trails.' },
  accessible: { t: 'Accessible outdoors', layers: [], tag: 'accessible', text: 'Look for accessible piers, paved trails and adaptive programs. Call ahead to confirm access details.' },
};
const placeLayer = (p) => String(p.layer || '').toLowerCase();
// Curated audience tags (set in admin): Kids & families and Accessible never use broad category matching.
export const hasTag = (x, t) => { try { return (Array.isArray(x.audience) ? x.audience : JSON.parse(x.audience || '[]')).includes(t); } catch { return false; } };
function actPlaces(a) { const P = places(); return P.filter((p) => (a.layers.some((l) => placeLayer(p).includes(l)) || (a.tag && hasTag(p, a.tag))) && (!a.counties || a.counties.includes(p.county))); }
function actBiz(a) { return listings().filter((l) => (a.tag ? hasTag(l, a.tag) : a.cats.test(l.category || '')) && (!a.counties || a.counties.includes(l.county))); }

export async function explore(main) {
  setMeta('Explore Wisconsin', 'Explore Wisconsin by activity and region.');
  main.innerHTML = `<div class="wrap sec">${crumbs([['Explore']])}<h1>Explore Wisconsin</h1><p class="mute">Pick an activity or region. Each page shows places on the map, local businesses, events and posts.</p>
    <div class="tiles" style="margin-top:14px">${EXPLORE_TILES.map(tile).join('')}</div>
    <section class="sec"><h2>By county</h2><form id="cf" class="row"><label class="sr" for="cty">County</label><select id="cty" class="field" style="max-width:280px">${countyOptions('', 'Pick a county')}</select><button class="btn">Go</button></form></section>${adSlot('county')}</div>`;
  $('#cf').onsubmit = (e) => { e.preventDefault(); const c = $('#cty').value; if (c) go('/county/' + slugify(c) + '-county'); };
}
export async function exploreTile(main, id) {
  const a = ACT[id];
  if (!a) { const t = EXPLORE_TILES.find((x) => x[0] === id); if (!t) { main.innerHTML = '<div class="wrap sec"><h1>Not found</h1></div>'; return; } }
  const P = actPlaces(a), B = actBiz(a), E = events().filter((e) => new RegExp(a.t.split(' ')[0], 'i').test((e.category || '') + ' ' + e.title)).slice(0, 6);
  setMeta(a.t + ' in Wisconsin', a.text);
  main.innerHTML = `<div class="wrap sec">${crumbs([['Explore', '/explore'], [a.t]])}<h1>${esc(a.t)} in Wisconsin</h1><p>${esc(a.text)}</p>
   <div class="row"><a class="btn pri" href="/maps?act=${attr(id)}">${ICON.map} See on the map</a><a class="btn" href="/tools/road-trip">Plan a trip</a><a class="btn ghost" href="/dnr-licensing">Rules &amp; licenses</a></div>
   ${B.length ? `<section class="sec">${head('Businesses', B.length + ' listed')}${pager(B, 9, (l) => bizCard(l))}</section>` : ''}
   ${P.length ? `<section class="sec">${head('Places', P.length + ' on the map')}<div class="dir">${P.slice(0, 12).map(placeCard).join('')}</div>${P.length > 12 ? `<p><a class="btn" href="/maps?act=${attr(id)}">See all ${P.length} on the map</a></p>` : ''}</section>` : ''}
   ${E.length ? `<section class="sec">${head('Events')}<div class="two">${E.map(eventCard).join('')}</div></section>` : ''}
   ${!B.length && !P.length ? empty('We are still adding places for this one. Know a good spot or business?', '<a class="btn pri" href="/add-business">Add a business</a> <a class="btn" href="/feedback">Suggest a place</a>') : ''}</div>`;
  markSaved(main);
}
function placeCard(p) {
  const li = Object.entries(LAYER_INFO).find(([k]) => placeLayer(p).includes(k)); const info = li ? li[1] : ['Place', 'pin'];
  return `<article class="card biz"><div class="bizimg icon" aria-hidden="true">${ICON[info[1]] || ICON.pin}</div><div><span class="tag">${esc(info[0])}</span><h3>${esc(p.name)}</h3><div class="mute small">${esc(p.county ? p.county + ' County' : '')}</div>${p.description ? `<p class="small">${esc(String(p.description).slice(0, 160))}</p>` : ''}</div>
   <div class="bizacts"><a class="btn sm" href="${attr(directions(p.lat, p.lon))}" target="_blank" rel="noopener">${ICON.pin} Directions</a><a class="btn sm ghost" href="/maps?place=${attr(p.id)}">Map</a><button class="btn sm ghost" data-save="place:${attr(p.id)}" data-label="${attr(p.name)}" aria-label="Save ${attr(p.name)}">${ICON.save}</button></div></article>`;
}

// ---------- maps ----------
let leafletP = null;
function loadLeaflet() {
  if (window.L && window.L.markerClusterGroup) return Promise.resolve(window.L);
  if (!leafletP) leafletP = new Promise((res, rej) => {
    for (const h of ['/vendor/leaflet.css', '/vendor/MarkerCluster.css', '/vendor/MarkerCluster.Default.css']) { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = h; document.head.appendChild(l); }
    const s = document.createElement('script'); s.src = '/vendor/leaflet.js'; s.onerror = rej;
    s.onload = () => { const c = document.createElement('script'); c.src = '/vendor/leaflet.markercluster.js'; c.onload = () => res(window.L); c.onerror = rej; document.head.appendChild(c); };
    document.head.appendChild(s);
  });
  return leafletP;
}
export async function maps(main) {
  setMeta('Wisconsin outdoor maps', 'Boat access, parks, camping, ranges, trails and local businesses on one map.');
  const q = new URLSearchParams(location.search);
  const act = ACT[q.get('act')] || null;
  const on = new Set(store.get('map_layers', ['boat', 'camp', 'park', 'trail', 'range', 'fish', 'business']));
  if (act) { on.clear(); act.layers.forEach((l) => on.add(l)); on.add('business'); }
  const dnrOn = new Set(store.get('map_dnr', []));
  main.innerHTML = `<div class="wrap sec" style="padding-bottom:8px">${crumbs([['Maps']])}<h1>Wisconsin outdoor maps</h1>
   <div class="row" style="margin:10px 0"><div class="chips" id="layers" role="group" aria-label="Map layers">${['boat', 'camp', 'park', 'trail', 'range', 'fish', 'business'].map((k) => `<button class="chip" aria-pressed="${on.has(k)}" data-l="${k}">${ICON[LAYER_INFO[k][1]]} ${esc(LAYER_INFO[k][0])}</button>`).join('')}</div></div>
   <div class="row" style="margin:-4px 0 10px"><span class="small mute">Live Wisconsin DNR layers:</span><div class="chips" id="dnrl" role="group" aria-label="DNR layers">${DNR_LAYERS.map(([k, t]) => `<button class="chip" aria-pressed="${dnrOn.has(k)}" data-d="${k}">${esc(t)}</button>`).join('')}</div></div>
   <div class="row" style="margin-bottom:10px"><label class="sr" for="mq">Filter</label><input id="mq" class="field" style="max-width:280px" placeholder="Filter by name or county" value="${attr(q.get('q') || '')}"><button class="btn" id="near">${ICON.pin} Near me</button><span class="mute small" id="mcount"></span></div>
   <div class="mapwrap"><div class="list" id="mlist" aria-label="Places in view"></div><div id="map" role="application" aria-label="Map"></div></div>
   <p class="src">Map data © OpenStreetMap contributors. Place data from public sources; check details before you go. ${adSlot('maps') ? '' : ''}</p>${adSlot('maps')}</div>`;
  let L;
  try { L = await loadLeaflet(); } catch { $('#map').innerHTML = '<p class="pad">The map could not load. The list still works.</p>'; }
  const items = [
    ...places().filter((p) => p.lat != null).map((p) => ({ kind: Object.keys(LAYER_INFO).find((k) => placeLayer(p).includes(k)) || 'park', id: p.id, name: p.name, sub: p.county ? p.county + ' County' : '', lat: p.lat, lon: p.lon, href: null, p })),
    ...listings().filter((l) => l.lat != null).map((l) => ({ kind: 'business', id: l.id, name: l.name, sub: [l.category, where(l)].filter(Boolean).join(' · '), lat: l.lat, lon: l.lon, href: l.page && l.page !== 'none' ? bizHref(l) : null, l })),
  ];
  let map = null, cluster = null, me = null;
  const icon = (k) => L && L.divIcon({ className: 'pin', html: `<span style="background:${LAYER_INFO[k][2]}">${ICON[LAYER_INFO[k][1]]}</span>`, iconSize: [30, 30], iconAnchor: [15, 28], popupAnchor: [0, -24] });
  const popup = (it) => `<b>${esc(it.name)}</b><br><span class="small">${esc(it.sub)}</span><br><a href="${attr(directions(it.lat, it.lon))}" target="_blank" rel="noopener">Directions</a>${it.href ? ` · <a href="${attr(it.href)}">Details</a>` : ''}${it.kind === 'business' && !it.href ? ' · <a href="/claim?id=' + attr(it.id) + '">Claim</a>' : ''}`;
  if (L) {
    map = L.map('map', { scrollWheelZoom: false, tap: true }).setView([44.6, -89.8], 7);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '© OpenStreetMap contributors' }).addTo(map);
    map.on('focus', () => map.scrollWheelZoom.enable());
    cluster = L.markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 50 }); map.addLayer(cluster);
    map.on('moveend', list);
  }
  const dnr = {};
  if (map) {
    dnr.land = dnrImage(L, map, DNR.land, '7,8,9', 0.5); dnr.pub = dnrImage(L, map, DNR.pub, '0,1,2,3,4', 0.45); dnr.rec = dnrImage(L, map, DNR.rec, '1,2,3', 0.9);
    dnr.boat = dnrPoints(L, map, 'boat'); dnr.shore = dnrPoints(L, map, 'fish');
    for (const k of dnrOn) dnr[k] && dnr[k].show(true);
    map.on('click', (e) => dnrIdentify(L, map, e.latlng, dnrOn));
  }
  $('#dnrl').onclick = (e) => { const b = e.target.closest('[data-d]'); if (!b) return; const k = b.dataset.d; dnrOn.has(k) ? dnrOn.delete(k) : dnrOn.add(k); b.setAttribute('aria-pressed', String(dnrOn.has(k))); store.set('map_dnr', [...dnrOn]); if (dnr[k]) dnr[k].show(dnrOn.has(k)); if ((k === 'boat' || k === 'shore') && dnrOn.has(k) && map && map.getZoom() < 9) toast('Zoom in closer to see each DNR site.'); };
  const markers = new Map();
  function draw() {
    const f = ($('#mq').value || '').toLowerCase();
    const vis = items.filter((it) => on.has(it.kind) && (!f || (it.name + ' ' + it.sub).toLowerCase().includes(f)));
    if (cluster) { cluster.clearLayers(); markers.clear(); for (const it of vis) { const m = L.marker([it.lat, it.lon], { icon: icon(it.kind), title: it.name, keyboard: true }).bindPopup(popup(it)); markers.set(it.id, m); cluster.addLayer(m); } }
    draw.vis = vis; list();
  }
  function list() {
    let vis = draw.vis || [];
    if (map) { const b = map.getBounds(); vis = vis.filter((it) => b.contains([it.lat, it.lon])); }
    if (me) vis = vis.map((it) => ({ ...it, d: dist(me, it) })).sort((a, b) => a.d - b.d);
    $('#mcount').textContent = vis.length + ' in view';
    $('#mlist').innerHTML = vis.slice(0, 150).map((it) => `<button class="it" data-id="${attr(it.id)}"><b>${esc(it.name)}</b><br><span class="small mute">${esc(LAYER_INFO[it.kind][0])}${it.sub ? ' · ' + esc(it.sub) : ''}${it.d != null ? ' · ' + it.d.toFixed(1) + ' mi' : ''}</span></button>`).join('') || '<p class="pad mute">Nothing here. Zoom out or turn on more layers.</p>';
  }
  $('#mlist').onclick = (e) => { const b = e.target.closest('.it'); if (!b) return; const m = markers.get(b.dataset.id); $$('.it.on').forEach((x) => x.classList.remove('on')); b.classList.add('on'); if (m && cluster) cluster.zoomToShowLayer(m, () => m.openPopup()); };
  $('#layers').onclick = (e) => { const b = e.target.closest('[data-l]'); if (!b) return; const k = b.dataset.l; on.has(k) ? on.delete(k) : on.add(k); b.setAttribute('aria-pressed', String(on.has(k))); store.set('map_layers', [...on]); draw(); };
  $('#mq').oninput = () => draw();
  $('#near').onclick = () => locate((pos) => { me = pos; if (map) { map.setView([pos.lat, pos.lon], 10); L.circleMarker([pos.lat, pos.lon], { radius: 8, color: '#e5631b' }).addTo(map).bindPopup('You are here'); } list(); });
  draw();
  const pl = q.get('place'); if (pl && markers.get(pl)) setTimeout(() => cluster.zoomToShowLayer(markers.get(pl), () => markers.get(pl).openPopup()), 300);
}
// ---------- live Wisconsin DNR map services (same sources the live site used) ----------
const DNR = {
  land: 'https://dnrmaps.wi.gov/arcgis/rest/services/LF_DML/LF_DNR_MGD_PROP_WTM_Ext/MapServer',
  pub: 'https://dnrmaps.wi.gov/arcgis/rest/services/LF_DML/LF_DNR_PUBLIC_LAND_WTM_Ext/MapServer',
  rec: 'https://dnrmaps.wi.gov/arcgis/rest/services/LF_DML/LF_DNR_REC_OPPS_WTM_Ext/MapServer',
  boat: 'https://dnrmaps.wi.gov/arcgis2/rest/services/PR_Recreation/PR_Boat_Access_Shore_Fishing_WTM_Ext/MapServer',
};
const DNR_LAYERS = [['land', 'DNR-managed land'], ['pub', 'Public hunting land'], ['rec', 'DNR recreation'], ['boat', 'DNR boat launches'], ['shore', 'DNR shore fishing']];
function dnrImage(L, map, url, layers, opacity) {
  let cur = null, on = false, tok = 0;
  function upd() {
    if (!on) return; const b = map.getBounds(), sz = map.getSize(), my = ++tok;
    const u = url + '/export?bbox=' + [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((x) => x.toFixed(5)).join(',') + '&bboxSR=4326&imageSR=3857&size=' + sz.x + ',' + sz.y + '&format=png32&transparent=true&dpi=96&layers=show:' + layers + '&f=image';
    const img = L.imageOverlay(u, b, { opacity: opacity || 0.55, interactive: false }); img.addTo(map);
    img.once('load', () => { if (my !== tok) { map.removeLayer(img); return; } if (cur) map.removeLayer(cur); cur = img; });
    img.once('error', () => map.removeLayer(img));
  }
  map.on('moveend', upd);
  return { show(v) { on = v; if (v) upd(); else { tok++; if (cur) { map.removeLayer(cur); cur = null; } } } };
}
function dnrPoints(L, map, kind) {
  const grp = L.layerGroup(); let on = false, tok = 0, failed = false;
  const lyr = kind === 'boat' ? 2 : 1, col = kind === 'boat' ? '#2b6a87' : '#2f8f4e';
  const fallback = dnrImage(L, map, DNR.boat, String(lyr), 0.95);
  const nm = (a) => (kind === 'boat' ? a.LMS_BOAT_LANDING_NAME || 'Boat access' : a.FACILITY_NAME_TEXT || 'Shore fishing site');
  function upd() {
    if (!on) return;
    if (failed) { fallback.show(true); return; }
    if (map.getZoom() < 9) { grp.clearLayers(); return; }
    const b = map.getBounds(), my = ++tok;
    const q = DNR.boat + '/' + lyr + '/query?where=1%3D1&geometry=' + [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map((x) => x.toFixed(4)).join(',') + '&geometryType=esriGeometryEnvelope&inSR=4326&spatialRel=esriSpatialRelIntersects&outFields=*&returnGeometry=true&outSR=4326&resultRecordCount=1500&f=geojson';
    fetch(q).then((r) => r.json()).then((g) => {
      if (my !== tok || !on) return; grp.clearLayers();
      for (const f of g.features || []) {
        const c = f.geometry && f.geometry.coordinates; if (!c) continue; const a = f.properties || {};
        L.circleMarker([c[1], c[0]], { radius: 6, color: '#fff', weight: 1.5, fillColor: col, fillOpacity: 0.95 }).bindPopup(`<b>${esc(nm(a))}</b><br><span class="small">${esc([a.WATERBODY_NAME_TEXT, a.COUNTY_NAME_TEXT ? a.COUNTY_NAME_TEXT + ' County' : ''].filter(Boolean).join(' · '))}</span>${a.RAMP_TYPE_CODE ? '<br>Ramp: ' + esc(a.RAMP_TYPE_CODE) : ''}<br><a href="${attr(directions(c[1], c[0]))}" target="_blank" rel="noopener">Directions</a><br><span class="small mute">Source: Wisconsin DNR</span>`).addTo(grp);
      }
    }).catch(() => { failed = true; grp.clearLayers(); fallback.show(true); });
  }
  map.on('moveend', upd);
  return { show(v) { on = v; if (v) { grp.addTo(map); upd(); } else { tok++; map.removeLayer(grp); fallback.show(false); } } };
}
function dnrIdentify(L, map, ll, dnrOn) {
  if (!dnrOn.has('land') && !dnrOn.has('pub')) return;
  const b = map.getBounds(), sz = map.getSize();
  const url = (dnrOn.has('pub') ? DNR.pub : DNR.land) + '/identify?geometry=' + ll.lng.toFixed(5) + ',' + ll.lat.toFixed(5) + '&geometryType=esriGeometryPoint&sr=4326&tolerance=3&mapExtent=' + [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].join(',') + '&imageDisplay=' + sz.x + ',' + sz.y + ',96&layers=visible&returnGeometry=false&f=json';
  fetch(url).then((r) => r.json()).then((j) => {
    const r = (j.results || [])[0]; if (!r) return; const a = r.attributes || {};
    const name = a.PROP_NAME || a.PROPERTY_NAME || a.NAME || a.Name || r.value || r.layerName;
    L.popup().setLatLng(ll).setContent(`<b>${esc(name || 'Public land')}</b><br><span class="small">${esc(r.layerName || '')}</span><br><span class="small mute">Source: Wisconsin DNR. Check DNR rules before you go.</span>`).openOn(map);
  }).catch(() => {});
}
async function countyLaunches(name) {
  const el = document.getElementById('dnrboat'); if (!el) return;
  const q = DNR.boat + "/2/query?where=" + encodeURIComponent("UPPER(COUNTY_NAME_TEXT) LIKE '" + name.toUpperCase().replace(/'/g, "''") + "%'") + '&outFields=LMS_BOAT_LANDING_NAME,WATERBODY_NAME_TEXT&returnGeometry=true&outSR=4326&resultRecordCount=400&f=geojson';
  try {
    const g = await (await fetch(q)).json(); const F = (g.features || []).filter((f) => f.geometry);
    if (!F.length) { el.innerHTML = '<p class="mute small">No DNR boat launches listed for this county. <a href="https://dnr.wisconsin.gov/topic/Boat/Access" target="_blank" rel="noopener">DNR boat access</a></p>'; return; }
    F.sort((a, b) => String(a.properties.WATERBODY_NAME_TEXT || '').localeCompare(String(b.properties.WATERBODY_NAME_TEXT || '')));
    el.innerHTML = `<p class="small mute">${F.length} launches · <a href="/maps?q=${encodeURIComponent(name)}">See them on the map</a></p><div class="dir">${F.slice(0, 60).map((f) => { const a = f.properties, c = f.geometry.coordinates; return `<div class="card pad"><b>${esc(a.LMS_BOAT_LANDING_NAME || 'Boat launch')}</b><br><span class="small">${esc(a.WATERBODY_NAME_TEXT || '')}</span><br><a class="small" href="${attr(directions(c[1], c[0]))}" target="_blank" rel="noopener">Directions</a></div>`; }).join('')}</div>${F.length > 60 ? `<p class="small mute">Showing 60 of ${F.length}. Turn on "DNR boat launches" on the map to see all.</p>` : ''}`;
  } catch { el.innerHTML = '<p class="mute small">DNR boat launch list could not load right now. <a href="https://dnr.wisconsin.gov/topic/Boat/Access" target="_blank" rel="noopener">Open DNR boat access</a></p>'; }
}
export function dist(a, b) { const R = 3958.8, r = (x) => (x * Math.PI) / 180; const dLa = r(b.lat - a.lat), dLo = r(b.lon - a.lon); const h = Math.sin(dLa / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(h)); }
function locate(cb) {
  if (!navigator.geolocation) { pickTown(cb); return; }
  navigator.geolocation.getCurrentPosition((p) => cb({ lat: p.coords.latitude, lon: p.coords.longitude }), () => pickTown(cb), { timeout: 8000, maximumAge: 600000 });
}
const COUNTY_CENTER = Object.fromEntries(Object.entries(COUNTY_SEATS).map(([k, v]) => [k, [v[0], v[1]]]));
function pickTown(cb) {
  const s = sheet(`<h2>Where are you?</h2><p>Location is off. Pick the closest county instead.</p><select class="field" id="pc">${countyOptions('', 'Pick a county')}</select><p><button class="btn pri" id="pcg">Use this county</button></p>`, { label: 'Pick a county' });
  $('#pcg', s).onclick = () => {
    const c = $('#pc', s).value; const P = places().filter((p) => p.county === c && p.lat != null); const L2 = listings().filter((l) => l.county === c && l.lat != null);
    const all = [...P, ...L2]; const ctr = COUNTY_CENTER[c] || (all.length ? [all.reduce((s2, p) => s2 + p.lat, 0) / all.length, all.reduce((s2, p) => s2 + p.lon, 0) / all.length] : [44.6, -89.8]);
    closeSheet(); cb({ lat: ctr[0], lon: ctr[1], county: c });
  };
}

// ---------- events ----------
export async function events_(main) { return eventsView(main); }
export { eventsView as events };
async function eventsView(main) {
  setMeta('Events', 'Wisconsin outdoor events calendar.');
  const E = events();
  const q = new URLSearchParams(location.search);
  let month = q.get('m') ? new Date(q.get('m') + '-01T12:00:00') : new Date(); month.setDate(1);
  let filter = q.get('f') || 'all', day = null;
  main.innerHTML = `<div class="wrap sec">${crumbs([['Events']])}<div class="row" style="justify-content:space-between"><h1>Events</h1><div class="row"><a class="btn pri" href="#add" id="addev">Add an event</a><a class="btn ghost" href="/api/events.ics" data-native>Add to my calendar</a></div></div>
   <p class="mute">Free community events are always free to list. Official DNR season dates are marked.</p>
   <div class="chips" id="evf" role="group" aria-label="Filter events">${[['all', 'All'], ['free', 'Free'], ['dnr', 'DNR seasons'], ['fishing', 'Fishing'], ['hunting', 'Hunting'], ['kids', 'Kids & families'], ['veterans', 'Veterans']].map(([k, t]) => `<button class="chip" aria-pressed="${k === filter}" data-f="${k}">${t}</button>`).join('')}</div>
   <div class="row" style="margin:14px 0;justify-content:space-between"><button class="btn sm" id="prev" aria-label="Previous month">‹</button><h2 id="mlabel" style="font-size:22px"></h2><button class="btn sm" id="next" aria-label="Next month">›</button></div>
   <div class="cal" id="cal"></div><section class="sec"><h2 id="dlabel">Coming up</h2><div class="stack" id="elist"></div></section>${adSlot('events')}<section class="sec" id="add"></section></div>`;
  const match = (e) => filter === 'all' || (filter === 'free' && e.admission === 'free') || (filter === 'dnr' && /DNR/i.test(e.organizer || '')) || new RegExp(filter.slice(0, 5), 'i').test((e.category || '') + ' ' + e.title);
  const on = (e, d) => { const s = String(e.starts).slice(0, 10), en = String(e.ends || e.starts).slice(0, 10); return s <= d && d <= en; };
  function paint() {
    const y = month.getFullYear(), m = month.getMonth(); $('#mlabel').textContent = month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    const first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate(), today = new Date().toISOString().slice(0, 10);
    const F = E.filter(match);
    let h = ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d) => `<div class="dh" aria-hidden="true">${d}</div>`).join('') + '<div></div>'.repeat(first);
    for (let d = 1; d <= days; d++) {
      const ds = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`; const evs = F.filter((e) => on(e, ds));
      h += `<button class="${ds === today ? 'today' : ''}" data-d="${ds}" aria-pressed="${ds === day}" aria-label="${fmtDate(ds + 'T12:00', { month: 'long', day: 'numeric' })}, ${evs.length} events"><b>${d}</b>${evs.slice(0, 2).map((e) => `<span class="ev ${/DNR/i.test(e.organizer || '') ? 'dnr' : ''}">${esc(e.title)}</span>`).join('')}${evs.length > 2 ? `<span class="small">+${evs.length - 2}</span>` : ''}</button>`;
    }
    $('#cal').innerHTML = h;
    const L2 = day ? F.filter((e) => on(e, day)) : F.filter((e) => String(e.ends || e.starts).slice(0, 10) >= today).slice(0, 30);
    $('#dlabel').textContent = day ? fmtDate(day + 'T12:00', { weekday: 'long', month: 'long', day: 'numeric' }) : 'Coming up';
    $('#elist').innerHTML = L2.length ? L2.map(eventCard).join('') : empty('No events here yet.');
  }
  $('#cal').onclick = (e) => { const b = e.target.closest('[data-d]'); if (!b) return; day = day === b.dataset.d ? null : b.dataset.d; paint(); };
  $('#evf').onclick = (e) => { const b = e.target.closest('[data-f]'); if (!b) return; filter = b.dataset.f; $$('#evf .chip').forEach((c) => c.setAttribute('aria-pressed', String(c === b))); paint(); };
  $('#prev').onclick = () => { month.setMonth(month.getMonth() - 1); day = null; paint(); };
  $('#next').onclick = () => { month.setMonth(month.getMonth() + 1); day = null; paint(); };
  $('#addev').onclick = (e) => { e.preventDefault(); addEventForm($('#add')); $('#add').scrollIntoView({ behavior: 'smooth' }); };
  if (location.hash === '#add') addEventForm($('#add'));
  paint();
}
function addEventForm(box) {
  box.innerHTML = `<div class="card pad narrow"><h2>Add an event</h2><p class="small mute">A person checks every event before it shows. Free community events are free to list.</p><form id="evform" class="stack">
   <label class="f">Event name<input class="field" name="title" required maxlength="120"></label>
   <div class="two"><label class="f">Starts<input class="field" type="datetime-local" name="starts" required></label><label class="f">Ends (optional)<input class="field" type="datetime-local" name="ends"></label></div>
   <div class="two"><label class="f">Place or venue<input class="field" name="venue"></label><label class="f">Town<input class="field" name="town"></label></div>
   <label class="f">County<select class="field" name="county">${countyOptions('', 'Pick a county')}</select></label>
   <label class="f">Cost<select class="field" name="admission"><option value="free">Free</option><option value="paid">Paid / tickets</option><option value="unknown">Not sure</option></select></label>
   <label class="f">Link for details or tickets (optional)<input class="field" name="registration_url" type="url" placeholder="https://"></label>
   <label class="f">Tell people about it<textarea class="field" name="description" maxlength="2000"></textarea></label>
   <label class="f">Your name<input class="field" name="name" required></label><label class="f">Your email (not shown)<input class="field" type="email" name="email" required></label>
   <input type="text" name="website_confirm" tabindex="-1" autocomplete="off" style="position:absolute;left:-9999px" aria-hidden="true">
   <button class="btn pri">Send event</button><p class="err" id="everr" role="alert"></p></form></div>`;
  $('#evform').onsubmit = async (e) => {
    e.preventDefault(); const f = formData(e.target);
    const j = await api('/api/submit', { method: 'POST', body: { kind: 'event', name: f.name, email: f.email, website_confirm: f.website_confirm, fields: { ...f, date: f.starts, where: [f.venue, f.town].filter(Boolean).join(', ') || f.county } } });
    if (j.ok) box.innerHTML = '<div class="card pad okmsg">Thank you! Your event was sent. A person checks it before it shows on the calendar.</div>'; else $('#everr').textContent = j.error || 'Please check the form.';
  };
}
export async function event(main, id) {
  const e = events().find((x) => String(x.id) === id);
  if (!e) { main.innerHTML = `<div class="wrap sec narrow"><h1>Event not found</h1><p>It may have ended or moved.</p><a class="btn" href="/events">All events</a></div>`; return; }
  setMeta(e.title, (e.description || '').slice(0, 150));
  const near = listings().filter((l) => l.page !== 'none' && (l.county === e.county || l.town === e.town)).slice(0, 3);
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Events', '/events'], [e.title]])}<h1>${esc(e.title)}</h1>
   <p class="mute">${esc(fmtDate(e.starts, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }))}${/T00:00/.test(e.starts) ? '' : ' · ' + esc(fmtTime(e.starts))}${e.ends && e.ends.slice(0, 10) !== e.starts.slice(0, 10) ? ' – ' + esc(fmtDate(e.ends)) : ''}</p>
   <div class="card pad stack"><div><b>Where:</b> ${esc([e.venue, e.town, e.county && e.county + ' County'].filter(Boolean).join(', ') || 'Wisconsin')}</div>
    <div><b>Cost:</b> ${e.admission === 'free' ? 'Free' : esc(e.price_text || (e.admission === 'paid' ? 'Paid' : 'Check with the organizer'))}${e.fees_note ? ' · ' + esc(e.fees_note) : ''}</div>
    ${e.organizer ? `<div><b>Organizer:</b> ${esc(e.organizer)}</div>` : ''}${e.description ? `<p style="white-space:pre-line">${esc(e.description)}</p>` : ''}
    <div class="row">${e.registration_url ? `<a class="btn pri" href="${attr(e.registration_url)}" target="_blank" rel="noopener">Details / tickets</a>` : ''}${e.source_url ? `<a class="btn" href="${attr(e.source_url)}" target="_blank" rel="noopener">Official source</a>` : ''}
     ${e.lat != null || e.town ? `<a class="btn" href="${attr(directions(e.lat, e.lon, [e.venue, e.town, 'WI'].filter(Boolean).join(', ')))}" target="_blank" rel="noopener">Directions</a>` : ''}
     <button class="btn ghost" data-share="/events/${attr(e.id)}" data-title="${attr(e.title)}">${ICON.share} Share</button><button class="btn ghost" data-save="event:${attr(e.id)}" data-label="${attr(e.title)}">${ICON.save} Save</button></div>
    ${e.last_verified ? `<p class="src">Last checked ${esc(fmtDate(e.last_verified))}. Plans change; confirm with the organizer.</p>` : ''}</div>
   ${near.length ? `<section class="sec">${head('Local businesses nearby')}<div class="dir">${near.map((l) => bizCard(l)).join('')}</div></section>` : ''}</div>`;
}
export async function county(main, slug) {
  const name = COUNTIES.find((c) => slugify(c) + '-county' === slug || slugify(c) === slug);
  if (!name) { main.innerHTML = '<div class="wrap sec"><h1>County not found</h1><a class="btn" href="/explore">Explore</a></div>'; return; }
  setMeta(name + ' County, Wisconsin', `Outdoor places, businesses and events in ${name} County.`);
  const B = listings().filter((l) => l.county === name), P = places().filter((p) => p.county === name), E = events().filter((e) => e.county === name);
  main.innerHTML = `<div class="wrap sec">${crumbs([['Explore', '/explore'], [name + ' County']])}<h1>${esc(name)} County</h1>${adSlot('county')}
   <div class="row"><a class="btn pri" href="/maps?q=${encodeURIComponent(name)}">${ICON.map} Map</a><a class="btn" href="/tools/conditions?county=${encodeURIComponent(name)}">${ICON.sun} Conditions</a></div>
   <section class="sec">${head('Businesses', B.length + ' listed', '<a href="/add-business">Add one</a>')}${B.length ? pager(B, 9, (l) => bizCard(l)) : empty('No businesses listed here yet.', '<a class="btn pri" href="/add-business">Add a business</a>')}</section>
   ${P.length ? `<section class="sec">${head('Places', P.length)}${pager(P, 9, placeCard)}</section>` : ''}
   <section class="sec">${head('DNR boat launches', '', '<span class="small mute">Live from Wisconsin DNR</span>')}<div id="dnrboat"><p class="mute small">Loading boat launches…</p></div></section>
   <section class="sec">${head('Events')}${E.length ? `<div class="two">${E.map(eventCard).join('')}</div>` : empty('No upcoming events here.')}</section></div>`;
  markSaved(main);
  countyLaunches(name);
}

// ---------- tools ----------
export const TOOL_LIST = [
  ['ask', 'Ask Wisconsin Outdoors', 'msg', 'Questions about places, events and businesses on the site.'], ['near-me', 'Near me today', 'pin', 'The closest launches, parks, ranges and businesses.'],
  ['this-weekend', 'This weekend', 'events', 'Events Friday through Sunday.'], ['road-trip', 'Road-trip planner + PDF', 'map', 'Pick stops, put them in order, print a branded planner with a map page.'],
  ['trips', 'My saved trips', 'save', 'Trips you saved, shareable by link.'], ['conditions', 'Outdoor conditions', 'sun', 'National Weather Service forecast for any county.'],
  ['packing', 'Packing checklist + PDF', 'pack', 'Checklists for fishing, ice, hunting, camping and more.'], ['journal', 'Outdoor journal + PDF', 'book', 'Log catches, hunts and hikes on this device; print a journal.'],
  ['family', 'Family & kids finder', 'kids', 'Easy, family-friendly places and events.'], ['accessible', 'Accessible & veterans finder', 'access', 'Accessible piers, trails and veteran programs.'],
];
export async function tools(main) {
  setMeta('Free tools', 'Free Wisconsin trip-planning tools.');
  main.innerHTML = `<div class="wrap sec">${crumbs([['Free tools']])}<h1>Free tools</h1><p class="mute">Built from real places, events and official sources. Printable PDFs are free.</p>
   <div class="toolgrid" style="margin-top:14px">${TOOL_LIST.map(([id, t, i, d]) => `<a class="card tool" href="/tools/${id}"><span class="ic">${ICON[i]}</span><span><b>${esc(t)}</b><br><span class="small mute">${esc(d)}</span></span></a>`).join('')}
   <a class="card tool" href="/dnr-licensing"><span class="ic">${ICON.rules}</span><span><b>DNR &amp; licensing</b><br><span class="small mute">Official license, season and rules links.</span></span></a></div>${adSlot('tools')}</div>`;
}
export async function tool(main, id) {
  const t = TOOL_LIST.find((x) => x[0] === id);
  if (!t) { main.innerHTML = '<div class="wrap sec"><h1>Tool not found</h1><a class="btn" href="/tools">All tools</a></div>'; return; }
  setMeta(t[1], t[3]);
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['Free tools', '/tools'], [t[1]]])}<h1>${esc(t[1])}</h1><p class="mute">${esc(t[3])}</p><div id="tool"></div></div>`;
  await TOOLS[id]($('#tool'));
}
const TOOLS = {
  async ask(box) {
    const ai = await api('/api/ai/status');
    box.innerHTML = `<div class="chat" id="chat" aria-live="polite"><div class="bub ai">Hi! Ask me about Wisconsin places, launches, parks, trails, ranges, events, businesses, weather or rules. I answer from Wisconsin Outdoors' own map, calendar and directory, and I link the official source. Try:<div class="chips" style="margin-top:8px">${['Boat launches in Winnebago County', 'Events this weekend', 'Bait shops near Oshkosh', 'Camping in Vilas County', 'Do I need a fishing license?', 'Ice conditions'].map((q) => `<button class="chip" data-q="${attr(q)}">${esc(q)}</button>`).join('')}</div></div></div>
     <form id="askf" class="row" style="margin-top:12px"><label class="sr" for="aq">Your question</label><input id="aq" class="field" style="flex:1" placeholder="Where can I launch a boat in Winnebago County?" required><button class="btn pri">Ask</button></form>
     <p class="src">Answers come from the site's own places, events and businesses${ai.ok && ai.on ? ', with a writing helper' : ''}. Official DNR rules always control.</p>`;
    const ask = async (q) => {
      const chat = $('#chat'); chat.insertAdjacentHTML('beforeend', `<div class="bub me">${esc(q)}</div><div class="bub ai" id="pending">Looking…</div>`);
      $('#pending').scrollIntoView({ block: 'nearest' });
      const html = await answer(q, ai);
      $('#pending').outerHTML = `<div class="bub ai">${html}</div>`;
      $$('[data-esc]', box).forEach((b) => b.onclick = async () => { const r = await api('/api/submit', { method: 'POST', body: { kind: 'feedback', fields: { topic: 'Ask Wisconsin Outdoors question', message: b.dataset.esc } } }); b.outerHTML = r.ok ? '<span class="small">Sent. A person will look at it.</span>' : `<span class="err small">${esc(r.error)}</span>`; });
      markSaved(box);
    };
    box.addEventListener('click', (e) => { const c = e.target.closest('[data-q]'); if (c) ask(c.dataset.q); });
    $('#askf').onsubmit = (e) => { e.preventDefault(); const q = $('#aq').value.trim(); if (q) { $('#aq').value = ''; ask(q); } };
    const q0 = new URLSearchParams(location.search).get('q'); if (q0) ask(q0);
  },
  async 'near-me'(box) {
    box.innerHTML = `<button class="btn pri" id="go">${ICON.pin} Find what's near me</button><p class="small mute">Your location stays on this device.</p><div id="res"></div>`;
    $('#go').onclick = () => locate((pos) => {
      const all = [...places().filter((p) => p.lat != null).map((p) => ({ t: 'place', o: p, d: dist(pos, p) })), ...listings().filter((l) => l.lat != null).map((l) => ({ t: 'biz', o: l, d: dist(pos, l) }))].sort((a, b) => a.d - b.d).slice(0, 18);
      $('#res').innerHTML = `<p>${pos.county ? 'Closest to ' + esc(pos.county) + ' County' : 'Closest to you'}:</p><div class="dir">${all.map((x) => x.t === 'biz' ? bizCard(x.o) : placeCard(x.o)).join('')}</div>`;
      $$('#res .biz').forEach((c, i) => c.insertAdjacentHTML('afterbegin', `<span class="badge">${all[i].d.toFixed(1)} mi</span>`));
      markSaved(box);
    });
  },
  async 'this-weekend'(box) {
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Chicago' })), d = now.getDay(), fri = new Date(now); fri.setDate(now.getDate() + (d === 6 ? -1 : d === 0 ? -2 : 5 - d));
    const sun = new Date(fri); sun.setDate(fri.getDate() + 2);
    const ymd = (x) => x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0');
    const a = ymd(fri), b = ymd(sun);
    const f = { county: '', act: '', free: false, family: false };
    const paint = () => {
      const E0 = events().filter((e) => String(e.starts).slice(0, 10) <= b && String(e.ends || e.starts).slice(0, 10) >= a && (!f.county || e.county === f.county) && (!f.act || new RegExp(f.act, 'i').test((e.category || '') + ' ' + e.title)) && (!f.free || e.admission === 'free') && (!f.family || /kid|family|youth|free fishing/i.test(e.title + ' ' + (e.category || ''))));
      const long = (e) => { const st = String(e.starts).slice(0, 10), en = String(e.ends || e.starts).slice(0, 10); return st < a && (Date.parse(en) - Date.parse(st)) / 864e5 > 6; };
      const E = E0.filter((e) => !long(e)), SEAS = E0.filter(long);
      $('#ws').innerHTML = SEAS.length ? `<h3 style="font-size:18px;margin:18px 0 6px">Seasons open this weekend</h3><ul class="card pad" style="margin:0;padding-left:30px">${SEAS.map((e) => `<li><a href="/events/${attr(e.id)}">${esc(e.title)}</a> <span class="small mute">open now, through ${esc(fmtDate(e.ends, { month: 'short', day: 'numeric' }))}</span></li>`).join('')}</ul><p class="small mute">Season dates are from the Wisconsin DNR. Always check the <a href="https://dnr.wisconsin.gov/topic/hunt/regulations" target="_blank" rel="noopener">official regulations</a>.</p>` : '';
      $('#wl').innerHTML = E.length ? E.map((e) => eventCard(e).replace('</article>', `<div class="row" style="padding:0 14px 12px"><a class="btn sm ghost" href="${attr(gcal(e))}" target="_blank" rel="noopener">+ Google Calendar</a><a class="btn sm ghost" href="/api/events.ics" data-native>+ Apple/Outlook</a></div></article>`)).join('') : empty('No dated events on the calendar for this weekend yet. Seasons that are open are listed below.', '<a class="btn" href="/events#add">Add an event</a>');
    };
    box.innerHTML = `<p><b>${esc(fmtDate(a + 'T12:00', { weekday: 'long', month: 'long', day: 'numeric' }))} – ${esc(fmtDate(b + 'T12:00', { weekday: 'long', month: 'long', day: 'numeric' }))}</b></p>
     <div class="filters card pad"><select class="field" id="wc" aria-label="County">${countyOptions('', 'Any county')}</select><select class="field" id="wa" aria-label="Activity"><option value="">Any activity</option><option>Fishing</option><option>Hunting</option><option>Camping</option><option>Trail</option><option>Paddl</option><option>Snow</option></select>
     <label class="check"><input type="checkbox" id="wf"> Free only</label><label class="check"><input type="checkbox" id="wk"> Family-friendly</label></div><div class="stack" id="wl" style="margin-top:12px"></div><div id="ws"></div>
     <p class="src">From the Wisconsin Outdoors calendar (updated ${esc(fmtDate(S.boot.generated, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}). Plans change: confirm with the organizer.</p>`;
    $('#wc').onchange = (e) => { f.county = e.target.value; paint(); }; $('#wa').onchange = (e) => { f.act = e.target.value; paint(); };
    $('#wf').onchange = (e) => { f.free = e.target.checked; paint(); }; $('#wk').onchange = (e) => { f.family = e.target.checked; paint(); };
    paint();
  },
  async 'road-trip'(box) { return roadTrip(box); },
  async trips(box) {
    if (!S.me) { box.innerHTML = '<p>Log in to keep trips on every device. Trips you plan without logging in stay on this device.</p><a class="btn pri" href="/login?next=/tools/trips">Log in</a> <a class="btn" href="/tools/road-trip">Plan a trip</a>'; return; }
    const j = await api('/api/trips');
    box.innerHTML = j.ok && j.items.length ? `<div class="stack">${j.items.map((t) => `<div class="card pad row" style="justify-content:space-between"><div><b>${esc(t.name)}</b><br><span class="small mute">${t.items.length} stops</span></div><div class="row"><a class="btn sm" href="/tools/road-trip?trip=${attr(t.id)}">Open</a><button class="btn sm ghost" data-share="/trip/${attr(t.id)}" data-title="${attr(t.name)}">${ICON.share} Share</button></div></div>`).join('')}</div>` : empty('No saved trips yet.', '<a class="btn pri" href="/tools/road-trip">Plan one</a>');
  },
  async conditions(box) {
    const pre = new URLSearchParams(location.search).get('county') || store.get('cond_county', '');
    box.innerHTML = `<form id="cf" class="row"><label class="sr" for="cc">County</label><select id="cc" class="field" style="max-width:280px">${countyOptions(pre, 'Pick a county')}</select><button class="btn pri">Get conditions</button><button class="btn" type="button" id="cme">${ICON.pin} Use my location</button></form><div id="wx" style="margin-top:14px" aria-live="polite"></div>
      <p class="src">Forecast and alerts: National Weather Service (weather.gov). Sunrise and sunset are calculated for the spot. Ice and water conditions are NOT in this forecast: always check ice yourself and ask local bait shops. We never claim "best fishing times".</p>`;
    const show = async (lat, lon, label) => {
      $('#wx').innerHTML = '<div class="loading">Getting the forecast…</div>';
      const sun = sunTimes(new Date(), lat, lon);
      const sunHtml = `<div class="card pad row"><span style="font-size:26px" aria-hidden="true">🌅</span><div>Sunrise <b>${esc(sun.rise)}</b> · Sunset <b>${esc(sun.set)}</b> <span class="small mute">(${esc(label)}, today)</span></div></div>`;
      if (!navigator.onLine) { $('#wx').innerHTML = sunHtml + '<p class="err">You are offline, so the forecast can\'t load. Sunrise and sunset still work.</p>'; return; }
      try {
        const p = await (await fetch(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`, { headers: { accept: 'application/geo+json' } })).json();
        const f = await (await fetch(p.properties.forecast, { headers: { accept: 'application/geo+json' } })).json();
        const alerts = await (await fetch(`https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`, { headers: { accept: 'application/geo+json' } })).json().catch(() => ({ features: [] }));
        const upd = f.properties.updateTime || f.properties.updated || f.properties.generatedAt;
        $('#wx').innerHTML = `<h2 style="font-size:20px">${esc(label)}</h2>${(alerts.features || []).slice(0, 3).map((a) => `<div class="card pad" style="border-color:#c0392b"><b>${ICON.warn} ${esc(a.properties.event)}</b><br><span class="small">${esc(a.properties.headline || '')}</span><br><a class="small" href="https://alerts.weather.gov/" target="_blank" rel="noopener">Official alert details</a></div>`).join('') || '<p class="small">No active weather alerts for this spot.</p>'}${sunHtml}
         <div class="stack">${f.properties.periods.slice(0, 8).map((x) => `<div class="card pad row"><span style="font-size:28px" aria-hidden="true">${weatherIcon(x.shortForecast)}</span><div style="flex:1;min-width:0"><b>${esc(x.name)}</b> · ${x.temperature}°${esc(x.temperatureUnit)} · wind ${esc(x.windSpeed)} ${esc(x.windDirection)}<br><span class="small">${esc(x.detailedForecast)}</span></div></div>`).join('')}</div>
         <p class="src">National Weather Service forecast, updated ${esc(upd ? fmtDate(upd, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'recently')}. Checked ${esc(new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }))}.</p>`;
      } catch { $('#wx').innerHTML = sunHtml + '<p class="err">The weather service did not answer. Try again in a minute, or open <a href="https://www.weather.gov/" target="_blank" rel="noopener">weather.gov</a>.</p>'; }
    };
    const byCounty = (c) => { store.set('cond_county', c); const pts = [...places(), ...listings()].filter((p) => p.county === c && p.lat != null); const ctr = COUNTY_CENTER[c] || (pts.length ? [pts.reduce((s, p) => s + p.lat, 0) / pts.length, pts.reduce((s, p) => s + p.lon, 0) / pts.length] : null); if (!ctr) { $('#wx').innerHTML = '<p>We don\'t have a map point for that county yet. Use "my location" instead.</p>'; return; } show(ctr[0], ctr[1], c + ' County'); };
    $('#cf').onsubmit = (e) => { e.preventDefault(); const c = $('#cc').value; if (c) byCounty(c); };
    $('#cme').onclick = () => locate((p) => (p.county ? byCounty(p.county) : show(p.lat, p.lon, 'Your area')));
    if (pre) byCounty(pre);
  },
  async packing(box) { return packing(box); },
  async journal(box) { return journal(box); },
  async family(box) {
    const P = places().filter((p) => /park|fish/.test(placeLayer(p))).slice(0, 12), E = events().filter((e) => /kid|family|youth|free fishing/i.test(e.title + ' ' + (e.category || ''))).slice(0, 8);
    box.innerHTML = `<p>Short walks, piers and parks work best with kids. Bring snacks, life jackets and patience.</p>${E.length ? `<h2 style="font-size:20px">Family events</h2><div class="stack">${E.map(eventCard).join('')}</div>` : ''}<h2 style="font-size:20px;margin-top:16px">Family-friendly places</h2><div class="dir">${P.map(placeCard).join('')}</div><p><a class="btn" href="/kids">Kids &amp; Families</a></p>`;
  },
  async accessible(box) {
    box.innerHTML = `<p>Call ahead to confirm accessible piers, paths and restrooms; conditions change by season.</p><ul><li><a href="https://dnr.wisconsin.gov/topic/Accessible" target="_blank" rel="noopener">Wisconsin DNR accessible outdoor recreation</a></li><li><a href="https://dnr.wisconsin.gov/topic/hunt/disabled" target="_blank" rel="noopener">DNR hunting permits and programs for people with disabilities</a></li><li><a href="/veterans">Veterans on Wisconsin Outdoors</a></li></ul><h2 style="font-size:20px">Parks and piers</h2><div class="dir">${places().filter((p) => /park|fish/.test(placeLayer(p))).slice(0, 12).map(placeCard).join('')}</div>`;
  },
};

// ---------- Ask Wisconsin Outdoors: understands the question and answers from the site's own data ----------
const ASK_LAYERS = [[/launch|ramp|boat access|landing|put in/i, 'boat', 'Boat launches'], [/camp|campground|rv\b|tent/i, 'camp', 'Campgrounds'], [/state park|park\b|parks/i, 'park', 'Parks'],
  [/trail|hike|hiking|bike|atv|snowmobile|walk/i, 'trail', 'Trails'], [/range|shoot|archery|gun club/i, 'range', 'Ranges'], [/pier|shore fishing|fishing spot|fishing pier/i, 'fish', 'Fishing spots']];
const ASK_BIZ = [[/bait|tackle|lure/i, /bait|tackle|lure/i, 'Bait & tackle shops'], [/guide|charter|outfitter/i, /guide|charter|outfit/i, 'Guides & charters'], [/restaurant|supper club|eat|food|fish fry|bar\b/i, /restaur|food|bar|grill|supper|cafe/i, 'Places to eat'],
  [/cabin|lodg|resort|motel|stay|hotel/i, /cabin|lodg|resort|motel|hotel/i, 'Places to stay'], [/marina|boat (repair|rental|dealer)|boats/i, /marina|boat/i, 'Boats & marinas'], [/archery shop|bow|pro shop|hunting (shop|store)|gear|sporting/i, /hunt|archery|gear|sport|outdoor/i, 'Outdoor shops']];
async function answer(q, ai) {
  const t = q.toLowerCase(), now = new Date();
  const county = COUNTIES.find((c) => new RegExp('\\b' + c.toLowerCase().replace('.', '\\.') + '\\b').test(t));
  const town = !county && [...new Set([...listings(), ...places()].map((x) => x.town).filter(Boolean))].find((x) => new RegExp('\\b' + x.toLowerCase() + '\\b').test(t));
  const inArea = (x) => (!county || x.county === county) && (!town || x.town === town || (x.county && listings().some((l) => l.town === town && l.county === x.county)));
  const where = county ? ` in ${county} County` : town ? ` near ${town}` : '';
  const stamp = `<p class="src" style="margin-top:8px">From Wisconsin Outdoors' map, calendar and directory (updated ${esc(fmtDate(S.boot.generated, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}). Double-check before you go.</p>`;
  const out = [];
  // Rules and licenses: always the official source.
  if (/licen|regulat|rule|season|bag limit|limit\b|size limit|tag\b|legal|allowed|permit|blaze orange/i.test(t)) {
    out.push(`<p><b>Rules come from the Wisconsin DNR</b>, and they change. Official answers:</p><ul style="padding-left:18px;margin:4px 0">
      <li><a href="https://gowild.wi.gov/" target="_blank" rel="noopener">Go Wild: buy fishing and hunting licenses</a> (most people 16 and older need a fishing license; free fishing weekends are the exception)</li>
      <li><a href="https://dnr.wisconsin.gov/topic/Fishing/Regulations" target="_blank" rel="noopener">Fishing regulations, seasons and size/bag limits</a></li>
      <li><a href="https://dnr.wisconsin.gov/topic/hunt/regulations" target="_blank" rel="noopener">Hunting regulations, zones and tags</a></li></ul><p><a href="/dnr-licensing">All DNR links</a></p>`);
  }
  if (/weather|forecast|rain|wind|ice|cold|temperature|sunrise|sunset/i.test(t)) {
    out.push(`<p>${/ice/.test(t) ? '<b>Ice is never guaranteed safe.</b> Check it yourself with a spud bar, and ask a local bait shop about current ice. ' : ''}See the forecast, alerts, sunrise and sunset${where}: <a href="/tools/conditions${county ? '?county=' + encodeURIComponent(county) : ''}">Outdoor conditions</a>.</p>`);
  }
  if (/event|weekend|tournament|happening|today|tonight|this week|calendar|festival/i.test(t)) {
    let E = events();
    if (/weekend/.test(t)) { const d = now.getDay(), fri = new Date(now); fri.setDate(now.getDate() + (d === 6 ? -1 : d === 0 ? -2 : 5 - d)); const sun = new Date(fri); sun.setDate(fri.getDate() + 2); const a = fri.toISOString().slice(0, 10), b = sun.toISOString().slice(0, 10); E = E.filter((e) => String(e.starts).slice(0, 10) <= b && String(e.ends || e.starts).slice(0, 10) >= a); }
    if (/today|tonight/.test(t)) { const d = now.toISOString().slice(0, 10); E = E.filter((e) => String(e.starts).slice(0, 10) <= d && String(e.ends || e.starts).slice(0, 10) >= d); }
    if (/tournament/.test(t)) E = E.filter((e) => /tournament/i.test(e.title));
    E = E.filter(inArea).slice(0, 6);
    out.push(E.length ? `<p><b>Events${where}:</b></p><ul style="padding-left:18px;margin:4px 0">${E.map((e) => `<li><a href="/events/${attr(e.id)}">${esc(e.title)}</a> <span class="small mute">${String(e.starts).slice(0, 10) < now.toISOString().slice(0, 10) && e.ends ? 'Open now, through ' + esc(fmtDate(e.ends, { month: 'short', day: 'numeric' })) : esc(fmtDate(e.starts, { month: 'short', day: 'numeric' }))}${e.town ? ' · ' + esc(e.town) : ''}</span></li>`).join('')}</ul><p><a href="/events">Full calendar</a></p>` : `<p>No events on the calendar${where} for that time yet. <a href="/events">See the full calendar</a> or <a href="/events#add">add one</a>.</p>`);
  }
  for (const [re, layer, label] of ASK_LAYERS) if (re.test(t)) {
    const P = places().filter((p) => String(p.layer || '').includes(layer) && inArea(p)).slice(0, 8);
    if (!P.length && layer === 'boat' && (county || town)) {
      const cn = county || (listings().find((l) => l.town === town) || {}).county;
      if (cn) {
        try {
          const g = await (await fetch(DNR.boat + "/2/query?where=" + encodeURIComponent("UPPER(COUNTY_NAME_TEXT) LIKE '" + cn.toUpperCase().replace(/'/g, "''") + "%'") + '&outFields=LMS_BOAT_LANDING_NAME,WATERBODY_NAME_TEXT&returnGeometry=true&outSR=4326&resultRecordCount=400&f=geojson')).json();
          const F = (g.features || []).filter((f) => f.geometry);
          if (F.length) { out.push(`<p><b>Wisconsin DNR boat launches in ${esc(cn)} County</b> (${F.length}):</p><ul style="padding-left:18px;margin:4px 0">${F.slice(0, 8).map((f) => `<li>${esc(f.properties.LMS_BOAT_LANDING_NAME || 'Boat launch')} <span class="small mute">${esc(f.properties.WATERBODY_NAME_TEXT || '')}</span> · <a href="${attr(directions(f.geometry.coordinates[1], f.geometry.coordinates[0]))}" target="_blank" rel="noopener">Directions</a></li>`).join('')}</ul><p><a href="/county/${attr(slugify(cn))}-county">All ${F.length} on the ${esc(cn)} County page</a> · <span class="small mute">Source: Wisconsin DNR, live</span></p>`); continue; }
        } catch {}
      }
    }
    out.push(P.length ? `<p><b>${label}${where}:</b></p><ul style="padding-left:18px;margin:4px 0">${P.map((p) => `<li>${esc(p.name)} <span class="small mute">${esc(p.county ? p.county + ' County' : '')}</span> · <a href="${attr(directions(p.lat, p.lon))}" target="_blank" rel="noopener">Directions</a> · <a href="/maps?place=${attr(p.id)}">Map</a></li>`).join('')}</ul><p><a href="/maps?act=${layer === 'boat' ? 'boating' : layer === 'camp' ? 'camping' : layer === 'range' ? 'ranges' : layer === 'trail' ? 'hiking' : 'parks'}${county ? '&q=' + encodeURIComponent(county) : ''}">See them all on the map</a></p>`
      : `<p>I don't have ${label.toLowerCase()}${where} on the map yet. <a href="/maps">Open the map</a> to look nearby, or <a href="/feedback">tell us about one</a>.</p>`);
  }
  for (const [re, cat, label] of ASK_BIZ) if (re.test(t)) {
    const B = listings().filter((l) => cat.test((l.category || '') + ' ' + (l.tagline || '')) && inArea(l)).slice(0, 8);
    out.push(B.length ? `<p><b>${label}${where}:</b></p><ul style="padding-left:18px;margin:4px 0">${B.map((l) => `<li>${l.page && l.page !== 'none' ? `<a href="/business/${attr(l.slug || l.id)}">${esc(l.name)}</a>` : esc(l.name)} <span class="small mute">${esc([l.town, l.county && l.county + ' County'].filter(Boolean).join(', '))}</span>${l.lat != null ? ` · <a href="${attr(directions(l.lat, l.lon, l.address))}" target="_blank" rel="noopener">Directions</a>` : ''}</li>`).join('')}</ul><p><a href="/directory${county ? '?county=' + encodeURIComponent(county) : ''}">Whole directory</a></p>`
      : `<p>No ${label.toLowerCase()}${where} are listed yet. <a href="/directory">Browse the directory</a> or <a href="/add-business">add one free</a>.</p>`);
  }
  if (/plan|trip|road trip|itinerar/i.test(t)) out.push('<p>Build a trip with stops, days and a free printable planner: <a href="/tools/road-trip">Road-trip planner</a>.</p>');
  if (/pack|bring|checklist/i.test(t)) out.push('<p>Make a checklist for your trip: <a href="/tools/packing">Packing list</a>.</p>');
  if (/kid|family|child/i.test(t)) out.push('<p>Family ideas: <a href="/tools/family">Family & kids finder</a> and <a href="/kids">Kids & Families</a>.</p>');
  if (/price|cost|plan|list my|add my business|advertis/i.test(t) && /business|listing|advertis/i.test(t)) out.push('<p>Listing a business is free. See <a href="/pricing">plans and prices</a> or <a href="/add-business">add your business</a>.</p>');
  if (!out.length) {
    // Nothing matched a topic: fall back to the site search, then offer a person.
    const s = await api('/api/search?q=' + encodeURIComponent(q.replace(/\b(where|can|i|a|the|in|to|is|are|what|how|do|for|near|my|me|find|any|good|best)\b/gi, ' ').replace(/\s+/g, ' ').trim() || q));
    const groups = ((s && s.groups) || []).filter((g) => g.items.length);
    if (groups.length) out.push('<p>Here is what I found on Wisconsin Outdoors:</p>' + groups.slice(0, 4).map((g) => `<div style="margin-top:6px"><b>${esc(g.label)}</b><ul style="margin:4px 0;padding-left:18px">${g.items.slice(0, 4).map((it) => `<li><a href="${attr(it.url)}">${esc(it.title)}</a>${it.sub ? ` <span class="small mute">${esc(it.sub)}</span>` : ''}</li>`).join('')}</ul></div>`).join(''));
    else out.push(`<p>I don't have a trustworthy answer for that, so I won't guess. Try a county, lake, town or kind of place.</p><button class="btn sm" data-esc="${attr(q)}">Send this question to a person</button>`);
  }
  if (ai && ai.on) { const r = await api('/api/ai/ask', { method: 'POST', body: { q } }); if (r.ok && r.answer) out.unshift(`<p>${esc(r.answer).replace(/\n/g, '<br>')}</p>`); }
  return out.join('') + stamp;
}

// ---------- helpers for tools ----------
function gcal(e) {
  const d = (x) => String(x || '').replace(/[-:]/g, '').slice(0, 15) + (String(x).length > 10 ? '00' : '');
  const allDay = /T00:00/.test(e.starts || '') || !/T/.test(e.starts || '');
  const s = allDay ? String(e.starts).slice(0, 10).replace(/-/g, '') : d(e.starts), en = allDay ? String(e.ends || e.starts).slice(0, 10).replace(/-/g, '') : d(e.ends || e.starts);
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(e.title) + '&dates=' + s + '/' + en + '&location=' + encodeURIComponent([e.venue, e.town, 'WI'].filter(Boolean).join(', ')) + '&details=' + encodeURIComponent('From wisconsin-outdoors.com/events/' + e.id);
}
// Sunrise/sunset (NOAA method), shown in Central time.
export function sunTimes(date, lat, lon) {
  const rad = Math.PI / 180, day = Math.floor((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 0)) / 864e5);
  const g = (2 * Math.PI / 365) * (day - 1);
  const eq = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const ha = Math.acos(Math.cos(90.833 * rad) / (Math.cos(lat * rad) * Math.cos(decl)) - Math.tan(lat * rad) * Math.tan(decl)) / rad;
  const toTime = (min) => { const t = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0) + min * 60000); return t.toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' }); };
  return { rise: toTime(720 - 4 * (lon + ha) - eq), set: toTime(720 - 4 * (lon - ha) - eq) };
}
const seasonOf = (d = new Date()) => { const m = d.getMonth() + 1; return m === 12 || m <= 2 ? 'winter' : m <= 5 ? 'spring' : m <= 8 ? 'summer' : 'fall'; };

// ---------- packing checklist: changes with activity, season, weather, trip length, kids, accessibility and planned stops ----------
const PACK_BASE = {
  'Open-water fishing': ['Fishing license (Go Wild app or paper)', 'Rods and reels', 'Tackle box', 'Bait / lures', 'Needle-nose pliers', 'Fish measuring board', 'Life jacket for everyone'],
  'Ice fishing': ['Fishing license', 'Ice auger', 'Ice chisel/spud to test ice', 'Ice picks worn around the neck', 'Rope', 'Jigging rods and tip-ups', 'Skimmer', 'Sled', 'Shelter and heater (vent it)', 'Ice cleats'],
  'Deer hunting': ['Hunting license and tags', 'Blaze orange (required in gun season)', 'Firearm or bow, checked', 'Ammo / arrows', 'Knife', 'Field-dressing gloves', 'Rope or drag', 'Safety harness for tree stands', 'Map of the property', 'Registration info (GameReg)'],
  Camping: ['Reservation info', 'Tent and stakes', 'Sleeping bags and pads', 'Camp stove and fuel', 'Lighter/matches', 'Cookware and utensils', 'Cooler', 'Headlamps', 'Firewood bought locally (don\'t move firewood)', 'Trash bags'],
  Paddling: ['Life jacket (wear it)', 'Paddle + spare', 'Whistle', 'Dry bag', 'Map of the route', 'Phone in a waterproof case', 'Tell someone your plan'],
  'Hiking & parks': ['State park sticker or day pass', 'Trail map', 'Good shoes', 'Water', 'Snacks', 'Small first-aid kit'],
  'ATV / snowmobile': ['Registration / trail pass', 'Helmet', 'Safety course card if required', 'Trail map and county route rules', 'Tool kit', 'Tow strap'],
};
const PACK_ADD = {
  winter: ['Warm layers (no cotton)', 'Extra gloves and socks', 'Hand warmers', 'Thermos of something warm'], spring: ['Rain jacket', 'Waterproof boots', 'Bug spray (ticks are out)'],
  summer: ['Sunscreen and hat', 'Polarized sunglasses', 'Bug spray', 'Extra water'], fall: ['Layers for cold mornings', 'Rain jacket', 'Blaze orange if hunters are near'],
  rain: ['Rain gear', 'Dry bag for phone', 'Change of clothes'], cold: ['Insulated boots', 'Face cover', 'Emergency blanket'], hot: ['Extra water', 'Shade / umbrella', 'Electrolytes'], wind: ['Wind layer', 'Check small-craft advisories'],
  overnight: ['Toiletries', 'Phone charger / power bank', 'Pillow', 'Medications'], week: ['Laundry bag', 'Extra batteries', 'Cash for small-town shops', 'Printed directions (no signal spots)'],
  kids: ['Snacks they like', 'Kid-size life jackets', 'Extra clothes', 'Small toys or a game', 'Bucket for "look but release"', 'Wipes'], access: ['Accessibility info for each stop (call ahead)', 'Mobility aids and chargers', 'Seat cushion or chair', 'Medications and a list of them'],
  boat: ['Boat registration', 'Throwable flotation', 'Drain plug', 'Anchor and rope', 'Clean, drain, dry (stop invasives)'], camp: ['Camp chairs', 'Lantern'], range: ['Eye and ear protection', 'Range rules / fees'],
};
function packing(box) {
  const st = store.get('pack2', { act: 'Open-water fishing', season: seasonOf(), weather: '', length: 'day', kids: false, access: false, checked: {}, custom: {}, removed: {} });
  const trip = store.get('trip_draft', []);
  const items = () => {
    let L = [...PACK_BASE[st.act], 'Water', 'Phone and charger', 'First-aid kit', ...(PACK_ADD[st.season] || [])];
    if (st.weather) L.push(...(PACK_ADD[st.weather] || []));
    if (st.length !== 'day') L.push(...PACK_ADD.overnight); if (st.length === 'week') L.push(...PACK_ADD.week);
    if (st.kids) L.push(...PACK_ADD.kids); if (st.access) L.push(...PACK_ADD.access);
    const tl = trip.map((x) => (x.sub || '') + ' ' + x.name).join(' ').toLowerCase();
    if (/boat|launch|marina/.test(tl)) L.push(...PACK_ADD.boat); if (/camp/.test(tl)) L.push(...PACK_ADD.camp); if (/range|archery/.test(tl)) L.push(...PACK_ADD.range);
    L.push(...(st.custom[st.act] || []));
    return [...new Set(L)].filter((x) => !st.removed[x]);
  };
  const save = () => store.set('pack2', st);
  const paint = () => {
    const L = items();
    box.innerHTML = `<div class="card pad stack"><div class="two"><label class="f">Activity<select class="field" id="pa">${Object.keys(PACK_BASE).map((k) => `<option ${k === st.act ? 'selected' : ''}>${esc(k)}</option>`).join('')}</select></label>
      <label class="f">Season<select class="field" id="ps">${['winter', 'spring', 'summer', 'fall'].map((k) => `<option ${k === st.season ? 'selected' : ''}>${k}</option>`).join('')}</select></label></div>
      <div class="two"><label class="f">Expected weather<select class="field" id="pw"><option value="">Normal</option>${[['rain', 'Rain'], ['cold', 'Very cold'], ['hot', 'Hot'], ['wind', 'Windy']].map(([k, t]) => `<option value="${k}" ${k === st.weather ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="f">Trip length<select class="field" id="pl">${[['day', 'One day'], ['weekend', 'Weekend'], ['week', 'A week']].map(([k, t]) => `<option value="${k}" ${k === st.length ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
      <div class="row"><label class="check"><input type="checkbox" id="pk" ${st.kids ? 'checked' : ''}> Kids are coming</label><label class="check"><input type="checkbox" id="pc" ${st.access ? 'checked' : ''}> Accessibility needs</label></div>
      ${trip.length ? `<p class="small mute">Also using the ${trip.length} stops in your trip plan.</p>` : ''}</div>
     <div class="card pad checklist" style="margin-top:12px">${L.map((it, i) => `<div class="row" style="justify-content:space-between"><label><input type="checkbox" data-i="${i}" ${st.checked[it] ? 'checked' : ''}> ${esc(it)}</label><button class="btn sm ghost" data-x="${i}" aria-label="Remove ${attr(it)}">✕</button></div>`).join('')}
      <form id="addi" class="row" style="margin-top:10px"><label class="sr" for="ni">Add an item</label><input id="ni" class="field" style="flex:1" placeholder="Add your own item"><button class="btn sm">Add</button></form></div>
     <div class="row" style="margin-top:12px"><button class="btn pri" id="pdf">Preview &amp; download PDF</button><label class="check"><input type="checkbox" id="bw"> Black &amp; white</label><button class="btn ghost" id="clr">Uncheck all</button><button class="btn ghost" id="rst">Restore removed items</button></div>
     <p class="small mute">Saved on this device automatically.</p>`;
    const re = (k, v) => { st[k] = v; save(); paint(); };
    $('#pa').onchange = (e) => re('act', e.target.value); $('#ps').onchange = (e) => re('season', e.target.value); $('#pw').onchange = (e) => re('weather', e.target.value); $('#pl').onchange = (e) => re('length', e.target.value);
    $('#pk').onchange = (e) => re('kids', e.target.checked); $('#pc').onchange = (e) => re('access', e.target.checked);
    $$('[data-i]', box).forEach((c) => c.onchange = () => { st.checked[L[c.dataset.i]] = c.checked; save(); });
    $$('[data-x]', box).forEach((b) => b.onclick = () => { st.removed[L[b.dataset.x]] = 1; save(); paint(); });
    $('#addi').onsubmit = (e) => { e.preventDefault(); const v = $('#ni').value.trim(); if (!v) return; st.custom[st.act] = [...(st.custom[st.act] || []), v].slice(0, 30); delete st.removed[v]; save(); paint(); };
    $('#clr').onclick = () => { st.checked = {}; save(); paint(); }; $('#rst').onclick = () => { st.removed = {}; save(); paint(); };
    $('#pdf').onclick = () => previewPdf({ title: st.act + ' packing checklist', subtitle: `${st.season}${st.weather ? ', ' + st.weather : ''} · ${st.length === 'day' ? 'one day' : st.length}${st.kids ? ' · with kids' : ''}`, color: !$('#bw').checked, fields: true,
      sections: [{ heading: 'Checklist', items: L.map((it) => ({ check: !!st.checked[it], text: it })) }, { heading: 'Notes', items: [{ field: 'Notes', lines: 6 }] }], filename: 'packing-' + slugify(st.act) + '.pdf' });
  };
  paint();
}
// ---------- daily journal: one free entry per day with location privacy, wildlife/catch/harvest and an optional photo ----------
function journal(box) {
  const J = store.get('journal2', []);
  const paint = () => {
    box.innerHTML = `<form id="jf" class="card pad stack"><div class="two"><label class="f">Date<input class="field" type="date" name="date" required value="${new Date().toISOString().slice(0, 10)}"></label><label class="f">Activity<select class="field" name="kind"><option>Fishing</option><option>Hunting</option><option>Hiking</option><option>Camping</option><option>Paddling</option><option>Wildlife watching</option><option>Other</option></select></label></div>
      <label class="f">Where<input class="field" name="where" placeholder="Lake, park or county"></label>
      <label class="f">Location privacy<select class="field" name="privacy"><option value="county">Only the county</option><option value="private">Keep it private (don't print)</option><option value="exact">Exact spot (only on my copy)</option></select></label>
      <div class="two"><label class="f">Weather<input class="field" name="weather"></label><label class="f">Wildlife seen<input class="field" name="wildlife"></label></div>
      <div class="two"><label class="f">Catch / harvest<input class="field" name="result" placeholder="3 bluegill, released"></label><label class="f">Who was with me<input class="field" name="who"></label></div>
      <label class="f">Notes<textarea class="field" name="notes" maxlength="2000"></textarea></label><label class="f">Photo (optional, stays on this device)<input class="field" type="file" accept="image/*" id="jp"></label>
      <button class="btn pri">Save today's entry</button></form>
      <p class="small mute">The free journal keeps entries on this device. Nothing is posted anywhere.</p>
      <div class="row"><button class="btn" id="jpdf" ${J.length ? '' : 'disabled'}>Preview &amp; download journal PDF</button><button class="btn ghost" id="jblank">Blank fillable journal page</button><label class="check"><input type="checkbox" id="bw"> Black &amp; white</label></div>
      <div class="stack" style="margin-top:12px">${J.map((x, i) => `<div class="card pad">${x.photo ? `<img src="${x.photo}" alt="Journal photo" style="max-height:140px;border-radius:8px;float:right;margin-left:10px">` : ''}<b>${esc(x.date)} · ${esc(x.kind)}</b> ${x.privacy === 'private' ? '<span class="tag">private spot</span>' : esc(x.where || '')}<br><span class="small">${esc([x.weather, x.wildlife && 'Saw: ' + x.wildlife, x.result].filter(Boolean).join(' · '))}</span>${x.notes ? `<p class="small">${esc(x.notes)}</p>` : ''}<button class="btn sm ghost" data-del="${i}">Delete</button></div>`).join('')}</div>`;
    $('#jf').onsubmit = async (e) => {
      e.preventDefault(); const f = formData(e.target); const file = $('#jp').files[0];
      if (J.some((x) => x.date === f.date)) { toast('The free journal keeps one entry per day. Edit by deleting the old one first.'); return; }
      if (file) { const b = await shrinkLocal(file); f.photo = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); }); }
      J.unshift(f); J.sort((a, b) => b.date.localeCompare(a.date)); try { store.set('journal2', J.slice(0, 365)); toast('Saved on this device'); } catch { toast('This device is full. Remove a photo and try again.'); } paint();
    };
    $$('[data-del]', box).forEach((b) => b.onclick = () => { J.splice(Number(b.dataset.del), 1); store.set('journal2', J); paint(); });
    $('#jpdf').onclick = () => previewPdf({ title: 'My Wisconsin outdoor journal', subtitle: J.length + ' days outdoors', color: !$('#bw').checked, sections: [{ heading: 'Entries', items: J.flatMap((x) => [{ text: `${x.date} · ${x.kind}${x.privacy === 'private' ? '' : x.where ? ' · ' + x.where : ''}`, bold: true }, { text: [x.weather && 'Weather: ' + x.weather, x.wildlife && 'Wildlife: ' + x.wildlife, x.result && 'Catch/harvest: ' + x.result, x.who && 'With: ' + x.who].filter(Boolean).join('   '), mute: true }, ...(x.photo ? [{ image: x.photo }] : []), { text: x.notes || '', gap: 12 }]) }], filename: 'outdoor-journal.pdf' });
    $('#jblank').onclick = () => previewPdf({ title: 'Wisconsin outdoor journal', subtitle: 'Fill it in on screen or print it.', color: !$('#bw').checked, fields: true, sections: [{ heading: 'My day outdoors', items: [{ field: 'Date' }, { field: 'Where (or "private")' }, { field: 'Weather and conditions' }, { field: 'Wildlife I saw', lines: 2 }, { field: 'Catch or harvest', lines: 2 }, { field: 'Notes', lines: 8 }] }], filename: 'journal-page.pdf' });
  };
  paint();
}
async function shrinkLocal(file) {
  const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); });
  const s = Math.min(1, 700 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.75));
}
// Preview before download: shows what the PDF will contain, checks it, then builds it (download failures never erase the plan).
function previewPdf(opts) {
  const count = opts.sections.reduce((n, s) => n + (s.items || []).length, 0);
  if (!count) { toast('Add something first; the PDF would be empty.'); return; }
  const s = sheet(`<h2>Your PDF</h2><p><b>${esc(opts.title)}</b><br><span class="small mute">${esc(opts.subtitle || '')}</span></p><ul class="small">${opts.sections.map((x) => `<li>${esc(x.heading || 'Section')}: ${(x.items || []).length} item${(x.items || []).length === 1 ? '' : 's'}</li>`).join('')}${opts.mapStops && opts.mapStops.length ? `<li>1 map page (${opts.mapStops.length} stops)</li>` : ''}</ul>
    <p class="small">Includes a cover page, page numbers, a reference number and a light Wisconsin Outdoors watermark. ${opts.fields ? 'You can fill it in on screen.' : ''} ${opts.color === false ? 'Black and white.' : 'Color.'}</p>
    <div class="row"><button class="btn pri" id="go">Download PDF</button><button class="btn" data-close>Keep editing</button></div><p id="pst" class="small" role="status"></p>`, { label: 'PDF preview' });
  $('#go', s).onclick = async () => { $('#go', s).disabled = true; $('#pst', s).textContent = 'Building your PDF…'; try { const r = await makePdf(opts); $('#pst', s).textContent = `Done: ${r.pages} pages, reference ${r.id}.`; } catch (e) { $('#pst', s).textContent = 'The PDF could not be made (' + (e.message || 'error') + '). Your plan is still saved here; try again.'; $('#go', s).disabled = false; } };
}

// ---------- road-trip planner: day, weekend, week, camping, statewide and season plans ----------
const MODES = { day: ['One-day trip', 1], weekend: ['Weekend', 3], week: ['Week-long visit', 7], camping: ['Camping trip', 3], statewide: ['Statewide road trip', 7], season: ['Season-long plan', 1] };
async function roadTrip(box) {
  const q = new URLSearchParams(location.search);
  let trip = store.get('trip_plan', { id: null, name: 'My Wisconsin trip', mode: 'weekend', start: '', items: store.get('trip_draft', []) });
  if (q.get('trip') && S.me) { const j = await api('/api/trips/' + q.get('trip')); if (j.ok) trip = { ...trip, id: j.trip.id, name: j.trip.name, items: j.trip.items }; }
  const pool = [...places().map((p) => ({ type: 'place', id: p.id, name: p.name, sub: [p.layer, p.county && p.county + ' County'].filter(Boolean).join(' · '), lat: p.lat, lon: p.lon, county: p.county })),
    ...listings().map((l) => ({ type: 'listing', id: l.id, name: l.name, sub: [l.category, where(l)].filter(Boolean).join(' · '), lat: l.lat, lon: l.lon, county: l.county })),
    ...events().map((e) => ({ type: 'event', id: e.id, name: e.title, sub: fmtDate(e.starts) + (e.town ? ' · ' + e.town : ''), lat: e.lat, lon: e.lon, county: e.county })),
    ...Object.entries(COUNTY_SEATS).map(([c, [la, lo, town]]) => ({ type: 'county', id: 'county:' + c, name: c + ' County (' + town + ')', sub: 'County', lat: la, lon: lo, county: c }))];
  const save = () => { store.set('trip_plan', trip); store.set('trip_draft', trip.items); };
  const days = () => MODES[trip.mode][1];
  const est = () => { const p = trip.items.filter((s) => s.lat != null); let mi = 0; for (let i = 1; i < p.length; i++) mi += dist(p[i - 1], p[i]) * 1.25; return { mi: Math.round(mi), hrs: Math.round(mi / 50 * 10) / 10 }; };
  const paint = () => {
    const e = est();
    box.innerHTML = `<div class="card pad stack"><label class="f">Trip name<input class="field" id="tn" value="${attr(trip.name)}" maxlength="80"></label>
     <div class="two"><label class="f">Kind of trip<select class="field" id="tm">${Object.entries(MODES).map(([k, [t]]) => `<option value="${k}" ${k === trip.mode ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label class="f">Start date<input class="field" type="date" id="td" value="${attr(trip.start || '')}"></label></div></div>
     <div class="card pad" style="margin-top:12px"><label class="f" for="ts">Add a stop: any county, launch, park, trail, business or event</label><input id="ts" class="field" placeholder="Search…"><div id="tsr" class="stack" style="margin-top:6px"></div>
      <details style="margin-top:8px"><summary>Add my own stop</summary><form id="ms" class="row" style="margin-top:6px"><input class="field" name="name" style="flex:1" placeholder="Grandma's cabin, a friend's dock…" required maxlength="80"><button class="btn sm">Add</button></form><p class="small mute">Your own stops are labeled "added by you" and have no map point.</p></details></div>
     <h2 style="font-size:20px;margin-top:16px">Stops (${trip.items.length})</h2><div class="stack" id="stops">${trip.items.map((s, i) => `<div class="stop"><span class="n">${i + 1}</span><div style="min-width:0"><b>${esc(s.name)}</b>${s.type === 'manual' ? ' <span class="tag">added by you</span>' : ''}<br><span class="small mute">${esc(s.sub || '')}${days() > 1 ? ' · Day ' + (s.day || 1) : ''}</span>${s.note ? `<br><span class="small">${esc(s.note)}</span>` : ''}</div>
       <div class="row">${days() > 1 ? `<select class="field" data-day="${i}" aria-label="Day" style="width:auto;padding:4px">${Array.from({ length: days() }, (_, d) => `<option ${(s.day || 1) === d + 1 ? 'selected' : ''}>${d + 1}</option>`).join('')}</select>` : ''}<button class="btn sm ghost" data-up="${i}" aria-label="Move up">↑</button><button class="btn sm ghost" data-note="${i}" aria-label="Add a note">✎</button><button class="btn sm ghost" data-rm="${i}" aria-label="Remove">✕</button></div></div>`).join('') || '<p class="mute">Add stops above.</p>'}</div>
     ${trip.items.length > 1 ? `<p class="small">Estimated driving: about <b>${e.mi} miles</b>, roughly <b>${e.hrs} hours</b> (an estimate from straight-line distance; real roads differ).</p><p><a class="btn" target="_blank" rel="noopener" href="${attr(routeUrl(trip.items))}">${ICON.map} Turn-by-turn directions</a></p>` : ''}
     <div class="card pad" style="margin-top:12px"><h3>Printable planner (free)</h3><p class="small mute">A branded PDF with a cover page, your days and stops, one map page, a packing list and note pages you can fill in on screen. Extra map pages and premium planners will be in the Shop later.</p>
      <div class="row"><label class="check"><input type="checkbox" id="bw"> Black &amp; white</label><label class="check"><input type="checkbox" id="pk" checked> Packing list</label><label class="check"><input type="checkbox" id="nt" checked> Note pages</label></div>
      <div class="row" style="margin-top:8px"><button class="btn pri" id="pdf">${trip.items.length ? 'Preview &amp; download planner' : 'Download a blank planner template'}</button>${S.me ? `<button class="btn" id="sv">${trip.id ? 'Save changes' : 'Save trip'}</button>${trip.id ? `<button class="btn ghost" data-share="/trip/${attr(trip.id)}" data-title="${attr(trip.name)}">${ICON.share} Share</button>` : ''}` : '<a class="btn" href="/login?next=/tools/road-trip">Log in to save and share</a>'}<button class="btn ghost" id="new">Start over</button></div></div>
     <p class="small mute">Your plan saves on this device as you go.</p>`;
    $('#tn').onchange = (e) => { trip.name = e.target.value; save(); };
    $('#tm').onchange = (e) => { trip.mode = e.target.value; save(); paint(); };
    $('#td').onchange = (e) => { trip.start = e.target.value; save(); };
    $('#ts').oninput = (e) => {
      const f = e.target.value.toLowerCase().trim(); if (f.length < 2) { $('#tsr').innerHTML = ''; return; }
      const r = pool.filter((p) => (p.name + ' ' + p.sub).toLowerCase().includes(f)).slice(0, 8);
      $('#tsr').innerHTML = r.map((p, i) => `<button class="btn sm" style="justify-content:flex-start;text-align:left" data-add="${i}">+ ${esc(p.name)} <span class="small mute">${esc(p.sub)}</span></button>`).join('') || '<span class="small mute">No match. Add your own stop below.</span>';
      $$('[data-add]', box).forEach((b) => b.onclick = () => { if (trip.items.length >= 40) { toast('40 stops is the most for the free planner.'); return; } trip.items.push({ ...r[b.dataset.add], day: 1 }); save(); paint(); });
    };
    $('#ms').onsubmit = (e) => { e.preventDefault(); const n = formData(e.target).name; if (n) { trip.items.push({ type: 'manual', id: 'm' + Date.now(), name: n, sub: 'Added by you', day: 1 }); save(); paint(); } };
    $$('[data-day]', box).forEach((s2) => s2.onchange = () => { trip.items[Number(s2.dataset.day)].day = Number(s2.value); save(); });
    $$('[data-rm]', box).forEach((b) => b.onclick = () => { trip.items.splice(Number(b.dataset.rm), 1); save(); paint(); });
    $$('[data-up]', box).forEach((b) => b.onclick = () => { const i = Number(b.dataset.up); if (i > 0) { [trip.items[i - 1], trip.items[i]] = [trip.items[i], trip.items[i - 1]]; save(); paint(); } });
    $$('[data-note]', box).forEach((b) => b.onclick = () => { const i = Number(b.dataset.note); const s = sheet(`<h2>Note for ${esc(trip.items[i].name)}</h2><textarea class="field" id="ntx" maxlength="300">${esc(trip.items[i].note || '')}</textarea><p><button class="btn pri" id="nsv">Save note</button></p>`); $('#nsv', s).onclick = () => { trip.items[i].note = $('#ntx', s).value.trim(); save(); closeSheet(); paint(); }; });
    $('#new').onclick = () => { trip = { id: null, name: 'My Wisconsin trip', mode: 'weekend', start: '', items: [] }; save(); paint(); };
    $('#pdf').onclick = () => {
      const items = trip.items, D = days(), byDay = Array.from({ length: D }, (_, d) => items.filter((s) => (s.day || 1) === d + 1));
      const when = (d) => trip.start ? fmtDate(new Date(new Date(trip.start + 'T12:00').getTime() + d * 864e5), { weekday: 'long', month: 'long', day: 'numeric' }) : 'Day ' + (d + 1);
      const stopItems = (L) => L.flatMap((s) => [{ text: `${items.indexOf(s) + 1}. ${s.name}${s.type === 'manual' ? ' (added by you)' : ''}`, bold: true }, { text: s.sub || '', mute: true }, ...(s.note ? [{ text: 'Note: ' + s.note }] : []), ...(s.lat != null ? [{ text: `Directions: google.com/maps/dir/?api=1&destination=${s.lat},${s.lon}`, mute: true, size: 9 }] : []), { text: '', gap: 6 }]);
      if (!items.length) return previewPdf({ title: 'Wisconsin trip planner (blank template)', subtitle: 'No stops picked yet. Fill it in on screen or print it.', color: !$('#bw').checked, fields: true,
        sections: [{ heading: 'Trip details', items: [{ field: 'Trip name' }, { field: 'Dates' }, { field: 'Who is going' }, { field: 'Emergency contact' }] }, ...Array.from({ length: Math.min(D, 3) }, (_, d) => ({ heading: 'Day ' + (d + 1), items: [{ field: 'Where we are going', lines: 2 }, { field: 'Launch, park or trail', lines: 2 }, { field: 'Food and gas stops', lines: 2 }] })),
          { heading: 'Packing list', items: ['License(s)', 'Water and snacks', 'Rain gear and layers', 'First-aid kit', 'Phone charger', 'Life jackets', 'Sunscreen and bug spray', 'Map / directions'].map((t) => ({ check: false, text: t })) }, { heading: 'Notes', items: [{ field: 'Notes', lines: 12 }] }], filename: 'wisconsin-trip-planner-blank.pdf' });
      previewPdf({ title: trip.name, subtitle: `${MODES[trip.mode][0]} · ${items.length} stops${trip.start ? ' · starts ' + fmtDate(trip.start + 'T12:00') : ''}`, color: !$('#bw').checked, fields: true, mapStops: items,
        sections: [{ heading: 'Trip details', items: [{ field: 'Dates', value: trip.start || '' }, { field: 'Who is going' }, { field: 'Emergency contact' }, ...(items.length > 1 ? [{ text: `Estimated driving: about ${est().mi} miles (${est().hrs} hours). Estimate only.`, mute: true }] : [])] },
          ...(D > 1 ? byDay.map((L, d) => ({ heading: when(d), items: L.length ? stopItems(L) : [{ field: 'Plans for this day', lines: 3 }] })) : [{ heading: 'Stops', items: stopItems(items) }]),
          ...($('#pk').checked ? [{ heading: 'Packing list', items: ['License(s)', 'Water and snacks', 'Rain gear and layers', 'First-aid kit', 'Phone charger', 'Life jackets', 'Sunscreen and bug spray', 'Map / directions'].map((t) => ({ check: false, text: t })) }] : []),
          ...($('#nt').checked ? [{ heading: 'Notes', items: [{ field: 'Notes', lines: 12 }] }] : [])], filename: slugify(trip.name || 'trip') + '.pdf' });
    };
    const sv = $('#sv'); if (sv) sv.onclick = async () => {
      const body = { name: trip.name, items: trip.items.map((s) => ({ type: s.type, id: s.id, name: s.name, sub: s.sub, lat: s.lat, lon: s.lon, note: s.note, day: s.day })) };
      const j = trip.id ? await api('/api/trips/' + trip.id, { method: 'PATCH', body }) : await api('/api/trips', { method: 'POST', body });
      if (j.ok) { if (j.id) trip.id = j.id; save(); toast('Trip saved'); paint(); } else toast(j.error || 'Not saved');
    };
  };
  paint();
}
function routeUrl(items) {
  const pts = items.filter((s) => s.lat != null).map((s) => s.lat + ',' + s.lon); if (!pts.length) return '#';
  return 'https://www.google.com/maps/dir/?api=1&destination=' + pts[pts.length - 1] + (pts.length > 1 ? '&waypoints=' + pts.slice(0, -1).slice(0, 9).join('|') : '');
}
export async function sharedTrip(main, id) {
  const j = await api('/api/trips/' + id);
  if (!j.ok) { main.innerHTML = `<div class="wrap sec narrow"><h1>Trip not found</h1><p>${esc(j.error || '')}</p></div>`; return; }
  const t = j.trip; setMeta(t.name, 'A shared Wisconsin trip plan.');
  main.innerHTML = `<div class="wrap sec narrow"><h1>${esc(t.name)}</h1><p class="mute">A shared trip plan · ${t.items.length} stops</p><div class="stack">${t.items.map((s, i) => `<div class="stop"><span class="n">${i + 1}</span><div><b>${esc(s.name)}</b><br><span class="small mute">${esc(s.sub || '')}</span>${s.note ? `<br><span class="small">${esc(s.note)}</span>` : ''}</div>${s.lat != null ? `<a class="btn sm" href="${attr(directions(s.lat, s.lon))}" target="_blank" rel="noopener">Directions</a>` : '<span></span>'}</div>`).join('')}</div>
   <p style="margin-top:14px"><a class="btn pri" target="_blank" rel="noopener" href="${attr(routeUrl(t.items))}">Directions for the whole trip</a> <a class="btn" href="/tools/road-trip">Plan my own</a></p></div>`;
}
export async function dnr(main) {
  setMeta('DNR & licensing', 'Official Wisconsin DNR links.');
  const L = [['Licenses (Go Wild)', 'https://gowild.wi.gov/', 'Buy fishing and hunting licenses, register deer and turkey.'], ['Fishing regulations', 'https://dnr.wisconsin.gov/topic/Fishing/Regulations', 'Seasons, size and bag limits by water.'],
    ['Hunting regulations', 'https://dnr.wisconsin.gov/topic/hunt/regulations', 'Seasons, zones, tags and blaze orange rules.'], ['Deer hunting', 'https://dnr.wisconsin.gov/topic/hunt/deer', 'Seasons, CWD, registration.'],
    ['Boating', 'https://dnr.wisconsin.gov/topic/Boat', 'Registration, safety course, rules.'], ['ATV & UTV', 'https://dnr.wisconsin.gov/topic/ATV', 'Registration, safety, trails.'], ['Snowmobile', 'https://dnr.wisconsin.gov/topic/Snowmobile', 'Registration, trails, safety.'],
    ['State parks & admission', 'https://dnr.wisconsin.gov/topic/parks', 'Park stickers, camping reservations.'], ['Public hunting & fishing land', 'https://dnr.wisconsin.gov/topic/Lands/PFAL', 'Find public access lands.'], ['Hunter education', 'https://dnr.wisconsin.gov/Education/OutdoorSkills/hunterEd', 'Required safety courses.'],
    ['Report a violation (TIP)', 'https://dnr.wisconsin.gov/Contact/TIP', 'Report poaching or violations.'], ['Free fishing weekends', 'https://dnr.wisconsin.gov/topic/Fishing/Questions/FreeFishWeekend', 'No license needed on these weekends.']];
  main.innerHTML = `<div class="wrap sec narrow">${crumbs([['DNR & licensing']])}<h1>DNR &amp; licensing</h1><p>Official links. <b>The Wisconsin DNR's rules always control.</b> Wisconsin Outdoors is not part of the DNR.</p>
   <div class="stack">${L.map(([t, u, d]) => `<a class="card pad" href="${u}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;display:block"><b>${esc(t)}</b> ↗<br><span class="small mute">${esc(d)}</span></a>`).join('')}</div></div>`;
}
