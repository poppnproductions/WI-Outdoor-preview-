# Wisconsin Outdoors V28: Implementation Map, Test Plan and Data-Preservation Map

- **Written by:** Claude, Dec 13, 2026, 8:40 pm CT
- **Based on:** a full reread of "READ FIRST – Wisconsin Outdoors V28 One-Build Specification & Acceptance Contract", last edited Dec 14, 02:18 UTC. That version has no two-track plan and contains the final instruction.
- **Single build:** this is the only V28 build. There is no interim patch, no Track A/B, and no V28.1 or V29.

## 0. Ground truth checked before building (read-only)

**Production:**
- Worker `wisconsin-outdoors-test` (serves wisconsin-outdoors.com), database `wisconsin-outdoors-test-db` (635cbbbd…), schema v10 (the live site is V25).
- Code: GitHub `poppnproductions/wisconsin-outdoors`.

**Production record counts (Dec 13, 2026, ~8:30 pm CT). The V28 preview and V28 production must contain at least these:**

| table | rows | | table | rows |
|---|---|---|---|---|
| accounts | 6 | | places | 190 |
| listings | 26 | | events | 37 |
| posts | 2 | | post_comments | 0 |
| post_likes | 0 | | forum_topics | 29 |
| forum_replies | 0 | | submissions | 7 |
| media | 2 (74 KB, 663 KB) | | staff | 3 |
| sponsors | 0 | | settings | 21 |
| audit_log | 25 | | giveaways | 1 |
| ledger | 1 | | wall | 2 |
| previews | 2 | | counters | 4 |
| meta | 2 | | import_runs | 925 |
| sessions | 2 | | ratelimit | 1 |
| everything else | 0 | | | |

**Staging:**
- Worker `wi-outdoor-preview`, built automatically from GitHub `poppnproductions/WI-Outdoor-preview-` (the top-level wrangler.jsonc).
- Database `wo-v27-preview-db` (815d660a…), currently empty.

**Base code:** the V27.1 server pieces that were finished and tested (514/514) but never deployed. These sit on top of the live code: shared/core.js, shared/v271.js, site/src/worker.js, social.js, seo.js, app271.js and admin/src/*.

## 1. Architecture

### One Worker serves the public site and the admin

- Admin lives at `/admin` inside the same Worker, with owner/staff roles in the app.
- In production, Cloudflare Access also stays in front of `/admin`. That is a second lock, not the only one.

### Public site

- Real routes, rendered on the server: every public URL returns HTML with its own title, description, canonical, Open Graph and JSON-LD, plus the page content. The app script (`/app/app.js`) then takes over for navigation.
- Old `#hash` links are redirected on the client to the real routes.
- `/sitemap.xml`, `/robots.txt` and a custom 404 page.

### PWA

- `/manifest.webmanifest`, `/sw.js` (shell cache, offline page, update prompt; it never caches `/api/me*`, messages or admin), plus icons.

### Data and migrations

- The database uses versioned, add-only migrations: SCHEMA_VERSION 15 = V28.
- The migration runs on first request, guarded by a lock.

### Media

- Photos stay in D1 chunks, as on the live site now (with size and type limits and EXIF stripped on the client).
- R2 adapter: code is ready, and it turns on automatically when an `R2` binding exists. Video is links only until R2 is enabled; the site says so honestly.

### Outside services (each with a working fallback)

- **Email:** Resend through the `RESEND_API_KEY` secret. Without it, every email goes to the outbox table, admin shows it, and nothing is lost.
- **AI:** provider interface (Workers AI binding `AI`, an outside key, or none). Every feature also works with plain logic when AI is off.
- **Weather:** National Weather Service API (free, official, no key).
- **Turnstile:** used when the `TURNSTILE_SECRET` and site key exist. Until then, rate limits and honeypots protect the forms.

### Staging protection

- The preview asks for a preview access code; only a hash of the code is in the repo. Melissa gets the code privately.
- `X-Robots-Tag: noindex` on every preview response.
- The preview never sends real email (outbox only) and never touches production.

## 2. Requirement → files → database → tests

Files: `shared/plans.js` (the ONE plan configuration), `shared/agent.js` + `agent-policy.json`, `shared/tools.js`, `shared/pdf.js` (on-site PDF builder), `site/src/worker.js` (routes/API), `site/src/pages.js` (server-rendered pages and SEO), `site/public/app/*` (front end), `site/public/games/*`, `admin` inside the Worker (`site/src/admin.js` + `site/public/admin/*`), `tests/*`.

| # | Contract item | Built as | DB (add-only) | Acceptance test |
|---|---|---|---|---|
| 0A | December testing notice | Banner from settings `notice_december`, editable in admin | settings | Visible on every page; edited in admin |
| 1 | Nav order, ribbon, grouped More, phone bottom bar, global search grouped by type, no dead links | app shell, `search` API | — | Link crawler finds 0 dead links; 390/820/1366 screenshots |
| 2 | Real URLs, metadata, schema, sitemap, robots, 404, hash redirects, Search Console checklist | pages.js, seo.js | listing_aliases | Every route deep-links; titles are unique; sitemap includes businesses, events, tools |
| 3 | Directory cards (all actions), Free compact panel (icon only), Starter page, Growth microsite, Add vs Claim, claim review, owner editing by plan, Google review buttons only when verified | directory, listing, claim, add, owner editor | listings.icon, google_place_url, claims table | Critters/716 open their microsites from the directory, map, search and saved items at 390 px; free shows no logo or links; claiming creates no duplicate |
| 4 | Community feed (posts, photos, links, video links, 4 reactions, comments + one reply level, edit/delete, follow, save, share URL, report, filters, profiles) | social API (extended), community view, `/post/:id` | post_reactions, follows, favorites, posts.topic, posts.demo | Two-account interaction test |
| 5 | Profiles, badges, adult messages (requests, block, report, rate limit, greeting/quick questions, turn requests off) | profile, messages | accounts.bio/interests/show_place/msg_off/adult_confirmed, conversations, messages, blocks | Messaging test; minors/requests-off refused |
| 6 | Ask Wisconsin Outdoors + 8 tools + Explore tiles + icon set | tools.js, tools views, Explore | trips (extended), checklists, journals | Every tool: results, empty, error and offline states; the AI never invents |
| 6 (planner add.) | Branded fillable PDFs (cover, watermark, export ID, multi-page, color/B&W), day/weekend/week/camping/statewide/season modes, 72 counties, one map page | pdf.js (AcroForm builder written for this site, no outside service), map page from OSM tiles drawn into the PDF | trips.kind, exports | PDF opens, is fillable and paginates; long/empty/special-character cases |
| 6B | Fish. Hunt. Play. games (approved version): saves progress for members, guest play, sound/reduced-motion controls | /games, games3d.js, `game_progress` API | game_progress | Phone and desktop playthrough |
| 7 | Maps: Leaflet adapter (Google-ready), clusters, layers, near me, synced list, pin cards, attribution; importer repair | maps view, import.js | places (kept), import_status | ≥ 190 places; layer filters; importer finishes or gives a retryable error |
| 8 | One calendar with layers, event pages, Save/Share/.ics/Google/Directions/Add to Trip, one Submit an Event flow, Business of the Month page + archive, Business of the Week | events, botm | events.layer/boosted, botm table | Calendar at 390 px; .ics opens |
| 9 | One plan configuration drives Pricing, Signup, owner dashboard, editor limits and admin | plans.js | settings `plan_overrides` | Automated check that every page matches plans.js |
| 10 | Video links only, honest message, upload kill switch, storage dashboard | media | media.kind | No upload button while R2 is off |
| 11 | Admin: Today, Inbox, accounts/claims/plans, listing + microsite editor, moderation, events/BotM/walls/sponsors/giveaways/ads, plans, page-content CMS with preview + rollback, media library, import health, email settings, SEO, health/backups; staff one-time codes and least privilege; full audit | admin.js + admin UI | content_versions, staff_codes | Staff cannot reach owner-only areas; every change writes an audit row |
| 11 | Real password reset | reset flow | reset_tokens (kept) | End-to-end through the outbox (preview) / email (production) |
| 12 | Notifications (8 kinds, daily digest), agent (checks, thresholds, abstain → immediate email + record, kill switch, undo), labeled test set | agent.js, outbox | agent_actions, review_queue | Labeled test set pass/fail table |
| 12A | Export (JSON per table + media metadata), provider interfaces, docs | `/admin/export` | — | Export opens |
| 12B | PWA | manifest, sw.js | — | Installable; offline page works |
| 13 | Advertise page, Sponsored labels, rotation, impressions/clicks, content-permission agreement, Sponsors (716), Veterans + nomination, media release | pages + forms | campaigns, sponsors, veterans_wall, releases | Request → admin flow |
| 13A | Kids & Families safeguards: parent-only, human review, member-only, no indexing, age band, EXIF strip, blur tool, no contact; volunteer screening tracking | kids, volunteer | wall (extended), volunteers | Kids entry never public by default |
| 14 | Security (Turnstile-ready, CSRF via same-site + origin check, secure cookies, PBKDF2, rate limits, authorization on every change), WCAG 2.2 AA | everywhere | — | Accessibility spot-check; secrets scan |
| Shop | Shared storefront, product cards (Growth 5 included + up to 3 add-ons; Starter up to 2 add-ons), approval, saved-list cart grouped by seller with a "leaving" label, WO merch shown as "made to order – ask", WO digital checkout disabled | shop, products API | products, product_addons, shop_list | Shop acceptance tests H |
| Live parity | BuckFever, Facebook-post request, DNR/licensing, BotW/BotM, carousel, quick-search, sample listings + rules, supporters/founders, veterans, Popp'N discount page, legal pages, Growth design builder | pages | — | Every page present |

## 3. Owner decisions the contract keeps open (marked in the build, NOT guessed)

- **Map page prices:** add-on map purchases are disabled, labeled "coming soon – price set by owner".
- **Merch:**
  - Sizes are Small/Medium/Large; white is the base color.
  - Prices show "Ask for a quote".
  - Payment is by request (Venmo handle is editable in admin).
- **Retention ideas:** kept in the admin backlog only.
- **Generated category art:** replaceable images, labeled "generated" in admin. Until Melissa approves any, tiles use her own photos or a clean icon on a color field.

## 4. Blocked activations (owner-controlled credentials). Each is built and ready; one step turns it on

1. **Email:** `RESEND_API_KEY` secret plus domain verification. Until then, the outbox is visible in admin.
2. **R2:** turn it on and add the binding (needed for video upload and larger photo storage).
3. **Turnstile:** site key and secret.
4. **Google Search Console:** DNS TXT record.
5. **Optional AI:** an outside provider key. Workers AI needs no key and is used by default.

## 5. Test plan (run on staging data: phone 390×844, tablet 820×1180, desktop 1366×900)

I run every step in a real browser against the local Cloudflare runtime with the cloned data, and save screenshots. Then Melissa runs a short script on her phone. The steps are the 32 checks in the v3 response, plus:

- Shop H tests
- planner/PDF G tests (short, long, empty, special-character, color/B&W)
- the games
- PWA install/offline
- December notice
- staff least-privilege
- labeled moderation test set
- link crawler
- console-error sweep
- secrets scan
- accessibility check

## 6. Data-preservation map

1. **Staging copy:**
   - A one-time copy job inside the preview Worker reads the production database through a temporary read-only binding. The code only runs SELECT. The binding is removed right after the copy.
   - It copies every table row for row, including media bytes, into the staging database.
   - Then it sanitizes staging only:
     - non-owner account emails are masked
     - passwords are blanked
     - sessions and reset tokens are deleted
   - Counts are verified and written to `meta.clone_report`.
2. **Migrations:** add-only (new tables and columns only; nothing is dropped or renamed). They are tested on the staging copy and again on a fresh copy before launch.
3. **Never overwrite owner work:** imports skip claimed and owner-locked records. Merges keep backups plus old-address redirects.
4. **Prices on existing orders stay as they are:** comped status (Critters, 716) stays private.
5. **Demo content is staging-only:** demo posts and test accounts carry `demo=1`. Production deployment does not copy staging data; it runs migrations on the production database.
6. **Launch (only after Melissa's written approval):**
   1. Tag the live code `v25-live-backup`.
   2. Export the production database to Drive.
   3. Push V28 to the production repo.
   4. Migrations run on production.
   5. Compare counts (must be ≥ before).
   6. Smoke test.
7. **Rollback:**
   1. Redeploy the `v25-live-backup` tag (the added tables and columns are ignored by V25).
   2. If needed, restore the export.
   3. Exact commands are in docs/ROLLBACK.md.
