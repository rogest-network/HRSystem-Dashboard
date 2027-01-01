// HRSystem Dashboard: a small dashboard (health, speed, versions, backups, update, SQL) for the HRSystem installations.
// It runs on the company's own PC only (127.0.0.1) and has no npm dependencies. Start it with Menaxheri.bat.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import os from 'node:os';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import net from 'node:net';
import https from 'node:https';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream/promises';

const HERE = path.dirname(fileURLToPath(import.meta.url));
// In an installation the port is fixed (3500, see pickPort); MANAGER_PORT forces one, and on a development PC (not installed) it is 3700.
const PORT_FORCED = process.env.MANAGER_PORT ? Number(process.env.MANAGER_PORT) : null;
const CONFIG = path.join(HERE, fs.existsSync(path.join(HERE, 'instances.json')) ? 'instances.json' : 'instances.example.json');
// Sign-in key: OPTIONAL (owner, 2026-10-21: the dashboard is installed locally and opens with no sign-in). It is asked for only
// when manager/dashboard.key exists (or DASHBOARD_KEY is set), e.g. on a shared computer where other users could open it.
const KEY_FILE = path.join(HERE, 'dashboard.key');
function dashboardKey() {
  if (process.env.DASHBOARD_KEY) return process.env.DASHBOARD_KEY;
  return fs.existsSync(KEY_FILE) ? fs.readFileSync(KEY_FILE, 'utf8').trim() : '';
}
let LOGIN_KEY = dashboardKey();
let COOKIE = crypto.createHash('sha256').update('dashboard:' + LOGIN_KEY).digest('hex');
let SIGN_IN = LOGIN_KEY.length > 0;
const sameText = (a, b) => typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const authed = (req) => { if (!SIGN_IN) return true; const m = /(?:^|;\s*)mgr=([0-9a-f]+)/.exec(req.headers.cookie || ''); return !!m && sameText(m[1], COOKIE); };
let failures = []; // times of wrong keys: 5 in a minute locks the sign-in for a minute
// The sign-in page (only when a dashboard password is set): same type, colours and motion as the dashboard; the button shows a spinner while the key is checked.
const LOGIN_HTML = `<!doctype html><html lang="sq"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>HRSystem Dashboard</title><link rel="icon" type="image/svg+xml" href="/brand/favicon.svg"><style>
@font-face{font-family:"DM Sans";font-weight:100 1000;font-display:swap;src:url(/fonts/dm-sans-latin.woff2) format("woff2")}
:root{color-scheme:light dark;--frame:#1b2b4b;--card:#fff;--text:#101828;--sec:#475467;--muted:#667085;--line:#e4e8f1;--input:#d0d5dd;--accent:#1b2b4b;--on:#fff;--bad:#b42318}
@media(prefers-color-scheme:dark){:root{--frame:#0a0f1c;--card:#121a2e;--text:#e6ebf4;--sec:#9aa6bc;--muted:#93a0b8;--line:#22304d;--input:#33456b;--accent:#c7d4ee;--on:#1b2b4b;--bad:#fda29b}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:16px;background:var(--frame);color:var(--text);font:14px/1.5 "DM Sans",system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;-webkit-font-smoothing:antialiased}
form{width:min(380px,100%);display:grid;gap:14px;padding:28px;background:var(--card);border:1px solid var(--line);border-radius:14px;animation:rise .3s cubic-bezier(.23,1,.32,1) both}
@keyframes rise{from{opacity:0;transform:translateY(8px)}}
.logo,.logo img{display:block;width:48px;height:48px}
h1{margin:4px 0 -8px;font-size:22px;font-weight:600;letter-spacing:-.02em}p{margin:0;color:var(--sec)}p:last-of-type{padding-top:14px;border-top:1px solid var(--line);color:var(--muted);font-size:12.5px;overflow-wrap:anywhere}
input{font:inherit;font-size:16px;height:44px;padding:0 13px;border-radius:9px;border:1px solid var(--input);background:var(--card);color:var(--text)}input::placeholder{color:var(--muted);opacity:1}
input:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
input.bad{border-color:var(--bad)}
button{font:inherit;font-weight:600;height:44px;border:0;border-radius:9px;background:var(--accent);color:var(--on);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:8px;transition:transform .12s,filter .15s}
@media(hover:hover){button:not(:disabled):hover{filter:brightness(1.12)}}
button:not(:disabled):active{transform:scale(.98)}button:disabled{opacity:.75;cursor:default}
button i{display:none;width:14px;height:14px;border:2px solid currentColor;border-right-color:transparent;border-radius:50%;animation:spin .7s linear infinite}button.busy i{display:block}
@keyframes spin{to{transform:rotate(360deg)}}
#e{min-height:20px;color:var(--bad);font-size:13px;opacity:0;transition:opacity .15s}#e.on{opacity:1}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}
</style></head><body><form id="f"><picture class="logo" aria-hidden="true"><source srcset="/brand/mark-dark.svg" media="(prefers-color-scheme: dark)"><img src="/brand/mark.svg" alt="" width="48" height="48"></picture><h1>HRSystem Dashboard</h1><p>Shkruaj fjalëkalimin për të hyrë.</p><input id="k" type="password" autocomplete="off" placeholder="Fjalëkalimi i dashboard-it" autofocus required aria-describedby="e"><button id="b"><i></i><span id="bt">Hyr</span></button><p id="e" role="alert"></p><p>Harrove fjalëkalimin? Fshi skedarin manager\\dashboard.key (vetëm administratori).</p></form><script>
f.onsubmit=async function(ev){ev.preventDefault();b.disabled=true;b.classList.add("busy");bt.textContent="Po hyhet...";e.className="";k.classList.remove("bad");
var r;try{r=await fetch("/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({key:k.value})})}catch(x){r={ok:false,status:0}}
if(r.ok){bt.textContent="Po hapet...";location.reload();return}
b.disabled=false;b.classList.remove("busy");bt.textContent="Hyr";k.classList.add("bad");e.textContent=r.status===429?"Shumë provime. Prit një minutë.":r.status===0?"Dashboard-i nuk përgjigjet.":"Fjalëkalimi nuk është i saktë.";e.className="on";k.select()};
k.oninput=function(){k.classList.remove("bad");e.className=""};
var h=/[#&]key=([0-9a-f]+)/.exec(location.hash);if(h){history.replaceState(null,"",location.pathname);k.value=h[1];f.requestSubmit()}</script></body></html>`;

// A random key per run: every action that changes something (backup) must carry it, so a web page cannot trigger it.
const SESSION_KEY = crypto.randomBytes(24).toString('hex');
const BOOT_ID = crypto.createHash('sha256').update(SESSION_KEY).digest('hex').slice(0, 10); // shown to the page, not the key itself
// A broken connection or an error in one request must never stop the dashboard: it is logged and the dashboard keeps running.
// Where the server is (owner, 2026-10-22): the public address, the country and the Cloudflare data centre that answers for it, read from Cloudflare's own trace page
// (no third party gets the address); refreshed every 10 minutes in the background.
const locSeen = { at: 0, value: null, busy: false };
function serverLocation() {
  if (Date.now() - locSeen.at > 600000 && !locSeen.busy) {
    locSeen.busy = true;
    fetch('https://www.cloudflare.com/cdn-cgi/trace', { signal: AbortSignal.timeout(8000), cache: 'no-store' }).then((r) => r.text()).then((t) => {
      const m = Object.fromEntries(t.split(/\r?\n/).filter((l) => l.includes('=')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
      if (m.ip) locSeen.value = { ip: m.ip, country: m.loc || '', colo: m.colo || '', warp: m.warp === 'on' || m.warp === 'plus' };
    }).catch(() => {}).finally(() => { locSeen.at = Date.now(); locSeen.busy = false; });
  }
  return locSeen.value ? { ...locSeen.value, host: os.hostname(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone } : { host: os.hostname(), zone: Intl.DateTimeFormat().resolvedOptions().timeZone };
}
// ======================= Error logs (owner, 2026-10-22) =======================
// Every runtime error of the dashboard (an unexpected exception, a request that failed, an action that ended in an error) is written, one JSON line each, to
// dashboard-errors.log next to server.mjs (kept small: over 1 MB only the last 1500 lines stay). The page "Gabimet" shows it, with the logs of the application and of the updater.
const ERR_FILE = path.join(HERE, 'dashboard-errors.log');
function logError(where, err, extra) {
  try {
    const e = err instanceof Error ? err : new Error(String(err));
    const entry = { at: new Date().toISOString(), where, message: String(e.message).slice(0, 500), stack: (e.stack || '').split('\n').slice(1, 4).map((s) => s.trim()).join(' | ').slice(0, 400), ...(extra || {}) };
    fs.appendFileSync(ERR_FILE, JSON.stringify(entry) + '\n');
    if (fs.statSync(ERR_FILE).size > 1048576) fs.writeFileSync(ERR_FILE, fs.readFileSync(ERR_FILE, 'utf8').split('\n').filter(Boolean).slice(-1500).join('\n') + '\n');
  } catch { /* the log must never break the dashboard */ }
}
function readErrorEntries(limit = 300) {
  try { return fs.readFileSync(ERR_FILE, 'utf8').split('\n').filter(Boolean).slice(-limit).reverse().map((l) => { try { return JSON.parse(l); } catch { return { at: '', where: '?', message: l }; } }); } catch { return []; }
}
let errCount = { at: 0, n: 0 };
function errorsLastDay() {
  if (Date.now() - errCount.at < 30000) return errCount.n;
  const since = Date.now() - 86400000;
  errCount = { at: Date.now(), n: readErrorEntries(1500).filter((e) => Date.parse(e.at) >= since).length };
  return errCount.n;
}
// The tail of a text log; PowerShell's redirected logs are UTF-16 (null bytes), the others UTF-8.
function tailText(file, maxBytes = 262144) {
  try {
    const st = fs.statSync(file), fd = fs.openSync(file, 'r');
    try {
      const len = Math.min(st.size, maxBytes), buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, st.size - len);
      const text = buf.includes(0) ? buf.subarray((st.size - len) % 2 ? 1 : 0).toString('utf16le') : buf.toString('utf8');
      return text.replace(/^\uFEFF/, '');
    } finally { fs.closeSync(fd); }
  } catch { return ''; }
}
const LOG_FILES = (inst) => ({ app: path.join(inst.root, 'HRSystem-Server.log'), updater: path.join(inst.root, 'Updater.log'), dashboardlog: path.join(inst.root, 'Dashboard.log') });
function errorsOf(inst, source, limit) {
  if (source === 'dashboard') return { source, entries: readErrorEntries(limit), file: ERR_FILE };
  const file = (LOG_FILES(inst))[source];
  if (!file) return null;
  const lines = tailText(file).split(/\r?\n/).filter((l) => l.trim()).slice(-limit).reverse();
  let updated = null; try { updated = fs.statSync(file).mtime.toISOString(); } catch { /* none */ }
  return { source, lines, file, updated };
}
process.on('uncaughtException', (e) => { console.error('uncaughtException:', e && e.stack ? e.stack : e); logError('uncaughtException', e); });
process.on('unhandledRejection', (e) => { console.error('unhandledRejection:', e && e.stack ? e.stack : e); logError('unhandledRejection', e); });
const history = new Map(); // instance id -> last speed samples (ms, 0 = down)

// Only what runs on THIS PC (owner, 2026-10-21): the folders listed in the config that exist here, plus the standard install
// C:\HRSystem when it is found. Other computers are not shown.
const brandNames = new Map(); // install root (lower case) -> the company's name from the program (learnBrand)
function instances() {
  // The list file is optional: an installation needs none (C:\HRSystem is found by itself); a missing or broken file means an empty list.
  let configured = [];
  try { configured = JSON.parse(fs.readFileSync(CONFIG, 'utf8')).instances || []; } catch { /* no list file */ }
  // A listed folder without its own repo / channel / name in the list takes them from its update.json, like the standard install.
  const listed = configured.filter((i) => i.root && fs.existsSync(path.join(i.root, 'current.txt'))).map((i) => {
    const upd = readUpdateJson(i.root);
    return { ...i, repo: i.repo || upd.repo, channel: i.channel || upd.channel || 'stable', name: i.name || installName(upd) };
  });
  // The installation this dashboard belongs to is the folder above manager/ (C:\HRSystem by default; its data folder is <that folder>Data).
  const std = path.dirname(HERE);
  if (fs.existsSync(path.join(std, 'current.txt')) && !listed.some((i) => i.root.toLowerCase() === std.toLowerCase())) {
    const upd = readUpdateJson(std);
    listed.unshift({ id: 'hrsystem', name: installName(upd), root: std, data: std + 'Data', repo: upd.repo, channel: upd.channel || 'stable', task: 'HRSystem' });
  }
  return listed.map((i) => {
    let env = {};
    try { env = readEnv(path.join(i.root, '.env')); } catch { /* no .env */ }
    // The company's own name, as the program has it (its legal firm name, else the program's name): learned from the app (learnBrand).
    const brand = configured.some((c) => c.root === i.root && c.name) ? null : brandNames.get(String(i.root).toLowerCase());
    return { ...i, name: brand || i.name, url: i.url || env.APP_ORIGIN || '', local: `http://127.0.0.1:${env.PORT || 3000}` };
  });
}
const find = (id) => instances().find((i) => i.id === id);

// The name an installation is shown with comes from the program itself (GET /api/branding of the app on this PC): the firm's legal
// name ("<Kompania> SHPK") when it is set in the program, else the program's name ("<Kompania>.HR"); while the app does not answer,
// the name of update.json stays. Asked shortly after the start and every 10 minutes.
const DEFAULT_BRAND = 'HRSystem';
async function learnBrand(inst) {
  try {
    const r = await fetch(inst.local + '/api/branding', { signal: AbortSignal.timeout(5000) });
    if (!r.ok) return;
    const j = await r.json();
    const firm = String(j?.companyName || '').trim();
    const program = String(j?.name || '').trim();
    const name = firm || (program && program !== DEFAULT_BRAND ? program : '');
    if (name) brandNames.set(String(inst.root).toLowerCase(), name.slice(0, 80));
  } catch { /* the app is not running: keep the name we have */ }
}
const learnBrands = () => { for (const inst of instances()) if (inst.root && inst.local) learnBrand(inst); };
setTimeout(learnBrands, 5000).unref();
setInterval(learnBrands, 10 * 60000).unref();
// update.json of an install folder ({} when missing or unreadable; a BOM written by PowerShell is ignored).
function readUpdateJson(root) {
  try { return JSON.parse(fs.readFileSync(path.join(root, 'update.json'), 'utf8').replace(/^\uFEFF/, '')) || {}; } catch { return {}; }
}
// The name shown (page, menu, phone messages): the company name of update.json when set (the setup writes it; a move to the program
// repository keeps the old repository's name there), else the repository name without the "HRSystem-" prefix, else "HRSystem".
function installName(upd) {
  const company = String(upd.company || '').trim();
  if (company) return company.slice(0, 80);
  return upd.repo ? String(upd.repo).split('/').pop().replace(/^HRSystem-/i, '') || 'HRSystem' : 'HRSystem';
}

function readEnv(file) {
  const out = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z_]+)=(.*)$/.exec(line);
    if (m) out[m[1]] = m[2];
  }
  return out;
}

const run = (file, args, env = {}, cwd = undefined) =>
  new Promise((resolve, reject) =>
    execFile(file, args, { env: { ...process.env, ...env }, cwd, windowsHide: true, timeout: 20 * 60 * 1000 }, (err, stdout, stderr) =>
      err ? reject(new Error((stderr || err.message).trim())) : resolve(stdout.trim()),
    ),
  );

async function health(inst) {
  const samples = [];
  let status = 0;
  let body = null;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    try {
      const res = await fetch(inst.local + '/api/health', { signal: AbortSignal.timeout(10000), cache: 'no-store' });
      samples.push(Math.round(performance.now() - t0));
      status = res.status;
      body = await res.json().catch(() => null);
    } catch {
      status = 0;
    }
  }
  samples.sort((a, b) => a - b);
  const ms = samples.length ? samples[Math.floor(samples.length / 2)] : 0;
  const ok = status === 200 && !!body && body.ok === true;
  const h = history.get(inst.id) || [];
  h.push(ok ? Math.max(1, ms) : null); // null = down; a sub-millisecond answer is shown as 1 ms, not as down
  history.set(inst.id, h.slice(-24));
  return { ok, status, ms: ok ? Math.max(1, ms) : 0, database: body?.database ?? null, history: history.get(inst.id) };
}

// The read-only GitHub token: the installation's own (encrypted file, read by its hr-common.ps1), else GITHUB_TOKEN, else the signed-in gh.
const tokens = new Map();
async function token(inst) {
  const key = inst.root || '';
  if (tokens.has(key)) return tokens.get(key);
  let t = process.env.GITHUB_TOKEN || '';
  const common = inst.root && path.join(inst.root, 'hr-common.ps1');
  if (!t && common && fs.existsSync(common)) {
    t = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `. '${common.replace(/'/g, "''")}'; Get-GitHubToken`], { HRSYSTEM_ROOT: inst.root, HRSYSTEM_DATA: inst.data || '' }).catch(() => '');
  }
  if (!t) t = await run('gh', ['auth', 'token']).catch(() => '');
  tokens.set(key, t.trim());
  return tokens.get(key);
}

// The app zip of a Release: HRSystem-<version>.zip.
const isAppAsset = (a) => /^HRSystem-\d+\.\d+\.\d+\.zip$/.test(a.name);
async function latest(inst) {
  // No repository saved (owner, 2026-10-22: nothing is built in): the GitHub token tells which one it reads.
  if (!inst.repo) {
    try { const tk = await token(inst); const out = tk ? await followTokenRepo(inst, tk) : null; if (out && out.repo) inst.repo = out.repo; else return null; } catch { return null; }
  }
  await moveToProductRepo(inst).catch((e) => logError('repo-move', e));
  const t = await token(inst);
  const res = await fetch(`https://api.github.com/repos/${inst.repo}/releases?per_page=30`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'hrsystem-manager', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) return { error: `GitHub ${res.status}` };
  const releases = (await res.json()).filter((r) => !r.draft && /^v\d+\.\d+\.\d+$/.test(r.tag_name));
  const pick = inst.channel === 'test' ? releases[0] : releases.find((r) => !r.prerelease);
  if (!pick) return { error: 'Nuk ka Release' };
  const asset = pick.assets.find(isAppAsset);
  // The notes of the new version, and of every version between the installed one and it (newest first, at most 5, each cut at 4000 characters).
  // A local copy of a Release page's text only: the dashboard never writes to GitHub.
  const cur = installed(inst);
  const have = cur && !cur.error ? cur.version : null;
  const newest = pick.tag_name.slice(1);
  const notes = releases
    .filter((r) => (inst.channel === 'test' || !r.prerelease) && cmp(r.tag_name.slice(1), newest) <= 0 && (!have || cmp(r.tag_name.slice(1), have) > 0))
    .slice(0, 5)
    .map((r) => ({ version: r.tag_name.slice(1), title: String(r.name || '').slice(0, 120), body: String(r.body || '').replace(/\r/g, '').trim().slice(0, 4000) }))
    .filter((n) => n.body);
  return {
    version: newest,
    prerelease: pick.prerelease,
    published: pick.published_at,
    build: asset ? `${asset.id}:${asset.updated_at}` : null,
    asset: asset ? { url: asset.url, name: asset.name, size: asset.size } : null, // for an install on an old number (runUpdate)
    notes,
  };
}

// ---- One program repository for every company ----
// The program's Releases live in ONE repository. An installation that still follows an older company repository (or the old base
// repository) is moved to it, but only once that repository answers with this PC's key and has a version Release; otherwise nothing changes.
// HR_PRODUCT_REPO is for tests only.
const PRODUCT_REPO = process.env.HR_PRODUCT_REPO || 'rogest-network/HRSystem-APP';
const OLD_PROGRAM_REPO = /^[^/]+\/HRSystem(-(ReginaCenter|AuroraCenter|Template))?$/i; // also the short-lived name "HRSystem"
const moveTried = new Map(); // inst.id -> when a failed check was last made (asked again after 10 minutes)
async function moveToProductRepo(inst) {
  if (!inst.root || !inst.repo || !OLD_PROGRAM_REPO.test(String(inst.repo)) || String(inst.repo).toLowerCase() === PRODUCT_REPO.toLowerCase()) return false;
  if (Date.now() - (moveTried.get(inst.id) || 0) < 10 * 60000) return false;
  const file = path.join(inst.root, 'update.json');
  const upd = readUpdateJson(inst.root);
  if (String(upd.repo || '') !== String(inst.repo)) return false; // the repo came from the list file, not from update.json: not ours to rewrite
  moveTried.set(inst.id, Date.now());
  const t = await token(inst);
  const res = await fetch(`https://api.github.com/repos/${PRODUCT_REPO}/releases?per_page=5`, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'hrsystem-manager', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
    signal: AbortSignal.timeout(15000),
  }).catch(() => null);
  if (!res || res.status !== 200) return false;
  const list = await res.json().catch(() => null);
  if (!Array.isArray(list) || !list.some((r) => r && !r.draft && /^v\d+\.\d+\.\d+$/.test(String(r.tag_name || '')))) return false;
  const old = String(upd.repo);
  const next = { ...upd, repo: PRODUCT_REPO, locked: true, company: String(upd.company || '').trim() || old.split('/').pop().replace(/^HRSystem-/i, ''), movedFrom: old };
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(next, null, 4));
  fs.renameSync(tmp, file);
  moveTried.delete(inst.id);
  inst.repo = PRODUCT_REPO;
  latestCache.delete(inst.id);
  addHistory(inst, { title: 'Kaloi te repoja e programit HRSystem', ok: true, detail: old + ' → ' + PRODUCT_REPO });
  return true;
}

// Installs made before the renumbering of 2.0.x carry the old numbers in current.txt (2.1.1, 2.3.0 ... 2.3.5). They count as the new
// numbers, so the next version (2.1.0 and later) is seen as newer. 2.1.0 itself is old only when its build marker is one of the two
// old 2.1.0 assets; a 2.1.0 installed from the new Release keeps its number.
const OLD_NUMBERS = { '2.3.0': '2.0.4', '2.3.1': '2.0.5', '2.3.2': '2.0.6', '2.3.3': '2.0.7', '2.3.4': '2.0.8', '2.3.5': '2.0.9' };
const OLD_210_ASSETS = ['915985793:', '915988811:'];
// 2.1.1 is a real version again since 2026-12-22: it counts as the old 2.0.3 only when its build marker is an old asset (uploaded
// before 2026-12-22); the new 2.1.1, or one without a marker, keeps its number. The numbers 2.3.0 to 2.3.5 are used again too: they are
// old only without a marker or with an old one.
function oldBuild(build) {
  const at = String(build || '').split(':').slice(1).join(':');
  return Boolean(at) && at < '2026-12-22';
}
function mappedVersion(raw, build) {
  if (OLD_NUMBERS[raw] && (!build || oldBuild(build))) return OLD_NUMBERS[raw];
  if (raw === '2.1.1' && oldBuild(build)) return '2.0.3';
  if (raw === '2.1.0' && build && OLD_210_ASSETS.some((p) => String(build).startsWith(p))) return '2.0.2';
  return raw;
}

// A local installation keeps the active release in current.txt and the build it came from in releases/<name>/.asset.
// `name` = the folder name as written (2.3.5-b2), `raw` = its number, `version` = the number it counts as (see mappedVersion).
function installed(inst) {
  if (!inst.root) return null;
  try {
    const name = fs.readFileSync(path.join(inst.root, 'current.txt'), 'utf8').trim();
    let build = null;
    try { build = fs.readFileSync(path.join(inst.root, 'releases', name, '.asset'), 'utf8').trim(); } catch { /* none */ }
    const raw = name.replace(/-b\d+$/, '');
    return { name, version: mappedVersion(raw, build), raw, build };
  } catch {
    return { error: 'current.txt nuk u gjet' };
  }
}

const cmp = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};

function backupDir(inst) {
  return inst.data ? path.join(inst.data, 'Backups') : null;
}

function listBackups(inst) {
  const dir = backupDir(inst);
  if (!dir || !fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.sql') && !/\.tmp\.sql$/i.test(f)) // *.tmp.sql = a file of a SQL run; *.part = a dump in progress (not .sql)
    .map((f) => { const st = fs.statSync(path.join(dir, f)); return { name: f, size: st.size, time: st.mtime.toISOString() }; })
    .sort((a, b) => b.time.localeCompare(a.time));
}

function mysqldumpPath() {
  const base = 'C:\\Program Files\\MySQL';
  if (fs.existsSync(base)) {
    for (const d of fs.readdirSync(base).sort().reverse()) {
      const p = path.join(base, d, 'bin', 'mysqldump.exe');
      if (fs.existsSync(p)) return p;
    }
  }
  return 'mysqldump';
}

// A backup outside a job (the button, the night backup): refused while a job (update, import, SQL ...) or another backup runs.
async function backupAlone(inst) {
  const j = runningJob(inst);
  if (j) throw new Error('Nje veprim po ekzekutohet: "' + j.title + '". Prit te mbaroje.');
  return backup(inst);
}
async function backup(inst) {
  if (backupBusy.has(inst.id)) throw new Error(BACKUP_BUSY);
  backupBusy.add(inst.id);
  try { return await backupRaw(inst); } catch (e) { addHistory(inst, { title: 'Backup', ok: false, detail: String(e.message).slice(0, 160) }); notify(inst, 'Backup-i dështoi', String(e.message).slice(0, 160), 'error'); throw e; }
  finally { backupBusy.delete(inst.id); }
}
async function backupRaw(inst) {
  if (!inst.root || !inst.data) throw new Error('Ky instalim nuk ndodhet ne kete kompjuter: backup-in e bën nga paneli i hostit.');
  const cfg = readEnv(path.join(inst.root, '.env'));
  const dir = backupDir(inst);
  fs.mkdirSync(dir, { recursive: true });
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`; // local time, like the updater's backups
  const file = path.join(dir, `${/^[A-Za-z][A-Za-z0-9_]*$/.test(cfg.DB_NAME || '') ? cfg.DB_NAME : 'hrsystem'}-${stamp}.sql`); // <database name>-<date>-<time>.sql
  // Dumped to <name>.part and renamed only when mysqldump ended well: a half file never carries a backup name (lists, off-PC copies, restore).
  const part = file + '.part';
  try {
    await run(
      mysqldumpPath(),
      [`--user=${cfg.DB_USER}`, '--protocol=TCP', `--host=${cfg.DB_HOST}`, `--port=${cfg.DB_PORT}`, '--single-transaction', '--no-tablespaces', '--hex-blob', '--default-character-set=utf8mb4', `--result-file=${part}`, cfg.DB_NAME],
      { MYSQL_PWD: cfg.DB_PASSWORD },
    );
    fs.renameSync(part, file);
  } catch (e) { try { fs.rmSync(part, { force: true }); } catch { /* in use */ } throw e; }
  noteBackupVersion(inst, path.basename(file));
  addHistory(inst, { title: 'Backup', ok: true, detail: path.basename(file) });
  syncOffsite(inst).catch(() => {});
  return { name: path.basename(file), size: fs.statSync(file).size };
}

// Which version of the program was running when a backup was made (owner, 2026-10-22). A backup made here (manual, night, safety copy) records the
// installed version at once; the updater's own backups are matched by time against a log of version changes that the dashboard keeps.
function recordVersion(inst) {
  const i = installed(inst);
  if (!i || i.error) return;
  const cur = readSettings(inst), log = Array.isArray(cur.versionLog) ? cur.versionLog : [];
  if (log.length && log[log.length - 1].name === i.name) return;
  log.push({ at: Date.now(), name: i.name });
  cur.versionLog = log.slice(-60);
  try { fs.writeFileSync(settingsFile(inst), JSON.stringify(cur, null, 2)); } catch { /* read-only folder */ }
}
function noteBackupVersion(inst, file) {
  const i = installed(inst);
  if (!i || i.error) return;
  const cur = readSettings(inst);
  cur.backupVersions = { ...(cur.backupVersions || {}), [file]: i.name };
  const keys = Object.keys(cur.backupVersions); if (keys.length > 400) for (const k of keys.slice(0, keys.length - 400)) delete cur.backupVersions[k];
  try { fs.writeFileSync(settingsFile(inst), JSON.stringify(cur, null, 2)); } catch { /* read-only folder */ }
}
function withVersions(inst, list) {
  const cur = readSettings(inst), known = cur.backupVersions || {}, log = Array.isArray(cur.versionLog) ? cur.versionLog : [];
  return list.map((b) => {
    let v = known[b.name] || null;
    if (!v) { const t = Date.parse(b.time); for (const e of log) if (e.at <= t) v = e.name; }
    return { ...b, version: v, tested: (cur.backupTests || {})[b.name] || null };
  });
}
setInterval(() => { for (const inst of instances()) { if (inst.root) { try { recordVersion(inst); } catch { /* next time */ } } } }, 60000).unref();
// Keeps the totals of the day even when no page is open: every 20 s while a page is connected (live), otherwise at most once a minute
// (each round runs netstat and PowerShell).
let procBgAt = 0;
setInterval(() => {
  if (!liveClients.size && Date.now() - procBgAt < 60000) return;
  procBgAt = Date.now();
  for (const inst of instances()) if (inst.root) procStats(inst).catch(() => {});
}, 20000).unref();
setTimeout(() => { for (const inst of instances()) if (inst.root) fixHrCommon(inst); }, 5000).unref();

// ---- Jobs (update, SQL): run in the background, the page polls their output ----
const jobs = new Map(); // instance id -> { title, state: 'running' | 'ok' | 'error', lines, started }
const clean = (t) => t.replace(/\x1b\[[0-9;]*m/g, '').replace(/\r/g, '');

// A backup made outside a job (the button, the night backup) holds this lock, and a job may not start meanwhile: two mysqldumps, or a dump
// next to an import / SQL / update, would fight over the database. A job's own backup runs inside the job (one job at a time).
const backupBusy = new Set(); // instance ids
const BACKUP_BUSY = 'Një backup po bëhet tani. Prit të mbarojë.';
function runningJob(inst) { const j = jobs.get(inst.id); return j && j.state === 'running' ? j : null; }
const anyBusy = () => [...jobs.values()].some((j) => j.state === 'running') || backupBusy.size > 0;

function startJob(inst, title, launch, by = 'manual') {
  const old = jobs.get(inst.id);
  if (old && old.state === 'running') throw new Error('Nje veprim po ekzekutohet: "' + old.title + '". Prit te mbaroje.');
  if (backupBusy.has(inst.id)) throw new Error(BACKUP_BUSY);
  const job = { title, state: 'running', lines: [], started: Date.now(), by };   // by: 'manual' (a button) or 'auto' (the night job)
  jobs.set(inst.id, job);
  const add = (t) => { for (const l of clean(String(t)).split('\n')) if (l.trim()) job.lines.push(l); job.lines = job.lines.slice(-200); };
  Promise.resolve()
    .then(() => launch(add))
    .then((ok) => { job.state = ok === false ? 'error' : 'ok'; job.ended = Date.now(); try { jobDone(inst, job); } catch { /* history only */ } })
    .catch((e) => { add('GABIM: ' + e.message); job.state = 'error'; job.ended = Date.now(); try { jobDone(inst, job); } catch { /* history only */ } });
  return job;
}

function needLocal(inst) {
  if (!inst.root || !inst.data) throw new Error('Ky instalim nuk ndodhet ne kete kompjuter.');
}

// An install made before the Setup fix keeps an hr-common.ps1 whose Restart-HrApp ends every node.exe whose command line holds the install
// folder and server.mjs, unless it contains "\manager\". A dashboard started as <root>\nodejs\node.exe server.mjs matches it, so an update or a
// rollback ended the dashboard too. That one line is replaced with the Setup's current match (only the app: <root>\releases\*server.mjs*);
// nothing else in the file is touched (read and written as latin1 = the same bytes, BOM and line endings kept). At start and before every
// update, rollback or CSS check.
const HR_COMMON_OLD = `if ($_.CommandLine -and $_.CommandLine -like "*$($script:Root)*server.mjs*" -and $_.CommandLine -notlike '*\\manager\\*') {`;
const HR_COMMON_NEW = `if ($_.CommandLine -and $_.CommandLine -like "*$($script:Root)\\releases\\*server.mjs*") {`;
function fixHrCommon(inst) {
  if (!inst || !inst.root) return false;
  const file = path.join(inst.root, 'hr-common.ps1');
  try {
    const text = fs.readFileSync(file, 'latin1');
    if (!text.includes(HR_COMMON_OLD)) return false;
    const tmp = file + '.' + process.pid + '.tmp';
    fs.writeFileSync(tmp, text.split(HR_COMMON_OLD).join(HR_COMMON_NEW), 'latin1');
    fs.renameSync(tmp, file);
    return true;
  } catch (e) { try { fs.rmSync(file + '.' + process.pid + '.tmp', { force: true }); } catch { /* none */ } logError('hr-common-fix', e); return false; }
}

// The update is the installation's own updater.ps1 (backup, build, migrations, health check, automatic return).
function spawnUpdater(inst, add, zip) {
  const script = path.join(inst.root, 'updater.ps1');
  if (!fs.existsSync(script)) throw new Error('updater.ps1 nuk u gjet te ' + inst.root);
  fixHrCommon(inst); // the updater dot-sources it: an old Restart-HrApp would end this dashboard too
  return new Promise((resolve) => {
    // npm_config_loglevel: a new npm prints "npm warn ..." on stderr and the installed (older) updater.ps1 treats any such text as an error; only real errors are printed.
    // npm_config_update_notifier: npm's "New major version of npm available" notice is printed even at loglevel error (forced), so it is switched off
    // (the shop's update of 2026-10-30 failed with "GABIM: npm notice").
    const env = { ...process.env, HRSYSTEM_ROOT: inst.root, HRSYSTEM_DATA: inst.data, npm_config_loglevel: 'error', npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false' };
    if (inst.task) env.HRSYSTEM_TASK = inst.task;
    const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', script, ...(zip ? ['-Zip', zip] : [])], { env, windowsHide: true });
    p.stdout.on('data', add);
    p.stderr.on('data', add);
    p.on('error', (e) => { add('GABIM: ' + e.message); resolve(false); });
    p.on('close', (code) => resolve(code === 0));
  });
}
function runUpdate(inst, by = 'manual') {
  needLocal(inst);
  if (!fs.existsSync(path.join(inst.root, 'updater.ps1'))) throw new Error('updater.ps1 nuk u gjet te ' + inst.root);
  const before = installed(inst);
  return startJob(inst, 'Perditesim', async (add) => {
    // An install on an old number (2.3.5 counts as 2.0.9): GitHub's version is newer than the number it counts as, but not newer than the
    // number written in current.txt, so the installed updater.ps1 would say "nothing new". The dashboard downloads the Release itself and
    // gives the zip to the updater, as "Rikthim i versionit" does.
    const z = before && !before.error && before.raw !== before.version ? await zipForOldNumber(inst, before, add) : null;
    if (z && z.error) { add(z.error); return false; }
    try {
      const ok = await spawnUpdater(inst, add, z ? z.zip : undefined);
      if (ok && z) {
        const now = installed(inst);
        if (!now || now.error || now.name === before.name) { add('Versioni ' + z.version + ' nuk u instalua: ky PC e pa si të instaluar.'); return false; }
        // updater.ps1 -Zip writes no build marker; without it the same build would be offered again
        const mark = path.join(inst.root, 'releases', now.name, '.asset');
        if (z.build && !fs.existsSync(mark)) { try { fs.writeFileSync(mark, z.build); } catch { /* offered once more */ } }
        latestCache.delete(inst.id);
      }
      return ok ? guardBuiltCss(inst, before && !before.error ? before.name : null, add) : ok;
    } finally { if (z && z.zip) fs.rmSync(z.zip, { force: true }); }
  }, by);
}
// The Release zip for an install on an old number, or null when the normal update applies (GitHub's version is newer than the raw number,
// or there is nothing newer). { error } when the download fails.
async function zipForOldNumber(inst, before, add) {
  const l = await latest(inst).catch((e) => ({ error: e.message }));
  if (!l || l.error || !l.asset) return null;
  if (cmp(l.version, before.raw) > 0) return null; // newer than the raw number too: the updater takes it itself
  if (!updateKind(before, l)) return null;
  const t = await token(inst);
  add('Po shkarkohet ' + l.asset.name + ' (' + Math.round(l.asset.size / 1048576) + ' MB)...');
  const r = await fetch(l.asset.url, { headers: { Accept: 'application/octet-stream', 'User-Agent': 'hrsystem-manager', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, redirect: 'follow' }).catch(() => null);
  if (!r || !r.ok) return { error: 'Shkarkimi dështoi (GitHub ' + (r ? r.status : '-') + ').' };
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length !== l.asset.size) return { error: 'Shkarkimi nuk u plotësua (madhësia nuk përputhet).' };
  const zip = path.join(os.tmpdir(), 'update-' + Date.now() + '-' + l.asset.name);
  fs.writeFileSync(zip, buf);
  return { zip, version: l.version, build: l.build };
}

// The CSS a build wrote (releases\<name>\dist\assets\*.css). Tailwind writes the screen classes as ".sm\:hidden" (one backslash); on
// 2026-11-09 a new build package (postcss-selector-parser 7.2.0) made a lockless install write three, so every phone/computer switch was dead
// while the app still answered the health check. Returns the reason, or null when the CSS is fine (also when it cannot be read: no guessing).
function builtCssProblem(inst, name) {
  const dir = path.join(inst.root, 'releases', name, 'dist', 'assets');
  let css = '';
  try { css = fs.readdirSync(dir).filter((f) => f.endsWith('.css')).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n'); } catch { return null; }
  if (!css) return 'no-css';
  if (css.includes('\\\\\\:')) return 'triple-backslash';
  if (!/\.(sm|md|lg)\\:/.test(css)) return 'no-screen-classes';
  return null;
}

// After a successful update: the installed updater.ps1 (the shop keeps the one of its Setup) only checks that the app answers. A broken CSS
// is caught here and the previous version (still on this PC, no build) is put back and pinned, so the night job does not install it again.
async function guardBuiltCss(inst, previous, add) {
  const now = installed(inst);
  if (!now || now.error || !previous || now.name === previous) return true;
  const problem = builtCssProblem(inst, now.name);
  if (!problem) return true;
  add('Kontrolli pas përditësimit: CSS-ja e versionit të ri është e prishur. Po kthehet versioni i mëparshëm...');
  if (!localVersions(inst).includes(previous)) { add('Versioni i mëparshëm nuk ndodhet më në këtë PC: aplikacioni mbeti me versionin e ri.'); return false; }
  fixHrCommon(inst);
  const common = path.join(inst.root, 'hr-common.ps1');
  const script = `. ${q(common)}; $ErrorActionPreference = 'Stop'; $cfg = Use-HrEnv; $port = [int]$cfg['PORT']; if (-not $port) { $port = 3000 }; ` +
    `Set-Content -Path $script:CurrentFile -Value ${q(previous)} -NoNewline; Restart-HrApp; ` +
    `if (Wait-Health $port 60) { 'OK' } else { Set-Content -Path $script:CurrentFile -Value ${q(now.name)} -NoNewline; Restart-HrApp; Wait-Health $port 60 | Out-Null; 'FAIL' }`;
  const out = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { HRSYSTEM_ROOT: inst.root, HRSYSTEM_DATA: inst.data || '' }).catch((e) => 'FAIL ' + e.message);
  if (!/OK\s*$/.test(String(out).trim())) { add('Versioni i mëparshëm nuk u përgjigj; aplikacioni mbeti me versionin e ri.'); return false; }
  await pinNow(inst);
  add('U kthye versioni i mëparshëm. Përditësimet automatike janë ndalur deri në një version më të ri në GitHub.');
  return false;
}

// ---- Go back to an older version of the program (owner, 2026-10-22) ----
// The backup holds only the database; the program (code, forms, design) is the version in releases\<name>\ (kept locally) or the Release on GitHub.
// Going back to a version that is on this PC just switches current.txt and restarts the app (no build); one that is only on GitHub is downloaded and
// installed with the same updater (update.bat <zip>: backup, build, migrations, health check). Afterwards the version is PINNED: the automatic
// night update and the "new version" notice ignore what GitHub had at that moment, and only a version NEWER than that (or "Hiq ngjitjen")
// ends the pin, so the old version does not come straight back.
function pinOf(inst) { return readSettings(inst).pinned || null; }
function savePin(inst, pin) {
  const cur = readSettings(inst);
  if (pin) cur.pinned = pin; else delete cur.pinned;
  try { fs.writeFileSync(settingsFile(inst), JSON.stringify(cur, null, 2)); } catch { /* read-only folder */ }
}
function updateKindPinned(inst, i, l) {
  const pin = pinOf(inst);
  if (pin && i && !i.error) {
    if (i.name !== pin.name) savePin(inst, null); // another version was installed since (by hand): the pin is over
    else if (l && !l.error && cmp(l.version, pinSeen(pin)) > 0) savePin(inst, null); // GitHub has a newer version than the one the owner went back from
    else return null;
  }
  return updateKind(i, l);
}
async function pinNow(inst) {
  const i = installed(inst);
  if (!i || i.error) return;
  const l = await latestCached(inst).catch(() => null);
  savePin(inst, { name: i.name, version: i.version, seen: l && !l.error ? l.version : i.version, at: new Date().toISOString(), numbers: 2 });
}
// The GitHub version seen when a pin was made, in today's numbers. A pin made before the renumbering (no `numbers: 2`) holds an old
// number: 2.3.x and 2.1.1 are mapped, and its 2.1.0 was the old 2.1.0 (= 2.0.2).
function pinSeen(pin) {
  const seen = String(pin.seen || '0.0.0');
  if (pin.numbers === 2) return seen;
  return seen === '2.1.0' ? '2.0.2' : mappedVersion(seen, null);
}
function localVersions(inst) {
  const dir = path.join(inst.root, 'releases');
  try { return fs.readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'dist', 'index.html'))).map((d) => d.name).sort(); } catch { return []; }
}
async function repoReleases(inst) {
  if (!inst.repo) return [];
  const t = await token(inst);
  const res = await fetch(`https://api.github.com/repos/${inst.repo}/releases?per_page=30`, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'hrsystem-manager', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error('GitHub ' + res.status);
  return (await res.json()).filter((r) => !r.draft && /^v\d+\.\d+\.\d+$/.test(r.tag_name)).map((r) => {
    const a = r.assets.find(isAppAsset);
    return a ? { version: r.tag_name.slice(1), prerelease: r.prerelease, url: a.url, name: a.name, size: a.size } : null;
  }).filter(Boolean);
}
async function versionsOf(inst) {
  needLocal(inst);
  const cur = installed(inst);
  let repo = [], repoError = null;
  try { repo = (await repoReleases(inst)).map(({ version, prerelease }) => ({ version, prerelease })); } catch (e) { repoError = e.message; }
  return { current: cur && cur.name, local: localVersions(inst), repo, repoError, pinned: pinOf(inst) };
}
function rollbackLocal(inst, name, withBackup) {
  needLocal(inst);
  const bk = withBackup ? backupText(inst, withBackup) : null;
  if (!localVersions(inst).includes(name)) throw new Error('Ky version nuk ndodhet në këtë PC.');
  const cur = installed(inst);
  if (cur && cur.name === name) throw new Error('Ky version është tashmë aktiv.');
  fixHrCommon(inst);
  const common = path.join(inst.root, 'hr-common.ps1');
  return startJob(inst, 'Rikthim i versionit', async (add) => {
    add('Po kalohet te versioni ' + name + ' (pa build: kodi është tashmë në këtë PC)...');
    const script = `. ${q(common)}; $ErrorActionPreference = 'Stop'; $cfg = Use-HrEnv; $port = [int]$cfg['PORT']; if (-not $port) { $port = 3000 }; $old = Get-InstalledVersion; ` +
      `Set-Content -Path $script:CurrentFile -Value ${q(name)} -NoNewline; Restart-HrApp; ` +
      `if (Wait-Health $port 60) { 'OK' } else { Set-Content -Path $script:CurrentFile -Value $old -NoNewline; Restart-HrApp; Wait-Health $port 60 | Out-Null; 'FAIL' }`;
    const out = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { HRSYSTEM_ROOT: inst.root, HRSYSTEM_DATA: inst.data || '' });
    if (!/OK\s*$/.test(out.trim())) { add('Versioni ' + name + ' nuk u përgjigj: u kthye versioni i mëparshëm.'); return false; }
    await pinNow(inst);
    add('Aplikacioni punon me versionin ' + name + '. Përditësimet automatike janë ndalur deri në një version më të ri në GitHub.');
    if (bk) { add('Po rikthehet edhe databaza nga ' + bk.name + '...'); await importSteps(inst, bk.name, bk.text, add); }
    return true;
  });
}
function rollbackRepo(inst, version, withBackup) {
  needLocal(inst);
  const bk = withBackup ? backupText(inst, withBackup) : null;
  return startJob(inst, 'Rikthim i versionit', async (add) => {
    const rel = (await repoReleases(inst)).find((r) => r.version === version);
    if (!rel) throw new Error('Versioni ' + version + ' nuk u gjet te GitHub.');
    const t = await token(inst);
    add('Po shkarkohet ' + rel.name + ' (' + Math.round(rel.size / 1048576) + ' MB)...');
    const r = await fetch(rel.url, { headers: { Accept: 'application/octet-stream', 'User-Agent': 'hrsystem-manager', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, redirect: 'follow' });
    if (!r.ok) throw new Error('Shkarkimi dështoi (GitHub ' + r.status + ').');
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length !== rel.size) throw new Error('Shkarkimi nuk u plotësua (madhësia nuk përputhet).');
    const zip = path.join(os.tmpdir(), 'rollback-' + rel.name);
    fs.writeFileSync(zip, buf);
    try {
      const ok = await spawnUpdater(inst, add, zip);
      if (ok) { await pinNow(inst); add('Përditësimet automatike janë ndalur deri në një version më të ri në GitHub.'); }
      if (ok && bk) { add('Po rikthehet edhe databaza nga ' + bk.name + '...'); await importSteps(inst, bk.name, bk.text, add); }
      return ok;
    } finally { fs.rmSync(zip, { force: true }); }
  });
}

function mysqlPath() { return mysqldumpPath().replace(/mysqldump(\.exe)?$/, 'mysql$1'); }

function mysqlRun(inst, cfg, sqlFile, add, db) {
  return new Promise((resolve, reject) => {
    const p = spawn(mysqlPath(), [`--user=${cfg.DB_USER}`, '--protocol=TCP', `--host=${cfg.DB_HOST}`, `--port=${cfg.DB_PORT}`, '--default-character-set=utf8mb4', db || cfg.DB_NAME], { env: { ...process.env, MYSQL_PWD: cfg.DB_PASSWORD }, windowsHide: true });
    let err = '';
    p.stdout.on('data', add);
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(clean(err).trim() || 'mysql perfundoi me kod ' + code))));
    p.stdin.on('error', () => { /* mysql stopped reading (an error in the file): its own message is shown, the dashboard must not crash */ });
    fs.createReadStream(sqlFile).pipe(p.stdin);
  });
}

// Replace the whole database with a dump (e.g. an export made with phpMyAdmin or mysqldump): backup, drop the tables, load the dump, then run the
// migrations the dump does not have yet (the installed release's own migrate-cli). The backup is the way back.
function runImport(inst, name, text) {
  needLocal(inst);
  return startJob(inst, 'Import databaze: ' + name, (add) => importSteps(inst, name, text, add));
}
async function importSteps(inst, name, text, add) {
  const cfg = readEnv(path.join(inst.root, '.env'));
  const dir = path.join(inst.data, 'Backups');
  fs.mkdirSync(dir, { recursive: true });
  const stamp = Date.now();
  const dropFile = path.join(dir, `drop-${stamp}.tmp.sql`);
  const dumpFile = path.join(dir, `import-${stamp}.tmp.sql`);
  // An old dump may name a utf8mb4_uca1400_* collation MySQL 8.4 does not know; the standard one is the same for this app.
  fs.writeFileSync(dumpFile, text.replace(/utf8mb4_uca1400_[a-z_]+/g, 'utf8mb4_unicode_ci').replace(/^\s*(CREATE DATABASE|USE)\b.*$/gim, '-- (skipped) $&'));
  {
    try {
      add('1/4 Backup i databazes para importit...');
      const b = await backup(inst);
      add('Backup: ' + b.name + ' (kthimi mbrapa)');
      add('2/4 Po fshihen tabelat ekzistuese...');
      const tables = (await run(mysqlPath(), [`--user=${cfg.DB_USER}`, '--protocol=TCP', `--host=${cfg.DB_HOST}`, `--port=${cfg.DB_PORT}`, '-N', '-B', '-e', 'SHOW FULL TABLES WHERE Table_type="BASE TABLE"', cfg.DB_NAME], { MYSQL_PWD: cfg.DB_PASSWORD })).split(/\r?\n/).map((l) => l.split('\t')[0]).filter(Boolean);
      fs.writeFileSync(dropFile, 'SET FOREIGN_KEY_CHECKS=0;\n' + tables.map((t) => 'DROP TABLE IF EXISTS `' + t.replace(/`/g, '``') + '`;').join('\n') + '\nSET FOREIGN_KEY_CHECKS=1;\n');
      await mysqlRun(inst, cfg, dropFile, add);
      add('3/4 Po ngarkohet ' + name + ' ...');
      await mysqlRun(inst, cfg, dumpFile, add);
      add('4/4 Migrimet qe mungojne...');
      const release = fs.readFileSync(path.join(inst.root, 'current.txt'), 'utf8').trim();
      const relDir = path.join(inst.root, 'releases', release);
      add(await run(process.execPath, ['server/core/migrate-cli.mjs'], cfg, relDir));
      add('SUKSES: databaza u importua.');
    } catch (e) {
      add('Nese databaza ka mbetur gjysme, rikthe backup-in e mesiperm (Ekzekuto SQL ose sql-import.bat).');
      throw e;
    } finally {
      fs.rmSync(dropFile, { force: true });
      fs.rmSync(dumpFile, { force: true });
    }
  }
}
// The backup to put back together with a version (optional): only a file of the backup list.
function backupText(inst, name) {
  const found = name && listBackups(inst).find((b) => b.name === name);
  if (!found) throw new Error('Backup-i nuk u gjet.');
  return { name: found.name, text: fs.readFileSync(path.join(backupDir(inst), found.name), 'utf8') };
}

// One .sql file: backup first, then run it; it stops at the first error.
function runSql(inst, name, text) {
  needLocal(inst);
  const cfg = readEnv(path.join(inst.root, '.env'));
  const tmp = path.join(inst.data, 'Backups', 'sql-' + Date.now() + '.tmp.sql');
  // written inside the job: a refused job (another one runs) leaves no file behind; the finally below always deletes it
  return startJob(inst, 'SQL: ' + name, async (add) => {
    try {
      fs.mkdirSync(path.dirname(tmp), { recursive: true });
      fs.writeFileSync(tmp, text);
      add('Backup i databazes para SQL...');
      const b = await backup(inst);
      add('Backup: ' + b.name);
      add('Po ekzekutohet ' + name + ' ...');
      await new Promise((resolve, reject) => {
        const p = spawn(mysqlPath(), [`--user=${cfg.DB_USER}`, '--protocol=TCP', `--host=${cfg.DB_HOST}`, `--port=${cfg.DB_PORT}`, '--default-character-set=utf8mb4', cfg.DB_NAME], { env: { ...process.env, MYSQL_PWD: cfg.DB_PASSWORD }, windowsHide: true });
        let err = '';
        p.stdout.on('data', add);
        p.stderr.on('data', (d) => { err += d; });
        p.on('error', reject);
        p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(clean(err).trim() || 'mysql perfundoi me kod ' + code))));
        p.stdin.on('error', () => { /* same as above */ });
        fs.createReadStream(tmp).pipe(p.stdin);
      });
      add('SUKSES: SQL u ekzekutua.');
    } catch (e) {
      add('Backup-i para SQL ruhet; asgje tjeter nuk u ndryshua pas gabimit.');
      throw e;
    } finally {
      fs.rmSync(tmp, { force: true });
    }
  });
}

// ---- Where everything is (shown in the dashboard) and what can be done with the system ----
function readTextOr(file, fallback = '') { try { return fs.readFileSync(file, 'utf8'); } catch { return fallback; } }

function pathsOf(inst, env) {
  const release = readTextOr(path.join(inst.root, 'current.txt')).trim();
  let mysqlData = path.join(inst.data, 'MySQLData');
  for (const ini of ['mysql-hrsystem.ini', 'my.ini']) {
    const m = /^datadir=(.*)$/mi.exec(readTextOr(path.join(inst.root, ini)));
    if (m) { mysqlData = path.normalize(m[1].trim()); break; }
  }
  const list = [
    { key: 'root', label: 'Folderi kryesor (aplikacioni, skriptet)', path: inst.root },
    ...(release ? [{ key: 'release', label: 'Kodi qe po punon (versioni ' + release + ')', path: path.join(inst.root, 'releases', release) }] : []),
    { key: 'env', label: 'Cilesimet (.env: porta, databaza, adresa)', path: path.join(inst.root, '.env'), file: true },
    { key: 'launcher', label: 'Nisesi i aplikacionit (start-hrsystem.ps1)', path: path.join(inst.root, 'start-hrsystem.ps1'), file: true },
    { key: 'data', label: 'Te dhenat (databaza, backup-et)', path: inst.data },
    { key: 'mysql', label: 'Skedaret e databazes MySQL', path: mysqlData },
    { key: 'backups', label: 'Backup-et e databazes', path: path.join(inst.data, 'Backups') },
    // PHP and phpMyAdmin (2.0.5), only once they were installed with "Hap databazën"
    ...(fs.existsSync(path.join(inst.root, 'tools', 'phpmyadmin')) ? [{ key: 'tools', label: 'Mjetet e databazës (PHP, phpMyAdmin)', path: path.join(inst.root, 'tools') }] : []),
  ];
  const logDirs = [inst.root, path.join(inst.root, 'logs')];
  for (const dir of logDirs) {
    try {
      for (const f of fs.readdirSync(dir)) if (f.endsWith('.log')) list.push({ key: 'log:' + path.join(dir, f), label: 'Log: ' + f, path: path.join(dir, f), file: true });
    } catch { /* no such folder */ }
  }
  return list.map((e) => ({ ...e, exists: fs.existsSync(e.path) }));
}

// The public address (domain) is set once from the dashboard and kept in dashboard-settings.json in the installation folder.
const settingsFile = (inst) => path.join(inst.root, 'dashboard-settings.json');
function readSettings(inst) { try { return JSON.parse(fs.readFileSync(settingsFile(inst), 'utf8')); } catch { return {}; } }
function normalizeDomain(raw) {
  let d = String(raw || '').trim();
  if (!d) return '';
  if (!/^https?:[/][/]/i.test(d)) d = 'https://' + d;
  const m = /^(https?:[/][/][A-Za-z0-9.-]+(?::[0-9]+)?)(?:[/].*)?$/i.exec(d);
  if (!m) throw new Error('Adresa nuk duket e sakte (p.sh. https://hr.kompania.com).');
  return m[1].toLowerCase();
}

// The names the application is opened with from the internet are found by themselves: the application remembers the address of its last
// request that came through the tunnel (GET /api/local/public-host); the dashboard asks for it every few seconds and keeps every name it
// sees with the time (domainsSeen). One tunnel can carry several names (self, app, test ...), so all of them are shown. A name is never forgotten
// by itself, not even when it does not open (owner, 2026-10-22): only the owner removes it (Hiq). A temporary address (quick tunnel) is kept apart
// from the learning, but it is shown in the same list.
async function learnDomains(inst) {
  try {
    const rawSeen = (await (await fetch(inst.local + '/api/local/public-host', { signal: AbortSignal.timeout(3000), cache: 'no-store' })).json()).host || '';
    let seen = '';
    try { seen = rawSeen ? normalizeDomain(rawSeen) : ''; } catch { /* not a plain host name: ignored */ }
    if (/[.]trycloudflare[.]com$/i.test(seen)) seen = '';
    const settings = readSettings(inst);
    const known = settings.domainsSeen && typeof settings.domainsSeen === 'object' ? { ...settings.domainsSeen } : {};
    const oldOne = settings.domainSeen && !/[.]trycloudflare[.]com$/i.test(settings.domainSeen) ? settings.domainSeen : '';
    if (oldOne && !known[oldOne]) known[oldOne] = new Date().toISOString();
    if (seen) known[seen] = new Date().toISOString();
    if (JSON.stringify(known) !== JSON.stringify(settings.domainsSeen) || settings.domainSeen !== undefined || settings.domain !== undefined) {
      settings.domainsSeen = known; delete settings.domainSeen; delete settings.domain; // a domain typed by hand is no longer used (owner, 2026-10-22: only automatic)
      fs.writeFileSync(settingsFile(inst), JSON.stringify(settings, null, 2));
    }
  } catch { /* older application without the route, or it is stopped */ }
}
setInterval(() => { try { for (const inst of instances()) if (inst.local && inst.root) learnDomains(inst); } catch { /* none */ } }, 15000).unref();

const domainHealth = new Map(); // url -> { at, ok }
const tunnelSeen = { at: 0, list: '' }; // the list of cloudflared processes, 10 s
// One slow or lost answer is not "down" (the lamp turned red for 15-45 s after a single timeout): a timeout, or a 5xx from the tunnel, is asked
// once more with a longer wait; a refused connection or a 4xx answer is final at once.
async function healthOk(url, first = 5000, second = 10000) {
  for (const wait of [first, second]) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(wait), cache: 'no-store' });
      if (r.ok) return true;
      if (r.status < 500) return false;
    } catch (e) { if (!(e && (e.name === 'TimeoutError' || e.name === 'AbortError'))) return false; }
  }
  return false;
}
// v2.6.2: a public address is asked with /api/ping (no database), so a busy database never looks like a closed address; an older app
// without /api/ping (404) is asked with /api/health as before.
async function addressOk(url, first = 5000, second = 10000) {
  const base = String(url).replace(/[/]$/, '');
  if (await healthOk(base + '/api/ping', first, second)) return true;
  try { const r = await fetch(base + '/api/ping', { signal: AbortSignal.timeout(first), cache: 'no-store' }); if (r.status === 404) return healthOk(base + '/api/health', first, second); } catch { /* closed */ }
  return false;
}
async function accessOf(inst, env) {
  const settings = readSettings(inst);
  const isPublic = (o) => o && !o.includes('localhost') && !o.includes('127.0.0.1');
  // Only automatic: the names that were seen (in alphabetical order), then the one from the .env.
  const hidden = new Set(settings.domainsHidden || []);
  const names = [...Object.keys(settings.domainsSeen || {}).sort(), env.APP_ORIGIN].filter(isPublic).filter((o, i, all) => all.indexOf(o) === i).filter((o) => !hidden.has(o));
  const domains = await Promise.all(names.map(async (u) => {
    let ok = false;
    const seen = domainHealth.get(u);
    if (seen && Date.now() - seen.at < (seen.ok ? 45000 : 15000)) return { url: u, ok: seen.ok }; // a red answer is asked again sooner than a green one
    ok = await addressOk(u);
    domainHealth.set(u, { at: Date.now(), ok });
    return { url: u, ok };
  }));
  // The temporary address is one more address in the same list: it stays listed (as "nuk hapet") when its process is gone, until the owner removes it.
  const quickNow = quickUrlOf(inst) || (settings.quickLast && settings.quickLast.url) || '';
  if (quickNow && !hidden.has(quickNow) && !domains.some((d) => d.url === quickNow)) {
    let ok = false;
    const seenQ = domainHealth.get(quickNow);
    if (seenQ && Date.now() - seenQ.at < (seenQ.ok ? 45000 : 15000)) ok = seenQ.ok;
    else { ok = await addressOk(quickNow); domainHealth.set(quickNow, { at: Date.now(), ok }); }
    domains.push({ url: quickNow, ok, temporary: true });
  }
  const publicDomain = domains.length ? domains[0].url : '';
  const domainOk = domains.length ? domains[0].ok : null;
  // A permanent tunnel is any cloudflared process except the temporary one (its pid is in quick-tunnel.json), which is not "the tunnel".
  const quickPid = (quickState(inst) || {}).pid;
  if (Date.now() - tunnelSeen.at > 10000) { tunnelSeen.list = await run('tasklist', ['/FI', 'IMAGENAME eq cloudflared.exe', '/NH', '/FO', 'CSV']).catch(() => ''); tunnelSeen.at = Date.now(); }
  const tunnel = tunnelSeen.list.split(/\r?\n/).some((l) => /^"cloudflared[.]exe","(\d+)"/i.test(l) && Number(/^"[^"]*","(\d+)"/.exec(l)[1]) !== quickPid);
  // tunnelOk: a cloudflared process runs AND at least one of the names opens (a deleted tunnel keeps its process but nothing opens).
  return { local: 'http://localhost:' + (env.PORT || 3000), domain: publicDomain, domainOk, domains, tunnel, tunnelOk: tunnel && domains.some((d) => d.ok), quickUrl: quickUrlOf(inst) };
}

const q = (t) => "'" + String(t).replace(/'/g, "''") + "'";
// Stop / start / restart the application of an installation (its Task Scheduler task; the node process is ended by its folder).
function appScripts(inst) {
  const task = inst.task || 'HRSystem';
  const root = path.resolve(inst.root); // backslashes, as in the command lines of the processes
  // The application is kept alive by a launcher (start-hrsystem.ps1) that starts node again 3 s after it ends, so stopping only node (or only the task)
  // never worked when the launcher was not a task. Stop = the task, then the LAUNCHER, then node. Start = the task if there is one, otherwise a new
  // launcher that does not depend on the dashboard (so it survives the dashboard's own restarts).
  const stop = `Stop-ScheduledTask -TaskName ${q(task)} -ErrorAction SilentlyContinue; ` +
    `Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*start-hrsystem.ps1*' -and $_.CommandLine -like ${q('*' + root + '*')} } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }; ` +
    `Start-Sleep -Seconds 1; ` +
    `Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -and $_.CommandLine -like ${q('*' + path.join(root, 'releases') + '\\*server.mjs*')} } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`;
  const launcher = path.join(root, 'start-hrsystem.ps1');
  const start = `$t = Get-ScheduledTask -TaskName ${q(task)} -ErrorAction SilentlyContinue; if ($t -and $t.Settings.Enabled) { Start-ScheduledTask -TaskName ${q(task)} } else { ` + // a task switched off in "Nisja me Windows" must not stop a manual Start
    `$running = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*start-hrsystem.ps1*' -and $_.CommandLine -like ${q('*' + root + '*')} }; ` +
    `if (-not $running) { $s = New-CimInstance -ClassName Win32_ProcessStartup -Namespace root/cimv2 -ClientOnly -Property @{ ShowWindow = [uint16]0 }; Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${q('powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + launcher + '"')}; CurrentDirectory = ${q(root)}; ProcessStartupInformation = [CimInstance]$s } | Out-Null } }`;
  return { stop, start };
}
// opts.quiet: no phone message and no history line (a step of another action: self-heal, a Node.js / cloudflared installation).
async function systemAction(inst, action, opts = {}) {
  needLocal(inst);
  const { stop, start } = appScripts(inst);
  const command = action === 'stop' ? stop : action === 'start' ? start : action === 'restart' ? `${stop}; Start-Sleep -Seconds 2; ${start}` : null;
  if (!command) throw new Error('Veprim i panjohur.');
  // A Stop is remembered BEFORE the app is stopped (v2.6.0: the watcher asks every 10 s and must never see a Stop as a crash); a failed Stop forgets it again.
  if (action === 'stop') { const cur = readSettings(inst); cur.manualStop = Date.now(); settingsWrite(inst, cur); }
  settle(inst);
  try { await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command]); } catch (e) {
    if (action === 'stop') { const cur = readSettings(inst); delete cur.manualStop; settingsWrite(inst, cur); }
    throw e;
  } finally { settle(inst); } // the app needs some seconds to boot after Start / Restart
  // A Stop pressed by the owner is remembered, so the watcher does not start the application again; Start / Restart forget it.
  { const cur = readSettings(inst); if (action === 'stop') cur.manualStop = Date.now(); else delete cur.manualStop; settingsWrite(inst, cur); }
  // The phone is told what was done and by whom (owner, 2026-10-22), and the history keeps it.
  { const what = { stop: ['Aplikacioni u ndal manualisht', 'Është ndalur me butonin Stop nga dashboard-i.'], start: ['Aplikacioni u ndez manualisht', 'Është ndezur me butonin Start nga dashboard-i.'], restart: ['Aplikacioni u rindez manualisht', 'Është rindezur me butonin Restart nga dashboard-i.'] }[action];
    if (what && !opts.quiet) { notify(inst, what[0], what[1], 'info'); addHistory(inst, { title: what[0], ok: true, detail: '' }); } }
  return { ok: true };
}

// The Cloudflare Tunnel (opens the application from the internet with the owner's own address): the same steps as the installer.
function runTunnel(inst, rawToken) {
  needLocal(inst);
  { const cur = readSettings(inst); delete cur.domainsHidden; settingsWrite(inst, cur); } // a new tunnel: the names it carries are shown again
  const token = String(rawToken || '').replace(/^.*service\s+install\s+/i, '').trim().replace(/^["']|["']$/g, '');
  if (token.length < 20 || /\s/.test(token)) throw new Error('Tokeni i Cloudflare nuk duket i sakte (ngjite sic e jep Cloudflare).');
  const script = [
    "$ErrorActionPreference = 'Stop'",
    "$cf = (Get-Command cloudflared.exe -ErrorAction SilentlyContinue).Source",
    "if (-not $cf) { foreach ($p in @($env:HR_CF1, $env:HR_CF2)) { if (Test-Path $p) { $cf = $p } } }",
    "if (-not $cf) { Write-Host 'cloudflared mungon: po instalohet...'; winget install --id Cloudflare.cloudflared -e --source winget --accept-package-agreements --accept-source-agreements --silent; foreach ($p in @($env:HR_CF1, $env:HR_CF2)) { if (Test-Path $p) { $cf = $p } } }",
    "if (-not $cf) { throw 'cloudflared.exe nuk u gjet (winget nuk e instaloi).' }",
    "if (Get-Service cloudflared -ErrorAction SilentlyContinue) { Stop-Service cloudflared -Force -ErrorAction SilentlyContinue; & $cf service uninstall; Start-Sleep -Seconds 2 }",
    "Get-Process cloudflared -ErrorAction SilentlyContinue | Where-Object { $_.Id -ne [int]$env:HR_QUICK_PID } | Stop-Process -Force -ErrorAction SilentlyContinue",
    "& $cf service install $env:HR_TUNNEL_TOKEN",
    "if ($LASTEXITCODE -ne 0) { throw 'cloudflared service install deshtoi.' }",
    "Start-Sleep -Seconds 3; Set-Service cloudflared -StartupType Automatic; if ((Get-Service cloudflared).Status -ne 'Running') { Start-Service cloudflared }",
    "Write-Host 'SUKSES: Cloudflare Tunnel u lidh dhe niset vete me Windows.'",
  ].join('; ');
  return startJob(inst, 'Cloudflare Tunnel', (add) => new Promise((resolve) => {
    const env = { ...process.env, HR_QUICK_PID: String((quickState(inst) || {}).pid || 0), HR_TUNNEL_TOKEN: token, HR_CF1: path.join(process.env.ProgramFiles || '', 'cloudflared', 'cloudflared.exe'), HR_CF2: path.join(process.env['ProgramFiles(x86)'] || '', 'cloudflared', 'cloudflared.exe') };
    const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { env, windowsHide: true });
    p.stdout.on('data', add);
    p.stderr.on('data', add);
    p.on('error', (e) => { add('GABIM: ' + e.message); resolve(false); });
    p.on('close', (code) => resolve(code === 0));
  }));
}

// Remove the permanent tunnel from this PC: the Windows service (if any) and every cloudflared process except the temporary address.
function removeTunnel(inst) {
  needLocal(inst);
  const script = [
    "$cf = (Get-Command cloudflared.exe -ErrorAction SilentlyContinue).Source",
    "if (-not $cf) { foreach ($p in @($env:HR_CF1, $env:HR_CF2)) { if (Test-Path $p) { $cf = $p } } }",
    "if ((Get-Service cloudflared -ErrorAction SilentlyContinue) -and $cf) { Stop-Service cloudflared -Force -ErrorAction SilentlyContinue; & $cf service uninstall }",
    "Get-Process cloudflared -ErrorAction SilentlyContinue | Where-Object { $_.Id -ne [int]$env:HR_QUICK_PID } | Stop-Process -Force -ErrorAction SilentlyContinue",
    "Write-Host 'SUKSES: tuneli u hoq nga ky PC.'",
  ].join('; ');
  return startJob(inst, 'Heqja e tunelit', (add) => new Promise((resolve) => {
    const env = { ...process.env, HR_QUICK_PID: String((quickState(inst) || {}).pid || 0), HR_CF1: path.join(process.env.ProgramFiles || '', 'cloudflared', 'cloudflared.exe'), HR_CF2: path.join(process.env['ProgramFiles(x86)'] || '', 'cloudflared', 'cloudflared.exe') };
    const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script], { env, windowsHide: true });
    p.stdout.on('data', add);
    p.stderr.on('data', add);
    p.on('error', (e) => { add('GABIM: ' + e.message); resolve(false); });
    p.on('close', (code) => resolve(code === 0));
  }));
}

// ---- The programs the system runs on: Node.js (runs the application) and cloudflared (the Cloudflare Tunnel program).
// Versions are read from the PC; the newest ones from nodejs.org and GitHub (cached 10 min). Node.js is only moved to the newest release of the
// SAME major (a new major could break the application: that stays a decision of the owner); its installer is checked against the SHA-256 list of
// nodejs.org before it runs. cloudflared is updated with winget (the way it was installed), its Windows service is stopped and started around it.
// HR_TOOLS_DRY=1 prints the steps without doing anything (tests).
const toolsCache = { at: 0, data: null };
const verCmp = (a, b) => {
  const x = String(a || '').replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0), y = String(b || '').replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0) ? 1 : -1;
  return 0;
};
async function fetchJson(url, ms = 8000) {
  const r = await fetch(url, { headers: { 'User-Agent': 'HRSystem-Dashboard', Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function toolsInfo() {
  if (toolsCache.data && Date.now() - toolsCache.at < 600000) return toolsCache.data;
  const out = { node: { installed: '', latest: '', ltsLatest: '', update: false, error: '' }, cloudflared: { installed: '', latest: '', update: false, error: '' }, winget: false };
  out.node.installed = await run('node', ['--version']).then((s) => s.replace(/^v/, '')).catch(() => '');
  try {
    const list = await fetchJson('https://nodejs.org/dist/index.json', 10000);
    const major = out.node.installed.split('.')[0];
    const same = list.find((x) => major && String(x.version).startsWith('v' + major + '.'));
    out.node.latest = same ? String(same.version).replace(/^v/, '') : '';
    const lts = list.find((x) => x.lts);
    out.node.ltsLatest = lts ? String(lts.version).replace(/^v/, '') : '';
  } catch (e) { out.node.error = 'Nuk u kontrollua në internet.'; }
  out.node.update = !!(out.node.installed && out.node.latest && verCmp(out.node.latest, out.node.installed) > 0);
  const cf = cloudflaredPath();
  if (cf) out.cloudflared.installed = await run(cf, ['--version']).then((s) => (/(\d{4}\.\d+\.\d+)/.exec(s) || [])[1] || '').catch(() => '');
  try {
    const j = await fetchJson('https://api.github.com/repos/cloudflare/cloudflared/releases/latest', 10000);
    out.cloudflared.latest = String(j.tag_name || '').replace(/^v/, '');
  } catch (e) { out.cloudflared.error = 'Nuk u kontrollua në internet.'; }
  out.cloudflared.update = !!(out.cloudflared.installed && out.cloudflared.latest && verCmp(out.cloudflared.latest, out.cloudflared.installed) > 0);
  out.winget = await run('where.exe', ['winget']).then(() => true).catch(() => false);
  toolsCache.data = out; toolsCache.at = Date.now();
  return out;
}

// Two steps, so the owner chooses WHEN the system is touched: (1) "Shkarko": the installer is downloaded now into <install folder>\tools-staging and checked
// (SHA-256: nodejs.org's SHASUMS256.txt for Node.js, the digest GitHub publishes for cloudflared); nothing on the PC changes. (2) The installation, now or at a
// time the owner sets (`toolPlans` in dashboard-settings.json, checked every minute): Node.js = stop the application, msiexec /qn, start it again;
// cloudflared = stop its Windows service and the permanent tunnel process (never the quick tunnel), msiexec /qn, start the service.
// A plan older than 6 hours (the dashboard was off at that time) is cancelled instead of running at a random hour.
const TOOL_NAMES = { node: 'Node.js', cloudflared: 'Cloudflare Tunnel' };
const stagingDir = (inst) => path.join(inst.root, 'tools-staging');
const toolPlans = (inst) => readSettings(inst).toolPlans || {};
// A version whose installation finished but did not change the program on disk (owner 2026-10-30: "nëse është më i riu, s'ka nevojë të
// riinstalohet çdo herë"): kept in toolStuck so the automatic download/install does not repeat it every night. A newer version clears it.
// The hour of the automatic installation of Node.js / cloudflared: the owner's hour, but never the hour of the night job (backup/update): then
// one hour after it (2.0.2, owner 2026-10-30: two automatic jobs at the same hour, one of them could not run).
function toolHour(inst) {
  const ta = readSettings(inst).toolAuto || {};
  const night = autoBackupOf(inst).hour;
  const h = Number.isInteger(ta.hour) && ta.hour >= 0 && ta.hour <= 23 ? ta.hour : (night + 1) % 24;
  return h === night ? (night + 1) % 24 : h;
}
function setToolStuck(inst, what, version) {
  const cur = readSettings(inst);
  cur.toolStuck = cur.toolStuck || {};
  if (version) cur.toolStuck[what] = version; else delete cur.toolStuck[what];
  if (!Object.keys(cur.toolStuck).length) delete cur.toolStuck;
  settingsWrite(inst, cur);
}
function saveToolPlan(inst, what, plan) {
  const cur = readSettings(inst);
  cur.toolPlans = cur.toolPlans || {};
  if (plan) cur.toolPlans[what] = plan; else delete cur.toolPlans[what];
  if (!Object.keys(cur.toolPlans).length) delete cur.toolPlans;
  settingsWrite(inst, cur);
}
const plannedOf = (inst, what) => { const p = toolPlans(inst)[what]; return p && p.file && fs.existsSync(p.file) ? p : null; };
const planView = (p) => (p ? { version: p.version, at: p.at || 0, downloadedAt: p.downloadedAt || 0 } : null);
function checkTool(what) { if (what !== 'node' && what !== 'cloudflared') throw new Error('Mjet i panjohur.'); }
const toolsDry = () => process.env.HR_TOOLS_DRY === '1';
// The Setup puts Node.js from its ZIP into <install folder>\nodejs: the app and this dashboard run on that one. The automatic MSI step (download
// and night installation) would add a second, system-wide Node.js next to it, so it is skipped for such installs; a button press still works.
const zipNode = (inst) => !!(inst && inst.root && fs.existsSync(path.join(inst.root, 'nodejs', 'node.exe')));
function nextNight(hour) { const d = new Date(); d.setHours(hour, 0, 0, 0); if (d.getTime() < Date.now() + 10 * 60000) d.setDate(d.getDate() + 1); return d.getTime(); }
const toolAutoLast = new Map(); // inst:what -> when a download was last started on its own (a failed one is not repeated before 6 hours)

// Where a version is downloaded from and the SHA-256 it must have.
async function toolRelease(what, version) {
  if (what === 'node') {
    const name = `node-v${version}-x64.msi`, base = `https://nodejs.org/dist/v${version}`;
    const txt = await (await fetch(base + '/SHASUMS256.txt', { headers: { 'User-Agent': 'HRSystem-Dashboard' }, signal: AbortSignal.timeout(20000) })).text();
    const line = txt.split(/\r?\n/).find((l) => l.trim().endsWith(' ' + name));
    const sha = line ? line.trim().split(/\s+/)[0].toLowerCase() : '';
    if (!/^[0-9a-f]{64}$/.test(sha)) throw new Error('Nuk u gjet shuma e kontrollit (SHA-256) e skedarit: nuk shkarkohet pa kontroll.');
    return { url: `${base}/${name}`, name, sha };
  }
  const j = await fetchJson('https://api.github.com/repos/cloudflare/cloudflared/releases/latest', 20000);
  const a = (j.assets || []).find((x) => x.name === 'cloudflared-windows-amd64.msi');
  const sha = a ? String(a.digest || '').replace(/^sha256:/i, '').toLowerCase() : '';
  if (!a || !/^[0-9a-f]{64}$/.test(sha)) throw new Error('Nuk u gjet skedari ose shuma e tij e kontrollit (SHA-256): nuk shkarkohet pa kontroll.');
  return { url: a.browser_download_url, name: `cloudflared-${version}-windows-amd64.msi`, sha };
}

// Download to a .part file, check the SHA-256, then rename: a half or a wrong file never carries the final name.
async function downloadVerified(url, file, sha) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const part = file + '.part';
  const r = await fetch(url, { headers: { 'User-Agent': 'HRSystem-Dashboard' }, redirect: 'follow', signal: AbortSignal.timeout(20 * 60 * 1000) });
  if (!r.ok || !r.body) throw new Error('Shkarkimi dështoi (HTTP ' + r.status + ').');
  const hash = crypto.createHash('sha256');
  const out = fs.createWriteStream(part);
  let size = 0;
  try {
    for await (const chunk of r.body) { hash.update(chunk); size += chunk.length; if (!out.write(chunk)) await new Promise((res) => out.once('drain', res)); }
    await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
  } catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e; }
  const got = hash.digest('hex');
  if (got !== sha) { fs.rmSync(part, { force: true }); throw new Error('Kontrolli SHA-256 i skedarit dështoi: asgjë nuk u instalua.'); }
  fs.renameSync(part, file);
  return { size, sha: got };
}

// Step 1. Returns true when the new version is ready in the staging folder (or there is nothing newer).
async function stageTool(inst, what, add) {
  toolsCache.at = 0;
  const info = await toolsInfo();
  const t = info[what];
  if (!t.installed) { add('GABIM: ' + TOOL_NAMES[what] + ' nuk u gjet në këtë kompjuter.'); return false; }
  if (!t.latest) { add('GABIM: nuk u gjet versioni më i ri (interneti ose faqja e burimit nuk përgjigjet).'); return false; }
  if (!t.update) { add('Është i përditësuar (' + t.installed + ').'); return true; }
  const have = plannedOf(inst, what);
  if (have && have.version === t.latest) { add('Versioni ' + t.latest + ' është shkarkuar tashmë.'); return true; }
  add('Versioni i instaluar: ' + t.installed + ' · versioni i ri: ' + t.latest);
  if (toolsDry()) { add('[provë] Do të shkarkohej ' + TOOL_NAMES[what] + ' ' + t.latest + '. Asgjë nuk u ndryshua.'); return true; }
  const rel = await toolRelease(what, t.latest);
  const file = path.join(stagingDir(inst), rel.name);
  add('Po shkarkohet ' + TOOL_NAMES[what] + ' ' + t.latest + ' ...');
  const r = await downloadVerified(rel.url, file, rel.sha);
  add('Skedari u shkarkua (' + Math.max(1, Math.round(r.size / 1048576)) + ' MB) dhe u verifikua (SHA-256).');
  try { for (const f of fs.readdirSync(stagingDir(inst))) if (f !== rel.name && f.startsWith(what === 'node' ? 'node-v' : 'cloudflared-')) fs.rmSync(path.join(stagingDir(inst), f), { force: true }); } catch { /* old files stay */ }
  const plan = { version: t.latest, from: t.installed, file, sha: r.sha, downloadedAt: Date.now() };
  // "Instalo vetë" is on: the installation is set for the next time the owner's hour comes (02:00 unless he chose another).
  const ta = readSettings(inst).toolAuto || {};
  if (what === 'node' && zipNode(inst)) add('Instalimi automatik nuk caktohet: Node.js i këtij instalimi është brenda folderit të tij (nga Setup-i).');
  else if (ta.install !== false) { plan.at = nextNight(toolHour(inst)); add('Instalimi u caktua automatikisht për ' + new Date(plan.at).toLocaleString('sq-AL') + '.'); }
  saveToolPlan(inst, what, plan);
  return true;
}
function toolDownload(inst, what, by = 'manual') {
  needLocal(inst); checkTool(what);
  return startJob(inst, 'Shkarkimi i ' + TOOL_NAMES[what], (add) => stageTool(inst, what, add), by);
}

const nodeResultFile = (inst) => path.join(stagingDir(inst), 'node-result.json');
const nodePendingFile = (inst) => path.join(stagingDir(inst), 'node-pending.json');
const nodeScriptFile = (inst) => path.join(stagingDir(inst), 'node-install.ps1');
const readJsonFile = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return null; } };
function nodeCleanup(inst) { for (const f of [nodeResultFile(inst), nodePendingFile(inst), nodeScriptFile(inst)]) fs.rmSync(f, { force: true }); }
// Installing Node.js closes every node.exe, this dashboard included, so the installation runs in a detached script: it installs, starts the
// application, starts the dashboard again when it is gone, and writes node-result.json. The dashboard reads it while it is alive (the loop below)
// or after it came back (nodeResultTick).
async function nodeInstallDetached(inst, plan, add, by) {
  add('Aplikacioni ndalet për pak çaste ...');
  await systemAction(inst, 'stop', { quiet: true });
  nodeCleanup(inst);
  fs.writeFileSync(nodePendingFile(inst), JSON.stringify({ by, version: plan.version, file: plan.file }));
  const port = (server.address() || {}).port || 0;
  const { start } = appScripts(inst);
  const script = [
    "$ErrorActionPreference = 'Continue'",
    "$lines = New-Object System.Collections.Generic.List[string]; $ok = $false; $code = -1",
    "try {",
    "  Start-Sleep -Seconds 2",
    "  $p = Start-Process msiexec.exe -ArgumentList '/i', ('\"' + " + q(plan.file) + " + '\"'), '/qn', '/norestart' -Wait -PassThru",
    "  $code = $p.ExitCode",
    "  if ($code -eq 0) { $ok = $true; $lines.Add('SUKSES: Node.js u instalua.') }",
    "  elseif ($code -eq 3010) { $ok = $true; $lines.Add('SUKSES: Node.js u instalua; hyn plotësisht në fuqi pas rinisjes së kompjuterit.') }",
    "  else { $hint = if (@(5, 1603, 1625, 1730, 1925) -contains $code) { ' Duhen leje administratori: dashboard-i duhet të punojë si administrator.' } else { '' }; $lines.Add('GABIM: Instalimi dështoi (kodi ' + $code + ').' + $hint) }",
    "} catch { $lines.Add('GABIM: ' + $_.Exception.Message) }",
    "try { " + start + "; $lines.Add('Aplikacioni u ndez përsëri.') } catch { $lines.Add('GABIM: aplikacioni nuk u ndez: ' + $_.Exception.Message); $ok = $false }",
    "Start-Sleep -Seconds 6",
    "$up = $false; try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1', " + port + "); $c.Close(); $up = $true } catch { }",
    "if (-not $up) { try { $env:MANAGER_PORT = '" + port + "'; Start-Process -FilePath " + q(process.execPath) + " -ArgumentList ('\"' + " + q(SELF) + " + '\"') -WorkingDirectory " + q(HERE) + " -WindowStyle Hidden; $lines.Add('Dashboard-i u ndez përsëri.') } catch { $lines.Add('KUJDES: dashboard-i nuk u ndez vetë: ' + $_.Exception.Message) } }",
    "$json = ConvertTo-Json -InputObject @{ ok = $ok; code = $code; lines = @($lines) } -Compress",
    "[IO.File]::WriteAllText(" + q(nodeResultFile(inst)) + ", $json, (New-Object Text.UTF8Encoding $false))",
  ].join('\r\n');
  fs.writeFileSync(nodeScriptFile(inst), '﻿' + script);
  add('Po instalohet ... (dashboard-i mund të mbyllet e të rindizet vetë për pak çaste)');
  // `start` through cmd: a detached powershell.exe without a console ends at once (tested), and a plain child dies with its parent's job.
  spawn('cmd.exe', ['/c', 'start', '""', '/min', 'powershell.exe', '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', '"' + nodeScriptFile(inst) + '"'], { stdio: 'ignore', windowsHide: true, windowsVerbatimArguments: true }).unref();
  const deadline = Date.now() + 15 * 60000;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    const r = readJsonFile(nodeResultFile(inst));
    if (!r) continue;
    for (const l of r.lines || []) add(l);
    nodeCleanup(inst);
    toolsCache.at = 0;
    if (r.ok) { saveToolPlan(inst, 'node', null); fs.rmSync(plan.file, { force: true }); }
    return !!r.ok;
  }
  add('GABIM: instalimi nuk dha rezultat brenda 15 minutave.');
  return false;
}
// The dashboard came back after the installation closed it: it reports what the detached script did.
function nodeResultTick() {
  for (const inst of instances()) {
    if (!inst.root || !inst.data) continue;
    const busy = jobs.get(inst.id);
    if (busy && busy.state === 'running') continue;
    const r = readJsonFile(nodeResultFile(inst));
    if (!r) continue;
    const pend = readJsonFile(nodePendingFile(inst)) || {};
    nodeCleanup(inst);
    toolsCache.at = 0;
    if (r.ok) { saveToolPlan(inst, 'node', null); if (pend.file) fs.rmSync(pend.file, { force: true }); }
    const job = { title: 'Përditësimi i Node.js', state: r.ok ? 'ok' : 'error', lines: (r.lines || []).slice(-200), started: Date.now(), ended: Date.now(), by: pend.by || 'manual' };
    jobs.set(inst.id, job);
    try { jobDone(inst, job); } catch { /* history only */ }
  }
}
setInterval(nodeResultTick, 5000).unref();

// Step 2: install now (it downloads first when nothing was downloaded yet), or at the time in the plan (by = 'auto').
function toolInstall(inst, what, by = 'manual') {
  needLocal(inst); checkTool(what);
  return startJob(inst, 'Përditësimi i ' + TOOL_NAMES[what], async (add) => {
    let plan = plannedOf(inst, what);
    if (!plan) { if (!await stageTool(inst, what, add)) return false; plan = plannedOf(inst, what); if (!plan) return true; }
    toolsCache.at = 0;
    const info = await toolsInfo();
    const t = info[what];
    if (t.installed && verCmp(t.installed, plan.version) >= 0) { add('Është i përditësuar (' + t.installed + ').'); saveToolPlan(inst, what, null); fs.rmSync(plan.file, { force: true }); return true; }
    const sha = crypto.createHash('sha256').update(fs.readFileSync(plan.file)).digest('hex');
    if (sha !== plan.sha) { add('GABIM: skedari i shkarkuar është ndryshuar ose dëmtuar; shkarkoje përsëri.'); saveToolPlan(inst, what, null); fs.rmSync(plan.file, { force: true }); return false; }
    add('Versioni i instaluar: ' + t.installed + ' · versioni i ri: ' + plan.version);
    if (toolsDry()) { add('[provë] Do të instalohej ' + TOOL_NAMES[what] + ' ' + plan.version + ' nga ' + plan.file + '. Asgjë nuk u ndryshua.'); return true; }
    const script = [
      "$ErrorActionPreference = 'Stop'",
      ...(what === 'cloudflared' ? [
        "$svc = Get-Service cloudflared -ErrorAction SilentlyContinue",
        "if ($svc) { Write-Host 'Po ndalet shërbimi i tunelit ...'; Stop-Service cloudflared -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 2 }",
        "Get-Process cloudflared -ErrorAction SilentlyContinue | Where-Object { $_.Id -ne [int]$env:HR_QUICK_PID } | Stop-Process -Force -ErrorAction SilentlyContinue",
      ] : []),
      "Write-Host 'Po instalohet ...'",
      "$p = Start-Process msiexec.exe -ArgumentList '/i', ('\"' + $env:HR_MSI + '\"'), '/qn', '/norestart' -Wait -PassThru",
      "$code = $p.ExitCode",
      ...(what === 'cloudflared' ? [
        "if ($svc) { Start-Service cloudflared -ErrorAction SilentlyContinue; Start-Sleep -Seconds 3; if ((Get-Service cloudflared).Status -ne 'Running') { Write-Host 'KUJDES: shërbimi i tunelit nuk u ndez; ndize te Veprime > Lidhjet.' } else { Write-Host 'Shërbimi i tunelit u ndez përsëri.' } }",
      ] : []),
      "if ($code -ne 0 -and $code -ne 3010) { $hint = if (@(5, 1603, 1625, 1730, 1925) -contains $code) { ' Duhen leje administratori: dashboard-i duhet të punojë si administrator.' } else { '' }; throw \"Instalimi dështoi (kodi $code).$hint\" }",
      what === 'node'
        ? "if ($code -eq 3010) { Write-Host 'SUKSES: Node.js u instalua; hyn plotësisht në fuqi pas rinisjes së kompjuterit.' } else { Write-Host 'SUKSES: Node.js u instalua.' }"
        : "Write-Host 'SUKSES: cloudflared u përditësua.'",
    ];
    const env = { ...process.env, HR_MSI: plan.file, HR_QUICK_PID: String((quickState(inst) || {}).pid || 0) };
    // Node.js runs this dashboard too: the installer closes it, so the steps after the installation cannot belong to it. A detached script does
    // everything (install, start the application, start the dashboard again if it was closed) and leaves its result in a file that
    // the dashboard reads when it is back (nodeResultTick) or while it is still alive (below).
    if (what === 'node') return nodeInstallDetached(inst, plan, add, by);
    let stopped = false;
    let ok = false;
    try {
      ok = await new Promise((resolve) => {
        // -EncodedCommand (UTF-16 base64) keeps the Albanian letters of the messages; the output is read as UTF-8; one clean error line instead of PowerShell's stack.
        const body = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; try { " + script.join('; ') + " } catch { Write-Host ('GABIM: ' + $_.Exception.Message); exit 1 }";
        const p = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-OutputFormat', 'Text', '-EncodedCommand', Buffer.from(body, 'utf16le').toString('base64')], { env, windowsHide: true });
        p.stdout.on('data', (d) => add(d.toString('utf8')));
        p.stderr.on('data', () => { /* -EncodedCommand writes progress as CLIXML here; the errors come through the try/catch above, on stdout */ });
        p.on('error', (e) => { add('GABIM: ' + e.message); resolve(false); });
        p.on('close', (code) => resolve(code === 0));
      });
    } finally {
      if (stopped) { add('Aplikacioni ndizet përsëri ...'); try { await systemAction(inst, 'start', { quiet: true }); } catch (e) { add('GABIM: aplikacioni nuk u ndez: ' + e.message); ok = false; } }
      toolsCache.at = 0;
    }
    if (ok) {
      saveToolPlan(inst, what, null); fs.rmSync(plan.file, { force: true });
      // Check that the program on disk really changed; if not, say so once and do not repeat the same version automatically.
      const now = (await toolsInfo().catch(() => ({})))[what] || {};
      if (now.installed && verCmp(now.installed, plan.version) < 0) {
        add('KUJDES: instalimi mbaroi, por ' + TOOL_NAMES[what] + ' mbeti ' + now.installed + '. Ky version nuk do të provohet më automatikisht.');
        setToolStuck(inst, what, plan.version); ok = false;
      } else setToolStuck(inst, what, null);
    }
    return ok;
  }, by);
}

// The time of the installation (milliseconds), or null to cancel it. Only for a version that is downloaded already.
function toolSchedule(inst, what, at) {
  needLocal(inst); checkTool(what);
  const plan = plannedOf(inst, what);
  if (!plan) throw new Error('Shkarko fillimisht versionin e ri.');
  if (at === null) { delete plan.at; saveToolPlan(inst, what, plan); return { ok: true, at: 0 }; }
  const ms = Number(at);
  if (!Number.isFinite(ms) || ms < Date.now() + 60000 || ms > Date.now() + 14 * 86400000) throw new Error('Koha duhet të jetë nga 1 minutë deri në 14 ditë përpara.');
  plan.at = ms; plan.byHand = true; saveToolPlan(inst, what, plan);
  addHistory(inst, { title: 'Instalimi i ' + TOOL_NAMES[what] + ' u caktua', ok: true, detail: new Date(ms).toLocaleString('sq-AL') });
  return { ok: true, at: ms };
}
async function toolScheduleTick() {
  for (const inst of instances()) {
    if (!inst.root || !inst.data) continue;
    // Automatic download (on unless the owner switched it off): a new version is fetched into the staging folder, once per 6 hours per program.
    if ((readSettings(inst).toolAuto || {}).download !== false) {
      const busy = jobs.get(inst.id);
      if (!busy || busy.state !== 'running') {
        try {
          const info = await toolsInfo();
          for (const what of ['node', 'cloudflared']) {
            if (what === 'node' && zipNode(inst)) continue; // Node.js of the Setup's ZIP: no automatic MSI
            const key = inst.id + ':' + what;
            if (!info[what].update || plannedOf(inst, what) || Date.now() - (toolAutoLast.get(key) || 0) < 6 * 3600000) continue;
            if (((readSettings(inst).toolStuck || {})[what]) === info[what].latest) continue; // installed once without effect: only by hand
            toolAutoLast.set(key, Date.now());
            toolDownload(inst, what, 'auto');
            break;
          }
        } catch { /* the next minute */ }
      }
    }
    const plans = toolPlans(inst);
    for (const what of Object.keys(plans)) {
      const p = plans[what];
      // Node.js of the Setup's ZIP: an installation time set automatically (by an older dashboard) is dropped; only a time the owner set runs.
      if (what === 'node' && p && p.at && !p.byHand && zipNode(inst)) { delete p.at; p.autoSet = true; saveToolPlan(inst, what, p); continue; }
      if (what === 'node' && zipNode(inst) && !(p && p.byHand)) continue;
      // A version downloaded earlier without an installation time gets one when the automatic installation is on (the default since 2.8.2).
      if (p && p.file && !p.at && (readSettings(inst).toolAuto || {}).install !== false && !p.autoSet) { p.at = nextNight(toolHour(inst)); p.autoSet = true; saveToolPlan(inst, what, p); }
      if (!p || !p.at || p.at > Date.now()) continue;
      if (Date.now() - p.at > 6 * 3600000) {
        delete p.at; saveToolPlan(inst, what, p);
        addHistory(inst, { title: 'Instalimi i ' + TOOL_NAMES[what] + ' u anulua', ok: false, detail: 'Dashboard-i nuk punonte në kohën e caktuar.' });
        notify(inst, 'Përditësimi i ' + TOOL_NAMES[what] + ' u anulua', 'Dashboard-i nuk punonte në kohën e caktuar; cakto një kohë të re.', 'warn');
        continue;
      }
      const job = jobs.get(inst.id);
      if (job && job.state === 'running') continue; // another action is running: tried again in a minute
      try { toolInstall(inst, what, 'auto'); const cur = toolPlans(inst)[what]; if (cur) { delete cur.at; saveToolPlan(inst, what, cur); } } catch { /* busy: next minute */ }
      break;
    }
  }
}
setInterval(() => { toolScheduleTick().catch(() => {}); }, 60000).unref();

// A temporary public address (a Cloudflare "quick tunnel": https://<words>.trycloudflare.com): no account and no domain of the owner's
// needed, it works while the process runs and is a new address every time. For trying the application from a phone (some operators
// do not let a new domain through; this one opened on mobile data, owner 2026-10-22).
// The tunnel is a separate process that outlives the dashboard (a restart or an update of the dashboard does not end it): its process id and
// address are kept in quick-tunnel.json in the installation folder. "quickWanted" (dashboard-settings.json) remembers that the owner switched
// it on: when the process is gone (restart of the PC) the dashboard starts a new one, with a new address (an account-less tunnel never keeps one).
function cloudflaredPath() {
  const names = [process.env.ProgramFiles, process.env['ProgramFiles(x86)']].filter(Boolean).map((p) => path.join(p, 'cloudflared', 'cloudflared.exe'));
  return names.find((p) => fs.existsSync(p)) || null;
}
const quickFile = (inst) => path.join(inst.root, 'quick-tunnel.json');
function quickState(inst) {
  try { const j = JSON.parse(fs.readFileSync(quickFile(inst), 'utf8')); process.kill(j.pid, 0); return j.url ? j : null; } catch { return null; }
}
const quickUrlOf = (inst) => (quickState(inst) || {}).url || '';
function setQuickWanted(inst, on) {
  const cur = readSettings(inst);
  if (on) cur.quickWanted = true; else delete cur.quickWanted;
  try { fs.writeFileSync(settingsFile(inst), JSON.stringify(cur, null, 2)); } catch { /* read-only folder */ }
}
let quickStarting = false;
async function startQuick(inst) {
  needLocal(inst);
  const live = quickState(inst);
  if (live) { setQuickWanted(inst, true); return { url: live.url }; }
  if (quickStarting) throw new Error('Adresa e përkohshme po krijohet, prit pak.');
  const exe = cloudflaredPath();
  if (!exe) throw new Error('cloudflared mungon: instaloje me "Lidh me internetin" (tokeni) ose me winget install Cloudflare.cloudflared.');
  quickStarting = true;
  try {
    let env = {};
    try { env = readEnv(path.join(inst.root, '.env')); } catch { /* defaults */ }
    const log = path.join(inst.root, 'quick-tunnel.log');
    try { fs.rmSync(log, { force: true }); } catch { /* in use */ }
    // Started through WMI (like the application's launcher): the process is not a child of the dashboard, so it is not in the job of the dashboard's
    // scheduled task and survives its restarts and updates (a child was ended with the task: the temporary address vanished after an update).
    const cmd = '"' + exe + '" tunnel --no-autoupdate --url http://localhost:' + (env.PORT || 3000) + ' --logfile "' + log + '"';
    const pidOut = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
      `$s = New-CimInstance -ClassName Win32_ProcessStartup -Namespace root/cimv2 -ClientOnly -Property @{ ShowWindow = [uint16]0 }; $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = ${q(cmd)}; CurrentDirectory = ${q(path.dirname(exe))}; ProcessStartupInformation = [CimInstance]$s }; if ($r.ReturnValue -eq 0) { $r.ProcessId } else { throw ('WMI ' + $r.ReturnValue) }`]);
    const proc = { pid: Number(String(pidOut).trim().split(/\s+/).pop()) };
    if (!proc.pid) throw new Error('cloudflared nuk u nis.');
    let url = '';
    for (let i = 0; i < 40 && !url; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      try { const m = /https:[/][/][a-z0-9-]+[.]trycloudflare[.]com/.exec(fs.readFileSync(log, 'utf8')); if (m) url = m[0]; } catch { /* not written yet */ }
    }
    if (!url) { try { process.kill(proc.pid); } catch { /* gone */ } throw new Error('Adresa e përkohshme nuk u krijua (kontrollo internetin).'); }
    fs.writeFileSync(quickFile(inst), JSON.stringify({ pid: proc.pid, url }));
    { const cur = readSettings(inst); cur.quickLast = { url, at: new Date().toISOString() }; cur.domainsHidden = (cur.domainsHidden || []).filter((x) => x !== url); settingsWrite(inst, cur); }
    setQuickWanted(inst, true);
    return { url };
  } finally { quickStarting = false; }
}
function stopQuick(inst) {
  try { const j = JSON.parse(fs.readFileSync(quickFile(inst), 'utf8')); process.kill(j.pid); } catch { /* not running */ }
  try { fs.rmSync(quickFile(inst), { force: true }); } catch { /* gone */ }
  { const cur = readSettings(inst); delete cur.quickLast; settingsWrite(inst, cur); }
  setQuickWanted(inst, false);
  return { ok: true };
}
const quickBackoff = new Map(); // inst.id -> { next, fails }
setInterval(() => {
  try {
    for (const inst of instances()) {
      if (!(inst.root && readSettings(inst).quickWanted && !quickState(inst) && !quickStarting)) continue;
      const wait = quickBackoff.get(inst.id) || { next: 0, fails: 0 };
      if (Date.now() < wait.next) continue;
      const before = (readSettings(inst).quickLast || {}).url || '';
      // The temporary tunnel is gone (the PC restarted, or the process ended): a new one is made. Its address is NEW (Cloudflare gives a random one each time), so the phone is told which.
      startQuick(inst).then((r) => { quickBackoff.delete(inst.id); if (r && r.url && r.url !== before) { notify(inst, 'Adresa e përkohshme ndryshoi', 'Adresa e re: ' + r.url, 'info'); addHistory(inst, { title: 'Adresa e përkohshme ndryshoi', ok: true, detail: r.url }); } }).catch(() => { const f = (quickBackoff.get(inst.id) || { fails: 0 }).fails + 1; quickBackoff.set(inst.id, { fails: f, next: Date.now() + Math.min(60000 * 2 ** (f - 1), 900000) }); });
    }
  } catch { /* next round */ }
}, 20000).unref();

// ======================= phpMyAdmin (owner, 2026-11-12: "me u fut në phpMyAdmin, me u fut në databazën SQL") =======================
// A real phpMyAdmin, run on demand, local only. The first "Hap databazën" installs, as a job, PHP for Windows (x64 NTS, the line phpMyAdmin
// supports, from windows.php.net with the SHA-256 of its releases.json) and the newest phpMyAdmin (phpmyadmin.net, checked against its .sha256)
// into <install folder>\tools (php, phpmyadmin, phpmyadmin-data). Then `php.exe -S 127.0.0.1:3510` (3511-3519 when taken) serves it, a hidden
// CHILD of the dashboard: it ends with the dashboard, with "Mbylle phpMyAdmin" and after 30 minutes without a request. A small router script
// accepts only the Host 127.0.0.1/localhost on that port and closes phpMyAdmin's internal folders (php -S ignores .htaccess).
// Sign-in without typing a password: auth_type 'signon'. The dashboard writes a one-time token (only its SHA-256, with an expiry of 60 s) to
// phpmyadmin-data\signon-token.json and the page opens /hrs-signon.php?t=<token>. That script (written by the dashboard) deletes the token file
// BEFORE it checks it (one use), reads the database account from the installation's .env (its path is in hrs-config.php, never the password)
// and fills the signon session. The dashboard never writes the password anywhere: no log, job line, history or diagnostics.
const PMA_PORT = 3510, PMA_IDLE_MS = Number(process.env.HR_PMA_IDLE_MS) || 30 * 60000, PMA_TOKEN_MS = 60000, PMA_SESSION = 'HRSSignon'; // HR_PMA_IDLE_MS: tests only
const pmaDirs = (inst) => { const tools = path.join(inst.root, 'tools'); return { tools, php: path.join(tools, 'php'), pma: path.join(tools, 'phpmyadmin'), data: path.join(tools, 'phpmyadmin-data') }; };
const fwd = (p) => String(p).replace(/\\/g, '/');
const phpStr = (s) => "'" + String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'";
const pmaRun = { proc: null, instId: '', port: 0, started: 0, last: 0, out: [] }; // the one phpMyAdmin that runs (one installation at a time)
// phpmyadmin-data holds, while phpMyAdmin is open, the PHP session file with the database password, and always secret.hex and the one-time
// token. The install folder inherits "Authenticated Users: Modify" from C:\, so on installs where the DASHBOARD made this folder any Windows
// account could read it. An elevated dashboard closes it: inheritance off, only SYSTEM and Administrators (well-known SIDs, so the Windows
// language does not matter). A dashboard that is NOT elevated (a test copy) must not do it: it would lock itself out. A failure is logged
// once and never blocks phpMyAdmin.
let elevatedSeen = null; // asked once per run
const isElevated = () => (elevatedSeen ??= new Promise((resolve) => execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'fltmc.exe'), [], { windowsHide: true, timeout: 15000 }, (err) => resolve(!err))));
let pmaAclFailed = false;
async function pmaCloseData(inst) {
  const dir = pmaDirs(inst).data;
  try {
    if (!fs.existsSync(dir) || !(await isElevated())) return false;
    await run(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'icacls.exe'), [dir, '/inheritance:r', '/grant:r', '*S-1-5-18:(OI)(CI)F', '*S-1-5-32-544:(OI)(CI)F']);
    return true;
  } catch (e) { if (!pmaAclFailed) { pmaAclFailed = true; logError('phpMyAdmin', new Error('Leja e folderit phpmyadmin-data nuk u mbyll: ' + String(e.message).slice(0, 200))); } return false; }
}
// "Installed" means the files are really there (2.3.0): the record, php.exe with its extensions, and phpMyAdmin with its libraries. A folder that
// lost a part (an antivirus, a cleanup by hand) counts as not installed, so the automatic install puts it back.
function pmaFilesOk(inst) {
  const d = pmaDirs(inst);
  return fs.existsSync(path.join(d.php, 'php.exe')) && fs.existsSync(path.join(d.php, 'ext', 'php_mysqli.dll'))
    && fs.existsSync(path.join(d.pma, 'index.php')) && fs.existsSync(path.join(d.pma, 'vendor', 'autoload.php'));
}
function pmaInfo(inst) {
  const d = pmaDirs(inst);
  const meta = readJsonFile(path.join(d.data, 'installed.json')) || {};
  const installed = !!meta.version && pmaFilesOk(inst);
  const running = !!(pmaRun.proc && pmaRun.instId === inst.id);
  const hc = installed ? pmaHealth.get(inst.id) : null;
  // health: does PHP really start? 'ok' (with the version php.exe reports), 'bad' (with the reason), 'checking' or 'unknown' (not looked at yet).
  const health = !installed ? null : hc && hc.busy && !hc.state ? { state: 'checking' } : hc && hc.state ? { state: hc.state, php: hc.php || '', error: hc.error || '', at: hc.at } : { state: 'unknown' };
  return { installed, installing: pmaBg.has(inst.id) && (!installed || pmaRepairing.has(inst.id)), version: installed ? String(meta.version) : '', php: installed ? String(meta.php || '') : '', running, port: running ? pmaRun.port : 0, since: running ? pmaRun.started : 0, health };
}
// The PHP line phpMyAdmin supports (its version.json says e.g. ">=7.2,<8.4" -> 8.3). Only the current lines 8.4 and 8.3 are considered.
function pmaPhpLine(constraint, rel) {
  const fits = (line) => String(constraint || '').split(',').every((c) => {
    const m = /^\s*(>=|<=|>|<|=)?\s*(\d+(?:\.\d+){0,2})\s*$/.exec(c);
    if (!m) return true;
    const d = verCmp(line + '.0', m[2]);
    return { '>=': d >= 0, '<=': d <= 0, '>': d > 0, '<': d < 0, '=': d === 0 }[m[1] || '>='];
  });
  for (const line of ['8.4', '8.3']) if (rel[line] && fits(line)) return line;
  return '';
}
// The newest x64 NTS zip of that line ("nts-vs16-x64" for 8.3, "nts-vs17-x64" for 8.4) with its SHA-256.
function pmaPhpBuild(entry) {
  const key = Object.keys(entry || {}).filter((k) => /^nts-v[sc]\d+-x64$/.test(k)).sort().pop();
  const zip = key ? (entry[key] || {}).zip : null;
  if (!zip || !/^[A-Za-z0-9._-]+\.zip$/.test(String(zip.path || '')) || !/^[0-9a-f]{64}$/i.test(String(zip.sha256 || ''))) return null;
  return { file: String(zip.path), sha: String(zip.sha256).toLowerCase() };
}
// Windows' own tar.exe unpacks a zip fast (phpMyAdmin has thousands of files); PowerShell's Expand-Archive is the fallback.
async function unzipTo(zip, dir) {
  const fresh = () => { fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true }); };
  fresh();
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  if (fs.existsSync(tar)) { try { await run(tar, ['-xf', zip, '-C', dir]); return; } catch { fresh(); } }
  await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', `$ProgressPreference = 'SilentlyContinue'; Expand-Archive -LiteralPath ${q(zip)} -DestinationPath ${q(dir)} -Force`]);
}
// A new folder can be locked for a moment by the antivirus that reads it: the move is tried again for a few seconds.
async function moveDir(from, to) {
  fs.rmSync(to, { recursive: true, force: true });
  for (let i = 0; ; i++) {
    try { fs.renameSync(from, to); return; } catch (e) { if (i >= 10) throw e; await new Promise((r) => setTimeout(r, 1000)); }
  }
}
// A file that Windows cannot start at all (damaged, not a program) makes execFile throw at once: that is an answer too (code -1), not a crash.
const runCode = (file, args) => new Promise((resolve) => {
  try {
    execFile(file, args, { windowsHide: true, timeout: 60000, env: { ...process.env, PHP_INI_SCAN_DIR: '' } }, (err, stdout, stderr) =>
      resolve({ code: err ? (typeof err.code === 'number' ? err.code : -1) : 0, out: String(stdout || '') + String(stderr || '') || (err ? String(err.message || '') : '') }));
  } catch (e) { resolve({ code: -1, out: String(e.message || e) }); }
});
// php -v and php -m with the dashboard's php.ini: a missing Visual C++ runtime (0xC0000135) or a missing module is said plainly.
async function pmaCheckPhp(inst) {
  const d = pmaDirs(inst), exe = path.join(d.php, 'php.exe'), ini = path.join(d.php, 'php.ini');
  const v = await runCode(exe, ['-c', ini, '-v']);
  const vc = v.code === -1073741515 || v.code === 3221225781 || /vcruntime|msvcp|VCRUNTIME140/i.test(v.out);
  if (vc) throw Object.assign(new Error(VC_MISSING), { vc: true });
  if (v.code !== 0 || !/^PHP \d/.test(v.out.trim())) throw new Error('PHP nuk niset (kodi ' + v.code + '): ' + v.out.trim().split(/\r?\n/)[0].slice(0, 160));
  const m = await runCode(exe, ['-c', ini, '-m']);
  const mods = m.out.toLowerCase().split(/\r?\n/).map((l) => l.trim());
  const missing = ['mysqli', 'mbstring', 'session'].filter((x) => !mods.includes(x));
  if (missing.length) throw new Error('PHP nuk ka modulet e nevojshme: ' + missing.join(', ') + '.');
  return v.out.trim().split(/\r?\n/)[0].replace(/\s*\(.*$/, '');
}
// ---- PHP for Windows needs Microsoft's Visual C++ runtime (owner, 2026-11-12: "installin me e pas PHP krejt mirë në rregull"). When it is
// missing the dashboard installs it itself: Microsoft's own installer from Microsoft's own address, run only when Windows confirms that the
// file is signed by Microsoft Corporation (a file with any other signature, or none, is deleted and nothing runs). The installed dashboard runs
// elevated, so /quiet needs no question. Never with HR_TOOLS_DRY=1 (tests): then the plain message stays.
const VC_URL = 'https://aka.ms/vs/17/release/vc_redist.x64.exe';
const VC_MISSING = 'PHP nuk niset: mungon Microsoft Visual C++ Redistributable 2015-2022 (x64). Instaloje nga faqja e Microsoft (vc_redist.x64.exe) dhe provo përsëri.';
async function vcRedistFetch(dir) {
  const file = path.join(dir, 'vc_redist.x64.exe'), part = file + '.part';
  fs.mkdirSync(dir, { recursive: true });
  fs.rmSync(file, { force: true });
  const r = await fetch(VC_URL, { headers: { 'User-Agent': 'HRSystem-Dashboard' }, redirect: 'follow', signal: AbortSignal.timeout(15 * 60000) })
    .catch(() => { throw new Error('Microsoft Visual C++ Redistributable nuk u shkarkua (faqja e Microsoft nuk u arrit). Kontrollo internetin dhe provo përsëri.'); });
  if (!r.ok || !r.body) throw new Error('Shkarkimi dështoi (HTTP ' + r.status + ').');
  const out = fs.createWriteStream(part);
  let size = 0;
  try {
    for await (const chunk of r.body) {
      size += chunk.length;
      if (size > 200 * 1048576) throw new Error('Skedari i shkarkuar është më i madh se sa pritej: nuk u instalua.');
      if (!out.write(chunk)) await new Promise((res) => out.once('drain', res));
    }
    await new Promise((res, rej) => out.end((e) => (e ? rej(e) : res())));
  } catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e; }
  fs.renameSync(part, file);
  // Windows checks the signature (the chain up to a trusted root, and that the file was not changed after signing); the signer must be Microsoft.
  const sig = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
    `$s = Get-AuthenticodeSignature -LiteralPath ${q(file)}; [string]$s.Status + '|' + [string]$s.SignerCertificate.Subject`]).catch(() => '');
  const cut = sig.indexOf('|'), status = cut < 0 ? sig.trim() : sig.slice(0, cut).trim(), subject = cut < 0 ? '' : sig.slice(cut + 1);
  if (status !== 'Valid' || !/(^|,\s*)O=Microsoft Corporation(\s*,|\s*$)/.test(subject)) {
    fs.rmSync(file, { force: true });
    throw new Error('Nënshkrimi i skedarit vc_redist.x64.exe nuk është i Microsoft: nuk u instalua.');
  }
  return { file, size };
}
// 0 = installed, 1638 = a newer one is already there, 3010 = installed, Windows wants a restart.
async function vcRedistInstall(inst, add) {
  const dl = path.join(pmaDirs(inst).tools, 'downloads');
  try {
    add('PHP nuk niset: mungon Microsoft Visual C++ Redistributable. Po shkarkohet nga Microsoft ...');
    const got = await vcRedistFetch(dl);
    add('U shkarkua (' + Math.max(1, Math.round(got.size / 1048576)) + ' MB): nënshkrimi i Microsoft u verifikua.');
    add('Po instalohet Microsoft Visual C++ Redistributable ...');
    const code = await new Promise((resolve) => execFile(got.file, ['/install', '/quiet', '/norestart'], { windowsHide: true, timeout: 15 * 60000 }, (err) => resolve(err ? (typeof err.code === 'number' ? err.code : -1) : 0)));
    if (![0, 1638, 3010].includes(code)) throw new Error('Instalimi i Microsoft Visual C++ Redistributable dështoi (kodi ' + code + ').' + ([5, 1602, 1603, 1625, 1730, 1925, -1].includes(code) ? ' Duhen leje administratori: hape dashboard-in si administrator ose instaloje vetë (vc_redist.x64.exe).' : ''));
    add('Microsoft Visual C++ Redistributable u instalua.' + (code === 3010 ? ' Rinise kompjuterin që të hyjë plotësisht në fuqi.' : ''));
    addHistory(inst, { title: 'Microsoft Visual C++ u instalua', ok: true, detail: 'PHP e kërkon për phpMyAdmin.' + (code === 3010 ? ' Rinise kompjuterin.' : '') });
  } finally { fs.rmSync(dl, { recursive: true, force: true }); }
}
// PHP checked and, when only the Visual C++ runtime is missing, repaired and checked again. Returns "PHP 8.3.x".
const vcTried = new Map(); // instance id -> when the runtime install was last tried (not again within 6 hours when it did not help)
async function pmaPhpReady(inst, add, fix = true) {
  try { return await pmaCheckPhp(inst); }
  catch (e) {
    if (!e.vc || !fix || toolsDry() || Date.now() - (vcTried.get(inst.id) || 0) < 6 * 3600000) throw e;
    vcTried.set(inst.id, Date.now());
    await vcRedistInstall(inst, add);
    const v = await pmaCheckPhp(inst);
    vcTried.delete(inst.id);
    return v;
  }
}
// The health of an installed phpMyAdmin (2.3.0): "installed" has to mean that PHP really starts. The answer is kept (6 hours when good,
// 10 minutes when bad, so a repair shows soon) and asked again after an install; the status only reads what is kept.
const pmaHealth = new Map();    // instance id -> { state: 'ok' | 'bad', php, error, vc, at, busy }
const pmaRepairing = new Set(); // instance ids whose install is a repair of a broken one
function pmaVerify(inst, { fix = true, force = false, add = () => {} } = {}) {
  const cur = pmaHealth.get(inst.id) || {};
  if (cur.busy) return cur.busy;
  if (!force && cur.state && Date.now() - cur.at < (cur.state === 'ok' ? 6 * 3600000 : 600000)) return Promise.resolve(cur);
  const busy = (async () => {
    let next;
    try { pmaWriteIni(inst); const php = await pmaPhpReady(inst, add, fix); next = { state: 'ok', php: php.replace(/^PHP\s+/, ''), error: '', vc: false, at: Date.now() }; }
    catch (e) { next = { state: 'bad', php: '', error: String(e.message || e).slice(0, 300), vc: !!e.vc, at: Date.now() }; }
    pmaHealth.set(inst.id, next);
    return next;
  })();
  pmaHealth.set(inst.id, { ...cur, busy });
  return busy;
}
function pmaWriteIni(inst) {
  const d = pmaDirs(inst), ext = path.join(d.php, 'ext');
  for (const sub of ['sessions', 'tmp']) fs.mkdirSync(path.join(d.data, sub), { recursive: true });
  const mods = ['mysqli', 'mbstring', 'openssl', 'zip', 'gd', 'sodium', 'fileinfo'].filter((n) => fs.existsSync(path.join(ext, 'php_' + n + '.dll')));
  let tz = ''; try { tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { /* none */ }
  const lines = [
    '; Written by the HRSystem dashboard for phpMyAdmin. It is written again at every start: changes here are lost.',
    '[PHP]',
    'extension_dir = "' + fwd(ext) + '"',
    ...mods.map((n) => 'extension=' + n),
    'memory_limit = 512M', 'upload_max_filesize = 256M', 'post_max_size = 260M', 'max_execution_time = 600', 'max_input_vars = 10000',
    'display_errors = Off', 'display_startup_errors = Off', 'log_errors = On', 'error_log = "' + fwd(path.join(d.data, 'php-errors.log')) + '"',
    'expose_php = Off', 'allow_url_fopen = Off',
    'session.save_path = "' + fwd(path.join(d.data, 'sessions')) + '"', 'session.use_strict_mode = 1', 'session.cookie_httponly = 1',
    'sys_temp_dir = "' + fwd(path.join(d.data, 'tmp')) + '"', 'upload_tmp_dir = "' + fwd(path.join(d.data, 'tmp')) + '"',
    ...(/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+$/.test(tz) ? ['date.timezone = "' + tz + '"'] : []),
  ];
  fs.writeFileSync(path.join(d.php, 'php.ini'), lines.join('\r\n') + '\r\n');
}
// config.inc.php (phpMyAdmin), hrs-config.php (paths for the sign-in script), hrs-signon.php (the sign-in) and hrs-router.php (the guard of php -S).
function pmaWriteRunFiles(inst, port) {
  const d = pmaDirs(inst);
  const envFile = path.join(inst.root, '.env');
  const env = readEnv(envFile);
  if (!env.DB_NAME || !env.DB_USER) throw new Error('Të dhënat e databazës mungojnë te .env (DB_NAME, DB_USER).');
  const host = !env.DB_HOST || /^localhost$/i.test(env.DB_HOST) ? '127.0.0.1' : env.DB_HOST;
  const dbPort = /^\d+$/.test(env.DB_PORT || '') ? env.DB_PORT : '3306';
  const secretFile = path.join(d.data, 'secret.hex');
  let hex = readTextOr(secretFile).trim();
  if (!/^[0-9a-f]{64}$/.test(hex)) { hex = crypto.randomBytes(32).toString('hex'); fs.writeFileSync(secretFile, hex); }
  const base = 'http://127.0.0.1:' + port + '/';
  const config = [
    '<?php',
    '// Written by the HRSystem dashboard at every start of phpMyAdmin: changes here are lost.',
    'declare(strict_types=1);',
    '$cfg[\'blowfish_secret\'] = "' + hex.replace(/../g, (b) => '\\x' + b) + '";',
    '$i = 1;',
    '$cfg[\'Servers\'][$i][\'auth_type\'] = \'signon\';',
    '$cfg[\'Servers\'][$i][\'SignonSession\'] = ' + phpStr(PMA_SESSION) + ';',
    '$cfg[\'Servers\'][$i][\'SignonURL\'] = ' + phpStr(base + 'hrs-signon.php') + ';',
    '$cfg[\'Servers\'][$i][\'LogoutURL\'] = ' + phpStr(base + 'hrs-signon.php?bye=1') + ';',
    '$cfg[\'Servers\'][$i][\'SignonCookieParams\'] = [\'lifetime\' => 0, \'path\' => \'/\', \'httponly\' => true];', // phpMyAdmin sends the signon cookie again: keep it HttpOnly
    '$cfg[\'Servers\'][$i][\'host\'] = ' + phpStr(host) + ';',
    '$cfg[\'Servers\'][$i][\'port\'] = ' + phpStr(dbPort) + ';',
    '$cfg[\'Servers\'][$i][\'verbose\'] = ' + phpStr(inst.name || 'HRSystem') + ';',
    '$cfg[\'Servers\'][$i][\'only_db\'] = ' + phpStr(env.DB_NAME) + ';',
    '$cfg[\'Servers\'][$i][\'AllowNoPassword\'] = false;',
    '$cfg[\'AllowArbitraryServer\'] = false;',
    '$cfg[\'ServerDefault\'] = 1;',
    '$cfg[\'TempDir\'] = ' + phpStr(fwd(path.join(d.data, 'tmp'))) + ';',
    '$cfg[\'UploadDir\'] = \'\';',
    '$cfg[\'SaveDir\'] = \'\';',
    '$cfg[\'VersionCheck\'] = false;',
    '$cfg[\'SendErrorReports\'] = \'never\';',
    '$cfg[\'PmaNoRelation_DisableWarning\'] = true;',
    '$cfg[\'ShowPhpInfo\'] = false;',
    '$cfg[\'ShowChgPassword\'] = false;', // a new password from here would lock the application out (its .env keeps the old one)
    '$cfg[\'ShowCreateDb\'] = false;',
    '$cfg[\'CheckConfigurationPermissions\'] = false;',
    '$cfg[\'ExecTimeLimit\'] = 600;',
    '$cfg[\'NavigationDisplayServers\'] = false;',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(d.pma, 'config.inc.php'), config);
  fs.writeFileSync(path.join(d.data, 'hrs-config.php'), '<?php\n// Written by the HRSystem dashboard: where the sign-in script finds the database account (the .env of the installation) and the one-time token.\nreturn [\'env\' => ' + phpStr(fwd(envFile)) + ', \'token\' => ' + phpStr(fwd(path.join(d.data, 'signon-token.json'))) + ', \'session\' => ' + phpStr(PMA_SESSION) + '];\n');
  const signon = String.raw`<?php
// Written by the HRSystem dashboard at every start of phpMyAdmin: signs in once per token the dashboard gives (one use, 60 seconds).
declare(strict_types=1);
$c = require ${phpStr(fwd(path.join(d.data, 'hrs-config.php')))};
header('Cache-Control: no-store');
header('X-Frame-Options: DENY');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
function hrs_page(int $code, array $lines): void
{
    http_response_code($code);
    header('Content-Type: text/html; charset=utf-8');
    $h = '';
    foreach ($lines as $i => $l) {
        $h .= $i === 0 ? '<h1>' . htmlspecialchars($l) . '</h1>' : '<p>' . htmlspecialchars($l) . '</p>';
    }
    echo '<!doctype html><html lang="sq"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>phpMyAdmin · HRSystem</title>'
        . '<style>:root{color-scheme:light dark}body{font:15px/1.55 system-ui,"Segoe UI",sans-serif;max-width:560px;margin:12vh auto;padding:0 20px}h1{font-size:20px;margin:0 0 12px}p{margin:0 0 8px;opacity:.8}</style>'
        . '</head><body>' . $h . '</body></html>';
    exit;
}
$open = [
    'Hape nga dashboard-i',
    'Hap dashboard-in e HRSystem: Veprime › Databaza › Hap databazën (phpMyAdmin).',
    'Open it from the HRSystem dashboard: Actions › Database › Open the database (phpMyAdmin).',
    'Otvori ga iz HRSystem dashboard-a: Akcije › Baza › Otvori bazu (phpMyAdmin).',
];
if (isset($_GET['bye'])) {
    session_name($c['session']);
    if (isset($_COOKIE[$c['session']])) {
        @session_start();
        $_SESSION = [];
        @session_destroy();
    }
    setcookie($c['session'], '', ['expires' => 1, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax']);
    hrs_page(200, array_merge(['Dole nga phpMyAdmin · Signed out · Odjavljen'], array_slice($open, 1)));
}
$t = (string) ($_GET['t'] ?? '');
if ($t === '') {
    // phpMyAdmin comes back here when MySQL refused the account: its reason is in the signon session. Say it instead of a silent loop.
    $err = '';
    if (isset($_COOKIE[$c['session']])) {
        session_name($c['session']);
        @session_start();
        $err = trim((string) ($_SESSION['PMA_single_signon_error_message'] ?? ''));
        if ($err !== '') {
            $_SESSION = [];
            @session_destroy();
        } else {
            session_write_close();
        }
    }
    if ($err !== '') {
        hrs_page(200, [
            'Hyrja në databazë dështoi',
            strip_tags($err),
            'Kontrollo DB_USER dhe DB_PASSWORD te skedari .env i instalimit dhe që databaza është e ndezur.',
            'The database sign-in failed: check DB_USER and DB_PASSWORD in the .env file of the installation and that the database is running.',
            'Prijava na bazu nije uspela: proveri DB_USER i DB_PASSWORD u .env fajlu instalacije i da li baza radi.',
        ]);
    }
    hrs_page(200, $open);
}
$raw = @file_get_contents($c['token']);
@unlink($c['token']);
$j = is_string($raw) ? json_decode($raw, true) : null;
if (file_exists($c['token']) || !is_array($j) || !preg_match('/^[0-9a-f]{64}$/', $t)
    || !hash_equals((string) ($j['hash'] ?? ''), hash('sha256', $t)) || (int) ($j['exp'] ?? 0) < time()) {
    hrs_page(403, [
        'Lidhja nuk vlen më',
        'Kjo lidhje hapet vetëm një herë dhe vlen 60 sekonda. Hape përsëri nga dashboard-i.',
        'This link opens only once and is valid for 60 seconds. Open it again from the dashboard.',
        'Ovaj link se otvara samo jednom i važi 60 sekundi. Otvori ga ponovo iz dashboard-a.',
    ]);
}
$env = [];
foreach ((@file($c['env'], FILE_IGNORE_NEW_LINES) ?: []) as $line) {
    if (preg_match('/^([A-Z_]+)=(.*)$/', (string) $line, $m)) {
        $env[$m[1]] = $m[2];
    }
}
if (empty($env['DB_USER']) || empty($env['DB_NAME'])) {
    hrs_page(500, ['Të dhënat e databazës mungojnë', 'DB_USER / DB_NAME (.env)']);
}
$host = (string) ($env['DB_HOST'] ?? '');
if ($host === '' || strtolower($host) === 'localhost') {
    $host = '127.0.0.1';
}
session_set_cookie_params(['lifetime' => 0, 'path' => '/', 'httponly' => true, 'samesite' => 'Lax']);
session_name($c['session']);
@session_start();
session_regenerate_id(true);
$_SESSION['PMA_single_signon_user'] = $env['DB_USER'];
$_SESSION['PMA_single_signon_password'] = (string) ($env['DB_PASSWORD'] ?? '');
$_SESSION['PMA_single_signon_host'] = $host;
$_SESSION['PMA_single_signon_port'] = (string) ($env['DB_PORT'] ?? '3306');
session_write_close();
// The language of the dashboard when this phpMyAdmin package carries it (5.2 has no Serbian: English then).
$lang = 'en';
foreach (['sq' => ['sq'], 'en' => ['en'], 'sr' => ['sr@latin', 'sr']][(string) ($j['lang'] ?? '')] ?? ['sq'] as $l) {
    if ($l === 'en' || is_dir(__DIR__ . '/locale/' . $l)) {
        $lang = $l;
        break;
    }
}
header('Location: index.php?route=/database/structure&db=' . rawurlencode($env['DB_NAME']) . '&lang=' . rawurlencode($lang), true, 302);
exit;
`;
  fs.writeFileSync(path.join(d.pma, 'hrs-signon.php'), signon);
  const router = String.raw`<?php
// Written by the HRSystem dashboard: the guard of php -S. Only 127.0.0.1 / localhost on this port; phpMyAdmin's internal folders stay closed
// (the built-in server ignores .htaccess).
$port = (string) ($_SERVER['SERVER_PORT'] ?? '');
$host = strtolower((string) ($_SERVER['HTTP_HOST'] ?? ''));
if ($host !== '127.0.0.1:' . $port && $host !== 'localhost:' . $port) {
    http_response_code(403);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Forbidden';
    return true;
}
// The path as the built-in server reads it: everything before "?" (parse_url would read "//libraries/x" as a host and let it through).
$p = explode('?', (string) ($_SERVER['REQUEST_URI'] ?? '/'), 2)[0];
$p = preg_replace('#/+#', '/', str_replace('\\', '/', rawurldecode($p)));
// ":" and "~" are refused everywhere: on Windows "file::$DATA", "dir::$INDEX_ALLOCATION" and 8.3 short names ("LIBRAR~1") reach the
// same files under another spelling, past the list below.
if (preg_match('#[:~*?"<>|\x00-\x1f]#', $p)
    || preg_match('#(^|/)\.|\.\.|[. ]+(/|$)#', $p)
    || preg_match('#^/(README|LICENSE|ChangeLog|CONTRIBUTING|RELEASE-DATE)[^/]*$#i', $p)
    || preg_match('#^/(setup|libraries|vendor|templates|sql|test|tests|examples|doc|locale|tmp|src|resources|po|scripts|bin)(/|$)#i', $p)
    || preg_match('#^/config(\.sample)?\.inc\.php$#i', $p)
    || preg_match('#^/[^/]+\.(json|lock|md|txt|xml|neon|dist|ini|log|yml|yaml|sh|bat)$#i', $p) && strtolower($p) !== '/robots.txt'
    || preg_match('#\.(sql|twig|inc|log|ini)$#i', $p)) {
    http_response_code(404);
    header('Content-Type: text/plain; charset=utf-8');
    echo 'Not found';
    return true;
}
return false;
`;
  fs.writeFileSync(path.join(d.data, 'hrs-router.php'), router);
}
async function pmaInstall(inst, add) {
  const d = pmaDirs(inst);
  const UA = { 'User-Agent': 'HRSystem-Dashboard' };
  add('Po kontrollohet versioni i ri i phpMyAdmin ...');
  const offline = () => { throw new Error('Faqet e shkarkimit (phpmyadmin.net, php.net) nuk u arritën. Kontrollo internetin dhe provo përsëri.'); };
  const v = await fetchJson('https://www.phpmyadmin.net/home_page/version.json', 15000).catch(offline);
  const pmaVer = String(v.version || '');
  if (!/^\d+\.\d+\.\d+$/.test(pmaVer)) throw new Error('Versioni i phpMyAdmin nuk u lexua.');
  const info = (v.releases || []).find((r) => r.version === pmaVer) || {};
  const relRes = await fetch('https://windows.php.net/downloads/releases/releases.json', { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(20000) }).catch(offline);
  if (!relRes.ok) throw new Error('Lista e versioneve të PHP nuk u lexua (HTTP ' + relRes.status + ').');
  const rel = await relRes.json();
  const line = pmaPhpLine(info.php_versions, rel);
  const build = line ? pmaPhpBuild(rel[line]) : null;
  if (!build) throw new Error('Nuk u gjet PHP për Windows (x64 NTS) me shumën e kontrollit (SHA-256): nuk shkarkohet pa kontroll.');
  const phpVer = String(rel[line].version || line);
  add('phpMyAdmin ' + pmaVer + ' · PHP ' + phpVer + ' (x64 NTS)');
  if (pmaRun.proc && pmaRun.instId === inst.id) pmaStop(inst, 'install');
  const dl = path.join(d.tools, 'downloads');
  fs.rmSync(dl, { recursive: true, force: true });
  fs.mkdirSync(d.data, { recursive: true });
  await pmaCloseData(inst);
  try {
    add('Po shkarkohet PHP ' + phpVer + ' ...');
    const phpZip = path.join(dl, build.file);
    const r1 = await downloadVerified(new URL(build.file, relRes.url).href, phpZip, build.sha);
    add('PHP u shkarkua (' + Math.max(1, Math.round(r1.size / 1048576)) + ' MB) dhe u verifikua (SHA-256).');
    const pmaUrl = `https://files.phpmyadmin.net/phpMyAdmin/${pmaVer}/phpMyAdmin-${pmaVer}-all-languages.zip`;
    const shaRes = await fetch(pmaUrl + '.sha256', { headers: UA, redirect: 'follow', signal: AbortSignal.timeout(20000) });
    const pmaSha = shaRes.ok ? ((/^([0-9a-f]{64})\b/i.exec((await shaRes.text()).trim()) || [])[1] || '').toLowerCase() : '';
    if (!pmaSha) throw new Error('Nuk u gjet shuma e kontrollit (SHA-256) e phpMyAdmin: nuk shkarkohet pa kontroll.');
    add('Po shkarkohet phpMyAdmin ' + pmaVer + ' ...');
    const pmaZip = path.join(dl, `phpMyAdmin-${pmaVer}-all-languages.zip`);
    const r2 = await downloadVerified(pmaUrl, pmaZip, pmaSha);
    add('phpMyAdmin u shkarkua (' + Math.max(1, Math.round(r2.size / 1048576)) + ' MB) dhe u verifikua (SHA-256).');
    add('Po hapen skedarët ...');
    const newPhp = path.join(d.tools, '.php-new'), newPma = path.join(d.tools, '.phpmyadmin-new');
    await unzipTo(phpZip, newPhp);
    if (!fs.existsSync(path.join(newPhp, 'php.exe'))) throw new Error('Paketa e PHP nuk ka php.exe.');
    await unzipTo(pmaZip, newPma);
    const inner = [newPma, ...fs.readdirSync(newPma).map((n) => path.join(newPma, n))].find((p) => fs.existsSync(path.join(p, 'index.php')));
    if (!inner) throw new Error('Paketa e phpMyAdmin nuk ka index.php.');
    fs.rmSync(path.join(inner, 'setup'), { recursive: true, force: true }); // the web setup of phpMyAdmin is never needed here: the dashboard writes the configuration
    await moveDir(newPhp, d.php);
    await moveDir(inner, d.pma);
    fs.rmSync(newPma, { recursive: true, force: true });
  } finally { fs.rmSync(dl, { recursive: true, force: true }); }
  pmaWriteIni(inst);
  add('Po kontrollohet PHP ...');
  pmaHealth.delete(inst.id);
  const ready = await pmaPhpReady(inst, add); // a missing Visual C++ runtime is installed here (signed by Microsoft), then PHP is checked again
  add('PHP punon: ' + ready);
  pmaHealth.set(inst.id, { state: 'ok', php: ready.replace(/^PHP\s+/, ''), error: '', vc: false, at: Date.now() });
  fs.writeFileSync(path.join(d.data, 'installed.json'), JSON.stringify({ version: pmaVer, php: phpVer, at: Date.now() }));
  add('phpMyAdmin u instalua: ' + pmaVer + ' · PHP ' + phpVer + '. Po hapet ...');
  return true;
}
function portFree(port) {
  return new Promise((resolve) => { const s = net.createServer(); s.once('error', () => resolve(false)); s.listen(port, '127.0.0.1', () => s.close(() => resolve(true))); });
}
async function pmaStart(inst) {
  if (pmaRun.proc && pmaRun.instId === inst.id) return pmaRun.port;
  if (pmaRun.proc) pmaStop(find(pmaRun.instId), 'other');
  const d = pmaDirs(inst);
  let port = 0;
  for (let p = PMA_PORT; p <= PMA_PORT + 9 && !port; p++) if (await portFree(p)) port = p;
  if (!port) throw new Error('Portat 3510-3519 janë të zëna: phpMyAdmin nuk u nis.');
  await pmaCloseData(inst); // before the session files and the token are written
  pmaWriteIni(inst);
  pmaWriteRunFiles(inst, port);
  pmaClearSessions(inst);
  const proc = spawn(path.join(d.php, 'php.exe'), ['-c', path.join(d.php, 'php.ini'), '-S', '127.0.0.1:' + port, '-t', d.pma, path.join(d.data, 'hrs-router.php')],
    { cwd: d.pma, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PHP_INI_SCAN_DIR: '' } });
  Object.assign(pmaRun, { proc, instId: inst.id, port, started: Date.now(), last: Date.now(), out: [] });
  // Every line of the built-in server is a request: it keeps phpMyAdmin alive. The last lines (tokens masked) explain a failed start.
  const seen = (b) => { pmaRun.last = Date.now(); if (pmaRun.proc === proc) pmaRun.out = [...pmaRun.out, ...String(b).replace(/t=[0-9a-f]+/g, 't=***').split(/\r?\n/).filter((l) => l.trim())].slice(-12); };
  proc.stdout.on('data', seen);
  proc.stderr.on('data', seen);
  proc.on('error', (e) => { logError('phpMyAdmin', e); });
  // The record of the process is removed only when it is still this process's (a stop and an open at the same moment: the new start has written its own).
  proc.on('exit', () => { if (pmaRun.proc === proc) Object.assign(pmaRun, { proc: null, instId: '', port: 0 }); const f = path.join(d.data, 'server.json'); try { if (Number((readJsonFile(f) || {}).pid) === proc.pid) fs.rmSync(f, { force: true }); } catch { /* gone */ } });
  try { fs.writeFileSync(path.join(d.data, 'server.json'), JSON.stringify({ pid: proc.pid, port, exe: path.join(d.php, 'php.exe') })); } catch { /* only for a cleanup after a crash */ }
  let up = false;
  for (let i = 0; i < 40 && !up && pmaRun.proc === proc; i++) {
    await new Promise((r) => setTimeout(r, 250));
    try { up = (await fetch('http://127.0.0.1:' + port + '/hrs-signon.php', { signal: AbortSignal.timeout(2000), cache: 'no-store' })).status === 200; } catch { /* not yet */ }
  }
  if (!up) {
    const why = pmaRun.out.slice(-3).join(' · ').slice(0, 240);
    if (pmaRun.proc === proc) { Object.assign(pmaRun, { proc: null, instId: '', port: 0 }); try { proc.kill(); } catch { /* gone */ } }
    throw new Error('phpMyAdmin nuk u nis.' + (why ? ' ' + why : ''));
  }
  addHistory(inst, { title: 'phpMyAdmin u hap', ok: true, detail: 'http://127.0.0.1:' + port });
  return port;
}
// PHP keeps the signon session (with the database password, as the .env does) as a file in phpmyadmin-data\sessions while phpMyAdmin is open:
// the files are deleted when it closes and before it starts.
function pmaClearSessions(inst) {
  const dir = path.join(pmaDirs(inst).data, 'sessions');
  try { for (const f of fs.readdirSync(dir)) { try { fs.rmSync(path.join(dir, f), { force: true }); } catch { /* in use: next time */ } } } catch { /* no folder */ }
}
function pmaStop(inst, why = 'manual') {
  const proc = pmaRun.proc;
  if (!proc) return false;
  Object.assign(pmaRun, { proc: null, instId: '', port: 0 });
  try { proc.kill(); } catch { /* already gone */ }
  if (inst && inst.root) {
    const d = pmaDirs(inst);
    for (const f of ['server.json', 'signon-token.json']) { try { fs.rmSync(path.join(d.data, f), { force: true }); } catch { /* gone */ } }
    pmaClearSessions(inst);
    if (why !== 'exit') addHistory(inst, { title: 'phpMyAdmin u mbyll', ok: true, detail: { idle: '30 minuta pa përdorim.', manual: 'U mbyll nga dashboard-i.', other: 'U hap për një instalim tjetër.', install: 'Po instalohet përsëri.' }[why] || '' });
  }
  return true;
}
// Open: installs on the first use (a job; the page asks again when it ends), otherwise starts it when needed and gives a one-time address.
async function pmaOpen(inst, lang) {
  needLocal(inst);
  // The install that runs by itself (pmaEnsure) is waited for: the click then opens phpMyAdmin instead of starting a second install.
  const bg = pmaBg.get(inst.id);
  if (bg) {
    const done = await Promise.race([bg.then(() => true), new Promise((r) => setTimeout(() => r(false), 5 * 60000))]);
    if (!done) throw new Error('phpMyAdmin po instalohet ende. Provo përsëri pas pak.');
  }
  if (!pmaInfo(inst).installed) {
    startJob(inst, 'Instalimi i phpMyAdmin', (add) => pmaInstall(inst, add));
    return { installing: true };
  }
  // Installed, but does PHP start? (skipped while it already runs). A missing Visual C++ runtime is installed on the spot; anything else that
  // keeps php.exe from starting is repaired by installing again (the same job as the first install).
  if (!(pmaRun.proc && pmaRun.instId === inst.id)) {
    const hc = await pmaVerify(inst, { force: (pmaHealth.get(inst.id) || {}).state !== 'ok' });
    if (hc.state !== 'ok') {
      if (hc.vc) throw new Error(hc.error);
      logError('phpMyAdmin', new Error(hc.error));
      startJob(inst, 'Instalimi i phpMyAdmin', (add) => { add(hc.error); add('PHP nuk niset: po instalohet përsëri.'); return pmaInstall(inst, add); });
      return { installing: true };
    }
  }
  const port = await pmaStart(inst).catch((e) => { pmaHealth.delete(inst.id); throw e; }); // a start that fails: PHP is looked at again before the next try
  const token = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(path.join(pmaDirs(inst).data, 'signon-token.json'), JSON.stringify({ hash: crypto.createHash('sha256').update(token).digest('hex'), exp: Math.floor((Date.now() + PMA_TOKEN_MS) / 1000), lang: ['sq', 'en', 'sr'].includes(lang) ? lang : 'sq' }));
  pmaRun.last = Date.now();
  return { url: 'http://127.0.0.1:' + port + '/hrs-signon.php?t=' + token, port, version: pmaInfo(inst).version };
}
// Installed and ready before the first click (owner, 2026-11-12: "pse herën e parë më shfaq po instalohet, beje që të jetë e instaluar e gati"):
// 30 s after the dashboard starts, and every 30 minutes while it is still missing (no internet yet), PHP + phpMyAdmin are installed quietly for
// every installation on this PC. Not a job: it blocks nothing and shows no progress; the result is one history line, a failure one line in
// Gabimet (the same message is not logged again). It only writes inside <install folder>\tools. HR_PMA_AUTO=0 turns it off (tests).
const pmaBg = new Map();     // instance id -> the promise of the install that runs by itself (it never rejects)
const pmaBgFail = new Map(); // instance id -> the last failure message
const pmaRepairAt = new Map(); // instance id -> when a broken install was last installed again by itself (at most once in 6 hours)
function pmaEnsure(inst) {
  if (!inst.root || !inst.data || pmaBg.has(inst.id)) return;
  const job = jobs.get(inst.id);
  if (job && job.state === 'running') return; // e.g. the install started by the button, or a program update: next round
  const installed = pmaInfo(inst).installed;
  let repair = false;
  if (installed) {
    // 2.3.0: an installed phpMyAdmin is looked at too. PHP that does not start is repaired: the Visual C++ runtime inside pmaVerify, anything
    // else (a damaged php.exe, a missing module) by installing again. Not while it is open and in use.
    if (pmaRun.proc && pmaRun.instId === inst.id) return;
    const hc = pmaHealth.get(inst.id);
    if (!hc || !hc.state || (hc.state === 'bad' && Date.now() - hc.at >= 600000)) { pmaVerify(inst, { force: true }).then((n) => { if (n.state === 'bad') pmaEnsure(inst); }); return; }
    if (hc.state === 'ok' || hc.vc || Date.now() - (pmaRepairAt.get(inst.id) || 0) < 6 * 3600000) return;
    repair = true; pmaRepairAt.set(inst.id, Date.now()); pmaRepairing.add(inst.id);
  }
  const p = pmaInstall(inst, () => {})
    .then(() => { pmaBgFail.delete(inst.id); const i = pmaInfo(inst); addHistory(inst, { title: repair ? 'phpMyAdmin u riparua' : 'phpMyAdmin u instalua', ok: true, detail: 'phpMyAdmin ' + i.version + ' · PHP ' + i.php + (repair ? '. PHP nuk nisej: u instalua përsëri vetë.' : '. U instalua vetë, që të jetë gati.') }); })
    .catch((e) => { if (pmaBgFail.get(inst.id) !== e.message) logError('phpMyAdmin', e); pmaBgFail.set(inst.id, e.message); if (pmaInfo(inst).installed) pmaHealth.set(inst.id, { state: 'bad', php: '', error: String(e.message).slice(0, 300), vc: !!e.vc, at: Date.now() }); })
    .finally(() => { pmaBg.delete(inst.id); pmaRepairing.delete(inst.id); });
  pmaBg.set(inst.id, p);
}
// What the status shows. The first look at PHP is started here when nothing is known yet (php -v, read only: no install, no repair with
// HR_PMA_AUTO=0); the status itself never waits for it.
function pmaStatus(inst) {
  const info = pmaInfo(inst);
  if (info.installed && info.health && info.health.state === 'unknown') { pmaVerify(inst, { fix: process.env.HR_PMA_AUTO !== '0' }).catch(() => {}); info.health = { state: 'checking' }; }
  return info;
}
if (process.env.HR_PMA_AUTO !== '0') {
  const all = () => { try { for (const inst of instances()) pmaEnsure(inst); } catch (e) { logError('phpMyAdmin', e); } };
  setTimeout(all, 30000).unref();
  setInterval(all, 30 * 60000).unref();
}
// 30 minutes without a request: it is closed (opened again with one click).
setInterval(() => { if (pmaRun.proc && Date.now() - pmaRun.last > PMA_IDLE_MS) pmaStop(find(pmaRun.instId), 'idle'); }, 60000).unref();
// It ends with the dashboard (a restart, an update, Ctrl+C, the end of its task). After a hard kill of the dashboard the next start ends the
// php.exe that was left behind (only when that process is really the php.exe of this tools folder).
process.on('exit', () => { if (pmaRun.proc) { const owner = find(pmaRun.instId); try { pmaRun.proc.kill(); } catch { /* gone */ } if (owner) pmaClearSessions(owner); } });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK']) process.on(sig, () => process.exit(0));
setTimeout(() => {
  for (const inst of instances()) {
    if (!inst.root) continue;
    const f = path.join(pmaDirs(inst).data, 'server.json'), j = readJsonFile(f);
    if (!pmaRun.proc) pmaClearSessions(inst);
    if (!j || !Number(j.pid)) continue;
    run('powershell.exe', ['-NoProfile', '-Command', `(Get-CimInstance Win32_Process -Filter "ProcessId=${Number(j.pid)}").ExecutablePath`])
      .then((exe) => { if (exe && path.resolve(exe.trim()).toLowerCase() === path.resolve(String(j.exe || '')).toLowerCase()) process.kill(Number(j.pid)); })
      .catch(() => {}).finally(() => { if (!pmaRun.proc) { try { fs.rmSync(f, { force: true }); } catch { /* gone */ } } });
  }
}, 3000).unref();

// The dashboard updates itself from its own PUBLIC GitHub repo (owner, 2026-10-22): one repo for every installation, no token needed. The files
// of its main branch are compared with the local ones by their git blob hash. A new version is downloaded and applied by itself (every 10
// minutes, and from the "Përditëso dashboard-in" button); the old files are kept in manager/.previous/, server.mjs is written last (its change
// makes the dashboard start itself again) and a guard process puts the old files back when the new dashboard does not answer within 25 s.
// Only an installed dashboard updates; only files that already exist here are replaced.
const DASH_REPO = process.env.DASHBOARD_REPO || 'rogest-network/HRSystem-Dashboard';
const gitBlobSha = (buf) => crypto.createHash('sha1').update(Buffer.concat([Buffer.from('blob ' + buf.length + '\0'), buf])).digest('hex');
async function ghJson(url) {
  const res = await fetch(url, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'hrsystem-dashboard' }, signal: AbortSignal.timeout(20000), cache: 'no-store' });
  if (!res.ok) throw new Error('GitHub ' + res.status);
  return res.json();
}
// The newest commit of the dashboard repo, read the way `git ls-remote` does (a few hundred bytes over git's own HTTP door, not the
// GitHub API): it is not one of the 60 API requests an hour a PC without a token gets, so it can be asked every minute (owner,
// 2026-10-30: "10 minuta shumë kohë"). null when it cannot be read.
async function dashboardHead() {
  const res = await fetch(`https://github.com/${DASH_REPO}.git/info/refs?service=git-upload-pack`, { headers: { 'User-Agent': 'git/2.45 hrsystem-dashboard' }, signal: AbortSignal.timeout(15000), cache: 'no-store' });
  if (!res.ok) return null;
  const m = (await res.text()).match(/([0-9a-f]{40}) refs\/heads\/main\b/);
  return m ? m[1] : null;
}
const dashSafe = (rel) => { const full = path.resolve(HERE, rel); return full.startsWith(HERE + path.sep) && !rel.startsWith('.previous') ? full : null; };
// The repo holds only the dashboard (owner, 2026-10-22): the installer scripts (setup, update, uninstall, SQL import) live in the Setup folder / zip and are
// never in this repo, so the dashboard never replaces them. (Until then the repo also carried root/<script>.ps1 mirrors of three of them.)
const localPathOf = (rel) => dashSafe(rel);
async function dashboardDiff() {
  const tree = await ghJson(`https://api.github.com/repos/${DASH_REPO}/git/trees/main?recursive=1`);
  const changed = [];
  for (const e of tree.tree || []) {
    if (e.type !== 'blob' || !localPathOf(e.path) || /^(instances|dashboard)[.](json|key)$/.test(e.path)) continue;
    let local = null;
    try { local = fs.readFileSync(localPathOf(e.path)); } catch { continue; } // only files that exist here are updated
    if (gitBlobSha(local) !== e.sha) changed.push({ rel: e.path, sha: e.sha });
  }
  return changed;
}
let dashCache = null;
async function dashboardState(force) {
  if (!INSTALLED_EARLY()) return null;
  if (!force && dashCache && Date.now() - dashCache.at < (dashCache.error ? 60000 : 300000)) return dashCache.value;
  let value = null, error = false;
  try { value = { files: (await dashboardDiff()).length, auto: true, since: (() => { try { return fs.statSync(path.join(HERE, 'server.mjs')).mtime.toISOString(); } catch { return ''; } })() }; } catch (e) { value = { error: e.message, auto: true }; error = true; }
  dashCache = { at: Date.now(), value, error };
  return value;
}
let dashUpdating = false;
async function updateDashboard() {
  const own = ownInstance();
  if (own) await needLicence(own); // no valid licence: no update of the dashboard either (3.5.0)
  if (!INSTALLED_EARLY()) throw new Error('Ky dashboard nuk është i instaluar (po punon nga folderi i zhvillimit): përditësohet vetëm ai i instaluar.');
  if (dashUpdating) throw new Error('Përditësimi po vazhdon, prit pak.');
  dashUpdating = true;
  try {
    const changed = await dashboardDiff();
    if (!changed.length) { dashCache = null; return { ok: true, files: 0 }; }
    const files = [];
    for (const c of changed) {
      const blob = await ghJson(`https://api.github.com/repos/${DASH_REPO}/git/blobs/${c.sha}`);
      const buf = Buffer.from(blob.content || '', 'base64');
      if (gitBlobSha(buf) !== c.sha) throw new Error('Skedari ' + c.rel + ' nuk u shkarkua i plotë.');
      files.push({ rel: c.rel, buf });
    }
    files.sort((a, b) => (a.rel === 'server.mjs') - (b.rel === 'server.mjs'));
    const server = files.find((f) => f.rel === 'server.mjs');
    if (server) {
      const probe = path.join(HERE, 'server.check.mjs');
      fs.writeFileSync(probe, server.buf);
      try { await run(process.execPath, ['--check', probe]); } catch (e) { throw new Error('Kodi i ri i dashboard-it nuk është i vlefshëm, nuk u ndryshua asgjë: ' + e.message); } finally { fs.rmSync(probe, { force: true }); }
    }
    const prev = path.join(HERE, '.previous');
    fs.rmSync(prev, { recursive: true, force: true });
    for (const f of files) {
      const full = localPathOf(f.rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      if (fs.existsSync(full)) { const keep = path.join(prev, f.rel); fs.mkdirSync(path.dirname(keep), { recursive: true }); fs.copyFileSync(full, keep); }
    }
    if (server) fs.writeFileSync(path.join(HERE, '.updating'), String(Date.now())); // read by the restart: starts the guard
    for (const f of files) fs.writeFileSync(localPathOf(f.rel), f.buf);
    dashCache = null;
    return { ok: true, files: files.length, server: !!server };
  } finally { dashUpdating = false; }
}
// After a self-update the old process starts this guard before it ends: if the new dashboard does not answer within 25 s, the old files are
// put back and started again (a new version that parses but breaks at start must never leave the PC without a dashboard).
const GUARD = `
const fs = require('fs'), path = require('path'), http = require('http'), cp = require('child_process');
const dir = process.argv[1];
const flag = path.join(dir, '.updating');
setTimeout(() => {
  let url = '';
  try { url = fs.readFileSync(path.join(dir, '..', 'dashboard-url.txt'), 'utf8').trim(); } catch { url = ''; }
  const restore = () => {
    const prev = path.join(dir, '.previous');
    const walk = (d, rel) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const r = path.join(rel, e.name); if (e.isDirectory()) walk(path.join(d, e.name), r); else fs.copyFileSync(path.join(d, e.name), r.startsWith('root' + path.sep) ? path.join(dir, '..', r.slice(5)) : path.join(dir, r)); } };
    try { walk(prev, ''); } catch {}
    try { fs.rmSync(flag, { force: true }); } catch {}
    try { cp.spawn(process.execPath, [path.join(dir, 'server.mjs')], { cwd: dir, detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch {}
  };
  if (!url) { try { fs.rmSync(flag, { force: true }); } catch {} return; }
  http.get(url, (r) => { r.resume(); try { fs.rmSync(flag, { force: true }); } catch {} }).on('error', restore).setTimeout(5000, function () { this.destroy(); });
}, 25000);
`;
function startGuard() {
  try { if (fs.existsSync(path.join(HERE, '.updating'))) spawn(process.execPath, ['-e', GUARD, HERE], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch { /* no guard */ }
}
// Automatic: first check 2 minutes after the start, then every 10 minutes.
// Every minute the newest commit is asked (dashboardHead, free); the full comparison with the GitHub API runs only when it changed since the
// last good check, or every 10 minutes when the commit cannot be read (the old rhythm).
let dashCheckedHead = null, dashFullAt = 0;
async function autoUpdateDashboard() {
  if (anyBusy()) return; // an update, import, SQL run or backup is running: a new server.mjs would restart the dashboard under it; next minute
  try {
    const head = await dashboardHead().catch(() => null);
    // Nothing new since the last good check; a failed check is tried again after 5 minutes, without a readable commit every 10.
    if (head && head === dashCheckedHead) return;
    if (Date.now() - dashFullAt < (head && dashCheckedHead !== 'failed' ? 0 : head ? 300000 : 600000)) return;
    dashFullAt = Date.now();
    const s = await dashboardState(true);
    if (!s) { dashCheckedHead = 'failed'; return; }
    if (!s.files) { dashCheckedHead = head; return; }
    const own = ownInstance();
    if (own && !(await licenceAllows(own))) { dashCheckedHead = 'failed'; return; } // no valid licence: looked at again every 5 minutes
    {
      const r = await updateDashboard();
      dashCheckedHead = head; // installed: this commit is done (a failed install throws and is tried again)
      if (r && r.files) for (const inst of instances()) if (inst.local) {
        // A new server.mjs restarts the dashboard, and the new process announces its version with the notes (announceDashboardVersion): no second message here.
        if (!r.server) { notify(inst, 'Dashboard-i u përditësua', 'U instaluan ' + r.files + ' skedarë të rinj të dashboard-it.', 'ok'); addHistory(inst, { title: 'Dashboard-i u përditësua', ok: true, detail: r.files + ' skedarë' }); }
      }
    }
  } catch { dashCheckedHead = 'failed'; /* tried again after 5 minutes */ }
}
function INSTALLED_EARLY() { return fs.existsSync(path.join(path.dirname(HERE), 'current.txt')); }
// Every minute (it was 10): one small read of the newest commit; the API is used only when it changed (see autoUpdateDashboard).
if (INSTALLED_EARLY()) { setTimeout(autoUpdateDashboard, 60000).unref(); setInterval(autoUpdateDashboard, 60000).unref(); }
// After a self-update the NEW process tells (once per installation) which version of the dashboard it is and what is new since the one this PC had before.
// An installation that never recorded a version counts as 1.0.0 (a brand-new one with no history stays silent).
function announceDashboardVersion() {
  for (const inst of instances()) {
    if (!inst.local) continue;
    const cur = readSettings(inst);
    if (cur.dashSeen === DASH_VERSION) continue;
    const fresh = cur.dashSeen === undefined && !(cur.history && cur.history.length);
    const from = cur.dashSeen || '1.0.0';
    if (!fresh) {
      const news = DASH_NOTES.filter((n) => cmp(n.version, from) > 0).slice(0, 5);
      notify(inst, 'Dashboard-i u përditësua në v' + DASH_VERSION, (news.length ? 'Çfarë ka të re:' + NOTE_NL + notesText(dashNotesAsReleaseNotes(news)) : 'Versioni ' + DASH_VERSION), 'ok');
      addHistory(inst, { title: 'Dashboard-i u përditësua', ok: true, detail: 'v' + from + ' → v' + DASH_VERSION });
    }
    const latestSettings = readSettings(inst); latestSettings.dashSeen = DASH_VERSION; settingsWrite(inst, latestSettings);
  }
}
if (INSTALLED_EARLY()) setTimeout(() => { try { announceDashboardVersion(); } catch { /* next start */ } }, 20000).unref();

function access_domain_or_local(access, inst) { return access.domain || inst.url || access.local; }

function uninstallerOf(inst) {
  return ['Uninstall.bat', 'uninstall.bat'].map((f) => path.join(inst.root, f)).find((f) => fs.existsSync(f)) || null;
}

// GitHub is asked at most every 5 minutes (every minute after an error): the page refreshes every 30 s, which would go over the 60 requests an hour of an unauthenticated client.
const latestCache = new Map();
async function latestCached(inst) {
  const c = latestCache.get(inst.id);
  if (c && Date.now() - c.at < (c.value && c.value.error ? 60000 : 300000)) return c.value;
  const value = await latest(inst).catch((e) => ({ error: e.message }));
  latestCache.set(inst.id, { at: Date.now(), value });
  return value;
}

function updateKind(i, l) {
  if (i && !i.error && l && !l.error) {
    if (cmp(l.version, i.version) > 0) return 'version';
    // Same number (1.0.0 is re-released while it is stabilised): the build marker tells. An installation without a marker (installed by hand)
    // cannot tell, so it is offered the update once; the updater writes the marker.
    // An installation on an old number (2.3.5 counted as 2.0.9) already has that code: its Release now carries another build of the
    // same version, so a "new build" there would only reinstall it (and fail every night). Only a higher version moves it on.
    if (i.raw && i.raw !== i.version) return null;
    if (cmp(l.version, i.version) === 0 && l.build && (!i.build || l.build !== i.build)) return 'build';
  }
  return null;
}

// ONE automatic night job (owner, 2026-10-22: a backup at 02:00 and an update at 03:00 would save the database twice). Once a day, at the chosen hour
// (default 02:00): when GitHub has a newer version or build of the program and "updateToo" is on, the update runs, and since the updater always begins
// with a database backup, that is the day's backup (nothing is saved twice); otherwise the dashboard makes the backup itself. Only the newest `keep`
// backups of the folder are kept (since 1.7.5 manual ones and the updater's count too). The result of the last run is shown in Veprime.
function autoBackupOf(inst) {
  const s = readSettings(inst);
  return { on: s.autoBackup !== false, hour: Number.isInteger(s.autoBackupHour) ? s.autoBackupHour : 2, keep: Number.isInteger(s.autoBackupKeep) ? s.autoBackupKeep : 14, updateToo: s.autoUpdate !== false, last: s.autoBackupLast || null };
}
function setAutoBackup(inst, on, hour, keep, updateToo) {
  const cur = readSettings(inst);
  cur.autoBackup = Boolean(on);
  if (Number.isInteger(hour) && hour >= 0 && hour <= 23) cur.autoBackupHour = hour;
  if (Number.isInteger(keep) && keep >= 1 && keep <= 365) cur.autoBackupKeep = keep;
  if (updateToo !== undefined) cur.autoUpdate = Boolean(updateToo);
  try { fs.writeFileSync(settingsFile(inst), JSON.stringify(cur, null, 2)); } catch { /* read-only folder */ }
  return autoBackupOf(inst);
}
function saveAutoResult(inst, record, result, name) {
  const cur = readSettings(inst); cur.autoBackupLast = { ...record, result, name };
  try { fs.writeFileSync(settingsFile(inst), JSON.stringify(cur, null, 2)); } catch { /* read-only folder */ }
}
// Owner, 2026-10-25: "keep the last 7, all of them": after the night job ONLY the newest `keep` backups of the folder stay, whoever made them
// (the night job, the updater or a button). `names` is no longer needed to tell them apart; the argument stays so the callers do not change.
function rememberAndPrune(inst, names, keep) {
  const mine = readSettings(inst); mine.autoBackupFiles = [...new Set([...(mine.autoBackupFiles || []), ...names])].slice(-400);
  try { fs.writeFileSync(settingsFile(inst), JSON.stringify(mine, null, 2)); } catch { /* read-only folder */ }
  for (const old of listBackups(inst).slice(keep)) { try { fs.unlinkSync(path.join(backupDir(inst), old.name)); } catch { /* in use */ } }
}
async function autoBackupTick() {
  const now = new Date();
  const today = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0');
  for (const inst of instances()) {
    if (!inst.root || !inst.data) continue;
    const auto = autoBackupOf(inst);
    // two independent switches (backup, update of the program), one shared hour: either, both or none
    // Once a day PER HOUR: when the owner moves the hour (e.g. 01:00 -> 19:00) the job runs again at the new hour even if it already ran today at the old one
    // (owner, 2026-10-23: he moved it to 19:00 to get an update and nothing happened because today's run had been done). An old record without an hour counts as the same hour.
    const doneToday = auto.last && auto.last.date === today && (auto.last.hour === undefined || auto.last.hour === auto.hour);
    // 2.0.2 (owner 2026-10-30: "puna automatike dështoi sepse u krye në orë të njëjtë sot"): a run already done this hour today is not a
    // failure, so nothing is written to the history any more (it was written again, in red, after every restart of the dashboard in that hour,
    // e.g. after its own self-update). The result of the day's run stays in Veprime > Automatik.
    if ((!auto.on && !auto.updateToo) || now.getHours() !== auto.hour || doneToday) continue;
    const running = jobs.get(inst.id);
    if ((running && running.state === 'running') || backupBusy.has(inst.id)) continue; // busy: tried again the next minute
    const record = { date: today, hour: auto.hour, at: new Date().toISOString() };
    const kind = auto.updateToo ? updateKindPinned(inst, installed(inst), await latestCached(inst).catch(() => null)) : null;
    // without a valid licence nothing is updated; once the licence has stopped, the backup of the night is not made either (below)
    if (kind && (await licenceAllows(inst))) {
      // the update makes the backup (its first step): one backup, then the new version
      saveAutoResult(inst, record, 'update_started');
      try {
        const job = runUpdate(inst, 'auto');
        job.lines.push('Perditesim automatik (nata): backup i databazes (nje here), pastaj versioni i ri.');
        const started = job.started;
        const done = setInterval(() => {
          if (job.state === 'running') return;
          clearInterval(done);
          saveAutoResult(inst, record, job.state === 'ok' ? 'update_ok' : 'update_error');
          try { rememberAndPrune(inst, listBackups(inst).filter((x) => Date.parse(x.time) >= started - 2000).map((x) => x.name), auto.keep); } catch { /* next time */ }
        }, 5000);
      } catch { saveAutoResult(inst, record, 'skipped: një veprim tjetër po ekzekutohej'); }
      continue;
    }
    if (!auto.on) { saveAutoResult(inst, record, 'nothing'); continue; } // backup is off and there is no update
    if (await licenceStopped(inst)) { saveAutoResult(inst, record, 'licence'); continue; }
    saveAutoResult(inst, record, 'started');
    try {
      const made = await backupAlone(inst);
      saveAutoResult(inst, record, 'ok', made.name);
      rememberAndPrune(inst, [made.name], auto.keep);
    } catch (e) { saveAutoResult(inst, record, 'error: ' + String(e.message).slice(0, 120)); }
  }
}
setInterval(() => { autoBackupTick().catch(() => {}); }, Number(process.env.HR_NIGHT_TICK_MS) || 60000).unref(); // override only for tests

// ======================= Professional extras (owner, 2026-10-22) =======================
// History of actions, notifications to the phone, an off-PC copy of every backup, backup check, disk space, resources, optional password, diagnostics.
const settingsWrite = (inst, cur) => { try { fs.writeFileSync(settingsFile(inst), JSON.stringify(cur, null, 2)); } catch { /* read-only folder */ } };

// ---- history (the last 200 actions, kept in dashboard-settings.json)
function addHistory(inst, entry) {
  const cur = readSettings(inst), h = Array.isArray(cur.history) ? cur.history : [];
  h.push({ at: Date.now(), ...entry });
  cur.history = h.slice(-200);
  settingsWrite(inst, cur);
}
// The release notes as a short text for a phone message: "Versioni X:" and its "- " lines as bullets, cut at 600 characters.
const NOTE_NL = String.fromCharCode(10);
// The dashboard's own version and what each version brought (newest first, plain Albanian). Raise DASH_VERSION and add an entry with EVERY published change:
// after a self-update the phone gets the notes of the versions that are new on this PC (announceDashboardVersion). (The page "Çfarë ka të re" was removed in 1.8.2.)
const DASH_VERSION = '3.10.2';
const DASH_NOTES = [
  { version: '3.10.2', date: '2027-01-01', notes: [
    'Faqja Licenca është në dy pjesë: lart licenca me kodin QR dhe të gjitha të dhënat, poshtë aplikacioni mobil.',
  ] },
  { version: '3.10.1', date: '2027-01-01', notes: [
    'Adresa publike për kodin QR të aplikacionit mobil gjendet vetë.',
  ] },
  { version: '3.10.0', date: '2027-01-01', notes: [
    'Aplikacioni mobil është te faqja Licenca: qasja, kodi QR, kodi i kompanisë dhe printimi.',
  ] },
  { version: '3.9.0', date: '2026-12-31', notes: [
    'Kur licenca ndalet, ndalet edhe backup-i automatik. Backup-et e bëra mbeten dhe me dorë bëhet si më parë.',
  ] },
  { version: '3.8.0', date: '2026-12-31', notes: [
    'Licenca shfaqet si certifikatë, me kod QR për verifikim dhe me printim A4.',
  ] },
  { version: '3.7.2', date: '2026-12-30', notes: [
    'Cilësimet hapen vetëm nga ingranazhi lart, nuk janë më në menu.',
  ] },
  { version: '3.7.1', date: '2026-12-30', notes: [
    'Logoja e re e HRSystem.',
  ] },
  { version: '3.7.0', date: '2026-12-30', notes: [
    'Regjistrat janë gjithmonë të hapura në menu dhe secila është faqe më vete.',
    'Kërkimi është lart, në mes.',
    'Faqja e licencës është më e qartë.',
    'Lëvizje më të buta në krejt dashboard-in.',
  ] },
  { version: '3.6.0', date: '2026-12-30', notes: [
    'Raportet e gabimeve nisen menjëherë, brenda pak sekondash.',
    'Licenca kontrollohet çdo 15 minuta (me programin 2.4.1).',
  ] },
  { version: '3.5.0', date: '2026-12-30', notes: [
    'Licenca: çelësi vendoset këtu dhe vlen edhe për programin. Shihen lloji, data e skadimit dhe kontrolli i fundit.',
    'Përditësimet vijnë vetëm me licencë të vlefshme.',
  ] },
  { version: '3.4.0', date: '2026-12-30', notes: [
    'Raportet e gabimeve i dërgon vetë dashboard-i te Rogest Network, me emrin e kompanisë dhe të pikës. Nuk duhet asnjë çelës.',
  ] },
  { version: '3.3.0', date: '2026-12-30', notes: [
    'Gabimet e raportuara i merr Rogest Network. Këtu shihen data, faqja dhe statusi: I ri, Në punë ose I rregulluar.',
  ] },
  { version: '3.2.0', date: '2026-12-30', notes: [
    'Faqja përdor krejt gjerësinë e ekranit.',
    'Një pamje e vetme, më e thjeshtë: pamjet Glass, Premium dhe Klasike u hoqën. Te Cilësimet mbeten Sistemi, Drita dhe Errët.',
    'Tema e errët është e zezë krejt, pa nuancë të kaltër.',
    'Regjistrat hapen si listë në menu: Log-u, Gabimet, Gabimet e raportuara, Roadmap.',
  ] },
  { version: '3.1.1', date: '2026-12-29', notes: [
    'Versioni 2.3.0 i programit njihet si version i ri; përditësimi dhe backup-i i natës vazhdojnë rregullisht.',
  ] },
  { version: '3.1.0', date: '2026-12-26', notes: [
    'Pamje e re e dashboard-it: korniza blu e errët, faqja e çelët me karta të bardha, menyja me kërkim dhe një faqe Kryesore me gjithçka në një shikim.',
    'Regjistrat janë një faqe me skeda (Log-u, Gabimet, Gabimet e raportuara, Roadmap); Historiku ka filtra.',
    'Pamjet Glass, Premium dhe Klasike mbeten te Cilësimet.',
  ] },
  { version: '3.0.4', date: '2026-12-22', notes: [
    'Versioni i ri 2.1.1 nuk ngatërrohet më me 2.1.1-shin e vjetër: përditësimi i tij (edhe B2) instalohet normalisht.',
  ] },
  { version: '3.0.3', date: '2026-12-21', notes: [
    'Emri i instalimit (menuja, njoftimet në telefon) merret nga vetë programi: emri i firmës, ose emri i programit kur firma nuk është vendosur.',
  ] },
  { version: '3.0.2', date: '2026-12-21', notes: [
    'Programi vjen tani nga një repo e vetme, HRSystem: një instalim që ndiqte një repo të vjetër kalon vetë te ajo, me emrin e kompanisë së vet.',
    'Versionet e vjetra 2.1.1 deri 2.3.5 numërohen tani si 2.0.3 deri 2.0.9, që versioni i ri 2.1.0 të instalohet normalisht.',
    'Një backup dhe një veprim tjetër (përditësim, import, SQL) nuk nisen më njëkohësisht; një backup i papërfunduar nuk shfaqet si backup.',
    'Kontrolli i shpeshtë i aplikacionit nuk e ngarkon më databazën.',
  ] },
  { version: '3.0.1', date: '2026-12-21', notes: [
    'Ndalja dhe përditësimi i aplikacionit nuk e mbyllin më edhe Dashboard-in (kur Node.js ishte brenda folderit të instalimit).',
  ] },
  { version: '3.0.0', date: '2026-12-21', notes: [
    'Kopje jashtë PC-së: mënyrë e re "RN Admin". Çdo backup dërgohet i kompresuar te paneli i Rogest Network çdo natë pas backup-it dhe ruhet atje i enkriptuar.',
    'Nëse interneti mungon, backup-et e padërguara dërgohen vetë sapo kthehet interneti.',
    'Mënyra me folder mbetet si më parë.',
    'Menuja në grupe: Pasqyra, Menaxhimi, Regjistrat dhe Ndihmë.',
    'Menuja e mbyllur u rregullua: një shirit i ngushtë me ikona, emri del kur kalon mbi ikonë; hapet dhe mbyllet nga rreshti i fundit i menusë.',
    'Log-u, Gabimet, Gabimet e raportuara dhe Historiku janë secila faqe më vete te menuja, me numrat e kuq te vetë faqja.',
    'Vendndodhja u rregullua: një rresht për çdo folder, me rrugën e plotë, gjendjen dhe butonat Kopjo dhe Hap.',
    'Rezultati i një veprimi (përditësim, tunel) del si kartë e vogël poshtë djathtas, jo më si shirit sipër faqes; mbetet te këmbana.',
    'Pamje më e rregullt në çdo faqe: titujt, kartat dhe butonat të rreshtuar njësoj.',
    'Pamje e re, më e pastër dhe moderne: Veprime si lista në grupe, butona më të qetë, zona e rrezikut veçmas; katër shifrat te Kryesore si pllaka të vogla në një rresht.',
    'Më pak tekst: vetëm titujt, vlerat dhe butonat.',
    'Node.js dhe cloudflared përditësohen vetë deri në fund: versioni i ri shkarkohet dhe instalohet automatikisht në orën e caktuar (mund ta fikësh te Programet e sistemit).',
  ] },
  { version: '2.8.1', date: '2026-12-20', notes: [
    'Programi i zgjedhur gjatë instalimit mbetet i mbyllur: përditësimet merren gjithmonë nga i njëjti program, edhe kur tokeni GitHub arrin disa programe.',
    'Repo i programit shfaqet vetëm me emër, pa lidhje për në GitHub.',
  ] },
  { version: '2.8.0', date: '2026-12-19', notes: [
    'Ngjyrat e paracaktuara janë ato të programit: blu e errët dhe e bardhë (pa portokalli), në temë të çelët dhe të errët; logo me të njëjtat ngjyra.',
    'Shiriti i hapjes mbushet vërtet, hap pas hapi deri në 100%, në vend të një pjese që lëviz.',
  ] },
  { version: '2.7.1', date: '2026-12-09', notes: [
    'Emri i kompanisë në menu dhe në kokë merret gjithmonë nga databaza (pa raste të veçanta); kur mungon, shfaqet "HRSystem".',
  ] },
  { version: '2.7.0', date: '2026-12-05', notes: [
    'Logo e re e HRSystem në menu, në ekranin e hapjes, në skedën e shfletuesit dhe në hyrje, me ngjyrat e markës: blu e errët dhe portokalli si theks i vetëm, në temë të çelët dhe të errët.',
    'Menu më e thjeshtë: Log-u, Gabimet, Gabimet e raportuara dhe Historiku janë bashkë te faqja "Regjistrat", me katër skeda; numrat e kuq janë te skedat.',
    'Te Kryesore mbetet "Hap aplikacionin"; Hap /developer, Restart, Stop dhe Start janë te butoni "Kontrollo". Vlerat që ende llogariten nuk priten më, dhe në telefon katër kartat e para dalin dy për rresht.',
  ] },
  { version: '2.6.2', date: '2026-11-29', notes: [
    'Pa alarme të rreme gjatë ditës: kur aplikacioni është i zënë (shumë punëtorë njëkohësisht) dhe databaza përgjigjet ngadalë, kjo nuk quhet më rënie; njoftohet vetëm nëse zgjat më shumë se 2 minuta. Adresa kontrollohet pa e ngarkuar databazën, dhe mbrojtja kundër njoftimeve të përsëritura mbetet edhe kur dashboard-i rindizet.',
  ] },
  { version: '2.6.1', date: '2026-11-24', notes: [
    'Më pak njoftime të kota: adresa njoftohet si e rënë vetëm kur nuk hapet për 30 sekonda. Kur aplikacioni ose adresa bie e kthehet shpesh, vjen një njoftim "e paqëndrueshme" në vend të çdo ndërprerjeje, pastaj një njoftim kur bie për më shumë se 2 minuta dhe një kur stabilizohet.',
  ] },
  { version: '2.6.0', date: '2026-11-17', notes: [
    'Njoftimet kritike vijnë menjëherë: aplikacioni ose databaza që bie (kontrollohet çdo 10 sekonda, 3 herë për siguri) dhe adresa që nuk hapet nga interneti (çdo 20 sekonda). Një njoftim kritik që nuk dërgohet provohet përsëri.',
  ] },
  { version: '2.5.0', date: '2026-11-13', notes: [
    'Pastro cache-in e aplikacionit (Veprime › Aplikacioni): telefonat dhe shfletuesit e marrin aplikacionin të freskët herën tjetër që e hapin, pa dalë nga llogaria. Vlen nga versioni 1.0.19 i programit.',
  ] },
  { version: '2.4.0', date: '2026-11-13', notes: [
    'Pamja u kthye si te versioni 2.0.6 (me zgjedhjen e pamjes te Cilësimet), siç e kërkoi pronari.',
    'Mbetet nga 2.3.0: PHP për phpMyAdmin kontrollohet dhe riparohet vetë (Microsoft Visual C++ që mungon instalohet vetë), dhe dashboard-i hapet vetëm në këtë kompjuter.',
  ] },
  // The notes of 2.2.0 (online access) and 2.3.0 (new look) were taken out in 2.4.0: both were reverted, and a dashboard that jumps from an
  // older version to 2.4.0 must not tell the phone about features it does not have (history: ARCHITECTURE.md section 11).
  { version: '2.0.6', date: '2026-11-12', notes: [
    'phpMyAdmin instalohet vetë në sfond sapo niset dashboard-i: "Hap databazën" e hap menjëherë, pa pritur instalimin.',
  ] },
  { version: '2.0.5', date: '2026-11-12', notes: [
    'Hap databazën me phpMyAdmin (Veprime › Databaza): hyn drejt në databazën e programit pa shkruar fjalëkalim, vetëm nga ky kompjuter. Herën e parë instalohet vetë (PHP + phpMyAdmin).',
  ] },
  { version: '2.0.4', date: '2026-11-10', notes: [
    'Pastrim i brendshëm: dashboard-i njeh vetëm skedarin e sotëm të versionit (HRSystem-<versioni>.zip) dhe MySQL 8.4; emrat e vjetër u hoqën.',
  ] },
  { version: '2.0.3', date: '2026-11-09', notes: [
    'Pas çdo përditësimi të programit kontrollohet pamja (CSS-ja e ndërtuar): nëse del e prishur, kthehet vetë versioni i mëparshëm dhe përditësimet automatike ndalen deri në një version më të ri.',
  ] },
  { version: '2.0.2', date: '2026-10-30', notes: [
    'Pamje e re "Minimale" (e paracaktuar): e pastër dhe profesionale, me sipërfaqe të bardha, vija të holla dhe pa xham; Glass, Premium dhe Klasike mbeten te Cilësimet.',
    'Përditësimi i Node.js dhe cloudflared nuk përsëritet më: nëse instalimi nuk e ndryshon versionin, i njëjti version nuk provohet më automatikisht.',
  ] },
  { version: '2.0.1', date: '2026-10-30', notes: [
    'Dashboard-i e kontrollon versionin e vet të ri çdo minutë (ishte çdo 10 minuta), pa i harxhuar kërkesat e GitHub-it.',
    'Pamje e re "Glass" (e paracaktuar): panele si xham i ngrirë në blu të zbehtë dhe lejla, menu anësore prej xhami dhe shirit sipër me kërkim, temë, njoftime dhe llogari.',
    'Kryesore e re: "Mirë se vini", statusi, performanca, hapësira dhe rrjeti me grafikë, databaza, versioni, adresat, veprime të shpejta, gjendja e sistemit dhe veprimet e fundit.',
    'Në telefon menuja hapet si sirtar nga butoni lart majtas. Premium (2.0) dhe Klasike mbeten te Cilësimet → Pamja e dashboard-it.',
    'Xhami më i fortë mbi një sfond me ngjyra; pa profilin lart djathtas; "Krijuar nga Rogest Network" në kartelën anash; njoftimet, menutë dhe dritaret mbyllen me animacion të butë.',
  ] },
  { version: '2.0.0', date: '2026-10-30', notes: [
    'Dashboard 2.0: pamje e re "Premium", e pastër si në iPhone (te Cilësimet mund të kthehesh te "Klasike").',
    'Njoftimet që mbyll nuk dalin më pas rifreskimit; njoftimet e suksesit largohen vetë pas pak sekondash.',
  ] },
  { version: '1.9.1', date: '2026-10-30', notes: [
    'Data te Historiku dhe në tabela shfaqet sërish në një rresht, jo shifër për shifër.',
    'Më shumë ngjyra dhe lëvizje: gradientë te titujt, butonat dhe kartelat, ndriçim që lëviz ngadalë në sfond.',
  ] },
  { version: '1.9.0', date: '2026-10-30', notes: [
    'Pamje e re "glass": sfond i errët me drita të buta, kartela si xham, menu anësore prej xhami dhe ngjyrë kryesore e kaltër (edhe në temën e çelët).',
  ] },
  { version: '1.8.3', date: '2026-10-30', notes: [
    'Përditësimi i programit nuk dështon më për shkak të njoftimit "npm notice" (versioni i ri i npm-it).',
  ] },
  { version: '1.8.2', date: '2026-10-26', notes: [
    'Faqja "Çfarë ka të re" u hoq nga dashboard-i: menuja, kartela te Kryesore, butonat te njoftimet dhe udhëzuesi.',
  ] },
  { version: '1.8.1', date: '2026-10-26', notes: [
    'Udhëzuesi "Si ta përdorësh" u përditësua: Kryesore (veprime të shpejta, veprimet e fundit), Vendndodhja, Gabimet, Çfarë ka të re, zona e rrezikut dhe Eksporto SQL.',
    'Programet e sistemit shpjegohen me dy hapat: Shkarko, pastaj Instalo tani ose Cakto kohën; plus shkarkimi dhe instalimi automatik.',
    'Te njoftimet shtohen raportet e gabimeve, dhe te problemet e zakonshme: raportimi kërkon programin 1.0.7 ose më të ri.',
  ] },
  { version: '1.8.0', date: '2026-10-25', notes: [
    'Faqe e re "Gabimet e raportuara": raportet që punonjësit dërgojnë nga aplikacioni (Profili → Rreth Aplikacionit → Raporto një gabim) me emrin, rolin, pikën, telefonin dhe versionin.',
    'Katër skeda: Të raportuara, Në përpunim, Të zgjidhura dhe Roadmap; çdo raport kalon nga një skedë te tjetra me një buton.',
    'Njoftim në telefon kur vjen raport i ri (ndahet me çelës te Njoftimet) dhe numër i kuq te menuja.',
  ] },
  { version: '1.7.5', date: '2026-10-25', notes: [
    'Backup-et: pas punës së natës mbeten vetëm të fundit sa ke zgjedhur (p.sh. 7), pa dallim kush i ka bërë: nata, përditësimi ose butoni.',
  ] },
  { version: '1.7.4', date: '2026-10-24', notes: [
    'Llamba e kuqe nuk ndizet më për një përgjigje të vetme të ngadaltë: aplikacioni dhe adresat pyeten edhe një herë para se të shfaqen si të rënë.',
  ] },
  { version: '1.7.3', date: '2026-10-24', notes: [
    'Përditësimi i programit nuk dështon më për shkak të paralajmërimeve të npm-it të ri (pas përditësimit të Node.js).',
  ] },
  { version: '1.7.2', date: '2026-10-24', notes: [
    'Menuja tregon poshtë LIVE versionin e dashboard-it.',
  ] },
  { version: '1.7.1', date: '2026-10-24', notes: [
    'Node.js: pas instalimit aplikacioni ndizet vetë dhe dashboard-i rindizet vetë nëse mbyllet.',
  ] },
  { version: '1.7.0', date: '2026-10-24', notes: [
    'Programet e sistemit: shkarkimi dhe instalimi janë dy hapa; shkarkon tani dhe e instalon kur të duash.',
    'Mund ta caktosh kohën e instalimit (nga 02:00 si parazgjedhje, por e zgjedh ti), ose të instalosh menjëherë.',
    'Automatik: shkarkim i vetvetishëm i versioneve të reja (i ndezur) dhe instalim i vetvetishëm në orën që zgjedh ti (i fikur).',
    'Skedarët kontrollohen me SHA-256 para instalimit; Setup-i instalon Node.js të fundit të provuar me sistemin.',
  ] },
  { version: '1.6.0', date: '2026-10-24', notes: [
    'Veprime: karta e re "Programet e sistemit" tregon versionin e Node.js dhe të cloudflared (tunelit) dhe të rejat nga interneti.',
    'Mund t\'i përditësosh me një buton (pyet dy herë; hapat shihen te Log-u). Node.js ndryshon vetëm brenda të njëjtit version të madh dhe kontrollohet me SHA-256; cloudflared përditësohet me winget.',
    'Rreshtat e Log-ut përkthehen sipas gjuhës së zgjedhur.',
  ] },
  { version: '1.5.1', date: '2026-10-24', notes: [
    'Dashboard-i lexon përditësimet nga emri i ri i GitHub (rogest-network); emri i vjetër vazhdon të punojë.',
  ] },
  { version: '1.5.0', date: '2026-10-24', notes: [
    'Pamje e re profesionale: font Inter, menu e errët, ngjyra vjollcë, karta dhe butona të njëjtë në çdo faqe.',
    'Menuja anësore mbyllet me shigjetën lart (vetëm ikona); mbahet mend zgjedhja.',
    'Çfarë ka të re: vetëm versioni i fundit është i hapur, të vjetrit hapen me një klik.',
    'Kopje jashtë PC-së: karta e re e folderit me rrugën e plotë, gjendjen dhe veprimet Ndrysho, Shkëput, Rilidh, Hiq.',
    'Veprime: veprimet e përditshme janë ndarë nga rikthimi dhe zona e rrezikut.',
    'Log-u dhe Gabimet: rreshtat e gabimeve dhe kujdesit kanë ngjyrë dhe fjalë (GABIM, KUJDES).',
  ] },
  { version: '1.4.2', date: '2026-10-24', notes: [
    'Cilësimet janë tani një buton i gjerë lart, poshtë logos.',
    'Çinstalo HRSystem u zhvendos te fundi i faqes Veprime (Zona e rrezikut) dhe pyet dy herë.',
  ] },
  { version: '1.4.1', date: '2026-10-24', notes: [
    'Përditësimi tregon tani si u krye: automatikisht (nata) ose manualisht (me buton), te Historiku, Veprimet e fundit, Log-u dhe njoftimi në telefon.',
  ] },
  { version: '1.4.0', date: '2026-10-24', notes: [
    'Njoftimet: zgjedh çfarë të vijë në telefon (aplikacioni, adresat, backup-et, disku, përditësimet, raporti i ditës); teksti u shkurtua.',
    'Eksporto SQL: shkarkon një dump të databazës me një klikim (te Veprime › Databaza).',
    'Cilësimet: kartë e re "Kontakto Administratorin" me WhatsApp dhe email.',
    'Butonat pa "tani" (Backup, Kopjo, Ndrysho, Dërgo raportin) dhe tekste më të shkurtra te Veprime.',
  ] },
  { version: '1.3.3', date: '2026-10-23', notes: [
    'Kryesore: tekstet "e fundit", "në 24 orë" dhe "dashboard-i dhe programi" tani përkthehen edhe në anglisht e serbisht.',
  ] },
  { version: '1.3.2', date: '2026-10-23', notes: [
    'Kryesore: "Veprime të shpejta" janë tani më lart, para kartave.',
  ] },
  { version: '1.3.1', date: '2026-10-23', notes: [
    'Kryesore: adresat nuk dyfishohen më. Karta "Lidhja" ka adresat dhe veprimet (hiq domenin, ndrysho adresën ose tunelin), ndërsa poshtë shfaqen "Veprimet e fundit".',
  ] },
  { version: '1.3.0', date: '2026-10-23', notes: [
    'Logoja e re e HRSystem në vend të katrorit "HR": te menuja, ekrani i ngarkimit, faqja e hyrjes dhe ikona e faqes.',
    'Kryesore ka opsione të reja: veprime të shpejta (backup, përditëso, log-u, historiku, gabimet, kopjo adresën, çfarë ka të re).',
    'Kartat Databaza dhe Lidhja janë më të plota: emri, serveri, madhësia, backup i fundit; adresat, domeni dhe tuneli me gjendje.',
  ] },
  { version: '1.2.0', date: '2026-10-23', notes: [
    'Dizajn i ri: shkronja JetBrains Mono, kartat kanë ikona (CPU, databazë, lidhje, disk, version, backup) dhe faqja "Pasqyra" quhet "Kryesore".',
    'Kërkim me Ctrl + K: faqet, instalimet dhe veprimet e shpejta (hap aplikacionin, backup, përditëso, tema).',
    'Ngjyra të njëjta për statuset kudo: online / sukses, offline / gabim, paralajmërim, duke u lidhur, joaktiv, në pritje, mirëmbajtje.',
  ] },
  { version: '1.1.1', date: '2026-10-23', notes: ['Faqe e re në menu: "Çfarë ka të re" (dashboard-i dhe programi).'] },
  { version: '1.1.0', date: '2026-10-23', notes: [
    'Dashboard-i ka numër versioni dhe pas çdo përditësimi të vetes tregon çfarë ka të re, në faqe dhe në njoftimin në telefon.',
    'Shënimet e versionit të programit (çfarë ka të re) shfaqen te Pasqyra para përditësimit dhe në njoftimin "Ka version të ri".',
    'Njoftimi "Përditësimi u krye" i përsërit çfarë ka të re.',
    'Puna automatike e natës rinis kur ndërron orën (p.sh. nga 01:00 në 19:00), edhe nëse sot ka punuar tashmë; historiku tregon pse nuk u nis.',
  ] },
  { version: '1.0.0', date: '2026-10-21', notes: ['Versioni i parë me numër: pasqyra, backup-et, përditësimet, njoftimet.'] },
];
const dashNotesAsReleaseNotes = (list) => list.map((n) => ({ version: n.version, body: n.notes.map((l) => '- ' + l).join(NOTE_NL) }));
function notesText(notes) {
  const NL = NOTE_NL;
  const out = [];
  for (const n of notes || []) {
    const lines = String(n.body || '').split(NL).map((l) => l.trim()).filter(Boolean)
      .map((l) => l.replace(/^#+\s*/, '').replace(/^[-*]\s+/, '• ').replace(/[*`]/g, ''));
    out.push((notes.length > 1 ? 'Versioni ' + n.version + ':' + NL : '') + lines.join(NL));
  }
  const text = out.join(NL).trim();
  return text.length > 600 ? text.slice(0, 597).trimEnd() + '...' : text;
}
function jobDone(inst, job) {
  settle(inst); // an update / rollback / import may have restarted the app: let it boot before anything counts as down (v2.6.0)
  const last = job.lines[job.lines.length - 1] || '';
  const ok = job.state === 'ok';
  addHistory(inst, { title: job.title, ok, detail: last.slice(0, 160), by: job.by });
  if (!ok) { notify(inst, 'Veprimi dështoi', job.title + (last ? ': ' + last.slice(0, 140) : ''), 'error'); logError('Veprimi: ' + job.title, new Error(last || 'dështoi')); }
  else if (/^Përditësimi i (Node\.js|Cloudflare Tunnel)$/.test(job.title)) {
    notify(inst, job.title + ' u krye', (job.by === 'auto' ? 'U krye automatikisht në kohën e caktuar.' : 'U krye manualisht (nga dashboard-i).') + NOTE_NL + last, 'ok');
  } else if (job.title === 'Perditesim' || job.title === 'Rikthim i versionit') {
    // After an update the notes of that version are repeated (saved when the new version was announced).
    const now = installed(inst) || {}, saved = (readSettings(inst).lastNotes || {});
    const extra = job.title === 'Perditesim' && saved.version === now.version && saved.text ? NOTE_NL + NOTE_NL + 'Çfarë ka të re:' + NOTE_NL + saved.text : '';
    const how = job.title === 'Perditesim' ? (job.by === 'auto' ? 'U krye automatikisht (nata).' : 'U krye manualisht (nga dashboard-i).') + NOTE_NL : '';
    notify(inst, job.title === 'Perditesim' ? 'Përditësimi u krye' : 'Rikthimi i versionit u krye', how + 'Versioni aktual: ' + (now.name || '?') + extra, 'ok');
  }
}

// ---- notifications: ntfy.sh (a topic name the owner subscribes to in the free ntfy phone app) or any webhook URL; opt-in, off until set
// What the owner can switch on or off on the phone: one switch per kind of message (all on by default). The daily report has its own switch.
const NOTE_CATS = ['app', 'address', 'backup', 'disk', 'update', 'bugs'];
function noteCategory(title) {
  if (/^Raport gabimi/.test(title)) return 'bugs';
  if (/^(Aplikacioni|Nisja me Windows)/.test(title)) return 'app';
  if (/^Adresa/.test(title)) return 'address';
  if (/^(Backup|Kopja)/.test(title)) return 'backup';
  if (/^Pak hapësirë/.test(title)) return 'disk';
  return 'update';
}
function notifyOf(inst) { const n = readSettings(inst).notify || {}; return { on: !!n.on, target: String(n.target || ''), daily: n.daily !== false, hour: hourOf(n.hour), events: Object.fromEntries(NOTE_CATS.map((c) => [c, (n.events || {})[c] !== false])) }; }
function hourOf(v) { const h = Number(v); return v !== undefined && v !== null && v !== '' && Number.isInteger(h) && h >= 0 && h <= 23 ? h : DAILY_HOUR; }
// Every message has a LEVEL: critical (the application is down), error (something failed), warn (attention), ok (all good / done), info (what was done by hand). The level sets
// the priority and the icon on the phone; the title is "<company> · <what happened>" and the body ends with the time.
const NOTE_LEVELS = { critical: { priority: 5, tags: ['rotating_light'] }, error: { priority: 4, tags: ['x'] }, warn: { priority: 4, tags: ['warning'] }, ok: { priority: 3, tags: ['white_check_mark'] }, info: { priority: 2, tags: ['information_source'] } };
function composeNote(inst, title, message, level) {
  const L = NOTE_LEVELS[level] || NOTE_LEVELS.info, d = new Date(), p = (n) => String(n).padStart(2, '0');
  return { title: (inst.name ? inst.name + ' · ' : '') + title, message: String(message || '').trim() + '\n— ' + p(d.getHours()) + ':' + p(d.getMinutes()), level, ...L };
}
async function sendNotify(target, note) {
  if (!target) throw new Error('Mungon adresa e njoftimit.');
  const isUrl = /^https?:\/\//i.test(target);
  const r = await fetch(isUrl ? target : 'https://ntfy.sh/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(isUrl ? { title: note.title, message: note.message, level: note.level, text: note.title + ': ' + note.message } : { topic: target, title: note.title, message: note.message, priority: note.priority, tags: note.tags }), signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error('Shërbimi i njoftimit u përgjigj ' + r.status + '.');
}
// A critical or error message that could not be sent (no internet for a moment, ntfy busy) is sent again after 5 s and 20 s (v2.6.0),
// so an alarm is not lost to one failed request. The time in the text stays the time of the event.
const NOTE_RETRY_MS = [5000, 20000];
function notify(inst, title, message, level = 'info', cat = noteCategory(title)) {
  const n = notifyOf(inst);
  if (!n.on || !n.target) return;
  if (cat !== 'daily' && n.events[cat] === false) return;
  const note = composeNote(inst, title, message, level);
  // The "back again" messages too: a lost one would leave the alarm open on the phone.
  const retries = level === 'critical' || level === 'error' || / u kthye$/.test(title) ? NOTE_RETRY_MS : [];
  const attempt = (i) => sendNotify(n.target, note).catch((e) => {
    if (i < retries.length) setTimeout(() => attempt(i + 1), retries[i]).unref();
    else if (retries.length) logError('Njoftimi nuk u dërgua: ' + title, e);
  });
  attempt(0); // a failed notification never breaks anything
}
function setNotify(inst, on, target, daily, hour, events) {
  const cur = readSettings(inst);
  const kept = { ...((cur.notify || {}).events || {}) };
  if (events && typeof events === 'object') for (const c of NOTE_CATS) if (typeof events[c] === 'boolean') kept[c] = events[c];
  const t = target === undefined ? String((cur.notify || {}).target || '') : String(target).trim();
  if (t && !/^[A-Za-z0-9_-]{3,64}$/.test(t) && !/^https?:\/\/\S+$/i.test(t)) throw new Error('Adresa: një emër teme (shkronja, shifra, - _ ; min. 3) ose një URL https.');
  cur.notify = { events: kept, on: (on === undefined ? !!(cur.notify || {}).on : !!on) && !!t, target: t, daily: daily === undefined ? (cur.notify || {}).daily !== false : !!daily, hour: hour === undefined ? (cur.notify || {}).hour : (Number.isInteger(Number(hour)) && Number(hour) >= 0 && Number(hour) <= 23 ? Number(hour) : (() => { throw new Error('Ora duhet të jetë 0-23.'); })()) };
  settingsWrite(inst, cur);
  return notifyOf(inst);
}
// Watcher: the app is down (3 failed answers in a row, v2.6.0; was 1 minute) -> a message at once; it is back -> a message. Not while an update / rollback runs. Low disk: once a day.
// A new version of the program on GitHub: ONE message per version (owner, 2026-10-22), not one every 30 s. The end of the update is announced by jobDone().
async function updateAvailableCheck(inst) {
  const l = await latestCached(inst).catch(() => null), i = installed(inst);
  if (!l || l.error || !updateKindPinned(inst, i, l)) return;
  const key = l.version + '|' + (l.build || ''), cur = readSettings(inst);
  if (cur.lastUpdateNotified === key) return;
  const text = notesText(l.notes);
  cur.lastUpdateNotified = key; cur.lastNotes = { version: l.version, text }; settingsWrite(inst, cur);
  const a = autoBackupOf(inst);
  notify(inst, 'Ka version të ri', 'Versioni ' + l.version + ' është gati (instaluar: ' + ((i && i.name) || '?') + ').' + (a.updateToo ? ' Do të instalohet vetë në orën ' + String(a.hour).padStart(2, '0') + ':00.' : ' Përditësoje nga dashboard-i.') + (text ? NOTE_NL + NOTE_NL + 'Çfarë ka të re:' + NOTE_NL + text : ''), 'info');
  addHistory(inst, { title: 'Ka version të ri', ok: true, detail: l.version });
}
// ---- bug reports ("Raporto një gabim" in the program, table bug_reports). Sent from here to Rogest Network (bugsSync), which sets their state
// (column rn_state, migration 0059). Read with the mysql command line, one JSON object per row, local database only. The page shows date, page
// and state: never the text or the person. New reports are announced on the phone once (`bugs.notifiedAt`), without the text.
// Reports from before 0059 were never sent; the choice made here for them (`bugs.states`, until 3.2.0) is still shown.
const bugChecked = new Map(); // inst.id -> time of the last look at the table
const OLD_BUG_STATES = { progress: 'working', roadmap: 'working', solved: 'fixed' };
async function readBugReports(inst) {
  const cfg = readEnv(path.join(inst.root, '.env'));
  const sql = (state) => "SELECT JSON_OBJECT('id',`id`,'page',`page`,'state'," + state + ",'created',DATE_FORMAT(`created`,'%Y-%m-%dT%H:%i:%s.%fZ')) FROM `bug_reports` ORDER BY `created` DESC LIMIT 500";
  let out;
  try {
    out = await mysqlQuery(cfg, sql('`rn_state`'), cfg.DB_NAME, true)
      .catch((e) => { if (/unknown column/i.test(String(e.message))) return mysqlQuery(cfg, sql('NULL'), cfg.DB_NAME, true); throw e; }); // a program from before 0059
  } catch (e) { if (/doesn't exist/i.test(String(e.message))) return { items: [], missing: true }; throw e; }
  return { items: jsonRows(out), missing: false };
}
// Batch mode doubles every backslash of the JSON text; two backslashes become one again.
function jsonRows(out) {
  const items = [];
  for (const line of String(out || '').split(/\r?\n/)) { if (!line.trim()) continue; try { items.push(JSON.parse(line.replace(/\\\\/g, '\\'))); } catch { /* a damaged line is skipped */ } }
  return items;
}
// The reports go to RN Admin (v3.4.0): within seconds after one is saved (v3.6.0, bugSignalTick), and every 5 minutes while something waits or is
// still open (not "fixed"). A failed try leaves the report waiting for the next 5 minutes; after a 429 nothing is sent before Retry-After. No key: each
// installation makes one random id for itself, kept in its database (row `bugs_install`), and says the company's name. Sent: company, store,
// role, page, text, phone / browser, version, time. Never the person's name or id. A program from before 0059 has nothing to send.
const BUGS_URL = process.env.HR_BUGS_URL || 'https://admin.rogestnetwork.com/?rn_bugs=sync';
const BUG_ID = /^[0-9a-f]{24}$/;
const BUGS_MS = Number(process.env.HR_BUGS_MS) || 300000;
const bugRuns = new Map(); // inst.id -> { running, again, until (ms, after a 429), failed (the last try) }
const bugRun = (inst) => { if (!bugRuns.has(inst.id)) bugRuns.set(inst.id, { running: null, again: false, until: 0, failed: false }); return bugRuns.get(inst.id); };
// RN Admin's Retry-After: seconds or a date; 5 minutes when it says nothing that can be read.
const retryAfter = (v) => { const t = String(v || '').trim(); if (/^\d{1,9}$/.test(t)) return Number(t) * 1000; const at = t ? Date.parse(t) : NaN; return Number.isNaN(at) ? 300000 : Math.max(0, at - Date.now()); };
// One sender at a time for an installation; a report saved meanwhile is sent in one more round. Only fixed words go to the log: an error of the
// database command would carry the SQL, and with it the installation id.
function bugsSync(inst, saved = false) { // saved: called because a report was saved, so with nothing waiting there is nothing to ask
  const s = bugRun(inst);
  if (s.running) { s.again = true; return s.running; }
  if (Date.now() < s.until) return Promise.resolve();
  s.running = (async () => {
    try {
      let only = saved;
      do { s.again = false; await bugsSend(inst, s, only); only = true; } while (s.again && Date.now() >= s.until);
      s.failed = false;
    } catch (e) {
      if (!s.failed) logError('Raportet e gabimeve te Rogest Network', new Error(e && e.rn ? 'RN Admin: ' + e.rn : e && e.db ? 'databaza nuk përgjigjet' : 'nuk ka lidhje'));
      s.failed = true; // one line until it works again
    }
  })().finally(() => { s.running = null; });
  return s.running;
}
// The program writes <install folder>\bug-report.txt (a time, nothing else) when a report is saved. Looked at every 2 s; the sending waits
// 2 s more, so reports made close together go in one request.
const bugSignals = new Map(); // inst.id -> time of the file seen last
function bugSignalTick() {
  for (const inst of instances()) {
    if (!inst.root) continue;
    let at = 0;
    try { at = fs.statSync(path.join(inst.root, 'bug-report.txt')).mtimeMs; } catch { /* no report yet, or an older program */ }
    const before = bugSignals.get(inst.id);
    bugSignals.set(inst.id, at);
    if (before !== undefined && at && at !== before) setTimeout(() => { bugsSync(inst, true); }, 2000).unref();
  }
}
setInterval(() => { try { bugSignalTick(); } catch { /* next time */ } }, 2000).unref();
async function bugsSend(inst, s, onlyWaiting) {
  const cfg = readEnv(path.join(inst.root, '.env'));
  const ask = async (sql) => { try { return await mysqlQuery(cfg, sql, cfg.DB_NAME, true); } catch (e) { throw Object.assign(new Error('db'), { db: true, old: /unknown column|doesn't exist/i.test(String(e.message)) }); } };
  for (let round = 0; round < 25; round++) { // 20 reports a round
    let reports;
    try {
      reports = jsonRows(await ask("SELECT JSON_OBJECT('id',`id`,'role',`reporter_role`,'store',`location_name`,'page',`page`,'message',`message`,'device',`device`,'app_version',`app_version`,'created',DATE_FORMAT(`created`,'%Y-%m-%dT%H:%i:%sZ')) FROM `bug_reports` WHERE `rn_state`='wait' ORDER BY `created` LIMIT 20"));
    } catch (e) { if (e.old) return; throw e; } // a program from before 0059
    // A fixed one may be opened again: it is asked about with the others for 30 days more, but alone it is no reason to ask.
    const open = jsonRows(await ask("SELECT JSON_OBJECT('id',`id`,'state',`rn_state`) FROM `bug_reports` WHERE `rn_state` IN ('new','working') OR (`rn_state`='fixed' AND `created` > UTC_TIMESTAMP(3) - INTERVAL 30 DAY) ORDER BY `created` DESC LIMIT 200")).filter((x) => BUG_ID.test(x.id));
    if (!reports.length && (onlyWaiting || !open.some((x) => x.state !== 'fixed'))) return;
    const install = (await ask("INSERT IGNORE INTO `hrsystem_developer_settings` (`setting_key`,`setting_value`) VALUES ('bugs_install','" + crypto.randomUUID() + "'); SELECT `setting_value` FROM `hrsystem_developer_settings` WHERE `setting_key`='bugs_install'")).trim();
    const r = await fetch(BUGS_URL, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ company: inst.name, install, version: (installed(inst) || {}).name || '', reports, ask: open.map((x) => x.id) }),
    });
    if (r.status === 429) s.until = Date.now() + Math.max(1000, retryAfter(r.headers.get('retry-after')));
    const j = r.ok ? await r.json().catch(() => null) : null;
    if (!j || !j.ok) throw Object.assign(new Error('refused'), { rn: r.status });
    const saved = reports.map((x) => x.id).filter((id) => BUG_ID.test(id) && Array.isArray(j.saved) && j.saved.includes(id));
    const set = (state, ids) => ask("UPDATE `bug_reports` SET `rn_state`='" + state + "' WHERE `id` IN ('" + ids.join("','") + "')");
    if (saved.length) await set('new', saved);
    for (const state of ['new', 'working', 'fixed']) {
      const ids = open.filter((x) => j.status && j.status[x.id] === state && x.state !== state).map((x) => x.id);
      if (ids.length) await set(state, ids);
    }
    if (reports.length < 20 || !saved.length) return;
  }
}
async function bugsOf(inst) {
  const { items, missing } = await readBugReports(inst), old = (readSettings(inst).bugs || {}).states || {};
  return { items: items.map((x) => ({ ...x, state: x.state || OLD_BUG_STATES[(old[x.id] || {}).status] || 'none' })), missing };
}
// Every 5 minutes: ONE message for the reports that arrived since the last look (the first look only remembers the newest one).
async function bugsCheck(inst) {
  if (Date.now() - (bugChecked.get(inst.id) || 0) < BUGS_MS) return;
  bugChecked.set(inst.id, Date.now());
  await bugsSync(inst);
  const { items, missing } = await readBugReports(inst);
  if (missing) return;
  const cur = readSettings(inst), bugs = cur.bugs && typeof cur.bugs === 'object' ? cur.bugs : {};
  const newest = items.length ? items[0].created : null;
  if (bugs.notifiedAt === undefined) { cur.bugs = { ...bugs, notifiedAt: newest || new Date().toISOString() }; settingsWrite(inst, cur); return; }
  const fresh = items.filter((x) => x.created > bugs.notifiedAt).reverse();
  if (!fresh.length) return;
  cur.bugs = { ...bugs, notifiedAt: newest }; settingsWrite(inst, cur);
  const what = String(fresh[0].page || '?').slice(0, 120) + (fresh.length > 1 ? ' +' + (fresh.length - 1) : '');
  notify(inst, 'Raport gabimi', what, 'info');
  addHistory(inst, { title: 'Raport i ri gabimi', ok: true, detail: what });
}
// ---- critical checks (owner, 2026-11-17: "if the server goes down ... send a notification immediately; everything critical immediately"), v2.6.0:
// the application (and through its /api/health the database) is asked every 10 s; a failed answer is asked twice more, 3 s apart, and when all
// three fail the alarm goes out AT ONCE (it was: after 1 minute). The public address is asked every 20 s the same way (it was: 5 minutes).
// The confirmation keeps one slow answer from waking the owner. Self-heal still waits 1 minute (an update run by hand must not be disturbed).
// For 90 s after the dashboard starts (Windows boot: the app is still starting) nothing is announced as down.
const CRIT_MS = Number(process.env.HR_CRIT_MS) || 10000;
const ADDR_TICK_MS = Number(process.env.HR_ADDR_TICK_MS) || 20000;
const CONFIRM_MS = Number(process.env.HR_CONFIRM_MS) || 3000;
const START_GRACE_MS = process.env.HR_START_GRACE_MS !== undefined && Number.isFinite(Number(process.env.HR_START_GRACE_MS)) ? Number(process.env.HR_START_GRACE_MS) : 90000;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// `answered`: node itself answered (only the database or the migrations are missing). Self-heal (starting node) is only for no answer at all.
// v2.6.2 (owner 2026-11-29: "vetëm ditën ... off on ... për 1 orë 99 mesazhe"): /api/health asks MySQL (`SELECT 1` through a pool of 10),
// so while the staff use the app it can wait in the pool's queue longer than the 5 s timeout. A health check that only TIMES OUT while
// /api/ping (no database) answers at once means "busy", not "down": it counts as up, unless it keeps happening for SLOW_DOWN_MS (a hung
// database), which is then announced as a database fault.
const SLOW_DOWN_MS = Number(process.env.HR_SLOW_DOWN_MS) || 2 * 60000;
const slowSince = new Map(); // inst.id -> time of the first "busy" answer in a row
async function pingOk(base, wait = 3000) {
  try { const r = await fetch(base + '/api/ping', { signal: AbortSignal.timeout(wait), cache: 'no-store' }); return r.ok; } catch { return false; }
}
async function appProbe(inst) {
  try {
    const r = await fetch(inst.local + '/api/health', { signal: AbortSignal.timeout(5000), cache: 'no-store' });
    slowSince.delete(inst.id);
    if (r.ok) return { ok: true };
    let body = {}; try { body = await r.json(); } catch { /* not JSON */ }
    return { ok: false, answered: true, why: body.database === 'unavailable' ? 'database' : body.database === 'update-required' ? 'migrations' : 'app' };
  } catch (e) {
    const timedOut = e && (e.name === 'TimeoutError' || e.name === 'AbortError');
    if (timedOut && (await pingOk(inst.local))) {
      if (!slowSince.has(inst.id)) slowSince.set(inst.id, Date.now());
      if (Date.now() - slowSince.get(inst.id) < SLOW_DOWN_MS) return { ok: true, busy: true };
      return { ok: false, answered: true, why: 'database' };
    }
    slowSince.delete(inst.id);
    return { ok: false, answered: false, why: 'app' };
  }
}
// After a Start / Stop / Restart from the dashboard and after every job, the app gets 60 s to settle: nothing counts as down meanwhile
// (QA 2026-11-17: a Restart or an update takes 5-20 s, and the 10 s checks would otherwise announce it as a crash).
const SETTLE_MS = Number(process.env.HR_SETTLE_MS) || 60000;
const settleUntil = new Map(); // inst.id -> time
function settle(inst) {
  settleUntil.set(inst.id, Date.now() + SETTLE_MS);
  const w = watch.get(inst.id);
  if (w && !w.told) w.down = 0; // a down time from before the action does not count after it
}
const settling = (inst) => (settleUntil.get(inst.id) || 0) > Date.now();
// The first failure is asked twice more before it counts; once down, one look per round is enough.
async function confirmed(probe, first) {
  let last = first;
  for (let i = 0; i < 2 && !last.ok; i++) { await pause(CONFIRM_MS); last = await probe(); }
  return last;
}
// Flap guard (v2.6.1, owner 2026-11-24: "nonstop vjen hapet mbyllet" in ntfy): a link that drops for a few seconds again and again sent a
// down + back pair every time. After FLAP_MAX alarms of the same thing within FLAP_WINDOW_MS one warning "e paqëndrueshme" goes out and
// the next drops stay quiet (they are still written to the history). A quiet drop that lasts MUTED_DOWN_MS is a real outage: it is announced
// as critical. When nothing has failed for STABLE_MS the owner gets one "u stabilizua" and the guard starts over.
const FLAP_WINDOW_MS = Number(process.env.HR_FLAP_WINDOW_MS) || 30 * 60000;
const FLAP_MAX = Number(process.env.HR_FLAP_MAX) || 2;
const STABLE_MS = Number(process.env.HR_STABLE_MS) || 15 * 60000;
const MUTED_DOWN_MS = Number(process.env.HR_MUTED_DOWN_MS) || 2 * 60000;
// v2.6.2: the guard's state is kept in dashboard-settings.json (`flaps`), so a dashboard restart does not start it over.
const flaps = new Map(); // key -> { alarms: [time], muted, lastBad, savedAt }
function flapOf(inst, key) {
  let f = flaps.get(key);
  if (!f) {
    const saved = ((readSettings(inst).flaps || {})[key]) || {};
    f = { alarms: Array.isArray(saved.alarms) ? saved.alarms.filter(Number.isFinite) : [], muted: !!saved.muted, lastBad: Number(saved.lastBad) || 0, savedAt: 0 };
    flaps.set(key, f);
  }
  return f;
}
function flapSave(inst, key, soft) {
  const f = flaps.get(key);
  if (!f || (soft && Date.now() - f.savedAt < 30000)) return;
  f.savedAt = Date.now();
  const cur = readSettings(inst);
  cur.flaps = { ...(cur.flaps || {}), [key]: { alarms: f.alarms, muted: f.muted, lastBad: f.lastBad } };
  settingsWrite(inst, cur);
}
function flapBad(inst, key) { flapOf(inst, key).lastBad = Date.now(); flapSave(inst, key, true); }
// Called when an alarm is due. 'send': send it as usual. 'quiet': say nothing yet. 'unstable': send the one warning (it was sent here).
function flapDecide(inst, key, what, downSince) { // what: { name: 'Adresa', unstable: 'e paqëndrueshme' }
  const out = flapDecideRaw(inst, key, what, downSince);
  flapSave(inst, key, out === 'quiet');
  return out;
}
function flapDecideRaw(inst, key, what, downSince) {
  const f = flapOf(inst, key), now = Date.now();
  f.lastBad = now;
  if (f.muted) return now - downSince >= MUTED_DOWN_MS ? 'send' : 'quiet';
  f.alarms = f.alarms.filter((t) => now - t < FLAP_WINDOW_MS);
  if (f.alarms.length >= FLAP_MAX) {
    f.muted = true;
    notify(inst, what.name + ' është ' + what.unstable,'Ra ' + (f.alarms.length + 1) + ' herë në ' + Math.round(FLAP_WINDOW_MS / 60000) + ' minutat e fundit dhe u kthye vetë pas pak sekondash (zakonisht interneti ose rrjeti që ndërpritet për pak). Nuk të njoftoj më për çdo ndërprerje të shkurtër; të njoftoj nëse bie për më shumë se ' + Math.round(MUTED_DOWN_MS / 60000) + ' minuta dhe kur të stabilizohet.', 'warn');
    addHistory(inst, { title: what.name + ' ' + what.unstable,ok: false, detail: (f.alarms.length + 1) + ' rënie në ' + Math.round(FLAP_WINDOW_MS / 60000) + ' min' });
    return 'unstable';
  }
  f.alarms.push(now);
  return 'send';
}
// Called on every good answer: one "u stabilizua" once a quiet (muted) thing has had no failure for STABLE_MS.
function flapGood(inst, key, what) {
  const f = flapOf(inst, key);
  if (!f.muted || Date.now() - f.lastBad < STABLE_MS) return;
  f.muted = false; f.alarms = [];
  flapSave(inst, key);
  notify(inst, what.name + ' u stabilizua','Nuk ka pasur ndërprerje në ' + Math.round(STABLE_MS / 60000) + ' minutat e fundit. Njoftimet për çdo rënie janë aktive përsëri.', 'ok');
  addHistory(inst, { title: what.name + ' u stabilizua', ok: true, detail: '' });
}
const APP_FLAP = { name: 'Aplikacioni', unstable: 'i paqëndrueshëm' };
const ADDR_FLAP = { name: 'Adresa', unstable: 'e paqëndrueshme' };
const DOWN_TEXT = {
  app: ['Aplikacioni u mbyll vetë', 'Nuk përgjigjet (u kontrollua 3 herë). Askush nuk mund të hyjë ose të skanojë. Nëse ndezja automatike është e ndezur, dashboard-i e ndez vetë pas 1 minute.'],
  database: ['Aplikacioni: databaza nuk punon', 'MySQL nuk përgjigjet (u kontrollua 3 herë). Askush nuk mund të hyjë ose të skanojë.'],
  migrations: ['Aplikacioni pret përditësimin e databazës', 'Databaza ka nevojë për migrimet e versionit të ri; aplikacioni nuk jep të dhëna derisa të ekzekutohen.'],
};
const watch = new Map();
const appAnswerBad = new Map(); // inst.id -> 'database' | 'migrations' | 'app' while node answers /api/health with an error, else null
const SELF_OK_MS = 3 * 60000; // a self-heal start counts as the fix only when the app answers within 3 minutes of it
let appTickBusy = false;
async function appWatchTick() {
  if (appTickBusy) return; // a round with confirmations can last longer than 10 s
  appTickBusy = true;
  try { for (const inst of instances()) { if (inst.root && inst.local) await appWatchOne(inst); } } finally { appTickBusy = false; }
}
async function appWatchOne(inst) {
  { // (kept as a block: the body was the loop of the old 30 s watchTick)
    const w = watch.get(inst.id) || { down: 0, told: false };
    watch.set(inst.id, w);
    const running = () => { const j = jobs.get(inst.id); return Boolean(j && j.state === 'running'); };
    const firstAt = Date.now();
    let res = await appProbe(inst);
    if (!res.ok && !w.down && !running()) res = await confirmed(() => appProbe(inst), res);
    const ok = res.ok;
    appAnswerBad.set(inst.id, !ok && res.answered ? (res.why || 'app') : null); // read by the 3 s pulse, which asks only /api/ping
    // A job runs (update, download ...) while the app does not answer: no alarm, but an outage already announced stays announced, so it
    // gets its "u kthye" and is not announced a second time when the job ends (v2.6.2; a background download reset it silently).
    if (!ok && running()) { if (!w.told) { w.down = 0; w.quiet = false; } return; }
    if (ok) {
      if (ok) { const st = readSettings(inst); if (st.manualStop && Date.now() - st.manualStop > 20000) { delete st.manualStop; settingsWrite(inst, st); } }
      // A self-heal that brought it back (within SELF_OK_MS of its start) already said so ("u ndez vetë"); one that did not (a failed start,
      // or the app came back much later) leaves the critical alarm open, so "u kthye" still goes out.
      const healed = w.selfStarted && Date.now() - (w.lastStart || 0) < SELF_OK_MS;
      if (ok && w.told && !healed) { notify(inst, 'Aplikacioni u kthye', 'Punon përsëri.', 'ok'); addHistory(inst, { title: 'Aplikacioni u kthye online', ok: true, detail: '' }); }
      if (ok) flapGood(inst, 'app:' + inst.id, APP_FLAP);
      w.down = 0; w.told = false; w.selfStarted = false; w.quiet = false;
    } else if (settling(inst)) {
      // just started / stopped / updated: no alarm and no self-heal yet
    } else {
      if (!w.down) w.down = firstAt;
      // Self-heal (owner, 2026-10-22): when it fell by itself (not stopped with the Stop button) and "Nisja me Windows" for the application is ON, it is started again
      // after a minute (at most once every 10 minutes). When the owner stopped it, or the switch is off, nothing is started.
      // Only when node gives no answer at all: a node that answers 503 (database down) is running, and starting it again would only send a false message.
      if (!res.answered && Date.now() - w.down >= 60000 && Date.now() - (w.lastStart || 0) > 600000 && !readSettings(inst).manualStop) {
        try {
          const app = (await autostartState(inst).catch(() => [])).find((x) => x.key === 'app');
          if (app && app.on) {
            w.lastStart = Date.now(); w.selfStarted = false;
            await systemAction(inst, 'start', { quiet: true });
            w.selfStarted = true; // only a start that went through counts; a failed one throws to the catch below
            addHistory(inst, { title: 'Aplikacioni u ndez vetë (kishte rënë)', ok: true, detail: '' });
            notify(inst, 'Aplikacioni u ndez vetë', 'Ishte mbyllur vetë; dashboard-i e ndezi përsëri (ndezja automatike është e ndezur).', 'warn');
          }
        } catch { /* tried; the next attempt is in 10 minutes */ }
      }
      if (!w.told && !settling(inst) && !readSettings(inst).manualStop && process.uptime() * 1000 >= START_GRACE_MS) { // settling: self-heal just started it
        const how = flapDecide(inst, 'app:' + inst.id, APP_FLAP, w.down);
        const since = 'prej ' + new Date(w.down).toLocaleTimeString('sq-AL', { hour12: false }) + (res.why === 'database' ? ' (databaza)' : '');
        if (how === 'send') {
          w.told = true;
          const [title, text] = DOWN_TEXT[res.why] || DOWN_TEXT.app;
          notify(inst, title, text, 'critical');
          addHistory(inst, { title: 'Aplikacioni nuk përgjigjet', ok: false, detail: since });
        } else if (how === 'quiet' && !w.quiet) {
          w.quiet = true; // a short drop while the guard is quiet: only the history knows
          addHistory(inst, { title: 'Aplikacioni nuk përgjigjet', ok: false, detail: since + ' (pa njoftim: e paqëndrueshme)' });
        }
      } else if (w.told || w.quiet) flapBad(inst, 'app:' + inst.id);
    }
  }
}
setInterval(() => { appWatchTick().catch(() => {}); }, CRIT_MS).unref();
let addrTickBusy = false;
setInterval(() => {
  if (addrTickBusy) return;
  addrTickBusy = true;
  (async () => { for (const inst of instances()) { if (inst.root && inst.local) { try { await addressCheck(inst); } catch { /* next time */ } } } })().finally(() => { addrTickBusy = false; });
}, ADDR_TICK_MS).unref();
// The slower checks (every 30 s): an old backup, a new version, the daily report, bug reports, the disk.
async function watchTick() {
  for (const inst of instances()) {
    if (!inst.root || !inst.local) continue;
    try { staleBackupCheck(inst); } catch { /* next time */ }
    try { await updateAvailableCheck(inst); } catch { /* next time */ }
    try { await dailyReportCheck(inst); } catch { /* next time */ }
    try { await bugsCheck(inst); } catch { /* next time */ }
    const d = diskOf(inst.data || inst.root);
    if (d && d.total && d.free / d.total < 0.1) {
      const cur = readSettings(inst), day = new Date().toISOString().slice(0, 10);
      if (cur.lastDiskAlert !== day) { cur.lastDiskAlert = day; settingsWrite(inst, cur); notify(inst, 'Pak hapësirë në disk', 'Mbeten ' + (d.free / 1073741824).toFixed(1) + ' GB (' + Math.round((100 * d.free) / d.total) + '%).', 'warn'); addHistory(inst, { title: 'Pak hapësirë në disk', ok: false, detail: (d.free / 1073741824).toFixed(1) + ' GB të lira' }); }
    }
  }
}
setInterval(() => { watchTick().catch(() => {}); }, Number(process.env.HR_BUGS_TICK_MS) || 30000).unref();

// ---- off-PC copy: every .sql of the backup folder is copied to a folder the owner chooses (external disk, network share, a cloud-synced folder)
// Two modes (v2.10.0): 'folder' (the default, unchanged) and 'rn' = every complete .sql backup is gzipped and sent to the RN Admin panel
// (Rogest Network) over HTTPS with a per-client key. The key (rnToken) stays in dashboard-settings.json only: it is never returned to the page,
// written to the history, the log, a notification or an error text; the page gets rnTokenSet and the last 4 characters.
const RN_DEFAULT_URL = 'https://admin.rogestnetwork.com/';
const RN_KEY_RE = /^rnb_[0-9a-f]{48}$/;
const RN_NAME_RE = /^[A-Za-z0-9_-]{1,60}-\d{8}-\d{6}\.sql\.gz$/;
const rnScrub = (m) => String(m || '').replace(/rnb_[0-9a-zA-Z]+/g, 'rnb_…').slice(0, 200);
function offsiteOf(inst) {
  const cur = readSettings(inst), o = cur.offsite || {};
  const mode = o.mode === 'rn' ? 'rn' : 'folder';
  const tok = typeof o.rnToken === 'string' ? o.rnToken : '';
  const rn = cur.offsiteRn || {};
  return {
    mode, on: mode === 'rn' ? !!tok : !!o.on, path: String(o.path || ''),
    rnUrl: String(o.rnUrl || RN_DEFAULT_URL), rnTokenSet: !!tok, rnTokenTail: tok ? tok.slice(-4) : '', rnClient: String(o.rnClient || ''),
    rnKeep: Number.isInteger(o.rnKeep) ? o.rnKeep : 0, rnBlocked: !!(tok && rn.blocked), rnNextAt: tok ? Math.max(rn.nextAt > Date.now() ? rn.nextAt : 0, rn.rateUntil > Date.now() ? rn.rateUntil : 0) : 0,
    last: (mode === 'rn' ? cur.offsiteRnLast : cur.offsiteLast) || null,
  };
}
function normRnUrl(raw) {
  const s = String(raw || '').trim() || RN_DEFAULT_URL;
  let u; try { u = new URL(s); } catch { throw new Error('Adresa e RN Admin nuk duket e saktë.'); }
  const local = /^(127\.0\.0\.1|localhost|\[::1\])$/i.test(u.hostname);
  if (u.username || u.password || !(u.protocol === 'https:' || (u.protocol === 'http:' && local))) throw new Error('Adresa e RN Admin duhet të nisë me https://.');
  return u.href;
}
// One request to RN Admin. The key goes in two headers; the answer is JSON. Network errors reject with net: true.
function rnCall(rnUrl, key, action, { method = 'GET', query = '', headers = {}, bodyFile = null, timeout = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    let u; try { u = new URL(rnUrl + (rnUrl.includes('?') ? '&' : '?') + 'rn_backup=' + action + query); } catch { return reject(Object.assign(new Error('Adresa e RN Admin nuk duket e saktë.'), { net: true })); }
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(u, { method, headers: { Accept: 'application/json', 'User-Agent': 'hrsystem-dashboard/' + DASH_VERSION, Authorization: 'Bearer ' + key, 'X-RN-Token': key, ...headers } }, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { if (buf.length < 65536) buf += c; });
      res.on('end', () => { let json = null; try { json = JSON.parse(buf); } catch { /* not JSON */ } resolve({ status: res.statusCode || 0, json: json && typeof json === 'object' ? json : null, retryAfter: Number(res.headers['retry-after']) || 0 }); });
      res.on('error', (e) => reject(Object.assign(new Error(rnScrub(e.message)), { net: true })));
    });
    req.setTimeout(timeout, () => req.destroy(new Error('Koha e pritjes mbaroi (' + Math.round(timeout / 1000) + ' s).')));
    req.on('error', (e) => reject(Object.assign(new Error(rnScrub(e.message)), { net: true })));
    if (bodyFile) { const rs = fs.createReadStream(bodyFile); rs.on('error', (e) => req.destroy(e)); rs.pipe(req); } else req.end();
  });
}
// At most 55 requests an hour to RN Admin (its limit is 60 per key): a long backlog goes out over several cycles.
const rnSentAt = [];
const rnBudget = () => { const h = Date.now() - 3600000; while (rnSentAt.length && rnSentAt[0] < h) rnSentAt.shift(); return rnSentAt.length < 55; };
const rnSpend = () => rnSentAt.push(Date.now());
const rnErrText = (r, fallback) => rnScrub((r.json && r.json.error) || fallback || ('RN Admin u përgjigj ' + r.status + '.'));
function checkOffsitePath(p) {
  if (!/^[A-Za-z]:[\\/]/.test(p) && !/^\\\\[^\\]+\\[^\\]+/.test(p)) throw new Error('Shkruaj një rrugë të plotë, p.sh. E:\\HRBackup ose \\\\server\\share.');
  fs.mkdirSync(p, { recursive: true });
  const t = path.join(p, '.hrsystem-write-test');
  fs.writeFileSync(t, 'ok'); fs.rmSync(t, { force: true });
}
// opts: { on, path } for the folder (as before; saving a folder makes 'folder' the mode and forgets an RN Admin key),
// { mode: 'rn', rnToken, rnUrl } to connect RN Admin (checked with a ping first; nothing is saved when it fails), { mode: 'rn', disconnect: true }.
async function setOffsite(inst, opts = {}) {
  if (opts.mode === 'rn') {
    if (opts.disconnect) {
      const cur = readSettings(inst), o = { ...(cur.offsite || {}) };
      delete o.rnToken; delete o.rnClient; delete o.rnKeep;
      cur.offsite = { ...o, mode: 'folder', on: false };
      delete cur.offsiteRn; delete cur.offsiteRnSent; delete cur.offsiteRnLast;
      settingsWrite(inst, cur);
      addHistory(inst, { title: 'Kopja jashtë PC-së', ok: true, detail: 'Lidhja me RN Admin u hoq.' });
      return offsiteOf(inst);
    }
    const key = String(opts.rnToken || '').trim();
    if (!RN_KEY_RE.test(key)) throw new Error('Çelësi nuk duket i saktë: fillon me rnb_ dhe ka 48 shenja pas tij.');
    const url = normRnUrl(opts.rnUrl);
    let r;
    try { rnSpend(); r = await rnCall(url, key, 'ping'); } catch (e) { throw new Error('RN Admin nuk u arrit: ' + rnScrub(e.message)); }
    if (r.status === 401) throw new Error('Çelësi nuk pranohet nga RN Admin.');
    if (r.status !== 200 || !r.json || r.json.ok !== true) throw new Error('RN Admin nuk u arrit: ' + rnErrText(r));
    const cur = readSettings(inst), prev = cur.offsite || {};
    const sameKey = prev.rnToken === key;
    cur.offsite = { ...prev, mode: 'rn', rnUrl: url, rnToken: key, rnClient: String(r.json.client || '').slice(0, 120), rnKeep: Number.isInteger(r.json.keep) && r.json.keep > 0 ? r.json.keep : 0 };
    cur.offsiteRn = {}; // a new key starts clean: no block, no wait
    if (!sameKey) { delete cur.offsiteRnSent; delete cur.offsiteRnLast; }
    settingsWrite(inst, cur);
    addHistory(inst, { title: 'Kopja jashtë PC-së', ok: true, detail: 'U lidh me RN Admin (' + cur.offsite.rnClient + ').' });
    setTimeout(() => syncOffsite(inst).catch(() => {}), 2000).unref(); // the backups already here go out now, not in 5 minutes
    return offsiteOf(inst);
  }
  const cur = readSettings(inst), prev = cur.offsite || {};
  const p = opts.path, on = opts.on;
  const target = p === undefined ? String(prev.path || '') : String(p).trim();
  if (target) checkOffsitePath(target);
  if (p !== undefined && prev.mode === 'rn') { // a folder chosen while RN Admin was in use: back to the folder mode, the key is forgotten
    cur.offsite = { mode: 'folder', on: !!on && !!target, path: target };
    delete cur.offsiteRn; delete cur.offsiteRnSent; delete cur.offsiteRnLast;
  } else cur.offsite = { ...prev, mode: prev.mode === 'rn' ? 'rn' : 'folder', on: !!on && !!target, path: target };
  settingsWrite(inst, cur);
  return offsiteOf(inst);
}
let offsiteBusy = false;
async function syncOffsite(inst, force) {
  const o = offsiteOf(inst);
  if (o.mode === 'rn') return syncRn(inst, force);
  if ((!o.on && !force) || !o.path || offsiteBusy) return o.last;
  offsiteBusy = true;
  const record = { at: new Date().toISOString(), ok: true, copied: 0, error: '' };
  try {
    checkOffsitePath(o.path);
    for (const b of listBackups(inst)) {
      if (/\.tmp\.sql$/i.test(b.name) || !checkBackup(inst, b)) continue; // only complete backups ("Dump completed"), as the RN mode
      const to = path.join(o.path, b.name);
      let same = false; try { same = fs.statSync(to).size === b.size; } catch { /* not there */ }
      if (same) continue;
      fs.copyFileSync(path.join(backupDir(inst), b.name), to + '.part');
      fs.renameSync(to + '.part', to);
      record.copied++;
    }
  } catch (e) { record.ok = false; record.error = String(e.message).slice(0, 160); }
  finally { offsiteBusy = false; }
  const cur = readSettings(inst), before = cur.offsiteLast;
  cur.offsiteLast = record; settingsWrite(inst, cur);
  if (!record.ok && (!before || before.ok)) { notify(inst, 'Kopja jashtë PC-së dështoi', record.error, 'error'); addHistory(inst, { title: 'Kopja jashtë PC-së', ok: false, detail: record.error }); }
  if (record.ok && record.copied) addHistory(inst, { title: 'Kopja jashtë PC-së', ok: true, detail: record.copied + ' backup u kopjuan te ' + o.path });
  return record;
}
// gzip a backup into <backups>\<name>.gz.part and its sha256 (lowercase hex)
async function rnGzip(src, part) {
  await pipeline(fs.createReadStream(src), zlib.createGzip({ level: 6 }), fs.createWriteStream(part));
  const h = crypto.createHash('sha256');
  await pipeline(fs.createReadStream(part), h);
  return { sha: h.digest('hex'), size: fs.statSync(part).size };
}
// RN Admin mode: every complete backup that RN Admin does not have yet is gzipped and sent (newest first). Stops at the first error that
// will not pass by itself in this cycle (wrong key, too many requests, server or network trouble); the 5-minute tick tries again later:
// after 3 failures in a row every 30 minutes, after 429 when Retry-After says, after a refused key only when a new key is set.
async function syncRn(inst, force) {
  const o0 = offsiteOf(inst);
  if (!o0.rnTokenSet || offsiteBusy) return o0.last;
  const now = Date.now(), st0 = readSettings(inst).offsiteRn || {};
  const target = 'RN Admin (' + o0.rnClient + ')';
  const busyRecord = (error) => ({ at: new Date().toISOString(), mode: 'rn', ok: false, uploaded: 0, skipped: 0, warnings: [], error, target });
  if (st0.blocked) return force ? busyRecord('Çelësi i gabuar ose i rigjeneruar. Vendos çelësin e ri.') : o0.last;
  if (st0.rateUntil > now) return force ? busyRecord('RN Admin kërkon pritje: provo pas ' + Math.ceil((st0.rateUntil - now) / 60000) + ' min.') : o0.last;
  if (st0.nextAt > now && !force) return o0.last;
  const dir = backupDir(inst);
  const sent = new Set(readSettings(inst).offsiteRnSent || []);
  const all = listBackups(inst).filter((b) => !/\.tmp\.sql$/i.test(b.name) && checkBackup(inst, b));
  const todo = force ? all : all.filter((b) => !sent.has(b.name + '.gz'));
  if (!todo.length) return force ? { at: new Date().toISOString(), mode: 'rn', ok: true, uploaded: 0, skipped: 0, warnings: [], error: null, target } : o0.last;
  if (!rnBudget()) return force ? busyRecord('Shumë kërkesa këtë orë: pjesa tjetër dërgohet më vonë vetë.') : o0.last;
  offsiteBusy = true;
  const cur0 = readSettings(inst).offsite || {}, key = String(cur0.rnToken || ''), url = String(cur0.rnUrl || RN_DEFAULT_URL);
  const record = { at: new Date().toISOString(), mode: 'rn', ok: true, uploaded: 0, skipped: 0, warnings: [], error: null, target };
  let stop = null; // 'key' | 'rate' | 'fail'
  let retryAfter = 0;
  try {
    rnSpend();
    let r;
    try { r = await rnCall(url, key, 'list'); } catch (e) { stop = 'fail'; throw new Error('RN Admin nuk u arrit: ' + e.message); }
    if (r.status === 401) { stop = 'key'; throw new Error('Çelësi i gabuar ose i rigjeneruar'); }
    if (r.status === 429) { stop = 'rate'; retryAfter = r.retryAfter; throw new Error(rnErrText(r, 'Shumë kërkesa te RN Admin.')); }
    if (r.status !== 200 || !r.json || !Array.isArray(r.json.files)) { stop = 'fail'; throw new Error(rnErrText(r)); }
    const there = new Set(r.json.files.map((f) => f && f.name).filter(Boolean));
    for (const n of there) sent.add(n);
    for (const b of todo) {
      const name = b.name + '.gz';
      if (there.has(name)) continue;
      if (!RN_NAME_RE.test(name)) { record.warnings.push(b.name + ': emri nuk pranohet nga RN Admin.'); sent.add(name); continue; }
      const part = path.join(dir, name + '.part');
      try {
        let tries = 0, done = false;
        while (!done) {
          tries++;
          if (!rnBudget()) { stop = 'budget'; break; }
          const g = await rnGzip(path.join(dir, b.name), part);
          const source = (os.hostname() + ' ' + inst.id).replace(/[^\x20-\x7e]/g, '').slice(0, 120);
          rnSpend();
          let u;
          try {
            u = await rnCall(url, key, 'upload', { method: 'PUT', query: '&name=' + encodeURIComponent(name), bodyFile: part, timeout: 600000,
              headers: { 'Content-Type': 'application/gzip', 'Content-Length': String(g.size), 'X-RN-SHA256': g.sha, 'X-RN-Source': source } });
          } catch (e) { stop = 'fail'; throw new Error('RN Admin nuk u arrit: ' + e.message); }
          const code = u.json && u.json.code;
          if ((u.status === 200 || u.status === 201) && u.json && u.json.ok) {
            if (u.json.duplicate || u.json.skipped) record.skipped++; else record.uploaded++;
            sent.add(name); done = true;
          } else if (u.status === 401) { stop = 'key'; throw new Error('Çelësi i gabuar ose i rigjeneruar'); }
          else if (u.status === 429) { stop = 'rate'; retryAfter = u.retryAfter; throw new Error(rnErrText(u, 'Shumë kërkesa te RN Admin.')); }
          else if (u.status >= 500) { stop = 'fail'; throw new Error(rnErrText(u)); }
          else if (u.status === 422 && tries < 2) { /* sha_mismatch / bad_gzip: gzip again and send once more */ }
          else if (u.status === 405) { stop = 'fail'; throw new Error('RN Admin nuk e pranon mënyrën e dërgimit (405).'); }
          else { // 400, 409, 413, 422 a second time: shown, not retried, next file
            record.warnings.push(name + ': ' + rnErrText(u) + (code ? ' (' + String(code).slice(0, 30) + ')' : ''));
            sent.add(name); // not tried again by the timer ("Dërgo tani" tries every file again)
            done = true;
          }
        }
      } finally { fs.rmSync(part, { force: true }); }
      if (stop) break;
    }
  } catch (e) { record.ok = false; record.error = rnScrub(e.message); }
  finally { offsiteBusy = false; }
  if (stop === 'budget') stop = null;
  const cur = readSettings(inst);
  if (String((cur.offsite || {}).rnToken || '') !== key) return record; // the key was changed or removed meanwhile: this result is stale
  const before = cur.offsiteRnLast;
  const rn = { fails: 0, nextAt: 0, rateUntil: 0, blocked: false };
  if (stop === 'key') rn.blocked = true;
  else if (stop === 'rate') rn.rateUntil = Date.now() + Math.min(Math.max(retryAfter, 60), 86400) * 1000;
  else if (stop === 'fail') { rn.fails = (Number((cur.offsiteRn || {}).fails) || 0) + 1; if (rn.fails >= 3) rn.nextAt = Date.now() + 1800000; }
  cur.offsiteRn = rn;
  cur.offsiteRnSent = [...sent].slice(-500);
  cur.offsiteRnLast = record;
  settingsWrite(inst, cur);
  if (record.error && (!before || !before.error)) {
    notify(inst, 'Kopja jashtë PC-së dështoi', 'Kopja te RN Admin dështoi: ' + record.error, 'error');
    addHistory(inst, { title: 'Kopja jashtë PC-së', ok: false, detail: 'Kopja te RN Admin dështoi: ' + record.error });
  }
  if (record.uploaded) addHistory(inst, { title: 'Kopja jashtë PC-së', ok: true, detail: record.uploaded + ' backup u dërguan te RN Admin' });
  if (record.warnings.length) addHistory(inst, { title: 'Kopja jashtë PC-së', ok: false, detail: record.warnings[0] + (record.warnings.length > 1 ? ' (+' + (record.warnings.length - 1) + ')' : '') });
  return record;
}
setInterval(() => { for (const inst of instances()) if (inst.root && inst.data) syncOffsite(inst).catch(() => {}); }, 300000).unref();

// ---- backup check: a dump that ends with mysqldump's closing line is complete
const checkSeen = new Map();
function checkBackup(inst, b) {
  const k = b.name + '|' + b.size + '|' + b.time;
  if (checkSeen.has(k)) return checkSeen.get(k);
  let ok = false;
  try {
    const fd = fs.openSync(path.join(backupDir(inst), b.name), 'r');
    try { const n = Math.min(400, b.size), buf = Buffer.alloc(n); fs.readSync(fd, buf, 0, n, b.size - n); ok = b.size > 1024 && buf.toString('utf8').includes('Dump completed'); } finally { fs.closeSync(fd); }
  } catch { ok = false; }
  if (checkSeen.size > 500) checkSeen.clear();
  checkSeen.set(k, ok);
  return ok;
}

// ---- disk and resources
function diskOf(p) {
  try { const s = fs.statfsSync(p); return { path: p, free: Number(s.bavail) * Number(s.bsize), total: Number(s.blocks) * Number(s.bsize) }; } catch { return null; }
}
// How much disk the HR system uses (its program folder, its database files and its backups), not the whole disk. Counted in the background every 10 minutes.
const usageSeen = new Map();
async function refreshUsage(inst) {
  const prev = usageSeen.get(inst.id) || { at: 0, value: null };
  usageSeen.set(inst.id, { ...prev, busy: true });
  let value = prev.value;
  try {
    const q2 = (t) => String(t).replace(/'/g, "''");
    const data = inst.data || '';
    const out = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
      `$ErrorActionPreference='SilentlyContinue'; function Sz($p) { if ($p -and (Test-Path -LiteralPath $p)) { [int64](Get-ChildItem -LiteralPath $p -Recurse -File -Force | Measure-Object Length -Sum).Sum } else { 0 } }; ` +
      `'root|' + (Sz '${q2(inst.root)}'); 'data|' + (Sz '${q2(data)}'); 'db|' + (Sz '${q2(path.join(data, 'MySQLData'))}'); 'bk|' + (Sz '${q2(path.join(data, 'Backups'))}')`]);
    const m = Object.fromEntries(out.split(/\r?\n/).map((l) => l.trim().split('|')).filter((p) => p.length === 2).map((p) => [p[0], Number(p[1]) || 0]));
    const inside = data && data.toLowerCase().startsWith(inst.root.toLowerCase().replace(/[\\/]+$/, '') + '\\');
    const program = Math.max(0, (m.root || 0) - (inside ? m.data || 0 : 0));
    value = { program, db: m.db || 0, backups: m.bk || 0, total: program + (m.data || 0) };
  } catch { /* keep the last value */ }
  usageSeen.set(inst.id, { at: Date.now(), value, busy: false });
}
function usageOf(inst) {
  if (!inst.root) return null;
  const c = usageSeen.get(inst.id);
  if (!c || (!c.busy && Date.now() - c.at > 600000)) refreshUsage(inst).catch(() => {});
  return (c && c.value) || null;
}
// CPU and RAM of the HR system ONLY (the application's node process and its MySQL), not of the whole computer. One PowerShell look every 15 s per installation.
const procSeen = new Map();
async function procStats(inst) {
  const c = procSeen.get(inst.id);
  if (c && Date.now() - c.at < 15000) return c.value;
  let value = { appSince: null, cpu: 0, ram: 0, appRam: 0, dbRam: 0, io: null, readBps: 0, writeBps: 0, todayR: 0, todayW: 0, totalR: 0, totalW: 0 };
  try {
    let env = {}; try { env = readEnv(path.join(inst.root, '.env')); } catch { /* none */ }
    const appPort = Number(env.PORT) || 3000, dbPort = Number(env.DB_PORT) || 3306;
    // The processes are found by the port they listen on (the application's PORT and the database's DB_PORT): exactly this installation's, whatever the command line.
    const net = await run('netstat', ['-ano']);
    const pidOn = (port) => { for (const l of net.split(/\r?\n/)) { const m = /^\s*TCP\s+\S+:(\d+)\s+\S+\s+LISTENING\s+(\d+)/i.exec(l); if (m && Number(m[1]) === port) return Number(m[2]); } return 0; };
    const appPid = pidOn(appPort), dbPid = pidOn(dbPort);
    const out = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command',
      `$ErrorActionPreference='SilentlyContinue'; $cores=[Environment]::ProcessorCount; $appPid=${appPid}; $dbPid=${dbPid}; ` +
      `if ($appPid) { 'since|' + (Get-Process -Id $appPid).StartTime.ToUniversalTime().ToString('o') }; ` +
      `foreach ($x in @($appPid, $dbPid)) { if ($x -gt 0) { $q = Get-CimInstance Win32_Process -Filter "ProcessId=$x"; if ($q) { 'io|' + $x + '|' + $q.ReadTransferCount + '|' + $q.WriteTransferCount } } }; ` +
      `foreach ($pp in (Get-CimInstance Win32_PerfFormattedData_PerfProc_Process | Where-Object { $_.IDProcess -gt 0 -and $_.IDProcess -in @($appPid, $dbPid) })) { ($(if ($pp.IDProcess -eq $appPid) { 'app' } else { 'db' })) + '|' + $pp.PercentProcessorTime + '|' + $pp.WorkingSetPrivate }; "cores|$cores"`]);
    let cores = 1, cpu = 0, ioR = 0, ioW = 0;
    const procsNow = {};
    for (const l of out.split(/\r?\n/)) {
      const p = l.trim().split('|');
      if (p[0] === 'since') value.appSince = p[1];
      else if (p[0] === 'cores') cores = Number(p[1]) || 1;
      else if (p[0] === 'io') { const r = Number(p[2]) || 0, w = Number(p[3]) || 0; procsNow[p[1]] = { r, w }; ioR += r; ioW += w; }
      else if (p[0] === 'app') { cpu += Number(p[1]) || 0; value.appRam = Number(p[2]) || 0; }
      else if (p[0] === 'db') { cpu += Number(p[1]) || 0; value.dbRam = Number(p[2]) || 0; }
    }
    value.cpu = Math.min(100, Math.round((cpu / cores) * 10) / 10); value.ram = value.appRam + value.dbRam;
    // Data moved by the HR processes (reads and writes: the network, the database and the disk of the application and its MySQL), speed since the last look and the total of today.
    const now = Date.now(), prev = c && c.value && c.value.io;
    value.io = { t: now, procs: procsNow }; value.totalR = ioR; value.totalW = ioW;
    if (prev && prev.procs && now > prev.t) {
      // counted per process: a process that restarted (a new pid) counts from its own start, never the whole lifetime of another one
      let dr = 0, dw = 0;
      for (const [pid, c] of Object.entries(procsNow)) {
        const o = prev.procs[pid];
        if (o) { dr += c.r >= o.r ? c.r - o.r : c.r; dw += c.w >= o.w ? c.w - o.w : c.w; }
        else { dr += c.r; dw += c.w; }
      }
      const secs = Math.max(1, (now - prev.t) / 1000);
      value.readBps = dr / secs; value.writeBps = dw / secs;
      if (dr + dw > 0) {
        const cur = readSettings(inst), day = new Date().toISOString().slice(0, 10);
        const d = cur.ioDay && cur.ioDay.date === day && cur.ioDay.v === 2 ? cur.ioDay : { date: day, v: 2, r: 0, w: 0 }; // v2: per-process counting (the first version counted a restarted process's whole lifetime)
        d.r = (d.r || 0) + dr; d.w = (d.w || 0) + dw; cur.ioDay = d; settingsWrite(inst, cur);
      }
    }
    const dd = readSettings(inst).ioDay, same = dd && dd.v === 2 && dd.date === new Date().toISOString().slice(0, 10); value.todayR = same ? dd.r || 0 : 0; value.todayW = same ? dd.w || 0 : 0;
  } catch { /* leave zeros */ }
  procSeen.set(inst.id, { at: Date.now(), value });
  return value;
}
async function systemOf(inst) {
  const hr = inst.root ? await procStats(inst) : { appSince: null, cpu: 0, ram: 0, appRam: 0, dbRam: 0, readBps: 0, writeBps: 0, todayR: 0, todayW: 0, totalR: 0, totalW: 0 };
  return { readBps: Math.round(hr.readBps || 0), writeBps: Math.round(hr.writeBps || 0), todayR: Math.round(hr.todayR || 0), todayW: Math.round(hr.todayW || 0), totalR: Math.round(hr.totalR || 0), totalW: Math.round(hr.totalW || 0), cpu: hr.cpu, ram: hr.ram, appRam: hr.appRam, dbRam: hr.dbRam, memTotal: os.totalmem(), up: os.uptime(), appSince: hr.appSince, disk: { data: diskOf(inst.data || inst.root || '.'), root: inst.root ? diskOf(inst.root) : null } };
}

// ---- the sign-in password: optional, set from the settings (manager/dashboard.key; DASHBOARD_KEY in the environment cannot be changed here)
function setDashboardPassword(pw) {
  if (process.env.DASHBOARD_KEY) throw new Error('Fjalëkalimi vjen nga variabla DASHBOARD_KEY: ndryshoje atje.');
  const p = String(pw || '');
  if (!p) { try { fs.rmSync(KEY_FILE, { force: true }); } catch { /* none */ } }
  else {
    if (p.length < 6 || p.length > 100) throw new Error('Fjalëkalimi: 6 deri në 100 shkronja.');
    fs.writeFileSync(KEY_FILE, p);
  }
  LOGIN_KEY = dashboardKey();
  COOKIE = crypto.createHash('sha256').update('dashboard:' + LOGIN_KEY).digest('hex');
  SIGN_IN = LOGIN_KEY.length > 0;
}

// ---- diagnostics: one text file with the state and the log tails (secrets masked), for when a problem has to be sent to someone
const mask = (t) => String(t).replace(/((?:pass(?:word)?|secret|token|key|authorization)[A-Za-z_]*\s*[=:]\s*)\S+/gi, '$1***');
function tailOf(file, n) { try { return fs.readFileSync(file, 'utf8').split(/\r?\n/).slice(-n).join('\n'); } catch { return '(nuk ekziston)'; } }
async function diagnostics(inst) {
  const s = await status(inst);
  const sys = await systemOf(inst);
  let env = {}; try { env = readEnv(path.join(inst.root, '.env')); } catch { /* none */ }
  const safeEnv = Object.entries(env).map(([k, v]) => k + '=' + (/^(PORT|DB_HOST|DB_PORT|DB_NAME|APP_ORIGIN|NODE_ENV)$/.test(k) ? v : '***')).join('\n');
  const gb = (n) => (n / 1073741824).toFixed(1) + ' GB';
  const lines = [
    'HRSystem Dashboard · diagnostikë', 'Krijuar: ' + new Date().toISOString(), 'Instalimi: ' + inst.name, '',
    '== Sistemi ==', 'Windows ' + os.release() + ' · Node ' + process.version + ' · kompjuteri ' + os.hostname(), 'Sistemi HR: CPU ' + sys.cpu + '% të kompjuterit · RAM ' + Math.round(sys.ram / 1048576) + ' MB (aplikacioni ' + Math.round(sys.appRam / 1048576) + ', databaza ' + Math.round(sys.dbRam / 1048576) + ') · kompjuteri ndezur ' + Math.round(sys.up / 3600) + ' orë',
    'Disku i të dhënave: ' + (sys.disk.data ? gb(sys.disk.data.free) + ' të lira nga ' + gb(sys.disk.data.total) + ' (' + sys.disk.data.path + ')' : '?'), '',
    '== Aplikacioni ==', 'Instaluar: ' + JSON.stringify(s.installed), 'Më i ri në repo: ' + JSON.stringify(s.latest), 'Version i ngjitur: ' + JSON.stringify(s.pinned), 'Shëndeti: ' + JSON.stringify(s.health && { ok: s.health.ok, ms: s.health.ms, database: s.health.database }), 'Aplikacioni ndezur prej: ' + (sys.appSince || '?'), '',
    '== Cilësimet (.env, sekretet të fshehura) ==', safeEnv, '',
    '== Backup-et ==', ...s.backups.map((b) => b.name + ' · ' + Math.round(b.size / 1024) + ' KB · ' + b.time + ' · versioni ' + (b.version || '?') + ' · ' + (b.check ? 'OK' : 'DËMTUAR')),
    'Kopja jashtë PC-së: ' + JSON.stringify(offsiteOf(inst)), 'Automatik: ' + JSON.stringify(autoBackupOf(inst)), '',
    '== Historiku (të fundit) ==', ...(readSettings(inst).history || []).slice(-30).map((h) => new Date(h.at).toISOString() + ' · ' + h.title + ' · ' + (h.ok ? 'OK' : 'GABIM') + ' · ' + (h.detail || '')), '',
    '== Veprimi i fundit ==', ...((jobs.get(inst.id) || { lines: ['-'] }).lines), '',
    '== Gabimet e dashboard-it (të fundit) ==', ...readErrorEntries(20).map((e) => e.at + ' · ' + e.where + ' · ' + e.message), '',
    '== Updater.log (fundi) ==', tailOf(path.join(inst.root, 'Updater.log'), 60), '',
    '== HRSystem-Server.log (fundi) ==', tailOf(path.join(inst.root, 'HRSystem-Server.log'), 60), '',
    '== Dashboard.log (fundi) ==', tailOf(path.join(inst.root, 'Dashboard.log'), 40),
  ];
  return mask(lines.join('\n'));
}

// A new GitHub token also brings the repository it is allowed to read (owner, 2026-10-22): a fine-grained token is made for one repo, so the repo of
// the installation follows it. `list` = the full names the token can see; only the dashboard's own repo is never the program's repo.
function pickRepo(list, current) {
  const candidates = list.filter((n) => !/HRSystem-(Dashboard|Setup)$/i.test(n)); // the dashboard's and the setup's own repos are never the program's
  if (!candidates.length) return { repo: current, changed: false, choices: [] };
  if (candidates.includes(current)) return { repo: current, changed: false, choices: [] };
  if (candidates.length === 1) return { repo: candidates[0], changed: true, choices: [] };
  if (!current) { const best = candidates.find((n) => /\/HRSystem-/i.test(n) && !/-(Template|Test|Setup)$/i.test(n)) || candidates[0]; return { repo: best, changed: true, choices: [] }; } // no repo saved yet: the token decides
  return { repo: current, changed: false, choices: candidates }; // several: the owner's current repo stays, the choices are told
}
async function followTokenRepo(inst, token) {
  try {
    const r = await fetch('https://api.github.com/user/repos?per_page=100&sort=updated', { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'hrsystem-dashboard', Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    const file = path.join(inst.root, 'update.json');
    let upd = {}; try { upd = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none */ }
    if (upd.locked && upd.repo) return { repo: upd.repo, changed: false, choices: [] }; // chosen in the setup: one key for all repos never moves it
    const out = pickRepo((await r.json()).map((x) => x.full_name), upd.repo || '');
    if (out.changed) { fs.writeFileSync(file, JSON.stringify({ ...upd, channel: upd.channel || 'stable', repo: out.repo }, null, 4)); latestCache.delete(inst.id); }
    return out;
  } catch { return null; }
}
// ======================= Alerts (owner, 2026-10-22): an old backup, an address that does not open, a test of a backup, a daily report =======================
const STALE_MS = Number(process.env.HR_STALE_MS) || 48 * 3600 * 1000;      // a backup older than this is an alarm (override only for tests)
// An address that does not open (3 answers in a row, 3 s apart) was an alarm at once in v2.6.0 (it was 5 minutes). v2.6.1: it must stay
// closed for 30 s first, because the shop's internet drops for a few seconds now and then and every drop sent a pair of messages
// (owner, 2026-11-24). HR_ADDR_DOWN_MS changes the wait (tests).
const ADDR_DOWN_MS = process.env.HR_ADDR_DOWN_MS !== undefined && Number.isFinite(Number(process.env.HR_ADDR_DOWN_MS)) ? Number(process.env.HR_ADDR_DOWN_MS) : 30000;
const DAILY_HOUR = Number.isInteger(Number(process.env.HR_DAILY_HOUR)) && process.env.HR_DAILY_HOUR !== undefined ? Number(process.env.HR_DAILY_HOUR) : 8;
const todayKey = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

// 1) The newest backup is too old (or there is none for two days after the installation): once a day.
function staleBackupCheck(inst) {
  if (!inst.data) return;
  const list = listBackups(inst);
  let age = null;
  if (list.length) age = Date.now() - Date.parse(list[0].time);
  else { try { age = Date.now() - fs.statSync(path.join(inst.root, 'current.txt')).birthtimeMs; } catch { /* unknown */ } }
  if (age === null || age <= STALE_MS) return;
  const cur = readSettings(inst), day = todayKey();
  if (cur.lastStaleAlert === day) return;
  cur.lastStaleAlert = day; settingsWrite(inst, cur);
  const days = Math.max(1, Math.floor(age / 86400000));
  const text = list.length ? 'Backup-i i fundit është ' + days + ' ditë i vjetër (' + list[0].name + ').' : 'Nuk ka asnjë backup prej ' + days + ' ditësh.';
  const stopped = (cur.autoBackupLast || {}).result === 'licence';
  notify(inst, 'Backup i vjetër', text + (stopped ? ' ' + BACKUP_STOP : ' Kontrollo Automatik te Veprime.'), 'warn');
  addHistory(inst, { title: 'Backup i vjetër', ok: false, detail: text });
}

// 3) A public address that does not open while the application itself runs (a tunnel or a domain problem): one message at once (after 3 failed answers),
// one more when it is back. Each round asks the address itself (not the 45 s cache of the status page) and refreshes that cache.
const addrWatch = new Map(); // url -> { down, told }
async function addressCheck(inst) {
  const w = watch.get(inst.id);
  if (!w || w.down) { addrWatch.clear(); return; } // the application is down: that has its own message
  // While a job runs, while the app settles after Start / Stop / Restart / a job, and after a Stop, the tunnel answering 502 is expected (QA 2026-11-17).
  const busy = () => { const j = jobs.get(inst.id); return Boolean(j && j.state === 'running') || settling(inst) || Boolean(readSettings(inst).manualStop); };
  if (busy()) return;
  let env = {}; try { env = readEnv(path.join(inst.root, '.env')); } catch { /* none */ }
  const a = await accessOf(inst, env);
  const urls = new Set((a.domains || []).map((d) => d.url));
  for (const k of [...addrWatch.keys()]) if (!urls.has(k)) addrWatch.delete(k);
  for (const d of a.domains || []) {
    const st = addrWatch.get(d.url) || { down: 0, told: false };
    addrWatch.set(d.url, st);
    const name = d.url.replace(/^https?:[/][/]/, '') + (d.temporary ? ' (e përkohshme)' : '');
    const probe = async () => { const ok = await addressOk(d.url, 4000, 6000); domainHealth.set(d.url, { at: Date.now(), ok }); return { ok }; };
    const firstAt = Date.now();
    let res = await probe();
    if (!res.ok && !st.down) res = await confirmed(probe, res);
    if ((watch.get(inst.id) || {}).down || busy()) return; // the application fell, or a job / Stop began meanwhile: not an address problem
    if (!res.ok && !(await appProbe(inst)).ok) return; // the app itself does not answer: the app loop announces that, with the right cause
    const fkey = 'addr:' + d.url;
    if (res.ok) {
      if (st.told) { notify(inst, 'Adresa u kthye', name + ' hapet përsëri.', 'ok'); addHistory(inst, { title: 'Adresa u kthye', ok: true, detail: name }); }
      flapGood(inst, fkey, ADDR_FLAP);
      st.down = 0; st.told = false;
    } else {
      if (!st.down) st.down = firstAt;
      if (st.told || flapOf(inst, fkey).muted) flapBad(inst, fkey);
      if (!st.told && Date.now() - st.down >= ADDR_DOWN_MS && process.uptime() * 1000 >= START_GRACE_MS && flapDecide(inst, fkey, ADDR_FLAP, st.down) === 'send') {
        st.told = true;
        // The temporary trycloudflare address changes by itself now and then: a warning, not an alarm.
        notify(inst, 'Adresa nuk hapet', name + ' nuk hapet nga interneti (u kontrollua 3 herë), edhe pse aplikacioni punon në kompjuter. Stafi nuk mund të hyjë nga telefoni.', d.temporary ? 'warn' : 'critical');
        addHistory(inst, { title: 'Adresa nuk hapet', ok: false, detail: name });
      }
    }
  }
}

// 2) A backup is tested for real: loaded into a temporary database (hrtest_<time>), checked, and the temporary database is dropped.
function mysqlQuery(cfg, sql, db, utf8 = false) { // utf8: text of people (names, messages) comes back as UTF-8, not in the console's code page
  return run(mysqlPath(), [`--user=${cfg.DB_USER}`, '--protocol=TCP', `--host=${cfg.DB_HOST}`, `--port=${cfg.DB_PORT}`, ...(utf8 ? ['--default-character-set=utf8mb4'] : []), '-N', '-B', '-e', sql, ...(db ? [db] : [])], { MYSQL_PWD: cfg.DB_PASSWORD });
}
function runBackupTest(inst, name) {
  needLocal(inst);
  const found = name && listBackups(inst).find((b) => b.name === name);
  if (!found) throw new Error('Backup-i nuk u gjet.');
  return startJob(inst, 'Test backup: ' + found.name, async (add) => {
    const cfg = readEnv(path.join(inst.root, '.env'));
    const stamp = Date.now(), db = 'hrtest_' + stamp;
    const file = path.join(inst.data, 'Backups', `test-${stamp}.tmp.sql`);
    const record = (ok, extra) => { const cur = readSettings(inst); cur.backupTests = { ...(cur.backupTests || {}), [found.name]: { ok, at: new Date().toISOString(), ...extra } }; const keys = Object.keys(cur.backupTests); if (keys.length > 200) for (const k of keys.slice(0, keys.length - 200)) delete cur.backupTests[k]; settingsWrite(inst, cur); };
    let created = false;
    try {
      // Step 1, always: the file itself. Every table of the live database must be in the backup, with its CREATE and (for people) its rows, and the dump must be complete.
      add('1/4 Po kontrollohet skedari: tabelat, rreshtat dhe fundi i tij...');
      const text = fs.readFileSync(path.join(backupDir(inst), found.name), 'utf8');
      const live = (await mysqlQuery(cfg, 'SHOW TABLES', cfg.DB_NAME)).split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
      const missing = live.filter((t) => !text.includes('CREATE TABLE `' + t + '`'));
      if (!live.length) throw new Error('Nuk u lexuan tabelat e databazës aktuale.');
      if (missing.length) throw new Error('Backup-i nuk ka këto tabela: ' + missing.join(', ') + '.');
      if (!text.includes('Dump completed')) throw new Error('Skedari nuk mbaron siç duhet (duket i prerë).');
      const liveUsers = Number(await mysqlQuery(cfg, 'SELECT COUNT(*) FROM `users`', cfg.DB_NAME).catch(() => '0')) || 0;
      if (liveUsers > 0 && !text.includes('INSERT INTO `users`')) throw new Error('Backup-i nuk ka përdorues, ndërsa databaza aktuale ka ' + liveUsers + '.');
      add('   OK: ' + live.length + ' tabela, fundi i skedarit dhe përdoruesit ekzistojnë.');
      // Step 2, when the database user may create a database: the backup is really loaded into a temporary database and counted.
      let real = false, tables = live.length, users = liveUsers;
      try {
        fs.writeFileSync(file, text.replace(/utf8mb4_uca1400_[a-z_]+/g, 'utf8mb4_unicode_ci').replace(/^\s*(CREATE DATABASE|USE)\b.*$/gim, '-- (skipped) $&'));
        add('2/4 Po krijohet një databazë e përkohshme (' + db + ')...');
        await mysqlQuery(cfg, 'CREATE DATABASE `' + db + '` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci');
        created = true;
        add('3/4 Po ngarkohet backup-i në të dhe numërohet...');
        await mysqlRun(inst, cfg, file, add, db);
        tables = Number(await mysqlQuery(cfg, `SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='${db}' AND table_type='BASE TABLE'`));
        users = Number(await mysqlQuery(cfg, 'SELECT COUNT(*) FROM `' + db + '`.users').catch(() => '0')) || 0;
        if (tables < live.length) throw new Error('Backup-i u ngarkua, por ka ' + tables + ' tabela nga ' + live.length + '.');
        real = true;
      } catch (e) {
        if (/Access denied|1044|1142|1227/.test(String(e.message)) && !created) add('   Ngarkimi real nuk u bë: përdoruesi i aplikacionit nuk ka të drejtë të krijojë databazë të përkohshme. Kontrolli i skedarit mbetet i vlefshëm.');
        else throw e;
      }
      record(true, { tables, users, real });
      add('SUKSES: backup-i është i plotë: ' + tables + ' tabela, ' + users + ' përdorues' + (real ? ' (ngarkuar dhe numëruar në një databazë të përkohshme).' : ' (kontroll i skedarit; ngarkimi real nuk ishte i mundur).'));
    } catch (e) {
      record(false, { error: String(e.message).slice(0, 160) });
      throw e;
    } finally {
      if (created) { add('4/4 Po fshihet databaza e përkohshme...'); try { await mysqlQuery(cfg, 'DROP DATABASE IF EXISTS `' + db + '`'); } catch { /* next time */ } }
      fs.rmSync(file, { force: true });
    }
  });
}

// 4) The daily report to the phone (08:00, or the first time after 08:00 that the dashboard runs): what is fine and what is not.
async function dailyReportText(inst) {
  const s = await status(inst);
  const problems = [], lines = [];
  lines.push('Aplikacioni: ' + (s.health.ok ? 'online (' + s.health.ms + ' ms)' : 'FIKUR'));
  if (!s.health.ok) problems.push('aplikacioni është i fikur');
  lines.push('Databaza: ' + (s.health.database === 'connected' ? 'lidhur' : (s.health.database || '-')));
  const b = s.backups[0];
  if (b) {
    const days = Math.floor((Date.now() - Date.parse(b.time)) / 86400000);
    lines.push('Backup i fundit: ' + fmtDateTime(b.time) + (b.version ? ' · versioni ' + b.version : '') + ' · ' + (b.check ? 'OK' : 'DËMTUAR'));
    if (!b.check) problems.push('backup-i i fundit është dëmtuar');
    if (Date.now() - Date.parse(b.time) > STALE_MS) problems.push('backup-i është ' + days + ' ditë i vjetër');
  } else { lines.push('Backup: asnjë'); problems.push('nuk ka asnjë backup'); }
  const d = s.system && s.system.disk && s.system.disk.data;
  if (d && d.total) { const pct = Math.round((100 * d.free) / d.total); lines.push('Disku: ' + pct + '% i lirë (' + (d.free / 1073741824).toFixed(0) + ' GB)'); if (pct < 15) problems.push('pak hapësirë në disk'); }
  const doms = (s.access && s.access.domains) || [];
  if (doms.length) { const open = doms.filter((x) => x.ok).length; lines.push('Adresat: ' + open + ' nga ' + doms.length + ' hapen'); if (open < doms.length) problems.push((doms.length - open) + ' adresë nuk hapet'); }
  lines.push('Versioni: ' + ((s.installed && s.installed.name) || '-') + (s.update ? ' · ka version të ri: ' + (s.latest && s.latest.version) : ''));
  return { level: problems.length ? 'warn' : 'ok', title: 'Raporti i ditës' + (problems.length ? ': KUJDES' : ': gjithçka OK'), message: (problems.length ? 'Kujdes: ' + problems.join(', ') + '.\n' : 'Gjithçka në rregull.\n') + lines.join('\n') };
}
const fmtDateTime = (iso) => { const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return p(d.getDate()) + '.' + p(d.getMonth() + 1) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); };
async function dailyReportCheck(inst) {
  const n = notifyOf(inst);
  if (!n.on || !n.target || !n.daily) return;
  const now = new Date(), cur = readSettings(inst), day = todayKey();
  if (now.getHours() < n.hour || cur.lastDailyReport === day) return;
  cur.lastDailyReport = day; settingsWrite(inst, cur);
  const r = await dailyReportText(inst);
  notify(inst, r.title, r.message, r.level, 'daily');
  addHistory(inst, { title: 'Raporti i ditës u dërgua', ok: true, detail: r.title });
}

// Also by itself: every 10 minutes (and once a minute after the start) the repo the stored token can read is compared with the installation's repo; with exactly one
// repo that is not the installation's own, the installation follows it (a token changed on the PC brings its repo without pressing anything).
async function followStoredToken() {
  for (const inst of instances()) {
    if (!inst.root || !inst.data) continue;
    try {
      const t = await token(inst);
      if (!t) continue;
      const out = await followTokenRepo(inst, t);
      if (out && out.changed) { addHistory(inst, { title: 'Repo i programit ndryshoi', ok: true, detail: out.repo }); notify(inst, 'Repo i programit ndryshoi', 'Tokeni lexon repo-n ' + out.repo + ': instalimi e ndjek.', 'info'); }
    } catch { /* next time */ }
  }
}
setTimeout(() => { followStoredToken().catch(() => {}); }, 60000).unref();
setInterval(() => { followStoredToken().catch(() => {}); }, 600000).unref();

// ---- The application's cache on people's phones and browsers (2.5.0, owner 2026-11-13: "dmth cache te appit me e pastru").
// The dashboard only writes <install folder>\cache-epoch.txt = one integer (Date.now()). From program 1.0.19 the app reads it, puts it in its page,
// and its service worker drops every saved file and takes fresh ones the next time a phone or browser opens the app; nobody is signed out.
// Written to a temporary file in the same folder and renamed, so the app never reads half a number. The path is only inst.root + a fixed name.
const appCacheFile = (inst) => path.join(inst.root, 'cache-epoch.txt');
function appCacheAt(inst) {
  try { const n = Number(fs.readFileSync(appCacheFile(inst), 'utf8').trim()); return Number.isSafeInteger(n) && n > 0 ? n : 0; } catch { return 0; }
}
async function appCacheClear(inst) {
  needLocal(inst);
  const at = Math.max(Date.now(), appCacheAt(inst) + 1); // always a new number, also for two presses in one millisecond
  const file = appCacheFile(inst), tmp = file + '.' + process.pid + '.tmp';
  try {
    fs.writeFileSync(tmp, String(at), 'ascii');
    // The app may be reading the old file at this moment (Windows then refuses the rename for an instant): a few short retries.
    for (let i = 0; ; i++) {
      try { fs.renameSync(tmp, file); break; } catch (e) { if (i >= 9 || !['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e; await new Promise((r) => setTimeout(r, 100)); }
    }
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* gone */ }
    logError('app-cache-clear', e);
    throw new Error('Cache-i i aplikacionit nuk u pastrua: skedari nuk u shkrua.');
  }
  addHistory(inst, { title: 'Cache-i i aplikacionit u pastrua', ok: true, detail: 'Pajisjet e marrin të freskët herën tjetër që hapin aplikacionin' });
  return { ok: true, at };
}

// ======================= The licence (3.5.0) =======================
// RN Admin signs a token for this installation (plan 'year' with an expiry date, or 'life'). The key and the token are rows of the program's own table
// hrsystem_developer_settings (licence_*), the same ones the program reads and writes, so both use one key; the dashboard works them out itself, so it
// also serves a program that is older than the licence. Without a valid licence nothing is updated (program or dashboard); nothing is ever removed or
// rolled back, and updates go on by themselves once the licence is valid again. The token is never logged and never sent to the page; the key is shown
// masked. Both constants are fixed on purpose (the program has the same two in server/core/license-key.mjs): never read from the network or a setting.
const LICENCE_PUBLIC_KEY = '3vC+5GvQsLCu5dCy5q7V9fD7vwHnBPOVWXJkKiawZ/g=';
const LICENCE_URL = 'https://admin.rogestnetwork.com/?rn_license=check';
const LICENCE_STOP = 'Përditësimet janë ndalur: licenca ka skaduar. Kontaktoni Rogest Network.';
const BACKUP_STOP = 'Backup-i automatik është ndalur: licenca nuk është e vlefshme. Kontaktoni Rogest Network.';
const LIC_DAY = 86400000, LIC_WARN = 30, LIC_GRACE = 7, LIC_NO_KEY = 14; // the same days as the program (server/domain/licence.mjs)
const licDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || '');
const licToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Belgrade' }).format(new Date());
const licKey = (v) => { const k = String(v || '').trim().toUpperCase(); return /^HRS(-[A-Z0-9]{4}){3}$/.test(k) ? k : ''; };
const licCache = new Map(); // inst.id -> { at, values }
const licTried = new Map(); // inst.id -> time of the last question to RN Admin that failed
// The signed content of a token, or null when the signature, the installation or a field is not right.
function licenceToken(token, install) {
  const p = String(token || '').split('.');
  if (p.length !== 2 || !p[0] || !p[1] || !install) return null;
  try {
    const body = Buffer.from(p[0], 'base64url');
    const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: Buffer.from(LICENCE_PUBLIC_KEY, 'base64').toString('base64url') }, format: 'jwk' });
    if (!crypto.verify(null, body, key, Buffer.from(p[1], 'base64url'))) return null;
    const d = JSON.parse(body.toString('utf8'));
    if (!d || d.v !== 1 || d.install !== install || !['active', 'revoked'].includes(d.status)) return null;
    return (d.plan === 'year' ? licDate(d.exp) : d.plan === 'life') ? d : null;
  } catch { return null; }
}
function licenceStateOf(lic, today, started) {
  const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / LIC_DAY);
  if (!lic) { const left = licDate(started) ? LIC_NO_KEY - days(started, today) : null; return { state: left === null || left > 0 ? 'warning' : 'readonly', reason: 'missing', daysLeft: left === null ? null : Math.max(0, left) }; }
  if (lic.status === 'revoked') return { state: 'readonly', reason: 'revoked', daysLeft: 0 };
  if (lic.plan === 'life') return { state: 'active', reason: '', daysLeft: null };
  const left = days(today, lic.exp);
  if (left >= 0) return { state: left > LIC_WARN ? 'active' : 'warning', reason: '', daysLeft: left };
  return -left <= LIC_GRACE ? { state: 'grace', reason: 'expired', daysLeft: LIC_GRACE + left } : { state: 'readonly', reason: 'expired', daysLeft: 0 };
}
// Updates: a licence for life, or a yearly one BEFORE its expiry day (the 7 days of the program do not count here).
const licenceUpdates = (lic, today) => !!lic && lic.status === 'active' && (lic.plan === 'life' || lic.exp > today);

async function licenceSql(inst, sql) {
  // A failed command would carry the SQL (and with it the token) in its message: only this text goes on.
  try { return await mysqlQuery(readEnv(path.join(inst.root, '.env')), sql, readEnv(path.join(inst.root, '.env')).DB_NAME, true); } catch { throw new Error('Databaza nuk përgjigjet, provoni prapë.'); }
}
async function licenceValues(inst, fresh) {
  const c = licCache.get(inst.id);
  if (!fresh && c && Date.now() - c.at < 60000) return c.values;
  const out = await licenceSql(inst, "SELECT setting_key, setting_value FROM hrsystem_developer_settings WHERE setting_key LIKE 'licence\\_%'");
  const values = Object.fromEntries(out.split(/\r?\n/).filter(Boolean).map((l) => { const i = l.indexOf('\t'); return [l.slice(8, i), l.slice(i + 1).trim()]; }));
  licCache.set(inst.id, { at: Date.now(), values });
  return values;
}
async function licenceSave(inst, values) {
  const rows = Object.entries(values);
  if (rows.some(([, v]) => !/^[A-Za-z0-9_.:-]*$/.test(v))) throw new Error('Vlerë e pavlefshme.'); // keys, tokens, ids and dates only: nothing to escape
  await licenceSql(inst, 'INSERT INTO hrsystem_developer_settings (setting_key,setting_value) VALUES ' + rows.map(([k, v]) => `('licence_${k}','${v}')`).join(',') + ' ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)');
  licCache.delete(inst.id);
}
// The certificate's fields (3.8.0), signed in the token like the rest. An older answer has none of them: then they stay empty and the page shows no QR
// code. The address must be the public check page, whatever the token says: it becomes a link and a QR code.
const licenceCert = (lic) => ({ certNo: lic && /^[A-Za-z0-9-]{1,40}$/.test(lic.cert_no || '') ? lic.cert_no : '', start: lic && licDate(lic.start) ? lic.start : null,
  certUrl: lic && /^https:\/\/rogestnetwork\.com\/verifiko\/?\?[\w=&-]{1,200}$/.test(lic.cert_url || '') ? lic.cert_url : '' });
// What the page may know.
async function licenceView(inst, fresh) {
  if (!inst.root) return null;
  let v;
  try { v = await licenceValues(inst, fresh); } catch { return { state: 'unknown', reason: '', updates: false, hasKey: null }; }
  const lic = licenceToken(v.token, v.install), today = licToday();
  return { ...licenceStateOf(lic, today, v.started), updates: licenceUpdates(lic, today), hasKey: !!v.key, key: v.key ? v.key.replace(/^HRS-\w{4}-\w{4}/, 'HRS-••••-••••') : '',
    plan: lic ? lic.plan : null, exp: lic && lic.plan === 'year' ? lic.exp : null, company: lic ? lic.company || '' : '', ...licenceCert(lic), checkedAt: v.checked_at || null, error: v.error || '', mobile: mobileAccess(lic, today, v.started) };
}
const licFail = (code, text) => Object.assign(new Error(text), { code });
async function licenceAsk(inst, key, install) {
  let r = null, j = null;
  const env = readEnv(path.join(inst.root, '.env')), seen = Object.keys(readSettings(inst).domainsSeen || {}).sort()[0];
  const host = String(seen || env.APP_ORIGIN || 'localhost').replace(/^https?:\/\//, '').slice(0, 190), i = installed(inst);
  const m = await mobileValues(inst).catch(() => ({})), mobile = m.url && m.url.startsWith('https://') && m.cid ? { url: m.url, cid: m.cid } : null; // as the program sends it
  try {
    r = await fetch(LICENCE_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, install, host, version: (i && i.version) || '', ...(mobile ? { mobile } : {}) }), signal: AbortSignal.timeout(10000) });
    j = await r.json();
  } catch { /* judged below */ }
  if (r && r.status === 401) throw licFail('licence_key_unknown', 'Çelësi nuk ekziston.');
  if (r && r.status === 409) throw licFail('licence_key_bound', 'Ky çelës përdoret në një server tjetër. Kontaktoni Rogest Network.');
  if (r && r.status === 429) throw licFail('licence_rate', 'Shumë kërkesa. Provoni prapë pas pak.');
  if (!r || !r.ok || !j || !j.ok) throw licFail('licence_offline', 'Nuk u lidh me serverin, provoni prapë.');
  const lic = licenceToken(j.token, install);
  if (!lic || lic.key !== key) throw licFail('licence_invalid', 'Përgjigjja e licencës nuk është e vlefshme.');
  // The 6-digit company code of the mobile app comes with the answer and belongs to the id it was asked for; undefined = nothing was said about one.
  const code = mobile && j.mobile_code !== undefined ? (/^\d{6}$/.test(j.mobile_code || '') ? mobile.cid + ':' + j.mobile_code : '') : undefined;
  return { token: j.token, lic, code };
}
const licenceKeep = (inst, key, token, code) => licenceSave(inst, { key, token, checked_at: new Date().toISOString(), error: '', ...(code === undefined ? {} : { mobile_code: code }) });
// A key typed here: kept only when RN Admin answers with a licence that is valid today (as in the program).
async function licenceEnter(inst, typed) {
  const key = licKey(typed);
  if (!key) throw new Error('Çelësi duhet të jetë si HRS-XXXX-XXXX-XXXX.');
  let v = await licenceValues(inst, true);
  if (!/^[0-9a-f-]{36}$/.test(v.install || '')) {
    await licenceSql(inst, `INSERT IGNORE INTO hrsystem_developer_settings (setting_key,setting_value) VALUES ('licence_install','${crypto.randomUUID()}')`);
    v = await licenceValues(inst, true);
  }
  const { token, lic, code } = await licenceAsk(inst, key, v.install);
  if (lic.status === 'revoked') throw new Error('Kjo licencë është anuluar. Kontaktoni Rogest Network.');
  if (lic.plan === 'year' && lic.exp < licToday()) throw new Error('Kjo licencë ka skaduar. Kontaktoni Rogest Network.');
  await licenceKeep(inst, key, token, code);
  return licenceView(inst, true);
}
// Asks again about the stored key. A failure is only noted: the old token, and with it the state, stays.
async function licenceCheck(inst) {
  const v = await licenceValues(inst, true);
  if (!v.key) throw new Error('Nuk ka çelës të licencës.');
  try { const { token, code } = await licenceAsk(inst, v.key, v.install); await licenceKeep(inst, v.key, token, code); licTried.delete(inst.id); }
  catch (e) { licTried.set(inst.id, Date.now()); if (e.code) await licenceSave(inst, { error: e.code }).catch(() => {}); throw e; }
  return licenceView(inst, true);
}
// ---- The mobile app (3.10.0): only here, no longer in the program's own settings. The access is part of the signed licence (the same rule as the program,
// server/domain/licence.mjs mobileAccess); the QR code holds the public address and the Connect ID, both rows of the program's table. The address is found
// by itself (below); the program's developer panel can set another one. Without access the page gets neither the id nor the code.
function mobileAccess(lic, today, started) {
  const unlimited = !!lic && lic.mobile_unlimited === true, until = lic && licDate(lic.mobile_until) ? lic.mobile_until : null;
  return { active: !!lic && lic.mobile_access === true && licenceStateOf(lic, today, started).state !== 'readonly' && (unlimited || (until !== null && today <= until)), until, unlimited };
}
async function mobileValues(inst) {
  const out = await licenceSql(inst, "SELECT setting_key, setting_value FROM hrsystem_developer_settings WHERE setting_key IN ('mobile_connect_id','mobile_base_url','licence_mobile_code')");
  const v = Object.fromEntries(out.split(/\r?\n/).filter(Boolean).map((l) => { const i = l.indexOf('\t'); return [l.slice(0, i), l.slice(i + 1).trim()]; }));
  const cid = /^[a-f0-9]{32}$/.test(v.mobile_connect_id || '') ? v.mobile_connect_id : '', [codeFor, code] = String(v.licence_mobile_code || '').split(':');
  return { cid, url: /^https?:\/\/[^\s\/?#"<>]+$/.test(v.mobile_base_url || '') ? v.mobile_base_url : '', code: cid && codeFor === cid && /^\d{6}$/.test(code || '') ? code : '' };
}
// The logo for the printed sheet, from the program on this PC; without an answer the sheet has only the name.
async function mobileLogo(inst) {
  try {
    const r = await fetch(inst.local + '/api/branding/logo', { signal: AbortSignal.timeout(3000) }), type = String(r.headers.get('content-type') || '').split(';')[0];
    if (!r.ok || !/^image\/(png|jpeg|webp)$/.test(type)) return '';
    const b = Buffer.from(await r.arrayBuffer());
    return b.length && b.length < 3e6 ? 'data:' + type + ';base64,' + b.toString('base64') : '';
  } catch { return ''; }
}
// The public address is found by itself (3.10.1) while none is stored: of the names this installation was opened with from the internet, the one used last
// that really leads to THIS installation (it must answer to the Connect ID). Never a temporary address, and an address already stored is never changed.
const MOBILE_ADDRESS = /^https:\/\/[^\s\/?#"<>]+$/;
const mobileFinding = new Map(); // inst.id -> { at, found }: several questions at once share one search, a search without a result is repeated after 20 s
async function findMobileUrl(inst, cid) {
  const settings = readSettings(inst), seen = settings.domainsSeen || {}, hidden = new Set(settings.domainsHidden || []);
  let origin = '';
  try { origin = normalizeDomain(readEnv(path.join(inst.root, '.env')).APP_ORIGIN); } catch { /* none */ }
  const names = [...Object.keys(seen).sort((a, b) => String(seen[b]).localeCompare(String(seen[a]))), origin];
  for (const url of new Set(names.filter((u) => MOBILE_ADDRESS.test(u) && !hidden.has(u) && !/localhost|127[.]0[.]0[.]1|[.]trycloudflare[.]com$/i.test(u)))) {
    try {
      const r = await fetch(url + '/api/mobile/config?cid=' + cid, { signal: AbortSignal.timeout(5000), cache: 'no-store', redirect: 'error' });
      if (!r.ok || (await r.json()).mobileActive !== true) continue;
      await licenceSql(inst, `INSERT INTO hrsystem_developer_settings (setting_key,setting_value) VALUES ('mobile_base_url','${url.replace(/[^A-Za-z0-9.:\/\[\]-]/g, '')}') ON DUPLICATE KEY UPDATE setting_value=IF(setting_value='',VALUES(setting_value),setting_value)`);
      await licenceCheck(inst).catch(() => {}); // brings the company code for this address
      return true;
    } catch { /* does not open, or is another site: the next name */ }
  }
  return false;
}
function mobileUrlFound(inst, cid) {
  const c = mobileFinding.get(inst.id);
  if (c && Date.now() - c.at < 20000) return c.found;
  const found = findMobileUrl(inst, cid).catch(() => false);
  mobileFinding.set(inst.id, { at: Date.now(), found });
  return found;
}
async function mobileCard(inst) {
  const view = await licenceView(inst, true), access = (view && view.mobile) || { active: false };
  if (!access.active) return { active: false };
  let [v, logo] = await Promise.all([mobileValues(inst), mobileLogo(inst), learnBrand(inst)]); // the firm's name as it is now, not of 10 minutes ago
  if (!v.url && v.cid && (await mobileUrlFound(inst, v.cid))) v = await mobileValues(inst);
  return { ...access, ...v, name: brandNames.get(String(inst.root).toLowerCase()) || inst.name, logo };
}
// "Ndrysho QR": a new id and, with it, a new code; the old ones stop, whoever is signed in stays signed in.
async function mobileChange(inst) {
  if (!(await mobileCard(inst)).active) throw new Error('Aplikacioni mobil nuk është aktiv.');
  await licenceSql(inst, `INSERT INTO hrsystem_developer_settings (setting_key,setting_value) VALUES ('mobile_connect_id','${crypto.randomBytes(16).toString('hex')}') ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)`);
  addHistory(inst, { title: 'Kodi QR i aplikacionit mobil u ndryshua', ok: true, detail: '' });
  await licenceCheck(inst).catch(() => {}); // brings the new code; without internet the next check does
  return mobileCard(inst);
}
// May this installation take an update now? A stored key that no longer allows it is asked about once more first, so a renewal counts at once.
async function licenceAllows(inst) {
  let v = await licenceView(inst, true);
  if (v && !v.updates && v.hasKey && Date.now() - (licTried.get(inst.id) || 0) > 300000) v = await licenceCheck(inst).catch(() => v);
  return !!(v && v.updates);
}
// Has the licence stopped, so that the program is read only (revoked, expired past the 7 days, no key past the 14)? Then the night job makes no
// backup. Anything unclear (the database does not answer) is NOT a stop. The backups already made stay, and a backup by hand still works.
async function licenceStopped(inst) {
  let v = await licenceView(inst, true);
  if (v && v.state === 'readonly' && v.hasKey && Date.now() - (licTried.get(inst.id) || 0) > 300000) v = await licenceCheck(inst).catch(() => v);
  return !!v && v.state === 'readonly';
}
async function needLicence(inst) { if (!(await licenceAllows(inst))) throw new Error(LICENCE_STOP); }
// The installation this dashboard belongs to (on a development PC the first one of the list).
const ownInstance = () => { const all = instances().filter((i) => i.root); return all.find((i) => i.root.toLowerCase() === path.dirname(HERE).toLowerCase()) || all[0] || null; };
// The program asks every 15 minutes and writes the answer into the rows read here, so updates stop and go on with it. This is only the backup
// for a program that is older or does not run: when nobody asked for a day, after a failure again in an hour.
async function licenceDaily() {
  for (const inst of instances()) {
    if (!inst.root) continue;
    const v = await licenceValues(inst, true).catch(() => null);
    if (!v || !v.key || Date.now() - (Date.parse(v.checked_at) || 0) < LIC_DAY || Date.now() - (licTried.get(inst.id) || 0) < 3600000) continue;
    await licenceCheck(inst).catch(() => {});
  }
}
setTimeout(() => { licenceDaily().catch(() => {}); }, 20000).unref();
setInterval(() => { licenceDaily().catch(() => {}); }, 15 * 60000).unref();

async function status(inst) {
  const [h, l] = await Promise.all([health(inst), latestCached(inst)]);
  const i = installed(inst);
  recordVersion(inst);
  const sys = await systemOf(inst);
  const update = updateKindPinned(inst, i, l);
  let env = {};
  try { env = readEnv(path.join(inst.root, '.env')); } catch { /* none */ }
  const tokenSet = !!(await token(inst).catch(() => ''));
  const [access, licence, setupState] = await Promise.all([
    accessOf(inst, env),
    licenceView(inst),
    fetch(inst.local + '/api/setup', { signal: AbortSignal.timeout(5000), cache: 'no-store' }).then((r) => r.json()).catch(() => null),
  ]);
  return { id: inst.id, name: inst.name, licence, url: access_domain_or_local(access, inst), autoBackup: autoBackupOf(inst), autostart: inst.root ? await autostartState(inst).catch(() => []) : [], tokenSet, paths: pathsOf(inst, env), access, ownerMissing: !!(setupState && setupState.ready === true), canUninstall: !!uninstallerOf(inst), pinned: pinOf(inst), database: { name: env.DB_NAME || '', host: env.DB_HOST || '', port: env.DB_PORT || '' }, repo: inst.repo || null, channel: inst.channel || null, local: !!inst.root, note: inst.note || '', health: h, installed: i, latest: l, update, backups: withVersions(inst, listBackups(inst).slice(0, 8)).map((b) => ({ ...b, check: checkBackup(inst, b) })), system: sys, usage: usageOf(inst), history: (readSettings(inst).history || []).slice(-100).reverse(), notify: notifyOf(inst), offsite: offsiteOf(inst), phpmyadmin: inst.root ? pmaStatus(inst) : null, appCacheAt: inst.root ? appCacheAt(inst) : 0, job: jobs.get(inst.id) || null };
}

// ---- Start with Windows (owner, 2026-10-22): the owner can stop or enable the automatic start of each part, or all at once ----
// The application and the dashboard start from Task Scheduler tasks (at logon), MySQL and the Cloudflare tunnel are Windows services. Stopping the
// automatic start does not stop what is running now; it only decides what starts after the next logon / restart of the computer.
const autostartItems = (inst) => [
  { key: 'app', label: 'Aplikacioni', kind: 'task', name: inst.task || 'HRSystem' },
  { key: 'dashboard', label: 'Dashboard-i', kind: 'task', name: 'HRSystem-Dashboard' },
  { key: 'mysql', label: 'Databaza (MySQL)', kind: 'service', name: 'HRSystemMySQL' },
  { key: 'tunnel', label: 'Tuneli Cloudflare', kind: 'service', name: 'cloudflared' },
];
const autostartSeen = new Map(); // inst.id -> { at, list }
async function autostartState(inst, force) {
  const c = autostartSeen.get(inst.id);
  if (!force && c && Date.now() - c.at < 15000) return c.list;
  const items = autostartItems(inst);
  const script = items.map((i) => i.kind === 'task'
    ? `$t = Get-ScheduledTask -TaskName ${q(i.name)} -ErrorAction SilentlyContinue; if ($t) { '${i.key}|1|' + [int](@($t | Where-Object { $_.Settings.Enabled }).Count -gt 0) + '|' + (@($t | ForEach-Object { $_.TaskPath + $_.TaskName + '=' + $_.State + '/' + $_.Settings.Enabled }) -join ',') } else { '${i.key}|0|0|' }`
    : `$s = Get-CimInstance Win32_Service -Filter "Name='${i.name}'" -ErrorAction SilentlyContinue; if ($s) { '${i.key}|1|' + [int]($s.StartMode -ne 'Disabled' -and $s.StartMode -ne 'Manual') } else { '${i.key}|0|0' }`).join('; ');
  let out = '';
  try { out = await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script]); } catch { out = ''; }
  const seen = Object.fromEntries(out.split(/\r?\n/).map((l) => l.trim().split('|')).filter((p) => p.length >= 3).map((p) => [p[0], { exists: p[1] === '1', on: p[2] === '1', detail: p[3] || '' }]));
  const list = items.map((i) => ({ key: i.key, label: i.label, exists: !!(seen[i.key] && seen[i.key].exists), on: !!(seen[i.key] && seen[i.key].on), detail: (seen[i.key] && seen[i.key].detail) || '' }));
  // The application and its database start together (one switch): they are shown as one item; the dashboard and the tunnel are separate.
  const app = list.find((x) => x.key === 'app'), db = list.find((x) => x.key === 'mysql');
  const parts = [app, db].filter((x) => x && x.exists);
  const grouped = [
    { key: 'app', label: 'Aplikacioni + databaza', exists: parts.length > 0, on: parts.length > 0 && parts.every((x) => x.on), detail: parts.map((x) => x.label + (x.on ? ': po' : ': jo')).join(', ') },
    ...list.filter((x) => x.key === 'dashboard' || x.key === 'tunnel'),
  ];
  autostartSeen.set(inst.id, { at: Date.now(), list: grouped });
  return grouped;
}
async function setAutostart(inst, which, on) {
  needLocal(inst);
  const keys = which === 'all' ? ['app', 'mysql', 'dashboard', 'tunnel'] : which === 'app' ? ['app', 'mysql'] : [which];
  const items = autostartItems(inst).filter((i) => keys.includes(i.key));
  if (!items.length) throw new Error('Pjesë e panjohur.');
  const script = items.map((i) => i.kind === 'task'
    ? `if (Get-ScheduledTask -TaskName ${q(i.name)} -ErrorAction SilentlyContinue) { ${on ? 'Enable' : 'Disable'}-ScheduledTask -TaskName ${q(i.name)} | Out-Null }`
    : `if (Get-Service -Name ${q(i.name)} -ErrorAction SilentlyContinue) { Set-Service -Name ${q(i.name)} -StartupType ${on ? 'Automatic' : 'Manual'} }`).join('; ');
  await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', "$ErrorActionPreference = 'Stop'; " + script]);
  autostartSeen.delete(inst.id);
  return autostartState(inst, true);
}

// Self-repair of the start with Windows (owner, 2026-10-23: after a restart of the PC nothing opened because the tasks were missing): once after each start of
// an INSTALLED dashboard, a MISSING task of the application (at start-up, as SYSTEM) or of the dashboard (at sign-in) is created, and the desktop shortcut
// "HRSystem Dashboard" (it runs Dashboard.bat, which starts the dashboard when it is off, so it works at any time) is made when absent. A task that EXISTS but
// is switched off is never touched: that is the owner's choice (Veprime -> Nisja me Windows).
async function repairAutostart(inst) {
  if (!inst.root || !inst.local) return;
  const root = path.resolve(inst.root), launcher = path.join(root, 'start-hrsystem.ps1'), task = inst.task || 'HRSystem';
  const hasLauncher = fs.existsSync(launcher), bat = path.join(root, 'Dashboard.bat');
  const dashCommand = `Set-Location '${HERE.replace(/'/g, "''")}'; & '${process.execPath.replace(/'/g, "''")}' server.mjs *>> '${path.join(root, 'Dashboard.log').replace(/'/g, "''")}'`;
  const script = [
    "$ErrorActionPreference = 'Stop'; $done = @()",
    hasLauncher ? `if (-not (Get-ScheduledTask -TaskName ${q(task)} -ErrorAction SilentlyContinue)) {
  $a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ${q('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + launcher + '"')}
  $t = New-ScheduledTaskTrigger -AtStartup; $p = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
  $s = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
  Register-ScheduledTask -TaskName ${q(task)} -Action $a -Trigger $t -Principal $p -Settings $s -Description 'HRSystem self-hosted server' -Force | Out-Null; $done += 'aplikacioni' }` : '',
    `if (-not (Get-ScheduledTask -TaskName 'HRSystem-Dashboard' -ErrorAction SilentlyContinue)) {
  $me = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $a = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ${q('-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -Command "' + dashCommand + '"')}
  $t = New-ScheduledTaskTrigger -AtLogOn -User $me; $p = New-ScheduledTaskPrincipal -UserId $me -LogonType Interactive -RunLevel Highest
  $s = New-ScheduledTaskSettingsSet -StartWhenAvailable -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero)
  Register-ScheduledTask -TaskName 'HRSystem-Dashboard' -Action $a -Trigger $t -Principal $p -Settings $s -Description 'HRSystem Dashboard' -Force | Out-Null; $done += 'dashboard-i' }`,
    fs.existsSync(bat) ? `$desk = [Environment]::GetFolderPath('Desktop'); $pub = Join-Path $env:PUBLIC 'Desktop'
if (-not (Test-Path (Join-Path $desk 'HRSystem Dashboard.lnk')) -and -not (Test-Path (Join-Path $pub 'HRSystem Dashboard.lnk'))) {
  $w = New-Object -ComObject WScript.Shell; $l = $w.CreateShortcut((Join-Path $desk 'HRSystem Dashboard.lnk')); $l.TargetPath = ${q(bat)}; $l.WorkingDirectory = ${q(root)}; $l.WindowStyle = 7; $l.Description = 'HRSystem Dashboard'; $l.IconLocation = 'shell32.dll,13'; $l.Save(); $done += 'shortcut' }
Get-ChildItem $desk, $pub -Filter 'HRSystem Dashboard.url' -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue` : '',
    "$done -join ','",
  ].filter(Boolean).join('\n');
  try {
    const out = (await run('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', script])).trim();
    if (out) { addHistory(inst, { title: 'Nisja me Windows u rregullua', ok: true, detail: out }); notify(inst, 'Nisja me Windows u rregullua', 'U krijua: ' + out + '. Pas rinisjes së kompjuterit hapet vetë.', 'info'); }
  } catch (e) { logError('Nisja me Windows', e); }
}
setTimeout(() => { if (INSTALLED_EARLY()) for (const inst of instances()) repairAutostart(inst).catch(() => {}); }, 45000).unref();

// ---- Live (owner, 2026-10-22: "100% live") ----
// The page keeps one Server-Sent Events connection (/api/live). While at least one page is open the dashboard takes ONE light pulse every 3 s: a single
// /api/health request to the application per installation (not the 3 samples of the full status), the job (progress and log) and a signature of
// what changes (job, backups, installed version). The pulse goes to every open page; when the signature changes a "changed" event makes the page
// reload the full status at once. With no page open nothing runs, so the application feels no difference.
// The id of what the page is made of (the two files' times): the pulse carries it, and a page that was loaded with another id reloads itself once.
function pageVersion() {
  try { return Math.round(fs.statSync(path.join(HERE, 'server.mjs')).mtimeMs) + '-' + Math.round(fs.statSync(path.join(HERE, 'public', 'index.html')).mtimeMs); } catch { return '0'; }
}
const liveClients = new Set();
const liveLast = new Map(); // inst.id -> signature
let liveTimer = null;
const downSeen = new Map(); // inst.id -> when the application was last found off (an off application is checked every 15 s, not every 3 s)
const pulsePath = new Map(); // inst.id -> '/api/health' for an app without /api/ping
async function pulseOnce() {
  return Promise.all(instances().map(async (inst) => {
    const t0 = performance.now();
    let ok = false, ms = 0, database = null;
    const was = downSeen.get(inst.id);
    if (was && Date.now() - was < 15000) { /* off: not asked again for 15 s */ }
    else {
      // One slow answer (a busy moment of the application or of the PC) is asked once more with a longer wait before the lamp turns red; a refused connection is down at once.
      // Asked with /api/ping (no database) like the watcher does, so the pulse every 3 s never queues on the app's MySQL pool; the database lamp
      // comes from the full status (every 30 s). An older app without /api/ping (404) is asked with /api/health as before.
      let probe = pulsePath.get(inst.id) || '/api/ping';
      for (const wait of [2500, 8000]) {
        try {
          let r = await fetch(inst.local + probe, { signal: AbortSignal.timeout(wait), cache: 'no-store' });
          if (r.status === 404 && probe === '/api/ping') { probe = '/api/health'; pulsePath.set(inst.id, probe); r = await fetch(inst.local + probe, { signal: AbortSignal.timeout(wait), cache: 'no-store' }); }
          const j = await r.json().catch(() => null);
          ok = r.status === 200 && !!j && j.ok === true; ms = Math.max(1, Math.round(performance.now() - t0)); database = (j && j.database) || null;
          // node answers the ping, but the watcher (every 10 s, /api/health) saw the database or the migrations missing: still not OK
          const bad = probe === '/api/ping' && ok ? appAnswerBad.get(inst.id) : null;
          if (bad) { ok = false; database = bad === 'database' ? 'unavailable' : bad === 'migrations' ? 'update-required' : null; }
          break;
        } catch (e) { ok = false; if (!(e && (e.name === 'TimeoutError' || e.name === 'AbortError'))) break; }
      }
      if (ok) downSeen.delete(inst.id); else downSeen.set(inst.id, Date.now());
    }
    const job = jobs.get(inst.id) || null;
    let backups = [];
    try { backups = inst.data ? listBackups(inst) : []; } catch { backups = []; }
    const inst2 = inst.root ? installed(inst) : null;
    const sig = [job && job.state, job && job.ended, backups.length, backups[0] && backups[0].name, inst2 && inst2.name, quickUrlOf(inst)].join('|');
    return { id: inst.id, ok, ms: ok ? ms : 0, database, sig, job: job ? { title: job.title, by: job.by, state: job.state, started: job.started, ended: job.ended || null, lines: job.lines.slice(-80) } : null };
  }));
}
function liveStart() {
  if (liveTimer) return;
  const tick = async () => {
    if (!liveClients.size) { liveTimer = null; return; }
    try {
      const list = await pulseOnce();
      let changed = false;
      for (const p of list) { if (liveLast.has(p.id) && liveLast.get(p.id) !== p.sig) changed = true; liveLast.set(p.id, p.sig); }
      const body = JSON.stringify({ at: new Date().toISOString(), v: pageVersion(), k: BOOT_ID, instances: list.map(({ sig, ...rest }) => rest) });
      for (const res of liveClients) {
        try { res.write('event: pulse\ndata: ' + body + '\n\n'); if (changed) res.write('event: changed\ndata: {}\n\n'); } catch { liveClients.delete(res); }
      }
    } catch { /* next pulse */ }
    liveTimer = setTimeout(tick, 3000);
  };
  liveTimer = setTimeout(tick, 0);
}
setInterval(() => { for (const res of liveClients) { try { res.write(': keep-alive\n\n'); } catch { liveClients.delete(res); } } }, 20000).unref();

const statusShared = { at: 0, promise: null };
const send = (res, code, data, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(typeof data === 'string' ? data : JSON.stringify(data));
};
// The logo (2.7.0, owner 2026-12-05): public/brand/*.svg are the files the page and the sign-in page use (GET /brand/<name>, open before the sign-in
// like the page's own text). The self-update replaces only files that already exist (dashboardDiff) and the Setup zip carries only server.mjs,
// index.html and README.md, so an installed dashboard may not have the folder: then this copy of the same pictures is served. Keep the two equal.
const BRAND_SVG = {
  'mark.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1B2B4B"/><circle cx="22.67" cy="17.49" r="5.15" fill="#FFFFFF"/><path d="M34.36 20.45L44.21 20.45C45 20.45 45.94 20.83 46.67 21.12C48.07 21.69 49.66 22.72 50.46 24.03C52.12 26.76 51.44 30.59 48.85 32.47C47.6 33.38 46.06 33.74 44.56 33.86C44.8 33.57 45.19 33.16 45.4 32.79C46.45 30.98 46.04 28.52 44.35 27.25C43.82 26.86 43 26.46 42.32 26.46L37.4 26.46C36.09 26.46 35.85 27.85 35.59 28.83C35.28 29.99 34.52 33.48 34.04 34.32C33.79 34.78 33.37 35.16 32.9 35.38C32.15 35.73 31.24 35.85 30.44 36.05C28.5 36.53 26.56 36.96 24.61 37.41C19.14 38.65 13.28 39.95 9.75 44.72C9.08 45.64 8.56 46.7 8.06 47.68C8.41 46.06 8.92 44.45 9.39 42.86C9.71 41.81 9.92 40.67 10.4 39.68C12.73 34.92 18.56 32.73 23.43 31.8C24.46 31.6 26.37 31.56 27.16 30.9C27.73 30.42 27.88 29.71 28.09 29.04C28.98 26.2 29.82 22.16 32.84 20.88C33.27 20.7 33.89 20.45 34.36 20.45ZM22.18 31.36C18.69 32.34 15.25 33.48 12.52 35.98C12 36.45 11.51 37.04 11.03 37.52C11.33 35.92 11.86 34.35 12.3 32.77C12.82 30.86 13.28 28.89 13.92 27.02C14.15 26.35 14.47 25.71 14.89 25.15C17.3 21.93 22.78 22.7 23.2 26.49C23.36 27.93 22.62 30 22.18 31.36ZM51.84 25.81C54.54 29.81 54.2 35.68 50.08 38.62C48.99 39.4 47.73 39.81 46.48 40.2C47.43 41.49 48.66 42.65 49.77 43.84C51.95 46.18 54.11 48.53 56.27 50.89C56.34 50.97 56.91 51.56 56.9 51.62C56.86 51.85 56.54 51.68 56.54 51.75L47.92 51.75C47.15 51.75 46.28 51.16 45.78 50.63C45.11 49.92 44.64 48.97 44.09 48.16C43.18 46.83 42.27 45.5 41.31 44.2C40.04 42.48 38.77 40.76 37.44 39.08C36.6 38.01 35.62 36.95 34.95 35.83C37.31 35.25 39.8 34.97 42.23 34.71C43.54 34.58 44.86 34.54 46.16 34.25C49.1 33.59 51.45 31.57 51.89 28.49C52.03 27.52 51.8 26.89 51.8 26.04C51.8 25.98 51.84 25.82 51.84 25.81ZM33.66 35.99C33.51 37.13 31.49 46.17 31.13 46.85C30.8 47.48 30.12 48.13 29.35 48.13L23.72 48.13C23.48 48.13 23.43 48.03 23.25 47.97C23.26 47.91 23.21 47.79 23.21 47.72C23.23 47.47 25.75 38.57 25.88 38.32C25.96 38.15 26.04 38.01 26.19 37.9C26.57 37.58 32.8 36.12 33.66 35.99ZM20.4 39.14C20.21 40.41 17.95 49.34 17.46 50.15C17.02 50.89 16.08 51.74 15.15 51.74L7.49 51.74L7.08 51.65C7.08 51.59 7.02 51.47 7.02 51.4C7.02 50.58 8.12 48.34 8.54 47.57C11.12 42.89 15.29 40.32 20.4 39.14Z" fill="#FFFFFF" stroke="#1B2B4B" stroke-width=".5"/></svg>\n',
  'mark-dark.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#000000"/><circle cx="22.67" cy="17.49" r="5.15" fill="#FFFFFF"/><path d="M34.36 20.45L44.21 20.45C45 20.45 45.94 20.83 46.67 21.12C48.07 21.69 49.66 22.72 50.46 24.03C52.12 26.76 51.44 30.59 48.85 32.47C47.6 33.38 46.06 33.74 44.56 33.86C44.8 33.57 45.19 33.16 45.4 32.79C46.45 30.98 46.04 28.52 44.35 27.25C43.82 26.86 43 26.46 42.32 26.46L37.4 26.46C36.09 26.46 35.85 27.85 35.59 28.83C35.28 29.99 34.52 33.48 34.04 34.32C33.79 34.78 33.37 35.16 32.9 35.38C32.15 35.73 31.24 35.85 30.44 36.05C28.5 36.53 26.56 36.96 24.61 37.41C19.14 38.65 13.28 39.95 9.75 44.72C9.08 45.64 8.56 46.7 8.06 47.68C8.41 46.06 8.92 44.45 9.39 42.86C9.71 41.81 9.92 40.67 10.4 39.68C12.73 34.92 18.56 32.73 23.43 31.8C24.46 31.6 26.37 31.56 27.16 30.9C27.73 30.42 27.88 29.71 28.09 29.04C28.98 26.2 29.82 22.16 32.84 20.88C33.27 20.7 33.89 20.45 34.36 20.45ZM22.18 31.36C18.69 32.34 15.25 33.48 12.52 35.98C12 36.45 11.51 37.04 11.03 37.52C11.33 35.92 11.86 34.35 12.3 32.77C12.82 30.86 13.28 28.89 13.92 27.02C14.15 26.35 14.47 25.71 14.89 25.15C17.3 21.93 22.78 22.7 23.2 26.49C23.36 27.93 22.62 30 22.18 31.36ZM51.84 25.81C54.54 29.81 54.2 35.68 50.08 38.62C48.99 39.4 47.73 39.81 46.48 40.2C47.43 41.49 48.66 42.65 49.77 43.84C51.95 46.18 54.11 48.53 56.27 50.89C56.34 50.97 56.91 51.56 56.9 51.62C56.86 51.85 56.54 51.68 56.54 51.75L47.92 51.75C47.15 51.75 46.28 51.16 45.78 50.63C45.11 49.92 44.64 48.97 44.09 48.16C43.18 46.83 42.27 45.5 41.31 44.2C40.04 42.48 38.77 40.76 37.44 39.08C36.6 38.01 35.62 36.95 34.95 35.83C37.31 35.25 39.8 34.97 42.23 34.71C43.54 34.58 44.86 34.54 46.16 34.25C49.1 33.59 51.45 31.57 51.89 28.49C52.03 27.52 51.8 26.89 51.8 26.04C51.8 25.98 51.84 25.82 51.84 25.81ZM33.66 35.99C33.51 37.13 31.49 46.17 31.13 46.85C30.8 47.48 30.12 48.13 29.35 48.13L23.72 48.13C23.48 48.13 23.43 48.03 23.25 47.97C23.26 47.91 23.21 47.79 23.21 47.72C23.23 47.47 25.75 38.57 25.88 38.32C25.96 38.15 26.04 38.01 26.19 37.9C26.57 37.58 32.8 36.12 33.66 35.99ZM20.4 39.14C20.21 40.41 17.95 49.34 17.46 50.15C17.02 50.89 16.08 51.74 15.15 51.74L7.49 51.74L7.08 51.65C7.08 51.59 7.02 51.47 7.02 51.4C7.02 50.58 8.12 48.34 8.54 47.57C11.12 42.89 15.29 40.32 20.4 39.14Z" fill="#FFFFFF" stroke="#000000" stroke-width=".5"/></svg>\n',
  'favicon.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#1B2B4B"/><circle cx="22.67" cy="17.49" r="5.15" fill="#FFFFFF"/><path d="M34.36 20.45L44.21 20.45C45 20.45 45.94 20.83 46.67 21.12C48.07 21.69 49.66 22.72 50.46 24.03C52.12 26.76 51.44 30.59 48.85 32.47C47.6 33.38 46.06 33.74 44.56 33.86C44.8 33.57 45.19 33.16 45.4 32.79C46.45 30.98 46.04 28.52 44.35 27.25C43.82 26.86 43 26.46 42.32 26.46L37.4 26.46C36.09 26.46 35.85 27.85 35.59 28.83C35.28 29.99 34.52 33.48 34.04 34.32C33.79 34.78 33.37 35.16 32.9 35.38C32.15 35.73 31.24 35.85 30.44 36.05C28.5 36.53 26.56 36.96 24.61 37.41C19.14 38.65 13.28 39.95 9.75 44.72C9.08 45.64 8.56 46.7 8.06 47.68C8.41 46.06 8.92 44.45 9.39 42.86C9.71 41.81 9.92 40.67 10.4 39.68C12.73 34.92 18.56 32.73 23.43 31.8C24.46 31.6 26.37 31.56 27.16 30.9C27.73 30.42 27.88 29.71 28.09 29.04C28.98 26.2 29.82 22.16 32.84 20.88C33.27 20.7 33.89 20.45 34.36 20.45ZM22.18 31.36C18.69 32.34 15.25 33.48 12.52 35.98C12 36.45 11.51 37.04 11.03 37.52C11.33 35.92 11.86 34.35 12.3 32.77C12.82 30.86 13.28 28.89 13.92 27.02C14.15 26.35 14.47 25.71 14.89 25.15C17.3 21.93 22.78 22.7 23.2 26.49C23.36 27.93 22.62 30 22.18 31.36ZM51.84 25.81C54.54 29.81 54.2 35.68 50.08 38.62C48.99 39.4 47.73 39.81 46.48 40.2C47.43 41.49 48.66 42.65 49.77 43.84C51.95 46.18 54.11 48.53 56.27 50.89C56.34 50.97 56.91 51.56 56.9 51.62C56.86 51.85 56.54 51.68 56.54 51.75L47.92 51.75C47.15 51.75 46.28 51.16 45.78 50.63C45.11 49.92 44.64 48.97 44.09 48.16C43.18 46.83 42.27 45.5 41.31 44.2C40.04 42.48 38.77 40.76 37.44 39.08C36.6 38.01 35.62 36.95 34.95 35.83C37.31 35.25 39.8 34.97 42.23 34.71C43.54 34.58 44.86 34.54 46.16 34.25C49.1 33.59 51.45 31.57 51.89 28.49C52.03 27.52 51.8 26.89 51.8 26.04C51.8 25.98 51.84 25.82 51.84 25.81ZM33.66 35.99C33.51 37.13 31.49 46.17 31.13 46.85C30.8 47.48 30.12 48.13 29.35 48.13L23.72 48.13C23.48 48.13 23.43 48.03 23.25 47.97C23.26 47.91 23.21 47.79 23.21 47.72C23.23 47.47 25.75 38.57 25.88 38.32C25.96 38.15 26.04 38.01 26.19 37.9C26.57 37.58 32.8 36.12 33.66 35.99ZM20.4 39.14C20.21 40.41 17.95 49.34 17.46 50.15C17.02 50.89 16.08 51.74 15.15 51.74L7.49 51.74L7.08 51.65C7.08 51.59 7.02 51.47 7.02 51.4C7.02 50.58 8.12 48.34 8.54 47.57C11.12 42.89 15.29 40.32 20.4 39.14Z" fill="#FFFFFF" stroke="#1B2B4B" stroke-width=".5"/></svg>\n',
  'logo.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 238 176" fill="#FFFFFF" fill-rule="evenodd"><circle cx="83.46" cy="19.14" r="17.58"/><path d="M123.33 29.24L156.93 29.24C159.63 29.24 162.83 30.52 165.32 31.52C170.08 33.45 175.52 36.96 178.25 41.44C183.92 50.74 181.6 63.8 172.75 70.24C168.5 73.34 163.24 74.57 158.12 74.96C158.94 74 160.25 72.59 160.99 71.32C164.58 65.13 163.16 56.74 157.4 52.43C155.61 51.08 152.78 49.71 150.48 49.71L133.68 49.71C129.21 49.71 128.41 54.48 127.52 57.8C126.46 61.76 123.88 73.67 122.25 76.54C121.37 78.1 119.95 79.39 118.33 80.14C115.77 81.33 112.67 81.74 109.94 82.43C103.34 84.08 96.71 85.55 90.08 87.06C71.39 91.32 51.43 95.73 39.38 112.02C37.08 115.14 35.33 118.77 33.6 122.09C34.81 116.58 36.54 111.11 38.16 105.67C39.23 102.08 39.95 98.19 41.6 94.81C49.54 78.57 69.44 71.12 86.05 67.93C89.56 67.25 96.07 67.14 98.77 64.86C100.7 63.24 101.21 60.8 101.93 58.52C104.98 48.86 107.85 35.05 118.13 30.71C119.62 30.08 121.71 29.24 123.33 29.24ZM81.77 66.44C69.89 69.8 58.16 73.67 48.83 82.19C47.04 83.82 45.38 85.81 43.76 87.45C44.75 81.99 46.59 76.63 48.06 71.25C49.85 64.73 51.41 58.02 53.62 51.62C54.39 49.37 55.48 47.16 56.91 45.25C65.13 34.28 83.81 36.92 85.25 49.82C85.8 54.73 83.27 61.8 81.77 66.44ZM182.96 47.53C192.17 61.15 191 81.19 176.94 91.22C173.22 93.87 168.92 95.26 164.66 96.6C167.92 100.98 172.1 104.95 175.89 109.01C183.33 116.98 190.68 125.02 198.04 133.06C198.31 133.35 200.25 135.34 200.22 135.54C200.08 136.33 199 135.76 199 135.98L169.59 135.98C166.97 135.98 163.99 134 162.27 132.17C159.99 129.74 158.38 126.5 156.5 123.76C153.41 119.22 150.29 114.66 147.04 110.24C142.71 104.36 138.35 98.5 133.83 92.77C130.96 89.13 127.63 85.52 125.32 81.68C133.38 79.7 141.87 78.74 150.16 77.88C154.64 77.42 159.16 77.31 163.56 76.32C173.62 74.06 181.62 67.17 183.12 56.64C183.58 53.34 182.82 51.2 182.83 48.29C182.83 48.08 182.96 47.53 182.96 47.53ZM120.94 82.24C120.44 86.13 113.54 116.95 112.32 119.27C111.19 121.43 108.86 123.65 106.24 123.65L87.02 123.65C86.21 123.65 86.05 123.32 85.42 123.1C85.45 122.91 85.28 122.49 85.3 122.24C85.36 121.41 93.96 91.02 94.39 90.17C94.66 89.61 94.96 89.13 95.45 88.74C96.77 87.67 118.02 82.69 120.94 82.24ZM75.72 92.98C75.05 97.32 67.34 127.76 65.69 130.52C64.18 133.06 60.98 135.97 57.8 135.97L31.68 135.97L30.26 135.64C30.28 135.46 30.05 135.04 30.05 134.79C30.05 132 33.82 124.34 35.26 121.72C44.04 105.76 58.27 97.01 75.72 92.98Z"/><path d="M8.63 149.26C9.12 149.26 9.18 149.31 9.58 149.52L9.58 157.39L9.73 157.79L17.08 157.79C18.93 157.79 21.37 158.1 23.15 157.8C23.28 157.78 23.56 157.58 23.62 157.58L23.62 149.85L23.88 149.27L31.44 149.27C31.84 149.97 31.76 150.69 31.76 151.55L31.76 173.16L31.49 173.47L23.92 173.47L23.61 173.2L23.61 165.03L23.35 164.39L9.85 164.39L9.58 164.66L9.58 172.91L9.26 173.47L1.69 173.47C1.69 173.44 1.49 173.17 1.47 173.08C1.33 172.48 1.38 149.9 1.47 149.6C1.51 149.46 1.73 149.4 1.73 149.26L8.63 149.26ZM48.23 149.25L48.9 149.26L57.51 149.26C57.61 149.26 57.65 149.42 57.74 149.47C58.17 149.73 58.99 149.74 59.48 149.89C64.07 151.22 66.05 155.17 65.15 159.75C64.87 161.17 64.52 162.32 63.53 163.44C62.4 164.72 60.84 165.3 59.36 165.96C61.08 168.37 64.87 170.74 66.12 173.22L65.82 173.47L56.53 173.47C55.12 172.23 48.98 165.4 48.07 165.08C47.11 164.74 45.15 164.88 44.39 165.44L44.39 172.93L44.13 173.47L36.64 173.47L36.38 173.15L36.38 149.52L36.68 149.25L48.23 149.25ZM90.5 150.22C90.66 150.22 91.2 150.44 91.46 150.48C94.81 151 98.15 153.39 97.65 157.13L95.07 157.16C94.71 156.18 94.55 155 93.63 154.29C91.28 152.48 80.66 151.85 80.16 156.24C80.09 156.83 80.3 157.37 80.62 157.86C83.22 161.89 93.82 157.26 97.51 163.54C98.38 165.03 98.48 166.97 97.98 168.6C95.57 176.5 75.26 175.07 76.92 166.14L79.42 166.08C80.52 168.39 79.67 169.21 82.93 170.19C83.25 170.29 83.89 170.32 84.16 170.49C84.25 170.54 84.27 170.72 84.38 170.72L90.88 170.72C92.73 169.77 95.41 169.36 95.15 166.42C94.56 159.5 79.06 166.13 77.39 157.61C77.09 156.09 77.33 154.49 78.27 153.21C79.51 151.55 81.39 150.88 83.35 150.51C83.61 150.46 84.12 150.22 84.3 150.22L90.5 150.22ZM145 150.2C145.02 150.2 145.51 150.47 145.66 150.5C148.78 151.13 152.13 153.52 151.58 157.1L148.86 157.1C148.63 156.21 148.43 155.22 147.74 154.53C145.63 152.41 135.85 152.08 134.47 155.19C134.12 155.97 134.02 156.78 134.4 157.54C136.87 162.53 151.09 156.3 152.21 165.94C153.24 174.82 138.63 175.09 133.51 171.82C132.31 171.05 131.45 169.79 131 168.47C130.73 167.66 130.63 166.91 130.85 166.09L133.36 166.04C134.06 168.46 134.52 169.4 137.1 170.2C137.32 170.27 138.49 170.72 138.54 170.72L144.66 170.72C144.77 170.72 144.79 170.56 144.88 170.5C145.5 170.13 146.66 170.17 147.71 169.41C148.67 168.71 149.37 167.55 149.18 166.32C148.16 159.65 133.49 166.04 131.33 157.64C130.95 156.18 131.32 154.52 132.21 153.26C133.38 151.59 135.38 150.82 137.32 150.5C137.53 150.47 138.02 150.2 138.12 150.2L145 150.2ZM178.11 150.5C178.54 151.38 178.6 152.54 177.89 153.31L170.09 153.31L169.55 153.57L169.55 172.77L169.46 173.27C168.51 173.53 167.32 173.58 166.45 173.13L166.45 153.85L166.24 153.31L157.99 153.31L157.48 153.22C157.25 152.63 157.01 151.49 157.25 150.81C157.28 150.73 157.49 150.55 157.49 150.5L178.11 150.5ZM199.13 150.5L202.76 150.63C202.92 151.59 203.06 152.54 202.42 153.3L187.57 153.3C187.52 153.35 187.33 153.28 187.23 153.39C187.16 153.47 187.07 158.97 187.17 159.38C187.19 159.46 187.36 159.74 187.36 159.77L200.64 159.77L201.5 160.13C201.65 161.06 201.75 161.84 201.07 162.55L187.65 162.55L187.23 162.67C187.13 164.04 186.9 168.93 187.17 170.08C187.19 170.15 187.34 170.39 187.34 170.4L202.41 170.4L202.98 170.52C203.27 171.51 203.37 172.62 202.67 173.41L184.46 173.41C184.35 173.19 184.22 173.15 184.17 172.88C184 171.93 184.02 151.4 184.16 150.83C184.18 150.75 184.35 150.52 184.35 150.5L199.13 150.5ZM105.36 150.61L114.49 161.33L123.44 150.61L126.97 150.71L115.92 164.06L115.92 170.71C115.92 171.6 115.96 172.47 115.67 173.28C114.69 173.47 113.72 173.57 112.9 173.07L112.9 164.53C112.9 163.28 103.02 152.77 101.66 150.66L105.36 150.61ZM212.18 150.6C213.25 151.79 214.18 153.17 215.15 154.45C216.64 156.42 218.29 158.27 219.81 160.22C220.74 161.41 221.69 162.87 222.85 163.75L233.42 150.6C233.95 150.55 234.76 150.38 235.29 150.55C235.33 150.56 235.52 150.71 235.53 150.71L235.53 173.13C234.91 173.44 233.62 173.65 232.85 173.39C232.76 173.36 232.52 173.13 232.47 173.13L232.47 157.31L232.39 156.89C230.37 158.32 224.62 167.15 223.47 167.83C223.23 167.97 222.8 168 222.52 167.95C221.4 167.77 214.11 157.23 213.46 156.98C213.24 156.89 213.19 157.1 213.12 157.1L213.12 172.92L213.02 173.27C212.06 173.52 210.87 173.57 210.02 173.11L210.02 154.43L210.05 150.69L212.18 150.6ZM44.78 155.7C44.67 155.86 44.5 155.94 44.42 156.12C44.27 156.52 44.26 159.94 44.43 160.32C44.54 160.59 44.89 160.8 45.09 160.98L54.16 160.98C57.3 160.98 58.1 157.37 55.1 155.7L44.78 155.7Z"/></svg>\n',
};
// The fonts of the default look (3.1.0): public/fonts/*.woff2, served like the logo (GET /fonts/<name>, open before the sign-in, fixed names only).
// A dashboard that updated itself has no public/fonts folder (see above): then the same files come from FONT_COPY at the end of this file.
const FONT_NAMES = ['dm-sans-latin.woff2', 'dm-sans-latin-ext.woff2', 'jetbrains-mono-latin.woff2', 'jetbrains-mono-latin-ext.woff2'];
function fontFile(name) {
  if (!FONT_NAMES.includes(name)) return null; // only these names: no path ever comes from the request
  try { return fs.readFileSync(path.join(HERE, 'public', 'fonts', name)); } catch { return Buffer.from(fontCopy(name), 'base64'); }
}
function brandSvg(name) {
  if (!Object.hasOwn(BRAND_SVG, name)) return null; // only these names: no path ever comes from the request
  try { return fs.readFileSync(path.join(HERE, 'public', 'brand', name), 'utf8'); } catch { return BRAND_SVG[name]; }
}

// Online access (v2.2.0) was REMOVED in v2.3.0 (owner, 2026-11-12: "heke mundësinë e lidhjes online të dashboardit, boje veç kështu local"):
// the dashboard answers only 127.0.0.1 / localhost again. The settings file 2.2.0 may have written is deleted at start.
try { fs.rmSync(path.join(HERE, 'online-auth.json'), { force: true }); } catch { /* none */ }

const server = http.createServer(async (req, res) => {
  // Only this machine, only its own page: blocks DNS-rebinding and other sites calling the API (online access was removed in v2.3.0).
  const host = (req.headers.host || '').split(':')[0];
  if (host !== '127.0.0.1' && host !== 'localhost') return send(res, 403, { error: 'forbidden' });
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && url.pathname.startsWith('/brand/')) {
      const svg = brandSvg(url.pathname.slice('/brand/'.length));
      if (svg === null) return send(res, 404, { error: 'not_found' });
      res.writeHead(200, { 'Content-Type': 'image/svg+xml; charset=utf-8', 'Cache-Control': 'max-age=300', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" });
      return res.end(svg);
    }
    if (req.method === 'GET' && url.pathname.startsWith('/fonts/')) {
      const font = fontFile(url.pathname.slice('/fonts/'.length));
      if (!font) return send(res, 404, { error: 'not_found' });
      res.writeHead(200, { 'Content-Type': 'font/woff2', 'Content-Length': font.length, 'Cache-Control': 'max-age=86400', 'X-Content-Type-Options': 'nosniff' });
      return res.end(font);
    }
    if (req.method === 'POST' && url.pathname === '/login') {
      const now = Date.now();
      failures = failures.filter((t) => now - t < 60000);
      if (failures.length >= 5) return send(res, 429, { error: 'too_many' });
      let body = '';
      for await (const c of req) { body += c; if (body.length > 1000) break; }
      let given = '';
      try { given = JSON.parse(body).key; } catch { /* wrong */ }
      if (!sameText(given, LOGIN_KEY)) { failures.push(now); return send(res, 403, { error: 'wrong_key' }); }
      res.writeHead(200, { 'Content-Type': 'application/json', 'Set-Cookie': `mgr=${COOKIE}; HttpOnly; SameSite=Strict; Path=/`, 'Cache-Control': 'no-store' });
      return res.end('{"ok":true}');
    }
    if (!authed(req)) {
      if (req.method === 'GET' && url.pathname === '/') return send(res, 200, LOGIN_HTML, 'text/html');
      return send(res, 401, { error: 'sign_in_required' });
    }
    if (req.method === 'GET' && url.pathname === '/') {
      let page;
      try { page = fs.readFileSync(path.join(HERE, 'public', 'index.html'), 'utf8'); }
      catch (e) {
        // Usually a process without administrator rights in a folder closed to ordinary users: say what to do instead of a raw error.
        return send(res, 500, '<!doctype html><meta charset="utf-8"><body style="font:16px system-ui;padding:24px"><h2>Dashboard-i nuk lexon skedaret e veta</h2><p>' + String(e.code || e.message).replace(/[<>&]/g, '') + '</p><p>Mbylle dhe hape perseri me <b>Dashboard.bat</b> (kerkon Administrator), ose ekzekuto ne PowerShell Administrator:<br><code>icacls C:\\HRSystem\\manager /grant "*S-1-5-32-545:(OI)(CI)RX" /T</code></p></body>', 'text/html');
      }
      return send(res, 200, page.replace('__KEY__', SESSION_KEY).replace('__VER__', pageVersion()).replace('__BOOT__', BOOT_ID), 'text/html');
    }
    if (req.method === 'GET' && url.pathname === '/api/live') {
      if (liveClients.size >= 8) return send(res, 429, { error: 'too_many_pages' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Content-Type-Options': 'nosniff' });
      res.write('retry: 3000\n\n');
      liveClients.add(res);
      req.on('close', () => liveClients.delete(res));
      liveStart();
      return;
    }
    if (req.method === 'GET' && url.pathname === '/api/status') {
      if (!statusShared.promise || Date.now() - statusShared.at > 3000) {
        statusShared.at = Date.now();
        statusShared.promise = (async () => ({ instances: await Promise.all(instances().map(status)), dashboard: await dashboardState().catch(() => null), dashboardRepo: DASH_REPO, dashboardVersion: DASH_VERSION, dashboardNotes: DASH_NOTES, errors: { day: errorsLastDay() }, location: serverLocation(), security: { password: SIGN_IN, env: !!process.env.DASHBOARD_KEY }, at: new Date().toISOString() }))();
        statusShared.promise.catch(() => { statusShared.promise = null; });
      }
      return send(res, 200, await statusShared.promise);
    }
    if (req.method === 'POST' && url.pathname === '/api/backup') {
      if (req.headers['x-manager-key'] !== SESSION_KEY) return send(res, 403, { error: 'forbidden' });
      const inst = find(url.searchParams.get('id'));
      if (!inst) return send(res, 404, { error: 'Instalimi nuk u gjet.' });
      return send(res, 200, await backupAlone(inst));
    }
    if (req.method === 'GET' && url.pathname === '/api/job') {
      return send(res, 200, jobs.get(url.searchParams.get('id')) || null);
    }
    if (req.method === 'GET' && url.pathname === '/api/backup-file') {
      const inst = find(url.searchParams.get('id'));
      const name = url.searchParams.get('name');
      if (!inst || !listBackups(inst).some((b) => b.name === name)) return send(res, 404, { error: 'Skedari nuk u gjet.' });
      const file = path.join(backupDir(inst), name);
      res.writeHead(200, { 'Content-Type': 'application/sql', 'Content-Length': fs.statSync(file).size, 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
      const stream = fs.createReadStream(file);
      stream.on('error', () => res.destroy());
      res.on('error', () => stream.destroy());
      return stream.pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/api/errors') {
      const inst = find(url.searchParams.get('id'));
      if (!inst || !inst.root) return send(res, 404, { error: 'Instalimi nuk u gjet.' });
      const out = errorsOf(inst, String(url.searchParams.get('source') || 'dashboard'), Math.min(1000, Number(url.searchParams.get('limit')) || 300));
      return out ? send(res, 200, out) : send(res, 400, { error: 'Burim i panjohur.' });
    }
    if (req.method === 'GET' && url.pathname === '/api/errors-file') {
      const inst = find(url.searchParams.get('id'));
      if (!inst || !inst.root) return send(res, 404, { error: 'Instalimi nuk u gjet.' });
      const source = String(url.searchParams.get('source') || 'dashboard');
      const text = source === 'dashboard' ? (fs.existsSync(ERR_FILE) ? fs.readFileSync(ERR_FILE, 'utf8') : '') : (LOG_FILES(inst)[source] ? tailText(LOG_FILES(inst)[source], 2097152) : null);
      if (text === null) return send(res, 400, { error: 'Burim i panjohur.' });
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="gabime-${source}.log"`, 'Cache-Control': 'no-store' });
      return res.end(text);
    }
    if (req.method === 'GET' && url.pathname === '/api/bugs') {
      const inst = find(url.searchParams.get('id'));
      if (!inst || !inst.root) return send(res, 404, { error: 'Instalimi nuk u gjet.' });
      try { needLocal(inst); return send(res, 200, await bugsOf(inst)); } catch (e) { logError('Raportet e gabimeve', e); return send(res, 200, { items: [], error: 'Raportet nuk u lexuan: ' + String(e.message).slice(0, 160) }); }
    }
    if (req.method === 'GET' && url.pathname === '/api/tools') {
      if (!find(url.searchParams.get('id'))) return send(res, 404, { error: 'Instalimi nuk u gjet.' });
      const inst = find(url.searchParams.get('id'));
      const info = await toolsInfo();
      const ta = inst ? (readSettings(inst).toolAuto || {}) : {};
      return send(res, 200, { ...info, node: { ...info.node, plan: inst ? planView(plannedOf(inst, 'node')) : null }, cloudflared: { ...info.cloudflared, plan: inst ? planView(plannedOf(inst, 'cloudflared')) : null }, auto: { download: ta.download !== false, install: ta.install !== false, hour: inst ? toolHour(inst) : 3 } });
    }
    if (req.method === 'GET' && url.pathname === '/api/diagnostics') {
      const inst = find(url.searchParams.get('id'));
      if (!inst || !inst.root) return send(res, 404, { error: 'Instalimi nuk u gjet.' });
      const d = new Date(), p2 = (n) => String(n).padStart(2, '0');
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="diagnostika-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}.txt"`, 'Cache-Control': 'no-store' });
      return res.end(await diagnostics(inst));
    }
    if (req.method === 'POST') statusShared.promise = null;
    if (req.method === 'POST' && url.pathname.startsWith('/api/') && url.pathname !== '/api/backup') {
      if (req.headers['x-manager-key'] !== SESSION_KEY) return send(res, 403, { error: 'forbidden' });
      const inst = find(url.searchParams.get('id'));
      if (!inst) return send(res, 404, { error: 'Instalimi nuk u gjet.' });
      if (url.pathname === '/api/open-folder') {
        needLocal(inst);
        const name = url.searchParams.get('name');
        const target = name && listBackups(inst).some((b) => b.name === name) ? path.join(backupDir(inst), name) : null;
        fs.mkdirSync(backupDir(inst), { recursive: true });
        spawn('explorer.exe', target ? ['/select,' + target] : [backupDir(inst)], { detached: true, stdio: 'ignore' }).unref();
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/secrets') {
        // The settings and secrets of this installation, for the "Te dhenat" page (the owner's own computer; POST with the run key, never in /api/status).
        needLocal(inst);
        let env = {};
        try { env = readEnv(path.join(inst.root, '.env')); } catch { /* none */ }
        const items = Object.entries(env).map(([key, value]) => ({ key, value }));
        // 3.0.0 (owner): the GitHub key and the tunnel token are never sent to the page.
        return send(res, 200, { env: items });
      }
      if (url.pathname === '/api/backup-delete') {
        // Only a file that is in the installation's backup list can be deleted (the name is never used as a path).
        needLocal(inst);
        const name = url.searchParams.get('name');
        const found = name && listBackups(inst).find((b) => b.name === name);
        if (!found) return send(res, 404, { error: 'Backup-i nuk u gjet.' });
        fs.unlinkSync(path.join(backupDir(inst), found.name));
        return send(res, 200, { ok: true, left: listBackups(inst).length });
      }
      if (url.pathname === '/api/backup-restore') {
        // Restore = the same import as a dump file, but only from a file in the installation's backup list (it makes a safety backup first).
        needLocal(inst);
        const name = url.searchParams.get('name');
        const found = name && listBackups(inst).find((b) => b.name === name);
        if (!found) return send(res, 404, { error: 'Backup-i nuk u gjet.' });
        return send(res, 200, runImport(inst, found.name, fs.readFileSync(path.join(backupDir(inst), found.name), 'utf8')));
      }
      if (url.pathname === '/api/notify') {
        needLocal(inst);
        let body = ''; for await (const c of req) { body += c; if (body.length > 2000) break; }
        let j = {}; try { j = JSON.parse(body); } catch { /* none */ }
        return send(res, 200, setNotify(inst, j.on, j.target, j.daily, j.hour, j.events));
      }
      if (url.pathname === '/api/notify-test') {
        needLocal(inst);
        const n = notifyOf(inst);
        try { await sendNotify(n.target, composeNote(inst, 'Njoftimet punojnë', 'Ky është një mesazh prove nga dashboard-i.', 'ok')); } catch (e) { return send(res, 400, { error: e.message }); }
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/offsite') {
        needLocal(inst);
        let body = ''; for await (const c of req) { body += c; if (body.length > 2000) break; }
        let j = {}; try { j = JSON.parse(body); } catch { /* none */ }
        if (!j || typeof j !== 'object') j = {};
        try { return send(res, 200, await setOffsite(inst, j)); } catch (e) { return send(res, 400, { error: rnScrub(e.message) }); }
      }
      if (url.pathname === '/api/offsite-sync') {
        needLocal(inst);
        const o = offsiteOf(inst);
        if (o.mode === 'rn' ? !o.rnTokenSet : !o.path) return send(res, 400, { error: o.mode === 'rn' ? 'Lidh fillimisht RN Admin.' : 'Zgjidh fillimisht folderin.' });
        if (offsiteBusy) return send(res, 409, { error: 'Një dërgim është duke u kryer. Provo pas pak.' });
        const r = await syncOffsite(inst, true);
        return r && r.ok === false ? send(res, 400, { error: r.error }) : send(res, 200, r);
      }
      if (url.pathname === '/api/dashboard-password-show') {
        // The current password, for the Settings page (the request is already signed in: with a password set, nobody else reaches this).
        if (!SIGN_IN || process.env.DASHBOARD_KEY) return send(res, 200, { password: null });
        return send(res, 200, { password: LOGIN_KEY });
      }
      if (url.pathname === '/api/dashboard-logout') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'Set-Cookie': 'mgr=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
        return res.end('{"ok":true}');
      }
      if (url.pathname === '/api/dashboard-password') {
        let body = ''; for await (const c of req) { body += c; if (body.length > 1000) break; }
        let j = {}; try { j = JSON.parse(body); } catch { /* none */ }
        // With a password already set, the CURRENT one must be given to change or remove it (5 wrong in a minute lock it for a minute, as the sign-in).
        if (SIGN_IN) {
          const now = Date.now();
          failures = failures.filter((t) => now - t < 60000);
          if (failures.length >= 5) return send(res, 429, { error: 'Shumë provime. Prit një minutë.' });
          if (!sameText(String(j.current || ''), LOGIN_KEY)) { failures.push(now); return send(res, 403, { error: 'Fjalëkalimi aktual nuk është i saktë.' }); }
        }
        try { setDashboardPassword(j.password); } catch (e) { return send(res, 400, { error: e.message }); }
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...(SIGN_IN ? { 'Set-Cookie': `mgr=${COOKIE}; HttpOnly; SameSite=Strict; Path=/` } : { 'Set-Cookie': 'mgr=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' }) });
        return res.end(JSON.stringify({ password: SIGN_IN }));
      }
      if (url.pathname === '/api/errors-clear') { try { fs.rmSync(ERR_FILE, { force: true }); } catch { /* none */ } errCount = { at: 0, n: 0 }; return send(res, 200, { ok: true }); }
      if (url.pathname === '/api/backup-test') { needLocal(inst); return send(res, 200, runBackupTest(inst, url.searchParams.get('name'))); }
      if (url.pathname === '/api/daily-report') {
        // The report now (the same text as the daily one at 08:00): sent to the phone when the notifications are on, and shown here.
        needLocal(inst);
        const r = await dailyReportText(inst);
        const n = notifyOf(inst);
        notify(inst, r.title, r.message, r.level, 'daily');
        return send(res, 200, { title: r.title, message: r.message, sent: !!(n.on && n.target) });
      }
      if (url.pathname === '/api/versions') return send(res, 200, await versionsOf(inst));
      if (url.pathname === '/api/rollback') {
        const to = String(url.searchParams.get('to') || '');
        if (url.searchParams.get('source') === 'repo') { if (!/^\d+\.\d+\.\d+$/.test(to)) return send(res, 400, { error: 'Version i pavlefshëm.' }); const now = installed(inst); if (!now || now.error || cmp(to, now.version) > 0) await needLicence(inst); return send(res, 200, rollbackRepo(inst, to, url.searchParams.get('backup') || '')); }
        return send(res, 200, rollbackLocal(inst, to, url.searchParams.get('backup') || ''));
      }
      if (url.pathname === '/api/app-cache-clear') return send(res, 200, await appCacheClear(inst));
      if (url.pathname === '/api/unpin') { needLocal(inst); savePin(inst, null); latestCache.delete(inst.id); return send(res, 200, { ok: true }); }
      if (url.pathname === '/api/update') { needLocal(inst); await needLicence(inst); return send(res, 200, runUpdate(inst)); }
      if (url.pathname === '/api/licence') { // { key } = save a new key, nothing = ask again about the stored one
        needLocal(inst);
        let body = ''; for await (const c of req) { body += c; if (body.length > 500) break; }
        let j = {}; try { j = JSON.parse(body); } catch { /* none */ }
        return send(res, 200, await (j.key !== undefined ? licenceEnter(inst, j.key) : licenceCheck(inst)));
      }
      if (url.pathname === '/api/mobile') { needLocal(inst); return send(res, 200, await (url.searchParams.get('change') === '1' ? mobileChange(inst) : mobileCard(inst))); }
      if (url.pathname === '/api/autostart') { needLocal(inst); return send(res, 200, { items: await setAutostart(inst, String(url.searchParams.get('item') || 'all'), url.searchParams.get('on') !== '0') }); }
      if (url.pathname === '/api/auto-backup') { needLocal(inst); const q = url.searchParams; return send(res, 200, setAutoBackup(inst, (q.get('backup') ?? q.get('on')) !== '0', q.has('hour') ? Number(q.get('hour')) : undefined, q.has('keep') ? Number(q.get('keep')) : undefined, q.has('update') ? q.get('update') !== '0' : undefined)); }
      if (url.pathname === '/api/dashboard-update') return send(res, 200, await updateDashboard());
      if (url.pathname === '/api/tunnel-remove') return send(res, 200, removeTunnel(inst));
      if (url.pathname === '/api/tool-download') return send(res, 200, toolDownload(inst, String(url.searchParams.get('what') || '')));
      if (url.pathname === '/api/tool-install' || url.pathname === '/api/tool-update') return send(res, 200, toolInstall(inst, String(url.searchParams.get('what') || '')));
      if (url.pathname === '/api/tool-schedule') { const at = url.searchParams.get('at'); return send(res, 200, toolSchedule(inst, String(url.searchParams.get('what') || ''), at === 'none' ? null : at)); }
      if (url.pathname === '/api/tool-auto') {
        needLocal(inst);
        const cur = readSettings(inst); const hh = parseInt(url.searchParams.get('hour'), 10); cur.toolAuto = { download: url.searchParams.get('download') !== '0', install: url.searchParams.get('install') === '1', hour: Number.isInteger(hh) && hh >= 0 && hh <= 23 ? hh : (autoBackupOf(inst).hour + 1) % 24 };
        settingsWrite(inst, cur);
        return send(res, 200, { ...cur.toolAuto, hour: toolHour(inst) });
      }
      if (url.pathname === '/api/tunnel-token') {
        let body = '';
        for await (const c of req) { body += c; if (body.length > 4000) break; }
        let given = '';
        try { given = String(JSON.parse(body).token || ''); } catch { /* wrong body */ }
        return send(res, 200, runTunnel(inst, given));
      }
      if (url.pathname === '/api/address-remove') {
        needLocal(inst);
        const target = String(url.searchParams.get('host') || '');
        if (!/^https:[/][/][A-Za-z0-9.-]+$/.test(target)) return send(res, 400, { error: 'Adresë e pavlefshme.' });
        if (target === quickUrlOf(inst) || target === (readSettings(inst).quickLast || {}).url) { stopQuick(inst); }
        const cur = readSettings(inst);
        if (cur.domainsSeen) delete cur.domainsSeen[target];
        cur.domainsHidden = [...new Set([...(cur.domainsHidden || []), target])].slice(-50); // also hides the one from .env and keeps a still-running name from coming back
        settingsWrite(inst, cur);
        domainHealth.delete(target);
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/quick-tunnel') return send(res, 200, url.searchParams.get('do') === 'stop' ? stopQuick(inst) : await startQuick(inst));
      if (url.pathname === '/api/system') return send(res, 200, await systemAction(inst, url.searchParams.get('do')));
      if (url.pathname === '/api/open') {
        needLocal(inst);
        let env = {};
        try { env = readEnv(path.join(inst.root, '.env')); } catch { /* none */ }
        const entry = pathsOf(inst, env).find((e) => e.key === url.searchParams.get('what'));
        if (!entry) return send(res, 404, { error: 'Shtegu nuk u gjet.' });
        fs.mkdirSync(entry.file ? path.dirname(entry.path) : entry.path, { recursive: true });
        spawn('explorer.exe', entry.file ? ['/select,' + entry.path] : [entry.path], { detached: true, stdio: 'ignore' }).unref();
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/developer-open') {
        // Opens /developer already unlocked: the dashboard sends the SETUP_TOKEN (from .env) to the application on this PC and hands the
        // session cookie to the browser. Cookies ignore the port, so the cookie set for 127.0.0.1 here is also sent to 127.0.0.1:<app port>.
        needLocal(inst);
        const env = readEnv(path.join(inst.root, '.env'));
        if (!env.SETUP_TOKEN) return send(res, 400, { error: 'SETUP_TOKEN mungon te .env.' });
        const port = env.PORT || 3000;
        const base = 'http://127.0.0.1:' + port;
        const r = await fetch(base + '/api/developer/unlock', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify({ token: env.SETUP_TOKEN }), signal: AbortSignal.timeout(8000) });
        if (!r.ok) return send(res, 400, { error: r.status === 429 ? 'Shumë tentativa, provo pas pak.' : 'Aplikacioni nuk e pranoi tokenin (kod ' + r.status + ').' });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Set-Cookie': r.headers.getSetCookie() });
        return res.end(JSON.stringify({ url: base + '/developer' }));
      }
      // phpMyAdmin (2.0.5): open (installs on the first use, as a job) and close.
      if (url.pathname === '/api/phpmyadmin') return send(res, 200, await pmaOpen(inst, String(url.searchParams.get('lang') || '')));
      if (url.pathname === '/api/phpmyadmin-stop') { needLocal(inst); const was = pmaInfo(inst).running; if (was) pmaStop(inst, 'manual'); return send(res, 200, { ok: true, stopped: was }); }
      if (url.pathname === '/api/setup-link') {
        needLocal(inst);
        const env = readEnv(path.join(inst.root, '.env'));
        if (!env.SETUP_TOKEN) return send(res, 400, { error: 'SETUP_TOKEN mungon te .env.' });
        return send(res, 200, { url: 'http://localhost:' + (env.PORT || 3000) + '/setup#token=' + env.SETUP_TOKEN });
      }
      if (url.pathname === '/api/uninstall') {
        needLocal(inst);
        const bat = uninstallerOf(inst);
        if (!bat) return send(res, 400, { error: 'Uninstall.bat nuk u gjet.' });
        // A separate console window: the uninstaller asks its questions there and removes this dashboard too.
        spawn('cmd.exe', ['/c', 'start', 'HRSystem Uninstall', 'cmd.exe', '/c', bat], { detached: true, stdio: 'ignore', windowsHide: false }).unref();
        return send(res, 200, { ok: true });
      }
      if (url.pathname === '/api/import') {
        const chunks = [];
        let size = 0;
        for await (const c of req) { size += c.length; if (size > 300 * 1024 * 1024) return send(res, 413, { error: 'Skedari eshte shume i madh (max 300 MB).' }); chunks.push(c); }
        const name = path.basename(url.searchParams.get('name') || 'databaza.sql');
        if (!/\.sql$/i.test(name)) return send(res, 400, { error: 'Zgjidh nje skedar .sql' });
        return send(res, 200, runImport(inst, name, Buffer.concat(chunks).toString('utf8')));
      }
      if (url.pathname === '/api/sql') {
        const chunks = [];
        let size = 0;
        for await (const c of req) { size += c.length; if (size > 50 * 1024 * 1024) return send(res, 413, { error: 'Skedari eshte shume i madh (max 50 MB).' }); chunks.push(c); }
        const name = path.basename(url.searchParams.get('name') || 'skedar.sql');
        if (!/\.sql$/i.test(name)) return send(res, 400, { error: 'Zgjidh nje skedar .sql' });
        return send(res, 200, runSql(inst, name, Buffer.concat(chunks).toString('utf8')));
      }
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) {
    logError('HTTP ' + req.method + ' ' + (req.url || '').split('?')[0], e);
    return send(res, 400, { error: e.message }); // our own checks throw readable messages: a bad request, not a crash
  }
});

// In an installation (the folder above manager/ has current.txt) the system picks a free port itself. The chosen address is written to
// dashboard-url.txt there: the installer, the shortcut and Dashboard.bat read it. The same port is tried again at the next start
// (so the address stays the same) and if it is taken a new free one is chosen.
const INSTALLED = fs.existsSync(path.join(path.dirname(HERE), 'current.txt'));
const URL_FILE = path.join(path.dirname(HERE), 'dashboard-url.txt');
function savedPort() {
  try { return Number(new URL(fs.readFileSync(URL_FILE, 'utf8').trim()).port) || 0; } catch { return 0; }
}
// The address must stay the same (owner, 2026-10-22: it changed at every start). A random system port (port 0) lies in Windows' dynamic range, which is also
// used by outgoing connections and by the previous process of a self-restart, so it was lost again and again. Now: the saved port if it is in 3500-3599,
// otherwise 3500; a taken port is retried for ~10 s (the old process is still closing), then the next one (3501 ... 3599); only then the system picks one.
function pickPort() { const s = savedPort(); return s >= 3500 && s <= 3599 ? s : 3500; }
function listen(port, tries = 0) {
  const onError = (e) => {
    server.removeListener('listening', onListening); // a failed try must not leave its callback behind (it would run once per try)
    if (e.code === 'EADDRINUSE' && port !== 0 && !PORT_FORCED) {
      if (tries < 10) setTimeout(() => listen(port, tries + 1), 1000);
      else listen(port < 3599 ? port + 1 : 0);
    } else if (e.code === 'EADDRINUSE' && port !== 0) listen(0);
    else { console.error('HRSystem Dashboard: ' + e.message); process.exit(1); }
  };
  const onListening = () => {
    server.removeListener('error', onError);
    const address = `http://127.0.0.1:${server.address().port}`;
    if (INSTALLED) {
      try { fs.writeFileSync(URL_FILE, address); } catch { /* read-only folder */ }
      // The desktop shortcut made by the setup must follow the address, or it opens a port nobody listens on.
      for (const dir of [path.join(process.env.PUBLIC || 'C:\\Users\\Public', 'Desktop'), path.join(process.env.USERPROFILE || '', 'Desktop')]) {
        const file = path.join(dir, 'HRSystem Dashboard.url');
        try { if (fs.existsSync(file)) fs.writeFileSync(file, `[InternetShortcut]\r\nURL=${address}\r\n`); } catch { /* no rights */ }
      }
    }
    console.log(`HRSystem Dashboard: ${address}  (${path.basename(CONFIG)}); sign-in: ${SIGN_IN ? 'on (key file)' : 'off'}`);
  };
  server.once('error', onError);
  server.once('listening', onListening);
  server.listen(port, '127.0.0.1');
}
listen(PORT_FORCED ?? (INSTALLED ? pickPort() : 3700));

// An update of this file (a new dashboard from update/setup) must not leave the old code running: when server.mjs changes on disk the
// dashboard starts itself again (same user and rights, same port) and ends. Checked every 5 s.
const SELF = fileURLToPath(import.meta.url);
let selfStamp = 0;
try { selfStamp = fs.statSync(SELF).mtimeMs; } catch { /* none */ }
setInterval(() => {
  let now = 0;
  try { now = fs.statSync(SELF).mtimeMs; } catch { return; }
  if (!selfStamp || now === selfStamp) return;
  if (anyBusy()) return; // never restart under a running job or backup: looked at again every 5 s, the relaunch follows when it ended
  selfStamp = now;
  const relaunch = () => { startGuard(); try { spawn(process.execPath, [SELF], { cwd: HERE, detached: true, stdio: 'ignore', windowsHide: true }).unref(); } catch { /* stays as it is */ } process.exit(0); };
  const timer = setTimeout(relaunch, 3000);
  server.close(() => { clearTimeout(timer); relaunch(); });
  server.closeAllConnections?.();
}, 5000).unref();

// The fonts again, as text (base64 of public/fonts/*.woff2; keep the two equal). DM Sans: Copyright 2014 The DM Sans Project Authors; JetBrains Mono:
// Copyright 2020 The JetBrains Mono Project Authors; both under the SIL Open Font License 1.1 (https://scripts.sil.org/OFL, public/fonts/OFL.txt).
function fontCopy(name) {
  const FONT_COPY = {
    'dm-sans-latin.woff2': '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',
    'dm-sans-latin-ext.woff2': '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',
    'jetbrains-mono-latin.woff2': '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',
    'jetbrains-mono-latin-ext.woff2': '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',
  };
  return FONT_COPY[name];
}
