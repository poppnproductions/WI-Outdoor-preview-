// Branded printable / fillable PDFs (trip planner, packing list, journal, one map page).
// Every PDF has: a cover page, a faint logo watermark, an export ID, page numbers, and a color or black-and-white option.
// Built in the browser with pdf-lib (no data leaves the device).
let libP = null;
function lib() {
  if (window.PDFLib) return Promise.resolve(window.PDFLib);
  if (!libP) libP = new Promise((res, rej) => { const s = document.createElement('script'); s.src = '/vendor/pdf-lib.min.js'; s.onload = () => res(window.PDFLib); s.onerror = rej; document.head.appendChild(s); });
  return libP;
}
const exportId = () => 'WO-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + Math.random().toString(36).slice(2, 7).toUpperCase();
// WinAnsi fonts cannot draw emoji or some symbols; keep text printable.
const safe = (t) => String(t == null ? '' : t).replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...').replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');

export async function makePdf({ title, subtitle = '', sections = [], color = true, fields = false, mapStops = null, filename = 'wisconsin-outdoors.pdf' }) {
  const { PDFDocument, StandardFonts, rgb, degrees } = await lib();
  const doc = await PDFDocument.create();
  const id = exportId();
  doc.setTitle(safe(title)); doc.setAuthor('Wisconsin Outdoors'); doc.setSubject(safe(subtitle)); doc.setKeywords(['Wisconsin Outdoors', id]); doc.setCreator('wisconsin-outdoors.com');
  const font = await doc.embedFont(StandardFonts.Helvetica), bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const green = color ? rgb(0.12, 0.29, 0.21) : rgb(0.15, 0.15, 0.15), orange = color ? rgb(0.9, 0.39, 0.11) : rgb(0.3, 0.3, 0.3), ink = rgb(0.1, 0.1, 0.1), mute = rgb(0.4, 0.4, 0.4);
  let logo = null;
  try { const b = await (await fetch('/img/logo.png')).arrayBuffer(); logo = await doc.embedPng(b); } catch {}
  const W = 612, H = 792, M = 54;
  const form = fields ? doc.getForm() : null;
  let fieldN = 0;
  const pages = [];
  const newPage = () => { const p = doc.addPage([W, H]); pages.push(p); if (logo) { const d = logo.scale(Math.min(360 / logo.width, 360 / logo.height)); p.drawImage(logo, { x: (W - d.width) / 2, y: (H - d.height) / 2, width: d.width, height: d.height, opacity: 0.06 }); } return p; };
  // Cover
  const cover = newPage();
  cover.drawRectangle({ x: 0, y: H - 250, width: W, height: 250, color: green });
  // Owner-approved Wisconsin Outdoors photo across the top of the cover (skipped in black-and-white to save ink).
  if (color) { try { const ph = await doc.embedJpg(await (await fetch('/img/hero-backyard.jpg')).arrayBuffer()); const sc = Math.max(W / ph.width, 250 / ph.height); cover.drawImage(ph, { x: (W - ph.width * sc) / 2, y: H - 250 + (250 - ph.height * sc) / 2, width: ph.width * sc, height: ph.height * sc }); cover.drawRectangle({ x: 0, y: H - 250, width: W, height: 250, color: rgb(0.05, 0.12, 0.08), opacity: 0.45 }); } catch {} }
  if (logo) { const d = logo.scale(Math.min(150 / logo.width, 95 / logo.height)); cover.drawImage(logo, { x: M, y: H - 60 - d.height, width: d.width, height: d.height }); }
  cover.drawText('FISH. HUNT. PLAY.', { x: M, y: H - 200, size: 30, font: bold, color: color ? rgb(1, 0.42, 0.07) : rgb(1, 1, 1) });
  cover.drawText('Wisconsin Outdoors', { x: M, y: H - 228, size: 14, font, color: rgb(1, 1, 1) });
  let y = H - 320;
  for (const line of wrap(safe(title), bold, 26, W - 2 * M)) { cover.drawText(line, { x: M, y, size: 26, font: bold, color: ink }); y -= 32; }
  for (const line of wrap(safe(subtitle), font, 13, W - 2 * M)) { cover.drawText(line, { x: M, y, size: 13, font, color: mute }); y -= 18; }
  y -= 20;
  cover.drawText('Made ' + new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) + ' at wisconsin-outdoors.com', { x: M, y, size: 11, font, color: mute });
  cover.drawText('Always check official Wisconsin DNR rules, closures and conditions before you go.', { x: M, y: 90, size: 10, font, color: mute });
  cover.drawText('wisconsin-outdoors.com  ·  Reference ' + id, { x: M, y: 74, size: 10, font: bold, color: green });
  cover.drawText('Cover photo: Wisconsin Outdoors. Layout and wording (c) Wisconsin Outdoors. Map data credits are on the map page.', { x: M, y: 60, size: 8, font, color: mute });
  // Body
  let page = newPage(); y = H - M;
  const need = (h) => { if (y - h < M + 30) { page = newPage(); y = H - M; } };
  for (const s of sections) {
    if (s.heading) { need(40); page.drawText(safe(s.heading), { x: M, y: y - 18, size: 17, font: bold, color: green }); page.drawLine({ start: { x: M, y: y - 24 }, end: { x: W - M, y: y - 24 }, thickness: 1.5, color: orange }); y -= 38; }
    for (const it of s.items || []) {
      if (it.check != null) {
        need(22);
        if (form) { const cb = form.createCheckBox('c' + (fieldN++)); cb.addToPage(page, { x: M, y: y - 13, width: 12, height: 12, borderColor: ink }); if (it.check) cb.check(); }
        else page.drawRectangle({ x: M, y: y - 13, width: 12, height: 12, borderColor: ink, borderWidth: 1 });
        page.drawText(safe(it.text), { x: M + 20, y: y - 11, size: 11.5, font, color: ink }); y -= 20; continue;
      }
      if (it.image) {
        try { const im = await doc.embedJpg(await (await fetch(it.image)).arrayBuffer()); const d = im.scale(Math.min(220 / im.width, 160 / im.height, 1)); need(d.height + 10); page.drawImage(im, { x: M, y: y - d.height, width: d.width, height: d.height }); y -= d.height + 8; } catch {}
        continue;
      }
      if (it.field) {
        need(48); page.drawText(safe(it.field), { x: M, y: y - 11, size: 10.5, font: bold, color: mute });
        if (form) { const tf = form.createTextField('t' + (fieldN++)); if (it.value) tf.setText(safe(it.value)); if (it.lines > 1) tf.enableMultiline(); tf.addToPage(page, { x: M, y: y - 16 - 18 * (it.lines || 1), width: W - 2 * M, height: 18 * (it.lines || 1), borderColor: mute, borderWidth: 0.5 }); }
        else { page.drawText(safe(it.value || ''), { x: M + 2, y: y - 30, size: 11, font, color: ink }); for (let k = 0; k < (it.lines || 1); k++) page.drawLine({ start: { x: M, y: y - 34 - 18 * k }, end: { x: W - M, y: y - 34 - 18 * k }, thickness: 0.5, color: mute }); }
        y -= 24 + 18 * (it.lines || 1); continue;
      }
      const size = it.size || 11.5, f = it.bold ? bold : font;
      for (const line of wrap(safe(it.text), f, size, W - 2 * M - (it.indent || 0))) { need(size + 6); page.drawText(line, { x: M + (it.indent || 0), y: y - size, size, font: f, color: it.mute ? mute : ink }); y -= size + 5; }
      y -= it.gap == null ? 4 : it.gap;
    }
    y -= 10;
  }
  if (mapStops && mapStops.length) {
    let roadImg = null;
    const pts = mapStops.filter((x) => x.lat != null && x.lon != null);
    if (pts.length) { try { const jpg = await roadMap(pts, 1008, 860); if (jpg) roadImg = await doc.embedJpg(jpg); } catch {} }
    drawMapPage(newPage(), mapStops, { bold, font, green, orange, ink, mute, rgb, W, H, M, roadImg });
  }
  // Footer on every page: export ID and page numbers.
  pages.forEach((p, i) => { p.drawText(`Wisconsin Outdoors · ${id} · Page ${i + 1} of ${pages.length}`, { x: M, y: 30, size: 8.5, font, color: mute }); });
  const bytes = await doc.save();
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = filename; a.rel = 'noopener'; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return { id, pages: pages.length };
}
// One map page: numbered stops drawn to scale on a simple lat/long grid (route order), with a legend.
function drawMapPage(p, stops, k) {
  const { bold, font, green, orange, ink, mute, rgb, W, H, M, roadImg } = k;
  p.drawText('Trip map', { x: M, y: H - M - 18, size: 18, font: bold, color: green });
  const pts = stops.filter((s) => s.lat != null && s.lon != null);
  const box = { x: M, y: 250, w: W - 2 * M, h: H - M - 60 - 250 };
  if (roadImg) {
    // Real road map (OpenStreetMap) with the numbered stops and route order drawn on it.
    p.drawImage(roadImg, { x: box.x, y: box.y, width: box.w, height: box.h });
    p.drawRectangle({ x: box.x, y: box.y, width: box.w, height: box.h, borderColor: mute, borderWidth: 1 });
    const nx = box.x + box.w - 30, ny = box.y + box.h - 44;
    p.drawRectangle({ x: nx - 14, y: ny - 18, width: 28, height: 50, color: rgb(1, 1, 1), opacity: 0.85 });
    p.drawLine({ start: { x: nx, y: ny }, end: { x: nx, y: ny + 26 }, thickness: 2, color: ink }); p.drawLine({ start: { x: nx - 6, y: ny + 18 }, end: { x: nx, y: ny + 26 }, thickness: 2, color: ink }); p.drawLine({ start: { x: nx + 6, y: ny + 18 }, end: { x: nx, y: ny + 26 }, thickness: 2, color: ink });
    p.drawText('N', { x: nx - 4, y: ny - 12, size: 10, font: bold, color: ink });
    p.drawText('Map data (c) OpenStreetMap contributors, openstreetmap.org/copyright', { x: box.x, y: box.y - 12, size: 8, font, color: mute });
  } else p.drawRectangle({ x: box.x, y: box.y, width: box.w, height: box.h, borderColor: mute, borderWidth: 1 });
  if (pts.length && !roadImg) {
    let minLa = Math.min(...pts.map((s) => s.lat)), maxLa = Math.max(...pts.map((s) => s.lat)), minLo = Math.min(...pts.map((s) => s.lon)), maxLo = Math.max(...pts.map((s) => s.lon));
    const padLa = Math.max(0.05, (maxLa - minLa) * 0.15), padLo = Math.max(0.05, (maxLo - minLo) * 0.15); minLa -= padLa; maxLa += padLa; minLo -= padLo; maxLo += padLo;
    const sx = box.w / (maxLo - minLo), sy = box.h / (maxLa - minLa), s = Math.min(sx, sy * 1.35);
    const X = (lo) => box.x + box.w / 2 + (lo - (minLo + maxLo) / 2) * s, Y = (la) => box.y + box.h / 2 + (la - (minLa + maxLa) / 2) * s / 1.35;
    for (let i = 1; i < pts.length; i++) p.drawLine({ start: { x: X(pts[i - 1].lon), y: Y(pts[i - 1].lat) }, end: { x: X(pts[i].lon), y: Y(pts[i].lat) }, thickness: 2, color: orange, dashArray: [6, 4] });
    pts.forEach((s2, i) => { p.drawCircle({ x: X(s2.lon), y: Y(s2.lat), size: 11, color: green }); const t = String(i + 1); p.drawText(t, { x: X(s2.lon) - bold.widthOfTextAtSize(t, 11) / 2, y: Y(s2.lat) - 4, size: 11, font: bold, color: rgb(1, 1, 1) }); });
    // North arrow, approximate scale bar and legend.
    const nx = box.x + box.w - 30, ny = box.y + box.h - 44;
    p.drawLine({ start: { x: nx, y: ny }, end: { x: nx, y: ny + 26 }, thickness: 2, color: ink }); p.drawLine({ start: { x: nx - 6, y: ny + 18 }, end: { x: nx, y: ny + 26 }, thickness: 2, color: ink }); p.drawLine({ start: { x: nx + 6, y: ny + 18 }, end: { x: nx, y: ny + 26 }, thickness: 2, color: ink });
    p.drawText('N', { x: nx - 4, y: ny - 12, size: 10, font: bold, color: ink });
    const milesPerPt = 69 / (s / 1.35), nice = [1, 2, 5, 10, 20, 25, 50, 100].find((m) => m / milesPerPt > 60) || 100, len = nice / milesPerPt;
    p.drawLine({ start: { x: box.x + 14, y: box.y + 14 }, end: { x: box.x + 14 + len, y: box.y + 14 }, thickness: 3, color: ink });
    p.drawText(`${nice} miles (approx.)`, { x: box.x + 14, y: box.y + 20, size: 8.5, font, color: ink });
  } else p.drawText('Add places with a map location to draw the route.', { x: box.x + 16, y: box.y + box.h / 2, size: 12, font, color: mute });
  let y = 226;
  p.drawText('Legend: numbered circles = your stops in order; dashed line = order of travel (follow the roads). Stops "added by you" have no map point.', { x: M, y, size: 8.5, font, color: mute }); y -= 16;
  stops.slice(0, 11).forEach((s2, i) => { p.drawText(`${i + 1}. ${safe(s2.name).slice(0, 70)}${s2.type === 'manual' ? ' (added by you)' : s2.sub ? ' - ' + safe(s2.sub).slice(0, 45) : ''}`, { x: M, y, size: 10, font, color: ink }); y -= 14; });
  p.drawText('Not for navigation. Positions are approximate. Place data: Wisconsin Outdoors and public sources (incl. Wisconsin DNR, OpenStreetMap contributors).', { x: M, y: 60, size: 8, font, color: mute });
  p.drawText('Map drawn ' + new Date().toLocaleDateString('en-US') + '. Check official sources and conditions before you go.', { x: M, y: 48, size: 8, font, color: mute });
}
// Stitch OpenStreetMap tiles into one road-map picture (light, one-off use with attribution, per the OSM tile policy).
async function roadMap(pts, w, h) {
  const lat2y = (la, z) => { const r = la * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 256 * 2 ** z; };
  const lon2x = (lo, z) => (lo + 180) / 360 * 256 * 2 ** z;
  let z = 14;
  for (; z > 5; z--) { const xs = pts.map((p) => lon2x(p.lon, z)), ys = pts.map((p) => lat2y(p.lat, z)); if (Math.max(...xs) - Math.min(...xs) < w * 0.8 && Math.max(...ys) - Math.min(...ys) < h * 0.8) break; }
  if (pts.length === 1) z = Math.min(z, 12);
  const xs = pts.map((p) => lon2x(p.lon, z)), ys = pts.map((p) => lat2y(p.lat, z));
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2, left = cx - w / 2, top = cy - h / 2;
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.fillStyle = '#eef0ea'; g.fillRect(0, 0, w, h);
  const jobs = [], n = 2 ** z;
  for (let tx = Math.floor(left / 256); tx <= Math.floor((left + w) / 256); tx++) for (let ty = Math.floor(top / 256); ty <= Math.floor((top + h) / 256); ty++) {
    if (ty < 0 || ty >= n) continue;
    jobs.push(new Promise((res) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = () => { g.drawImage(im, tx * 256 - left, ty * 256 - top); res(true); }; im.onerror = () => res(false); im.src = `https://tile.openstreetmap.org/${z}/${((tx % n) + n) % n}/${ty}.png`; }));
  }
  if (jobs.length > 40) return null;
  const ok = (await Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(() => r(null), 12000))])) || [];
  if (!ok.filter(Boolean).length) return null;
  const P = pts.map((p) => [lon2x(p.lon, z) - left, lat2y(p.lat, z) - top]);
  g.lineWidth = 5; g.strokeStyle = '#e5631b'; g.setLineDash([14, 9]); g.beginPath(); P.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); g.setLineDash([]);
  P.forEach(([x, y], i) => { g.beginPath(); g.arc(x, y, 17, 0, 7); g.fillStyle = '#1f4a35'; g.fill(); g.lineWidth = 3; g.strokeStyle = '#fff'; g.stroke(); g.fillStyle = '#fff'; g.font = 'bold 18px Helvetica, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i + 1), x, y + 1); });
  g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(w - 250, h - 24, 250, 24); g.fillStyle = '#333'; g.font = '14px Helvetica, Arial, sans-serif'; g.textAlign = 'right'; g.textBaseline = 'middle'; g.fillText('© OpenStreetMap contributors', w - 8, h - 12);
  let blob; try { blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85)); } catch { return null; }
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}
function wrap(text, font, size, width) {
  const out = []; for (const para of String(text).split(/\n/)) { let line = ''; for (const w of para.split(/\s+/)) { const t = line ? line + ' ' + w : w; if (font.widthOfTextAtSize(t, size) > width && line) { out.push(line); line = w; } else line = t; } out.push(line); } return out;
}
