# V28 data reconciliation report (zero-loss migration)

Checked December 14, 2026, at about 10:45 a.m. Central.

- **Production** (the live site, read-only check): D1 `wisconsin-outdoors-test-db`, schema version 10.
- **Preview** (staging): D1 `wo-v27-preview-db`. It is an exact copy of production made December 14 at 02:48 UTC and verified at the time, including the photo bytes.

## 1. Live record counts: production vs. preview copy

| Table | Production now | Preview copy | Match |
|---|---:|---:|---|
| accounts (members, businesses) | 6 | 6 | ✓ |
| staff | 3 | 3 | ✓ |
| listings | 26 | 26 | ✓ |
| places (map points) | 190 | 190 | ✓ |
| events | 37 | 37 | ✓ |
| posts | 2 | 2 | ✓ |
| forum_topics | 29 | 29 | ✓ |
| submissions (forms, claims, feedback) | 7 | 7 | ✓ |
| media (photos) | 2 | 2 | ✓ (bytes verified identical when copied) |
| settings | 21 | 21 | ✓ |
| audit_log | 25 | 25 | ✓ |
| wall (Kids Wall) | 2 | 2 | ✓ |
| counters | 4 | 4 | ✓ |
| ledger | 1 | 1 | ✓ |
| giveaways | 1 | 1 | ✓ |
| sessions | 2 | 2 | ✓ |
| previews | 2 | 2 | ✓ |
| ratelimit | 1 | 1 | ✓ |
| meta | 2 | 2 | ✓ |
| import_runs (importer log) | 938 | 925 | +13 in production since the copy: the live site's hourly business-import job keeps logging runs. These are log lines, not member data. |
| empty in both | sponsors, bookings, invoices, blocklist, media_chunks, post_comments, post_likes, favorites, reports, forum_replies, notifications, reset_tokens, sent_emails, trips | 0 | ✓ |

**Result:** every member, staff record, listing, place, event, post, photo and setting in production is in the preview copy.

## 2. Migration dry run (V25 → V28 upgrade)

**How it was run**
- Script: `tests/migration-dryrun.mjs`. Detailed output: `docs/V28-MIGRATION-DRYRUN.json`.
- The script builds a database with the current production code (schema 10) and fills it with production-shaped records. These include 6 accounts with password hashes and privacy choices, 3 staff, 26+ listings, 190 places, posts, submissions and a photo.
- It then runs the V28 upgrade exactly as the first visit after release will.
- Finally it compares every original row and column.

**Result:** zero loss.
- No row deleted. No table removed. No column removed. No existing value overwritten.
- Accounts (including password hashes), staff, places, events, posts, submissions, photos and settings are 100% unchanged.

**What the upgrade adds**
- 39 new tables: site editor, ads, Shop, Kids & Families, contests, Live Hub, photo library, moderation helper, and others.
- New columns, all empty to start.
- Missing default settings (added only if missing).
- The Popp'N Productions listing.
- The "Community Sponsor" record for 716 Reaper Lures.

**What it fills in (only where the field was empty)**
- `listings.origin`: marks where each listing came from (admin, owner or import).
- `listings.comp` on 716 Reaper Lures: records the complimentary listing approved earlier.
- Both were approved in V27.1.

**Already-approved V27.1 rules that also run**
- Duplicate Critters listings, if any, are marked "merged". They are never deleted, and the old address redirects.
- The unverified Tourist Grove outreach message is flagged as suspicious.

## 3. Still to run (needs the preview to be deployed)

When the V28 code is deployed to the preview:
1. The upgrade runs on the real copied data.
2. The same count query is run.
3. This table gets an "after upgrade" column.

The deploy is waiting because the code push to the preview repository was stopped by a safety check (see the hand-off note). The count query is in `docs/V28-ROLLBACK.md` → "Record the counts".

## 4. The real member test (addendum A)

The preview copy keeps the real member account exactly, including its password hash. After deployment, Melissa can test that member's login with the real password.

In the preview, password-reset emails are kept in the preview outbox instead of being sent:
- Admin → Site editor → Email alerts shows the reset message.
- The link inside it works on the preview.
