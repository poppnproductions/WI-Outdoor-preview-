# V28 backup and rollback (production release)

Nothing in this file runs by itself. Every step happens only on release day, after Melissa approves.

## Before the release (5 minutes)

**1. Save the restore point.**
In Cloudflare → Workers & Pages → D1 → `wisconsin-outdoors-test-db` → Time Travel, copy today's bookmark. It is kept 7 days on the free plan.

Command-line equivalent:

    npx wrangler d1 time-travel info wisconsin-outdoors-test-db

**2. Take a full export.**
This is a second copy that never expires:

    npx wrangler d1 export wisconsin-outdoors-test-db --remote --output=wo-before-v28.sql

Save `wo-before-v28.sql` to Drive → Website Code → Archive.

**3. Note the live site's current version.**
Workers & Pages → `wisconsin-outdoors-test` → Deployments. Write down the current version ID.

**4. Record the counts.**
Run the count query in docs/V28-RECONCILIATION.md and save the numbers.

## Release

**1. Merge the approved V28 code into the production repository.**
This happens only after the preview is approved. Workers Builds deploys it.

**2. Open the site once.**
The first visit runs the add-only database upgrade (schema 10 → 15):
- It adds 39 tables and new columns.
- It removes nothing and overwrites nothing.

**3. Check the counts again.**
Run the count query. Every old table must have the same number of rows or more.

## If something is wrong

**Code problem, data is fine:** roll back the code only.
- Cloudflare → `wisconsin-outdoors-test` → Deployments → pick the version from step 3 → **Rollback**.
- The old site works with the upgraded database, because V28 only added tables and columns.

**Data problem:** restore the database to the bookmark from step 1.

    npx wrangler d1 time-travel restore wisconsin-outdoors-test-db --bookmark=<bookmark from step 1>

- This overwrites the database. Anything members did after the release is lost.
- The command prints an "undo" bookmark, so even the restore can be reversed.
- Use it only if a count dropped or records look wrong.

**Last resort:** import `wo-before-v28.sql` into a new database and point the Worker at it.

## The preview (staging) never needs a rollback

The preview is a separate Worker and a separate database (`wo-v27-preview-db`). It cannot reach production.
