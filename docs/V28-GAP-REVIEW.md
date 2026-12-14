# V28 research and gap review (contract addendum H)

Date: December 14, 2026. Research may improve how things are built. It never changes locked prices, entitlements, safety rules or the preservation rules.

## 1. Children's privacy (COPPA)

**What the rules say**
- The FTC's amended COPPA Rule was published April 22, 2025. It took effect June 23, 2025, and full compliance was required by April 22, 2026.
- New requirements:
  - separate parental consent before sharing a child's information with third parties (advertising and AI training are never "integral" to a service);
  - a written data-retention policy;
  - a written security program for children's information.

**How V28 already fits**
- Children never have accounts.
- Only a parent or guardian (18+) submits, from their own account.
- Every permission is off by default and enforced on the server.
- Nothing about a child is shared with third parties.
- Kids & Families ads must be marked family-safe and are never targeted.
- Withdrawing permission hides everything at once.

**Gap (owner decision, not code)**
- Add a short written retention period for kids' submissions and consent records to the Privacy Policy, for example "kept while permission is active, then deleted after 12 months unless needed for a dispute".
- The protected legal text is not changed without Melissa.
- Recommendation: have the policy reviewed by a lawyer before the Kids Hub accepts photos.

## 2. Transactional email and owner alerts

**What Cloudflare documents**
- Cloudflare Email Service `send_email` bindings can be restricted to one verified destination with `destination_address`.
- On Workers Free, recipients are limited to verified destination addresses.

**How V28 fits**
- Owner alerts use the existing binding code (`env.ALERTS` / `env.EMAIL`).
- Alerts are short heads-ups that link back to the admin.

**Gap (one activation step)**
- In Cloudflare, onboard the sending domain to Email Service and verify `wisconsinoutdoors88@gmail.com` as a destination.
- Then add the binding with that `destination_address`.
- Sending to any member (password-reset emails) still needs Email Service on a sending-enabled plan, or the already-supported Resend key.

## 3. Backup and rollback

**What Cloudflare documents**
- D1 Time Travel is always on: 7 days of history on Workers Free, 30 days on Paid.
- `wrangler d1 time-travel restore <db> --timestamp=…` (or `--bookmark=…`) restores in place.
- A restore overwrites the database. It returns an "undo" bookmark.

**How V28 uses it**
- Right before release, record the bookmark (see docs/V28-ROLLBACK.md).
- Also take a full export.

## 4. Outdoor discovery apps

Leading apps (Fishbrain, onX, AllTrails and similar) center on:
- a map with layers;
- logging trips and catches;
- saving spots privately;
- community posts with location privacy.

**V28 already covers**
- layered map with "near me";
- private journal with location-privacy choice;
- saved items;
- feed with county-level location only.

**Gap, left as future paid products, not V28 promises**
- offline map packs;
- GPS trip tracking;
- private catch analytics.

## 5. PWA (installable website)

**V28 ships**
- a web manifest with icons;
- a service worker. It never caches account, messages, admin or API answers. It has an offline page and an "update available" prompt.

**Gap**
- iOS shows installation only through Share → Add to Home Screen. The About or More page can explain this in one line if Melissa wants.

## 6. Local-business advertising

**Patterns that work**
- clearly labeled sponsored placements;
- fair rotation;
- frequency and view caps;
- dates that end automatically;
- simple view and click counts with no personal tracking.

V28 has all five.

**Gap**
- Self-serve ad checkout stays off until payment is set up. Requests come in through the Advertise page and are invoiced.

## 7. Trophy scoring

**Official sources**
- Boone and Crockett and Pope and Young use the same typical-whitetail method:
  - inside spread credit, main beams, typical points and 4 circumferences per side;
  - deductions for side-to-side differences and abnormal points.
- A point must be at least 1 inch long.
- Official entry requires a certified measurer after a 60-day drying period.

**How V28 fits**
- The estimator follows this method and is labeled "Estimate only".
- An official score can only be entered with the certified measurer's name and the scoring system.
- Links point to the official sources:
  - https://www.boone-crockett.org/tips-scoring-whitetail-deer
  - https://www.pope-young.org/Score-Sheets
  - https://www.wi-buck-bear.org/find-a-measurer/

## Sources
- [Federal Register: Children's Online Privacy Protection Rule (Apr 22, 2025)](https://www.federalregister.gov/documents/2025/04/22/2025-05904/childrens-online-privacy-protection-rule)
- [Latham & Watkins: FTC publishes updates to COPPA Rule](https://www.lw.com/en/insights/2025/05/ftc-publishes-updates-to-coppa-rule)
- [Cloudflare Email Service: send bindings](https://developers.cloudflare.com/email-service/configuration/send-bindings/)
- [Cloudflare D1: Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
- [onX: what to look for in a fishing app (2026)](https://www.onxmaps.com/insights/best-bass-fishing-app)
- [Fishbrain on the App Store](https://apps.apple.com/app/id477967747)
