// Proves the v27.1 rollback: build a v27.1 database with real data, run docs/v27.1-rollback.sql, check it matches v26, then upgrade again.
// Usage: node tests/rollback.mjs   (from the repository folder)
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { makeD1 } from './d1shim.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '..');
let pass = 0, fail = 0; const ok = (c, n) => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + n); };
const DB = makeD1();
const core = await import(path.join(root, 'shared/core.js'));
await core.ensureSchema(DB);
const cols = async (t) => (await DB.prepare(`SELECT name FROM pragma_table_info('${t}')`).all()).results.map((r) => r.name);
const tables = async () => (await DB.prepare(`SELECT name FROM sqlite_master WHERE type='table'`).all()).results.map((r) => r.name);
ok((await cols('accounts')).includes('adult') && (await tables()).includes('messages'), 'v27.1 database has the new tables and columns');
const n = core.nowIso();
await DB.prepare(`INSERT INTO accounts (id,number,type,name,email,status,created_at,updated_at,adult,handle) VALUES ('a1','WO-M-9001','member','Pat','pat@example.com','active',?,?,1,'pat')`).bind(n, n).run();
await DB.prepare(`INSERT INTO posts (id,account_id,author,body,status,created_at,updated_at,visibility,category) VALUES ('po-aaaaaaaaaa','a1','Pat','hello','published',?,?,'public','Fishing')`).bind(n, n).run();
await DB.prepare(`INSERT INTO post_comments (id,post_id,account_id,author,body,created_at,updated_at,parent_id) VALUES ('co-aaaaaaaaaa','po-aaaaaaaaaa','a1','Pat','hi',?,?,NULL)`).bind(n, n).run();
await DB.prepare(`INSERT INTO conversations (id,kind,status,created_at,last_at) VALUES ('cv-1','dm','active',?,?)`).bind(n, n).run();
await DB.prepare(`INSERT INTO messages (id,conv_id,sender_id,body,created_at) VALUES ('ms-1','cv-1','a1','secret',?)`).bind(n).run();
const sql = fs.readFileSync(path.join(root, 'docs/v27.1-rollback.sql'), 'utf8').split('\n').map((l) => l.replace(/--.*$/, '')).join('\n');
for (const st of sql.split(';').map((x) => x.trim()).filter(Boolean)) await DB.prepare(st).run();
const t = await tables();
ok(!['messages', 'conversations', 'conversation_members', 'follows', 'blocks', 'mutes', 'post_reactions', 'post_shares', 'biz_messaging', 'appeals', 'mod_warnings', 'content_edits'].some((x) => t.includes(x)), 'Rollback removes every v27.1 table');
ok(!(await cols('accounts')).some((c) => ['adult', 'handle', 'dm_privacy', 'bio', 'notify_prefs'].includes(c)) && !(await cols('posts')).includes('visibility') && !(await cols('post_comments')).includes('parent_id') && !(await cols('reports')).includes('evidence'), 'Rollback removes every v27.1 column');
ok((await DB.prepare(`SELECT COUNT(*) AS n FROM posts`).first()).n === 1 && (await DB.prepare(`SELECT COUNT(*) AS n FROM post_comments`).first()).n === 1 && (await DB.prepare(`SELECT COUNT(*) AS n FROM accounts WHERE id='a1'`).first()).n === 1, 'Posts, comments and accounts are kept');
ok((await DB.prepare(`SELECT v FROM meta WHERE k='schema'`).first()).v === '12', 'Database is marked as the v26 layout again');
// Uploading v27.1 a second time adds everything back (a fresh copy of the code, as a new Worker start would have).
const again = await import(path.join(root, 'shared/core.js') + '?again=1');
await again.ensureSchema(DB);
ok((await cols('accounts')).includes('adult') && (await tables()).includes('messages') && (await DB.prepare(`SELECT v FROM meta WHERE k='schema'`).first()).v === '13', 'Uploading v27.1 again re-adds everything cleanly');
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
