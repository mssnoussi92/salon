# BUG-PLY-13: "In use" only on a refusal the app can see, a channel to zap from after another app, and two clocks out of the engine specs

| | |
|---|---|
| Release / milestone | v0.1 M2 Watch, round 14 (the Fold 4 first, OD-14) |
| Priority, size | M; S |
| Lane, author | L7 Playback and platform; PLT |
| Reviewer | A different agent; the TL for DESIGN.md §6.5 and §8.1 (two decided design points); FE-2 for the player edits (5) |
| Design PR first? | no: fixes inside the classifier and the controller, no contract change |
| Brief written by, date | PLT for the orchestrator, 2026-12-21; review: TL |
| Status | In review (PR #PRNUM) |

## 1. Goal
Round 13's playback follow-ups (reviews of PR #27, #31, #35). On staging a broken film said "Account already in use… stop playback on another device"; and after Open in another app from a channel that was playing, CH+/CH− had nothing to start from.

## 2. Acceptance criteria (from the orchestrator's task, 2026-12-21)
1. **Misleading words.** A film that fails on html5 has no HTTP status, so the classifier says `ACCOUNT_BUSY`. Say busy only with evidence; otherwise this title isn't playing, in the existing words (05 §4.14.2), and other sources offer copies as now. Decided in the classifier's data (DESIGN.md §6.5) and tested.
2. **Another app or a copied link from a channel that was *playing*:** CH+/CH−, a swipe and previous channel work from that channel, as BUG-PLY-12 did for a failed one.
3. **Check, and fix if not done:** the player's Try again during an other-sources run calls `retryOrigin()` (PLY-28); `apps/web` passes the account to `nowNext` (ADR-0020 §4.8).
4. **Deterministic specs:** `controller-html5.test.ts`'s far seek, `controller-hlsjs.test.ts`'s "stop() while playing".
- Tests for each. No contract change.

## 3. Contracts and types
- **Frozen, unchanged:** `core/ports`, `core/domain`, `core/data/api.ts`, `core/app/catalogue.ts`. **No contract change.**
- **L7's own types:** `FailureRules.refusedAtStart` (status ranges, default 400–499; 404 and 5xx are read before it); `ClassifiedFailure`, an `AppError` with `maybeRefused?`, which the controller drops before the state.
- **Decided, 1:** `ACCOUNT_BUSY` needs a status that says no (hls.js). An Active account's start with no status is `STREAM_FAILED`, after the same single 3 s retry as a refusal, silently: a slot not freed yet looks the same (PRD §5.5). `playback: failed, one retry` in the log.
- **Decided, 2:** a stop that leaves the player open (another app, a copied link, the page hidden, "Still watching?") keeps its item as the one to zap from, until Back or an account switch. It is one rule for all four: another app covering Salon *is* the page hidden. Nothing starts by itself.

## 4. Doc sections that apply
- DESIGN.md §5.4, §6.5, §8.1, §11, §18; 03 §6.1, §6.3; 05 §4.11.6, §4.14.2; PRD US-22, US-23, US-45, US-51, §5.5; ADR-0020 §3.8, §4.8; OD-08, OD-10. Updated here: DESIGN.md, 03 §6.1 and §6.3, 05 §4.11.6 (one row), ADR-0020 §3.8 (its UNVERIFIED note).

## 5. Files and lane
- **L7:** `core/app/playback/` (`classify.ts`, `controller.ts`, `types.ts`, `DESIGN.md`, six specs); `platform-web/src/engines/controller-{html5,hlsjs}.test.ts`.
- **Listed edits, `ui/features/player` (FE-2):** the stopped channel's panel sits over its controls row like the failed one, and its gestures and keys zap (`player-model.ts`, `player-screen.tsx`, `controls.tsx`, `keys.ts`, `zapping.ts`, their specs). Without them the player showed "Playback stopped" with no way to zap by touch. No new string.
- **Listed edits, tests only:** `core/app/errors/{busy-retry,conditions}.test.ts` (L3), `apps/web/src/app.test.ts`.

## 6. Dependencies
BUG-PLY-12 (a failure kept), US-51b (busy words), US-51c (the panel over the controls), PLY-28 (other sources, the account given to now/next) and US-65 (their screens).

## 7. Test plan
- **Node (core, fake clock):** `classify.test.ts` (each branch, the rules as data, `maybeRefused`); `recovery.test.ts` (a film with no status: one retry, then its own words; a visible refusal: busy); `other-sources.test.ts` (A4b: a copy that fails with no status leaves its account in the automatic tries); `external.test.ts` (another app and a copied link from a channel playing: CH+, CH−, previous channel, a burst, a zap or a stop meanwhile, Back); `page-hidden.test.ts`, `idle.test.ts`.
- **DOM (happy-dom, and `ui-layout` in Chromium):** `player-open-in-app`, `player-gestures`, `keys`, `player-failure-layout`; (3) `player-sources` (Try again while it looks and while it tries calls `retryOrigin()` once and no `play()`), `app.test.ts` (another account's now/next asks nothing).
- **Chromium against the mock (4):** the old token is refused by a mock rule for that token, not by its age; the snapshot waits for `connectionsClosed`. The far seek and recovery also pass on a line half as fast.
- **Owner (staging, the Fold 4, French):** a broken film says « Cette vidéo ne démarre pas », not that the account is in use. A channel playing → ⋯ Open in another app → back: the panel, then ▲/▼, a sideways swipe and Last channel zap.

## 8. Budgets
No dependency. The controller and the player are in existing chunks; measured in the PR.

## 9. Privacy and safety notes
No URL is kept or logged; the item kept is the `PlayContext` the state held. Rules at risk: 4 (one stream: the other app's holder goes before the next start; a newer press supersedes the hand-over), 12, 13 (mock and fakes only).

## 10. Out of scope
Words in the panel that name the account's connections; a probe of the stream URL (03 §6.3 rules it out); restarting a channel on return; the busy marks' times (ADR-0020).

## 11. Open points
- **Not from the reported connections.** The task named "the account check's active connections at or over its maximum" as evidence. The owner's decisions rule it out: OD-08 (03 §6.1: "never from `active_cons`"; docs/09 G0-13: "the app never decides anything from it") and OD-10 (the maximum is a hint). A panel also counted a closed stream for 30 s, so the film's own last stream would bring the wrong words back. Changing it needs an owner decision.
- **So html5 never says "in use":** a film refused because the household really is on another screen says "This video isn't playing", with Try again. UNVERIFIED: how often, and which status a real panel gives a stream past its connections (GA-7).
- **3 was already done on `main`** (`player-model.ts`'s `retry()`, `app.ts`'s `nowNext`); only the missing tests are added.
- **Found, not fixed (from BUG-PLY-12):** Try again on a kept failure, then the page hidden while its URL still resolves: the failure is kept, and the new attempt still starts while hidden. To be its own item.
- **FE-2:** the link dialog's Try again after a link that couldn't be prepared, from a channel now stopped, still answers "no link" in some states (`model.openExternal`).
