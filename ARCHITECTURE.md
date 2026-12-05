# HRSystem Dashboard ("manager") — complete technical reference for Claude

Audience: a future Claude session. Read this whole file before touching anything in `manager/`.
`README.md` (same folder) is the user-facing feature list in Albanian. This file is the engineering truth.
Describes v2.7.0. If you change behaviour, update this file in the same change.

---------------------------------------------------------------------------

## 1. TL;DR

- A **local-only** control panel for the HRSystem installation (PWA + Node server + MySQL) on the Windows PC where it is installed.
- Shows health/speed/backups/versions/logs/errors; can update, back up, restore, roll back, stop/start the app, send phone notifications.
- Two source files do almost everything: `server.mjs` (Node, no dependencies, ~3450 lines) and `public/index.html` (vanilla JS + CSS, ~3400 lines, no build step, no external request).
- Runs elevated, bound to `127.0.0.1`, protected by a per-run key (+ optional password).
- Updates itself every 10 min from the public GitHub repo `rogest-network/HRSystem-Dashboard` with automatic rollback.
- UI languages: Albanian (source), English, Serbian.

### Hard rules (never break)
1. **Local only.** It listens on and answers 127.0.0.1 / localhost only, and is never reachable from the internet (no tunnel route, no online sign-in; an online access of v2.2.0 was removed again in v2.3.0). Never add anything that watches, probes or changes the live site, another site, Cloudflare zone settings, or a database other than its installation's. Probing the installation's *own* public address for the address-down alert is the only outward check.
2. Never type or ask for anyone's passwords. Never print tokens/secrets (they are masked).
3. This repository holds only the dashboard. The program and the Windows setup scripts (setup, update, uninstall, SQL import) have their own repositories.
4. UI text is Albanian (the source); every visible string also gets English and Serbian rows (`TR_LIST`).
5. Stay dependency-free (Node built-ins only) and `127.0.0.1`-only (any other `Host` header = 403).

---------------------------------------------------------------------------

## 2. Where everything lives

| Path / place | What it is |
|---|---|
| a clone of this repository | **Working copy. Edit here.** |
| GitHub `rogest-network/HRSystem-Dashboard`, branch `main` (public) | Published copy: `server.mjs`, `public/index.html`, `public/brand/*.svg` (from v2.7.0), `README.md`, `ARCHITECTURE.md`, `Dashboard.bat` (only the dashboard: no installer scripts; `instances.example.json` stays local) |
| `C:\HRSystem\manager\` | Installed copy (== repo). Self-updates. **Never hand-edit** except when deploying right after a publish (copy the same files). Only files that already exist there are replaced by self-update (new files such as ARCHITECTURE.md are not installed). |
| `C:\HRSystem\` | The installation root: `.env` (DB + secrets), `update.json`, `start-hrsystem.ps1`, `updater.ps1`, `hr-common.ps1`, `sql-import.ps1`, `Uninstall.bat`, `HRSystem-Server.log`, `Updater.log`, `Dashboard.log`, `dashboard-url.txt` (port), `dashboard-settings.json`, `github.token` (DPAPI-encrypted), `releases/`, `current.txt`, `tools\` (v2.0.5, only after the first "Hap databazën": `php\`, `phpmyadmin\`, `phpmyadmin-data\` = installed.json, secret.hex, hrs-config.php, hrs-router.php, sessions\, tmp\, php-errors.log, server.json and signon-token.json while it runs) |
| `C:\HRSystem\dashboard-settings.json` | All dashboard settings/state (section 7). |
| `manager/dashboard-errors.log` | Dashboard's own runtime errors, JSON lines (about 1500 kept). |
| `manager/dashboard.key` | Optional sign-in password (hash). Delete it = no password. |
| `manager/.previous/` | Files kept by the last self-update, for rollback. |
| the Setup repository, `installer/` | Windows setup scripts (`Install.bat`, `installer.ps1`, `wizard.ps1`, `updater.ps1`, `sql-import.ps1`, `uninstall.ps1`, `uninstall-wizard.ps1`, `hr-common.ps1`); the installed ones sit in the installation root. PowerShell 5.1: **a script with non-ASCII text must have a UTF-8 BOM** (wizard/installer/uninstall have it). |

Ports: the installed dashboard has a FIXED port (since 2026-10-22): the saved one if it is in 3500-3599, otherwise 3500; a taken port is retried for ~10 s (the previous process of a self-restart is still closing) and then 3501, 3502 … (a random system port used to be chosen and the address changed at every start). The address is written to `dashboard-url.txt` and to the desktop shortcut. A development copy (not installed) and tests use 3700 (`MANAGER_PORT=3700`). The real app listens on 3000. The test MySQL used by program tests is 3399 (scratchpad datadir, root pw `x`).

---------------------------------------------------------------------------

## 3. Runtime model and security

- Started by Windows (scheduled task / `Dashboard.bat`), **elevated**, listens **only on 127.0.0.1**. A request with any other `Host` header gets 403 (also one that comes through a tunnel with another address). At start an `online-auth.json` left by v2.2.0 is deleted.
- On each start a random `SESSION_KEY` is generated and embedded in the served HTML. Every `POST /api/*` needs header `X-Manager-Key: <SESSION_KEY>` (403 otherwise; the page reloads itself once after a dashboard restart to pick up the new key).
- Plain GETs (status, errors, files lists) need no key. No path comes from the user for file operations: deletes/downloads/opens map a name against an internal list (path traversal returns 404).
- Optional password (`dashboard.key`): login page + session cookie valid while the browser stays open; 5 wrong tries lock for a minute; change requires the current one; "Hiq fjalëkalimin" removes it. `DASHBOARD_KEY` env var also works (cannot be changed from the UI).
- Request bodies are capped (small JSON 2–4 KB; SQL 50 MB; import 300 MB).
- Thrown errors in the router become `400 {error}` and are logged with `logError`.
- **`index.html` is read once at start. After editing the page, restart the server** (a stale page is the #1 false "my change doesn't work").

---------------------------------------------------------------------------

## 4. Backend map (`server.mjs`)

Search the section comments (`// ======`, `// ----`). Order in the file, roughly:

| Section | Key functions | Notes |
|---|---|---|
| Error logs | `logError`, `readErrorEntries`, `errorsLastDay`, `tailText`, `errorsOf`, `LOG_FILES` | UTF-16 logs (PowerShell redirects) are detected by NUL bytes. Sources: `dashboard`, `app`, `updater`, `dashboardlog`. |
| Backups | `backup`, `backupRaw` (mysqldump to `<data>/backups`), `listBackups`, `checkBackup` (ends with mysqldump's closing line), `withVersions` (adds program version + `tested`) | |
| Jobs | `startJob`, `jobs` Map, `runUpdate`, `spawnUpdater` | One job per instance at a time; the page polls `/api/job`; output lines kept (200). |
| Rollback | `versionsOf`, `rollbackRepo` | Go back to an older program version (from repo Releases) or restore a backup (`/api/backup-restore`). |
| Instances/paths | `instances()`, `find(id)`, `needLocal(inst)`, `pathsOf`, `readEnv` | Without `instances.json` one instance is auto-detected from the install root. |
| Settings | `readSettings`, `settingsWrite` | JSON file, read on demand. Never edit by hand while running. |
| Domains/tunnels | `learnDomains`, `normalizeDomain`, `addressCheck`, quick tunnel (hidden cloudflared; `startQuick`), `removeTunnel`, `/api/tunnel-token` | Temporary `*.trycloudflare.com` address changes on every restart; the phone is told the new one. |
| System control | `systemAction(inst, 'start'|'stop'|'restart')` | Stop = scheduled task, then the launcher `start-hrsystem.ps1` (it restarts node after 3 s), then node. Start = the task, else a new launcher. Sets `manualStop` so self-heal stays quiet. |
| Dashboard self-update | `dashboardDiff`, `updateDashboard`, `autoUpdateDashboard`, `gitBlobSha` | Compares GitHub tree blob hashes with local files, downloads changed ones, backs up to `.previous/`, writes `server.mjs` **last** (that restarts it), guard process restores old files if the new dashboard does not answer within 25 s. It never touches the installer scripts in the install root. |
| phpMyAdmin (v2.0.5; health and repair v2.3.0) | `pmaInfo`, `pmaStatus`, `pmaInstall`, `pmaEnsure`, `pmaStart`, `pmaStop`, `pmaOpen`, `pmaWriteIni`, `pmaWriteRunFiles`, `pmaCheckPhp`, `pmaPhpReady`, `pmaVerify`, `pmaFilesOk`, `vcRedistFetch`, `vcRedistInstall`, `pmaCloseData`, `isElevated`, `pmaClearSessions`, `pmaRun` | Section 6 "phpMyAdmin". Tools in `<root>\tools\{php, phpmyadmin, phpmyadmin-data}`; `php.exe -S 127.0.0.1:3510` as a hidden child of the dashboard. |
| Extras | `addHistory` (last 200), notifications, off-PC copy (`syncOffsite`), disk/resources, password, `diagnostics` (one .txt, secrets masked) | |
| Notifications | `notify(inst,title,msg,level)`, `composeNote`, `sendNotify`, `NOTE_LEVELS`, `NOTE_RETRY_MS`, `setNotify`, `notifyOf`, `hourOf` | Levels: critical, error, warn, ok, info. A critical/error message that fails is sent again after 5 s and 20 s (v2.6.0), then `logError`. Target = ntfy topic or https webhook. Title is "<company> · <what>", body ends with time. **Real messages are sent during tests unless `notify.on` is false.** |
| Critical watcher (v2.6.0) | `appWatchTick` / `appWatchOne` every 10 s (`HR_CRIT_MS`), `appProbe`, `confirmed` (2 more tries `HR_CONFIRM_MS` = 3 s apart), `DOWN_TEXT`, `START_GRACE_MS` (90 s after the dashboard starts, `HR_START_GRACE_MS`); the address loop every 20 s (`HR_ADDR_TICK_MS`) runs `addressCheck` | App/database down → `critical` message AT ONCE after 3 failed answers (cause from `/api/health`: no answer = app, 503 `database:'unavailable'` = MySQL, `update-required` = migrations); self-heal restart still after 60 s (not after manual Stop; at most every 10 min). Busy flags stop rounds from overlapping. |
| Watcher | `watchTick` every 30 s | Stale-backup alert, new version, daily report, bug reports, disk. |
| Alerts | `staleBackupCheck` (>36 h, env `HR_STALE_MS`), `addressCheck` (the address itself, not the status cache; 3 failed answers → at once, level critical, warn for the temporary address; `HR_ADDR_DOWN_MS` can add a wait, default 0), `runBackupTest` (loads dump into a temp DB via `mysqlQuery`, checks, drops it), `dailyReportText/Check` (hour = `notify.hour`, default 8, env `HR_DAILY_HOUR`) | The daily report is sent once per day, at the chosen hour or the first time the dashboard runs after it. |
| Autostart | `autostartState`, `setAutostart` | Per part (app, database, tunnel, dashboard) or all. |
| Live | `/api/live` (SSE), `liveClients` | While a page is open, one light pulse every 3 s (app down: every 15 s). |
| Status | `status(inst)` | Builds the big object the page renders; cached 3 s in `statusShared`. |
| Logo (v2.7.0) | `BRAND_SVG`, `brandSvg(name)`, route `GET /brand/<name>` (first route, open before the sign-in like the page) | Three names only (`mark.svg`, `mark-dark.svg`, `favicon.svg`; anything else 404, no path from the request). Reads `public/brand/<name>`; when the folder is missing (an installed dashboard: self-update replaces only files that already exist, the Setup zip carries only server.mjs, index.html, README.md) it serves the copy in `BRAND_SVG`. **Keep `BRAND_SVG` equal to the files.** Headers: `image/svg+xml`, `max-age=300`, nosniff, CSP `default-src 'none'; style-src 'unsafe-inline'`. |
| Router | bottom of file | GET routes first; then `if POST … X-Manager-Key` check; `needLocal` for anything touching the PC. |

### Status object (`GET /api/status`)
`{ instances: [ { id, name, url, health, installed, latest, update, backups[{…, check, tested, versions}], system, usage, history[100], notify{on,target,daily,hour}, offsite, phpmyadmin{installed,installing,version,php,running,port,since,health{state,php,error}}, appCacheAt (v2.5.0: the number in cache-epoch.txt, 0 = never), job, autoBackup, autostart[], tokenSet, paths, access, ownerMissing, canUninstall, pinned, database, repo, channel, local, note } ], dashboard, dashboardRepo, errors{day}, location{ip,country,colo,host,zone}, security{password,env}, at }`

### API routes
GET: `/api/bugs` (v1.8.0), `/api/status`, `/api/live` (SSE), `/api/job`, `/api/tools`, `/api/versions`, `/api/errors?id&source&limit`, `/api/errors-file`, `/api/backup-file` (download), `/api/diagnostics`.
POST (all need the key; `?id=<instance>` selects the instance, 404 if unknown):
`bug-status` (v1.8.0), `phpmyadmin?lang=sq|en|sr` and `phpmyadmin-stop` (v2.0.5), `app-cache-clear` (v2.5.0; no body, returns `{ok, at}`), `backup`, `backup-delete`, `backup-restore`, `backup-test`, `open-folder`, `open`, `import` (SQL backup upload), `sql` (run SQL), `update`, `rollback`, `system?do=start|stop|restart`, `autostart`, `auto-backup`, `github-token`, `secrets`, `setup-link`, `developer-open`, `quick-tunnel`, `tunnel-token`, `tunnel-remove`, `address-remove`, `tool-update`, `unpin`, `notify`, `notify-test`, `daily-report`, `offsite`, `offsite-sync`, `errors-clear`, `dashboard-update`, `dashboard-password`, `dashboard-password-show`, `dashboard-logout`, `uninstall`.

---------------------------------------------------------------------------

## 5. Frontend map (`public/index.html`), as of v2.7.0 (the page of v2.0.6 + the 2.7.0 logo, colours, Regjistrat and Kontrollo)

- Single page. Menu (`SECTIONS`): Kryesore (home), Të dhënat (data), Veprime (actions), Backup-et, Vendndodhja (files), **Regjistrat** (key `records`), Si ta përdorësh (help), Cilësimet (settings).
- **Regjistrat (v2.7.0):** one menu item for four pages that keep their own keys and page functions: `RECORD_TABS` = `log` (Log-u), `errors` (Gabimet), `bugs` (Gabimet e raportuara), `history` (Historiku). `go('records')` opens the last tab (`recordTab()`, localStorage `recTab`, default `log`); `go('errors')` etc. open a tab directly, so every old way in (Ctrl+K, quick actions, bell notices, "Shiko log-un", a stored `section`) still works. `recPage(sub, extra, ...body)` = header "Regjistrat" + `recordTabs(s)` (a `role=tablist`, buttons `#rtab-<key>`, `aria-selected`, roving tabindex, Arrow/Home/End call `go()`; `render()` puts the focus back on the selected tab when it was in the tablist) + a `div.rpanel[role=tabpanel]`. Badges: `recordCounts(s)` = errors of 24 h (`errors.day`) and new bug reports (`bugsNew`); the menu item shows their sum as a red `count bad`. Changing between two record tabs skips the page-enter motion.
- **Kontrollo (v2.7.0):** on Kryesore the main button is "Hap aplikacionin"; `controlMenu()` (a `popover` with `gmenu` items) holds Hap /developer, Restart, Stop, Start. They run through `sysRun(label, action, ask, started)` with the same `confirmAsync` questions as the old buttons; a disabled item shows its reason (`sysWhyOff`: another job runs / already off / already running; /developer without a local address). Veprime keeps its own buttons. An item puts the focus back on "Kontrollo" before its confirmation opens, so cancelling returns there. `popover` (every small menu) focuses the first enabled button; Arrow keys / Home / End move between the enabled buttons, Tab and Escape close it (Tab goes on from its button), focus moving elsewhere closes it, and it closes only once (`closed` guard). Outside Glass a menu takes the look's opaque `--card` (Glass has `--card-solid`; the white fallback was unreadable in Premium / Klasike dark). A redraw that came while a menu was open (`state.pendingRender`, `load(quiet)` waits while `popClose` is set) runs when the menu closes.
- **Brand (v2.7.0):** `brandMark()` = two 36 px `<img>` (`/brand/mark.svg` `.mk-l`, `/brand/mark-dark.svg` `.mk-d`, CSS shows the one of the theme); the side head shows the company name in bold and "Dashboard" under it; the boot screen `#bootlogo` the same at 56 px; favicon `/brand/favicon.svg`. Minimale tokens: light `--accent`/`--g-prim` `#0F172A` (navy buttons), `--brand #F59E0B`, `--brand-ink #B45309` (text/icons on amber), `--brand-soft` (active menu item), `--focus #D97706` (focus ring 3:1), `--chart #D97706` (progress, bars, the network chart), `--link #B45309`, `--muted #5A6880`; dark `--accent #E2E8F0` with `--accent-text #0F172A` (light buttons, navy text: amber stays the accent and is never read as a warning), `--focus`/`--chart #F59E0B`, `--link`/`--brand-ink #FBBF24`. Red badges are fixed `#B91C1C` (dark `#F87171` with navy text) in every look. Measured contrast: section 11, 2.7.0. Glass / Premium / Klasike keep their palettes; only the logo and the new components apply there.
- Pages are functions: `pages.home | data | actions | backup | files | help | settings | errors | bugs | history | log` (the last four are the Regjistrat tabs). `render()` rebuilds the current page from `state.data` (the status object); SSE `/api/live` and a poll refresh it. `load()` re-fetches status.
- Helpers: `el(tag, attrs, ...children)`, `sw(label, checked, onChange)` switch, `item(title, hint, control)`, `pill(kind, text)`, `call(name, query, okMsg)` (POST with key + toast, returns JSON or false), `postJson(name, body)`, `toast(msg, isError)`, `header(title, sub, actions)`, `fmtTime`.
- Persistence in the browser: `localStorage` keys `lang` (`sq|en|sr`, default `sq`), `section` (current page), theme and accessibility options.
- **i18n:** all UI source strings are Albanian. `TR_LIST` rows `[sq, en, sr]` build `TR_EXACT` (whole string) and `TR_FRAG` (fragments). `t(s)` = exact match, else whole-word fragment replacement (regexes with Unicode lookarounds, built once per language by `fragRegexes`) so a fragment never matches inside a longer word. **Every new visible string needs a TR_LIST row. Every message generated by the server (history titles, notification text, job output, error messages) needs one too**, otherwise English/Serbian show a mixed-language line. The Help page has three complete guides in `HELP` (sq/en/sr): update them when a feature changes.
- Accessibility (WCAG 2.2 AA) is a requirement: 44 px targets, strong focus rings, status symbols beside colours, no motion-only cues, pause for live updates, text spacing, forced-colors support. Don't regress it.
- Theme: CSS variables, light/dark/auto; must be usable at 375 px width.

---------------------------------------------------------------------------

## 6. Key flows (how things actually work)

- **Backup:** `/api/backup` → `mysqldump` (`--single-transaction`, utf8mb4) to `<data>/backups/<name>.sql` → `checkBackup` → history entry → optional off-PC copy. Auto backup runs at `autoBackupHour` (default 2), keeps `autoBackupKeep` (7). Failure → error notification + history.
- **Backup test:** creates temp DB, loads the dump, counts tables/users, drops the DB; result stored in `backupTests`, shown as "I provuar".
- **Update of the program:** `runUpdate` → `updater.ps1` (reads `update.json` {repo, channel}; `stable` = newest non-pre-release, `test` = newest incl. pre-releases) → backup, build, migrations, health check, automatic return on failure. Release asset name: `HRSystem-<x>.zip` (the only one accepted since dashboard 2.0.4; was: both accepted).
- **App down (v2.6.0: everything critical is sent at once):** asked every 10 s; a failure is confirmed twice (3 s apart) → `critical` at once ("Aplikacioni u mbyll vetë" / "Aplikacioni: databaza nuk punon" / "... pret përditësimin e databazës"); measured on a sandbox: about 11 s app, 13 s database. Not while a job runs, not for 60 s after a dashboard Start / Stop / Restart or the end of a job (`settle`, `HR_SETTLE_MS`), not after a manual Stop (`manualStop`, written before the stop command), not in the first 90 s of the dashboard. Self-heal only when node gives no answer (a 503 from a running node = database, no restart). Back → "Aplikacioni u kthye" (unless self-heal started it).
- **Self-heal:** app down >1 min and not manually stopped and autostart on → start it, notify.
- **Clear the app's cache (v2.5.0):** `POST /api/app-cache-clear?id=` → `appCacheClear(inst)` (`needLocal`; no job, it is instant): writes `<inst.root>\cache-epoch.txt` = one integer, `max(Date.now(), old + 1)`, plain ASCII digits, through `cache-epoch.txt.<pid>.tmp` in the same folder + `renameSync` (up to 10 tries 100 ms apart on EPERM/EBUSY/EACCES, the app may be reading the old file); a failure deletes the temp file, `logError('app-cache-clear')` and answers 400 "Cache-i i aplikacionit nuk u pastrua: skedari nuk u shkrua.". History "Cache-i i aplikacionit u pastrua" (detail "Pajisjet e marrin të freskët herën tjetër që hapin aplikacionin"); no phone message. CONTRACT with the program (from 1.0.19, built in `Source/` by the program side): the app reads that file, puts the number in its page, and its service worker drops every saved file and fetches fresh ones the next time a phone or browser opens the app; nobody is signed out. Older programs ignore the file. The status sends `appCacheAt` (`appCacheAt(inst)` reads the file; 0 = none). Page: item "Pastro cache-in e aplikacionit" in Veprime › Aplikacioni (button "Pastro cache-in", `confirmAsync`, toast, `load()`), a Ctrl+K action, the hint shows "Pastruar së fundi: <time>" and, when `installed.version` is below 1.0.19 by its first three numbers (1.0.18-b2, 1.0.17-test… count as older; 1.0.19-anything does not), "Vlen nga versioni 1.0.19 i programit.".
- **Address alert:** each learned public domain is requested every 20 s (v2.6.0; was 30 s); 3 failed answers 3 s apart → alert at once (was 5 min; measured about 24 s), back → "Adresa u kthye". Skipped while the app itself is down.
- **Daily report:** composed from health, backup age/test, disk, addresses, version; level ok/warn/error by content.
- **phpMyAdmin (v2.0.5):** `POST /api/phpmyadmin?id=&lang=` → `pmaOpen`. Not installed (`tools\phpmyadmin-data\installed.json` + `tools\php\php.exe` + `tools\phpmyadmin\index.php`) → job "Instalimi i phpMyAdmin" (`pmaInstall`): phpmyadmin.net `home_page/version.json` gives the version and its `php_versions` ("<8.4" today → PHP 8.3); `windows.php.net/downloads/releases/releases.json` (redirects to downloads.php.net/~windows) gives the newest `nts-vs1x-x64` zip of 8.4 or 8.3 with its sha256; phpMyAdmin `…-all-languages.zip` is checked against its `.sha256`; both through `downloadVerified` (a wrong hash = nothing unpacked), unpacked with `System32\tar.exe` (fallback `Expand-Archive`) to `.php-new` / `.phpmyadmin-new`, moved to `tools\php` / `tools\phpmyadmin` (its `setup\` folder deleted), `php.ini` written, `php -v` + `php -m` (mysqli, mbstring, session) checked: exit 0xC0000135 or a vcruntime message = "mungon Microsoft Visual C++ Redistributable 2015-2022 (x64)". It does NOT honour `HR_TOOLS_DRY` (it changes nothing outside `tools\`). Installed → `pmaStart` (port 3510, else 3511-3519; `php.exe -c tools\php\php.ini -S 127.0.0.1:<port> -t tools\phpmyadmin tools\phpmyadmin-data\hrs-router.php`, `spawn` with `windowsHide`, a CHILD: libuv's job object ends it even when the dashboard is killed hard), writes `config.inc.php` (auth_type signon, SignonSession `HRSSignon`, SignonURL/LogoutURL = `hrs-signon.php` on that port, host/port from `.env` (`localhost` → 127.0.0.1), `only_db` = DB_NAME, AllowArbitraryServer false, ShowChgPassword false so nobody changes the app's DB password from there, VersionCheck off, random 32-byte `blowfish_secret` kept in `secret.hex`), `hrs-config.php` (paths of `.env` and of the token file only), `hrs-signon.php` and the router; then a one-time token: `signon-token.json` = {sha256 of the token, exp = now + 60 s, lang}; the page gets `http://127.0.0.1:<port>/hrs-signon.php?t=<token>`. `hrs-signon.php` deletes the token file before it compares (one use; an old token dies when a new one is written), reads DB_* from `.env`, fills `PMA_single_signon_user/_password/_host/_port`, redirects to `index.php?route=/database/structure&db=<DB_NAME>&lang=sq|en|sr@latin`; without a token it shows "Hape nga dashboard-i" (200; also the SignonURL target), a bad/used/expired token = 403 "Lidhja nuk vlen më", `?bye=1` (LogoutURL) ends the signon session. The router (`hrs-router.php`, outside the web root) answers 403 to any Host other than `127.0.0.1:<port>` / `localhost:<port>` (DNS rebinding) and 404 to phpMyAdmin's internal folders (`libraries`, `vendor`, `templates`, `sql`, `doc`, `examples`, `setup`, …), `config.inc.php`, root-level `.json/.lock/.md/…`, dot-paths, `..` and segments ending in a dot or space; the path is cut at "?" by hand (`parse_url` would read `//libraries/x` as a host). Each line php -S prints (one per request) is activity: 30 min without one (`HR_PMA_IDLE_MS` for tests) → `pmaStop(…, 'idle')`. `POST /api/phpmyadmin-stop` → `pmaStop(…, 'manual')`. Stop deletes `server.json`, the token and the PHP session files (the signon session holds the DB password while open, like `.env`). `process.on('exit')` kills it; SIGINT/SIGTERM/SIGBREAK now exit through `process.exit(0)` so that runs; 3 s after a start a `server.json` left behind is checked (the pid's ExecutablePath must be this php.exe) and cleaned. History: "Instalimi i phpMyAdmin" (the job), "phpMyAdmin u hap", "phpMyAdmin u mbyll" (detail: why). Page: `pmaOpen()` in `view()` opens the window at the click (blank, "Po hapet phpMyAdmin..."), on `{installing:true}` polls `/api/job` and asks again when the job ended OK, then sets the window's address. Buttons: Veprime › Databaza (item "phpMyAdmin": open + "Mbylle phpMyAdmin" while it runs), the Databaza card of the Glass/Minimal home, Ctrl+K action. Vendndodhja lists `tools` once it exists.
- **PHP in order (v2.3.0).** "Installed" means it really works. (1) `pmaInfo().installed` needs the record AND the files (`pmaFilesOk`: `php\php.exe`, `php\ext\php_mysqli.dll`, `phpmyadmin\index.php`, `phpmyadmin\vendor\autoload.php`): a folder that lost a part is "not installed", so `pmaEnsure` installs it again. (2) Health: `pmaVerify(inst, {fix, force})` runs `pmaPhpReady` (= `pmaCheckPhp`: `php -v` + the modules) and keeps the answer in `pmaHealth` (6 h when good, 10 min when bad; one check at a time per installation); the status only reads it (`pmaStatus`: the first look is started from there when nothing is known, state `checking`), never waits for it. `phpmyadmin.health` = `{state: 'ok', php: '8.3.36'}` | `{state: 'bad', error}` | `checking` | `unknown`; the 2.3.0 page showed it under the phpMyAdmin item and on Kryesore; the 2.4.0 page (= 2.0.6) does not read it. (3) A missing Visual C++ runtime (exit 0xC0000135 or a vcruntime message; the error carries `vc: true`) is repaired inside `pmaPhpReady`: `vcRedistFetch` downloads `https://aka.ms/vs/17/release/vc_redist.x64.exe` to `tools\downloads` (size cap 200 MB), asks PowerShell `Get-AuthenticodeSignature` and goes on ONLY when the status is `Valid` and the signer's subject has `O=Microsoft Corporation` (otherwise the file is deleted and nothing runs); `vcRedistInstall` runs it `/install /quiet /norestart` (0, 1638, 3010 = fine; 3010 says "restart the computer"), writes the history line "Microsoft Visual C++ u instalua", then PHP is checked again. Not tried again within 6 hours when it did not help (`vcTried`), **never with `HR_TOOLS_DRY=1`** (tests: the plain message stays). (4) Any other reason PHP does not start (a damaged php.exe, a missing module) is repaired by installing again: by `pmaEnsure` (at most once in 6 hours, `pmaRepairAt`; history "phpMyAdmin u riparua"; `installing` is true while it runs) or, at a click, by the same job as the first install. `pmaOpen` checks the health first, so the user gets the real reason instead of "phpMyAdmin nuk u nis". `runCode` no longer throws for a file Windows cannot start (code -1). (5) `pmaCloseData(inst)` (in `pmaInstall` right after the folder is made and in `pmaStart` before the session files and the token are written): when the dashboard is ELEVATED (`isElevated()`: `fltmc.exe` exits 0; asked once per run) it runs `icacls <tools\phpmyadmin-data> /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F`, because the install folder inherits "Authenticated Users: Modify" from C:\ and that folder holds the session file with the database password while phpMyAdmin is open, `secret.hex` and the one-time token. A dashboard that is not elevated (a test copy) skips it (it would lock itself out); a failure is logged once and never blocks phpMyAdmin. The new installer makes the same folder closed by itself; the dashboard covers the installs made before it.

---------------------------------------------------------------------------

## 7. Settings file keys (`dashboard-settings.json`)

`notify {on, target, daily, hour}`, `offsite {path, on}`, `offsiteLast`, `history[]`, `autoUpdate`, `autoUpdateHour`, `autoUpdateLast`, `autoBackup`, `autoBackupHour`, `autoBackupKeep`, `autoBackupLast`, `versionLog[]`, `backupVersions{}`, `backupTests{}`, `pinned`, `domainsSeen{}`, `domainsHidden[]`, `quickLast`, `quickWanted`, `ioDay` / `netDay` (traffic counters), `lastStaleAlert`, `lastDailyReport`, `manualStop`, `bugs {states{<id>:{status,at}}, notifiedAt}` (v1.8.0). Change through the code paths above, not by hand while the dashboard runs.

---------------------------------------------------------------------------

## 8. How to change something (checklist)

1. Edit with the **Edit tool** (or byte-safe writes). Files may contain CRLF and `\\` sequences; shell here-docs/Python text mode have corrupted backslashes and line endings before. After a Python rewrite check `git diff`-style that nothing else moved.
2. New UI text → TR_LIST row (en + sr) and, if it is in a guide, the three `HELP` texts. New server message → TR_LIST row.
3. Syntax checks: `node --check server.mjs`; extract the last `<script>…</script>` of `index.html` to a temp file and `node --check` it.
4. Run a **test dashboard**: in `manager/` run `MANAGER_PORT=3700 node server.mjs` (hidden/background), restart it after every edit. Open it in the Browser pane. Note: a test dashboard needs the real install root to show an instance, otherwise it says "no installation found".
5. UI QA: every page × `sq`/`en`/`sr` × light/dark × phone width (resize_window mobile) ; read the console (no errors) and the Gabimet page; in `en`/`sr` scan the page text for leftover Albanian words.
6. API QA for new routes: no key → 403, bad id → 404, malformed JSON → 400, oversized body → 413/400, never a stack trace to the client.
7. **Tests send real phone notifications** unless `notify.on` is false. Afterwards restore `dashboard-settings.json` (notify on, no fake domains such as `no-such-host.invalid`, no test keys), delete test `dashboard.key`, stop test servers (the dashboard on 3500, `mysqld` on 3399), and confirm the real app on 3000 is up.
8. Never run uninstall / stop / restore / SQL import against the real `C:\HRSystem` while testing; use a sandbox on C:.
9. Update `README.md` (Albanian, features) and this file.
10. Publish: raise `DASH_VERSION`, add a `DASH_NOTES` entry, commit `server.mjs`, `public/index.html`, `public/brand/*.svg`, `README.md`, `ARCHITECTURE.md` to `main` and tag the commit `v<version>`. Installed dashboards take it by themselves within a minute (only files they already have are replaced). Verify: the installed dashboard's `/api/status` shows your new fields.

---------------------------------------------------------------------------

## 9. Gotchas learned the hard way

- Stale page after editing `index.html` (cached at start) → restart the server.
- Stopping "only node" does not stop the app: the launcher restarts it. Always use `systemAction`.
- Windows PowerShell 5.1 + non-ASCII text without BOM = mojibake. Keep BOMs; avoid `&&`, ternaries, `?.` in `.ps1`.
- WMI/CIM hidden-window process starts need correct syntax; the quick tunnel runs hidden (no console windows popping up).
- A comment placed before code on the same line swallows the code; duplicate object keys are silent.
- Fragment translation inside words caused "Application nuk përgjigjet" — fixed with word-boundary regexes; keep exact rows for generated sentences.
- Cookies ignore ports, so the dashboard can hand a session cookie to the app on another 127.0.0.1 port (used by "open developer").
- GitHub token for the installation is fine-grained, Contents read-only, one repo. The dashboard's own repo is public and needs no token.

---------------------------------------------------------------------------

## 10. Not yet verified (be honest in reports)

Real clean install through the wizard on a blank PC, real uninstall, a real phone (layout and notifications on iOS/Android), screen readers (NVDA/VoiceOver), Windows Home vs Pro differences.

---------------------------------------------------------------------------

## 11. Versions

The version is `DASH_VERSION` in `server.mjs`; what each version brought is `DASH_NOTES` (Albanian; the phone gets it after a self-update). Every published version has a git tag `v<version>`: the way back. Keep this file describing the current code, not its history.
