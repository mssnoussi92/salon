# CORE-21: The finder asks the home server's index by title

| | |
|---|---|
| Release / milestone | v0.2 (07 §5, row 23c) |
| Priority, size | M · M |
| Lane, author | L3 core services; BE-2, with the lines it needs in L7's policy, L6's words and the composition root |
| Reviewer | another agent; the TL for ADR-0020's amendment (AM-51) |
| Design PR first? | no |
| Brief written by, date | BE-2, 2026-12-25; to be reviewed by the TL |
| Status | In review (PR #151) |

## 1. Goal
A film that fails on one account must be found in the household's other accounts, whatever their providers call their categories. Today the finder (ADR-0020 §2.4) opens only categories whose key equals one of the film's own categories' keys. Two providers rarely share one, so with 22 accounts nothing is ever found, and the player says "Not in your other accounts", which is false.

**Before and after,** `FR: Larkhollow (2021)` failing in `FR • CINEMA` (names invented; from `finder.by-title.test.ts`):

| Account, its category | Its title | Before | After, with an index | After, without one |
|---|---|---|---|---|
| 2, `VOD \| FR - ACTION` | `✅ Larkhollow (2021) FR HD` | not found | exact | not looked at entirely |
| 3, `\|FR\| FILMS 2024` | `FR - Larkhollow 2021` | not found | exact | not looked at entirely |
| 4, `Latest Fr Movies` | `Larkhollow` | not found | likely (year unknown) | not looked at entirely |

The same film written `Larkhollow (2021)`, without `FR:`, in `FR • CINEMA`: a `Larkhollow (2021)` in `VOD | AR - ACTION` or `VOD | FR - ACTION` is likely, never exact, because nobody says the language (§4, 7).

**When it acts.** No screen of the app builds an index yet: `createAccountIndexes` comes with Search (`US-37`) and the smart categories' screens (`US-64`), then with Movies and Series (`US-72`; OD-30). Until one of them ships, the household gets the honest words and the order of the servers (§2, 5 and 6); the lookup by title begins with the first index.

## 2. Acceptance criteria
From the owner's report of 2026-12-24 and the TL's request; each is a check.
1. A film, a series, or an episode (its series, then its season and number) is looked for in an account's index by title. The hits go through `core/domain/matching`'s levels: a remake of another year or `Larkhollow 2` is never a copy.
2. Without an index, or an answer from it, the categories of the same key are read as before. No build is asked for (OD-23, OD-27).
3. What the account's library hides, adult categories included, is neither asked for nor offered. An index is asked for adult titles only when the film is one; in a category of the same name the library's own switch decides, as since `CORE-20`.
4. A zap, Back or a newer play stops the question; nothing is asked after it.
5. "Not in your other accounts" is said only when each account was looked at whole, none being left out (for a channel since `CORE-21c`; its lookup asked no index before).
6. After a refusal, the accounts of another server are tried before those of the same one.
7. No title, query, account, index or address in a log (rule 12).
8. Nothing starts by itself in another language, or as another film of that name, because neither side said.
9. An account that didn't answer isn't asked again for 5 minutes by what follows a failure.

## 3. Contracts and types
None of `core/ports` changes: `CompanionClient.index.search`, `Account.indexRef` and `ServerCapabilities.features.searchIndex` are consumed as they are (frozen). Added in L3 and L7, proposed here:
- `TitleIndex { refOf(id); search(id, request, signal): Promise<SearchResults | 'no-index' | 'unanswered'> }`, `SourceFinderDeps.index?`, made by `createTitleIndex` (`core/app/search`);
- `AccountSearch`'s `not-found` has `partly?: true`; `FindOpts.refused?: readonly AccountId[]` and `skipSilent?: true`; `FinderLimits.silentMs`;
- `OtherSourcesState`'s `none` has `doubt?: 'unsure' | 'partly'`; two lines of `lineOf`; the word `partly` in the list.

## 4. Decisions, each with its reason
1. **The index first, the categories after.** One question answers for the whole account in milliseconds and downloads no list; two categories cost up to two big downloads and see a part. The categories follow when there is no index or no answer, or when an index of more than 24 h (US-37 AC3) knows no copy, because new films are the ones it lacks.
2. **The question** is the title's folded words, without the year: a copy that gives none would be missed. The match rules read the year. The account's own category list (cached 6 h) is still read, for what to leave out.
3. **"Not looked at entirely".** An account without an up-to-date answer that shows no copy is `partly`. So is one whose answer is full (50 titles or 50 KB; the home server doesn't say so, the device counts), or whose index has the title in a category that isn't on the account's list, or whose list comes back empty; the categories then follow. A title in no category shows by its own languages, as in Search. An account that is left out (busy, out, expired, disabled, login missing) counts the same for the panel. The panel then says "Not found. Some accounts couldn't be searched entirely." (since `CORE-21c` "Nothing found so far. Some accounts aren't fully searched yet."). Under Switch automatically, a copy that isn't sure is still not played, and the panel says where it is: "Perhaps in another account: see Other sources".
4. **Accounts with no index** need no note: `planOf` already asks for every one of them at the next opening of Search or of a smart category, and from `US-72` on of Movies or Series (OD-30). Only an index the home server has lost (404) is forgotten from the account's record.
5. **Memory:** still 200 results for 12 h. An account without a sure copy is looked in again once it has another index; nothing found isn't kept when its index was old or didn't answer. The home server is left alone for 30 s after a silence, for all accounts.
6. **Another server first.** The policy tells the finder whose stream or server failed (`NEXT_COPY_TRIGGERS`, `PROVIDER_UNREACHABLE`); the other accounts there go last. In Ask me the three offers follow it too, within a level. Not after "in use elsewhere", "expired" or "refused": those say nothing of the server. `failedHere` and `CORE-20`'s order inside one account don't change; `CHORE-CARDS-19` (#146) touches other lines.
7. **What nobody says is not a match** (ADR-0020 §2.3, after the review of #151). `exact` also meant "neither says its language" or "neither says its year". A category of the same name vouched for that; a whole account doesn't. The index gives such a title as `likely`, unless its category has the film's own category's key. `sub` and `other` name no language: French subtitles are never replaced by Arabic ones. A person can still choose it.
8. **An account that doesn't answer** (or refuses) rests 5 minutes, as one in use elsewhere: each new try asked it again, up to 47 s each time. Its answer, a newer check that says Active, or a list that a person opens end that.
9. **A film's page and the player's list** have the same blind spot: their other accounts come from this finder (`card-copies.ts`). The same lookup serves them, with no change there.

**How long a failure waits** (computed from the timeouts; UNVERIFIED on a device). With an index and the category lists cached: milliseconds an account, 3 s once if the home server is silent. Without: a category list of 10 s and 4 tries is up to 47 s for a provider that is down, and each category up to 127 s. `first` looks at accounts one after another, so each dead provider before the right one adds its 47 s, once in 5 minutes; `all` looks at two at a time. See §11, 2.

## 5. Files and lane
- `core/app/sources`: `by-title.ts` (new), `finder.ts`, `types.ts`; `core/app/search`: `title-index.ts` (new), `index-search.ts` (its type only).
- L7: `core/app/playback/other-sources.ts`. L6: `sources.tsx`, `sources-sheet.tsx`, the messages. L5: `apps/web/src/app.ts`, `other-sources-parts.ts`.
- ADR-0020 §2.4, §2.5, §3.3, §3.7; 03; 05 §4.11.7. Not 07 nor the decisions log (the TL's).

## 6. Dependencies
`CORE-16` (merged). `US-37` or `US-64`'s screens, before any index exists.

## 7. Test plan
- **Unit** (`finder.by-title.test.ts`): the real data runtime and the real matcher over four invented providers that name everything differently: a remake, an Arabic title in another spelling, no index, an old one, one that is gone, a home server that is away, a hidden and an adult category, the abort, the logs. `title-index.test.ts`, `other-sources.test.ts`, `player-sources.test.tsx`, `apps/web`'s `other-sources.test.ts` (the request as it leaves).
- **E2E:** none. **Device check:** once an index exists, a film that fails, on the CHiQ, with accounts of two providers.

## 8. Budgets
First download ≤ 150 KB: this code is in the lazy other-sources chunk (≤ 60 KB). An answer of the index is under 50 KB.

## 9. Privacy and safety notes
Rules 5 (no full list: one question, no list), 12 (the logs carry counts), 4 (no build and no stream beside what plays). The request goes to the home server only, by its index ID, without an address or a login.

## 10. Out of scope
- **Channels (`CORE-21c`; done, AM-87; `CORE-21b` is the wait).** The same fault is there: `FR • SPORT` and `|FR| SPORTS` have different keys, so another account's Channel A isn't found, and a grouped row's sources are only those of its own group. The index holds channels too. The fix: ask it with the channel's key for `kind: 'live'`, keep the same levels, and add what it finds to the row's sources. Two things to settle there: a channel's name without a language (`Channel A`) exists in many countries, so `likely` must stay unplayed; and `partly`, which a channel always gets today, then says something.
- **One refused account (`CORE-21d`; done, AM-61).** One silent or cut-off account and one that is slow to begin made their server count as down, and the good copy of the slow one was lost. Now each account has its whole turn, whatever the others on its server do: ADR-0020 §2.4 item 4bis.
- **The match rules' data (`CORE-21a`).** Pairs found by the index and refused by the rules, checked with invented names:
  - may be dropped from a film's or a series' key, no wrong film passes: `bluray`, `bdrip`, `brrip`, `webrip`, `hdrip`, `dvdrip`, `hdtv`, `hdcam`, `hdts`, `remux`; `فيلم` before a film and `مسلسل` before a series, when two other words remain;
  - stay as they are, because a title may use them: `new`, `vod`, `cam`, `web`, `french`, a date, `S01`, a code with no mark before the year (`Larkhollow FR (2021)`), `&` against `et`, `Lark Hollow` against `Larkhollow`, a title written in two scripts.
- **The languages of a category (ADR-0019's data, the PO's).** `FR • CINEMA`, `VOD | FR - ACTION` and `Latest Ar Movies` give no language: `•` is no separator, and a code counts only as the first word before one. Their films are `likely` at best unless their own name says the language, so Switch automatically leaves them out. Changing it also changes which categories are shown.

## 11. Open points
1. **When the catalogues are prepared:** settled by OD-30. Opening Movies or Series may start it, once a day a provider at most (`US-72`'s sixth pull request); this lookup then has an index without anybody opening Search.
2. **The TL:** in automatic mode, give each account a few seconds (8, say) before the next one is looked in? Not built.
3. UNVERIFIED: every duration above; how often real names meet the rules, before the owner's device test.
