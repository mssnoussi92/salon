# CORE-21c: A channel is asked of the accounts' indexes

| | |
|---|---|
| Release / milestone | v0.2 |
| Priority, size | M; M |
| Lane, author | L3 core services; BE-2, with the lines it needs in L7's policy and L6's words and sheets |
| Reviewer | A different agent |
| Design PR first? | no: no contract changes |
| Brief written by, date | BE-2 for the orchestrator, 2027-01-02 |
| Status | In review; stands on `CHORE-NAMES-21` |

## 1. Goal
The owner asked why Sources says "Not looked at entirely" beside their accounts. For a channel it said so each time nothing was found, because only the categories of the same name were read. A channel is now asked of each account's index on the home server, as a film is since `CORE-21`.

**Before and after,** `FR: Channel A HD` failing in `FR • SPORT` (names invented; from `finder.by-title.test.ts`):

| Account, its list | Its channel | Before | After, with an index | After, without one |
|---|---|---|---|---|
| 2, `\|FR\| SPORTS` | `\|FR\| CHANNEL A FHD` | not looked at entirely | exact | nothing found so far |
| 3, `FRANCE HD` | `Channel A ᴴᴰ` | not looked at entirely | exact | nothing found so far |
| 4, `SPORT` | `CHANNEL A 1080` | not looked at entirely | likely (language not stated) | nothing found so far |
| 5, `FR \| NEWS` | none | not looked at entirely | not found | nothing found so far |

## 2. Acceptance criteria (the orchestrator's, as checks)
1. The channel's lookup asks each account's index by the channel's name, `kind: 'live'`: the indexes first, then the providers, with the same lanes and times. The same levels judge what comes back.
2. What isn't sure stays `likely`: in the list, never played by itself.
3. A grouped Live TV row's sources get what it finds, without moving a row that is drawn.
4. `partly` is said for a channel only when the account has no index that is up to date, or its answer was cut (or the other cases of a film: `CORE-21` §4, 3).
5. The words: "Nothing found so far", "Rien trouvé pour l'instant"; "Nothing found so far. Some accounts aren't fully searched yet.", "Rien trouvé pour l'instant. Certains comptes ne sont pas encore parcourus en entier." They fit at 344 px and on the TV.
6. Never a whole catalogue on the device; one question an account at most; budgets unchanged.

## 3. Contracts and types
None of `core/ports` changes. L3's own: `FinderLimits.maxChannelCopies` (6), `channelFactsOf` and `compareChannels` (`core/domain/matching`). L6's own: the label `channel`.

## 4. Decisions, each with its reason
1. **The country takes the place of the year** (ADR-0020 §2.3). `exact` from an index: a category of the same key, the same country, or no country on either side and the same language. Another language stays `differs`, as for a film: a match in German is better than none, and the list says it.
2. **In doubt, the copy is in the list and never plays by itself; it is dropped only when the names themselves say that it's another channel** (the orchestrator's decisions after the first review). `likely`: a country or a language that one side alone says; two countries by the lists' names, which say where a provider files a channel; a `+` that one name alone has, in a list of the same name too; events, which each provider numbers in its own way. Dropped: two countries' codes in front of the names (`MA:`, `TN:`). A country's word inside the name is a part of the name. The list says "May be another channel" where a film would say "Year unknown".
3. **Six copies an account at most,** the surest first: a name without a language may be there in fifty lists. Those of a list of the same name all stay, as before.
4. **An answer that was cut, or an old index,** sends the finder to the categories of the same name when it gave no sure copy. A film goes there only when it gave none at all: a channel's name is short, and a full answer may leave the right one out. What was found before this item is still found (`by-title.test.ts` runs a table of names through both rules; two countries' codes are the one exception).
5. **A grouped row:** its sources first, at once. Then the finder is asked for the accounts that it is without: after a failure, in the player's list, and in the row's sheet once it opens (it did so for a favourite only, `US-72`). The rows of Live TV don't change.

## 5. Files and lane
`core/domain/matching/{channels,index}.ts`; `core/app/sources/{by-title,finder,limits,types}.ts`; `core/app/playback/other-sources.ts`; `ui/features/player/{sources-model,guide-model,messages.*}.ts`; `ui/features/live/{grouped-rows,elsewhere,live-view}.ts`.

## 6. Dependencies
`CHORE-NAMES-21` (the name without its quality).

## 7. Test plan
- **Unit:** `channels.test.ts`, `by-title.test.ts`, `finder.by-title.test.ts` (the real data runtime, the home server's own matcher; 22 accounts, one question each), `other-sources.test.ts`, `sources-model.test.ts`, `grouped.test.tsx`, `guide-model.test.ts`.
- **Layout, in Chromium:** `player-sources-layout.browser.test.tsx`, the words at 344 × 882, 882 × 344, on a laptop and on the TV, in both languages.
- **Device check:** a channel that fails, on the TV, with accounts of two providers whose indexes are ready.

## 8. Budgets
First download ≤ 150 KB, the lazy other-sources chunk ≤ 60 KB (`build:check`). The home server: 22 questions a failed channel, of the 1,800 searches a minute that it takes; a channel's answers are remembered for 12 h.

## 9. Privacy and safety notes
As `CORE-21` §9: one question, no list, no build, nothing logged of the name, the accounts or the answer.

## 10. Out of scope
- **When a device learns that an index exists** (§11, 1): a contract.
- A search by a person: unchanged.

## 11. Open points
1. **A device that has just received its accounts knows none of their indexes,** though the home server has them: `Account.indexRef` isn't in the handoff. It learns of one from the answer to `POST /index/builds`, which it sends when Search or a smart category opens (ten a minute at most), or in Movies and Series after two quiet minutes, one account a provider's server. Until then its accounts say "Nothing found so far". The ways out, none of which starts a build, are in the pull request.
2. UNVERIFIED with the owner's lists: two Arabic channels of one name whose lists say no country (`AR | GENERAL`, `AR | NEWS`) count as the same one, and may be of two countries.
