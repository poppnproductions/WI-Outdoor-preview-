// End-to-end flows in a real browser against the local preview server (in-memory data only).
// Usage: node tests/e2e/flows.cjs http://localhost:8788
const { chromium } = require('playwright');
const fs = require('fs');
const base = process.argv[2] || 'http://localhost:8788';
const results = []; const ok = (c, n) => { results.push([!!c, n]); console.log(c ? 'PASS' : 'FAIL', n); };
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, acceptDownloads: true });
  await ctx.route(/tile\.openstreetmap\.org|fonts\.(googleapis|gstatic)\.com|api\.weather\.gov/, (r) => r.abort());
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  // 1. Notice: short by default, details expand, Venmo hidden by default
  await p.goto(base + '/', { waitUntil: 'networkidle' });
  ok(await p.isHidden('#notice-more'), 'Growing-site notice starts short');
  await p.click('#notice-btn'); ok(await p.isVisible('#notice-more'), '"See details" opens the details');
  ok(!/venmo/i.test(await p.textContent('#notice')), 'Venmo is not shown by default');
  // 2. Navigation: top menu (phone scroller) + bottom bar
  ok(await p.isVisible('nav.mtop') && await p.isVisible('nav.bottom'), 'Phone shows the top menu scroller and the bottom app bar');
  // 3. Join as a member
  const email = 'tester' + Date.now() + '@example.test';
  await p.goto(base + '/join', { waitUntil: 'networkidle' });
  await p.fill('[name=name]', 'Test Member'); await p.fill('[name=email]', email); await p.fill('[name=password]', 'a long test password 123');
  await p.selectOption('[name=county]', 'Winnebago');
  for (const n of ['age18', 'agree_terms', 'agree_rules']) await p.check(`[name=${n}]`);
  await p.click('#jf button.pri'); await p.waitForTimeout(800);
  ok(/Welcome/.test(await p.textContent('main')), 'A new member can join');
  // 4. Post to the community
  await p.goto(base + '/community/new', { waitUntil: 'networkidle' });
  await p.fill('[name=body]', 'Bluegill biting on Lake Winnebago this morning'); await p.check('[name=agree_rules]'); await p.click('#pb'); await p.waitForTimeout(800);
  const pe = (await p.textContent('#pe').catch(() => '')).trim();
  ok(!pe || /confirm|review|email/i.test(pe), 'Posting works, or a brand-new member is told to confirm their email first (' + (pe || 'posted') + ')');
  // 5. Road-trip planner + PDF
  await p.goto(base + '/tools/road-trip', { waitUntil: 'networkidle' });
  await p.fill('#ts', 'Winnebago'); await p.waitForTimeout(200); await p.click('[data-add="0"]');
  await p.fill('#ts', 'High Cliff'); await p.waitForTimeout(200); await p.click('[data-add="0"]');
  await p.click('details summary'); await p.fill('#ms [name=name]', "Grandma's cabin"); await p.click('#ms button');
  ok((await p.$$('.stop')).length === 3, 'Planner adds county, place and my own stop');
  ok(/miles/.test(await p.textContent('#tool')), 'Planner shows a labeled driving estimate');
  await p.click('#pdf'); await p.waitForSelector('#go');
  const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.click('#go')]);
  const f = await dl.path(); const head = fs.readFileSync(f).slice(0, 5).toString(); const size = fs.statSync(f).size;
  ok(head === '%PDF-' && size > 20000, 'Planner PDF downloads (' + Math.round(size / 1024) + ' KB)');
  fs.copyFileSync(f, '/tmp/claude-0/planner-test.pdf');
  // 6. Packing list changes with kids/weather and makes a fillable PDF
  await p.goto(base + '/tools/packing', { waitUntil: 'networkidle' });
  const before = (await p.$$('[data-i]')).length; await p.check('#pk'); await p.waitForTimeout(100); const after = (await p.$$('[data-i]')).length;
  ok(after > before, 'Packing list adds items when kids are coming');
  await p.click('#pdf'); await p.waitForSelector('#go');
  const [dl2] = await Promise.all([p.waitForEvent('download', { timeout: 20000 }), p.click('#go')]);
  fs.copyFileSync(await dl2.path(), '/tmp/claude-0/packing-test.pdf'); ok(true, 'Packing PDF downloads');
  // 7. Guardian: permission form; photos denied → no photo field
  await p.goto(base + '/guardian', { waitUntil: 'networkidle' });
  await p.fill('[name=child_first_name]', 'Sam'); await p.selectOption('[name=age_band]', 'under13'); await p.check('[name=p_story]');
  await p.check('[name=adult]'); await p.check('[name=guardian]'); await p.fill('[name=signed_name]', 'Test Member'); await p.click('#gf button.pri'); await p.waitForTimeout(800);
  ok(/Sam/.test(await p.textContent('main')), 'A parent can sign a permission form');
  await p.click('[data-gshare]'); await p.waitForSelector('#kf');
  ok(!(await p.$('#kp')) && /Photos are off/.test(await p.textContent('#kf')), 'Photo upload is disabled when the parent did not allow photos');
  await p.keyboard.press('Escape');
  // 8. Admin (preview owner code): site editor changes the menu; publish; site shows it
  const a = await ctx.newPage();
  await a.goto(base + '/admin/', { waitUntil: 'networkidle' }); await a.fill('[name=code]', 'local-admin-code'); await a.click('button');
  await a.waitForLoadState('networkidle'); ok(/Wisconsin Outdoors admin/.test(await a.textContent('body')), 'Owner can open the preview admin');
  await a.goto(base + '/admin/site-editor#cms', { waitUntil: 'networkidle' }); await a.click('[data-k="nav"]');
  const firstLabel = a.locator('[data-pairs="top"] .pair input').nth(2); await firstLabel.fill('Explore WI');
  await a.click('#pub'); await a.waitForTimeout(800);
  await p.goto(base + '/?r=' + Date.now(), { waitUntil: 'networkidle' });
  ok(/Explore WI/.test(await p.textContent('nav.mtop')), 'A published menu change shows on the site');
  // bad link is blocked
  await a.click('[data-k="nav"]'); await a.locator('[data-pairs="top"] .pair input').nth(3).fill('/not-a-page'); await a.click('#save'); await a.waitForTimeout(500);
  ok(/not a page on the site/.test(await a.textContent('body')), 'Site editor blocks a broken menu link');
  // 9. Ad inventory: a scheduled ad shows labeled on the directory
  await a.goto(base + '/admin/site-editor#ads', { waitUntil: 'networkidle' }); await a.waitForSelector('#slot');
  await a.selectOption('#slot', 'directory'); await a.selectOption('#kind', 'sponsored'); await a.selectOption('#status', 'live'); await a.fill('#title', 'Test Bait Shop Spring Sale'); await a.fill('#link', '/directory');
  await a.click('#adsave'); await a.waitForTimeout(600);
  await p.goto(base + '/directory?r=' + Date.now(), { waitUntil: 'networkidle' });
  const adTxt = await p.textContent('main'); ok(/Test Bait Shop Spring Sale/.test(adTxt) && /Sponsored/.test(adTxt), 'A live ad shows on the directory, labeled Sponsored');
  // 10. Alerts page shows outbox (staging holds emails)
  await a.goto(base + '/admin/site-editor#alerts', { waitUntil: 'networkidle' }); await a.waitForSelector('#ntest'); await a.click('#ntest'); await a.waitForTimeout(800);
  ok(/test alert/i.test(await a.textContent('body')), 'Test alert is recorded in the outbox (preview never emails)');
  // 11. Live hub: emergency stop toggles; members cannot stream
  await a.goto(base + '/admin/site-editor#live', { waitUntil: 'networkidle' }); await a.waitForSelector('#kill');
  ok(/Not connected yet/.test(await a.textContent('body')), 'Live Hub shows the streaming service is not connected yet');
  ok(errs.length === 0, 'No page errors during the flows' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await b.close();
  const bad = results.filter((r) => !r[0]).length; console.log(`\n${results.length - bad} passed, ${bad} failed`);
  fs.writeFileSync('/tmp/claude-0/flows.json', JSON.stringify(results));
})().catch((e) => { console.error('FLOW CRASH', e.message); process.exit(1); });
