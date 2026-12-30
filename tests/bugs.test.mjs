// The bug reports sent to RN Admin, against a real MySQL and a stand-in on localhost (invented data only). Run from the dashboard's folder:
//   TEST_DB_PORT=3399 TEST_DB_PASSWORD=x node --test tests/bugs.test.mjs
// It runs a COPY of server.mjs in a temporary folder; the "installation" is a temporary folder too. The 5-minute sync is 9 s here.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SRC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.MANAGER_PORT || 3702), DB_PORT = process.env.TEST_DB_PORT || '3399', DB_PASSWORD = process.env.TEST_DB_PASSWORD || 'x';
const DB = 'dash_bugs_test', SYNC = 9000, TEXT = 'Tekst sekret i raportit';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-bugs-')), dir = path.join(tmp, 'dash'), root = path.join(tmp, 'install');
const mysqlBin = (() => { const base = 'C:/Program Files/MySQL'; for (const d of fs.existsSync(base) ? fs.readdirSync(base).sort().reverse() : []) { const p = path.join(base, d, 'bin', 'mysql.exe'); if (fs.existsSync(p)) return p; } return 'mysql'; })();
const sql = (text, db) => execFileSync(mysqlBin, ['--no-defaults', '-h127.0.0.1', '-P' + DB_PORT, '-uroot', '-N', '-B', '-e', text, ...(db ? [db] : [])], { env: { ...process.env, MYSQL_PWD: DB_PASSWORD }, encoding: 'utf8' }).trim();
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));

let dash = null, out = '', mode = 'ok', state = 'new', calls = [];
const rn = http.createServer((req, res) => {
  let t = ''; req.on('data', (d) => { t += d; });
  req.on('end', () => {
    const body = JSON.parse(t); calls.push({ at: Date.now(), body });
    if (mode === 'down') return req.socket.destroy();
    if (mode === '429') { res.writeHead(429, { 'Retry-After': '14' }); return res.end('{"ok":false}'); }
    if (mode === '500') { res.writeHead(500); return res.end('x'); }
    return res.end(JSON.stringify({ ok: true, saved: body.reports.map((r) => r.id), status: Object.fromEntries(body.ask.map((id) => [id, state])) }));
  });
});
/** A report saved by the program: the row, then the file. */
function save(n = 1) {
  const ids = Array.from({ length: n }, () => crypto.randomBytes(12).toString('hex'));
  sql('INSERT INTO bug_reports (id,reporter,reporter_name,reporter_role,location_name,page,message,rn_state) VALUES ' + ids.map((id) => `('${id}','p1','Emri Sekret','punonjes','Pika 1','Profili','${TEXT}','wait')`).join(','), DB);
  fs.writeFileSync(path.join(root, 'bug-report.txt'), String(Date.now()));
  return ids;
}
const count = (s) => Number(sql(`SELECT COUNT(*) FROM bug_reports WHERE rn_state='${s}'`, DB));
async function until(check, ms) { const end = Date.now() + ms; while (Date.now() < end) { if (check()) return true; await wait(100); } return false; }
const quiet = async () => { sql('DELETE FROM bug_reports', DB); await wait(500); calls = []; };

before(async () => {
  sql(`DROP DATABASE IF EXISTS ${DB}; CREATE DATABASE ${DB} CHARACTER SET utf8mb4; CREATE TABLE ${DB}.hrsystem_developer_settings (setting_key VARCHAR(100) PRIMARY KEY, setting_value TEXT NOT NULL);
    CREATE TABLE ${DB}.bug_reports (id CHAR(24) PRIMARY KEY, reporter VARCHAR(50), reporter_name VARCHAR(150), reporter_role VARCHAR(20), location_name VARCHAR(150), page VARCHAR(200), message TEXT, device VARCHAR(300), app_version VARCHAR(40), created DATETIME(3) NOT NULL DEFAULT (UTC_TIMESTAMP(3)), rn_state VARCHAR(10))`);
  await new Promise((ok) => rn.listen(0, '127.0.0.1', ok));
  fs.mkdirSync(path.join(dir, 'public'), { recursive: true }); fs.mkdirSync(root, { recursive: true });
  fs.copyFileSync(path.join(SRC, 'server.mjs'), path.join(dir, 'server.mjs'));
  fs.copyFileSync(path.join(SRC, 'public', 'index.html'), path.join(dir, 'public', 'index.html'));
  fs.writeFileSync(path.join(dir, 'instances.json'), JSON.stringify({ instances: [{ id: 't', name: 'Kompania Test', root, data: root + 'Data', task: 'HRSystem-Test-None' }] }));
  fs.writeFileSync(path.join(root, 'current.txt'), '1.0.0');
  fs.writeFileSync(path.join(root, '.env'), `DB_HOST=127.0.0.1\nDB_PORT=${DB_PORT}\nDB_USER=root\nDB_PASSWORD=${DB_PASSWORD}\nDB_NAME=${DB}\nPORT=3998\n`);
  fs.writeFileSync(path.join(root, 'dashboard-settings.json'), JSON.stringify({ notify: { on: false }, autoBackup: false, autoUpdate: false }));
  dash = spawn(process.execPath, ['server.mjs'], { cwd: dir, env: { ...process.env, MANAGER_PORT: String(PORT), HR_PMA_AUTO: '0', HR_BUGS_MS: String(SYNC), HR_BUGS_TICK_MS: '1000', HR_BUGS_URL: `http://127.0.0.1:${rn.address().port}/?rn_bugs=sync` } });
  dash.stdout.on('data', (d) => { out += d; }); dash.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 50; i++) { if (await fetch(`http://127.0.0.1:${PORT}/`).then((r) => r.ok).catch(() => false)) break; await wait(200); }
  await wait(3000); // the first look at the file
});
after(() => { if (dash) dash.kill(); rn.close(); sql(`DROP DATABASE IF EXISTS ${DB}`); fs.rmSync(tmp, { recursive: true, force: true }); });

test('a report goes out within a few seconds, with the same body as before', async () => {
  const start = Date.now(), [id] = save();
  assert.ok(await until(() => calls.length > 0, 7000), 'sent: ' + out);
  assert.ok(calls[0].at - start < 6500, String(calls[0].at - start));
  const b = calls[0].body;
  assert.deepEqual(Object.keys(b).sort(), ['ask', 'company', 'install', 'reports', 'version']);
  assert.equal(b.company, 'Kompania Test'); assert.equal(b.reports[0].id, id); assert.ok(!JSON.stringify(b).includes('Emri Sekret'));
  assert.ok(await until(() => count('new') === 1, 3000));
});
test('the sync goes on while a report is open and stops when all are fixed', async () => {
  state = 'fixed'; calls = [];
  assert.ok(await until(() => count('fixed') === 1, SYNC + 3000));
  await wait(300); calls = []; await wait(SYNC + 2500); assert.equal(calls.length, 0); state = 'new';
});
test('reports made close together go out in one request, at most 20 in each', async () => {
  await quiet(); save(1); await wait(300); save(1); await wait(300); save(2);
  assert.ok(await until(() => count('new') === 4, 7000)); assert.equal(calls.filter((c) => c.body.reports.length).length, 1); assert.equal(calls[0].body.reports.length, 4);
  await quiet(); save(23); assert.ok(await until(() => count('new') === 23, 9000));
  assert.deepEqual(calls.map((c) => c.body.reports.length).filter(Boolean), [20, 3]);
});
for (const bad of ['down', '500']) test(`${bad}: the report waits and goes out with the next sync, once`, async () => {
  await quiet(); mode = bad; const [id] = save();
  assert.ok(await until(() => calls.length > 0, 7000)); await wait(300); assert.equal(count('wait'), 1);
  mode = 'ok'; calls = []; assert.ok(await until(() => count('new') === 1, SYNC + 4000));
  assert.deepEqual(calls.flatMap((c) => c.body.reports.map((r) => r.id)), [id]);
});
test('429: nothing before Retry-After, then the report goes out', async () => {
  await quiet(); mode = '429'; save(); assert.ok(await until(() => calls.length > 0, 7000));
  const refused = calls[0].at; mode = 'ok'; await wait(1000); save();
  assert.ok(await until(() => count('new') === 2, 14000 + SYNC + 4000)); assert.ok(calls[1].at - refused >= 14000, String(calls[1].at - refused)); assert.equal(calls[1].body.reports.length, 2);
});
test('neither the installation id nor a text is in a log', async () => {
  sql('RENAME TABLE hrsystem_developer_settings TO away', DB); await quiet(); save(); await wait(6000); sql('RENAME TABLE away TO hrsystem_developer_settings', DB);
  const id = sql("SELECT setting_value FROM hrsystem_developer_settings WHERE setting_key='bugs_install'", DB); assert.match(id, /^[0-9a-f-]{36}$/);
  const texts = [out]; for (const d of [dir, root]) for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isFile() && f !== 'server.mjs') texts.push(fs.readFileSync(p, 'utf8')); }
  assert.ok(texts.some((t) => t.includes('Raportet e gabimeve te Rogest Network')), 'the failures are noted');
  for (const t of texts) { assert.ok(!t.includes(id)); assert.ok(!t.includes(TEXT)); assert.ok(!/bugs_install/.test(t) || t.startsWith('<!doctype')); }
});
