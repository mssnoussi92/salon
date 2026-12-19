# Device checklist template: desktop (laptop browsers)

| | |
|---|---|
| **Owner** | The orchestrator since OD-08 (written by QA, lane L9, for `FND-10b`, 2026-12-08). The owner runs these checks on staging |
| **Devices** | D9 **desktop Chrome and Edge** (the owner's laptop): keyboard and mouse; spot checks; the HTTPS-warning check (G0-17); G0a, each milestone demo. D2 **desktop Firefox**: MKV; live through hls.js if G0-4 passed; M2, M6. D1 (Chromium in TV mode) and D2 are also automated in Playwright ([07 §9.5](../07-delivery-plan.md#95-device-test-matrix)). |
| **Source of the lines** | [07 §9.9](../07-delivery-plan.md#99-manual-checklists-per-milestone) and §9.7, copied word for word. If they change there, change them here. |

**How to use it.** Don't fill in this file. Copy the "Session" block and the sections for this session into the session record and mark every line **Pass** or **Fail** with a note. A fail opens a defect with its severity ([bug form](../../.github/ISSUE_TEMPLATE/bug.yml), 07 §8.5, §9.10); put its issue number in the note.

**Privacy.** No credentials, provider hosts, user names, tailnet names or personal data in the record, the notes or the screenshots. A network log or a devtools screenshot shows URLs: never attach one that contains a provider host or a stream URL; write what you checked instead. Never open, print or copy the QA account file (`AGENTS.md` non-negotiable 3).

## Session
| | |
|---|---|
| Date | YYYY-MM-DD |
| Milestone or item | M0 · M1 · M2 · M6 (`QA-14`) · release `vX.Y.Z` (`REL-03`) · v0.2 (`QA-16`) |
| Browser and version | Chrome · Edge · Firefox, `<version>` |
| Origin | Staging `http://<lan-address>:8080/` or `http://salon:8080/` with **the QA account** · Production `http://<lan-address>/` or `http://salon/` (household accounts, M5 on) |
| `buildId`, mode | `YYYYMMDD-HHMM-<sha>`, production or test |
| UI mode, menu language | TV mode (`?ui=tv`) · desktop; English · French |
| QA, owner | role names only |

## M0 (≈ 10 min, laptop)
| # | Check | Result | Note |
|---|---|---|---|
| Z1 | Staging and production `version.json`; a deploy changes the staging `buildId`; promote and rollback ≤ 1 min each. | | |
| Z2 | Production refuses a test-mode build; the Staging badge shows on `:8080` only. | | |

## M1 (≈ 15 min, laptop)
| # | Check | Result | Note |
|---|---|---|---|
| A1 | A pasted provider message fills all three fields; the check card shows status, expiry, trial, maximum connections; a wrong password gives a specific message and no retry. | | |
| A2 | Two accounts saved; switch; rename; delete (asks first); replace in place (same host keeps the nickname; a different host warns). | | |
| A3 | IndexedDB inspected: no user name or password outside the secrets store. | | |

## M2 (≈ 30 min, laptop in TV mode; emulator screenshots attached)
| # | Check | Result | Note |
|---|---|---|---|
| B1 | Arrow keys only: every screen reachable, exactly one element focused, Back goes up one level, back to the top of a grid first, the Leave dialog on Home. | | |
| B2 | The language step: defaults, a tick and an untick, Save; the effect on Live, Movies, Series and Home; Settings → Content languages → Reset to automatic. | | |
| B3 | Chips on cards and detail pages; a too-big category shows its message. | | |
| B4 | Zap burst: one stream request in the network log; channel overlay; info banner. | | |
| B5 | Film resume within ±5 s; series continue and next episode; subtitles on by themselves for the "other language" mock item; the subtitle menu and the audio and subtitle settings. | | |
| B6 | French menus throughout; nothing truncated. | | |
| B7 | Error messages for expired, busy, format, provider down: never a generic "Error". | | |
| B8 | Firefox (D2): MKV; live through hls.js if G0-4 passed. | | |

## M6 and each milestone demo
| # | Check | Result | Note |
|---|---|---|---|
| C1 | Desktop Chrome and Firefox: the v0.1 Musts. | | |
| C2 | Chrome and Edge spot checks (D9); the HTTPS-warning check (G0-17) on both production origins. | | |

## Release security and privacy pass (`REL-03`, 07 §9.7, v0.1)
| # | Check | Result | Note |
|---|---|---|---|
| S1 | A full-session network log on the desktop (M10). | | hosts outside the allowlist: 0 |
| S2 | IndexedDB inspection (no user name or password in library records). | | |
| S3 | The Caddy access logs hold no query strings. | | |
| S4 | `Host` and port checks on the four origins (an unknown `Host` gets 421; 8787, 8788 and 2019 are unreachable); response headers. | | |

## v0.2 (`QA-16`, staging)
| # | Check | Result | Note |
|---|---|---|---|
| V1 | Receive from phone on both TVs: code → account sent from the iPhone and the laptop → check card in ≤ 3 s → Replace; the QR page opens on the iPhone. | | the laptop side |
| V2 | Export on the iPhone, import on the laptop; an invalid file is rejected. | | |
| V3 | Server logs and disk: zero hits for the QA credentials after a handoff and an index build. | | by the reviewed script only (07 §9.7) |

## Sign-off
QA: ☐ signed off · Fails and their defects: · Carried over:
