# Device checklist template: iPhone (Safari Home Screen app)

| | |
|---|---|
| **Owner** | The orchestrator since OD-08 (written by QA, lane L9, for `FND-10b`, 2026-12-08). The owner runs these checks on staging |
| **Device** | D8 **iPhone**, Home Screen app over the tailnet; touch; touch checklist, VoiceOver, away test; G0a, M6, every release ([07 §9.5](../07-delivery-plan.md#95-device-test-matrix)). D3 (WebKit iPhone profile in Playwright) is automated, nightly. |
| **Source of the lines** | [07 §9.9](../07-delivery-plan.md#99-manual-checklists-per-milestone), copied word for word; design QA from [05 §9](../05-ux-design.md#9-design-qa-checklist-every-release-on-each-device). If they change there, change them here. |

**How to use it.** Don't fill in this file. Copy the "Session" block and the sections for this session into the session record, run them with the owner, and mark every line **Pass** or **Fail** with a note. A fail opens a defect with its severity ([bug form](../../.github/ISSUE_TEMPLATE/bug.yml), 07 §8.5, §9.10); put its issue number in the note.

**Privacy.** No credentials, provider hosts, user names, tailnet names or personal data in the record, the notes or the screenshots. iPhone screenshots show the status bar: crop out the carrier and anything personal, and never capture an account screen or a provider message. Reports come back through `/qa/r` (staging only) and are reviewed by a second agent before anything is committed (07 §9.7).

## Session
| | |
|---|---|
| Date, test window | YYYY-MM-DD, agreed in the weekly note (07 §9.8 rule 5) |
| Milestone or item | M6 (`QA-14`) · release `vX.Y.Z` · v0.2 (`QA-16`) |
| iPhone model, iOS version | from Settings → General → About (model and version only) |
| Origin | Staging `http://salon:8080/` with **the QA account** · Production `http://salon/` (household accounts, owner only). If Safari can't resolve the short name, the tailnet IP literal (OD-07). |
| Network | At home (Wi-Fi + Tailscale) · Away (mobile data + Tailscale) |
| `buildId`, mode | `YYYYMMDD-HHMM-<sha>`, production or test |
| Menu language | English · French |
| QA, owner | role names only |

## Before starting (07 §9.8)
- [ ] The QA account only, and only on staging (D-8). Household accounts only on production.
- [ ] Nobody else streams on the account during the window. **One device streams at a time**; leave the player on the TV or laptop before starting on the iPhone.
- [ ] Tailscale is connected with "Use Tailscale DNS" on.

## M6 · iPhone (≈ 45 min at home + 20 min away)
| # | Check | Result | Note |
|---|---|---|---|
| I1 | Opens from the Home Screen icon, full screen, safe areas, portrait and landscape. | | |
| I2 | Away on mobile data with Tailscale: the same app and the same data. | | |
| I3 | Live, MP4, resume; MKV → badge → link warning → VLC; the "install VLC" hint. | | |
| I4 | VoiceOver: log in, open a film, play, pause, go back. | | |
| I5 | The 8-day storage result recorded. | | KEPT · LOST |

## Every release · design QA on the iPhone ([05 §9](../05-ux-design.md#9-design-qa-checklist-every-release-on-each-device))
| # | Check | Result | Note |
|---|---|---|---|
| D1 | Type: the phone's inputs are 16 px (no zoom on focus) (05 §9 item 2). | | |
| D2 | Text growth: the pseudo-locale (+35 %) fits on the phone (item 9). | | |
| D3 | VoiceOver run (§7.3) and reduced motion (item 11). | | |
| D4 | Content-free screenshots (item 12); French interface on the phone: no truncated button or tab, no overlap, French dates, times and numbers (item 13). | | |
| D5 | Language step, mixed-direction titles, language chips and tracks (items 14–16). | | |

## v0.2 (`QA-16`, staging)
| # | Check | Result | Note |
|---|---|---|---|
| V1 | Receive from phone on both TVs: code → account sent from the iPhone and the laptop → check card in ≤ 3 s → Replace; the QR page opens on the iPhone. | | the iPhone side |
| V2 | Export on the iPhone, import on the laptop; an invalid file is rejected. | | |

## Exploratory (M6, 30 min, 07 §9.2)
Charter, one of: "break Back" · "abuse the account switch" · "zap during a reconnect" · "untick everything in the language step". Notes:

## Sign-off
QA: ☐ signed off · Fails and their defects: · Carried over:
