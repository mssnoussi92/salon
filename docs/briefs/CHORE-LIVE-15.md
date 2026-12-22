# CHORE-LIVE-15: follow-ups of Live TV across the accounts (the list over the video in parts, the Content languages sentence, one `AboutAccount`)

| | |
|---|---|
| Release / milestone | v0.1, round 14: several accounts together (fixes to US-67b, PR #57, and US-68, PR #59) |
| Priority, size | M; S |
| Lane, author | L6 Features; FE-3 |
| Reviewer | A different agent (FE-2: the player's list) |
| Design PR first? | no: ADR-0020 §4.5, 05 §4.6 and §4.17 have the design; no contract change |
| Brief written by, date | FE-3 for the orchestrator, 2026-12-22, from the round's task and the two reviews (no row in 07) |
| Status | In review (PR #65) |

## 1. Goal
Three points the reviews of #57 (note 2) and #59 (suggestions 1 and 2) left. The first is one the owner meets with trial accounts that expire: with one account down, a category opened in the channel list over the video showed nothing until that one failed (03 §6.2: up to 47 s for the categories, and 127 s for a category's channels when the server never answers), while Live TV shows the other accounts' channels after a second. Merged before the owner's test on the Fold 4.

## 2. Acceptance criteria (from the task, as checks)
- **F1. A part answer shows.** An entry opened in the list over the video, not cached, with an account slow or down: the others' rows show by Live TV's rule (at once when the entry's first account is in or has failed, else 1 s after the first part), with Live TV's foot: "Loading the other accounts…" while one is awaited, "“‹nickname›” didn't answer." (or "too big for this device") once it is left out.
- **F2. Nothing moves.** When the rest arrives, the focused row (TV, desktop) and the first row on screen (desktop, touch) stay where they are, also when the late account becomes the row's first source.
- **F3. The zaps walk what was seen.** A channel chosen from a part zaps in that part's order. Once the list has been open with the rest in it, the zaps walk the longer list from the channel playing, with no new stream.
- **F4. The categories too.** The list's categories asked every account the same way: they show by the same rule.
- **F5. The sentence goes** (05 §4.17's frames; PO decision by the orchestrator, 2026-12-22). In Settings → Content languages, with two servers or more, the chooser takes the place of "Salon shows the categories in these languages."; with one server, and in the first run, nothing changes.
- **F6. One helper** for an error panel about another account than the one in use, in a place both screens may import, with no growth of the first download.

## 3. Contracts and types
- **Frozen, consumed as is:** `GroupedLive.rail/channels(…, { onPartial })`, `GroupedRail`, `GroupedChannels`, `GroupNote` (`@salon/core/app`); `PlayContext.zapList`; the controller's adoption of a playing channel's new context (`core/app/playback/DESIGN.md` §8.5). **No contract change.**
- The features' own: `live/parts.ts` (`PARTIAL_WAIT_MS`, `held`, `firstIsIn`, …: the rule, moved out of `grouped-model.ts`); `live/foot.tsx` (`Foot`, `listExtent`); `errors/about-account.tsx` (`<AboutAccount id>`); `ChannelGuide.across` and `ChannelGuide.keyOf` (the grouped row's key: `ZapEntry.itemKey` changes with the first source); `Zapping.relist(ctx, from): boolean`.

## 4. Doc sections that apply
ADR-0020 §4.5 (part answers, notes), §4.8 (zap lists); 03 §6.2 (timeouts and retries: 47 s for the categories, 127 s for a category's channels); 05 §4.6 (the foot's words), §4.11.3 (the list over the video), §4.17 (the chooser's frames), §5.5 (positions). Reviews of #57 and #59.

## 5. Files and lane
- **L6:** `features/player/{guide-model,zapping,player-model}.ts`, `guide.tsx`, `guide.module.css`; `features/live/{parts.ts,foot.tsx,foot.module.css}` (new), `grouped-model.ts`, `across.tsx`, `live-screen.tsx`, `live.module.css`; `features/languages/languages-screen.tsx`; `features/errors/about-account.tsx` (new); their tests; this brief.
- **Must not touch:** the player's bottom row and banner styles (BUG-PLY-14), `core/**`, docs/05, docs/07.

## 6. Dependencies
US-67a, US-67b, US-68, CORE-19d: merged. Gate 0: none.

## 7. Test plan
- **Unit:** `guide-parts.test.ts`: one account late, one that never answers: the rule and its second, the foot, the row keys, rows that stay when their account fails later, the zap list of a part, `relist` when the panels close, the list handed over by Live TV read once behind, the categories in parts. `zapping.test.ts`: `relist` and when it refuses.
- **Component (real shell, focus engine, virtualiser):** `player-guide-parts.test.tsx`: TV keys (focus on its channel, OK, the next zaps), desktop and touch (the scroll grows by the rows that joined above), French, Try again on an entry that came empty. `servers.test.tsx`: the sentence with two servers and with one.
- **Browser (ui-layout):** 882 × 344: three switches show before any scroll.
- **Look:** a test build, three mock accounts behind a proxy that delays one and holds another: TV 1920 × 1080, desktop 1366 × 768, touch 412 × 915, 344 × 882, 884 × 1104 and 882 × 344 (French).
- **Device checks (owner, Fold 4):** with an expired trial account, open the channel list over a channel, then another category; Content languages folded, on its side.

## 8. Budgets
First download unchanged; the lazy player chunk ≤ 60 KB; all CSS ≤ 45 KB.

## 9. Privacy and safety notes
Nothing new is stored or logged; the foot shows nicknames only. Rule 4: `relist` hands the playing channel's own context back and starts nothing. Rule 5: one category per account at a time, as before.

## 10. Out of scope
Asking again an account that didn't answer while the list stays open (Live TV asks it when it opens again); the failure panel of a grouped entry in this list (section 11); the shell's own whole-page variant (`shell/account-page.tsx`, L5).

## 11. Open points
- When every account of an entry fails, this list's panel offers **Replace details** for the account in use, not the one that failed (Live TV wraps it in `AboutAccount`): a follow-up, orchestrator.
- 05 §4.11.3 could say that the list has §4.6's foot, and §4.17 that the chooser takes the sentence's place (UX).
- UNVERIFIED on the Fold 4 and on a real expired account.
