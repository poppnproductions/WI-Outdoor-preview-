# V28 build log (keeps state if a session is interrupted)

## Done (Dec 13–14, 2026)

**Contract:** reread in full twice, including the Dec 14 controlling addendum (zero-loss data, three-source comparison, top nav kept, collapsible notice with Venmo hidden, ad inventory, Kids Hub, provider-ready Live Hub).

**Docs saved:**
- docs/V28-IMPLEMENTATION-MAP.md (also in Drive: "V28 FINAL BUILD – Implementation Map…")
- docs/V28-THREE-SOURCE-COMPARISON.md

**Production counts captured (read-only):**
- accounts 6, listings 26, places 190, events 37, posts 2, forum_topics 29
- submissions 7, media 2, staff 3, settings 21, audit_log 25, import_runs 925
- giveaways 1, ledger 1, wall 2, previews 2, counters 4, meta 2, sessions 2, ratelimit 1

**Staging:**
- Worker `wi-outdoor-preview` (GitHub WI-Outdoor-preview-, auto-build), DB `wo-v27-preview-db` 815d660a.
- The old V27 test tables were dropped from STAGING only.
- `site/src/staging.js`:
  - Preview gate: codes are private (given to Melissa directly); only hashes, stored in the staging database.
  - Exact row-for-row clone from PROD_SRC: SELECT only, run by the cron each minute.
  - Media is copied as hex pieces, then verified.
- Staging never sends email: core.sendEmail writes to the outbox with status `preview_only`.

**Server changes:**
- PLANS locked to the V28 table (Creator/Podcast use the business prices; add-on product fields).
- Free listings are trimmed of logo, photo, description, phone and links (publicTrim).
- REACTIONS changed to like/nice/love/fire.
- 514/514 server tests pass.

## Next
1. After the clone is verified (meta clone_done): remove the PROD_SRC binding from wrangler.jsonc.
2. New front end in site/public/app/:
   - real routes, SSR meta (pages.js)
   - shell: notice, nav, ribbon, bottom bar
3. Views:
   - home, community, directory/listing/microsite, add/claim, tools/planner/PDF/maps
   - events, games, kids, live, shop, admin additions
4. New tables: products, product_addons, shop lists, ad placements, live channels/streams, agent actions, content versions, guardian submissions, volunteers.
5. Tests: E2E phone/tablet/desktop; reconciliation report; rollback doc.

## Contract update Dec 14 (sections J–Q), reread in full at 09:05 CT. Now part of the build
- **J Full-site CMS:**
  - media library (focal point, crop, alt, credit, rights, variants)
  - hero manager (schedule, phone/desktop preview)
  - navigation manager (reorder/rename, validated)
  - page/section manager (show/hide/schedule)
  - all managers, plus draft/preview/schedule/publish, revisions, rollback, autosave, role limits, validation
  - structured data only
- **K Email:**
  - Owner alerts go through the Cloudflare send_email binding to the verified wisconsinoutdoors88@gmail.com.
  - Notification matrix: immediate / digest / off, per event, with staff only when their role permits.
  - Idempotent queue with retry, delivery status, resend, test button; no secrets in the body.
  - Arbitrary-recipient email (member password reset) needs a plan/provider: this is a blocked activation.
- **L:** do not move Cloudflare accounts during V28. Usage alerts dashboard.
- **M Badges:** issuer, verification level, awarded/expiry, private evidence ref, revocation; protected badges are awarded by admin; badges never grant access.
- **N Guardian consent:**
  - Granular deny-by-default permissions, enforced in code.
  - E-sign or print+upload; private storage (R2; until R2 is on, the upload is a blocked activation and the e-sign record is kept in D1 metadata).
  - Change/revoke with a removal workflow and audit.
- **O Face blur:** multi-region select, strength control, preview, confirmation, EXIF strip; original private, only the derivative public.
- **P Contest integrity:**
  - Originals + SHA-256 hash, private metadata, edit declaration, review flags, appeals.
  - Educational B&C / P&Y scoring page ("estimate only"); official scores need a certified score sheet.
- **Q:** the acceptance tests above.

## Dec 14, 2026, late morning: V28 build complete locally
- All views, server routes, site editor, ads, Shop, Kids & Families, contests, badges, Live Hub, alerts, PDFs, PWA, staging admin at /admin.
- Tests: 574/574 unit; 186 page views on phone/tablet/desktop with 0 problems; 20/20 browser flows; zero-loss migration dry run.
- Preview access and admin codes rotated to long random codes. Only their hashes are kept, in staging D1 table staging_config. No codes or hashes are in the repo.
- The push to GitHub WI-Outdoor-preview- (a PUBLIC repo) was stopped by an automatic safety check (sensitive information). Waiting for Melissa: make the repo private, then ask again to push.
- Reports: docs/V28-RELEASE-REPORT.md, V28-RECONCILIATION.md, V28-ROLLBACK.md, V28-GAP-REVIEW.md (all also in Drive → Website Code).
