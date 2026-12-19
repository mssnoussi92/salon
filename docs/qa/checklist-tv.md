# Device checklist template: TV (LG browser, CHiQ launcher)

| | |
|---|---|
| **Owner** | The orchestrator since OD-08 (written by QA, lane L9, for `FND-10b`, 2026-12-08). The owner runs these checks on staging |
| **Devices** | D6 **CHiQ** through the `DIST-07` launcher; D7 **LG browser** (or the packaged shell under D-9) ([07 §9.5](../07-delivery-plan.md#95-device-test-matrix)) |
| **Source of the lines** | [07 §9.9](../07-delivery-plan.md#99-manual-checklists-per-milestone), copied word for word; design QA from [05 §9](../05-ux-design.md#9-design-qa-checklist-every-release-on-each-device). If they change there, change them here. |

**How to use it.** Don't fill in this file. Copy the "Session" block and the sections for this session into the session record, run them with the owner, and mark every line **Pass** or **Fail** with a note. A fail opens a defect with its severity ([bug form](../../.github/ISSUE_TEMPLATE/bug.yml), 07 §8.5, §9.10); put its issue number in the note.

**Privacy.** No credentials, provider hosts, user names, tailnet names or personal data in the record, the notes or the photos. The owner types or pastes credentials on the TV. Photos never show an account screen or a provider message. Reports come back through `/qa/r` (staging only) and are reviewed by a second agent before anything is committed (07 §9.7).

## Session
| | |
|---|---|
| Date, test window | YYYY-MM-DD, agreed in the weekly note (07 §9.8 rule 5) |
| Milestone or item | G0b (`QA-11`) · M3 (`QA-12`) · M4 (`QA-13`) · M5 · release `vX.Y.Z` · v0.2 (`QA-16`) |
| TV | LG (D7) · CHiQ through the launcher (D6) |
| Engine and launcher version | from Diagnostics (no serial numbers) |
| Origin | Staging `http://<lan-address>:8080/` or `http://salon:8080/` with **the QA account** · Production (M5 on, household accounts, owner only) |
| `buildId`, mode | `YYYYMMDD-HHMM-<sha>`, production or test |
| Menu language | English · French |
| Input | Remote D-pad · Magic Remote pointer (LG) |
| QA, owner | role names only |

## Before starting (07 §9.8)
- [ ] The QA account only, and only on staging (D-8). Household accounts only on production, from M5 on.
- [ ] Nobody else streams on the account during the window. **One device streams at a time**; leave the player on one device before starting on the next.
- [ ] "Account busy" tests are scheduled steps, not accidents.

## M1 · G0b walking skeleton (both TVs, ≈ 30 min)
| # | Check | Result | Note |
|---|---|---|---|
| G1 | The skeleton boots in the LG browser and the CHiQ launcher from staging; a 2,000-item category scrolls; an MP4 plays. | | |

## M3 · base TV checklist (CHiQ; the LG runs it again in M4, ≈ 60 min)
| # | Check | Result | Note |
|---|---|---|---|
| T1 | Opens from the CHiQ home screen through the launcher; data survives a TV reboot and a redeploy; the L1 screen shows when the TV's network is briefly disconnected before opening Salon (the server itself is never stopped for this). | | |
| T2 | Journeys J2, J3, J4, J5, J7 and the language step with the remote only; the UX §5.2 Back table; the §5.9 press budgets. | | |
| T3 | `DIAG-10` report through `/qa/r`: cold start, live and film time to first frame, zap, category opening. | | run ID: |
| T4 | Frame-time meter during a 10-s hold on 2,000 channels. | | |
| T5 | The `[مترجم]` film and the "English Sub" episode: subtitles as G0a recorded. | | |
| T6 | Open in VLC through the launcher. (CHiQ) | | |
| T7 | 30 min of browsing + 1 h of live TV: no crash. The Home button on the remote → the stream stops within 2 s. | | |

## M4 · LG (≈ 60 min, plus ≈ 15 min M12 dry run)
| # | Check | Result | Note |
|---|---|---|---|
| L1 | The M3 checklist on the LG. | | T1–T7 above |
| L2 | Pointer-only and keys-only passes; switching keeps the focus; key 461 Back everywhere; Leave per UV-12. | | |
| L3 | Full-screen video; the layout at the TV's resolution. | | |
| L4 | Badges match the LG capability rows. | | `dataVersion`: |
| L5 | 30 min of browsing + 1 h of live TV: no page reload; heap samples recorded. | | |
| L6 | M12 dry run: a household member, unaided, first try. | | |

## M5 · production for the TVs (≈ 2 h acceptance session plus the endurance runs)
| # | Check | Result | Note |
|---|---|---|---|
| P1 | The full TV checklist on both TVs on the release candidate, on staging, then the promoted build on **production**. | | |
| P2 | The probe is gone from production; the launcher and the LG bookmark point at production. | | |
| P3 | M12 on each TV; M14 counted during the household's own language step; the M7 baseline timed. | | M14 count: · M7 time: |
| P4 | 4 h of live TV per TV with 0 crashes (M13). | | |
| P5 | Network log, storage and log inspections clean (M10). | | |
| P6 | Rollback rehearsal on production in ≤ 1 min, then roll forward. Setup notes handed over. | | |

## Every release · design QA on each TV ([05 §9](../05-ux-design.md#9-design-qa-checklist-every-release-on-each-device))
| # | Check | Result | Note |
|---|---|---|---|
| D1 | Items 1–10 and 12–16 of 05 §9 (safe area, type, focus, Back on key 461 and through the launcher, press budgets, pointer only on the LG, contrast, element count, text growth, right-to-left smoke test, content-free screenshots, French, language step, mixed-direction titles, chips and tracks). | | list the failed item numbers |

## v0.2 (`QA-16`, staging)
| # | Check | Result | Note |
|---|---|---|---|
| V1 | Receive from phone on both TVs: code → account sent from the iPhone and the laptop → check card in ≤ 3 s → Replace; the QR page opens on the iPhone. | | |
| V2 | Search on both TVs: Arabic with and without hamza, diacritics or ال, the Latin part of a bilingual name, one typo; results ≤ 1 s P90; companion stopped → the limited-search notice. | | |
| V3 | A huge category opens page by page. | | |

## Exploratory (M3–M6, 30 min per device per milestone, 07 §9.2)
Charter, one of: "break Back" · "abuse the account switch" · "zap during a reconnect" · "untick everything in the language step". Notes:

## Sign-off
QA: ☐ signed off · Fails and their defects: · Carried over:
