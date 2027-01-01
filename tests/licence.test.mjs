// The licence in the dashboard, against a real MySQL and a stand-in of RN Admin (invented data only). Run from the dashboard's folder:
//   TEST_DB_PORT=3399 TEST_DB_PASSWORD=x node --test tests/licence.test.mjs
// It starts a COPY of server.mjs in a temporary folder with the two licence constants replaced (a test key pair, the stand-in's address): the
// real file has no switch for that. The "installation" is a temporary folder whose updater.ps1 only writes a line; nothing real is touched.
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
const PORT = Number(process.env.MANAGER_PORT || 3701), DB_PORT = process.env.TEST_DB_PORT || '3399', DB_PASSWORD = process.env.TEST_DB_PASSWORD || 'x';
const DB = 'dash_licence_test', KEY = 'HRS-TEST-TEST-0001', STOP = 'Përditësimet janë ndalur: licenca ka skaduar. Kontaktoni Rogest Network.';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-licence-')), dir = path.join(tmp, 'dash'), root = path.join(tmp, 'install');
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const rawKey = Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64');
const day = (n) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade' }).format(new Date(Date.now() + n * 86400000));
const mysqlBin = (() => { const base = 'C:/Program Files/MySQL'; for (const d of fs.existsSync(base) ? fs.readdirSync(base).sort().reverse() : []) { const p = path.join(base, d, 'bin', 'mysql.exe'); if (fs.existsSync(p)) return p; } return 'mysql'; })();
const sql = (text, db) => execFileSync(mysqlBin, ['--no-defaults', '-h127.0.0.1', '-P' + DB_PORT, '-uroot', '-N', '-B', '-e', text, ...(db ? [db] : [])], { env: { ...process.env, MYSQL_PWD: DB_PASSWORD }, encoding: 'utf8' }).trim();
const value = (k) => sql(`SELECT setting_value FROM hrsystem_developer_settings WHERE setting_key='licence_${k}'`, DB);

let answer = { plan: 'life', status: 'active', exp: null, code: 200 }, asked = [], dash = null, out = '', session = '';
const sign = (fields) => { const body = Buffer.from(JSON.stringify({ v: 1, company: 'Kompania Test', iat: 1, ...fields })); return body.toString('base64url') + '.' + crypto.sign(null, body, privateKey).toString('base64url'); };
const rn = http.createServer((req, res) => {
  let t = ''; req.on('data', (d) => { t += d; });
  req.on('end', () => { const b = JSON.parse(t); asked.push(b); res.writeHead(answer.code); res.end(JSON.stringify(answer.code === 200 ? { ok: true, ...(answer.mobile_code === undefined ? {} : { mobile_code: answer.mobile_code }), token: sign({ key: b.key, install: b.install, plan: answer.plan, status: answer.status, exp: answer.exp, ...answer.more }) } : { ok: false })); });
});
const post = async (route, body) => { const r = await fetch(`http://127.0.0.1:${PORT}/api/${route}`, { method: 'POST', headers: { 'X-Manager-Key': session, 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) }); return { status: r.status, body: await r.json() }; };
const licence = (body) => post('licence?id=t', body);
/** Puts a licence straight into the database, as the program would. */
const store = async (fields) => { sql(`REPLACE INTO hrsystem_developer_settings (setting_key,setting_value) VALUES ('licence_token','${sign({ key: KEY, install: value('install'), status: 'active', ...fields })}')`, DB); };
const runs = () => { try { return fs.readFileSync(path.join(root, 'updated.txt'), 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };
async function update(expected) {
  const before = runs(), r = await post('update?id=t');
  if (!expected) { assert.equal(r.status, 400); assert.equal(r.body.error, STOP); assert.equal(runs(), before); return; }
  assert.equal(r.status, 200, JSON.stringify(r.body));
  for (let i = 0; i < 100; i++) { const j = await (await fetch(`http://127.0.0.1:${PORT}/api/job?id=t`)).json(); if (j && j.state !== 'running') break; await new Promise((ok) => setTimeout(ok, 200)); }
  assert.equal(runs(), before + 1);
}

before(async () => {
  sql(`DROP DATABASE IF EXISTS ${DB}; CREATE DATABASE ${DB} CHARACTER SET utf8mb4; CREATE TABLE ${DB}.hrsystem_developer_settings (setting_key VARCHAR(100) PRIMARY KEY, setting_value TEXT NOT NULL)`);
  await new Promise((ok) => rn.listen(0, '127.0.0.1', ok));
  fs.mkdirSync(path.join(dir, 'public'), { recursive: true }); fs.mkdirSync(root, { recursive: true });
  const code = fs.readFileSync(path.join(SRC, 'server.mjs'), 'utf8');
  const swapped = code.replace(/const LICENCE_PUBLIC_KEY = '[^']+'/, `const LICENCE_PUBLIC_KEY = '${rawKey}'`).replace(/const LICENCE_URL = '[^']+'/, `const LICENCE_URL = 'http://127.0.0.1:${rn.address().port}/'`);
  assert.notEqual(swapped, code);
  const local = swapped.replace('const MOBILE_ADDRESS = /^https:', 'const MOBILE_ADDRESS = /^https?:'); assert.notEqual(local, swapped); // http for the stand-in below
  fs.writeFileSync(path.join(dir, 'server.mjs'), local);
  fs.copyFileSync(path.join(SRC, 'public', 'index.html'), path.join(dir, 'public', 'index.html'));
  fs.writeFileSync(path.join(dir, 'instances.json'), JSON.stringify({ instances: [{ id: 't', name: 'Test', root, data: root + 'Data', task: 'HRSystem-Test-None' }] }));
  fs.writeFileSync(path.join(root, 'current.txt'), '1.0.0');
  fs.writeFileSync(path.join(root, '.env'), `DB_HOST=127.0.0.1\nDB_PORT=${DB_PORT}\nDB_USER=root\nDB_PASSWORD=${DB_PASSWORD}\nDB_NAME=${DB}\nPORT=3999\nAPP_ORIGIN=https://test.example\n`);
  fs.writeFileSync(path.join(root, 'dashboard-settings.json'), JSON.stringify({ notify: { on: false }, autoBackup: false, autoUpdate: false }));
  fs.writeFileSync(path.join(root, 'updater.ps1'), "Add-Content -Path (Join-Path $env:HRSYSTEM_ROOT 'updated.txt') -Value 'x'\r\nWrite-Output 'ok'\r\n");
  dash = spawn(process.execPath, ['server.mjs'], { cwd: dir, env: { ...process.env, MANAGER_PORT: String(PORT), HR_PMA_AUTO: '0', HR_NIGHT_TICK_MS: '500' } });
  dash.stdout.on('data', (d) => { out += d; }); dash.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 50 && !session; i++) {
    await new Promise((ok) => setTimeout(ok, 200));
    const page = await fetch(`http://127.0.0.1:${PORT}/`).then((r) => r.text()).catch(() => '');
    session = (/const KEY = '([0-9a-f]{48})'/.exec(page) || [])[1] || '';
  }
  assert.ok(session, 'the dashboard started: ' + out);
});
after(() => { if (dash) dash.kill(); rn.close(); sql(`DROP DATABASE IF EXISTS ${DB}`); fs.rmSync(tmp, { recursive: true, force: true }); });

test('no key: no update of the program or of the dashboard', async () => {
  await update(false);
  assert.equal((await post('dashboard-update?id=t')).body.error, STOP);
  assert.equal((await post('rollback?id=t&to=2.0.0&source=repo')).body.error, STOP);
});
test('a key that is not right, unknown, bound elsewhere, or no network: nothing is saved', async () => {
  assert.match((await licence({ key: 'abc' })).body.error, /HRS-XXXX/);
  for (const [code, text] of [[401, 'Çelësi nuk ekziston.'], [409, 'Ky çelës përdoret në një server tjetër. Kontaktoni Rogest Network.'], [500, 'Nuk u lidh me serverin, provoni prapë.']]) {
    answer = { ...answer, code }; assert.equal((await licence({ key: KEY })).body.error, text);
  }
  answer = { plan: 'year', status: 'active', exp: day(-1), code: 200 }; assert.match((await licence({ key: KEY })).body.error, /ka skaduar/);
  answer = { plan: 'life', status: 'revoked', exp: null, code: 200 }; assert.match((await licence({ key: KEY })).body.error, /anuluar/);
  assert.equal(value('key'), ''); assert.match(value('install'), /^[0-9a-f-]{36}$/);
});
test('a licence for life: saved for the program, updates go on, the key is masked and the token stays inside', async () => {
  answer = { plan: 'life', status: 'active', exp: null, code: 200 }; asked = [];
  const r = await licence({ key: KEY.toLowerCase() });
  assert.equal(r.status, 200); assert.equal(r.body.plan, 'life'); assert.equal(r.body.state, 'active'); assert.equal(r.body.updates, true); assert.equal(r.body.key, 'HRS-••••-••••-0001');
  assert.deepEqual(asked, [{ key: KEY, install: value('install'), host: 'test.example', version: '1.0.0' }]);
  assert.equal(value('key'), KEY); assert.ok(value('token')); assert.ok(!JSON.stringify(r.body).includes(value('token')));
  await update(true);
  assert.notEqual((await post('dashboard-update?id=t')).body.error, STOP); // past the licence: "not installed" on a copy
});
test('yearly: updates until the day before the expiry day; blocked from that day on, also in the 7 days of the program', async () => {
  answer = { ...answer, code: 500 };
  await store({ plan: 'year', exp: day(60) }); await update(true);
  await store({ plan: 'year', exp: day(1) }); await update(true);
  for (const n of [0, -1, -10, -20]) { await store({ plan: 'year', exp: day(n) }); await update(false); }
});
test('revoked, another installation or a changed token: blocked', async () => {
  await store({ plan: 'life', status: 'revoked' }); await update(false);
  await store({ plan: 'life', install: crypto.randomUUID() }); await update(false);
  await store({ plan: 'life' }); const good = value('token');
  sql(`UPDATE hrsystem_developer_settings SET setting_value='${Buffer.from(JSON.stringify({ v: 1, key: KEY, install: value('install'), plan: 'life', status: 'active' })).toString('base64url')}.${good.split('.')[1]}' WHERE setting_key='licence_token'`, DB);
  await update(false);
});
test('no network keeps the old token; a renewal opens the updates again', async () => {
  await store({ plan: 'year', exp: day(20) }); const old = value('token');
  answer = { ...answer, code: 500 }; assert.equal((await licence({})).status, 400); assert.equal(value('token'), old); assert.equal(value('error'), 'licence_offline'); await update(true);
  await store({ plan: 'year', exp: day(-3) });
  answer = { plan: 'year', status: 'active', exp: day(362), code: 200 }; const r = await licence({});
  assert.equal(r.body.updates, true); assert.equal(value('error'), ''); await update(true);
});
test('the certificate: number, address and start come from the signed token; an older answer has none; another address is refused', async () => {
  const url = 'https://rogestnetwork.com/verifiko?n=7&v=0123456789abcdef';
  answer = { plan: 'year', status: 'active', exp: day(200), code: 200, more: { cert_no: 'RN-HRS-0007', cert_url: url, start: day(-165) } }; let r = await licence({});
  assert.equal(r.body.certNo, 'RN-HRS-0007'); assert.equal(r.body.certUrl, url); assert.equal(r.body.start, day(-165)); assert.equal(r.body.key, 'HRS-••••-••••-0001'); assert.ok(!JSON.stringify(r.body).includes(KEY));
  answer = { ...answer, more: {} }; r = await licence({});
  assert.equal(r.status, 200); assert.equal(r.body.certNo, ''); assert.equal(r.body.certUrl, ''); assert.equal(r.body.start, null); assert.equal(r.body.state, 'active');
  for (const bad of ['http://rogestnetwork.com/verifiko?n=7&v=1', 'https://rogestnetwork.com.example.org/verifiko?n=7', 'https://example.org/verifiko?n=7', 'javascript:alert(1)', url + '"><script>', 7]) {
    answer = { ...answer, more: { cert_no: '<b>', cert_url: bad, start: 'x' } }; r = await licence({}); assert.equal(r.status, 200); assert.equal(r.body.certUrl, ''); assert.equal(r.body.certNo, ''); assert.equal(r.body.start, null);
  }
});
test('the mobile app: access from the token, the code with the answer, a new id, nothing without access', async () => {
  const mobile = (q = '') => post('mobile?id=t' + q), setting = (k) => sql(`SELECT setting_value FROM hrsystem_developer_settings WHERE setting_key='${k}'`, DB);
  const cid = 'ab'.repeat(16), on = { mobile_access: true, mobile_until: null, mobile_unlimited: true };
  sql(`REPLACE INTO hrsystem_developer_settings VALUES ('mobile_connect_id','${cid}'),('mobile_base_url','https://hr.kompania.test')`, DB);
  const access = async (more, rest = {}) => { await store({ plan: 'life', ...more, ...rest }); return (await mobile()).body; };
  for (const more of [{}, { mobile_access: true }, { ...on, mobile_access: 'true' }, { mobile_access: true, mobile_until: day(-1), mobile_unlimited: false }, { ...on, status: 'revoked' }, { ...on, plan: 'year', exp: day(-8) }]) {
    assert.deepEqual(await access(more), { active: false }, JSON.stringify(more));
    assert.equal((await mobile('&change=1')).status, 400);
  }
  assert.equal(setting('mobile_connect_id'), cid);
  const last = await access({ mobile_access: true, mobile_until: day(0), mobile_unlimited: false });
  assert.deepEqual(last, { active: true, until: day(0), unlimited: false, cid, url: 'https://hr.kompania.test', code: '', name: last.name, logo: '' });
  answer = { plan: 'life', status: 'active', exp: null, code: 200, more: on, mobile_code: '123456' }; asked = [];
  assert.deepEqual((await licence({})).body.mobile, { active: true, until: null, unlimited: true });
  assert.deepEqual(asked[0].mobile, { url: 'https://hr.kompania.test', cid }); assert.equal(value('mobile_code'), cid + ':123456'); assert.equal((await mobile()).body.code, '123456');
  answer.mobile_code = '654321'; const next = (await mobile('&change=1')).body;
  assert.match(next.cid, /^[a-f0-9]{32}$/); assert.notEqual(next.cid, cid); assert.equal(next.code, '654321'); assert.equal(setting('mobile_connect_id'), next.cid);
  answer.code = 500; const alone = (await mobile('&change=1')).body; assert.notEqual(alone.cid, next.cid); assert.equal(alone.code, ''); // no old code under a new QR
  answer.code = 200; answer.mobile_code = '<b>1'; await licence({}); assert.equal((await mobile()).body.code, '');
  sql("UPDATE hrsystem_developer_settings SET setting_value='http://hr.kompania.test' WHERE setting_key='mobile_base_url'", DB); asked = []; await licence({}); assert.equal(asked[0].mobile, undefined);
  sql("UPDATE hrsystem_developer_settings SET setting_value='javascript:alert(1)' WHERE setting_key='mobile_base_url'", DB); assert.equal((await mobile()).body.url, '');
  sql("DELETE FROM hrsystem_developer_settings WHERE setting_key LIKE 'mobile%' OR setting_key='licence_mobile_code'", DB); delete answer.mobile_code;
});
test('the public address is found by itself: only one that answers as this installation, never over a stored one', async () => {
  const cid = 'cd'.repeat(16), setting = (k) => sql(`SELECT setting_value FROM hrsystem_developer_settings WHERE setting_key='${k}'`, DB), file = path.join(root, 'dashboard-settings.json');
  const site = (id) => new Promise((ok) => { const s = http.createServer((q, r) => { const mine = q.url === '/api/mobile/config?cid=' + id; r.writeHead(mine ? 200 : 404); r.end(JSON.stringify({ mobileActive: mine })); }); s.listen(0, '::1', () => ok(s)); });
  const [other, mine] = [await site('0'.repeat(32)), await site(cid)], url = (s) => `http://[::1]:${s.address().port}`;
  const names = (domainsSeen, domainsHidden = []) => fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), domainsSeen, domainsHidden }));
  const card = async () => (await post('mobile?id=t')).body, pause = () => new Promise((ok) => setTimeout(ok, 20500));
  try {
    await store({ plan: 'life', mobile_access: true, mobile_until: null, mobile_unlimited: true }); answer = { plan: 'life', status: 'active', exp: null, code: 500 };
    sql(`REPLACE INTO hrsystem_developer_settings VALUES ('mobile_connect_id','${cid}')`, DB);
    names({ [url(other)]: '2027-01-02', 'http://x-y.trycloudflare.com': '2027-01-03', [url(mine)]: '2027-01-01' }, [url(mine)]);
    assert.equal((await card()).url, ''); assert.equal(setting('mobile_base_url'), ''); // another site, a temporary and a removed address
    names({ [url(other)]: '2027-01-02', [url(mine)]: '2027-01-01' }); await pause();
    const both = await Promise.all([card(), card()]); assert.deepEqual(both.map((m) => m.url), [url(mine), url(mine)]); assert.equal(setting('mobile_base_url'), url(mine));
    sql("UPDATE hrsystem_developer_settings SET setting_value='https://own.test' WHERE setting_key='mobile_base_url'", DB); assert.equal((await card()).url, 'https://own.test');
  } finally { other.close(); mine.close(); names({}); sql("DELETE FROM hrsystem_developer_settings WHERE setting_key LIKE 'mobile%'", DB); }
});
test('the night backup: made while the licence works, also in the 7 days; stopped once it has stopped; never stopped by an unclear answer', async () => {
  const file = path.join(root, 'dashboard-settings.json'), dumps = () => { try { return fs.readdirSync(path.join(root + 'Data', 'backups')).filter((f) => f.endsWith('.sql')); } catch { return []; } };
  const night = async () => {
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), notify: { on: false }, autoBackup: true, autoUpdate: false, autoBackupHour: new Date().getHours(), autoBackupLast: null }));
    for (let i = 0; i < 75; i++) { await new Promise((ok) => setTimeout(ok, 200)); let l = null; try { l = JSON.parse(fs.readFileSync(file, 'utf8')).autoBackupLast; } catch { /* being written */ } if (l && l.result !== 'started') return l.result; }
    return 'no run';
  };
  answer = { ...answer, code: 500 };
  await store({ plan: 'year', exp: day(-7) }); assert.equal(await night(), 'ok');
  const kept = dumps(); assert.ok(kept.length >= 1);
  for (const fields of [{ plan: 'year', exp: day(-8) }, { plan: 'life', status: 'revoked' }]) { await store(fields); assert.equal(await night(), 'licence'); assert.deepEqual(dumps(), kept); }
  assert.equal((await post('backup?id=t')).status, 200); // by hand it still works
  sql('RENAME TABLE hrsystem_developer_settings TO away', DB); assert.equal(await night(), 'ok'); sql('RENAME TABLE away TO hrsystem_developer_settings', DB);
  await store({ plan: 'life' }); assert.equal(await night(), 'ok');
  fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), autoBackup: false }));
});
test('neither the token nor the key is in a log', () => {
  const texts = [out]; for (const d of [dir, root]) for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isFile() && f !== 'server.mjs') texts.push(fs.readFileSync(p, 'utf8')); }
  for (const text of texts) { assert.ok(!text.includes(value('token'))); assert.ok(!text.includes(KEY)); }
});
