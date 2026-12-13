-- Wisconsin Outdoors v27.1 ROLLBACK (Section 21.M: Community Feed upgrades, follows, blocks, private and business messages).
-- Use ONLY after putting the v26 files back, and ONLY if v27.1 must be removed.
-- STEP 0 (required): make a backup first:  Cloudflare > Storage & Databases > D1 > your database > Time Travel shows a restore point,
--         or export it:  npx wrangler d1 export wisconsin-outdoors-test-db --remote --output=before-rollback.sql
-- This removes every private message, conversation, follow, block, mute, reaction choice, share count, edit history, warning and appeal
-- made while v27.1 was live. Posts, comments, likes, saves, accounts and everything from v26 stay.
DROP INDEX IF EXISTS accounts_handle;
DROP INDEX IF EXISTS notif_dedupe;
DROP INDEX IF EXISTS posts_feed;
DROP INDEX IF EXISTS posts_acct;
DROP TABLE IF EXISTS content_edits;
DROP TABLE IF EXISTS post_reactions;
DROP TABLE IF EXISTS post_shares;
DROP TABLE IF EXISTS follows;
DROP TABLE IF EXISTS blocks;
DROP TABLE IF EXISTS mutes;
DROP TABLE IF EXISTS messages;
DROP TABLE IF EXISTS conversation_members;
DROP TABLE IF EXISTS conversations;
DROP TABLE IF EXISTS biz_messaging;
DROP TABLE IF EXISTS mod_warnings;
DROP TABLE IF EXISTS appeals;
ALTER TABLE accounts DROP COLUMN adult;
ALTER TABLE accounts DROP COLUMN handle;
ALTER TABLE accounts DROP COLUMN bio;
ALTER TABLE accounts DROP COLUMN dm_privacy;
ALTER TABLE accounts DROP COLUMN notify_prefs;
ALTER TABLE accounts DROP COLUMN approve_follows;
ALTER TABLE accounts DROP COLUMN dm_suspended;
ALTER TABLE accounts DROP COLUMN reviewed_at;
ALTER TABLE accounts DROP COLUMN reviewed_by;
ALTER TABLE posts DROP COLUMN visibility;
ALTER TABLE posts DROP COLUMN category;
ALTER TABLE posts DROP COLUMN place;
ALTER TABLE posts DROP COLUMN as_listing;
ALTER TABLE posts DROP COLUMN edited_at;
ALTER TABLE posts DROP COLUMN deleted_at;
ALTER TABLE post_comments DROP COLUMN parent_id;
ALTER TABLE post_comments DROP COLUMN edited_at;
ALTER TABLE post_comments DROP COLUMN deleted_at;
ALTER TABLE notifications DROP COLUMN kind;
ALTER TABLE notifications DROP COLUMN actor_id;
ALTER TABLE notifications DROP COLUMN dedupe;
ALTER TABLE reports DROP COLUMN reported_account;
ALTER TABLE reports DROP COLUMN evidence;
ALTER TABLE reports DROP COLUMN note;
ALTER TABLE reports DROP COLUMN resolved_by;
ALTER TABLE reports DROP COLUMN outcome;
-- Private-message reports have no v26 page to show them in.
DELETE FROM reports WHERE object_type IN ('message','account');
DELETE FROM settings WHERE k IN ('feature_feed','feature_dm','feature_bizmsg','messaging_kill','dm_require_verified','feed_require_verified','ai_business_replies','dm_per_minute','dm_per_day','dm_new_per_day','photo_quota_day');
DELETE FROM staff WHERE 0; -- staff permissions are kept; the extra "messages" choice is simply ignored by v26
-- Tell the code the database is back to the v26 layout (so a later v27.1 upload adds everything again).
DELETE FROM meta WHERE k='v271_reviewed_backfill';
UPDATE meta SET v='12' WHERE k='schema';
