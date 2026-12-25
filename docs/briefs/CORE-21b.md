# CORE-21b: A copy is found fast, even when some accounts don't answer

| | |
|---|---|
| Release / milestone | v0.2 (07 §5, row 23c) |
| Priority, size | M · M |
| Lane, author | L3 core services; BE-2, with one line of the Data API and its way to the scheduler (L2), the policy (L7), the panel's words (L6) |
| Reviewer | another agent; the TL for the contract line and ADR-0020's amendment (AM-55) |
| Design PR first? | no |
| Brief written by, date | BE-2, 2026-12-25; to be reviewed by the TL |
| Status | In review (#168) |

## 1. Goal
A film doesn't play; the household has 22 accounts and some don't answer. Today each of those costs 47 s, two at a time or one after another: 4 of them make "Ask me" wait 94 s and "Switch automatically" 188 s, so no copy is ever seen (measured in #151's review). After this item one healthy account that has the film is enough: its offer is there in under 3 s, its picture is asked for in under 6 s, whatever the others do.

## 2. Acceptance criteria
From the TL's request of 2026-12-25; each is a check.
1. A lookup asks an account once, without repeats, with 6 s to begin to answer; one that doesn't answer stays silent for 5 minutes (`CORE-21`), and isn't asked again in the same failure once it had them whole.
2. Three servers at once, two beside a picture, nothing beside a start; never two requests at once to one server, whoever looks; the home server's index first. A lookup opens no stream.
3. Ask me: offers show as they are found. No key of the panel moves while it is there. The panel says that it still looks, and how to stop.
4. Switch automatically starts 2 s after the first sure copy, or at once when every account has answered; never a doubtful one.
5. The 5 minutes count from the end of the look.
6. The lists that a person opens go first, and one of the four requests stays free for them.
7. Figures before and after for 22 accounts on 8 servers, with 0, 4 and 8 dead, silent or refusing.

## 3. Contracts and types
- **`LoadOpts.answerWithinMs?: number`** (`core/data/api.ts`; the TL's yes of 2026-12-25, in place of `retry?: 'never'`): the network is asked once and has this long to begin to answer; a saved answer that is old is given as it is, with nothing refreshed behind. ADR-0020 §6 has its four rules. A page that joined a look's read asks again, with the retries, when that read fails; 0, a negative or a number that isn't finite is ignored (`answerWait`, the repository). Nothing in the ports: the runtime hears a request leave and its headers come around the raw transport (`first-answer.ts`), and gives the repository a second provider over the same scheduler, whose requests say `retry: 'never'`.
- L3, L7: `FinderLimits` gets `servers`, `serversBesidePicture`, `indexMs`, `lateMs`, `answerMs`, `betterMs`, `freshMs`; `FindOpts` gets `failure?`; the finder follows `playback?`; `first` looks at several servers at once; `looking` gets `offering?`.

## 4. Decisions, each with its reason
1. **The indexes first, all together, before any provider.** One question for each account (an index holds one account, not many), four at a time, in milliseconds. A whole answer without the film ends its account: its provider isn't asked. A home server that hangs holds the providers back for 1 s at most.
2. **Then the providers, server by server** (`sourceKey`). First the accounts whose index has the film, then those without an index; last the server that refused the film, and the accounts that didn't answer the last time.
3. **An account that keeps others waiting steps aside after 1.5 s** and is asked once more at the end, with its 6 s. This bends "once": without it three silent servers in front hold everything for 6 s, and the 3 s can't be kept. One that answers slowly steps aside 6 s after it was asked. Each has its whole turn, whatever the others on its server do (`CORE-21d`).
4. **A copy counts once its account has answered** in the last 5 minutes, by its category list if by nothing else. An index and saved lists know films of accounts that are dead; three of those would use up the three tries. A list that a person opens shows them at once, as today.
5. **Old lists** (past their 6, 12 or 24 h) are asked for again, once, before they are used: nothing is refreshed behind a look any more.
6. **Which sure copy starts:** another server than the one that failed, then the one named 4K (OD-26), then the accounts' order. After a try that failed, a copy already known starts at once.
7. **Offers:** in the order found, at most three. While it looks, the third place is kept for a sure copy; when the look ends the free places are filled best first. Three offers end it; it goes on if a chosen one fails. The panel has their room from the start; on touch, upright, Other sources… stands over it.
8. **A second language isn't sure** (the TL's decision of 2026-12-25, after `CORE-18c`): without a category of the same key, a copy that says a second language, or `other`, that the other doesn't is `likely`: an Arabic film, and an English one with Arabic subtitles in a list `EN-AR`. The same languages on both sides stay `exact`.
9. **The origin's own lists** get 1.5 s when an index can be asked, else 6 s; then the film is looked for by what its name says.
10. **One look for an item** (the TL's decision, after the first review): the list opened during a failure's look joins it, and the three places are the finder's. Two looks at once had six requests for the scheduler's four places, and healthy accounts were said not to answer.
11. **A few times in a failure** (the TL's decision, after the second review): an account has its 1.5 s, then its turns come after the others', until one of 6 s goes by whole. A turn that a choice or a start cuts short ends nothing, so an account that begins to answer after 2 or 4 s isn't lost by it. The price: one that is silent for good is asked up to 3 times (automatic) or 5 (Ask me, three choices that fail).

**Not held** (test clock; a provider answers in 300 ms): the first offer comes at 3.6 s instead of 3 when 8 accounts on 8 different servers are silent and stand first, the first time only (they go last afterwards); and without any index, when the only account that has the film is the last of 22, the offer comes at 4.2 s with nobody dead and at 6 s (start 8 s) with 8 silent. Three accounts that begin to answer and then take long hold the others for 6 s.

## 5. Files and lane
`core/data` (`api.ts`, `first-answer.ts`, `shared-flights.ts`, `catalogue-repository.ts`), `core/worker/runtime.ts`; `core/app/sources` (`finder.ts`, `server-lanes.ts`, `by-title.ts`, `limits.ts`, `types.ts`); `core/app/playback/other-sources.ts`; `ui/features/player` (`sources.tsx`, its styles, two words). ADR-0020 §2.4, §3.3, §3.4, §3.7; 03 §3.4.3; 05 §4.11.7.

## 6. Dependencies
`CORE-21` (#151). `UI-18` redraws the panel: the change there stays small.

## 7. Test plan
Unit, over the real data runtime and scheduler with the test clock: the limit, the lanes, the order, stepping aside, a dead server, the start's 2 s, the offers' places, silence from the end, the abort, the list opened during a look, a start, slow lists, one failure (`finder.wait.test.ts`); the household of 22 accounts and its figures (`other-sources.wait.test.ts`); `answerWithinMs` (`answer-within.test.ts`); the panel's keys at eight sizes (`player-sources-layout.browser.test.tsx`). **Device check:** a film that fails, on the CHiQ and the Fold, with an account whose server is off. UNVERIFIED until then: how long real providers take, and that the Android app's transport gives its headers before the body.

## 8. Budgets
All in the lazy other-sources chunk (35.6 → 38.8 of 60 KB); the contract's few bytes go to the data worker.

## 9. Privacy and safety notes
Rule 4: no stream is opened by a look, and one ends when a copy starts. Rule 5: the same lists as before, fewer. Rule 12: counts and durations only.

## 10. Out of scope
Channels (`CORE-21c`); one question to the home server for all the accounts (it needs a route); the sheet's own look (`UI-18`).

## 11. Open questions
None. `SourceCallOpts.retry` was asked and isn't added: the second provider stays (TL, 2026-12-25).
