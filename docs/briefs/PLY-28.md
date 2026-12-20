# PLY-28: Other sources: the policy, the out marks, and the controller with an origin

| | |
|---|---|
| Release / milestone | v0.1, round 13: several accounts together, step 1 "other sources" (OD-14 item 4.1, OD-15; ADR-0020 §8, order 3) |
| Priority, size | M; L (ADR-0020 §8) |
| Lane, author | L7 Playback and platform; PLT |
| Reviewer | A different agent: FE-2 (US-65 builds the UI on it) or BE-2 (`PlayHolds`, the finder); the TL for the open points |
| Design PR first? | no: the design PR was ADR-0020-SOURCES (#16): `other-sources.ts` (the setting, the tables, the interface) and the `it.todo` specs |
| Brief written by, date | PLT for the orchestrator, 2026-12-20, from ADR-0020 §3, §6, §8 (07 has no row for it yet); review: TL |
| Status | In review (PR #31) |

## 1. Goal
When a channel or a film fails on one saved account, Salon looks for the same title in the household's other saved accounts: by itself ("Switch automatically") or by the person's choice ("Ask me", the default), never under "Do nothing". This item builds the policy and the controller's side of it, with no UI: US-65 (the panel's offers, the sheet, the notice, the source line) and US-66 (the setting row) read its stores.

## 2. Acceptance criteria (copied, then the checks the task adds)
- **ADR-0020 §3.1:** "The setting `playback.otherSources` (a device `Setting`) … **Switch automatically** (`auto`) · **Ask me** (`ask`, the default) · **Do nothing** (`off`)." OD-15 item 4: "Ask me" holds until the owner says otherwise.
- **§3.2:** "the `failed` state with a code in `FALLBACK_TRIGGERS` … Never `DEVICE_OFFLINE`, `UNKNOWN` or a storage code. It runs after the same-source recovery (US-24's three tries, US-46's) … Never for another app (VLC, Copy link)."
- **§3.3 (auto):** the accounts in saved order, without the failed one, one that is out, or one that answered `ACCOUNT_BUSY` in the last 5 min; "`exact` candidates in provider order; at most 2 tries per account and 3 in all per failure"; "each try is a normal start (`PlaybackController.play`) of the copy with `origin` set … without the busy retry … a film starts at its last position"; the copy's context (`accountId`, `item`, `itemKey`, `seriesId`, `langHint` the candidate's; `zapList` the origin's; `origin` the chosen item); "any failure, `ACCOUNT_BUSY` included, moves to the next candidate at once"; a copy plays: a 4 s notice; none plays: the failure the run started from, "Also tried", Try again (the origin, ends its out mark); "a zap, Back, a newer play or a stop cancels the run; nothing is requested after it"; account-wide failures mark the account out for 10 min (ends sooner: a check answering Active, Try again, a choice in the list); `refuse(ctx)` before a start; `PROVIDER_DOWN` marks nothing out.
- **§3.4, §3.5:** Ask me: the same lookup, up to 3 offers (exact, likely, differs; one per account, its best copy, as each is a "Play from ‹nickname›" button), nothing plays by itself; a chosen offer that fails brings the others back; Do nothing: no lookup.
- **§3.7:** the manual list: the source playing or failed, then every other account in saved order with its state; a choice plays like an automatic try and ends the out mark; the origin's own account is Try again; a grouped Live TV row lists its sources with no find.
- **§3.8, §3.9, §4.8:** one lease, one stream (release before each try); the library writes under the chosen item (`origin`); the next episode from the origin; previous channel and the history by the chosen item; a zap builds its context from the zap list with no origin, from `ZapEntry.accountId` else the list's account; the banner's now/next asked with its account.
- **Specs:** every `it.todo` in `core/app/playback/other-sources.test.ts` (A1–A15, B1–B7, C1–C5, D1–D4, E1–E8) becomes a passing test, IDs kept. **Task:** keep the exported `sameChannel` as it is (the same-channel adopt, PR #16's PLT note); `ui/features/player/zapping.ts`'s history copy follows E7; no UI; no contract change.

## 3. Contracts and types
- **Frozen, used as is:** `PlayContext.origin`, `PlayOrigin`, `ZapEntry.accountId` (CORE-01b), `PlaybackController`, `PlaybackState`, `AppError`, the codes, `Db`, `Clock`, `Logger`, `ReadableStore`. **No contract change.**
- **L3's, used through their interfaces:** `SourceFinder.find`, `FindOrigin`, `FindRun`, `AccountSearch`, `SourceCandidate` (`core/app/sources/types.ts`; a fake finder until CORE-19c), `PlayHolds` (CORE-19a), `AccountView`.
- **L7's own (this PR):** `createOtherSources(deps): OtherSourcesHandle` (`OtherSources` plus `load()`); `OtherSourcesList`, `SourceAccountRow`, `SourceWord`, `OtherSourcesLine` and `lineOf(state)` (the words' keys for US-65); `PlaybackControllerDeps.refuse?: RefuseStart`; `PlaybackControllerHandle.intents` (a counter bumped at each `play`, `zap`, `previousChannel`, `stop`, so the policy sees a newer action at once); `OtherSourcesDeps.intents` (that counter) and `episodePlace?` (an episode's season and number, for `FindOrigin.episode`); `NowNextLookup`'s third argument, the account (optional, so the callers that don't pass it build); `NextEpisodeDeps.catalogueAccount?`; `sameChosen`, `chosenOf` (zap.ts, exported for the UI's history).

## 4. Doc sections that apply
ADR-0020 §1.1 (PlayHolds), §1.5 (who takes part), §2.3 (levels), §2.4 (the bounded lookup), §3 in full, §4.8–§4.9 (now/next, a row's sources), §6, §8; OD-14 item 4, OD-15 item 4; 05 §4.11.7 (the words the keys name); `core/app/playback/DESIGN.md` §6.5, §8.

## 5. Files and lane
- **May write:** `packages/core/src/app/playback/**` (L7), this brief.
- **Listed edit outside the lane:** `packages/ui/src/features/player/zapping.ts` and a test beside it: its history copy compares the chosen item (E7), as the task asks.
- **Must not touch:** the frozen contracts, `core/app/sources` (CORE-19c builds the finder), `apps/web` (US-65 wires the policy, the finder and `PlayHolds`), docs/03, docs/05, docs/07.

## 6. Dependencies
CORE-01b (#23), CORE-19a (#25), DOC-0020 (#24): merged. CORE-19b (matching) and CORE-19c (the finder): a fake finder in the tests.

## 7. Test plan
- **Unit (Node, `core`), on the controller's spec harness** (fake engines, fake clock, `maxOpen ≤ 1`, no URL or secret in a log or a store, no timer left after each spec): the A, B, C, D and E specs, with a fake finder, an in-memory `Db` and `AccountView` stores; D2 and E5 over the real `PlayHolds` and the pool's test support; D3 over the real classifier.
- **UI (jsdom):** `zapping.ts`'s Last channel after a copy took its origin's place.
- **Device checks** (the owner, once US-65 is merged): two mock or real accounts with the same channel; one fails; Ask me offers it; Switch automatically plays it with the notice.

## 8. Budgets
Core code; the policy is not wired (US-65), so it is tree-shaken out of the web build: the first download stays at 145.5 / 150 KB give or take the controller's few lines.

## 9. Privacy and safety notes
The policy logs modes, tries, counts and codes only: never a nickname, a host, a title, an `AccountId` or a URL (D4). It never opens a stream itself: every try is `PlaybackController.play`, through the one lease (non-negotiable 4). It reads no catalogue: the finder does, one category at a time (non-negotiable 5).

## 10. Out of scope
The panel, the sheet, the notice and the source line (US-65); the setting row (US-66); the real finder (CORE-19c) and matching (CORE-19b); grouped Live TV (CORE-19d, US-67); wiring in `apps/web` (US-65); the favourite button's origin (US-65).

## 11. Open points
See the PR body: the `intents` extension, the now/next routing for another account in `apps/web`, a hidden page during a run, the "likely" label's reason, and the UNVERIFIED items of ADR-0020 §3.3 and §3.8.
