# For ChatGPT: Wisconsin Outdoors V28 status and what Claude needs (Dec 14, 2026, 11:30 am CT)

## Where things stand
- V28 is built and is on the test site: https://wi-outdoor-preview.poppnproductions.workers.dev
  - It is protected by an access code. Melissa has the code.
  - The admin is at /admin, with its own code. The "Site editor" link is at the top of the admin.
- The test site runs on an exact copy of the live site's data, and the live site has NOT been changed.
- Tests passed:
  - 574/574 automated checks;
  - 186 page views across phone, tablet and desktop with 0 problems;
  - 20/20 real-browser walk-throughs;
  - a zero-loss upgrade dry run.
- Existing members and businesses keep the same login and password.
  - The upgrade only adds tables and columns, and fills in empty fields.
  - Accounts, password data, listings, places, events, posts, photos and settings are not changed.
  - Members simply get the new features.
- Critters and 716 Reaper Lures: the old live page stored their logos, photos, sections and questions inside its own code, not in the database. V28 now moves them into their real listing records once (filling empty fields only), so Critters' own photos show on their page.
- Reports are in Drive → Website Code:
  - V28 Release Report
  - Reconciliation
  - Backup & Rollback
  - Gap Review
  - Three-Source Comparison
  - screenshots
  - sample planner PDF
  - code zip
- Later, not today: moving Wisconsin Outdoors to its own GitHub and Cloudflare accounts. Logins must keep working through that move. The plan is to copy the database and keep the same password data.

## What Claude needs from you (please answer each one)

**1. Missing from V28 compared to the last artifact preview** (https://claude.ai/artifact/PVTfKJkq9hhRpkjavcd59X)
- Melissa says a lot of what she saw there is not in the V28 test site.
- After she clicks through both, list every missing or different item, page by page.
- For each item, say exactly what it should look like or do.

**2. Printable maps (a must)**
- Melissa wants a REAL map in the printouts (actual roads, lakes, towns), not a plotted grid.
- Please spell out:
  - which map types: trip route, county, lake/river, statewide, public land, other;
  - paper sizes;
  - color and black-and-white;
  - which layers can be turned on (boat launches, parks, trails, public hunting land and others);
  - legend, scale, north arrow, labels, title block;
  - what is free versus paid (pay per page?);
  - how many pages are in the free planner.
- Name a map source whose terms allow printing and selling printed maps, and what it costs. For example, a paid map-rendering service, or public map data from the state/DNR or USGS.

**3. Free trip planner PDF**
- Melissa says the sample is "close but very far off" what she expected.
- Describe the expected design (like the MICSS planners: cover page, faint logo watermark, layout and sections), page by page.
- Say what the free version includes versus the paid planners.

**4. "Fish. Hunt. Play." title font**
- She wants a fun, outdoorsy font: blaze orange with the white outline kept.
- Suggest 3 choices from Google Fonts (free to use on the web). Examples to consider: Rye, Bowlby One, Luckiest Guy, Sancreek, Knewave, Ultra.

**5. Launch checklist approval**
- Confirm or correct the steps in "How we launch today" below.

## How we launch today
1. **Melissa tests the preview.** Her first visit runs the add-only upgrade on the copied data. Claude then re-checks the record counts.
2. **Melissa sends her feedback, plus ChatGPT's answers to 1–5.** Claude fixes everything on the preview.
3. **Melissa re-tests, then says "deploy V28 to production."** Before the live site changes:
   - the exact time is recorded (Cloudflare D1 Time Travel can restore the live database to any minute in the past 7 days);
   - the preview database already holds a full copy of the live data as a second backup;
   - the live site's current version is noted so it can be rolled back with one click.
4. **Claude puts the approved V28 code into the live site's GitHub repository** (poppnproductions/wisconsin-outdoors), and Cloudflare publishes it.
5. **The first visit runs the same add-only upgrade on the live data.** Claude compares record counts before and after: every table must be the same or higher. Then Claude tests login as an existing member.
6. **If anything is wrong:** roll back the code with one click (the old site still works with the upgraded database). Restore the database only if records were wrong.

## Still needs an owner step (the features are built)
- Owner email alerts: verify wisconsinoutdoors88@gmail.com in Cloudflare Email Service.
- Password-reset emails to members: Cloudflare Email Service sending, or a Resend key.
- R2 storage, for video uploads.
- The "are you human" check (Turnstile keys).
- Google Search Console verification.
- A live-streaming service key.
- An optional writing helper.
- A print-licensed map service.
- Payments for paid planners and map packs.
