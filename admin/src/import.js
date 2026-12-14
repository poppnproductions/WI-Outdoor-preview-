// Finds real Wisconsin outdoor businesses in OpenStreetMap, one county at a time.
// OpenStreetMap data is open (ODbL license) and may be reused with credit: "© OpenStreetMap contributors".
// We store only public business facts and write our own short description. Free listings go live as "Unclaimed".

import { nowIso } from '../../shared/core.js';
import { findDuplicates } from '../../shared/v271.js';

export const COUNTIES = 'Adams,Ashland,Barron,Bayfield,Brown,Buffalo,Burnett,Calumet,Chippewa,Clark,Columbia,Crawford,Dane,Dodge,Door,Douglas,Dunn,Eau Claire,Florence,Fond du Lac,Forest,Grant,Green,Green Lake,Iowa,Iron,Jackson,Jefferson,Juneau,Kenosha,Kewaunee,La Crosse,Lafayette,Langlade,Lincoln,Manitowoc,Marathon,Marinette,Marquette,Menominee,Milwaukee,Monroe,Oconto,Oneida,Outagamie,Ozaukee,Pepin,Pierce,Polk,Portage,Price,Racine,Richland,Rock,Rusk,St. Croix,Sauk,Sawyer,Shawano,Sheboygan,Taylor,Trempealeau,Vernon,Vilas,Walworth,Washburn,Washington,Waukesha,Waupaca,Waushara,Winnebago,Wood'.split(',');

export const OVERPASS = 'https://overpass-api.de/api/interpreter';
// The main OpenStreetMap server often refuses Cloudflare's servers (errors 521/522/429/504), so we try public mirrors in turn.
export const OVERPASS_MIRRORS = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  OVERPASS,
];
const UA = 'WisconsinOutdoors-directory/1.0 (+https://wisconsin-outdoors.com)';
// Endpoint health (Dec 3): each map server remembers its recent failures. Healthy servers are tried first; a server that keeps
// failing waits longer and longer (5 min, 10, 20 … up to 6 hours) before it goes back to the front of the line.
async function loadHealth(db) { try { const r = db && await db.prepare(`SELECT v FROM settings WHERE k='import_endpoints'`).first(); return JSON.parse(r && r.v || '{}') || {}; } catch { return {}; } }
async function saveHealth(db, h) { if (db) try { await db.prepare(`INSERT OR REPLACE INTO settings (k,v) VALUES ('import_endpoints',?)`).bind(JSON.stringify(h)).run(); } catch {} }
export async function askOverpass(query, fetcher = fetch, db = null) {
  const tried = [], health = await loadHealth(db), now = Date.now();
  const host = (u) => new URL(u).hostname;
  const order = OVERPASS_MIRRORS.slice().sort((a, b) => {
    const A = health[host(a)] || {}, B = health[host(b)] || {};
    const da = A.down_until && Date.parse(A.down_until) > now ? 1 : 0, dbb = B.down_until && Date.parse(B.down_until) > now ? 1 : 0;
    return da - dbb || (B.last_ok || '').localeCompare(A.last_ok || '');
  });
  const mark = (u, ok, why) => { const h = health[host(u)] = health[host(u)] || { fails: 0 };
    if (ok) { h.fails = 0; h.last_ok = new Date().toISOString(); h.down_until = null; h.last_error = null; }
    else { h.fails = (h.fails || 0) + 1; h.last_fail = new Date().toISOString(); h.last_error = why; h.down_until = new Date(Date.now() + Math.min(6 * 3600e3, 5 * 60e3 * 2 ** (h.fails - 1))).toISOString(); } };
  for (const url of order) {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), 75000) : null;
    try {
      const res = await fetcher(url, { method: 'POST', signal: ctl ? ctl.signal : undefined,
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA, accept: 'application/json' },
        body: 'data=' + encodeURIComponent(query) });
      if (!res.ok) { tried.push(host(url) + ' ' + res.status); mark(url, false, 'error ' + res.status); continue; }
      const data = await res.json().catch(() => null);
      if (!data || !Array.isArray(data.elements)) { tried.push(host(url) + ' sent a bad answer'); mark(url, false, 'bad answer'); continue; }
      mark(url, true); await saveHealth(db, health);
      data._endpoint = host(url);
      return data;
    } catch (e) { const why = e && e.name === 'AbortError' ? 'timed out' : 'did not answer'; tried.push(host(url) + ' ' + why); mark(url, false, why); }
    finally { if (timer) clearTimeout(timer); }
  }
  await saveHealth(db, health);
  throw new Error('The free map servers are busy right now (' + tried.join(', ') + ').');
}
export const LICENSE = 'ODbL – © OpenStreetMap contributors';

// What we look for, and which directory category it becomes.
export function categoryFor(t) {
  const shop = t.shop || '', craft = t.craft || '', leisure = t.leisure || '', amenity = t.amenity || '', tourism = t.tourism || '';
  if (shop === 'fishing' || shop === 'bait') return 'Bait & tackle';
  if (shop === 'hunting' || shop === 'weapons') return 'Hunting & archery';
  if (shop === 'outdoor') return 'Outdoor gear';
  if (shop === 'sports' && /fishing|hunting|archery|shooting|camping/i.test(t.sport || '')) return 'Outdoor gear';
  if (shop === 'boat' || leisure === 'marina' || amenity === 'boat_rental') return 'Boats & marinas';
  if (craft === 'taxidermist' || shop === 'taxidermy') return 'Taxidermy';
  if (tourism === 'camp_site' || tourism === 'caravan_site') return 'Camping & RV';
  return null;
}

export function countyQuery(county) {
  const name = county === 'St. Croix' ? '^(St\\.|Saint) Croix County$' : '^' + county.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' County$';
  return `[out:json][timeout:60];
area["ISO3166-2"="US-WI"]->.wi;
rel["boundary"="administrative"]["admin_level"="6"]["name"~"${name}"](area.wi);
map_to_area->.c;
(
  nwr["shop"~"^(fishing|bait|hunting|weapons|outdoor|boat|taxidermy)$"]["name"](area.c);
  nwr["shop"="sports"]["sport"~"fishing|hunting|archery|shooting|camping"]["name"](area.c);
  nwr["craft"="taxidermist"]["name"](area.c);
  nwr["leisure"="marina"]["name"](area.c);
  nwr["amenity"="boat_rental"]["name"](area.c);
  nwr["tourism"~"^(camp_site|caravan_site)$"]["name"]["access"!="private"](area.c);
);
out center tags 400;`;
}

export function toListing(el, county) {
  const t = el.tags || {};
  const category = categoryFor(t);
  if (!category || !t.name) return null;
  if (t['disused:shop'] || t['abandoned:shop'] || /closed/i.test(t.opening_hours || '')) return null;
  // Public parks run by the state go on the map layers, not the business directory.
  if (category === 'Camping & RV' && /department of natural resources|state park|national forest|county park/i.test((t.operator || '') + ' ' + t.name)) return null;
  const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
  const street = [t['addr:housenumber'], t['addr:street']].filter(Boolean).join(' ');
  const town = t['addr:city'] || null;
  const address = street && town ? `${street}, ${town}, WI${t['addr:postcode'] ? ' ' + t['addr:postcode'] : ''}` : null;
  const site = t.website || t['contact:website'] || '';
  return {
    id: `osm-${el.type}-${el.id}`,
    name: String(t.name).slice(0, 120), category, town, county, address,
    lat: typeof lat === 'number' ? lat : null, lon: typeof lon === 'number' ? lon : null,
    website: /^https?:\/\//i.test(site) ? site.slice(0, 300) : null,
    phone: (t.phone || t['contact:phone'] || '').slice(0, 40) || null,
    facebook: (t['contact:facebook'] || '').startsWith('https://') ? t['contact:facebook'].slice(0, 300) : null,
    description: `${category} in ${town || county + ' County'}, Wisconsin.`,
    source_ref: `${el.type}/${el.id}`,
  };
}

// ---------- map places (not businesses): campgrounds, boat launches, fishing spots, ranges, trailheads ----------
export function placesQuery(county) {
  const name = county === 'St. Croix' ? '^(St\\.|Saint) Croix County$' : '^' + county.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' County$';
  return `[out:json][timeout:60];
area["ISO3166-2"="US-WI"]->.wi;
rel["boundary"="administrative"]["admin_level"="6"]["name"~"${name}"](area.wi);
map_to_area->.c;
(
  nwr["tourism"="camp_site"]["name"]["access"!="private"](area.c);
  nwr["leisure"="slipway"](area.c);
  nwr["leisure"="fishing"](area.c);
  nwr["sport"~"shooting|archery"]["access"!="private"](area.c);
  nwr["highway"="trailhead"](area.c);
  nwr["tourism"="caravan_site"]["name"](area.c);
  nwr["canoe"="put_in"](area.c);
  nwr["natural"="water"]["water"~"^(lake|reservoir|river|oxbow)$"]["name"](area.c);
  nwr["natural"="beach"]["name"](area.c);
  nwr["leisure"="nature_reserve"]["name"](area.c);
  nwr["boundary"="protected_area"]["name"~"State Park|County Park|State Forest|State Trail|Wildlife Area|Fishery Area|National Forest|Recreation Area",i](area.c);
);
out center tags 1500;`;
}
export function layerFor(t) {
  const nm = t.name || '';
  if (t.natural === 'water') return 'fish';
  if (t.canoe === 'put_in') return 'boat';
  if (t.tourism === 'caravan_site') return 'camp';
  if (t.natural === 'beach') return 'park';
  if (t.leisure === 'nature_reserve' || t.boundary === 'protected_area') return /wildlife area|fishery area|public hunting|hunting ground/i.test(nm) ? 'hunt' : 'park';
  if (t.highway === 'trailhead') return t.snowmobile === 'yes' || /snowmobile/i.test(t.name || '') ? 'snow' : t.atv === 'yes' || /atv|utv/i.test(t.name || '') ? 'atv' : 'trail';
  if (t.leisure === 'slipway') return 'boat';
  if (t.leisure === 'fishing') return 'fish';
  if (/shooting|archery/.test(t.sport || '')) return 'range';
  if (t.tourism === 'camp_site') return /state park|state forest|department of natural resources|dnr/i.test((t.operator || '') + ' ' + (t.name || '')) ? 'park' : 'camp';
  return null;
}
const LAYER_WORD = { snow: 'Snowmobile trailhead', atv: 'ATV / UTV trailhead', trail: 'Trailhead', boat: 'Boat launch or paddling access', fish: 'Lake, river or fishing spot', range: 'Shooting / archery range', park: 'Park, forest, beach or natural area', camp: 'Campground or RV park', hunt: 'Wildlife or public hunting area' };
export function toPlace(el, county) {
  const t = el.tags || {};
  const layer = layerFor(t);
  const lat = el.lat ?? el.center?.lat, lon = el.lon ?? el.center?.lon;
  if (!layer || typeof lat !== 'number' || typeof lon !== 'number') return null;
  const name = t.name || (LAYER_WORD[layer] + (t['addr:city'] ? ' – ' + t['addr:city'] : ''));
  const site = t.website || t['contact:website'] || '';
  return { id: `osmp-${el.type}-${el.id}`, name: String(name).slice(0, 120), layer, county,
    lat, lon, website: /^https?:\/\//i.test(site) ? site.slice(0, 300) : null,
    description: `${LAYER_WORD[layer]} in ${county} County. From OpenStreetMap; check official rules before you go.` };
}

export async function runPlacesImport(db, county, fetcher = fetch) {
  const data = await askOverpass(placesQuery(county), fetcher, db);
  const items = (data.elements || []).map((e) => toPlace(e, county)).filter(Boolean);
  const n = nowIso(), stmts = [];
  for (const x of items) {
    stmts.push(db.prepare(`INSERT INTO places (id,name,layer,county,lat,lon,description,website,source,status,last_checked,created_at,updated_at)
        VALUES (?,?,?,?,?,?,?,?,'osm','published',?,?,?)
        ON CONFLICT(id) DO UPDATE SET name=CASE WHEN owner_locked=1 THEN name ELSE excluded.name END, layer=CASE WHEN owner_locked=1 THEN layer ELSE excluded.layer END,
          lat=excluded.lat, lon=excluded.lon, website=COALESCE(excluded.website,website), last_checked=excluded.last_checked`)
      .bind(x.id, x.name, x.layer, x.county, x.lat, x.lon, x.description, x.website, n, n, n));
  }
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  return items.length;
}

// Per-county retry memory (Dec 3): a county that fails is tried again on the next run (after the backoff wait). After 3 failures
// in a row it is paused (4 hours, then longer, up to 2 days) while the importer moves on to the next county. Settings key: import_county_state.
async function countyState(db) { try { const r = await db.prepare(`SELECT v FROM settings WHERE k='import_county_state'`).first(); return JSON.parse(r && r.v || '{}') || {}; } catch { return {}; } }
export async function nextCounty(db) {
  const row = await db.prepare(`SELECT v FROM settings WHERE k='import_next_county'`).first();
  const start = row ? Number(row.v) % COUNTIES.length : 0, cs = await countyState(db), now = Date.now();
  for (let k = 0; k < COUNTIES.length; k++) {
    const i = (start + k) % COUNTIES.length, st = cs[COUNTIES[i]];
    if (!st || !st.retry_at || Date.parse(st.retry_at) <= now) return { index: i, county: COUNTIES[i] };
  }
  return { index: start, county: COUNTIES[start] };
}
// One county at a time: a lock in the settings table stops a second (manual or scheduled) run from overlapping.
export async function importLock(db, take) {
  const n = new Date(), until = new Date(n.getTime() + 10 * 60e3).toISOString();
  if (!take) { await db.prepare(`DELETE FROM settings WHERE k='import_lock'`).run(); return true; }
  await db.prepare(`INSERT OR IGNORE INTO settings (k,v) VALUES ('import_lock','')`).run();
  const r = await db.prepare(`UPDATE settings SET v=? WHERE k='import_lock' AND (v='' OR v<?)`).bind(until, n.toISOString()).run();
  return !!(r.meta && r.meta.changes);
}

export async function runCountyImport(db, { county, index } = {}, fetcher = fetch) {
  if (!(await importLock(db, true))) return { busy: true, error: 'A county check is already running. Try again in a few minutes.' };
  try { return await runCountyImportLocked(db, { county, index }, fetcher); }
  finally { await importLock(db, false); }
}
async function runCountyImportLocked(db, { county, index } = {}, fetcher = fetch) {
  if (!county) ({ county, index } = await nextCounty(db));
  const started = nowIso();
  const run = await db.prepare(`INSERT INTO import_runs (source,scope,started) VALUES ('openstreetmap',?,?) RETURNING id`).bind(county, started).first();
  let added = 0, updated = 0, dupCount = 0, error = null, endpoint = null, bizFailed = false;
  try {
    const data = await askOverpass(countyQuery(county), fetcher, db);
    endpoint = data._endpoint || null;
    const items = (data.elements || []).map((e) => toListing(e, county)).filter(Boolean);
    const seen = new Set(items.map((x) => x.id));
    const n = nowIso();
    const existing = new Map();
    if (items.length) {
      const ids = items.map((x) => x.id);
      for (let i = 0; i < ids.length; i += 90) {
        const chunk = ids.slice(i, i + 90);
        const { results } = await db.prepare(`SELECT id, owner_locked, status, claimed FROM listings WHERE id IN (${chunk.map(() => '?').join(',')})`).bind(...chunk).all();
        // Merged, claimed or owner-edited records are never overwritten (v27.1: merged ones are also never recreated).
        for (const r of results) existing.set(r.id, r.owner_locked || r.claimed || r.status === 'merged' ? 1 : 0);
      }
    }
    const stmts = [];
    // v26: new imported cards wait in Admin > Approvals unless Melissa turned on automatic approval for imports.
    const auto = await db.prepare(`SELECT (SELECT v FROM settings WHERE k='auto_master') AS m, (SELECT v FROM settings WHERE k='auto_imports') AS i`).first();
    const newStatus = auto && auto.m === '1' && auto.i === '1' ? 'published' : 'hidden', newReview = newStatus === 'published' ? null : 'import';
    for (const x of items) {
      if (existing.has(x.id)) {
        if (existing.get(x.id)) {
          stmts.push(db.prepare(`UPDATE listings SET last_checked=?, missing_runs=0 WHERE id=?`).bind(n, x.id));
        } else {
          stmts.push(db.prepare(`UPDATE listings SET name=?,category=?,town=?,county=?,address=?,lat=?,lon=?,website=?,phone=?,facebook=COALESCE(?,facebook),
              last_checked=?,missing_runs=0,updated_at=? WHERE id=?`)
            .bind(x.name, x.category, x.town, x.county, x.address, x.lat, x.lon, x.website, x.phone, x.facebook, n, n, x.id));
        }
        updated++;
      } else {
        // v27.1 (20.B): never name alone. A likely match (same name + phone/website/address/close pin) waits for review instead of going live.
        const dupes = await findDuplicates(db, x).catch(() => []);
        const st2 = dupes.length ? 'hidden' : newStatus, rv2 = dupes.length ? 'duplicate' : newReview;
        stmts.push(db.prepare(`INSERT INTO listings (id,name,category,town,county,address,lat,lon,website,phone,facebook,description,source,source_ref,license,
            status,review,claimed,plan,last_checked,created_at,updated_at,private_notes) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'osm',?,?,?,?,0,'free',?,?,?,?)`)
          .bind(x.id, x.name, x.category, x.town, x.county, x.address, x.lat, x.lon, x.website, x.phone, x.facebook, x.description,
                x.source_ref, LICENSE, st2, rv2, n, n, n, dupes.length ? 'Possible duplicate of ' + dupes.map((d) => d.name + ' (' + d.id + ', ' + d.why + ')').join('; ') : null));
        if (dupes.length) dupCount++; else added++;
      }
    }
    // Businesses that disappear from OpenStreetMap 3 checks in a row get hidden (never deleted) so Melissa can look.
    const { results: prev } = await db.prepare(`SELECT id FROM listings WHERE source='osm' AND county=? AND status='published' AND owner_locked=0`).bind(county).all();
    for (const r of prev) {
      if (!seen.has(r.id)) {
        stmts.push(db.prepare(`UPDATE listings SET missing_runs=missing_runs+1,
           status=CASE WHEN missing_runs+1>=3 THEN 'hidden' ELSE status END,
           private_notes=CASE WHEN missing_runs+1>=3 THEN COALESCE(private_notes,'')||' [Hidden automatically: not found in OpenStreetMap 3 checks in a row]' ELSE private_notes END
           WHERE id=?`).bind(r.id));
      }
    }
    for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  } catch (e) {
    error = String(e.message || e).slice(0, 300); bizFailed = true;
  }
  let places = 0, placesError = null;
  try { places = await runPlacesImport(db, county, fetcher); }
  catch (e) { placesError = String(e.message || e).slice(0, 200); }
  if (placesError && placesError !== error) error = (error ? error + ' · ' : '') + 'Map places: ' + placesError;
  // Plain statuses (Dec 3): Failed / Partly done / No results / Done. A failed check is never shown as a finished county.
  const bothFailed = bizFailed && !!placesError, status = bothFailed ? 'failed' : (bizFailed || placesError) ? 'partial' : (added + updated + places === 0 ? 'zero' : 'completed');
  const cs = await countyState(db), st = cs[county] || { fails: 0 };
  let moveOn = true, note = null;
  if (status === 'failed') {
    st.fails = (st.fails || 0) + 1; st.last_error = (error || '').slice(0, 200);
    st.retry_at = st.fails >= 3 ? new Date(Date.now() + Math.min(48, 2 ** (st.fails - 1)) * 3600e3).toISOString() : null;
    if (st.fails >= 3) { note = 'paused after ' + st.fails + ' failures; retry ' + st.retry_at.slice(0, 16).replace('T', ' ') + ' UTC'; moveOn = true; }
    else moveOn = false;
  } else { st.fails = 0; st.retry_at = null; st.last_error = null; st.last_ok = nowIso(); }
  cs[county] = st;
  const stmts = [db.prepare(`UPDATE import_runs SET finished=?, added=?, updated=?, error=?, status=?, places=?, endpoint=? WHERE id=?`).bind(nowIso(), added, updated, error ? error + (note ? ' · ' + note : '') : null, status, places, endpoint, run.id),
    db.prepare(`INSERT OR REPLACE INTO settings (k,v) VALUES ('import_county_state',?)`).bind(JSON.stringify(cs)),
    // The next scheduled try waits longer after each failed run in a row (1 hour, 2, 4 … up to 12), so busy servers get a rest.
    db.prepare(`INSERT OR REPLACE INTO settings (k,v) VALUES ('import_next_try',?)`).bind(status === 'failed' ? new Date(Date.now() + Math.min(12, 2 ** Math.min(st.fails, 4) / 2) * 3600e3).toISOString() : '')];
  if (moveOn) stmts.push(db.prepare(`INSERT OR REPLACE INTO settings (k,v) VALUES ('import_next_county',?)`).bind(String((index + 1) % COUNTIES.length)));
  await db.batch(stmts);
  return { county, added, updated, duplicates: dupCount, places, error, status, paused: !!note };

}
