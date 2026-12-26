# 09 — Gate 0 results (G0a)

| | |
|---|---|
| Items | `GZ-06` (07 §3.1 row 10), with the provider run of `GZ-03` (row 8) |
| State | **Closed as it stands, 2026-12-08 (decisions-log OD-08).** Provider, tooling and infrastructure checks only. The owner dropped the device sessions (`GZ-05`) and the go/no-go (`GZ-08`): every device check reads "Not run (OD-08)", and OD-08's settings table replaced the go/no-go's decisions (§4). What a device would have shown is found in the owner's own test of the walking skeleton (`WSK-01`) and in daily use. No sign-off (§6). |
| Written by | QA, 2026-12-08; updated for OD-08 by the orchestrator, who keeps this file since OD-08 |
| Sources | provider-probe run `20261208-023453` (`summary.json`; the run folder stays outside the repository, in `~/.cache/salon/provider-probe/`); `docs/qa/tooling-checks.md`; GitHub Actions "Nightly" run 47971136855; the reviewed step transcripts (`infra/transcripts/`, kept on the laptop; the copies committed before OD-12 are in the private `salon-archive` repository); decisions-log OD-07 |
| Leak review | A second agent reviewed the run's `summary.json` before this file was written (07 §14): clean (§5) |
| Check definitions | PRD §9.1 (G0-x, go criteria), 03 §1.4 (GA-x), 04 §9.2 (GT-x), 06 §9 (GI-x), 05 §10.1 (UV-x) |

**How to read this file**
- **Result:** PASS, FAIL, PARTIAL (only some accounts, panels or devices), NOT RUN (with the reason), or **Not run (OD-08)**: a device check; the owner dropped the `GZ-05` device sessions on 2026-12-08 (decisions-log OD-08).
- **Evidence** for the provider run: "provider-probe run 20261208-023453, summary.json field `<path>`", shortened below to **`P:`** `<path>`. `accounts[account-N]` is the record whose `account` is `account-N`.
- **Decision:** what the PRD's rule implies for the result. *(proposed, for GZ-08)* marks a proposal written before OD-08; OD-08 replaced the go/no-go, and where it took a proposal or set a value, the row says so. Anything inferred is marked *(inferred)*.
- **Labels:** `account-1` to `account-5` are the owner's five QA accounts. Each is on its own panel: `account-1` on `panel-A`, … `account-5` on `panel-E`. Hosts on stream chains are `panel`, `host-1`, `host-2`, … in order of first sight. No host, port, URL, user name, category name, title or EPG text appears in this file; category ids are numbers.

---

## 1. Results per check

### 1.1 Provider and device checks (PRD §9.1)

| ID | Check | Result | Evidence | Decision |
|---|---|---|---|---|
| G0-1 | LG browser: `<video src>` through the 302 (live `.m3u8`, MP4, MKV, AVI, AC-3), Back, keys, Fullscreen, viewport, memory | Not run (OD-08) | — | LG go criteria (§3.1) |
| G0-2 | CHiQ system WebView and browser: version, arrows, Back, HLS/MP4/MKV, VLC intent, keys | Not run (OD-08) | — | CHiQ go criteria (§3.2) |
| G0-3 | iPhone Home Screen app over plain HTTP on the tailnet: data after 8 days, VLC link, live HLS, MP4 through the 302, overlay | Not run (OD-08): the 8-day clock never started | — | — |
| G0-4 | Provider CORS on the stream chain; 302 target http or https | **PARTIAL.** CORS on every hop (302, playlist, segment; `Access-Control-Allow-Origin: *`) on panel-B and panel-D. Unknown on panel-C: its live 302 target answered 200 `text/html`, 0 bytes, after 10.7 s, so the chain ended early. Not run on panel-A and panel-E (the accounts were in use). The 302 target is **http** on all 5 chains measured (3 live, 2 film). | `P:` `overview.G0-4`; `accounts[account-N].checks.G0-4.live.corsAllHops`, `.live.steps`, `.movie` | Pass where measured: hls.js isn't blocked by CORS on panels B and D; on A, C and E it stays unknown, so the copy-link fallback stays *(proposed, for GZ-08)*. **OD-08:** live through native `<video>` on the LG and the iPhone, hls.js on desktop and wherever a profile has no native HLS, copy-link second (03 §3.7). GT-3 and the re-runs on accounts 1, 3 and 5 are not run (OD-08). §2.3 |
| G0-5 | A second stream while one plays; how long the slot stays busy; token lifetime | **NOT RUN** (OD-08: no agent or tool uses the QA accounts; it needed `--second-stream --account N` in a window when no device streams). Side observation from G0-4: panel-B's slot stayed busy for at least 30 s after the probe closed its live chain; panels C and D showed 0 at the next check. | `P:` `overview.G0-5`; `accounts[account-2].checks.G0-4.activeConsBeforeMovie` = `[1, 1]`, `accounts[account-3]` and `[account-4]` = `[0]` | None yet. The observation suggests the 3 s "account busy" retry (PRD §5.5) won't cover panel-B *(inferred)*. Relevant to GA-7 and US-46. |
| G0-6 | Does `get_short_epg` work; is it base64? | **PARTIAL.** Works on panel-C (2 listings) and panel-D (4 listings); titles are base64 and decode to UTF-8. Panels A, B and E: an empty answer (0 listings) for the one channel tried, which had an EPG id. No panel refused. | `P:` `overview.G0-6`; `accounts[account-N].checks.G0-6.listings`, `.titleIsBase64` | It works, so `EPG-01` stays: decode base64 titles; show nothing on an empty answer *(proposed, for GZ-08; OD-08 took it)*. UNVERIFIED whether A, B and E have EPG for other channels (one channel sampled per panel). §2.4 |
| G0-7 | Throwaway copy of the ADR-0019 rule kinds on each category list: counts only | **DONE (counts).** "Not sure" is 45 % to 98 % of each account's categories (account-5: live 214 of 253, series 57 of 57). With all four switches on, 1 % to 12 % of an account's categories are hidden. | `P:` `overview.G0-7`; `accounts[account-N].checks.G0-7.<kind>.notSure`, `.byRuleKind`, `.byRule` | PRD rule: tune the rules (data). On lists like these the rules hide little, so the rule data needs tuning for US-63 and ADR-0019 *(proposed, for GZ-08; not settled by OD-08: tuned when the owner reviews a real list)*. Feeds UV-15. §2.5 |
| G0-8 | Does `get_vod_info` fill the codec details? | **PARTIAL.** Films: filled on panels B and C (every film sampled); empty on D and E (only bitrate and duration). The sampled series episode is filled on B, C, D and E. Panel-A: not run (its film and series lists are empty). | `P:` `overview.G0-8`; `accounts[account-N].checks.G0-8.vod[*]`, `.series.firstEpisode` | A container badge as the baseline, a codec badge only where `get_vod_info` fills it *(proposed, for GZ-08; US-28)*. **OD-08** took it; a `png` or `mjpeg` video stream is cover art and is skipped. §2.6 |
| G0-9 | Are stream ids identical across two accounts on one panel? | **NOT RUN:** every account is on its own panel; since OD-08 no agent or tool uses the QA accounts. | `P:` `panelChecks.G0-9.reason`, `panels` | None. Until it runs, v0.2 `CMP-03a` uses its fallback, host plus user name *(inferred from 07 `CMP-03a`)*. |
| G0-10 | Zap time and time to first frame, bare probe page | Not run (OD-08) | — | — |
| G0-11 | Do the TVs resolve a local name? | Not run (OD-08) | — | — |
| G0-12 | Arabic text on the TVs | Not run (OD-08) | — | — |
| G0-13 | Does `user_info` include `active_cons`? | **PASS** on 5 of 5 accounts | `P:` `overview.G0-13`; `accounts[*].userInfo.hasActiveCons` | Keep "active connections" in `DIAG-01` *(proposed, for GZ-08)*. **OD-08:** for information only; the app never decides anything from it (the owner found it wrong on the QA accounts). |
| G0-14 | API calls from another address while a stream plays (GA-11) | **NOT RUN** (OD-08; it needed `--g0-14 --account N` while the LG played on that account) | `P:` `overview.G0-14` | **OD-08:** no `'timer'` account checks while a stream plays; `'play-refused'` and `'user'` checks still run (`CORE-11a`) |
| G0-15 | Storage survives a TV power-off (GA-5) | Not run (OD-08) | — | LG and CHiQ go criterion 4 |
| G0-16 | Sound after a zap or autoplay-next without a key press (GA-12) | Not run (OD-08) | — | — |
| G0-17 | HTTPS-by-default warnings (GA-13) | **PARTIAL** (laptop Chrome 158 only): a warning page on `http://salon.<tailnet>.ts.net/`; none on the single-label name `http://salon/` or on an IP literal. Edge, the CHiQ WebView and browser, and the repeat visit: Not run (OD-08). | decisions-log OD-07 | For the tailnet name, OD-07 already decided: `http://salon/` is the tailnet origin. The rest shows in the owner's own tests. |
| G0-18 | Subtitles in real content (GA-10) | Not run (OD-08) | — | — |
| m-11 | The largest category per kind, in items and bytes | **DONE** on 5 accounts. Largest live category 901 items, 294,695 B; films 6,676 items (2,247,385 B), and 2,336,189 B (6,495 items); series 1,744 items, 3,115,312 B. No category over 4 MB. | `P:` `overview.m-11`; `accounts[account-N].checks.m-11.<kind>` | Input for GA-9 and `limits.maxCategoryBytes` (§4). §2.7 |

### 1.2 Architecture checks (03 §1.4)
GA-8 was dropped (CTO M-4) and has no row.

| ID | Check | Result | Evidence | Decision |
|---|---|---|---|---|
| GA-1 | Worker with IndexedDB inside it, in the LG browser and the CHiQ WebView | Not run (OD-08) | — | `dataRuntime` per profile (§4) |
| GA-2 | Dynamic `import()` and ES modules in the LG browser | Not run (OD-08) | — | — |
| GA-3 | History trap: key 461 (LG) and Back (CHiQ) produce `popstate` | Not run (OD-08) | — | `backDelivery` per profile (§4) |
| GA-4 | `visibilitychange` / `pagehide` on an input switch or Home | Not run (OD-08) | — | — |
| GA-5 | IndexedDB quota ≥ 60 MB on the LG; survives a power-off | Not run (OD-08) | — | — |
| GA-6 | The CSP header is respected and breaks nothing | Not run (OD-08) | — | — |
| GA-7 | What a refused second stream looks like to `<video>` and to hls.js | **NOT RUN** (OD-08; the laptop part needed `--second-stream`, the `<video>` error code a device session) | `P:` `overview.GA-7` | — |
| GA-9 | Heap while the worker parses a 2,000- and a 5,000-item category | Not run (OD-08) | Provider input: m-11 (§2.7) | `limits.maxCategoryBytes` per profile (§4) |
| GA-10 | Audio and subtitle tracks each engine exposes | Not run (OD-08) | — | — |
| GA-11 | API calls from another address during a stream | **NOT RUN** (= G0-14) | `P:` `overview.G0-14` | — |
| GA-12 | Sound without a fresh gesture after a zap | Not run (OD-08) | — | — |
| GA-13 | No HTTPS interstitial on a target device | **PARTIAL** (= G0-17) | decisions-log OD-07 | See G0-17 |

### 1.3 Tooling and infrastructure checks

| ID | Check | Result | Evidence | Decision |
|---|---|---|---|---|
| GT-1 | The Chromium 79 snapshot runs headless and accepts CDP `Input.dispatchKeyEvent` | **PASS** on the laptop and in CI | `docs/qa/tooling-checks.md`; GitHub Actions "Nightly" run 47971136855 (2026-12-08, started by hand), job "Chromium 79 engine floor", step "GT-1" | The nightly self-test (`QA-05`) can use the snapshot; the "self-test on the TV only" fallback isn't needed. |
| GT-3 (probe part) | hls.js (`enableWorker: false`) plays live HLS through the 302 on desktop Chromium and in the CHiQ WebView | Not run (OD-08) | Provider side: G0-4 | hls.js per profile (§4) |
| GT-4 | Playwright's CDP key path delivers `keyCode 461` | **PASS** on the laptop and in CI | `docs/qa/tooling-checks.md`; the same Nightly run, step "GT-4" | The remote helper sends Back as `Input.dispatchKeyEvent({ windowsVirtualKeyCode: 461 })` on a CDP session; the test-only `InputSource` hook isn't needed for `tv-chromium`. |
| GI-1 | Tailscale in kernel TUN mode in the CT; Caddy logs `100.x` client addresses | **PASS** at bootstrap step 12b, 2026-12-08 | Step transcript `20261208-000058-12b-finish.log` (kept on the laptop; the reviewed copy is in the private `salon-archive` repository, OD-12), GI-1 block ("a 100.x client address is in Caddy's log"), exit 0. The earlier attempt `20261208-000042-12b-finish.log` stopped (exit 3): no `100.x` address in the log yet. | No fallback needed. |
| GI-2 | iPhone Safari opens `http://salon/` without an HTTPS upgrade; Add to Home Screen works | **PARTIAL.** Laptop Chrome 158 opens `http://salon/` over plain HTTP and shows a warning page on `http://salon.<tailnet>.ts.net/`. iPhone Safari: UNVERIFIED, not run (OD-08); the owner's iPhone test shows it (V9). | decisions-log OD-07; 06 §9 | OD-07 took GI-2's fallback in advance: `http://salon/` is the tailnet origin. If Safari can't resolve it, the tailnet IP literal becomes the iPhone's origin (06 §5.5). |

### 1.4 Design checks (05 §10.1)
UV-14 and UV-16 belong to G0b and have no row here.

| ID | Check | Result | Evidence | Decision |
|---|---|---|---|---|
| UV-1 | LG viewport and full screen | Not run (OD-08) | — | — |
| UV-2 | LG Back as key 461 and/or a history step | Not run (OD-08) | — | — |
| UV-3 | The first arrow after pointer mode reaches the page | Not run (OD-08) | — | — |
| UV-4 | TV system keyboards leave the top half visible and send input as you type | Not run (OD-08) | — | `UI-10` uses the system keyboard; the in-app one is Later (`SRCH-05`) |
| UV-5 | Enter opens the keyboard for the next field | Not run (OD-08) | — | — |
| UV-6 | The CHiQ WebView gets the arrows and Back, no cursor | Not run (OD-08) | — | — |
| UV-7 | The CHiQ delivers CH±, Info, colour or media keys | Not run (OD-08) | — | — |
| UV-8 | iPhone inline playback in landscape keeps the overlay | Not run (OD-08) | — | — |
| UV-9 | (v0.2) The iPhone camera opens the QR code's tailnet address | Not run (OD-08) | — | — |
| UV-10 | TV fonts: legible, French accents, Arabic provider text | Not run (OD-08) | — | — |
| UV-11 | Static gradient scrims cost nothing on the LG | Not run (OD-08) | — | — |
| UV-12 | "Leave" can close or leave the page in the TV browsers | Not run (OD-08) | — | — |
| UV-13 | Engines expose subtitle tracks with languages | Not run (OD-08) | — | — |
| UV-15 | The classifier's pre-ticks match what the household expects | **PARTIAL:** G0-7's counts exist (§2.5). Whether they match the household's expectation needs the owner, on the household's own list; whether the QA lists resemble it is UNVERIFIED. | `P:` `overview.G0-7` | Pending the owner. The counts already say the rule data needs tuning (G0-7). |

---

## 2. Provider run `20261208-023453` (`GZ-03`)

### 2.1 The run
- Default mode, all 5 accounts, 2026-12-08 02:34:53Z to 02:37:08Z (2 min 15 s), exit 0; every account `result: ok`.
- **Discipline** (`P:` `discipline`, `limits`): 88 requests, never more than 1 at a time, 500 ms apart; 12 stream requests, never more than 1 stream open, 0 open at the end; 0 retries. 07 row 8's "at most one stream open at any time" holds.
- Not run in this mode: G0-5 and GA-7 (`--second-stream`), G0-14 (`--g0-14` with a device playing), G0-9 (no panel with two accounts). §2.8.

### 2.2 Accounts (`P:` `accounts[*].userInfo`, `.login`)

| | account-1 | account-2 | account-3 | account-4 | account-5 |
|---|---|---|---|---|---|
| Panel | A | B | C | D | E |
| `status` | Active | Active | Active | Active | Active |
| `max_connections` | 1 | 1 | 1 | 1 | **2** |
| `active_cons` at login | **1** | 0 | 0 | 0 | **2** |
| `allowed_output_formats` | m3u8, ts, rtmp | m3u8, ts | m3u8, ts | m3u8, ts | m3u8, ts |
| `is_trial` | false | false | false | false | false |
| Expiry date present | **no** | yes | yes | yes | yes |
| `created_at` present | yes | yes | yes | yes | yes |
| `server_info`: timezone, protocol, https_port present | yes | yes | yes | yes | yes |
| Login answer | 462 ms | 1,331 ms | 127 ms | 199 ms | 230 ms |

- Accounts 1 and 5 were at their connection limit (1 of 1, 2 of 2) when the run started; no household device was streaming on them, so these were most likely the account owner's own use *(inferred)*. The probe itself can't see whose connections they are. G0-4 skips an account with `active_cons` > 0.
- `is_trial` is false on all five, although the `GZ-03` brief (§6) describes them as provider-issued trial accounts: the app can't rely on `is_trial` *(inferred)*.

### 2.3 G0-4: the stream chain (`P:` `accounts[account-N].checks.G0-4`)
Each request sent the app's `Origin`; a hop after a cross-host redirect sent `Origin: null`, as a browser does. ACAO is `Access-Control-Allow-Origin`.

| | account-2 (panel-B) | account-3 (panel-C) | account-4 (panel-D) |
|---|---|---|---|
| Live: panel | 302, ACAO `*` | 302, ACAO `*` | 302, ACAO `*` |
| Live: 302 target | http, another host (`host-1`) | http, another host (`host-2`) | http, another host (`host-4`) |
| Live: target's answer | 200 `application/x-mpegurl`, ACAO `*`, 93 ms | **200 `text/html`, 0 bytes, headers after 10,711 ms**: not a playlist; chain ended | 200 `application/x-mpegurl`, ACAO `*`, 202 ms |
| Live: segment | 200 `video/mp2t`, ACAO `*`, same host as the playlist, first byte 33 ms | not reached | 200 `video/mp2t`, ACAO `*`, same host, `Accept-Ranges`, first byte 55 ms |
| `corsHeadersPresent` | **true** | null (`corsVerdictAt`: chain ended early) | **true** |
| `active_cons` after the live chain closed | 1, still 1 after 30 s: film chain skipped | 0 | 0 |
| Film: 302 target | not run | http, another host (`host-3`) | http, another host (`host-5`) |
| Film: answer to `Range: bytes=0-65535` | not run | 206 `video/mp4`, `Content-Range`, **no ACAO** | 206 `video/mp4`, `Content-Range`, ACAO `*` |

Account-1 and account-5: not run ("the account had 1 (2) active connection(s); a device may be streaming").

Findings:
1. Where the chain completed (panels B and D), every hop allows any origin, the 302 included; nothing there blocks hls.js.
2. Every 302 target is plain http and on another host than the panel (5 of 5 chains). The plain-HTTP baseline holds.
3. Panel-C's live target answered 200 `text/html` with an empty body after about 10.7 s. A device would see a failed start *(inferred)*; the cause (channel offline, slow edge server, a refusal page) is UNVERIFIED from one sample.
4. Panel-B kept `active_cons` at 1 for at least 30 s after the probe closed its live chain (3 requests, 64 KiB read); panels C and D showed 0 at the next check. Most likely the probe's own closed session held panel-B's slot *(inferred)*. This feeds G0-5, GA-7, the 3 s busy retry (PRD §5.5) and US-46.
5. Panel-C's film target sends no CORS header. That doesn't matter for `<video src>` without `crossorigin`; it would matter only for a script that fetches the film *(inferred)*.

### 2.4 G0-6: short EPG (`P:` `accounts[account-N].checks.G0-6`)

| | account-1 | account-2 | account-3 | account-4 | account-5 |
|---|---|---|---|---|---|
| Sampled channel had an EPG id | yes | yes | yes | yes | yes |
| Answer | 200, 19 B | 200, 19 B | 200, 510 B | 200, 5,026 B | 200, 19 B |
| Listings | 0 | 0 | 2 | 4 | 0 |
| `works` | null (empty) | null (empty) | **true** | **true** | null (empty) |
| Titles base64, decode to UTF-8 | — | — | yes | yes | — |

### 2.5 G0-7: the throwaway classifier (`P:` `accounts[account-N].checks.G0-7`)
Per section: categories / "not sure" / hidden with all four switches on (`onlyOther`).

| Account | Live | Films | Series | Not sure, all sections | Hidden, all sections | Rule kinds that fired |
|---|---|---|---|---|---|---|
| account-1 | 36 / 30 / 1 | 0 / 0 / 0 | 1 / 0 / 0 | 30 of 37 (81 %) | 1 (3 %) | country 6, word 1 |
| account-2 | 85 / 60 / 12 | 23 / 19 / 2 | 23 / 19 / 2 | 98 of 131 (75 %) | 16 (12 %) | country 24, word 8, marker 1 |
| account-3 | 106 / 24 / 7 | 27 / 27 / 0 | 15 / 15 / 0 | 66 of 148 (45 %) | 7 (5 %) | country 66, prefix 15, word 2 |
| account-4 | 61 / 57 / 2 | 83 / 83 / 0 | 29 / 29 / 0 | 169 of 173 (98 %) | 2 (1 %) | country 4 |
| account-5 | 253 / 214 / 15 | 148 / 144 / 3 | 57 / 57 / 0 | 415 of 458 (91 %) | 18 (4 %) | country 38, word 5 |

- Films and series are almost all "not sure" wherever the account has them: account-2 38 of 46, account-3 42 of 42, account-4 112 of 112, account-5 201 of 205.
- The `prefix` rules fired only on account-3 (15 categories); the `marker` rules once (account-2, one subtitled film category). Most tags come from `country` rules.
- For comparison, on the household provider's list (OD-01, an earlier capture) the rules kept about 210 of 351 categories and hid about 140 (40 %). Here they hide 1 % to 12 %, because most categories match no rule and "not sure" is shown (ADR-0019 decision 2).
- What it means *(inferred)*: on a list like account-5's, the first-run language step (US-63) would show over 400 "Not sure" rows across the three sections, and M14 (≤ 15 corrections) would be out of reach. Tuning needs category names, which this run never keeps by design; the input has to come from where names are allowed (the owner's review list on a device). Whether the household provider's naming resembles these panels is UNVERIFIED.

### 2.6 G0-8: codec details (`P:` `accounts[account-N].checks.G0-8`)
`codecDetailsFilled` covers the films (`get_vod_info`) only; the series episode (`get_series_info`) is listed apart.

| Account | Films sampled: container, video / audio codec | Series sampled: seasons, episodes; first episode's codecs | `codecDetailsFilled` |
|---|---|---|---|
| account-1 | not run: no films or series in the lists | — | — |
| account-2 | mkv h264/aac; mkv h264/aac | 9 seasons, 74 episodes; h264/aac | all |
| account-3 | mp4 h264/aac; mkv **png**/eac3; mp4 h264/aac | 0 seasons, 6 episodes; h264/aac | all |
| account-4 | mp4, mkv, mkv: no codecs, dimensions or channels; bitrate and duration present | 21 seasons, 350 episodes; h264/aac | none |
| account-5 | mkv, mkv: as account-4 | 5 seasons, 47 episodes; **png**/eac3 | none |

- Two samples report the video codec as `png`: most likely cover art stored as the first video stream *(inferred)*. A codec badge can't simply trust the first video stream.
- E-AC-3 audio appears in both of those samples: relevant to the `no-sound-likely` badge rule for `ac3`/`eac3` (03 §3.7).

### 2.7 m-11: category sizes (`P:` `accounts[account-N].checks.m-11`)
Items and bytes come from each kind's unfiltered list, fetched once on the laptop (devices never request it). "Confirm" is the one `category_id` fetch of the largest category.

| Account | Kind | Items | Bytes | Largest by items: id, items, bytes | Largest by bytes, if another | Categories > 2,000 / > 5,000 items | Confirm by `category_id` |
|---|---|---|---|---|---|---|---|
| account-1 | live | 3,435 | 1,081,153 | 221: 901, 294,695 | — | 0 / 0 | match |
| account-1 | films, series | 0 | 2 each | — | — | — | — |
| account-2 | live | 4,350 | 1,126,094 | 81: 361, 89,833 | — | 0 / 0 | match |
| account-2 | films | 9,880 | 3,300,631 | 200: 955, 301,882 | — | 0 / 0 | match |
| account-2 | series | 2,426 | 2,632,471 | 460: 427, 408,912 | 470: 322, 426,312 | 0 / 0 | match (470) |
| account-3 | live | 8,745 | 2,536,748 | 464: 602, 206,934 | — | 0 / 0 | match |
| account-3 | films | 18,416 | 6,181,528 | 390: 6,676, 2,247,385 | — | 1 / 1 | match |
| account-3 | series | 9,116 | 14,086,234 | 1337: 1,744, 3,115,312 | — | 0 / 0 | match |
| account-4 | live | 3,932 | 1,493,803 | 896: 238, 63,261 | 1474: 151, 98,465 | 0 / 0 | match (1474) |
| account-4 | films | 20,452 | 8,111,925 | 623: 2,659, 1,046,726 | — | 1 / 0 | match |
| account-4 | series | 6,026 | 6,493,710 | 553: 1,382, 1,323,703 | — | 0 / 0 | match |
| account-5 | live | 13,931 | 4,613,416 | 701: 364, 112,764 | — | 0 / 0 | **0 items (2 B)** |
| account-5 | films | 57,910 | 21,819,708 | 449: 6,495, 2,336,189 | — | 1 / 1 | match |
| account-5 | series | 9,421 | 13,836,137 | 38: 1,064, 1,725,887 | — | 0 / 0 | match |

**Largest across the five accounts** (the input for GA-9):

| Kind | Most items | Most bytes |
|---|---|---|
| Live | account-1, category 221: 901 items, 294,695 B | the same |
| Films | account-3, category 390: 6,676 items, 2,247,385 B | account-5, category 449: 2,336,189 B, 6,495 items |
| Series | account-3, category 1337: 1,744 items, 3,115,312 B | the same |

- **No category passes 4 MB** on any account (`categoriesOver.bytes4MB` = 0 everywhere). Film categories pass 2,000 items on accounts 3, 4 and 5, and 5,000 items on accounts 3 and 5: real categories exist for `WSK-01`'s 2,000-item test and LG criterion 3's 5,000-item parse (account-4 category 623; account-3 category 390; account-5 category 449).
- **Confirm fetches:** 12 of 13 match the item count, bytes within 0.6 %. Account-5's live category 701 answered `[]` by `category_id`, although the unfiltered list puts 364 items in it. Cause UNVERIFIED (account-5 was at 2 of 2 connections; or the panel serves that category differently). A device, which loads one category at a time, would show it empty *(inferred)*.
- **Items no category list names:** account-3 has film items in 33 categories but lists 27, series items in 18 but lists 15; account-5 has film items in 149 but lists 148. Items with no category: account-2 films 9, account-5 live 65 and series 1. Such items can't be reached by browsing categories *(inferred)*.
- **Film containers** (four accounts, 106,658 films): MKV 63.8 %, MP4 34.6 %, AVI 1.5 %, others (ts, mpg, m4v, flv, m3u8) 18 films. MKV playback on the TVs (G0-1, G0-2) concerns most films *(inferred)*.
- **Whole catalogues** (laptop only): up to 21.8 MB for one kind (account-5 films, 4.3 s) and 40.3 MB for one account (account-5, three kinds). An input for v0.2 index builds (ADR-0011, GI-7).

### 2.8 Not run, and what would have run them

| Check | Why not | What would have run it |
|---|---|---|
| G0-5, GA-7 (laptop part) | Needs the deliberate second stream | `--second-stream --account N`, in a window agreed with the owner when no device streams (probe README, step 3). Accounts 2, 3 and 4 were idle at this run. |
| G0-14, GA-11 | Needs a device playing on the account | `--g0-14 --account N` while the LG plays (`GZ-05`) |
| G0-9 | No panel has two accounts (`panels`) | A second account on one panel |
| G0-4 on accounts 1 and 5; again on account 3 | Accounts in use; account-3's chain ended early | A default-mode re-run with `--account 1,3,5` when they are idle |

Since OD-08 none of these runs: no agent or tool uses the QA accounts, and there are no device sessions.

---

## 3. Go criteria (PRD §9.1, 07 §3.3)
OD-08 dropped the go/no-go. These criteria are checked when the owner first tests the real app on each TV; the risk of a failure then is the one OD-08 records as accepted by the owner.

### 3.1 LG browser route

| # | Criterion | Result | Inputs so far |
|---|---|---|---|
| 1 | Live HLS and MP4 play through the provider's 302 | Not run (OD-08) | 302 targets are http on every chain measured (§2.3) |
| 2 | Back reaches the page (history step or key 461) | Not run (OD-08) | — |
| 3 | A 2,000-item category scrolls and a 5,000-item category parses, without a reload | Not run (OD-08) | Real categories of 2,659 and 6,676 items exist (§2.7) |
| 4 | IndexedDB survives a power-off (G0-15) | Not run (OD-08) | — |
| 5 | Salon opens in ≤ 3 presses from Home | Not run (OD-08) | — |

### 3.2 CHiQ launcher route

| # | Criterion | Result | Inputs so far |
|---|---|---|---|
| 1 | System WebView engine ≥ Chromium 79; HLS and MP4 play | Not run (OD-08) | — |
| 2 | Arrows reach the page with no cursor; Back reaches the page | Not run (OD-08) | — |
| 3 | A stream can be handed to VLC through an intent | Not run (OD-08) | — |
| 4 | IndexedDB survives a power-off (G0-15) | Not run (OD-08) | — |
| 5 | The laptop can sign the APK | No longer a go criterion (OD-08). `INF-4a` is still needed to sign the launcher for `US-18d` | — |

## 4. Settings: what OD-08 set
The go/no-go did not happen. The values in force are OD-08's settings table (decisions-log OD-08); this table repeats them and keeps the inputs. A value marked "OD-08" is a starting value, revisited after the owner's device test.

| Setting | Per | Value | Inputs so far |
|---|---|---|---|
| Engine floor and build targets (D-7) | device | Chromium 79 and iOS Safari 16, ES2019 output (OD-08) | No TV user agent seen; GT-1 (§1.3) |
| `dataRuntime` (GA-1) | profile | `worker` on every profile (OD-08) | — |
| `limits.maxCategoryBytes` (GA-9) | profile | TV 4 MB, iPhone 12 MB, desktop 32 MB (OD-08) | Largest category seen 3,115,312 B (series); largest film category 2,336,189 B; none over 4 MB (§2.7). These values admit every category seen *(inferred)*. |
| `backDelivery` (GA-3) | profile | `['popstate', 'keydown']`: the history trap plus the keys a profile maps to `back` (OD-08) | GT-4 shows the CDP key path for `keyCode 461`; what the LG sends is UNVERIFIED |
| Live route, hls.js (G0-4, GT-3) | profile | Native `<video>` on the LG and the iPhone; hls.js on desktop and wherever a profile has no native HLS; copy-link second (OD-08, 03 §3.7) | Provider CORS open on panels B and D only; unknown on A, C and E. GT-3 not run |
| `EPG-01` (G0-6) | — | In; an empty answer shows nothing (OD-08) | §2.4 |
| Badges (G0-8) | — | The container as the baseline, a codec where filled; `png` and `mjpeg` video streams skipped as cover art (OD-08) | §2.6 |
| v0.2 `indexId` key (G0-9) | — | Not settled; `CMP-03a`'s fallback (host plus user name) until it runs *(inferred)* | Not run |
| Account checks during playback (G0-14) | — | No `'timer'` checks while a stream plays; `'play-refused'` and `'user'` checks still run (OD-08) | Not run |
| "Account busy" retry delay and US-46 AC2 timing (G0-5) | provider | Not settled: PRD §5.5's 3 s retry stays | Panel-B held a slot ≥ 30 s after a stream closed (§2.3) |
| `DIAG-01` "active connections" (G0-13) | — | Shown for information only; the app never decides anything from it (OD-08) | §2.2; wrong on the QA accounts (owner) |
| `startsMuted`, cache budget | profile | False; 50 MB (OD-08) | — |
| Arabic font (G0-12), export forward (G0-15), "Press OK for sound" (G0-16), HTTPS mode (G0-17), subtitles (G0-18), on-screen keyboard (UV-4) | device | Not settled: decided if the owner's tests or daily use show a need (07 §3.3) | G0-17 partly settled by OD-07 |
| The reference TV; PRD §5.1 budgets | — | Not settled: chosen when the owner tests the TVs | — |

## 5. Leak review (07 §14)
- **Reviewed:** the whole `summary.json` of run `20261208-023453` (3,025 lines), by a second agent (QA) on 2026-12-08, before this file was written. `categories.json` was not opened.
- **Method:** read every line; listed every key and every distinct string value; searched for IP addresses, `://`, host-like names, `host:port`, `@` and long opaque strings.
- **Result: clean.** The strings are category ids (digits only), labels (`account-N`, `panel-X`, `panel`, `host-N`), enums, codec, container and content-type tokens, two timestamps and the tool's fixed messages. No host, IP address, port, URL, user name, password, token, stream id, category name, title or EPG text.
- **Left out of this file on purpose:** the days to expiry per account (only "present" is recorded).
- **Residual, accepted:** item and byte counts per category id are a weak fingerprint of a catalogue, readable only by someone with access to the same panel.

## 6. Sign-off (07 §3.1 row 10)
None. The PO and TL were to sign this file for the go/no-go, which OD-08 replaced. The file is closed as it stands; since OD-08 its owner is the orchestrator.
