# Wisconsin Outdoors V28: release report for Melissa

December 14, 2026.

**Status: the V28 build is finished and tested locally. It is NOT on the preview address yet.**
- The push to the preview's GitHub repository was stopped by an automatic safety check.
- That repository is **public**, and the preview holds a copy of real member data.
- See "One decision needed" at the bottom.

**Production was not touched.** The only production checks were read-only record counts.

---

## 1. The complete V28 preview

**Address (after the push is allowed):** https://wi-outdoor-preview.poppnproductions.workers.dev

**Codes**
- The preview access code and the separate admin code are new, long codes. They are sent to Melissa privately, not in this document.
- Only their fingerprints (hashes) are stored, inside the preview database. Nothing about the codes is in the code or on GitHub.

**Admin inside the preview:** `/admin`. The new **Site editor** link is at the top of the admin.

**Local test copy:** the same code runs locally with `node tests/serve.mjs` for testing.

---

## 2. Production vs. preview record counts

Full table: docs/V28-RECONCILIATION.md.

**Every table matches**, including:
- accounts 6, staff 3, listings 26, places 190, events 37;
- posts 2, forum topics 29, submissions 7, photos 2, settings 21, audit log 25.

**One expected difference:** import_runs is 938 in production and 925 in the preview. The live importer logged 13 more runs after the copy. These are log lines only.

**Upgrade dry run: zero loss.**
- No row, table or column is removed. No existing value is overwritten.
- Passwords, profiles and privacy choices are unchanged.

---

## 3. Phone, tablet and desktop test results

| Test | Result |
|---|---|
| Server and rules tests (`tests/run.mjs`) | **574 passed, 0 failed**, including 60+ new V28 tests: plans and Shop limits, site editor versions and rollback, broken-link blocking, staff role limits, ad caps and expiry, guardian permissions, private originals, contest hashes, scoring estimate, badges, Live Hub checklist and emergency stop, alert matrix, preview gate |
| Every page on phone 390×844, tablet 820×1180 and desktop 1366×900 (`tests/e2e/smoke.cjs`) | **186 page views, 0 problems**: no script errors, no sideways scrolling, every page has a heading |
| Real-browser flows on a phone (`tests/e2e/flows.cjs`) | **20 passed, 0 failed**: notice short with "See details" and no Venmo; top menu and bottom bar; join; post (new member waits for review); planner with county, place and own stop plus a labeled drive estimate; planner PDF (cover photo, days, map page, packing, notes, fillable); packing list changes for kids plus PDF; parent permission form; photo upload blocked when not allowed; preview admin sign-in; menu change published to the site; broken link blocked; live ad labeled "Sponsored"; test alert held in the outbox; Live Hub shows "not connected yet" |
| Zero-loss upgrade dry run (`tests/migration-dryrun.mjs`) | **Zero loss** |
| Screenshots | Phone, tablet and desktop for Home, Maps, Directory, Critters page, Events, Planner, Pricing, Community, Kids and More. Saved to Drive with this report. |

**Still to do on the real preview address after the push**
- Your own phone and desktop test.
- The real-member login and reset test.
- The "after upgrade" count column.

---

## 4. What V28 includes

**Site and navigation**
- Every page has its own real address with its own title, description, share preview and Google details (businesses and events).
- Old addresses and old `#` links still work.
- Desktop top menu plus ribbon.
- Phone top scroller plus bottom app bar with a center Post button.
- Growing-site notice: one short line plus "See details". Venmo appears only inside the details, and only if you add it.
- Installable app: manifest, icons and an offline page.

**Home**
- Hero photo (yours, editable).
- "Fish. Hunt. Play." in blaze orange with a white outline (Alfa Slab One).
- Search, quick links and the value promise.
- Business of the Month and Week, Featured partner carousel (fair daily rotation), events, Explore tiles (no Critters photos), community preview, tools, games, Kids, supporters.
- You can reorder, rename or hide any section.

**Explore, maps, events, counties**
- 16 activity and region pages.
- All 72 counties.
- Map with layers, grouped pins, filter, "Near me" (or pick a county), and a synced list.
- Events calendar with filters, event pages, add-an-event form and calendar links.

**Directory and business pages**
- Free listing: icon, name, town, county, Directions, Claim. Nothing else, per the contract.
- Starter: details page.
- Growth: full micro-site with your style choices (wood backgrounds, fonts, colors), photos, video link, products, questions, hours and messaging.
- Add a business, and claim with a search for the exact business.

**Plans and pricing**
- The one locked plan table: Free; Starter $9 ($5 Founding); Growth $25 ($15 Founding); Out-of-State $18 and $50; Creator and Podcast at the same levels; Nonprofit.
- Yearly prices.
- Founding Partners board (50 spots).
- December testing-month wording.

**Shop**
- Wisconsin Outdoors merch: made to order, S/M/L, "white is cheapest". It is a request only: nothing is charged until you confirm in writing, and you can pause it when equipment is down.
- Business, creator and podcast product cards:
  - Growth: 5 included, plus up to 3 add-ons.
  - Starter: up to 2 add-ons.
  - Free: none.
- Every product is reviewed first.
- "Save to list", then buy from the seller. Wisconsin Outdoors never holds anyone's money.

**Free tools**
- Ask Wisconsin Outdoors: answers only from site data with source and time. It does not guess; it offers "send to a person".
- Near me.
- This weekend: filters plus calendar links.
- Road-trip planner: day, weekend, week, camping, statewide and season modes; counties, places, businesses, events and your own stops; days; drive estimate; save, share and reopen; branded fillable PDF with cover photo, watermark, reference number, page numbers and one map page; color or black-and-white.
- Conditions: weather.gov forecast and alerts with timestamps, plus sunrise and sunset.
- Packing list: changes with activity, season, weather, length, kids, accessibility and trip stops; fillable PDF.
- Daily journal: location-privacy choice, wildlife and catch fields, photo, PDF.
- Family finder.
- Accessible and veterans finder.
- DNR links.

**Community**
- Feed (latest, following, my county).
- Reactions: Like, Nice one, Love, Fire.
- Comments with replies, save, share, report.
- Posting with up to 4 photos.
- Profiles, follow, block.
- Private messages (adults only).
- Notifications and forums.

**Kids & Families**
- Games (no account needed).
- Parent-submitted achievements and first-catch certificate requests.
- **Parent permissions:** 11 separate choices, all OFF by default and enforced on the server. A signed record with a review date. Change or withdraw at any time; withdrawing hides everything at once.
- **Face-blur editor:** drag over faces, adjust the strength, preview, then confirm.
- The original photo stays private. Only the blurred copy can ever be public, and hidden photo data (including location) is removed.
- No child accounts, no child messages, no exact locations.

**Contests and BuckFever**
- The original photo is kept unchanged and private with its fingerprint.
- Entrants must declare their edits and confirm nothing was generated, removed or stretched.
- Duplicate photos are blocked.
- Integrity flags for the judge.
- Official scores require the certified measurer's name and system.
- Trophy-scoring learning page with an estimator labeled "Estimate only" and links to the official clubs.

**Badges**
- Proof is required, recorded privately.
- Level, issuer, end date and removal are tracked, and removal keeps the account.
- Public badge check by number.

**Live Hub**
- Schedule shows, replays, required safety checklist before going live, and an emergency stop.
- Members can't stream.
- The streaming service shows "not connected yet".

**Games**
- The approved Fish. Hunt. Play. games are on their own full-screen page.

**Admin**
- **Site editor:**
  - menu, ribbon and bottom bar;
  - notice;
  - homepage hero with photo, alt text, focus point, phone and desktop preview, and start/end dates;
  - homepage sections;
  - About, More and footer text;
  - extra pages.
- Each part has draft, preview, publish, version history and rollback.
- Broken or duplicate links, a missing Home link and missing alt text are blocked.
- **Photo library:** alt text, caption, credit, rights, focus point, archive. Nothing is deleted.
- **Ads:** every place on the site; dates; weight; fixed or rotating; view cap; plan and region; labeled; views and clicks counted; auto-expire; family-safe rule for Kids.
- **Review lists:** Shop and merch, kids permissions and submissions (with the private original viewer), contests and scoring, Live Hub, badges.
- **Email alerts:** each event set to "right away", "daily summary" or "off"; test button; outbox with "send again".
- **Moderation helper:** suggests only, never deletes; kill switch; try-it box.
- Staff limits: content helpers can save drafts but can't publish, change alerts, billing or security.

**Policies**
- Your production policy wording is unchanged: Terms, Privacy, Guidelines, Listing Rules, Events, Refunds, Ads, Copyright.

---

## 5. Blocked activations (each is one owner step; the feature is built and waiting)

1. **Owner email alerts.** In Cloudflare, verify wisconsinoutdoors88@gmail.com as an Email Service destination. Then the production config gets the alert binding. Until then, alerts are listed in the admin.
2. **Password-reset emails to members.** These need Cloudflare Email Service sending on the domain, or a Resend key that you type into Cloudflare yourself.
3. **Video uploads and private file storage (R2).** Turn on R2 in Cloudflare. Until then, videos are YouTube, Vimeo or Facebook links, and private originals stay in the database.
4. **"Are you human" check (Turnstile).** Add the Turnstile keys in Cloudflare. The code is ready.
5. **Google Search Console.** Add the DNS verification record.
6. **Live streaming service.** Pick YouTube Live or Cloudflare Stream and add its private key. Until then, shows can be scheduled and replays linked.
7. **Optional writing helper (AI).** Off unless you connect one. Everything works without it.
8. **Printable county road maps with full roads.** These need a map-rendering service whose terms allow printing. The free planner's map page uses your stops on a scaled grid with north arrow, scale and credits.
9. **Paid planners, map packs and digital downloads.** Purchase buttons stay off until payment and delivery are tested, per the contract.

---

## 6. Changed files and database changes

**Files**
- **New:** `site/src/pages.js`, `site/src/v28.js`, `site/src/adminmount.js`, `admin/src/v28admin.html`, `site/public/app/*`, `site/public/games/play.html`, `site/public/sw.js`, `site/public/manifest.webmanifest`, `site/public/img/*`, `site/public/vendor/*`, `tests/e2e/*`, `tests/migration-dryrun.mjs`, docs.
- **Changed:**
  - `shared/core.js`: plan table, schema 15, alert link, preview outbox, digest.
  - `shared/v271.js`: plan wording and search links.
  - `site/src/worker.js`: pages, V28 routes, private photos, moderation helper.
  - `site/src/seo.js`: sitemap.
  - `site/src/staging.js`: the gate fails closed, and codes are stored only as hashes.
  - `admin/src/worker.js`: V28 admin routes.
  - `admin/src/admin.html`: link to the Site editor.
  - `wrangler.jsonc`: no codes.
  - `tests/*`.
- **Archived, not deleted:** the old V27 one-page file is now `docs/archive/v27-preview-index.html`.

**Database:** schema 10 → 15, add-only.
- **39 new tables:** cms, cms_versions, ad_placements, ad_stats, products, merch_requests, live_channels, live_streams, guardian_consents, kid_submissions, contests, contest_entries, media_library, agent_actions and the V26–V27.1 tables production doesn't have yet.
- **New empty columns** on media (private, sha256) and badges (issuer, level, evidence, revocation).
- Nothing is dropped or renamed.

---

## 7. Backup and rollback

See docs/V28-ROLLBACK.md.

**Before release**
- Save the D1 Time Travel bookmark (kept 7 days) and a full export to Drive.
- Note the current Worker version.

**If needed**
- Roll back the code from the Cloudflare Deployments page. The old site works with the upgraded database.
- Restore the database only if data were wrong. The restore prints an undo bookmark.

---

## One decision needed

The preview repository `poppnproductions/WI-Outdoor-preview-` is **public**. The safety check stopped the code push as a possible leak of sensitive information.

Recommended:
1. On GitHub, make that repository **private**: Settings → General → Danger Zone → Change visibility → Private.
2. Then tell Claude: "push V28 to the preview repo".
3. Claude will push, confirm the preview built, run the upgrade on the copied data, fill in the "after upgrade" counts, and send you the codes.

Production stays untouched until you test the preview and say "deploy V28 to production".
