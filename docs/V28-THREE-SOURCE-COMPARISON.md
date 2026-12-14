# V28 Three-Source Comparison Matrix (Contract addendum B)

Written by Claude, Dec 13, 2026.

**Sources:**
- **P** = production, wisconsin-outdoors.com (V25). Inventory taken from the deployed page code: every page section in public/index.html (V17–V25 layers) and the live database.
- **O** = older Popp'N build, wisconsin-outdoors.poppnproductions.workers.dev.
  - This is a static-assets Worker. Cloudflare's code tool can't return it, and fetching it only shows the rendered home screen. Its inventory comes from that render: top navigation, hero, "Give back" block, footer links and bottom bar.
  - Every distinct item it shows is listed here. Where O only links to a feature that P implements more fully, P's version is the content source.
- **A** = approved artifact (claude.ai/artifact/PVTfKJkq9hhRpkjavcd59X): the visual and community-interaction direction only. Its placeholders don't count as features.

**Columns:**
- **Where:** the sources that have the item.
- **Working today:** the status of the existing version.
- **Keep:** what must be preserved.
- **V28 destination:** where the item lives in V28. Nothing listed here is dropped.

| # | Page / feature | Where | Working today | Keep (must preserve) | V28 destination |
|---|---|---|---|---|---|
| 1 | Growing-site notice | P, O, A | P/O show an always-open banner; A shows a one-line demo bar | December testing/billing text, how to report problems; optional Venmo support line | Collapsible top notice: short line + "See details" (billing explanation, report link, support info incl. Venmo only inside the details). Close/collapse remembered 30 days (addendum C). |
| 2 | Top navigation | P, O, A | O: Home, Community, Maps, Events, Forums, Creators Directory, Kids, Veterans, BuckFever, Sponsor, Advertise, More, Join free. A: contract order. | Every destination O/P link to | Desktop: Home, Community, Explore, Events, Directory, Free Tools, Games, Business of the Month, More, plus ribbon (Founding Partners, Add a Business, Claim Existing Listing, Advertise, Sponsors). Phone: top bar with search + menu button (full menu sheet), plus bottom bar Home, Explore/Maps, Post, Events, More. Forums, Kids, Veterans, BuckFever and Creators are reachable from More and their hubs. |
| 3 | Bottom app bar | O, A | Home, Maps, Post, Events, More | Same 5 | Same 5 (Maps = Explore/Maps) |
| 4 | Hero ("Your gateway to Wisconsin's wild side", "A community since 2017", "Everyone's welcome outdoors") | O, P | Static | Wording, plus "Fish. Hunt. Play." | Home hero: owner-editable headline (default "Everything outdoors in Wisconsin. Everyone's invited."), the "A community since 2017" line, the Fish. Hunt. Play. display line (blaze orange, white outline, Alfa Slab One), owner photo, value-proposition row (addendum D) |
| 5 | Quick-search categories | P | Working links | State parks, Public hunting lands, Lakes & rivers, Boat access, Hiking trails, ATV/UTV, Snowmobile, Campgrounds & RV, Shooting & archery | Home quick-search chips → /maps?layer=… and Explore |
| 6 | Explore Wisconsin tiles | A (older builds) | A demo tiles | 13 tiles (contract 6A) | /explore tiles → filtered results across maps, places, businesses, events, posts. Owner photos; neutral icon art where no approved photo exists. |
| 7 | Maps | P, O, A | P real Leaflet map + 190 places; A drawn placeholder | All 190 places, layers | /maps Leaflet adapter (Google-ready), clusters, layers, near me, synced list, pin cards |
| 8 | Event calendar | P, O, A | P 37 events, month view | All events, .ics | /events one calendar + layers + /events/:slug |
| 9 | Directory | P, O, A | P 26 listings (Critters, 716 Growth comped) | All listings, slugs | /directory + /business/:slug (free panel / Starter page / Growth microsite) |
| 10 | Business page / microsite (Critters) | P | Works by direct route; card tap broken on phone | Critters + 716 data, gallery, looks | /business/critters-wolf-river-sports, /business/716-reaper-lures; card, name, photo and "View full listing" all open the page |
| 11 | Add or claim a business | P, O | Combined form | Both flows | /add-business and /claim (separate) |
| 12 | Plans & pricing | P | Wrong creator/OOS prices | Locked plan table | /pricing driven by shared/plans.js |
| 13 | Signup (Community / Business / Nonprofit / Creator / Podcast) | P, O ("Join free") | Works | All five join paths | /join with five paths, from plans.js |
| 14 | Founding Partners (0 of 50) | P | Works | Founder records | /founding-partners + Hall of Supporters |
| 15 | Hall of Supporters | P | Works | Supporter records | /supporters |
| 16 | Business of the Week / Month (+ "Class of 2026", sample page) | P | Pages exist; no winner yet | Bookings, archive | /business-of-the-month (Dec 2026 = 716 Reaper Lures, owner-set in admin), /business-of-the-week; home cards; featured carousel |
| 17 | Samples (Free, Starter, Growth, Creator, Podcast, BotM) | P | Works | Sample pages labeled "Sample" | /samples and /samples/:type |
| 18 | Micro-site Designer (looks, backgrounds, fonts, buttons) | P | 10 looks (some wood/paper) | Designer | /designer + owner editor; looks driven by plans.js; wood/paper/sunrise looks retired (contract visual rules), existing Critters look kept until owner changes it |
| 19 | Creators & podcasts directory | P, O | Empty state | Page | /creators |
| 20 | Advertise (inventory, prices, Business of the Week) | P, O, A | Works (request form) | Prices + request flow | /advertise + admin ad inventory (addendum E) |
| 21 | Sponsors / Become a sponsor | P, O, A | Works (0 sponsors) | Text | /sponsors (716 Community Sponsor) + Support section (Venmo bottom) |
| 22 | Facebook post request (5,000+ followers; community free, business $25) | P | Works | Form + rules | /facebook-post |
| 23 | Community posts | P, O, A | P 2 posts; A demo interactions | Both posts | /community full feed (reactions, comments, replies, follow, save, share, report, filters) + /post/:id |
| 24 | Forums | P, O, A | P 29 topics | All topics | /forums, /forums/:board, /forums/topic/:id |
| 25 | Profiles & messages | A | Demo only | — | /u/:id profiles, /messages adult request inbox |
| 26 | Kids / First Cast / Young Outdoorsmen Wall / certificates | P, O, A | P wall (Anthony, Ashton), certificate request | Wall entries, certificate request | /kids Kids & Families Hub (addendum F): games, guardian submissions with blur, certificates, activities |
| 27 | Veterans (Thank-You Thursday, outings, veteran-owned badge, family story) | P, O | Works | Wording | /veterans + nomination |
| 28 | Volunteer | P, O | Works | Form | /volunteer (+ admin screening tracker) |
| 29 | BuckFever (countdown, entry window, prizes, memorial dedication) | P, O | Works | Wording, dates | /buckfever |
| 30 | Free tools: What today, Near me, This weekend, Saved trip board, Conditions, Packing, Accessible, Rules | P, A | P forms; A demos | Tool list | /tools + 8 tools + Ask Wisconsin Outdoors + planner PDFs + journal + printable maps |
| 31 | DNR & licensing | P, O | Works | All official links | /dnr-licensing |
| 32 | Outdoor conditions | P | Works | NWS links | /tools/conditions (NWS API + sunrise/sunset) |
| 33 | Games (Fish. Hunt. Play.) | A | Approved | Approved game build | /games, /games/fish, /games/hunt |
| 34 | Shop decals / merch | P, O, A | P decal prices | Product list | /shop (WO merch "made to order – ask", member product cards, saved list) |
| 35 | Need a website? Popp'N Productions (member discounts 25/15/10%) | P, O | Works | Wording, discounts | /poppn-productions |
| 36 | About (mission) | P, O | Works | Wording | /about |
| 37 | Feedback / Contact | P, O | Works | Form | /feedback |
| 38 | Legal: Terms, Privacy, Guidelines, Listing Rules, Events, Refunds, Ads, Copyright (effective Nov 21, 2026) | P | Works | Exact text and dates | /legal/:doc (verbatim) |
| 39 | Facebook page + group links | O | Links | Links | Footer + About |
| 40 | Account (login, join, saved, my listing, notifications, privacy) | P | Works | Accounts, hashes | /login, /account/* |
| 41 | Admin (inbox, listings, accounts, invoices, bookings, sponsors, giveaways, staff, settings, audit) | P | Works (Access-protected separate Worker) | All admin data | /admin (same Worker, roles + Access in production) + new CMS, agent, ad inventory, Live Hub, kids/volunteer tracking |
| 42 | Live Hub | — | New | — | /live (provider-ready, disabled-state explanation, roles, schedule, reports, kill switch) |
| 43 | Search | P (directory only), A | Partial | — | Global search grouped by type (/search) |

**Nothing above is removed.** Where P and A disagree on looks, A's visual direction is used. Where they disagree on behavior, prices or safety, the contract decides.
