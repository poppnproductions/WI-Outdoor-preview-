// Wisconsin Outdoors v27.1 (Section 21.M): Moderation, the messaging status dashboard and the owner's messaging switches.
// Private messages: nobody in the admin can read an ordinary conversation. Only a REPORTED message (and the few
// messages just before it, frozen when it was reported) can be opened, only by Melissa or staff with the
// "messages" permission, and every look is written to the Activity log.

import { json, nowIso, randomId, clean, getSettings, recordDecision, notifyMember } from '../../shared/core.js';

const FLAG_KEYS = ['feature_feed', 'feature_dm', 'feature_bizmsg', 'messaging_kill', 'dm_require_verified', 'feed_require_verified', 'show_poppn'];
const WAITING = `status='active' AND reviewed_at IS NULL AND email_verified=0`;
const isOwner = (who) => who.role !== 'staff';
const can = (who, perm) => isOwner(who) || !!(who.perms && who.perms[perm]);
const whoLabel = (who) => who.email + (who.role === 'staff' ? ' (staff: ' + who.name + ')' : '');
const TABLE = { post: 'posts', comment: 'post_comments', topic: 'forum_topics', reply: 'forum_replies' };

async function readBody(req) { try { return JSON.parse((await req.text()) || '{}'); } catch { return {}; } }
async function log(db, who, action, target, detail, reason) {
  await db.prepare(`INSERT INTO audit_log (who,action,target,detail,created_at,reason,panel) VALUES (?,?,?,?,?,?,?)`)
    .bind(whoLabel(who), action, target, detail ? String(detail).slice(0, 400) : null, nowIso(), reason || null, who.role === 'staff' ? 'staff panel' : 'owner admin').run();
}
const shortAcct = (a) => a ? { id: a.id, number: a.number, name: a.name, handle: a.handle || null, type: a.type, reviewed: !!(a.reviewed_at || a.email_verified), adult: a.adult == null ? null : Number(a.adult), dm_suspended: !!Number(a.dm_suspended), status: a.status } : null;

// Returns a plain object (the admin worker turns it into JSON and records changes in the Activity log), or null when the path is not ours.
export async function moderationApi(req, env, url, who) {
  const db = env.DB, m = req.method, seg = url.pathname.split('/').filter(Boolean); // ['api','moderation',...]
  if (seg[1] !== 'moderation') return null;
  const part = seg[2] || '';
  const n = nowIso();

  // ----- status dashboard: counts only, never message text -----
  if (part === 'status' && m === 'GET') {
    if (!can(who, 'moderate') && !can(who, 'messages')) return { ok: false, error: 'Your staff login can\'t moderate.' };
    const s = await getSettings(db), day = new Date(Date.now() - 864e5).toISOString();
    const c = async (sql, ...a) => (await db.prepare(sql).bind(...a).first()).n || 0;
    return { ok: true, owner: isOwner(who),
      flags: Object.fromEntries(FLAG_KEYS.map((k) => [k, s[k] === '1'])), ai_business_replies: false, ai_note: 'Automatic AI replies for businesses are not built into this version and stay off.',
      counts: {
        posts_waiting: await c(`SELECT COUNT(*) AS n FROM posts WHERE status='pending'`),
        comments_waiting: await c(`SELECT COUNT(*) AS n FROM post_comments WHERE status='pending'`),
        reports_open: await c(`SELECT COUNT(*) AS n FROM reports WHERE status='open'`),
        message_reports_open: await c(`SELECT COUNT(*) AS n FROM reports WHERE status='open' AND object_type='message'`),
        appeals_open: await c(`SELECT COUNT(*) AS n FROM appeals WHERE status='open'`),
        posts_24h: await c(`SELECT COUNT(*) AS n FROM posts WHERE created_at>?`, day),
        messages_24h: await c(`SELECT COUNT(*) AS n FROM messages WHERE created_at>? AND auto IS NULL`, day),
        conversations: await c(`SELECT COUNT(*) AS n FROM conversations`),
        requests_waiting: await c(`SELECT COUNT(*) AS n FROM conversations WHERE status='request'`),
        spam_blocked_24h: await c(`SELECT COUNT(*) AS n FROM moderation WHERE object_type='message' AND decision='blocked' AND created_at>?`, day),
        flagged_24h: await c(`SELECT COUNT(*) AS n FROM messages WHERE spam_score>=40 AND created_at>?`, day),
        businesses_on: await c(`SELECT COUNT(*) AS n FROM biz_messaging WHERE enabled=1`),
        dm_suspended: await c(`SELECT COUNT(*) AS n FROM accounts WHERE dm_suspended=1`),
        members_waiting: await c(`SELECT COUNT(*) AS n FROM accounts WHERE ${WAITING}`),
      } };
  }

  // ----- owner switches: pause the feed, private messages, business messages, or everything -----
  if (part === 'flags' && m === 'POST') {
    if (!isOwner(who)) return { ok: false, error: 'Only Melissa can change these switches.' };
    const b = await readBody(req), changes = {};
    const s = await getSettings(db);
    for (const k of FLAG_KEYS) if (k in b) {
      const v = b[k] ? '1' : '0';
      if (s[k] !== v) changes[k] = [s[k], v];
      await db.prepare(`INSERT INTO settings (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`).bind(k, v).run();
      // The Popp'N switch also shows/hides the Popp'N Productions listing itself (never deletes it).
      if (k === 'show_poppn') await db.prepare(`UPDATE listings SET status=?, updated_at=? WHERE id='wo-poppn' AND status IN ('published','hidden')`).bind(v === '1' ? 'published' : 'hidden', new Date().toISOString()).run();
    }
    if ('ai_business_replies' in b && b.ai_business_replies) return { ok: false, error: 'Automatic AI business replies are not available in this version. They stay off.' };
    return { ok: true, message: b.messaging_kill ? 'All new messages are stopped. Existing conversations are kept.' : 'Saved.', _audit: { changes, reason: clean(b._reason, 300) || null } };
  }

  // ----- new members waiting for a review (they can sign in and look around, but not post, reply or message yet) -----
  if (part === 'members' && m === 'GET') {
    if (!can(who, 'moderate') && !(who.perms && who.perms.accounts)) return { ok: false, error: 'Your staff login can\'t review members.' };
    const { results } = await db.prepare(`SELECT id,number,name,email,type,town,county,state,created_at,adult FROM accounts WHERE ${WAITING} ORDER BY created_at LIMIT 200`).all();
    return { ok: true, items: results.map((a) => ({ ...a, email: isOwner(who) || (who.perms && who.perms.accounts) ? a.email : null })) };
  }
  // ----- reports queue -----
  if (part === 'reports' && m === 'GET' && !seg[3]) {
    if (!can(who, 'moderate') && !can(who, 'messages')) return { ok: false, error: 'Your staff login can\'t moderate.' };
    const st = url.searchParams.get('status') === 'closed' ? 'closed' : 'open';
    const { results } = await db.prepare(`SELECT id,object_type,object_id,account_id,reported_account,reason,details,status,created_at,resolved_at,resolved_by,outcome,note FROM reports WHERE status=? ORDER BY created_at DESC LIMIT 300`).bind(st).all();
    const items = [];
    for (const r of results) {
      const ra = r.reported_account ? await db.prepare(`SELECT * FROM accounts WHERE id=?`).bind(r.reported_account).first() : null;
      const rb = r.account_id ? await db.prepare(`SELECT id,number,name,handle FROM accounts WHERE id=?`).bind(r.account_id).first() : null;
      const prior = r.reported_account ? (await db.prepare(`SELECT COUNT(*) AS n FROM reports WHERE reported_account=? AND id!=?`).bind(r.reported_account, r.id).first()).n : 0;
      // Message reports are listed for moderators without any text. Opening the evidence needs the "messages" permission.
      items.push({ ...r, private: r.object_type === 'message', can_open: r.object_type === 'message' ? can(who, 'messages') : can(who, 'moderate'), reported: shortAcct(ra), reporter: rb, prior_reports: prior });
    }
    return { ok: true, items, canMessages: can(who, 'messages') };
  }
  if (part === 'reports' && seg[3] && m === 'GET') {
    const r = await db.prepare(`SELECT * FROM reports WHERE id=?`).bind(seg[3]).first();
    if (!r) return { ok: false, error: 'Not found' };
    if (r.object_type === 'message' ? !can(who, 'messages') : !can(who, 'moderate')) {
      await log(db, who, 'Was refused reported-message evidence (no permission)', 'report:' + r.id, null);
      return { ok: false, error: r.object_type === 'message' ? 'Only Melissa, or staff she gives the "reported private messages" permission, can open reported messages.' : 'Your staff login can\'t moderate.' };
    }
    let evidence = null; try { evidence = JSON.parse(r.evidence || 'null'); } catch { evidence = null; }
    if (r.object_type === 'message') {
      await log(db, who, 'Viewed reported private message evidence', 'report:' + r.id, 'conversation ' + (evidence && evidence.conv_id || '?'), 'moderation review');
      if (evidence && Array.isArray(evidence.messages)) {
        const ids = [...new Set(evidence.messages.map((x) => x.sender_id))];
        const names = {};
        for (const id of ids) { const a = await db.prepare(`SELECT number,name,handle FROM accounts WHERE id=?`).bind(id).first(); names[id] = a ? `${a.name} (${a.number})` : id; }
        evidence.messages = evidence.messages.map((x) => ({ ...x, sender: names[x.sender_id], reported: x.id === evidence.reported_message }));
      }
    }
    let history = null;
    if (TABLE[r.object_type]) history = await itemHistory(db, r.object_type, r.object_id);
    const ra = r.reported_account ? await db.prepare(`SELECT * FROM accounts WHERE id=?`).bind(r.reported_account).first() : null;
    const warnings = r.reported_account ? (await db.prepare(`SELECT id,reason,note,who,created_at FROM mod_warnings WHERE account_id=? ORDER BY created_at DESC LIMIT 20`).bind(r.reported_account).all()).results : [];
    return { ok: true, report: { ...r, evidence }, reported: shortAcct(ra), warnings, history };
  }
  if (part === 'reports' && seg[3] && seg[4] === 'resolve' && m === 'POST') {
    const r = await db.prepare(`SELECT * FROM reports WHERE id=?`).bind(seg[3]).first();
    if (!r) return { ok: false, error: 'Not found' };
    if (r.object_type === 'message' ? !can(who, 'messages') : !can(who, 'moderate')) return { ok: false, error: 'Your staff login can\'t decide this report.' };
    const b = await readBody(req);
    const outcome = ['dismiss', 'remove', 'warn', 'remove_warn', 'suspend_messages'].includes(b.outcome) ? b.outcome : null;
    if (!outcome) return { ok: false, error: 'Pick what to do.' };
    const reason = clean(b.reason, 200);
    if (outcome !== 'dismiss' && !reason) return { ok: false, error: 'Write the reason the member will see.' };
    const note = clean(b.note, 1000) || null;
    if (outcome === 'remove' || outcome === 'remove_warn') {
      if (r.object_type === 'message') await db.prepare(`UPDATE messages SET status='removed', removed_at=?, removed_by=? WHERE id=?`).bind(n, whoLabel(who), r.object_id).run();
      else if (TABLE[r.object_type]) await db.prepare(`UPDATE ${TABLE[r.object_type]} SET status='removed', updated_at=?, mod_reason=? WHERE id=?`).bind(n, 'Removed: ' + reason, r.object_id).run();
      await recordDecision(db, { objectType: r.object_type, objectId: r.object_id, account: r.reported_account, decision: 'removed', rule: 'person', reason, who: who.email, panel: 'moderation' });
      if (r.reported_account) await notifyMember(db, { to: r.reported_account, kind: 'moderation', text: `A moderator removed your ${r.object_type === 'message' ? 'message' : r.object_type}: ${reason}. You can appeal in My account.`, link: '#account/moderation', dedupe: 'removed:' + r.id });
    }
    if ((outcome === 'warn' || outcome === 'remove_warn') && r.reported_account) {
      await db.prepare(`INSERT INTO mod_warnings (id,account_id,reason,note,report_id,who,created_at) VALUES (?,?,?,?,?,?,?)`).bind(randomId('wn-', 10), r.reported_account, reason, note, r.id, whoLabel(who), n).run();
      await notifyMember(db, { to: r.reported_account, kind: 'moderation', text: `Warning from Wisconsin Outdoors moderators: ${reason}`, link: '#account/moderation', dedupe: 'warn:' + r.id });
    }
    if (outcome === 'suspend_messages' && r.reported_account) {
      await db.prepare(`UPDATE accounts SET dm_suspended=1, updated_at=? WHERE id=?`).bind(n, r.reported_account).run();
      await notifyMember(db, { to: r.reported_account, kind: 'moderation', text: `Your account can't send private messages for now: ${reason}. You can appeal in My account.`, link: '#account/moderation', dedupe: 'dmsusp:' + r.id });
    }
    await db.prepare(`UPDATE reports SET status='closed', resolved_at=?, resolved_by=?, outcome=?, note=? WHERE id=?`).bind(n, whoLabel(who), outcome, [reason, note].filter(Boolean).join(' — ') || null, r.id).run();
    return { ok: true, message: { dismiss: 'Closed with no action.', remove: 'Removed.', warn: 'Warning sent.', remove_warn: 'Removed and warning sent.', suspend_messages: 'Messaging turned off for that account.' }[outcome], _audit: { reason: reason || 'dismissed', changes: { report: [r.object_type + ' ' + r.object_id, outcome] } } };
  }

  // ----- full history of a post or comment: creator, times, edits, visibility, moderation and reports -----
  if (part === 'item' && m === 'GET') {
    if (!can(who, 'moderate')) return { ok: false, error: 'Your staff login can\'t moderate.' };
    if (!TABLE[seg[3]]) return { ok: false, error: 'Unknown item.' };
    const h = await itemHistory(db, seg[3], seg[4]);
    return h ? { ok: true, item: h } : { ok: false, error: 'Not found' };
  }

  // ----- appeals -----
  if (part === 'appeals' && m === 'GET') {
    if (!can(who, 'moderate')) return { ok: false, error: 'Your staff login can\'t moderate.' };
    const { results } = await db.prepare(`SELECT ap.*, a.number, a.name, a.handle FROM appeals ap LEFT JOIN accounts a ON a.id=ap.account_id ORDER BY ap.status='open' DESC, ap.created_at DESC LIMIT 200`).all();
    return { ok: true, items: results };
  }
  if (part === 'appeals' && seg[3] && m === 'POST') {
    if (!can(who, 'moderate')) return { ok: false, error: 'Your staff login can\'t moderate.' };
    const ap = await db.prepare(`SELECT * FROM appeals WHERE id=?`).bind(seg[3]).first();
    if (!ap || ap.status !== 'open') return { ok: false, error: 'That appeal is already decided.' };
    const b = await readBody(req);
    const decision = b.decision === 'reverse' ? 'reversed' : b.decision === 'uphold' ? 'upheld' : null;
    if (!decision) return { ok: false, error: 'Pick Keep the decision or Reverse it.' };
    const note = clean(b.note, 600);
    if (decision === 'reversed') {
      if (TABLE[ap.object_type]) await db.prepare(`UPDATE ${TABLE[ap.object_type]} SET status='published', updated_at=? WHERE id=? AND account_id=? AND status IN ('removed','rejected')`).bind(n, ap.object_id, ap.account_id).run();
      if (ap.object_type === 'messaging') await db.prepare(`UPDATE accounts SET dm_suspended=0 WHERE id=?`).bind(ap.account_id).run();
      if (ap.object_type === 'warning') await db.prepare(`UPDATE mod_warnings SET note=COALESCE(note,'')||' [withdrawn on appeal]' WHERE id=?`).bind(ap.object_id).run();
    }
    await db.prepare(`UPDATE appeals SET status=?, decision_note=?, decided_by=?, decided_at=? WHERE id=?`).bind(decision, note || null, whoLabel(who), n, ap.id).run();
    await notifyMember(db, { to: ap.account_id, kind: 'moderation', text: decision === 'reversed' ? 'Your appeal was accepted. ' + (note || '') : 'Your appeal was reviewed and the decision stays. ' + (note || ''), link: '#account/moderation', dedupe: 'appeal:' + ap.id });
    return { ok: true, message: decision === 'reversed' ? 'Reversed.' : 'Decision kept.', _audit: { reason: note || decision, changes: { appeal: ['open', decision] } } };
  }

  // ----- account controls: adult designation, messaging on/off, warnings -----
  if (part === 'accounts' && seg[3] && m === 'POST') {
    const b = await readBody(req);
    const a = await db.prepare(`SELECT * FROM accounts WHERE id=?`).bind(seg[3]).first();
    if (!a) return { ok: false, error: 'Not found' };
    const changes = {};
    if ('adult' in b) {
      if (!isOwner(who) && !(who.perms && who.perms.accounts)) return { ok: false, error: 'Your staff login can\'t change accounts.' };
      const v = b.adult === 1 || b.adult === true ? 1 : b.adult === 0 || b.adult === false ? 0 : null;
      await db.prepare(`UPDATE accounts SET adult=?, updated_at=? WHERE id=?`).bind(v, n, a.id).run();
      changes.adult = [a.adult, v];
    }
    if (b.review) {
      if (!can(who, 'moderate') && !(who.perms && who.perms.accounts)) return { ok: false, error: 'Your staff login can\'t review members.' };
      await db.prepare(`UPDATE accounts SET reviewed_at=?, reviewed_by=?, updated_at=? WHERE id=?`).bind(n, whoLabel(who), n, a.id).run();
      await notifyMember(db, { to: a.id, kind: 'moderation', text: 'Welcome! Your account was approved. You can now post, reply and send messages.', link: '#feed', dedupe: 'reviewed:' + a.id });
      changes.reviewed = [a.reviewed_at || null, n];
    }
    if ('dm_suspended' in b) {
      if (!can(who, 'moderate')) return { ok: false, error: 'Your staff login can\'t moderate.' };
      await db.prepare(`UPDATE accounts SET dm_suspended=?, updated_at=? WHERE id=?`).bind(b.dm_suspended ? 1 : 0, n, a.id).run();
      changes.dm_suspended = [a.dm_suspended, b.dm_suspended ? 1 : 0];
    }
    if (b.warn) {
      if (!can(who, 'moderate')) return { ok: false, error: 'Your staff login can\'t moderate.' };
      const reason = clean(b.warn, 200);
      await db.prepare(`INSERT INTO mod_warnings (id,account_id,reason,note,who,created_at) VALUES (?,?,?,?,?,?)`).bind(randomId('wn-', 10), a.id, reason, clean(b.note, 600) || null, whoLabel(who), n).run();
      await notifyMember(db, { to: a.id, kind: 'moderation', text: 'Warning from Wisconsin Outdoors moderators: ' + reason, link: '#account/moderation', dedupe: 'warnacct:' + a.id + ':' + n });
      changes.warning = [null, reason];
    }
    if (!Object.keys(changes).length) return { ok: false, error: 'Nothing to change.' };
    return { ok: true, message: 'Saved.', account: shortAcct(await db.prepare(`SELECT * FROM accounts WHERE id=?`).bind(a.id).first()), _audit: { changes, reason: clean(b._reason, 300) || null } };
  }
  if (part === 'accounts' && seg[3] && m === 'GET') {
    if (!can(who, 'moderate') && !(who.perms && who.perms.accounts)) return { ok: false, error: 'Your staff login can\'t see this.' };
    const a = await db.prepare(`SELECT * FROM accounts WHERE id=?`).bind(seg[3]).first();
    if (!a) return { ok: false, error: 'Not found' };
    const w = await db.prepare(`SELECT id,reason,note,who,created_at FROM mod_warnings WHERE account_id=? ORDER BY created_at DESC`).bind(a.id).all();
    const rep = await db.prepare(`SELECT id,object_type,reason,status,outcome,created_at FROM reports WHERE reported_account=? ORDER BY created_at DESC LIMIT 50`).bind(a.id).all();
    // Counts only. Never the text of their private messages.
    const msgs = await db.prepare(`SELECT COUNT(*) AS n FROM messages WHERE sender_id=?`).bind(a.id).first();
    return { ok: true, account: shortAcct(a), warnings: w.results, reports: rep.results, messages_sent: msgs.n };
  }
  return { ok: false, error: 'Unknown moderation request.' };
}

async function itemHistory(db, type, id) {
  const t = TABLE[type];
  const row = await db.prepare(`SELECT * FROM ${t} WHERE id=?`).bind(id).first();
  if (!row) return null;
  const a = row.account_id ? await db.prepare(`SELECT * FROM accounts WHERE id=?`).bind(row.account_id).first() : null;
  const [edits, mods, reps] = await Promise.all([
    db.prepare(`SELECT old_body,new_body,created_at FROM content_edits WHERE object_type=? AND object_id=? ORDER BY created_at`).bind(type, id).all(),
    db.prepare(`SELECT decision,rule,reason,created_at,undone_at FROM moderation WHERE object_type=? AND object_id=? ORDER BY created_at`).bind(type, id).all(),
    db.prepare(`SELECT id,reason,details,status,outcome,created_at,resolved_at FROM reports WHERE object_type=? AND object_id=? ORDER BY created_at`).bind(type, id).all(),
  ]);
  return { type, id, creator: shortAcct(a), creator_id: row.account_id, body: row.body, status: row.status, visibility: row.visibility || 'public', parent_id: row.parent_id || null,
    created_at: row.created_at, updated_at: row.updated_at, edited_at: row.edited_at || null, deleted_at: row.deleted_at || null,
    edits: edits.results, moderation: mods.results, reports: reps.results };
}
