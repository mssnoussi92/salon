# G0a device probe (`tools/gate0-probe/`)

A throwaway, hand-written test page for **Step A** (CTO review M-1, decisions log OD-03). It finds out what each real device can do **before** we build the app: the LG TV browser, the CHiQ TV, the iPhone and the laptop.

- Served at **`/probe/`** by the **production** Caddy site in CT 110 (`http://<salon-address>/probe/` on the LAN and `http://salon/probe/` over Tailscale), from `/srv/salon/probe/`.
- No build step, no toolchain, no imports from the workspace. None of this code is reused in the app.
- **Unused since OD-08** (decisions-log, 2026-12-08): the owner dropped the G0a device sessions, and no agent runs this page.
- Removed before the first production deploy (docs/07 `GZ-09`; since OD-08 it no longer waits for the go/no-go or the iPhone's 8-day storage check): `SALON_PROBE=0` takes the `/probe/` routes and the beacon off the production site (docs/06 §3.9).

## Files

| File | What it is | Deployed? |
|---|---|---|
| `index.html` | The page: one panel per test, big buttons | yes |
| `probe.css` | Styles (TV sizes from 1200 px wide, phone sizes below) | yes |
| `probe.js` | All the logic. **ES5 only**, no `eval`, no inline anything | yes |
| `probe-worker.js` | The dedicated worker for GA-1 / GA-9 (parse and IndexedDB inside a worker). ES5 | yes |
| `vendor/hls.min.js`, `vendor/LICENSE-hls.js.txt` | hls.js **1.7.4** and its Apache-2.0 licence (see the end of this file) | yes |
| `decode-reports.mjs` | Laptop tool: turns the Caddy beacon log back into one JSON per device and run | no |
| `dev-serve.mjs` | Laptop tool: serves this folder locally with the probe CSP and logs beacons | no |
| `README.md` | This file | no |

## What it checks

Each check records pass/fail/values and timings. Where a person must look or listen, the page asks a yes/no question with big buttons.

| Panel | What it records | Check IDs |
|---|---|---|
| (automatic, on load) | User agent, engine version (Chrome/Safari/Firefox, webOS hint, Android and WebView, iOS), screen, viewport, pixel ratio, cores, memory, `canPlayType` and `MediaSource.isTypeSupported` for HLS, H.264/AAC, HEVC (hvc1, hev1, Main10), AV1, AAC, HE-AAC, MP3, AC-3, E-AC-3, DTS, MPEG-TS, Matroska, WebM, AVI; storage APIs, `isSecureContext`, `crypto.subtle`, Clipboard, Media Session, Fullscreen, Worker, ES module support, newer JS built-ins; script errors; CSP violations; page lifecycle events (`visibilitychange`, `pagehide`, `freeze`, …), kept across visits | OD-02 D-7, G0-1, G0-2, G0-3, GA-4, GA-6, M-6 (WebView version from the user agent) |
| Storage after power-off | A marker written on every visit to IndexedDB (`salon-probe`) and localStorage; whether the previous visit's marker survived; a visit history. Optional **storage size test**: writes up to 80 × 1 MB of random bytes to IndexedDB, then deletes them | GA-5, m-12 (b), M-7 criterion 4, G0-3 (8 days) |
| Keys and the Back button | A 2-minute key log (`keydown`/`keyup`: `key`, `code`, `keyCode`, `which`, repeat) plus `popstate`/`hashchange`, with a history trap pushed after a key press. The log survives Back closing the page | G0-1, G0-2, GA-3, M-7 criterion 2 |
| Arabic text | Made-up bilingual names, Arabic digits, diacritics; the owner says whether letters are joined and read right to left. A width heuristic (joined vs. separated letters) and whether `dir="auto"` gives RTL | G0-12, I18N-05, I18N-06 (OD-01) |
| Big lists | A synthetic 5,000-item film list in memory (nothing downloaded): build, `JSON.stringify`, `JSON.parse`, mapping, heap where Chromium reports it; the same parse **in a dedicated worker** plus an IndexedDB round trip inside the worker; then 2,000 real rows to scroll with the remote (render time, time per focus move). If the page dies during the list, the next visit reports it | G0-1 (memory), GA-1, GA-9, M-7 criterion 3 |
| Provider account | `user_info` (status, expiry date, max connections, `active_cons` and whether it exists, allowed formats, trial flag), timed; then `get_short_epg` on one live channel (works, number of entries, base64 titles) | G0-6, G0-13, EPG-01 |
| Playback | One at a time, through the provider's 302: live HLS (`.m3u8`) in the built-in player, live HLS with **hls.js** (MSE, `enableWorker: false`), live `.ts` built-in, an MP4 film, an MKV film, a film from a category matching `مترجم`/`Subtitled`/`Sub`, an episode from a series category matching `English Sub`/`مترجمة`. For each: time to first moving picture, size, duration, `MediaError` code, hls.js errors with HTTP status, `play()` refusals, audio/text/video track lists (kind, language, label), decoded audio bytes (catches "picture but no sound"), dropped frames. Buttons to switch subtitle and audio tracks. Owner questions: picture? sound? subtitles (from the start / only after choosing a track / none)? Full screen (method, result, sizes). "Open in VLC" (iPhone) or "Open in another app" (Android) for films | G0-1, G0-2, G0-3, G0-10, GA-7 (refusals it meets), GA-10, OD-01, M-7 criterion 1, GT-3 |
| Channel change | Channel A started by a press, then after 10 s the page itself stops A and starts B with **no new press**: does B play, with sound? | GA-12, m-12 (c) |
| Account check while playing | While a live channel plays: `user_info` and `get_live_categories` again, then 20 s of watching. Records `active_cons` and whether the picture kept moving. The same "Check account" from a **second device** during this test covers "another address" | GA-11, m-12 (a) |
| Questions about this browser | Any HTTPS warning page; on TVs, presses from Home to the page; on the laptop, Chrome and Edge on both addresses. The page also records that it was opened over plain `http:` at the LAN or tailnet address | GA-13, M-8, m-12 (d), GI-2, M-7 criterion 5 |

### Not covered here (and where it is)
- **A second stream on purpose** (GA-7, G0-5): the page never opens two streams. The laptop's `GZ-03` probes do that. The page still records any refusal it happens to meet: the first error before its one automatic retry, the `MediaError` code and the hls.js HTTP status.
- **CORS on the stream chain** (G0-4): only indirectly (if hls.js plays on a device, CORS worked there). `GZ-03` checks the headers.
- **Category prefixes, codec details in `get_vod_info`, stream ids across accounts** (G0-7, G0-8, G0-9): `GZ-03`.
- **Local names such as one from the FRITZ!Box** (G0-11): not tested. The plan uses the IP address (`DIST-06`).
- **Dynamic `import()`** (GA-2): only a hint (`noModule` support). G0b tests it with the real build.
- **The app's CSP** (GA-6 with the app policy): G0b. Here only the probe's own, stricter CSP is checked.

## Safety rules (how the page behaves)
- **The account** (server address, user name, password) is typed on the device and kept **only in a JavaScript variable** for as long as the page is open. It is never written to storage and never sent in a report. The password field is `type="text"` masked with `-webkit-text-security: disc` (class `masked`, toggled by **Show password**), so browsers don't offer to save it. The key log stops as soon as you leave the Keys panel, and a key typed into any text field is logged only as "typing", never with its `key` or `code`. Every text that goes into a report or onto the screen is redacted: any URL becomes `<url .ext>`, and the host, user name and password become `<host>`, `<user>`, `<pass>`. Tailnet names become `<tailnet-name>`. Reports carry item **ids**, never channel or film names.
- **One stream at a time.** Before every start the page stops the video, removes its `src`, calls `load()`, destroys hls.js, and waits until **1.5 s** after the last stop. A start that fails within 8 s is retried **once**, 3 s later, like the app (PRD §7, "account busy").
- **Never the whole catalogue.** Only `get_*_categories`, then `get_*_streams`/`get_series` **per category** (at most 3 live, 2 subtitled-film plus 6 film, and 2 series categories, stopping as soon as enough items are found), `get_series_info` for one show at a time and `get_short_epg` for one channel. Any list above 5 MB is aborted and skipped. Categories that look adult (`adult`, `xxx`, `18+`, `للكبار`, or `is_adult`) or "All …" are skipped.
- **Its own storage only.** localStorage keys all start with `salon-probe:`; IndexedDB databases are `salon-probe` and `salon-probe-worker`. **Finish and clean up** deletes exactly those, which matters because the production origin will later hold the app's data (`salon-library`, `salon-cache`, `salon-diag`).
- **Strict CSP** (the shared contract): no inline script, no `style` attributes, no `eval` or `new Function`, hls.js with `enableWorker: false`. The only worker is `probe-worker.js`, from `'self'`.
- **Old engines:** `probe.js` and `probe-worker.js` are ES5 (`var`, functions, `XMLHttpRequest`, callbacks), and every API is feature-detected. If `vendor/hls.min.js` fails to load or parse, the page still runs and skips the hls.js test.

## Owner steps

**Before you start**
- Use the **test account**, not the family's. Nobody should watch TV on that account during the test.
- Keep the server address, user name and password at hand. You type them on each device; the page forgets them when it closes.
- If a browser offers to **save the password**, always choose **Never** (or **No**). The password field is a text field masked by CSS, not a real password field, so browsers shouldn't offer it; if one does, saying yes would keep the test account in that browser after the clean-up.
- Time: about 45 minutes per TV, 20 minutes on the iPhone, 15 on the laptop.
- On a TV: arrows move between buttons, OK presses, Back returns to the list.

**LG TV**
1. Open the **Web Browser** app, type `<salon-address>/probe/` and press OK. Add a bookmark, and pin it to the Home screen if the browser offers that.
2. At the top, press **LG TV**.
3. Go down the list in order: **Storage after power-off** (just look), **Keys** (Start, then press every remote button once), **Arabic text** (answer the 3 questions), **Big lists** (1, then 2, scroll, Back, answer), **Provider account** (type the 3 values, **Check account**), **Playback** (**Find test items**, then each test from the top; answer the questions under the picture), **Questions about this browser**.
4. **Send results.** Note the result code shown.
5. Power test: turn the TV off with the remote, wait 1 minute, turn it on, open the bookmark, look at **Storage after power-off**, **Send results**. Then switch it off at the wall socket for 30 seconds, turn it on again, and do the same.
6. **Finish and clean up.**

**CHiQ TV**
- Same steps as the LG, but press **CHiQ TV**. Open the page in a web browser on the CHiQ. If it has none, install **TV Bro** from Google Play (UNVERIFIED that it is listed for this model; if it asks which engine to use, choose the system WebView). A browser built on the TV's own WebView shows what the Salon launcher will get.

**iPhone**
1. Turn **Tailscale** on. In **Safari**, open `http://salon/probe/` (type the `http://`). If Safari shows a warning or doesn't open the page, write that down, then try the address shown for `salon` in the Tailscale app (`http://100.x.y.z/probe/`).
2. **Share → Add to Home Screen**. Close Safari and open **Salon test** from the Home Screen.
3. Press **iPhone**. Do **Storage**, **Arabic text**, **Big lists**, **Provider account**, **Playback**, **Questions**, then **Send results**. If VLC is installed, try **Open in VLC** on a film at the very end: send results first, because it leaves the page.
4. **Second-device check:** while the LG runs **Account check while playing**, open **Provider account** on the iPhone and press **Check account**.
5. Don't open the icon for **8 days**. Then open it from the icon: **Storage after power-off** should say KEPT. **Send results**, then **Finish and clean up**.

**Laptop**
1. In **Chrome**, then in **Edge** (normal settings), open `http://<salon-address>/probe/` and `http://salon/probe/`. Note any warning page.
2. In Chrome, on one of them: press **Laptop**, then do **Provider account**, **Playback** (the hls.js test matters most here) and **Questions** (including the laptop part). **Send results.**
3. **Finish and clean up** on every address and browser you opened (each one keeps its own storage).

## How results come back
1. **Send results** turns the report into JSON, encodes it as base64url, and sends it in parts of at most 1,500 characters:
   `GET /probe/r?dev=<device>&run=<runId>-s<sendNo>&seq=<n>&of=<total>&d=<part>`. `dev` is `lg`, `chiq`, `iphone`, `laptop` or `other`. Each press of Send makes a new `-s<n>`; the newest complete one counts. A failed part is retried 3 times. The page shows a result code such as `LG 20261207-2015-k3x9-s2`.
2. Caddy answers `204` and writes each request, **with** its query string, as one JSON line to `/var/log/caddy/probe-report.log` (headers removed; its own file, not the main log; GI-11).
3. On the laptop:
   ```
   scp 'salon:/var/log/caddy/probe-report*' out/probe/
   node tools/gate0-probe/decode-reports.mjs out/probe/probe-report*
   ```
   The decoder reads plain and gzipped (rotated) logs, keeps only `/probe/r` lines, skips step 7's self-test (`dev=salon-selftest`), checks every part (`dev`, `run`, `seq`, `of`, `d` ≤ 1,500 base64url characters), joins the parts of each `dev` + `run`, decodes and validates the JSON (`schema` `salon-probe/1`, matching `dev` and `run`), masks anything that still looks like a URL, a tailnet name or a credential, and writes **`docs/09-gate0-results/raw/<dev>-<run>.json`** (`--out <dir>` to change; `--dry-run` to only print). It prints a block per run, incomplete runs with their missing parts, and a "latest per device" table.

### Report format (`schema: "salon-probe/1"`)
`probe` (page version), `dev`, `runId`, `sendNo`, `startedAt`, `sentAt`, `page` (protocol, origin kind: `lan-ip`, `tailnet-name`, …), `facts`, `back` (trap pushes, popstates, Back keydowns), `lifecycle` (`now`, `previous`), `storage` (`ls`, `idb`, `history`, `quota`), `worker`, `keys` (sessions with entries and a summary), `keysPrevious`, `lists`, `arabic`, `provider` (`account`, `checks`, `epg`, `calls` with action, ms, status, bytes, items; `categories` counts; `found`), `playback` (one record per attempt: test, leg, item id, extension, engine, marks in ms, result, error, tracks, answers, …), `external`, `fullscreen`, `answers`, `errors`, `csp`.

## Try it on the laptop
```
node tools/gate0-probe/dev-serve.mjs --port 8099          # http://127.0.0.1:8099/probe/
node tools/gate0-probe/decode-reports.mjs --out /tmp/probe-out out/probe/dev-probe-report.log
```
`dev-serve.mjs` serves this folder at `/probe/` with the exact probe CSP, `Referrer-Policy`, `nosniff` and `no-cache`. It never serves `.mjs`, `.md` or dot files. It answers `/probe/r` with `204` and appends Caddy-shaped JSON lines to `out/probe/dev-probe-report.log` (`--log` to change). Use `--host 0.0.0.0` to try it from another device on the LAN, if the laptop's firewall allows it. The provider's `player_api.php` sends `Access-Control-Allow-Origin: *`, so the account check also works from `127.0.0.1`.

## Before deploying a change
```
node --check tools/gate0-probe/probe.js && node --check tools/gate0-probe/probe-worker.js
pnpm dlx acorn@8.19.0 --ecma5 --silent tools/gate0-probe/probe.js tools/gate0-probe/probe-worker.js
grep -nP '[^\x00-\x7F]' tools/gate0-probe/probe.js     # must print nothing: write Arabic as \uXXXX
```
Deploy (docs/06 §5.2), keeping the laptop-only files out:
```
rsync -a --delete --exclude '*.mjs' --exclude '*.md' tools/gate0-probe/ salon:/srv/salon/probe/
curl -sI http://<salon-address>/probe/ | grep -i content-security-policy
```

## Vendored hls.js
- **Version 1.7.4**, published 2026-10-28: the newest 1.x release at least 14 days old on 2026-12-07, and the version pinned for v0.1 in `docs/toolchain-lock.md`, so the device test covers what v0.1 ships.
- Source: `npm pack hls.js@1.7.4` (tarball sha1 `1857f0cf1b849da5d7ea86b42bce8a321bf912de`, as published in the registry), files `dist/hls.min.js` and `LICENSE`, copied unchanged.
- sha256: `hls.min.js` `cfc70cc9e9fc63d071919e087670abc760c8fd1bc889b88588026e4d22193bbe`; `LICENSE-hls.js.txt` `ca8773cf798c7ed997d4dd7c8e23c348699f8d5b7462636694cc14de6cda12db`.
- Checked: it parses as ES5 and contains no `eval` or `new Function`.
- To update: `pnpm view hls.js time --json`, pick the newest 1.x at least 14 days old, `npm pack hls.js@<v>` in a temporary folder outside the repository, copy `package/dist/hls.min.js` and `package/LICENSE`, update the lines above.

## Known limits (UNVERIFIED)
- The Chrome-version-to-webOS table (`79` → webOS 6, `87` → webOS 22, …) is a hint from LG's published engine list, not read from the TV.
- The Arabic width heuristic (`arabic.ratio`, `shapingLikely`) is a hint; the owner's answer decides G0-12.
- On iOS, Safari may report a frozen OS version in the user agent; use the Safari version (`engine.safari`) for the engine.
- On the CHiQ, a browser's results stand for the launcher's WebView only if the browser uses the system WebView (`androidWebView: true`, `; wv` in the user agent). WebView apps may also require a press for every `play()`; the launcher sets that itself, so a failed channel-change test in a browser doesn't settle GA-12 for the launcher.
- `-webkit-text-security` is supported by Chromium and WebKit engines (the TVs, the iPhone, Chrome, Edge); a browser without it (some Firefox versions, UNVERIFIED) shows the password as typed. That browser also won't offer to save it.
- CSP Level 3 lets the `http:` source also match `https:` redirect targets. Old engines may block them; any block appears in the report's `csp` list.
