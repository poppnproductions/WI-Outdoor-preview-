// Browser smoke test: every main page on phone, tablet and desktop. Reports console errors, failed requests,
// sideways scrolling and missing headings, and saves screenshots. Usage: node tests/e2e/smoke.cjs http://localhost:8788 outdir
const { chromium } = require('playwright');
const base = process.argv[2] || 'http://localhost:8788', out = process.argv[3] || '/tmp/wo-shots';
require('fs').mkdirSync(out, { recursive: true });
const ROUTES = ['/', '/search?q=bait', '/explore', '/explore/fishing', '/maps', '/events', '/county/winnebago-county', '/tools', '/tools/ask', '/tools/near-me', '/tools/this-weekend', '/tools/road-trip', '/tools/conditions', '/tools/packing', '/tools/journal', '/tools/family', '/tools/accessible', '/dnr-licensing',
  '/directory', '/business/critters-wolf-river-sports', '/business/716-reaper-lures', '/add-business', '/claim', '/pricing', '/founding-partners', '/supporters', '/business-of-the-month', '/business-of-the-week', '/advertise', '/sponsors', '/shop', '/shop/list', '/creators', '/samples', '/designer', '/poppn-productions', '/facebook-post',
  '/community', '/community/new', '/forums', '/forums/fishing', '/kids', '/veterans', '/volunteer', '/buckfever', '/scoring', '/live', '/badges', '/games', '/login', '/join', '/join?type=business&plan=growth', '/forgot', '/guardian', '/more', '/about', '/feedback', '/legal', '/legal/terms', '/legal/privacy', '/offline', '/nope-404'];
const VIEWS = [['phone', { width: 390, height: 844, isMobile: true, hasTouch: true }], ['tablet', { width: 820, height: 1180, isMobile: true, hasTouch: true }], ['desktop', { width: 1366, height: 900 }]];
(async () => {
  const b = await chromium.launch();
  const report = [];
  for (const [vn, vp] of VIEWS) {
    const ctx = await b.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, deviceScaleFactor: 1 });
    await ctx.route(/tile\.openstreetmap\.org|fonts\.(googleapis|gstatic)\.com|api\.weather\.gov/, (r) => r.abort());
    const page = await ctx.newPage();
    let errs = [];
    page.on('console', (m) => { if (m.type() === 'error' && !/ERR_FAILED|net::|Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200)); });
    page.on('pageerror', (e) => errs.push('pageerror: ' + String(e.message).slice(0, 200)));
    page.on('response', (r) => { const u = r.url(); if (r.status() >= 500 && u.startsWith(base)) errs.push('HTTP ' + r.status() + ' ' + u.replace(base, '')); });
    for (const p of ROUTES) {
      errs = [];
      try { await page.goto(base + p, { waitUntil: 'networkidle', timeout: 20000 }); } catch (e) { errs.push('goto: ' + e.message.slice(0, 120)); }
      await page.waitForTimeout(300);
      const info = await page.evaluate(() => ({ h1: (document.querySelector('main h1, main .fhp, main .gtitle') || {}).textContent || '', over: document.documentElement.scrollWidth - window.innerWidth, wrong: /Something went wrong/.test(document.body.innerText), title: document.title }));
      if (info.over > 2) errs.push('sideways scroll ' + info.over + 'px');
      if (!info.h1.trim()) errs.push('no h1');
      if (info.wrong) errs.push('page shows "Something went wrong"');
      if (['/', '/maps', '/directory', '/business/critters-wolf-river-sports', '/tools/road-trip', '/pricing', '/community', '/kids', '/events', '/more'].includes(p)) await page.screenshot({ path: `${out}/${vn}${p.replace(/[/?=&]/g, '_') || '_home'}.png`, fullPage: false });
      report.push({ view: vn, path: p, title: info.title, errors: errs.slice() });
    }
    await ctx.close();
  }
  await b.close();
  const bad = report.filter((r) => r.errors.length);
  require('fs').writeFileSync(out + '/report.json', JSON.stringify(report, null, 1));
  console.log(`${report.length} page views, ${bad.length} with problems`);
  for (const r of bad) console.log(r.view, r.path, '→', r.errors.join(' | '));
})();
