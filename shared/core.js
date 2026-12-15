// Wisconsin Outdoors: code shared by the public site worker and the private admin worker.
// Plain JavaScript, no outside packages. Both workers use the same D1 database (binding name: DB).

export const SCHEMA_VERSION = 16;   // V28: add-only tables/columns in site/src/v28.js (16 = curated audience tags)

// Every table the site uses. Safe to run many times ("IF NOT EXISTS").
export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)`,
  // Directory listings. Columns marked PRIVATE are never sent by the public site.
  `CREATE TABLE IF NOT EXISTS listings (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT, town TEXT, county TEXT,
     address TEXT, lat REAL, lon REAL, website TEXT, phone TEXT, facebook TEXT, description TEXT,
     source TEXT, source_ref TEXT, license TEXT,
     status TEXT NOT NULL DEFAULT 'published',          -- published | hidden | removed
     claimed INTEGER NOT NULL DEFAULT 0, plan TEXT NOT NULL DEFAULT 'free',
     founding INTEGER NOT NULL DEFAULT 0, founding_rate TEXT, founding_since TEXT,
     out_of_state INTEGER NOT NULL DEFAULT 0, veteran INTEGER NOT NULL DEFAULT 0, usa_made INTEGER NOT NULL DEFAULT 0,
     image_media_id TEXT, owner_locked INTEGER NOT NULL DEFAULT 0,
     owner_email TEXT, private_notes TEXT,               -- PRIVATE
     missing_runs INTEGER NOT NULL DEFAULT 0, last_checked TEXT,
     created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS listings_status ON listings(status)`,
  `CREATE INDEX IF NOT EXISTS listings_source ON listings(source, source_ref)`,
  `CREATE TABLE IF NOT EXISTS events (
     id TEXT PRIMARY KEY, title TEXT NOT NULL, starts TEXT NOT NULL, ends TEXT, tz TEXT NOT NULL DEFAULT 'America/Chicago',
     venue TEXT, town TEXT, county TEXT, lat REAL, lon REAL, category TEXT,
     admission TEXT NOT NULL DEFAULT 'unknown',          -- free | paid | unknown
     price_text TEXT, fees_note TEXT, registration_url TEXT, source_url TEXT, organizer TEXT, description TEXT,
     status TEXT NOT NULL DEFAULT 'pending',             -- published | pending | cancelled | hidden
     last_verified TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS sponsors (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, tier TEXT, role_text TEXT, website TEXT, logo_media_id TEXT,
     starts TEXT, ends TEXT, status TEXT NOT NULL DEFAULT 'active', private_notes TEXT,
     created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  // Everything people send from the public forms.
  `CREATE TABLE IF NOT EXISTS submissions (
     id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, data TEXT NOT NULL,
     media_ids TEXT, status TEXT NOT NULL DEFAULT 'new', admin_note TEXT, ip_hash TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS submissions_status ON submissions(status, created_at)`,
  // Photos. Public uploads stay private (approved=0) until Melissa approves them.
  `CREATE TABLE IF NOT EXISTS media (
     id TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes BLOB NOT NULL, size INTEGER NOT NULL,
     approved INTEGER NOT NULL DEFAULT 0, submission_ref TEXT, caption TEXT, created_at TEXT NOT NULL)`,
  // Business of the Week / Business of the Month.
  `CREATE TABLE IF NOT EXISTS bookings (
     id INTEGER PRIMARY KEY AUTOINCREMENT, ref TEXT UNIQUE NOT NULL, product TEXT NOT NULL, slot_key TEXT NOT NULL,
     slot_start TEXT NOT NULL, slot_end TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'requested',           -- requested | held | confirmed | cancelled | expired | declined
     hold_until TEXT, business TEXT NOT NULL, contact TEXT, email TEXT, listing_id TEXT,
     headline TEXT, blurb TEXT, town TEXT, link TEXT, image_media_id TEXT,
     invoice_id INTEGER, history TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  // No double booking: only one held-or-confirmed booking per week (or month), enforced by the database.
  `CREATE UNIQUE INDEX IF NOT EXISTS bookings_one_per_slot ON bookings(product, slot_key) WHERE status IN ('held','confirmed')`,
  `CREATE TABLE IF NOT EXISTS invoices (
     id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT UNIQUE NOT NULL, customer TEXT NOT NULL, email TEXT,
     listing_id TEXT, booking_id INTEGER, item TEXT NOT NULL, period_start TEXT, period_end TEXT,
     amount_cents INTEGER NOT NULL, setup_cents INTEGER NOT NULL DEFAULT 0, recurring INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL DEFAULT 'draft',               -- draft | sent | paid | void | refunded
     method TEXT, payment_ref TEXT, paid_at TEXT, fee_cents INTEGER, net_cents INTEGER, due_date TEXT,
     memo TEXT, notes TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS settings (k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS import_runs (
     id INTEGER PRIMARY KEY AUTOINCREMENT, source TEXT, scope TEXT, started TEXT, finished TEXT,
     added INTEGER DEFAULT 0, updated INTEGER DEFAULT 0, error TEXT)`,
  `CREATE TABLE IF NOT EXISTS ratelimit (k TEXT NOT NULL, ts INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS ratelimit_k ON ratelimit(k, ts)`,
  `CREATE TABLE IF NOT EXISTS wall (
     id TEXT PRIMARY KEY, first_name TEXT NOT NULL, age TEXT, place TEXT, year TEXT, story TEXT,
     status TEXT NOT NULL DEFAULT 'published', created_at TEXT NOT NULL)`,
  // ---- added in schema 2 (Nov 6, 2026) ----
  // Every registered account gets a permanent number by type (WO-B-0001 businesses, WO-M-0001 members, ...).
  // PRIVATE: billing, price, balance, notes, comped status. Never sent by the public site.
  `CREATE TABLE IF NOT EXISTS accounts (
     id TEXT PRIMARY KEY, number TEXT UNIQUE NOT NULL, type TEXT NOT NULL, name TEXT NOT NULL,
     email TEXT, phone TEXT, town TEXT, county TEXT, listing_id TEXT,
     plan TEXT NOT NULL DEFAULT 'free',
     billing TEXT NOT NULL DEFAULT 'free',              -- free | paid | comped | never
     price_cents INTEGER NOT NULL DEFAULT 0,            -- what they pay each month
     founding INTEGER NOT NULL DEFAULT 0, founding_no INTEGER, founding_rate_cents INTEGER,
     featured INTEGER NOT NULL DEFAULT 0,
     status TEXT NOT NULL DEFAULT 'active',             -- pending | active | suspended | disabled | banned | cancelled | deleted
     paid_thru TEXT, next_bill_date TEXT, notes TEXT, history TEXT,
     created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS accounts_type ON accounts(type, status)`,
  `CREATE TABLE IF NOT EXISTS counters (k TEXT PRIMARY KEY, n INTEGER NOT NULL)`,
  // Money in and out, for taxes. Invoice payments are added automatically when marked paid.
  `CREATE TABLE IF NOT EXISTS ledger (
     id INTEGER PRIMARY KEY AUTOINCREMENT, day TEXT NOT NULL, direction TEXT NOT NULL,   -- in | out
     amount_cents INTEGER NOT NULL, fee_cents INTEGER NOT NULL DEFAULT 0, category TEXT, who TEXT,
     account_id TEXT, invoice_id INTEGER, method TEXT, ref TEXT, note TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS ledger_day ON ledger(day)`,
  `CREATE TABLE IF NOT EXISTS giveaways (
     id INTEGER PRIMARY KEY AUTOINCREMENT, month TEXT NOT NULL, pool TEXT NOT NULL, prize TEXT NOT NULL, details TEXT,
     status TEXT NOT NULL DEFAULT 'open', winner_account_id TEXT, winner_number TEXT, winner_name TEXT, entries INTEGER,
     drawn_at TEXT, created_at TEXT NOT NULL)`,
  // Emails that may not send anything (banned).
  `CREATE TABLE IF NOT EXISTS blocklist (email TEXT PRIMARY KEY, reason TEXT, created_at TEXT NOT NULL)`,
  // Log-in sessions. Only a scrambled (hashed) copy of each session key is stored.
  `CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, account_id TEXT NOT NULL, expires TEXT NOT NULL, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS sessions_acct ON sessions(account_id)`,
  // Community posts. New posts wait for Melissa's approval.
  `CREATE TABLE IF NOT EXISTS posts (
     id TEXT PRIMARY KEY, account_id TEXT NOT NULL, author TEXT NOT NULL, kind TEXT, county TEXT, body TEXT NOT NULL,
     media_ids TEXT, status TEXT NOT NULL DEFAULT 'pending',   -- pending | published | rejected | hidden
     admin_note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS posts_status ON posts(status, created_at)`,
  // Map places (campgrounds, boat launches, fishing spots, ranges, trailheads) found in OpenStreetMap.
  `CREATE TABLE IF NOT EXISTS places (
     id TEXT PRIMARY KEY, name TEXT NOT NULL, layer TEXT NOT NULL, county TEXT, lat REAL NOT NULL, lon REAL NOT NULL,
     description TEXT, website TEXT, source TEXT, status TEXT NOT NULL DEFAULT 'published', owner_locked INTEGER NOT NULL DEFAULT 0,
     last_checked TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS places_layer ON places(layer, status)`,
  // ----- v21: community features -----
  // Video files are stored in pieces (D1 rows hold up to 2 MB each).
  `CREATE TABLE IF NOT EXISTS media_chunks (media_id TEXT NOT NULL, n INTEGER NOT NULL, bytes BLOB NOT NULL, PRIMARY KEY (media_id, n))`,
  `CREATE TABLE IF NOT EXISTS post_comments (
     id TEXT PRIMARY KEY, post_id TEXT NOT NULL, account_id TEXT NOT NULL, author TEXT NOT NULL, body TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'published', edited INTEGER NOT NULL DEFAULT 0, admin_note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS comments_post ON post_comments(post_id, status, created_at)`,
  `CREATE TABLE IF NOT EXISTS post_likes (post_id TEXT NOT NULL, account_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (post_id, account_id))`,
  // Saved places, businesses, posts and events. Private to the member who saved them.
  `CREATE TABLE IF NOT EXISTS favorites (account_id TEXT NOT NULL, object_type TEXT NOT NULL, object_id TEXT NOT NULL, label TEXT, created_at TEXT NOT NULL,
     PRIMARY KEY (account_id, object_type, object_id))`,
  `CREATE TABLE IF NOT EXISTS reports (
     id TEXT PRIMARY KEY, object_type TEXT NOT NULL, object_id TEXT NOT NULL, account_id TEXT, reason TEXT NOT NULL, details TEXT,
     status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL, resolved_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS reports_status ON reports(status, created_at)`,
  `CREATE TABLE IF NOT EXISTS forum_topics (
     id TEXT PRIMARY KEY, board TEXT NOT NULL, account_id TEXT NOT NULL, author TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'published', pinned INTEGER NOT NULL DEFAULT 0, locked INTEGER NOT NULL DEFAULT 0,
     reply_count INTEGER NOT NULL DEFAULT 0, last_at TEXT NOT NULL, admin_note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS topics_board ON forum_topics(board, status, pinned, last_at)`,
  `CREATE TABLE IF NOT EXISTS forum_replies (
     id TEXT PRIMARY KEY, topic_id TEXT NOT NULL, account_id TEXT NOT NULL, author TEXT NOT NULL, body TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'published', admin_note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS replies_topic ON forum_replies(topic_id, status, created_at)`,
  `CREATE TABLE IF NOT EXISTS notifications (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, text TEXT NOT NULL, link TEXT, seen INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS notif_acct ON notifications(account_id, seen, created_at)`,
  `CREATE TABLE IF NOT EXISTS audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, who TEXT, action TEXT NOT NULL, target TEXT, detail TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS audit_log_who ON audit_log(who, created_at)`,
  // Staff helpers. Each person signs in to the admin with their OWN email code, so every action is recorded under their name.
  `CREATE TABLE IF NOT EXISTS staff (email TEXT PRIMARY KEY, name TEXT NOT NULL, perms TEXT, active INTEGER NOT NULL DEFAULT 1,
     created_at TEXT NOT NULL, last_seen TEXT)`,
];

// Changes to tables that already exist. Each one is tried once; "already done" errors are ignored.
export const MIGRATIONS = [
  // ----- v26 Dec 3: private member location, one profile photo, login lockout, site content, importer status -----
  `ALTER TABLE accounts ADD COLUMN state TEXT`,
  `ALTER TABLE accounts ADD COLUMN show_location INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE accounts ADD COLUMN profile_media_id TEXT`,
  `CREATE TABLE IF NOT EXISTS login_fails (email TEXT PRIMARY KEY, n INTEGER NOT NULL DEFAULT 0, first_at TEXT, locked_until TEXT)`,
  `ALTER TABLE import_runs ADD COLUMN status TEXT`,
  `ALTER TABLE import_runs ADD COLUMN places INTEGER DEFAULT 0`,
  `ALTER TABLE import_runs ADD COLUMN endpoint TEXT`,
  `CREATE TABLE IF NOT EXISTS site_content (key TEXT PRIMARY KEY, draft TEXT, published TEXT, previous TEXT, updated_at TEXT, updated_by TEXT, published_at TEXT, published_by TEXT)`,
  // ----- v26 (Dec 2, 2026): trust levels, email verification, approval automation, homepage carousel controls -----
  `ALTER TABLE accounts ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE accounts ADD COLUMN email_verified_at TEXT`,
  `ALTER TABLE accounts ADD COLUMN trust_hold INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE listings ADD COLUMN rotation TEXT NOT NULL DEFAULT 'auto'`,
  `ALTER TABLE listings ADD COLUMN rot_start TEXT`,
  `ALTER TABLE listings ADD COLUMN rot_end TEXT`,
  `ALTER TABLE listings ADD COLUMN home_featured INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE listings ADD COLUMN review TEXT`,
  `ALTER TABLE listings ADD COLUMN pending_owner TEXT`,
  `ALTER TABLE events ADD COLUMN account_id TEXT`,
  `ALTER TABLE post_comments ADD COLUMN mod_reason TEXT`,
  `ALTER TABLE forum_topics ADD COLUMN mod_reason TEXT`,
  `ALTER TABLE forum_replies ADD COLUMN mod_reason TEXT`,
  `ALTER TABLE posts ADD COLUMN mod_reason TEXT`,
  `ALTER TABLE submissions ADD COLUMN account_id TEXT`,
  `ALTER TABLE submissions ADD COLUMN mod_reason TEXT`,
  `CREATE TABLE IF NOT EXISTS verify_tokens (hash TEXT PRIMARY KEY, account_id TEXT NOT NULL, expires TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  // Every approval decision (automatic or by a person), so it can be undone and counted. Mirrors the audit log.
  `CREATE TABLE IF NOT EXISTS moderation (id INTEGER PRIMARY KEY AUTOINCREMENT, object_type TEXT NOT NULL, object_id TEXT NOT NULL, account_id TEXT,
     decision TEXT NOT NULL, rule TEXT, reason TEXT, created_at TEXT NOT NULL, undone_at TEXT, undone_by TEXT)`,
  `CREATE INDEX IF NOT EXISTS moderation_day ON moderation(created_at)`,
  `CREATE INDEX IF NOT EXISTS moderation_obj ON moderation(object_type, object_id)`,
  // Daily totals of failed human checks (no addresses or personal details kept).
  `CREATE TABLE IF NOT EXISTS security_stats (day TEXT NOT NULL, kind TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, kind))`,
  `ALTER TABLE invoices ADD COLUMN account_id TEXT`,
  `ALTER TABLE accounts ADD COLUMN pw_hash TEXT`,
  `ALTER TABLE accounts ADD COLUMN pw_salt TEXT`,
  `ALTER TABLE accounts ADD COLUMN pw_temp INTEGER NOT NULL DEFAULT 0`,
  `ALTER TABLE accounts ADD COLUMN last_login TEXT`,
  `ALTER TABLE listings ADD COLUMN gallery TEXT`,         // JSON list of photo ids
  `ALTER TABLE listings ADD COLUMN logo_media_id TEXT`,
  `ALTER TABLE listings ADD COLUMN hours TEXT`,
  `ALTER TABLE listings ADD COLUMN videos TEXT`,          // JSON list of video links
  `ALTER TABLE listings ADD COLUMN products TEXT`,        // JSON list of {name, price, link}
  `ALTER TABLE listings ADD COLUMN reviews_url TEXT`,
  `UPDATE wall SET story='Got a monster buck and was featured in hunting magazines for it. He heads out every season with his dad and sister.' WHERE id='wall-ashton' AND story='Landed a monster of a fish and earned his certificate.'`,
  `ALTER TABLE media ADD COLUMN kind TEXT`,               // 'image' or 'video'
  `ALTER TABLE media ADD COLUMN chunks INTEGER`,          // videos: number of pieces in media_chunks
  `CREATE UNIQUE INDEX IF NOT EXISTS invoices_one_per_period ON invoices(account_id, period_start) WHERE account_id IS NOT NULL AND recurring=1`,
  // v22: page looks for Growth micro-sites, a short tagline, and terms the member agreed to.
  `ALTER TABLE listings ADD COLUMN template TEXT`,
  `ALTER TABLE listings ADD COLUMN theme TEXT`,
  `ALTER TABLE listings ADD COLUMN tagline TEXT`,
  `ALTER TABLE accounts ADD COLUMN terms_version TEXT`,
  // Claim forms can carry the password the owner chose (stored scrambled, never as typed).
  `ALTER TABLE submissions ADD COLUMN pw_hash TEXT`,
  `ALTER TABLE submissions ADD COLUMN pw_salt TEXT`,
  // Fix plan names saved by the old admin drop-down ("micro-site" IS the Growth plan).
  `UPDATE listings SET plan='growth' WHERE plan IN ('micro-site','microsite','Growth Micro-Site')`,
  `UPDATE listings SET plan='oos_growth' WHERE plan='out-of-state growth'`,
  `UPDATE listings SET plan='oos_starter' WHERE plan='out-of-state starter'`,
  // v22 corrections: where a business shows on the map (exact, area only, or no pin), sharing consent, policy acceptance, password reset.
  `ALTER TABLE listings ADD COLUMN map_pin TEXT`,
  `ALTER TABLE accounts ADD COLUMN social_ok INTEGER`,
  `ALTER TABLE accounts ADD COLUMN terms_at TEXT`,
  `CREATE TABLE IF NOT EXISTS reset_tokens (hash TEXT PRIMARY KEY, account_id TEXT NOT NULL, expires TEXT NOT NULL, used INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL)`,
  // v22 updated final: page style choices (font, button shape, photo layout, background photo) for Growth and Business of the Month pages.
  `ALTER TABLE listings ADD COLUMN style TEXT`,
  `CREATE TABLE IF NOT EXISTS sent_emails (id INTEGER PRIMARY KEY AUTOINCREMENT, who TEXT, to_addr TEXT, subject TEXT, kind TEXT, ok INTEGER, error TEXT, created_at TEXT NOT NULL)`,
  // v24: links, search page address, owner sections, drafts, where a listing came from, private complimentary pages.
  `ALTER TABLE listings ADD COLUMN links TEXT`,            // JSON list of extra public links (website and Facebook count too)
  `ALTER TABLE listings ADD COLUMN slug TEXT`,             // page address: /business/<slug>
  `CREATE UNIQUE INDEX IF NOT EXISTS listings_slug ON listings(slug) WHERE slug IS NOT NULL`,
  `ALTER TABLE listings ADD COLUMN services TEXT`,         // JSON list of {title, text}
  `ALTER TABLE listings ADD COLUMN faq TEXT`,              // JSON list of {q, a}
  `ALTER TABLE listings ADD COLUMN section_order TEXT`,    // JSON list of section names
  `ALTER TABLE listings ADD COLUMN seo_title TEXT`,
  `ALTER TABLE listings ADD COLUMN seo_desc TEXT`,
  `ALTER TABLE listings ADD COLUMN draft TEXT`,            // PRIVATE: saved-but-not-published changes from the admin
  `ALTER TABLE listings ADD COLUMN origin TEXT`,           // owner | admin | import
  `ALTER TABLE listings ADD COLUMN comp TEXT`,             // PRIVATE: complimentary page record (who granted it, when, limits, notes)
  `ALTER TABLE listings ADD COLUMN verified_at TEXT`,
  `UPDATE listings SET origin = CASE WHEN source='osm' THEN 'import' WHEN source='submitted' THEN 'owner' ELSE 'admin' END WHERE origin IS NULL`,
  // Founding spots are only TAKEN once billing starts (or Melissa grants one). The number someone tapped is saved as a request.
  `ALTER TABLE accounts ADD COLUMN founding_req INTEGER`,
  // Activity log: what changed, from what to what, why, and whether the client approved it.
  `ALTER TABLE audit_log ADD COLUMN changes TEXT`,
  `ALTER TABLE audit_log ADD COLUMN reason TEXT`,
  `ALTER TABLE audit_log ADD COLUMN client_ok INTEGER`,
  `ALTER TABLE audit_log ADD COLUMN panel TEXT`,
  `ALTER TABLE audit_log ADD COLUMN listing_id TEXT`,
  // Staff email alerts: each helper's own address and the kinds of alerts they get.
  `ALTER TABLE staff ADD COLUMN notify_email TEXT`,
  `ALTER TABLE staff ADD COLUMN notify_kinds TEXT`,
  // Saved trip boards for members.
  `CREATE TABLE IF NOT EXISTS trips (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, name TEXT NOT NULL, items TEXT NOT NULL DEFAULT '[]', share TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS trips_acct ON trips(account_id)`,
  // Preview links for drafts (short-lived).
  `CREATE TABLE IF NOT EXISTS previews (token TEXT PRIMARY KEY, listing_id TEXT NOT NULL, data TEXT NOT NULL, expires TEXT NOT NULL)`,
  // The two retired drawn patterns move to the closest choice. (Barnwood, pine and dark wood stay: they are real wood photos now.)
  `UPDATE listings SET style=replace(style,'"bg":"paper"','"bg":"sand"') WHERE style LIKE '%"bg":"paper"%'`,
  `UPDATE listings SET style=replace(style,'"bg":"topo"','"bg":"forest"') WHERE style LIKE '%"bg":"topo"%'`,
  // ----- v27.1 (Dec 13, 2026, Section 21.M): Community Feed, threaded replies, follows, blocks, adult messaging, business messaging -----
  // Every change here is undone by docs/v27.1-rollback.sql (back up the database first).
  `ALTER TABLE accounts ADD COLUMN adult INTEGER`,                                  // 1 = adult (18+ confirmed at sign-up), 0 = minor-designated, NULL = not confirmed
  `ALTER TABLE accounts ADD COLUMN handle TEXT`,                                    // @name used for profiles and mentions
  `CREATE UNIQUE INDEX IF NOT EXISTS accounts_handle ON accounts(handle) WHERE handle IS NOT NULL`,
  `ALTER TABLE accounts ADD COLUMN bio TEXT`,
  `ALTER TABLE accounts ADD COLUMN dm_privacy TEXT NOT NULL DEFAULT 'approved'`,    // nobody | approved | verified
  `ALTER TABLE accounts ADD COLUMN notify_prefs TEXT`,                              // JSON: replies, mentions, follows, reactions, messages, requests
  `ALTER TABLE accounts ADD COLUMN approve_follows INTEGER NOT NULL DEFAULT 0`,     // 1 = new followers wait for approval
  `ALTER TABLE accounts ADD COLUMN dm_suspended INTEGER NOT NULL DEFAULT 0`,        // moderation: this account may not send messages
  `ALTER TABLE posts ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public'`,         // public | followers
  `ALTER TABLE posts ADD COLUMN category TEXT`,
  `ALTER TABLE posts ADD COLUMN place TEXT`,                                        // broad public place the member typed (never a GPS point)
  `ALTER TABLE posts ADD COLUMN as_listing TEXT`,                                   // business/creator/podcast page the post is published as
  `ALTER TABLE posts ADD COLUMN edited_at TEXT`,
  `ALTER TABLE posts ADD COLUMN deleted_at TEXT`,
  `CREATE INDEX IF NOT EXISTS posts_feed ON posts(status, created_at)`,
  `CREATE INDEX IF NOT EXISTS posts_acct ON posts(account_id, created_at)`,
  `ALTER TABLE post_comments ADD COLUMN parent_id TEXT`,                            // threaded reply: the comment it answers (one level)
  `ALTER TABLE post_comments ADD COLUMN edited_at TEXT`,
  `ALTER TABLE post_comments ADD COLUMN deleted_at TEXT`,
  `CREATE TABLE IF NOT EXISTS content_edits (id INTEGER PRIMARY KEY AUTOINCREMENT, object_type TEXT NOT NULL, object_id TEXT NOT NULL, account_id TEXT,
     old_body TEXT, new_body TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS content_edits_obj ON content_edits(object_type, object_id)`,
  `CREATE TABLE IF NOT EXISTS post_reactions (post_id TEXT NOT NULL, account_id TEXT NOT NULL, kind TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (post_id, account_id))`,
  `INSERT OR IGNORE INTO post_reactions (post_id, account_id, kind, created_at) SELECT post_id, account_id, 'like', created_at FROM post_likes`,
  `CREATE TABLE IF NOT EXISTS post_shares (id TEXT PRIMARY KEY, post_id TEXT NOT NULL, account_id TEXT, how TEXT, created_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS post_shares_post ON post_shares(post_id)`,
  `CREATE TABLE IF NOT EXISTS follows (follower_id TEXT NOT NULL, followee_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL, PRIMARY KEY (follower_id, followee_id))`,
  `CREATE INDEX IF NOT EXISTS follows_followee ON follows(followee_id, status)`,
  `CREATE TABLE IF NOT EXISTS blocks (blocker_id TEXT NOT NULL, blocked_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (blocker_id, blocked_id))`,
  `CREATE INDEX IF NOT EXISTS blocks_blocked ON blocks(blocked_id)`,
  `CREATE TABLE IF NOT EXISTS mutes (muter_id TEXT NOT NULL, muted_id TEXT NOT NULL, created_at TEXT NOT NULL, PRIMARY KEY (muter_id, muted_id))`,
  `ALTER TABLE notifications ADD COLUMN kind TEXT`,
  `ALTER TABLE notifications ADD COLUMN actor_id TEXT`,
  `ALTER TABLE notifications ADD COLUMN dedupe TEXT`,                               // same event twice (a retry) never makes two notices
  `CREATE UNIQUE INDEX IF NOT EXISTS notif_dedupe ON notifications(dedupe) WHERE dedupe IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS conversations (id TEXT PRIMARY KEY, kind TEXT NOT NULL, listing_id TEXT, status TEXT NOT NULL, requested_by TEXT,
     pair_key TEXT, created_at TEXT NOT NULL, last_at TEXT NOT NULL)`,                 // kind dm | business; status request | active | declined
  `CREATE UNIQUE INDEX IF NOT EXISTS conv_pair ON conversations(pair_key) WHERE pair_key IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS conversation_members (conv_id TEXT NOT NULL, account_id TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member',
     last_read_at TEXT, muted INTEGER NOT NULL DEFAULT 0, hidden_at TEXT, joined_at TEXT NOT NULL, PRIMARY KEY (conv_id, account_id))`,
  `CREATE INDEX IF NOT EXISTS conv_members_acct ON conversation_members(account_id)`,
  `CREATE TABLE IF NOT EXISTS messages (id TEXT PRIMARY KEY, conv_id TEXT NOT NULL, sender_id TEXT NOT NULL, as_business INTEGER NOT NULL DEFAULT 0,
     body TEXT NOT NULL, auto TEXT, topic TEXT, spam_score INTEGER NOT NULL DEFAULT 0, link_warning TEXT, status TEXT NOT NULL DEFAULT 'sent',
     client_key TEXT, created_at TEXT NOT NULL, removed_at TEXT, removed_by TEXT)`,
  `CREATE INDEX IF NOT EXISTS messages_conv ON messages(conv_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS messages_sender ON messages(sender_id, created_at)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS messages_retry ON messages(sender_id, client_key) WHERE client_key IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS biz_messaging (listing_id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 0, greeting TEXT, away TEXT, away_mode TEXT NOT NULL DEFAULT 'hours',
     hours TEXT, menu TEXT, buttons TEXT, updated_at TEXT, updated_by TEXT)`,
  `ALTER TABLE reports ADD COLUMN reported_account TEXT`,
  `ALTER TABLE reports ADD COLUMN evidence TEXT`,                                   // frozen copy kept for moderators even if the item is edited, deleted or hidden
  `ALTER TABLE reports ADD COLUMN note TEXT`,
  `ALTER TABLE reports ADD COLUMN resolved_by TEXT`,
  `ALTER TABLE reports ADD COLUMN outcome TEXT`,
  `CREATE TABLE IF NOT EXISTS mod_warnings (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, reason TEXT NOT NULL, note TEXT, report_id TEXT, who TEXT, created_at TEXT NOT NULL, seen_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS appeals (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, object_type TEXT NOT NULL, object_id TEXT NOT NULL, text TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'open', decision_note TEXT, decided_by TEXT, created_at TEXT NOT NULL, decided_at TEXT)`,
  // Everyone who signed up already confirmed they were 18 or older (the sign-up form required it), so they are marked adult.
  // Accounts made by the admin without a sign-up stay "not confirmed" until the owner marks them.
  `UPDATE accounts SET adult=1 WHERE adult IS NULL AND pw_hash IS NOT NULL AND terms_version IS NOT NULL`,
  // Melissa (Dec 13): members may join right away, but a person reviews each new member before they can post, reply or send messages.
  `ALTER TABLE accounts ADD COLUMN reviewed_at TEXT`,
  `ALTER TABLE accounts ADD COLUMN reviewed_by TEXT`,
  // ----- v27.1 part 2 (Dec 13, 2026): every remaining instruction in Sections 16-21 -----
  `ALTER TABLE listings ADD COLUMN merged_into TEXT`,
  `ALTER TABLE listings ADD COLUMN dedupe_key TEXT`,
  `CREATE TABLE IF NOT EXISTS listing_aliases (old_id TEXT PRIMARY KEY, old_slug TEXT, new_id TEXT NOT NULL, merged_at TEXT NOT NULL, who TEXT)`,
  `CREATE TABLE IF NOT EXISTS listing_backups (id INTEGER PRIMARY KEY AUTOINCREMENT, listing_id TEXT NOT NULL, data TEXT NOT NULL, why TEXT, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS badges (id TEXT PRIMARY KEY, account_id TEXT NOT NULL, kind TEXT NOT NULL, label TEXT, verified INTEGER NOT NULL DEFAULT 0,
     starts TEXT, ends TEXT, status TEXT NOT NULL DEFAULT 'active', source TEXT, created_by TEXT, created_at TEXT NOT NULL, updated_at TEXT)`,
  `CREATE INDEX IF NOT EXISTS badges_acct ON badges(account_id, status)`,
  `ALTER TABLE accounts ADD COLUMN veteran_self INTEGER NOT NULL DEFAULT 0`,
  `CREATE TABLE IF NOT EXISTS veterans_wall (id TEXT PRIMARY KEY, kind TEXT NOT NULL, display_name TEXT NOT NULL, branch TEXT, era TEXT, tribute TEXT,
     consent INTEGER NOT NULL DEFAULT 0, submitter_name TEXT, submitter_email TEXT, relationship TEXT, account_id TEXT,
     status TEXT NOT NULL DEFAULT 'pending', reviewed_by TEXT, reviewed_at TEXT, admin_note TEXT, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS campaigns (id TEXT PRIMARY KEY, ref TEXT UNIQUE NOT NULL, listing_id TEXT, account_id TEXT, advertiser TEXT NOT NULL,
     contact_name TEXT, email TEXT, placement TEXT NOT NULL, county TEXT, category TEXT, platforms TEXT, starts TEXT, ends TEXT,
     price_text TEXT, price_cents INTEGER, comp INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'submitted', headline TEXT, blurb TEXT,
     creative TEXT, video_url TEXT, dest_url TEXT, license TEXT, notes TEXT, private_notes TEXT, invoice_status TEXT, invoice_id TEXT,
     impressions INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0, history TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS campaigns_status ON campaigns(status, placement, starts)`,
  `CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, to_addr TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL,
     dedupe TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'queued', tries INTEGER NOT NULL DEFAULT 0, last_error TEXT, last_attempt TEXT, next_attempt TEXT,
     created_at TEXT NOT NULL, sent_at TEXT)`,
  `CREATE TABLE IF NOT EXISTS ai_calls (id INTEGER PRIMARY KEY AUTOINCREMENT, helper TEXT NOT NULL, account_id TEXT, who TEXT, provider TEXT, model TEXT,
     input_chars INTEGER, output_chars INTEGER, ms INTEGER, ok INTEGER, error TEXT, created_at TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS ai_drafts (id TEXT PRIMARY KEY, helper TEXT NOT NULL, object_type TEXT, object_id TEXT, title TEXT, draft TEXT NOT NULL,
     score REAL, status TEXT NOT NULL DEFAULT 'waiting', created_at TEXT NOT NULL, decided_by TEXT, decided_at TEXT, decision_note TEXT)`,
  `CREATE INDEX IF NOT EXISTS ai_drafts_status ON ai_drafts(status, helper)`,
  `ALTER TABLE submissions ADD COLUMN private_note TEXT`,
  `ALTER TABLE submissions ADD COLUMN flag TEXT`,
  `ALTER TABLE reset_tokens ADD COLUMN used_at TEXT`,
  `ALTER TABLE reset_tokens ADD COLUMN ip_hash TEXT`,
];
// Run after the starter data (so they also apply on a brand-new database).
export const AFTER_SEED = [
  // Starting designs for the two partner pages (only if nothing was chosen yet; changeable any time in the admin).
  `UPDATE listings SET template='northwoods', theme='blaze', style='{"font":"northwoods","corner":"moderate","bstyle":"solid","bg":"barnwood","card":"soft","space":"roomy","photos":"slide","bgPhoto":null,"focus":50}' WHERE id='wo-critters' AND template IS NULL AND style IS NULL`,
  `UPDATE listings SET template='lakeshore', theme='navy', style='{"font":"lakeshore","corner":"rounded","bstyle":"solid","bg":"lake","card":"soft","space":"roomy","photos":"slide","bgPhoto":null,"focus":50}' WHERE id='wo-716reaper' AND template IS NULL AND style IS NULL`,
  // Critters is complimentary but is not a Founding Partner (Melissa, Nov 30, 2026). Runs once, so a later choice in the admin sticks.
  `UPDATE listings SET founding=0, founding_rate=NULL, founding_since=NULL WHERE id='wo-critters' AND NOT EXISTS (SELECT 1 FROM meta WHERE k='critters_not_founding')`,
  `UPDATE accounts SET founding=0, founding_no=NULL, founding_rate_cents=NULL, notes='Complimentary during the launch phase. Not a Founding Partner. Not claimed yet: the owner can claim it.' WHERE id='ac-critters' AND NOT EXISTS (SELECT 1 FROM meta WHERE k='critters_not_founding')`,
  `INSERT OR IGNORE INTO meta (k,v) VALUES ('critters_not_founding','1')`,
  // v27.1: accounts that existed before member review (including the starter accounts) count as already reviewed. Runs once.
  `UPDATE accounts SET reviewed_at=created_at, reviewed_by='before v27.1' WHERE reviewed_at IS NULL AND NOT EXISTS (SELECT 1 FROM meta WHERE k='v271_reviewed_backfill')`,
  `INSERT OR IGNORE INTO meta (k,v) VALUES ('v271_reviewed_backfill','1')`,
];

// Looks a Growth business can pick for its micro-site, and the accent colors. Pure page styling: no code from businesses runs.
export const TEMPLATES = {
  lodge: 'Lodge', lakeshore: 'Lakeshore', blaze: 'Blaze', northwoods: 'Northwoods', clean: 'Clean & simple', bigphoto: 'Big photo',
  sunrise: 'Golden Hour', trailhead: 'Field Guide', supperclub: 'Supper Club', mainstreet: 'Main Street',
};
export const THEMES = {
  forest: '#1f3a2b', pine: '#2f5d3a', camo: '#5b6b3a', blaze: '#e8641b', navy: '#1d3557', lake: '#1f6fa8', walleye: '#c99a2e', cherry: '#b3262e',
  bark: '#7a4b2a', charcoal: '#2b2f2c', black: '#111111', gold: '#b8902a',
  slate: '#4a5a6a', plum: '#6b3f8a', teal: '#16807a', // older choices kept so saved pages don't break
};

// Page style choices. Only these words are ever saved, so no code or outside styling can get in.
export const STYLE_OPTIONS = {
  // 10 font pairings (heading + body). Editorial and Supper club added Nov 30, 2026.
  font: ['modern', 'outdoor', 'rugged', 'classic', 'clean', 'northwoods', 'lakeshore', 'heritage', 'editorial', 'supper'],
  corner: ['moderate', 'square', 'rounded'],
  bstyle: ['solid', 'outline', 'soft', 'ghost'],
  // Plain colors, the owner's own photo, and real wood (photographs of real boards, Nov 30, 2026).
  bg: ['solid', 'photo', 'sand', 'slate', 'forest', 'lake', 'light', 'dark', 'barnwood', 'rustic', 'pine', 'darkwood', 'reclaimed'],
  card: ['soft', 'outline', 'flat'],
  space: ['roomy', 'compact'],
  photos: ['slide', 'grid'],
};
// Business of the Month gets its own page for the month with up to 10 products (Melissa, Nov 21, 2026).
export const BOTM_PRODUCTS = 10;
export function cleanStyle(v, gallery = []) {
  let o = v; if (typeof o === 'string') { try { o = JSON.parse(o); } catch { o = {}; } }
  if (!o || typeof o !== 'object') o = {};
  if (o.bg === 'paper') o.bg = 'sand';
  if (o.bg === 'topo') o.bg = 'forest';
  const out = {};
  for (const [k, list] of Object.entries(STYLE_OPTIONS)) out[k] = list.includes(o[k]) ? o[k] : list[0];
  // The background photo must be one of the business's own gallery photos.
  out.bgPhoto = out.bg === 'photo' && /^m_[a-z0-9]{12}$/.test(o.bgPhoto || '') && gallery.includes(o.bgPhoto) ? o.bgPhoto : (out.bg === 'photo' && gallery[0]) || null;
  if (out.bg === 'photo' && !out.bgPhoto) out.bg = 'solid';
  // Where the photo is centered (0-100), so the crop can be adjusted without replacing the photo.
  out.focus = Math.max(0, Math.min(100, Math.round(Number(o.focus)))) || 50;
  return JSON.stringify(out);
}
// ---------- plans and account types (Melissa approved Nov 5–6, 2026) ----------
export const ACCOUNT_TYPES = {
  business:   { prefix: 'B', label: 'Businesses' },
  outofstate: { prefix: 'O', label: 'Out-of-state' },
  nonprofit:  { prefix: 'N', label: 'Nonprofits & clubs' },
  member:     { prefix: 'M', label: 'Members' },
  creator:    { prefix: 'C', label: 'Creators' },
  podcast:    { prefix: 'P', label: 'Podcasts' },
};
// cents = regular monthly price. founder = founding partner monthly price (Wisconsin only, locked for life).
export const PLANS = {
  // V28 LOCKED PLAN TABLE (contract Section 9 + Dec 13 Shop addendum). The ONE plan configuration: Pricing, Signup,
  // owner dashboards, editor limits, admin and the server all read this object (owner overrides from Admin are applied on top).
  // cents = regular monthly price; founder = Founding Partner monthly; yearFounder / yearRegular = yearly prices (null = not offered/not published).
  // gallery = photos besides the logo; total = most pictures including the logo; links = general links; products = included product/service cards.
  // addonCents/addonYear/addonMax = extra Shop product cards (Starter: none included, up to 2 add-ons; Growth: 5 included + up to 3 add-ons).
  free:         { name: 'Free Listing', short: 'Free', cents: 0, gallery: 0, total: 0, videos: 0, products: 0, links: 0, page: 'none', logo: false, icon: true,
                  who: 'Any Wisconsin outdoor business, shop, cabin or restaurant', founderEligible: false },
  starter:      { name: 'Wisconsin Starter', short: 'Starter', cents: 900, founder: 500, yearFounder: 5000, yearRegular: null, gallery: 5, total: 6, videos: 0, products: 0, links: 3, page: 'panel', logo: true,
                  addonCents: 400, addonYear: 4000, addonMax: 2, who: 'Wisconsin businesses that want their logo, photos, links and hours', founderEligible: true },
  growth:       { name: 'Wisconsin Growth', short: 'Growth', cents: 2500, founder: 1500, yearFounder: 15000, yearRegular: null, gallery: 10, total: 11, videos: 1, products: 5, links: 5, page: 'site', style: true, logo: true,
                  addonCents: 300, addonYear: 3000, addonMax: 3, who: 'Wisconsin businesses that want a full customizable micro-site', founderEligible: true },
  oos_starter:  { name: 'Out-of-State Starter', short: 'OOS Starter', cents: 1800, yearRegular: 18000, gallery: 5, total: 6, videos: 0, products: 0, links: 3, page: 'panel', logo: true,
                  addonCents: 400, addonYear: 4000, addonMax: 2, who: 'Businesses outside Wisconsin that serve Wisconsin outdoors people', founderEligible: false },
  oos_growth:   { name: 'Out-of-State Growth', short: 'OOS Growth', cents: 5000, yearRegular: 50000, gallery: 10, total: 11, videos: 1, products: 5, links: 5, page: 'site', style: true, logo: true,
                  addonCents: 300, addonYear: 3000, addonMax: 3, who: 'Out-of-state businesses that want a full micro-site', founderEligible: false },
  // Four images in all: one logo plus up to three photos (existing nonprofit rule, unchanged).
  nonprofit:    { name: 'Nonprofit / Club', short: 'Nonprofit', cents: 0, gallery: 3, total: 4, videos: 1, products: 0, links: 3, page: 'panel', logo: true, founderEligible: false },
  member:       { name: 'Community Member', short: 'Member', cents: 0 },
  // Creator/Podcast use the same price levels as Wisconsin business plans (keys kept so existing records keep working).
  creator:      { name: 'Creator Starter', short: 'Creator Starter', cents: 900, founder: 500, yearFounder: 5000, yearRegular: 9000, gallery: 5, total: 6, videos: 0, products: 0, links: 3, page: 'profile', logo: true,
                  addonCents: 400, addonYear: 4000, addonMax: 2, who: 'Wisconsin outdoor creators who want a profile', founderEligible: true },
  creator_plus: { name: 'Creator Growth', short: 'Creator Growth', cents: 2500, founder: 1500, yearFounder: 15000, yearRegular: 25000, gallery: 10, total: 11, videos: 1, products: 5, links: 7, page: 'site', style: true, logo: true,
                  addonCents: 300, addonYear: 3000, addonMax: 3, who: 'Creators who want a customizable micro-site, a featured video and merch links', founderEligible: true },
  podcast:      { name: 'Podcast Starter', short: 'Podcast Starter', cents: 900, founder: 500, yearFounder: 5000, yearRegular: 9000, gallery: 5, total: 6, videos: 0, products: 0, links: 3, page: 'profile', logo: true,
                  addonCents: 400, addonYear: 4000, addonMax: 2, who: 'Wisconsin outdoor podcasts that want a profile', founderEligible: true },
  podcast_plus: { name: 'Podcast Growth', short: 'Podcast Growth', cents: 2500, founder: 1500, yearFounder: 15000, yearRegular: 25000, gallery: 10, total: 11, videos: 1, products: 5, links: 7, page: 'site', style: true, logo: true,
                  addonCents: 300, addonYear: 3000, addonMax: 3, who: 'Podcasts that want a micro-site, a featured episode and merch links', founderEligible: true },
};
// Business of the Month: its own page for the month with up to 10 products, whatever plan it is on.
export const BOTM_LIMITS = { gallery: 10, total: 11, videos: 1, products: 10, links: 5, page: 'site', style: true };


// Turns the plan name typed on the sign-up form ("Starter Listing", "Out-of-State Growth", ...) into a plan key.
export function planKey(text, type) {
  const t = String(text || '').toLowerCase();
  if (/out.?of.?state/.test(t)) return /growth/.test(t) ? 'oos_growth' : 'oos_starter';
  if (/growth|micro/.test(t)) return 'growth';
  if (/starter/.test(t)) return 'starter';
  if (/podcast/.test(t)) return /plus/.test(t) ? 'podcast_plus' : 'podcast';
  if (/creator/.test(t)) return /plus/.test(t) ? 'creator_plus' : 'creator';
  if (type === 'nonprofit' || /nonprofit|club/.test(t)) return 'nonprofit';
  if (type === 'member' || /member|community/.test(t)) return 'member';
  return 'free';
}

// Next permanent number for a type, e.g. WO-B-0007. One database statement, so two sign-ups never get the same number.
export async function nextNumber(db, type) {
  const pre = (ACCOUNT_TYPES[type] || ACCOUNT_TYPES.business).prefix;
  const row = await db.prepare(`INSERT INTO counters (k,n) VALUES (?,1) ON CONFLICT(k) DO UPDATE SET n=n+1 RETURNING n`).bind(pre).first();
  return `WO-${pre}-${String(row.n).padStart(4, '0')}`;
}

export async function createAccount(db, a) {
  const n = nowIso(), id = randomId('ac-', 10);
  const type = ACCOUNT_TYPES[a.type] ? a.type : 'business';
  const number = await nextNumber(db, type);
  const plan = PLANS[a.plan] ? a.plan : 'free';
  const price = a.price_cents != null ? a.price_cents : PLANS[plan].cents;
  const billing = a.billing || (price > 0 ? 'paid' : 'free');
  await db.prepare(`INSERT INTO accounts (id,number,type,name,email,phone,town,county,listing_id,plan,billing,price_cents,status,notes,history,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(id, number, type, clean(a.name, 160) || 'Unnamed', isEmail(a.email) ? a.email : null,
    clean(a.phone, 40) || null, clean(a.town, 80) || null, clean(a.county, 60) || null, a.listing_id || null, plan, billing, price,
    a.status || 'active', clean(a.notes, 2000) || null, JSON.stringify([{ at: n, what: a.how || 'created' }]), n, n).run();
  return { id, number };
}

export async function isBlocked(db, ...emails) {
  const list = emails.map((e) => String(e || '').toLowerCase().trim()).filter(Boolean);
  if (!list.length) return false;
  const all = list.concat(list.filter((e) => e.includes('@')).map((e) => '@' + e.split('@')[1])); // v27.1: '@domain' entries block a whole domain
  const row = await db.prepare(`SELECT 1 FROM blocklist WHERE email IN (${all.map(() => '?').join(',')}) LIMIT 1`).bind(...all).first();
  return !!row;
}

export function parseCents(text) {
  const m = String(text || '').replace(/,/g, '').match(/\$?\s*(\d+(?:\.\d{1,2})?)/);
  return m ? Math.round(Number(m[1]) * 100) : 0;
}


// Founding Partner spots: only Wisconsin businesses, creators and podcasts on a PAID plan count.
// Free, complimentary (comped), never-charge, out-of-state and nonprofit accounts never use one of the 50 spots.
export const FOUNDING_WHERE = `founding=1 AND status!='deleted' AND type IN ('business','creator','podcast') AND billing NOT IN ('comped','free','never')`;
export const foundingEligible = (a) => !!a && ['business', 'creator', 'podcast'].includes(a.type) && !['comped', 'free', 'never'].includes(a.billing) && (PLANS[a.plan]?.cents || 0) > 0 && !String(a.plan || '').startsWith('oos');

export const DEFAULT_SETTINGS = {
  founding_cap: '50',
  botw_price: '$25 per week',   // Melissa approved Nov 5, 2026. Changeable in admin Settings.
  botm_price: '$75 per month',
  venmo_handle: '@MelissaPopp88',
  hold_days: '3',
  // Other prices shown on the Advertise page (approved Nov 6, 2026). Changeable in Settings.
  price_carousel: '$15 per month (up to 6 businesses)',
  price_sponsor: '$25 per month',
  price_fbpost: '$25 per post',
  price_setup: '$49 one time (optional)',
  price_design: '$25 per 30 minutes',
  invoice_days_before: '7',     // monthly invoices are made this many days before the due date
  grace_days: '15',             // an unpaid invoice shows as Late this many days after it was due
  terms_version: '2026-11-21',  // change this date in Settings when the Terms change: members see a notice the next time they visit
  // Approval automation (v26). Everything starts OFF: every submission follows normal review until Melissa turns a switch on.
  auto_master: '0', auto_events: '0', auto_comments: '0', auto_replies: '0', auto_posts: '0', auto_imports: '0',
  // v27.1 (21.M): each part can be paused on its own. messaging_kill stops ALL new messages at once (records are kept).
  feature_feed: '1', feature_dm: '1', feature_bizmsg: '1', messaging_kill: '0',
  dm_require_verified: '1',      // new members can send private messages only after a person reviews them (or their email is confirmed)
  feed_require_verified: '1',    // new members can post, comment or reply only after a person reviews them (or their email is confirmed)
  ai_business_replies: '0',      // automatic AI replies for businesses: OFF until Melissa approves sources, wording, limits and testing
  dm_per_minute: '12', dm_per_day: '300', dm_new_per_day: '15', photo_quota_day: '40',
  // v27.1 part 2: AI helpers (Section 21.E / 21.L). ai_kill stops every AI call at once. Drafts are never published without a person.
  ai_enabled: '1', ai_kill: '0', ai_daily_cap: '400', ai_user_daily: '15', ai_member_helpers: '1',
  // Importer (20.D): nightly, off-peak, one county per night; a circuit breaker pauses it after repeated failures.
  import_schedule: 'nightly',
  // Optional Video Showcase (Section 14) stays "coming soon" until Melissa turns it on.
  video_showcase: '0',
  catalog_overrides: '{}',
};

export const SEASON_EVENTS = [["dnr26-archery", "Archery & crossbow deer season", "2026-09-12", "2027-01-03", "Hunting", "unknown", "License required", "Statewide archery and crossbow deer season. No bucks during antlerless-only hunts. Metro sub-units and counties with an extended archery season run through Jan. 31, 2027.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-archery-ext", "Extended archery & crossbow (metro sub-units & extended counties) ends", "2027-01-31", "2027-01-31", "Hunting", "unknown", "License required", "Last day of the extended archery and crossbow deer season in metro sub-units and counties with an extended season.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-disabled-gun", "Gun deer hunt for hunters with disabilities", "2026-10-03", "2026-10-11", "Hunting", "unknown", "License required", "Not statewide: only on enrolled properties.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-youth-gun", "Youth & disabled gun deer hunt", "2026-10-10", "2026-10-11", "Hunting", "unknown", "License required", "Youth gun deer hunt weekend.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-gun9", "Nine-day gun deer season (opens Saturday, Nov. 21)", "2026-11-21", "2026-11-29", "Hunting", "unknown", "License required", "Wisconsin's nine-day gun deer season runs Saturday, Nov. 21 through Sunday, Nov. 29, 2026. Register your deer by 5 p.m. the day after you recover it. Wear blaze orange or pink, and be safe out there.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-metro-gun", "Gun deer season in metro sub-units", "2026-11-21", "2026-12-09", "Hunting", "unknown", "License required", "Gun deer season in metro sub-units only runs Nov. 21 – Dec. 9.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-muzzle", "Muzzleloader deer season", "2026-11-30", "2026-12-09", "Hunting", "unknown", "License required", "Statewide muzzleloader deer season.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-dec4", "December 4-day antlerless-only hunt", "2026-12-10", "2026-12-13", "Hunting", "unknown", "License required", "Antlerless-only gun hunt (check which zones and counties take part).", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-holiday", "Antlerless-only holiday hunt (select Farmland Zone 2 counties)", "2026-12-24", "2027-01-01", "Hunting", "unknown", "License required", "Only in select Farmland Zone 2 counties.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-fallturkey", "Fall turkey season", "2026-09-12", "2027-01-03", "Hunting", "unknown", "License required", "Statewide fall wild turkey season.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-pheasant", "Pheasant season", "2026-10-17", "2027-01-03", "Hunting", "unknown", "License required", "Statewide. Opens at 9 a.m. on Oct. 17.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-grouseA", "Ruffed grouse season (Zone A)", "2026-09-12", "2027-01-03", "Hunting", "unknown", "License required", "Ruffed grouse, Zone A.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-grouseB", "Ruffed grouse season (Zone B)", "2026-10-17", "2026-12-08", "Hunting", "unknown", "License required", "Ruffed grouse, Zone B.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-squirrel", "Squirrel season (gray and fox)", "2026-09-12", "2027-02-28", "Hunting", "unknown", "License required", "Statewide.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-rabbitN", "Cottontail rabbit season (Northern zone)", "2026-09-12", "2027-02-28", "Hunting", "unknown", "License required", "Northern zone. (Southern zone: Oct. 17 at 9 a.m. – Feb. 28.)", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-rabbitS", "Cottontail rabbit season (Southern zone)", "2026-10-17", "2027-02-28", "Hunting", "unknown", "License required", "Southern zone. Opens at 9 a.m.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-crow", "Crow season", "2026-11-21", "2027-03-24", "Hunting", "unknown", "License required", "Statewide crow season.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-fox", "Fox & raccoon hunting and trapping, coyote trapping", "2026-10-17", "2027-02-15", "Hunting", "unknown", "License required", "Red and gray fox (hunting and trapping), resident raccoon (hunting and trapping) and coyote trapping. Coyote hunting is open year-round. Nonresident raccoon opens Oct. 31.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-bobcat1", "Bobcat season, period 1", "2026-10-17", "2026-12-25", "Hunting", "unknown", "Permit required", "Bobcat hunting and trapping, period 1.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-bobcat2", "Bobcat season, period 2", "2026-12-26", "2027-01-31", "Hunting", "unknown", "Permit required", "Bobcat hunting and trapping, period 2.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-duckN", "Duck season (Northern zone)", "2026-09-26", "2026-11-24", "Hunting", "unknown", "License required", "Northern duck zone. Coot season matches the duck season.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-duckS1", "Duck season (Southern zone, first split)", "2026-10-03", "2026-10-11", "Hunting", "unknown", "License required", "Southern duck zone, first split.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-duckS2", "Duck season (Southern zone, second split)", "2026-10-17", "2026-12-06", "Hunting", "unknown", "License required", "Southern duck zone, second split.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-duckOW", "Duck season (Open Water zone)", "2026-10-17", "2026-12-15", "Hunting", "unknown", "License required", "Open water duck zone.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-gooseN", "Goose season (Northern zone)", "2026-09-16", "2026-12-16", "Hunting", "unknown", "License required", "Northern goose zone.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-gooseS3", "Goose season (Southern zone, late split)", "2026-12-19", "2027-01-02", "Hunting", "unknown", "License required", "Southern goose zone, late split. (Earlier splits: Sept. 16 – Oct. 11 and Oct. 17 – Dec. 6.)", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-gooseS2", "Goose season (Southern zone, second split)", "2026-10-17", "2026-12-06", "Hunting", "unknown", "License required", "Southern goose zone, second split.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-gooseM", "Goose season (Mississippi zone)", "2026-10-17", "2027-01-05", "Hunting", "unknown", "License required", "Mississippi River goose zone, second split. (First split: Oct. 3 – 11.)", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-dove", "Mourning dove season", "2026-09-01", "2026-11-29", "Hunting", "unknown", "License required", "Statewide.", "https://dnr.wisconsin.gov/topic/hunt/dates"], ["dnr26-musky", "Last day of inland musky harvest season", "2026-12-31", "2026-12-31", "Fishing", "unknown", "License required", "Statewide inland musky harvest season runs May 2 – Dec. 31, 2026.", "https://dnr.wisconsin.gov/topic/fishing/seasons"], ["dnr27-firsthike", "First Day Hikes at Wisconsin state parks", "2027-01-01", "2027-01-01", "Parks", "unknown", "Check the park", "Start the year outside. First Day Hikes happen every Jan. 1 at Wisconsin state parks, forests, trails and recreation areas. Check the DNR events calendar for the park near you.", "https://dnr.wisconsin.gov/topic/parks/events"], ["dnr27-freefishW", "Winter Free Fishing Weekend", "2027-01-16", "2027-01-17", "Fishing", "free", null, "Fish anywhere in Wisconsin without a fishing license or trout/salmon stamp. All other fishing rules still apply. A great weekend to take someone ice fishing for the first time.", "https://dnr.wisconsin.gov/topic/fishing/anglereducation/freefishingweekend.html"], ["dnr27-sturgeon", "Lake Winnebago System sturgeon spearing season", "2027-02-13", "2027-02-28", "Fishing", "unknown", "Spearing license required", "Sturgeon spearing on the Winnebago System begins Feb. 13, 2027 and lasts 16 days or until harvest caps are met.", "https://dnr.wisconsin.gov/topic/fishing/sturgeon/WinnSysSturgeonSpear.html"], ["dnr27-inlandclose", "Inland gamefish season ends", "2027-03-07", "2027-03-07", "Fishing", "unknown", "License required", "Last day of the 2026-27 general inland season (walleye, northern pike and bass harvest on most inland waters). Bass catch-and-release is open at other times.", "https://dnr.wisconsin.gov/topic/fishing/seasons"], ["dnr27-opener", "Wisconsin inland fishing opener (first Saturday in May)", "2027-05-01", "2027-05-01", "Fishing", "unknown", "License required", "The general inland fishing season opens the first Saturday in May. Check the 2027-28 fishing regulations for exact rules on your water.", "https://dnr.wisconsin.gov/topic/fishing/seasons"], ["dnr27-freefishS", "Summer Free Fishing Weekend", "2027-06-05", "2027-06-06", "Fishing", "free", null, "Fish anywhere in Wisconsin without a fishing license or trout/salmon stamp. All other fishing rules still apply.", "https://dnr.wisconsin.gov/topic/fishing/anglereducation/freefishingweekend.html"]];
// [id, title, startDate, endDate, category, admission, priceText, description, sourceUrl] — dates checked against the Wisconsin DNR (Nov 19, 2026).

// Ready-made forum topics so every board has places to talk (members can still start new ones).
export const FORUM_STARTERS = {
  fishing: ['Fishing reports: what\'s biting this week?', 'Lures, rigs and tackle talk', 'New to fishing? Ask anything here'],
  hunting: ['Deer season: stories, photos and questions', 'Turkey, waterfowl and small game', 'Public land tips (no exact secret spots needed)'],
  camping: ['Favorite campgrounds and why', 'Hiking and trail recommendations', 'Camping with kids and dogs'],
  atv: ['ATV / UTV trail conditions by county', 'Ride meetups and group rides'],
  snow: ['Snowmobile trail reports by county', 'Snowmobile clubs and events'],
  ice: ['Ice thickness reports: always check before you go', 'Ice fishing gear and shanties'],
  conservation: ['Clean-ups, habitat work and volunteer days', 'Invasive species and what to watch for'],
  events: ['Upcoming tournaments, fundraisers and meetups', 'Kids fishing days and learn-to-hunt events'],
  veterans: ['Veterans outdoor outings and programs', 'Thank a veteran: share their outdoor story'],
  kids: ['Getting kids outdoors: ideas and first catches', 'Family-friendly spots around Wisconsin'],
  adaptive: ['Accessible fishing piers, blinds and trails', 'Adaptive gear that works'],
  business: ['Recommend a great local shop or guide', 'Guide and charter questions'],
  general: ['Introduce yourself!', 'Weather, gear and everything else outdoors'],
};

const SEED = async (db) => {
  {
    const n = new Date().toISOString(), st = [];
    for (const [board, titles] of Object.entries(FORUM_STARTERS)) titles.forEach((t, i) => st.push(db.prepare(
      `INSERT OR IGNORE INTO forum_topics (id,board,account_id,author,title,body,status,pinned,locked,reply_count,last_at,created_at,updated_at) VALUES (?,?,?,?,?,?,'published',1,0,0,?,?,?)`)
      .bind(`ft-start-${board}-${i + 1}`, board, 'wo-team', 'Wisconsin Outdoors', t, 'This topic is ready for everyone. Reply below to join in. Please keep it friendly and follow the community guidelines.', n, n, n)));
    for (let i = 0; i < st.length; i += 20) await db.batch(st.slice(i, i + 20));
  }
  const now = nowIso();
  // Real records already approved by Melissa (from the v16 site).
  await db.batch([
    db.prepare(`INSERT OR IGNORE INTO listings (id,name,category,town,county,address,lat,lon,phone,description,source,status,claimed,plan,website,created_at,updated_at)
      VALUES ('wo-critters','Critters Wolf River Sports','Bait & tackle','Winneconne','Winnebago','700 W. Main St., Winneconne, WI 54986',44.1106,-88.7213,'(920) 582-0471','Archery, fishing, live bait and marine electronics on the Wolf River, with a big indoor archery range and an outdoor 3D range.','manual','published',0,'free','https://critterssports.com',?,?)`).bind(now, now),
    db.prepare(`INSERT OR IGNORE INTO listings (id,name,category,town,county,description,source,status,claimed,plan,out_of_state,facebook,created_at,updated_at)
      VALUES ('wo-716reaper','716 Reaper Lures','Out-of-state',NULL,'Out of state','Handcrafted soft baits, lures and jig heads.','manual','published',0,'free',1,'https://www.facebook.com/share/1EshPubH4M/',?,?)`).bind(now, now),
    db.prepare(`INSERT OR IGNORE INTO events (id,title,starts,ends,venue,category,admission,description,status,organizer,created_at,updated_at)
      VALUES ('wo-buckfever-2027','BuckFever 2027','2027-11-01T00:00','2027-11-30T23:59','Online – Wisconsin Outdoors','BuckFever','free','Submit your buck from Nov 1–30, 2027.','published','Wisconsin Outdoors',?,?)`).bind(now, now),
    db.prepare(`INSERT OR IGNORE INTO wall (id,first_name,age,place,year,story,created_at) VALUES ('wall-anthony','Anthony','12','Florida','2023','Kept fishing and kept going through a really tough 2023. Proof that the outdoors heals.',?)`).bind(now),
    db.prepare(`INSERT OR IGNORE INTO wall (id,first_name,age,place,year,story,created_at) VALUES ('wall-ashton','Ashton',NULL,'Ohio',NULL,'Got a monster buck and was featured in hunting magazines for it. He heads out every season with his dad and sister.',?)`).bind(now),
  ]);
  // Statewide season dates (Wisconsin DNR). INSERT OR IGNORE, so edits made in the admin are never overwritten.
  for (const e of SEASON_EVENTS) {
    await db.prepare(`INSERT OR IGNORE INTO events (id,title,starts,ends,venue,town,county,category,admission,price_text,description,source_url,organizer,status,last_verified,created_at,updated_at)
      VALUES (?,?,?,?,'Statewide – Wisconsin',NULL,NULL,?,?,?,?,?,'Wisconsin DNR','published',?,?,?)`)
      .bind(e[0], e[1], e[2] + 'T00:00', e[3] + 'T23:59', e[4], e[5], e[6], e[7], e[8], '2026-11-19', now, now).run();
  }
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    await db.prepare(`INSERT OR IGNORE INTO settings (k,v) VALUES (?,?)`).bind(k, v).run();
  }
  // Accounts for the two businesses already listed (private details stay in the admin only).
  const have = await db.prepare(`SELECT COUNT(*) AS n FROM accounts`).first();
  if (!have.n) {
    await db.batch([
      db.prepare(`INSERT OR IGNORE INTO counters (k,n) VALUES ('B',1),('O',1)`),
      db.prepare(`INSERT OR IGNORE INTO accounts (id,number,type,name,town,county,listing_id,plan,billing,price_cents,founding,founding_no,founding_rate_cents,featured,status,notes,history,created_at,updated_at)
        VALUES ('ac-critters','WO-B-0001','business','Critters Wolf River Sports','Winneconne','Winnebago','wo-critters','growth','comped',0,0,NULL,NULL,1,'active',
        'Complimentary during the launch phase. Not a Founding Partner. Not claimed yet: the owner can claim it.',?,?,?)`).bind(JSON.stringify([{ at: now, what: 'created (comped during launch)' }]), now, now),
      db.prepare(`INSERT OR IGNORE INTO accounts (id,number,type,name,county,listing_id,plan,billing,price_cents,status,notes,history,created_at,updated_at)
        VALUES ('ac-716reaper','WO-O-0001','outofstate','716 Reaper Lures','Out of state','wo-716reaper','oos_growth','comped',0,'active',
        'Complimentary (private reason, never shown publicly). Decision after at least 1 year.',?,?,?)`).bind(JSON.stringify([{ at: now, what: 'created (comped)' }]), now, now),
    ]);
  }
};

let schemaReady = false;
// Extra one-time data steps (seeds, merges) added by later modules. Each step must be safe to run again.
export const SCHEMA_STEPS = [];
export const resetSchemaFlag = () => { schemaReady = false; };
export async function ensureSchema(db) {
  if (schemaReady) return;
  await db.prepare(SCHEMA[0]).run();
  const row = await db.prepare(`SELECT v FROM meta WHERE k='schema'`).first();
  if (!row || Number(row.v) < SCHEMA_VERSION) {
    for (const sql of SCHEMA) await db.prepare(sql).run();
    for (const sql of MIGRATIONS) { try { await db.prepare(sql).run(); } catch (e) { /* already done */ } }
    await SEED(db);
    for (const sql of AFTER_SEED) { try { await db.prepare(sql).run(); } catch (e) { /* already done */ } }
    for (const step of SCHEMA_STEPS) { try { await step(db); } catch (e) { console.error('schema step', e && e.message); } }
    await db.prepare(`INSERT OR REPLACE INTO meta (k,v) VALUES ('schema',?)`).bind(String(SCHEMA_VERSION)).run();
  }
  schemaReady = true;
}

export const nowIso = () => new Date().toISOString();
// One price list (Section 20.H): the owner can change a plan's monthly price or founding price in the admin (Settings > Prices & plans).
// Changes apply to new orders only; an accepted order keeps the price it was accepted at (accounts.price_cents).
const PLAN_BASE = {};
export function applyPlanOverrides(s) {
  let o = {}; try { o = JSON.parse(s.catalog_overrides || '{}') || {}; } catch {}
  for (const [k, p] of Object.entries(PLANS)) {
    if (!PLAN_BASE[k]) PLAN_BASE[k] = { cents: p.cents, founder: p.founder };
    const v = o[k] || {};
    p.cents = Number.isInteger(v.cents) && v.cents >= 0 ? v.cents : PLAN_BASE[k].cents;
    p.founder = Number.isInteger(v.founder) && v.founder >= 0 ? v.founder : PLAN_BASE[k].founder;
  }
}

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
}

export function randomId(prefix = '', n = 10) {
  const a = new Uint8Array(n);
  crypto.getRandomValues(a);
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  return prefix + Array.from(a, (x) => abc[x % abc.length]).join('');
}

export function refCode(prefix = 'WO') {
  const a = new Uint8Array(5);
  crypto.getRandomValues(a);
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return prefix + '-' + Array.from(a, (x) => abc[x % abc.length]).join('');
}

export async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function getSettings(db) {
  const { results } = await db.prepare(`SELECT k,v FROM settings`).all();
  const s = { ...DEFAULT_SETTINGS };
  for (const r of results) s[r.k] = r.v;
  applyPlanOverrides(s);
  return s;
}

// ---------- Central Time schedule ----------
// Business of the Week: Monday 6:00 a.m. Central to the next Monday 6:00 a.m. (end not included).
// Business of the Month: the 1st at 6:00 a.m. Central to the 1st of next month 6:00 a.m.
export const TZ = 'America/Chicago';
export const SLOT_HOUR = 6;

function tzParts(date) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    hourCycle: 'h23', weekday: 'short',
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second, wd: p.weekday };
}

// Convert a wall-clock time in Central Time to a real Date (handles daylight saving time).
export function centralToDate(y, m, d, h = 0, mi = 0) {
  let guess = Date.UTC(y, m - 1, d, h, mi);
  for (let i = 0; i < 3; i++) {
    const p = tzParts(new Date(guess));
    const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
    const want = Date.UTC(y, m - 1, d, h, mi);
    guess += want - asUtc;
  }
  return new Date(guess);
}

const WD = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
const pad = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

function addDays(y, m, d, n) {
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return [t.getUTCFullYear(), t.getUTCMonth() + 1, t.getUTCDate()];
}

// The week slot that contains `date`.
export function weekSlotFor(date = new Date()) {
  const p = tzParts(date);
  let [y, m, d] = addDays(p.y, p.m, p.d, -WD[p.wd]);           // Monday of this calendar week
  let start = centralToDate(y, m, d, SLOT_HOUR);
  if (date < start) { [y, m, d] = addDays(y, m, d, -7); start = centralToDate(y, m, d, SLOT_HOUR); }
  const [y2, m2, d2] = addDays(y, m, d, 7);
  return { product: 'botw', key: ymd(y, m, d), start: start.toISOString(), end: centralToDate(y2, m2, d2, SLOT_HOUR).toISOString(),
           label: `Week of ${monthName(m)} ${d}, ${y}` };
}

export function monthSlotFor(date = new Date()) {
  const p = tzParts(date);
  let y = p.y, m = p.m;
  let start = centralToDate(y, m, 1, SLOT_HOUR);
  if (date < start) { m -= 1; if (m < 1) { m = 12; y -= 1; } start = centralToDate(y, m, 1, SLOT_HOUR); }
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  return { product: 'botm', key: `${y}-${pad(m)}`, start: start.toISOString(), end: centralToDate(ny, nm, 1, SLOT_HOUR).toISOString(),
           label: `${monthName(m)} ${y}` };
}

export function slotFromKey(product, key) {
  if (product === 'botw') {
    const [y, m, d] = key.split('-').map(Number);
    const s = weekSlotFor(centralToDate(y, m, d, SLOT_HOUR + 1));
    return s.key === key ? s : null;                            // must be a real Monday
  }
  if (product === 'botm') {
    const [y, m] = key.split('-').map(Number);
    if (!y || !m || m > 12) return null;
    return monthSlotFor(centralToDate(y, m, 1, SLOT_HOUR + 1));
  }
  return null;
}

export function upcomingSlots(product, count, from = new Date()) {
  const out = [];
  let s = product === 'botw' ? weekSlotFor(from) : monthSlotFor(from);
  for (let i = 0; i < count; i++) {
    out.push(s);
    s = product === 'botw' ? weekSlotFor(new Date(Date.parse(s.end) + 3600e3)) : monthSlotFor(new Date(Date.parse(s.end) + 3600e3));
  }
  return out;
}

function monthName(m) {
  return ['January','February','March','April','May','June','July','August','September','October','November','December'][m - 1];
}

// ---------- input cleanup ----------
export function clean(v, max = 2000) {
  if (v == null) return '';
  return String(v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max);
}

export function cleanUrl(v) {
  const s = clean(v, 500);
  if (!s) return '';
  try { const u = new URL(/^https?:\/\//i.test(s) ? s : 'https://' + s); return /^https?:$/.test(u.protocol) ? u.toString() : ''; }
  catch { return ''; }
}

export const isEmail = (s) => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(s || '');

// Public columns only. Keep owner_email and private_notes out of this list.
export const PUBLIC_LISTING_COLS =
  'id,name,category,town,county,address,lat,lon,website,phone,facebook,description,source,license,claimed,plan,founding,out_of_state,veteran,usa_made,image_media_id,gallery,logo_media_id,hours,videos,products,reviews_url,template,theme,tagline,map_pin,style,links,slug,services,faq,section_order,seo_title,seo_desc,origin,audience,updated_at';


// ---------- passwords (never stored as typed) ----------
// PBKDF2 with SHA-256 and a random salt per person, built into Cloudflare Workers.
const PBKDF2_ROUNDS = 100000;
const hex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
export async function hashPassword(password, saltHex) {
  const salt = saltHex || hex(crypto.getRandomValues(new Uint8Array(16)));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(password)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new Uint8Array(salt.match(/../g).map((h) => parseInt(h, 16))), iterations: PBKDF2_ROUNDS }, key, 256);
  return { hash: hex(bits), salt };
}
export async function checkPassword(password, hash, salt) {
  if (!hash || !salt) return false;
  const h = (await hashPassword(password, salt)).hash;
  let diff = h.length ^ hash.length;
  for (let i = 0; i < Math.min(h.length, hash.length); i++) diff |= h.charCodeAt(i) ^ hash.charCodeAt(i);
  return diff === 0;
}
export function tempPassword() {
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const a = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(a, (x) => abc[x % abc.length]).join('').replace(/(.{4})(?=.)/g, '$1-');
}
export const passwordProblem = (p) => (String(p || '').length < 8 ? 'Please use a password with at least 8 characters.' : String(p).length > 200 ? 'That password is too long.' : '');

// One month later, same day (Jan 31 -> Feb 28).
export function addMonth(ymd, n = 1) {
  const [y, m, d] = String(ymd).slice(0, 10).split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  t.setUTCDate(Math.min(d, last));
  return t.toISOString().slice(0, 10);
}
export const todayCentral = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
export const LIMIT_FREE = { photos: 1, gallery: 1, total: 1, videos: 0, products: 0, links: 0, page: 'none', style: false };
// Limits for a plan. "photos" (kept for older code) = gallery photos allowed.
export const planLimits = (plan, botm = false) => {
  const p = PLANS[plan] && PLANS[plan].gallery != null ? PLANS[plan] : LIMIT_FREE;
  let o = { gallery: p.gallery, total: p.total, videos: p.videos, products: p.products, links: p.links, page: p.page, style: !!p.style };
  if (botm) o = { gallery: Math.max(o.gallery, BOTM_LIMITS.gallery), total: Math.max(o.total, BOTM_LIMITS.total), videos: Math.max(o.videos, 1),
    products: BOTM_LIMITS.products, links: Math.max(o.links, BOTM_LIMITS.links), page: 'site', style: true };
  o.photos = o.gallery;
  return o;
};
// How many gallery photos fit, once the logo is counted in the total.
export const galleryRoom = (lim, hasLogo) => Math.max(0, Math.min(lim.gallery, lim.total - (hasLogo ? 1 : 0)));
// Every public link for a listing in order (website, Facebook, then the extra ones), without repeats.
export function allLinks(l) {
  let extra = []; try { extra = JSON.parse(l.links || '[]'); } catch { extra = []; }
  const out = [];
  for (const u of [l.website, l.facebook, ...(Array.isArray(extra) ? extra : [])]) {
    const v = typeof u === 'string' ? u : u && u.url;
    if (v && !out.includes(v)) out.push(v);
  }
  return out;
}
export function cleanLinks(v, max = 7) {
  const list = Array.isArray(v) ? v : String(v || '').split(/\n+/);
  const out = [];
  for (const x of list) { const u = cleanUrl(typeof x === 'string' ? x.trim() : x && x.url); if (u && !out.includes(u)) out.push(u); }
  return out.slice(0, max);
}
// Page address piece: "Critters Wolf River Sports" -> "critters-wolf-river-sports".
export function slugify(t) {
  return String(t || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/['’]/g, '').replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'listing';
}
// Gives every listing without a page address one (name, then name + town, then a number).
export async function ensureSlugs(db) {
  const { results } = await db.prepare(`SELECT id,name,town FROM listings WHERE slug IS NULL LIMIT 500`).all();
  if (!results.length) return 0;
  const { results: used } = await db.prepare(`SELECT slug FROM listings WHERE slug IS NOT NULL`).all();
  const taken = new Set(used.map((r) => r.slug));
  for (const r of results) {
    let s = slugify(r.name);
    if (taken.has(s) && r.town) s = slugify(r.name + ' ' + r.town);
    let k = 2, base = s; while (taken.has(s)) s = base + '-' + k++;
    taken.add(s);
    await db.prepare(`UPDATE listings SET slug=? WHERE id=? AND slug IS NULL`).bind(s, r.id).run();
  }
  return results.length;
}

// Forum boards (v21). Order is the order shown on the site.
export const FORUM_BOARDS = [
  ['fishing', 'Fishing', 'Reports, spots, gear and questions'],
  ['hunting', 'Hunting', 'Deer, turkey, waterfowl, small game'],
  ['camping', 'Camping & hiking', 'Parks, campgrounds and trails'],
  ['atv', 'ATV / UTV', 'Trails, rides and conditions'],
  ['snow', 'Snowmobiling', 'Trail reports and rides'],
  ['ice', 'Ice fishing', 'Ice conditions and reports. Stay safe out there'],
  ['conservation', 'Conservation', 'Habitat, clean-ups and volunteering'],
  ['events', 'Events', 'Meetups, tournaments and happenings'],
  ['veterans', 'Veterans outdoors', 'For and about veterans'],
  ['kids', 'Kids & family outdoors', 'Getting kids outside'],
  ['adaptive', 'Adaptive outdoors', 'Accessible spots, gear and tips'],
  ['business', 'Local businesses & guides', 'Shops, guides and recommendations'],
  ['general', 'General', 'Everything else outdoors'],
];
export const isGrowthPlan = (plan) => plan === 'growth' || plan === 'oos_growth';

// ---------- email ----------
// Three ways, all set up in Cloudflare (never a Gmail password or token, and nothing secret in the database or admin screens):
//  1. ALERTS = Cloudflare Email Service "send_email" binding (works on the free plan, only to addresses verified in Email Routing).
//     Used for owner and staff ALERTS. Members can't get email this way.
//  2. EMAIL  = Cloudflare Email Sending binding (paid Workers plan): any address, so member emails (confirm email, password reset) work.
//  3. RESEND_API_KEY = Resend (older option, still supported).
export const emailOn = (env) => (env && env.STAGING === '1') || !!(env && (env.RESEND_API_KEY || env.EMAIL));          // member emails possible
export const alertsOn = (env) => !!(env && (env.RESEND_API_KEY || env.EMAIL || env.ALERTS)); // owner/staff alerts possible
const ALERT_FROM = (env) => env.ALERT_FROM || 'alerts@wisconsin-outdoors.com';
function mime(from, to, subject, text) {
  const enc = (t) => '=?UTF-8?B?' + btoa(unescape(encodeURIComponent(t))) + '?=';
  return ['From: Wisconsin Outdoors <' + from + '>', 'To: <' + to + '>', 'Subject: ' + enc(subject), 'Message-ID: <' + Date.now() + '.' + Math.random().toString(36).slice(2) + '@wisconsin-outdoors.com>',
    'Date: ' + new Date().toUTCString(), 'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '',
    btoa(unescape(encodeURIComponent(text))).replace(/.{76}/g, '$&\r\n')].join('\r\n');
}
export async function sendEmail(env, args) {
  const { to, subject, text, kind = 'other', who = 'system' } = args;
  // V28 staging: never email anyone. Every message is kept in the outbox so Melissa can read it in the preview admin.
  if (env && env.STAGING === '1') {
    try { await env.DB.prepare(`INSERT INTO outbox (kind,to_addr,subject,body,dedupe,status,tries,last_error,last_attempt,next_attempt,created_at,sent_at) VALUES (?,?,?,?,?,'preview_only',0,NULL,NULL,NULL,?,NULL)`)
      .bind(kind, to, subject, String(text || '').slice(0, 20000), 'preview:' + crypto.randomUUID(), new Date().toISOString()).run(); } catch (e) { console.error('outbox', e); }
    return { ok: true, preview: true };
  }
  const tracked = who !== 'outbox' && !/password reset|verify/i.test(kind) && env && env.DB;
  // v27.1 (20.I): the same alert to the same person is sent at most once an hour; failures wait in the outbox and are retried.
  const dk = tracked ? to + '|' + subject + '|' + new Date().toISOString().slice(0, 13) : null;
  if (tracked) { try { const d = await env.DB.prepare(`SELECT status FROM outbox WHERE dedupe=?`).bind(dk).first(); if (d) return { ok: true, duplicate: true }; } catch {} }
  const r = await sendEmailNow(env, args);
  if (tracked) { try { await env.DB.prepare(`INSERT OR IGNORE INTO outbox (kind,to_addr,subject,body,dedupe,status,tries,last_error,last_attempt,next_attempt,created_at,sent_at) VALUES (?,?,?,?,?,?,1,?,?,?,?,?)`)
    .bind(kind, to, subject, String(text || '').slice(0, 20000), dk, r.ok ? 'sent' : 'retry', r.ok ? null : r.error, new Date().toISOString(), r.ok ? null : new Date(Date.now() + 10 * 60e3).toISOString(), new Date().toISOString(), r.ok ? new Date().toISOString() : null).run(); } catch {} }
  return r;
}
async function sendEmailNow(env, { to, subject, text, kind = 'other', who = 'system' }) {
  const n = new Date().toISOString();
  const isAlert = /^(alert|staff alert|digest|test)/.test(kind);
  if (!emailOn(env) && !(isAlert && env && env.ALERTS)) return { ok: false, error: 'Email sending is not set up yet.' };
  let ok = false, error = null;
  if (!env.RESEND_API_KEY && (env.EMAIL || env.ALERTS)) {
    try {
      if (env.EMAIL) { await env.EMAIL.send({ from: { email: ALERT_FROM(env), name: 'Wisconsin Outdoors' }, to, subject, text }); }
      else {
        let EM = null; try { EM = (await import('cloudflare:email')).EmailMessage; } catch {}
        if (EM) await env.ALERTS.send(new EM(ALERT_FROM(env), to, mime(ALERT_FROM(env), to, subject, text)));
        else await env.ALERTS.send({ from: ALERT_FROM(env), to, subject, text });
      }
      ok = true;
    } catch (e) { error = 'Cloudflare email: ' + String(e && e.message || e).replace(/[A-Za-z0-9_-]{30,}/g, '•••').slice(0, 160); }
    try { await env.DB.prepare(`INSERT INTO sent_emails (who,to_addr,subject,kind,ok,error,created_at) VALUES (?,?,?,?,?,?,?)`).bind(who, to, subject, kind, ok ? 1 : 0, error, n).run(); } catch {}
    return ok ? { ok: true } : { ok: false, error };
  }
  try {
    const r = await fetch('https://api.resend.com/emails', { method: 'POST',
      headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM || 'Wisconsin Outdoors <hello@wisconsin-outdoors.com>', to: [to], subject,
        text, reply_to: env.MAIL_REPLY_TO || 'wisconsinoutdoors88@gmail.com' }) });
    ok = r.ok; if (!ok) error = 'Email service answered ' + r.status;
  } catch (e) { error = 'Email service did not answer'; }
  try { await env.DB.prepare(`INSERT INTO sent_emails (who,to_addr,subject,kind,ok,error,created_at) VALUES (?,?,?,?,?,?,?)`).bind(who, to, subject, kind, ok ? 1 : 0, error, n).run(); } catch {}
  return ok ? { ok: true } : { ok: false, error: error || 'Not sent.' };
}
// Email alerts (new listings, reports, events, claims, import failures). The admin panels stay the place where things get done:
// an email is only a short, safe heads-up with a link back to the admin (which still needs the admin sign-in).
// Owner: one or more addresses. Each kind can be off. Routine alerts can wait for a daily or weekly summary; important ones go right away.
// Staff: each helper can get their own alerts, only for kinds their permissions cover. Every email goes to ONE person (nobody sees other addresses).
export const ALERT_KINDS = { listing: 'routine', event: 'routine', registration: 'routine', post: 'routine', report: 'important', claim: 'important', import: 'important', ad: 'important', invoice: 'important', email: 'important', test: 'important' };
// Staff only ever get alerts their permissions cover. Advertising and invoice/payment alerts are owner-only (no billing to staff).
const STAFF_ALERT_PERM = { listing: 'listings', claim: 'listings', event: 'events', report: 'moderate', post: 'moderate', registration: 'accounts', import: 'listings' };
export const ownerEmails = (s) => String(s.notify_email || 'wisconsinoutdoors88@gmail.com').split(/[\s,;]+/).map((x) => x.trim().toLowerCase()).filter(isEmail).slice(0, 5);
export const adminUrl = (env) => (env && env.ADMIN_URL) || 'https://wisconsin-outdoors-test-admin.poppnproductions.workers.dev/';
export async function notifyOwner(env, kind, subject, text) {
  try {
    const s = await getSettings(env.DB);
    const body = text + '\n\nOpen the admin to review it: ' + adminUrl(env) + '\n(Sign-in required. This email is only an alert; nothing is approved until you do it in the admin.)';
    const routine = ALERT_KINDS[kind] === 'routine';
    let sent = 0;
    if (s['notify_' + kind] !== 'off') {
      if (routine && (s.notify_routine === 'daily' || s.notify_routine === 'weekly')) {
        await env.DB.prepare(`INSERT INTO settings (k,v) VALUES ('alert_queue', ?) ON CONFLICT(k) DO UPDATE SET v=substr(COALESCE(settings.v,'')||?, -6000)`)
          .bind(new Date().toISOString().slice(0, 16) + ' ' + subject + '\n', new Date().toISOString().slice(0, 16) + ' ' + subject + '\n').run();
      } else if (alertsOn(env) || (env && env.STAGING === '1')) {   // the preview keeps alerts in the outbox instead of sending
        for (const to of ownerEmails(s)) { const r = await sendEmail(env, { to, subject: 'Wisconsin Outdoors: ' + subject, text: body, kind: 'alert: ' + kind, who: 'system' }); if (r.ok) sent++; }
      }
    }
    if (alertsOn(env) && STAFF_ALERT_PERM[kind]) {
      const { results } = await env.DB.prepare(`SELECT email,name,perms,notify_email,notify_kinds FROM staff WHERE active=1 AND notify_email IS NOT NULL`).all();
      for (const st of results) {
        let perms = {}, kinds = []; try { perms = JSON.parse(st.perms || '{}'); kinds = JSON.parse(st.notify_kinds || '[]'); } catch {}
        if (!perms[STAFF_ALERT_PERM[kind]] || !kinds.includes(kind) || !isEmail(st.notify_email)) continue;
        await sendEmail(env, { to: st.notify_email, subject: 'Wisconsin Outdoors staff: ' + subject, text: 'Hi ' + st.name + ',\n\n' + body.replace(adminUrl(env), 'your staff admin link'), kind: 'staff alert: ' + kind, who: 'system' });
      }
    }
    return alertsOn(env) ? { ok: true, sent } : { ok: false, error: 'Email sending is not set up yet.' };
  } catch (e) { return { ok: false, error: 'Not sent.' }; }
}
// Daily or weekly summary of routine alerts (called by the admin's daily schedule).
export async function sendDigest(env, force = false) {
  const s = await getSettings(env.DB);
  // V28: items set to "digest" in the notification matrix go into the same queue; they are sent daily unless the owner chose weekly.
  const v28digest = /"digest"/.test(s.notify_matrix || '') || !s.notify_matrix;
  if (!(s.notify_routine === 'daily' || s.notify_routine === 'weekly' || v28digest) || !alertsOn(env)) return { ok: false };
  const day = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short' }).format(new Date());
  if (!force && s.notify_routine === 'weekly' && day !== 'Mon') return { ok: false };
  const q = String(s.alert_queue || '').trim();
  if (!q) return { ok: true, empty: true };
  for (const to of ownerEmails(s)) await sendEmail(env, { to, subject: 'Wisconsin Outdoors: your ' + (s.notify_routine === 'weekly' ? 'weekly' : 'daily') + ' summary', text: 'Since the last summary:\n\n' + q + '\n\nOpen the admin to review: ' + adminUrl(env) + '', kind: 'digest', who: 'system' });
  await env.DB.prepare(`UPDATE settings SET v='' WHERE k='alert_queue'`).run();
  return { ok: true };
}
// ---------- Cloudflare Turnstile ("are you human"). Off until Melissa adds TURNSTILE_SECRET; then required. ----------
export async function humanCheck(env, token, ip) {
  if (!env || !env.TURNSTILE_SECRET) return true;
  if (!token) return false;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'secret=' + encodeURIComponent(env.TURNSTILE_SECRET) + '&response=' + encodeURIComponent(token) + (ip ? '&remoteip=' + encodeURIComponent(ip) : '') });
    const j = await r.json(); return !!j.success;
  } catch { return false; }
}


// ===================== v26 (Dec 2, 2026) =====================
// ----- December 2026 beta: no subscription invoices before January 1, 2027 -----
export const BILLING_STARTS = '2027-01-01';
// Out-of-state plans (Dec 3, 2026 decision): the regular price shows now. December is the free testing month;
// billing starts only after approval and confirmation, on or after January 1, 2027. No introductory price.
export const PLAN_PRICES = {
  oos_starter: { month: 1800, year: 18000 },
  oos_growth: { month: 5000, year: 50000 },
};
// Out-of-state accounts reserved with the short-lived Dec 2 build's $10/$30 numbers are moved to the regular price.
export const OOS_OLD_INTRO = { oos_starter: 1000, oos_growth: 3000 };
// What a plan costs per month on a given day (YYYY-MM-DD, Central). Founding rates are handled separately (they lock).
export function planPrice(plan, day, cycle = 'month') {
  const pp = PLAN_PRICES[plan];
  if (pp) {
    return cycle === 'year' ? pp.year : pp.month;
  }
  return PLANS[plan] ? PLANS[plan].cents : 0;
}
export const centralDay = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);

// ----- Homepage paid-business carousel -----
// Eligible: an active PAID Starter/Growth (Wisconsin or out-of-state) whose paid time has not run out, or any listing the owner
// admin explicitly switched to "include". Never: free, unclaimed imports, pending, hidden, suspended, cancelled or expired.
const ROT_PLANS = ['starter', 'growth', 'oos_starter', 'oos_growth'];
export function rotationEligible(l, o, today, graceDays = 15) {
  if (!l || l.status !== 'published') return false;
  if (l.rotation === 'exclude') return false;
  if (l.rot_start && today < l.rot_start) return false;
  if (l.rot_end && today > l.rot_end) return false;
  if (l.rotation === 'include' || l.home_featured) return true;
  if (!o || o.status !== 'active' || o.billing !== 'paid' || !ROT_PLANS.includes(o.plan)) return false;
  if (o.paid_thru) {
    const last = new Date(Date.parse(o.paid_thru + 'T12:00:00Z') + graceDays * 864e5).toISOString().slice(0, 10);
    if (today > last) return false;
  }
  return true;
}
// Fair order: a fresh shuffle each day (the same all day, so refreshing never favors anyone). Featured listings go first.
export async function rotationOrder(ids, featured, day) {
  const keyed = await Promise.all(ids.map(async (id) => [id, await sha256('rot:' + day + ':' + id)]));
  keyed.sort((a, b) => (featured.has(b[0]) - featured.has(a[0])) || (a[1] < b[1] ? -1 : 1));
  return keyed.map((k) => k[0]);
}

// ----- Turnstile ("are you human"), checked on the server for every protected action -----
// Off until TURNSTILE_SECRET is saved as a Cloudflare secret. Then every protected action needs a fresh, one-time token made
// on this website (hostname) for this exact action. The secret is never sent to the browser, saved in the database or logged.
export const TURNSTILE_HOSTS = ['wisconsin-outdoors.com', 'www.wisconsin-outdoors.com'];
export const turnstileOn = (env) => !!(env && env.TURNSTILE_SECRET && env.TURNSTILE_SITEKEY);
export async function verifyTurnstile(env, token, action, ip) {
  if (!turnstileOn(env)) return { ok: true, off: true };
  if (!token || typeof token !== 'string' || token.length > 2048) return { ok: false, reason: 'missing' };
  let j;
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: 'secret=' + encodeURIComponent(env.TURNSTILE_SECRET) + '&response=' + encodeURIComponent(token) + (ip ? '&remoteip=' + encodeURIComponent(ip) : '') });
    j = await r.json();
  } catch { return { ok: false, reason: 'unreachable' }; }
  if (!j || !j.success) {
    const codes = (j && j['error-codes']) || [];
    return { ok: false, reason: codes.includes('timeout-or-duplicate') ? 'expired-or-reused' : 'invalid' };
  }
  const hosts = TURNSTILE_HOSTS.concat(String(env.TURNSTILE_HOSTNAMES || '').split(/[\s,]+/).filter(Boolean));
  if (!hosts.includes(String(j.hostname || '').toLowerCase())) return { ok: false, reason: 'wrong-hostname' };
  if (action && j.action !== action) return { ok: false, reason: 'wrong-action' };
  return { ok: true };
}
export async function countSecurity(db, kind) {
  try { await db.prepare(`INSERT INTO security_stats (day,kind,n) VALUES (?,?,1) ON CONFLICT(day,kind) DO UPDATE SET n=n+1`).bind(centralDay(), String(kind).slice(0, 40)).run(); } catch {}
}

// ----- Trust levels -----
// New: no clean history yet. Trusted: email verified, agreed to the current Terms, at least 2 approved items, no open reports.
// Restricted: suspended/banned, on hold after a report, or 2+ rejected items. Turnstile and location never make anyone Trusted.
export async function trustLevel(db, a, settings) {
  if (!a) return { level: 'new', why: 'not signed in' };
  if (a.status !== 'active') return { level: 'restricted', why: 'account is ' + a.status };
  if (a.trust_hold) return { level: 'restricted', why: 'on hold after a report, until it is reviewed' };
  const q = (sql) => db.prepare(sql).bind(a.id, a.id, a.id, a.id, a.id).first();
  const bad = await q(`SELECT (SELECT COUNT(*) FROM posts WHERE account_id=? AND status IN ('rejected','removed'))+(SELECT COUNT(*) FROM post_comments WHERE account_id=? AND status='removed')
     +(SELECT COUNT(*) FROM forum_topics WHERE account_id=? AND status='removed')+(SELECT COUNT(*) FROM forum_replies WHERE account_id=? AND status='removed')
     +(SELECT COUNT(*) FROM moderation WHERE account_id=? AND decision='rejected') AS n`);
  if (bad.n >= 2) return { level: 'restricted', why: 'two or more items were rejected or removed' };
  if (!a.email_verified) return { level: 'new', why: 'email not verified yet' };
  const s = settings || (await getSettings(db));
  if (s.terms_version && a.terms_version !== s.terms_version) return { level: 'new', why: 'has not agreed to the current Terms' };
  const good = await db.prepare(`SELECT COUNT(*) AS n FROM moderation WHERE account_id=? AND decision IN ('approved','auto_approved') AND undone_at IS NULL`).bind(a.id).first();
  if (good.n < 2) return { level: 'new', why: 'fewer than 2 approved submissions' };
  const open = await db.prepare(`SELECT COUNT(*) AS n FROM reports r WHERE r.status='open' AND (
       (r.object_type='post' AND r.object_id IN (SELECT id FROM posts WHERE account_id=?)) OR (r.object_type='comment' AND r.object_id IN (SELECT id FROM post_comments WHERE account_id=?))
    OR (r.object_type='topic' AND r.object_id IN (SELECT id FROM forum_topics WHERE account_id=?)) OR (r.object_type='reply' AND r.object_id IN (SELECT id FROM forum_replies WHERE account_id=?)))`).bind(a.id, a.id, a.id, a.id).first();
  if (open.n) return { level: 'restricted', why: 'has an open report' };
  return { level: 'trusted', why: 'verified email, current Terms, clean history' };
}

// ----- Content checks (plain rules; nothing is sent to an outside service) -----
const SHORTENERS = /(^|\.)(bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|is\.gd|buff\.ly|cutt\.ly|rebrand\.ly|shorturl\.at|rb\.gy|tiny\.cc)$/i;
const PROFANITY = /\b(f+u+c+k+\w*|sh[i1]t+\w*|b[i1]tch\w*|c[u*]nt\w*|a+ss+h[o0]le\w*|d[i1]ck\s*head|motherf\w*|n[i1]gg\w*|f[a@]gg?[o0]t\w*|retard\w*|wh[o0]re\w*|slut\w*)\b/i;
const THREAT = /\b(kill|shoot|stab|murder|beat|hurt|burn)\s+(you|u|him|her|them|ya|your)\b|\bi('?ll| will| am going to|'m gonna| gonna)\s+(kill|shoot|find|hurt)\b|\bbomb\b|\bswat(ting)?\b/i;
const MINOR = /\b(kid|kids|child|children|son|daughter|grandson|granddaughter|boy|girl|teen|teenager|toddler|baby|youth|grade[rs]?|[0-9]{1,2}[ -]?(yr|year)s?[ -]?old)\b/i;
const SENSITIVE = /\b(blood|injur|wound|gore|graphic|accident|ambulance|hospital|died|dead body|trespass\w*|poach\w*|stole|stolen|wardens?|dispute|lawsuit|my deer|his deer|claimed (my|the) (deer|buck))\b/i;
const PRIVATE_INFO = [/\b\d{3}[-. )]*\d{3}[-. ]*\d{4}\b/, /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i, /\b\d{3}-\d{2}-\d{4}\b/, /\b\d{2,6}\s+[A-Za-z0-9.' ]{2,30}\s(st|street|ave|avenue|rd|road|ln|lane|dr|drive|ct|court|blvd|hwy|highway|way|trl|trail)\b/i];
// Finds full links and bare ones like bit.ly/abc or example.com/page (bare names count only with a known ending).
export function linksIn(text) { return (String(text || '').match(/\b(?:https?:\/\/|www\.)[^\s<>"')]+|\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|ly|co|io|gl|gd|me|us|info|biz|xyz|at|cc|gy|to|link|shop|site|online)\/[^\s<>"')]*/gi) || []).slice(0, 20); }
export function linkProblem(u) {
  let x; try { x = new URL(/^https?:\/\//i.test(u) ? u : 'https://' + u); } catch { return 'a link that does not work'; }
  if (x.protocol !== 'https:') return 'a link that is not https';
  if (/^\d+\.\d+\.\d+\.\d+$|^\[/.test(x.hostname)) return 'a link to a bare internet address';
  if (SHORTENERS.test(x.hostname)) return 'a shortened link';
  if (x.username || x.password) return 'a link with a hidden login';
  return '';
}
// Returns plain-language reasons that send something to a person for review (empty list = passes).
export function contentProblems(text, { maxLinks = 2 } = {}) {
  const t = String(text || ''), why = [];
  if (PROFANITY.test(t)) why.push('it has language that breaks the posting rules');
  if (THREAT.test(t)) why.push('it may contain a threat');
  if (PRIVATE_INFO.some((re) => re.test(t))) why.push('it may include a phone number, email or address');
  if (MINOR.test(t)) why.push('it may involve a child');
  if (SENSITIVE.test(t)) why.push('it may involve an injury, a dispute or a harvest question');
  const links = linksIn(t);
  if (links.length > maxLinks) why.push('it has more than ' + maxLinks + ' links');
  for (const u of links) { const p = linkProblem(u); if (p) { why.push('it has ' + p); break; } }
  if (/(.)\1{9,}/.test(t) || (t.length > 40 && t.replace(/[^A-Z]/g, '').length / t.replace(/[^A-Za-z]/g, '').length > 0.7)) why.push('it looks like spam');
  return why;
}

// ----- Approval automation: rules first. Decides publish / review / block for one item. -----
// kind: event | comment | reply | topic | post. Paid events, media, claims and new accounts never auto-publish.
const AUTO_TOGGLE = { event: 'auto_events', comment: 'auto_comments', reply: 'auto_replies', topic: 'auto_posts', post: 'auto_posts' };
export const LABELS = { published: 'Auto-approved', pending: 'Needs review', blocked: 'Blocked' };
export async function decide(env, { kind, account, text, hasMedia = false, paid = false, dupeOf = null }) {
  const db = env.DB, s = await getSettings(db);
  const out = (status, rule, reason) => ({ status, rule, reason, label: LABELS[status] });
  if (dupeOf) return out('blocked', 'duplicate', 'This looks like a copy of something you already sent.');
  if (s.auto_master !== '1') return out('pending', 'automation_off', 'Automatic approval is turned off, so a person reviews everything.');
  if (s[AUTO_TOGGLE[kind]] !== '1') return out('pending', 'toggle_off', 'Automatic approval is off for this kind of item.');
  if (paid) return out('pending', 'paid_event', 'Events that charge admission are always reviewed by a person.');
  if (hasMedia) return out('pending', 'has_media', 'Posts with photos or video are reviewed by a person.');
  const tl = await trustLevel(db, account, s);
  if (tl.level !== 'trusted') return out('pending', 'not_trusted', 'Reviewed by a person because the account is ' + (tl.level === 'restricted' ? 'restricted: ' : 'new: ') + tl.why + '.');
  const why = contentProblems(text);
  if (why.length) return out('pending', 'content_check', 'Reviewed by a person because ' + why.join(', ') + '.');
  return out('published', 'trusted_' + kind, 'Trusted member, passed the safety checks.');
}
// Records a decision in the moderation list AND the audit log (rule, reason, time, account, item, panel).
export async function recordDecision(db, { objectType, objectId, account, decision, rule, reason, who = 'automation', panel = 'automation' }) {
  const n = nowIso(), aid = account ? account.id || account : null;
  await db.batch([
    db.prepare(`INSERT INTO moderation (object_type,object_id,account_id,decision,rule,reason,created_at) VALUES (?,?,?,?,?,?,?)`).bind(objectType, String(objectId), aid, decision, rule || null, reason || null, n),
    db.prepare(`INSERT INTO audit_log (who,action,target,detail,created_at,reason,panel) VALUES (?,?,?,?,?,?,?)`).bind(who, 'approval:' + decision,
      objectType + ':' + objectId, JSON.stringify({ rule, account: aid }).slice(0, 300), n, reason || null, panel),
  ]);
}
// Same text from the same account in the last day = duplicate.
export async function isDuplicate(db, table, accountId, text) {
  if (!accountId || !text || String(text).trim().length < 4) return null;
  const since = new Date(Date.now() - 864e5).toISOString();
  return db.prepare(`SELECT id FROM ${table} WHERE account_id=? AND body=? AND created_at>? AND status NOT IN ('deleted') LIMIT 1`).bind(accountId, text, since).first();
}


// ===================== v26 Dec 3, 2026 additions =====================
// Wisconsin counties (members pick one, or "Outside Wisconsin" plus a U.S. state).
export const WI_COUNTIES = ['Adams', 'Ashland', 'Barron', 'Bayfield', 'Brown', 'Buffalo', 'Burnett', 'Calumet', 'Chippewa', 'Clark', 'Columbia', 'Crawford', 'Dane', 'Dodge', 'Door', 'Douglas', 'Dunn', 'Eau Claire', 'Florence', 'Fond du Lac', 'Forest', 'Grant', 'Green', 'Green Lake', 'Iowa', 'Iron', 'Jackson', 'Jefferson', 'Juneau', 'Kenosha', 'Kewaunee', 'La Crosse', 'Lafayette', 'Langlade', 'Lincoln', 'Manitowoc', 'Marathon', 'Marinette', 'Marquette', 'Menominee', 'Milwaukee', 'Monroe', 'Oconto', 'Oneida', 'Outagamie', 'Ozaukee', 'Pepin', 'Pierce', 'Polk', 'Portage', 'Price', 'Racine', 'Richland', 'Rock', 'Rusk', 'St. Croix', 'Sauk', 'Sawyer', 'Shawano', 'Sheboygan', 'Taylor', 'Trempealeau', 'Vernon', 'Vilas', 'Walworth', 'Washburn', 'Washington', 'Waukesha', 'Waupaca', 'Waushara', 'Winnebago', 'Wood'];
export const US_STATES = { AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WY: 'Wyoming', PR: 'Puerto Rico', GU: 'Guam', VI: 'U.S. Virgin Islands', AS: 'American Samoa', MP: 'Northern Mariana Islands' };
export function wiCounty(v) { const t = String(v || '').replace(/\s+county$/i, '').trim().toLowerCase(); return WI_COUNTIES.find((c) => c.toLowerCase() === t) || null; }
// What other people may see about a member's location: nothing, unless they switched "Show my location" on.
export function publicPlace(a) {
  if (!a || !a.show_location) return null;
  if (a.state && a.state !== 'WI') return US_STATES[a.state] || null;
  return a.county ? a.county + ' County' : null;
}
// U.S.-only rule for anything that sends or changes data (the Cloudflare WAF rule blocks reading pages at the edge).
// U.S. territories count as the United States. "T1" is the Tor network. Unknown ("XX") is let through to the other checks.
export const US_COUNTRIES = ['US', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM'];
export function outsideUS(req, env) {
  if (env && String(env.US_ONLY || '').toLowerCase() === 'off') return false;
  const c = req && req.cf && req.cf.country;
  if (!c || c === 'XX') return false;
  return !US_COUNTRIES.includes(c);
}

// ----- Site Content (Dec 3): ordinary wording Melissa can change from the admin. Each item replaces the built-in words on the site. -----
// section decides which staff permission can edit it; sensitive = prices/billing/Founding wording (owner only, typed confirmation to publish).
export const CONTENT_ITEMS = [
  { key: 'home.notice', section: 'home', label: 'Homepage notice (a short line at the top of the homepage; leave empty for none)', find: '' },
  { key: 'home.intro', section: 'home', label: 'Homepage intro under the big heading', find: 'Fishing reports, trail conditions, events, maps and the local shops, cabins and creators who make it all happen. Post your catch, find your spot and bring somebody new along.' },
  { key: 'home.founding', section: 'home', label: 'Homepage Founding Partners line', find: 'For approved Wisconsin businesses, creators and podcasts on a paid plan.' },
  { key: 'home.featured_empty', section: 'home', label: 'Homepage featured businesses: words when nobody is featured yet', find: 'Active paid Starter and Growth listings take turns in this spot, so every one gets a fair share of the homepage.' },
  { key: 'about.p1', section: 'about', label: 'About page: first paragraph (mission)', find: "Wisconsin Outdoors began in 2017 with a simple vision: create one welcoming place where people can discover Wisconsin's outdoors and connect with the places, people, businesses, events and information that help them enjoy it." },
  { key: 'pricing.headline', section: 'business', label: 'Plans & pricing headline', find: 'Free to join. Built to help Wisconsin outdoor businesses get found.' },
  { key: 'pricing.beta', section: 'business', sensitive: true, label: 'December testing month / billing words (shown on Pricing, Founding and sign-up)', find: 'December 2026 is our public testing month. No subscription invoices will be issued before January 1, 2027. Paid listings submitted during December are reviewed and reserved. Billing begins only after approval and confirmation. Nothing is automatically charged without your agreement.' },
  { key: 'founding.words', section: 'business', sensitive: true, label: 'Founding Partner explanation', find: 'Approved Wisconsin businesses, creators and podcasts that reserve one of the first 50 paid spots keep the displayed founding rate while continuously subscribed. If the subscription ends, the founding rate ends.' },
  { key: 'advertise.intro', section: 'business', label: 'Advertise page intro', find: 'Put your business in front of Wisconsin hunters, anglers, families and visitors who come here for events, maps and the community. Basic listings are always free. These are the paid ways to stand out. Money from ads keeps the site running and growing, and part of it goes back into the community.' },
  { key: 'botw.empty', section: 'business', label: 'Business of the Week: words when the spot is open', find: 'One Wisconsin business gets this spot for a whole week, Monday to Monday.' },
  { key: 'botm.empty', section: 'business', label: 'Business of the Month (homepage): words when the spot is open', find: 'One Wisconsin business gets its own page for the whole month with up to 10 products, plus this spot and the top of the directory.' },
  { key: 'botm.page_empty', section: 'business', label: 'Business of the Month page: words when the month is open', find: 'One local business gets this page, a spot at the top of the directory and a homepage feature for a whole month.' },
  { key: 'volunteer.intro', section: 'programs', label: 'Volunteer page intro', find: "Wisconsin Outdoors is built by people who want everyone to have a way outside. Tell us how you'd like to help and when you're usually free. We'll email you before anything is scheduled. Nothing you send here is shown on the site." },
  { key: 'kids.intro', section: 'programs', label: 'Kids page intro', find: "Every certificate is made by hand for one kid and one achievement, at any age, from anywhere. Free, always. Parents choose what gets shared, and we never show kids' faces." },
  { key: 'veterans.intro', section: 'programs', label: 'Veterans page intro', find: 'Wisconsin Outdoors comes from a family of veterans, from a great-grandfather who lost a leg in World War I to grandfathers who served in Korea and beyond. Every week we take a moment to thank the people who served.' },
  { key: 'buckfever.intro', section: 'programs', label: 'BuckFever page intro', find: 'All hunting-season bucks count. Submit from November 1 to 30, 2027. Winners announced in December.' },
  { key: 'sponsor.intro', section: 'programs', label: 'Become a sponsor intro', find: 'Sponsor money and donated prizes pay for gear and events for kids who never get the chance, special needs outings, veteran outings and BuckFever. You can give money, products, gear or your time.' },
  { key: 'tools.intro', section: 'programs', label: 'Free tools (Plan an adventure) intro', find: 'Free tools for getting outside in Wisconsin. They use the places, businesses and events on this site, plus official sources. Always check official pages before you go.' },
  { key: 'contact.email', section: 'contact', sensitive: false, label: 'Contact email shown on the site', find: 'wisconsinoutdoors88@gmail.com', email: true },
  { key: 'menu.labels', section: 'contact', label: 'Top menu names, in order, separated by commas (7 names: Home, Maps, Events, Directory, Community, Forums, More)', find: 'Home, Maps, Events, Directory, Community, Forums, More', menu: true },
];
export const CONTENT_SECTIONS = { home: 'Homepage', about: 'About', business: 'Plans, Founding & advertising', programs: 'Volunteer, kids, veterans, BuckFever & tools', contact: 'Contact & menu' };
// Plain words only: no HTML or scripts. **bold** and [link words](https://…) are allowed.
export function cleanContent(v, item) {
  let t = String(v == null ? '' : v).replace(/\r/g, '').replace(/<[^>]*>/g, '').replace(/[<>]/g, '').replace(/javascript:|data:|vbscript:/gi, '').slice(0, 1500).trim();
  if (item && item.email) t = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t) ? t.toLowerCase() : '';
  if (item && item.menu) { const parts = t.split(',').map((x) => x.trim().slice(0, 20)).filter(Boolean); t = parts.length === 7 ? parts.join(', ') : ''; }
  return t;
}

// ---------- v27.1 member notices (shared by the website and the admin) ----------
// One notice per event, never two: a retried request or a moderator approving the same item reuses the same "dedupe" key.
// Respects the person's notice choices, blocks and mutes.
export async function notifyMember(db, { to, kind, text, link, actor = null, dedupe = null, pref = null }) {
  if (!to || to === actor) return false;
  const t = await db.prepare(`SELECT id, notify_prefs, status FROM accounts WHERE id=?`).bind(to).first();
  if (!t || t.status !== 'active') return false;
  if (pref) { let p = {}; try { p = JSON.parse(t.notify_prefs || '{}') || {}; } catch { p = {}; } if (p[pref] === false) return false; }
  if (actor) {
    const b = await db.prepare(`SELECT 1 FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?) UNION SELECT 1 FROM mutes WHERE muter_id=? AND muted_id=? LIMIT 1`).bind(to, actor, actor, to, to, actor).first();
    if (b) return false;
  }
  const r = await db.prepare(`INSERT OR IGNORE INTO notifications (id,account_id,text,link,created_at,kind,actor_id,dedupe) VALUES (?,?,?,?,?,?,?,?)`)
    .bind(randomId('nt-', 10), to, String(text).slice(0, 200), link || null, nowIso(), kind || null, actor, dedupe).run();
  return !!(r.meta && r.meta.changes);
}
// When a feed comment goes live: tell the post owner, the person replied to, and anyone @mentioned.
export async function commentLive(db, c) {
  const p = await db.prepare(`SELECT id, account_id FROM posts WHERE id=?`).bind(c.post_id).first();
  if (!p) return;
  const link = '#post/' + p.id;
  const who = c.author || 'Someone', text = String(c.body || '');
  await notifyMember(db, { to: p.account_id, kind: 'reply', pref: 'replies', actor: c.account_id, text: `${who} commented on your post: "${text.slice(0, 60)}"`, link, dedupe: `reply:${c.id}:${p.account_id}` });
  if (c.reply_to && c.reply_to !== p.account_id) await notifyMember(db, { to: c.reply_to, kind: 'reply', pref: 'replies', actor: c.account_id, text: `${who} replied to your comment: "${text.slice(0, 60)}"`, link, dedupe: `reply:${c.id}:${c.reply_to}` });
  const hs = [...new Set((text.match(/(^|[^a-z0-9_])@([a-z0-9_]{2,24})/gi) || []).map((m) => m.replace(/^[^@]*@/, '').toLowerCase()))].slice(0, 5);
  for (const h of hs) {
    const t = await db.prepare(`SELECT id FROM accounts WHERE handle=? AND status='active'`).bind(h).first();
    if (t) await notifyMember(db, { to: t.id, kind: 'mention', pref: 'mentions', actor: c.account_id, text: `${who} mentioned you.`, link, dedupe: `mention:${c.id}:${t.id}` });
  }
}
