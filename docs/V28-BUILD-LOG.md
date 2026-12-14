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
  - Preview gate: the code is in the scratchpad gate.txt; only its hash is in wrangler.jsonc.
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
