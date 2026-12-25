# ADR-0020: Several accounts together: other sources, grouped Live TV and "All accounts"

- **Status:** Accepted (2026-12-20). Proposed on 2026-12-19 in the design PR `ADR-0020-SOURCES` (#16); the owner answered its open questions in OD-15 (2026-12-20), and `DOC-0020` (PR #24) amended it for them: the account chooser and the "All accounts" view (§9), Home across accounts (§10), Movies and Series before the companion (§11), another account's catalogue on a screen (§12). `DOC-R15` amended §10.2, §10.8 and §11.2 on 2026-12-22, with what `CORE-11c` and `CORE-19f` built. Round 13 builds step 1 (other sources) and its foundations; round 14 grouped Live TV, the chooser and Home across accounts (§8).
- **Related:** decisions log OD-15, OD-14 item 4, OD-11 items 2 and 3, OD-10 (try first), OD-09 item 6, OD-08; PRD `ACC-05` (brought into v0.1 by OD-14), `ACC-14` lite, US-65 to US-69 (DOC-0020), US-07, US-16, US-19, US-20, US-22, US-24, US-25, US-26, US-32, US-40, US-46, US-63; ADR-0004 §5, §7 (one category at a time, the byte guard); ADR-0005 §1 (the lease); ADR-0007 (scopes); ADR-0008 §4 (credentials in the worker); ADR-0011 (one resident index); ADR-0019 (classifier, normaliser, visibility); 03 §3.3, §3.4.3–§3.4.5, §3.6, §4.5, §4.9, §4.11, §5.1, §6.3; 05 §4.4–§4.7, §4.11.7, §4.12, §4.17; [ideas list](../ideas-beyond-the-provider.md) "Several accounts together"

## Context
- **OD-14 item 4** brings "several accounts together" forward, design first, in three steps: (1) **other sources**: when a channel or a film fails, Salon looks for the same title in the household's other saved accounts, automatically or by the person's choice, and the player's menu offers a source change at any time; (2) **grouped Live TV**: categories with the same name across accounts become one, with one row per channel and its sources; (3) **one dashboard** for every account, with the companion. Its rules: OD-10's "try first"; one stream per screen, released before another account's stream opens, each account counting its own connections; never a full catalogue, one category at a time per account; matching by normalised name, and the source in use always shown.
- **What exists:**
  - The data runtime (`CORE-07c`) already keeps one session per `AccountId` in a map, and `DataClient.catalogue(accountId)` and `resolvePlayback(accountId, …)` serve any open session. What keeps it to one is `SessionService`: `activate` closes the old session before it opens the new one (03 §4.9). `AccountService.clearCache` opens and closes a short session of an account that isn't active.
  - The catalogue cache is keyed by `AccountId`, its 50 MB budget by `sourceKey` (03 §5.1, §5.3). The byte guard is per request: each provider gets the profile's `maxCategoryBytes` (ADR-0004 §7, OD-13).
  - `PlayContext.accountId` names the account a stream is resolved from, the failure classifier checks that account, and the lease is one per app whatever the account (ADR-0005 §1).
  - **A `SourceKey` names a host, not an account.** Two subscriptions on one panel share a `sourceKey` and a `libraryKey` but have their own credentials, packages of channels and connection counts. So sessions, lookups and connection facts are keyed by `AccountId` here; library records stay keyed by `libraryKey` (the account's `sourceKey` at creation, OD-11 item 3).
  - Names differ across providers: prefixes (`FR:`, `|FR|`), quality tags (`HD`, `FHD`, `4K`), years in brackets, version tags (`MULTI`, `VOSTFR`); category names too (`FR | Sports`, `fr - SPORTS`, `French Sports`, and on live `France Sports`). CORE-18a's normaliser and classifier already fold the spellings and read the language parts.
  - US-24 (live auto-reconnect) and US-46 (film recovery) retry the same source three times before a failure shows. OD-14 item 3 (round 12) shows a failure as a panel above the player's bottom bar, with the controls still usable: the other-source offers go into that panel.
- **OD-15** (2026-12-20) answers the open questions and adds a view: with two or more saved accounts, **"All accounts"** is the default (Live TV grouped, Home's Favourites and Continue watching from every account), and an **account chooser** offers "All accounts" first, then each saved account; one account chosen shows only that account, as the app does today; the choice is kept on the device. Every saved account takes part except the expired or disabled ones, with no per-account switch. Movies and Series with one card per title still wait for the companion; this ADR decides what they show under "All accounts" before it. "Ask me" stays the default when a stream fails until the owner says otherwise.

## Decision

### 1. Reading another account while one is in use: lookup sessions
1. **One `SourceSessionPool` on the main thread** (`core/app/sources`, L3) owns every data session of the saved accounts. It is the only caller of `DataClient.openSession` and `closeSession` for them. `SessionService` (the account in use), `AccountService` (clear cache), the finder (§2.4), grouped Live TV (§4) and the play holds (below) take **holds** from it: `hold(accountId, purpose)`, purpose `active`, `play`, `lookup` or `maintenance`.
   - A session opens at its first hold, with the secrets read from the `SecretStore` and sent once to the data runtime, as today (ADR-0008 §4). Holds of one account share one open.
   - It closes when its last hold goes: at once after `active` and `maintenance` (a switch still wipes the old account's credentials at once, 03 §4.9), 10 min after the last use for `lookup` and `play`.
   - **`play` holds have one owner, `PlayHolds`** (`core/app/sources`, L3). The composition root wraps the controller's `resolver` with it.
     - Before every `resolvePlayback` for an account that isn't the active one, it takes a `play` hold on that account. This covers whatever started the playback: a copy, a grouped Live TV row, a zap or previous channel across accounts, US-24's tries, a reopen, the busy retry, Try again, an external player.
     - So a session that the idle delay or the limit closed opens again before the resolve. (The worker answers a call for a closed session with `UNKNOWN`, which is no fallback trigger.)
     - It keeps one `play` hold, for the account playing. It lets it go when playback leaves that account: the controller's state is `idle`, or names another account. `failed` on that account keeps it, for Try again.
     - "The active one" is the account whose `active` hold is open now. During a switch that is no account until the new account's hold has opened, so a resolve then takes a `play` hold (a hold on an open session opens nothing). A switch stops playback first (03 §4.9), so no resolve should run during one anyway.
     - The other-sources policy and grouped Live TV take no `play` hold of their own.
   - **Not through the pool:** the page session (`apps/web/src/session.ts`, `createPageSession`: a sign-in kept for the page only, with no saved account) keeps its own one account and its own calls. Several accounts need saved ones, so it takes no part.
   - **A replace** writes the new secrets to the `SecretStore` before the pool drops the account (item 4). So the next hold, clear cache's `maintenance` hold included, opens with them. Today `AccountService.replace` hands the draft's secrets to clear cache; `CORE-19a` keeps the order "secrets first, then drop, then hold" when it moves that onto the pool.
   - Why a pool: the runtime already keeps sessions per account; what is missing is one owner. Without it, a switch or a cache clear would close a session the finder uses (`openSession` of an open account replaces it, `closeSession` wipes it).
2. **A lookup session is an ordinary data session.** No Data API change:
   - its own `SourceProvider`, with `role: 'device'` and the profile's `maxCategoryBytes` (the byte guard per request);
   - its own `CatalogueRepository`: cache entries under its `AccountId`, the usual TTLs and oversize markers, counted against its `sourceKey`'s 50 MB budget like any session's;
   - the runtime's one `RequestScheduler`, shared (4 requests at a time, 03 §3.3). A scheduler per account would let a TV parse twice as much at once; lookups are few and bounded (§2.4).
   - "Read-only" is a rule on who uses it: only the finder, grouped Live TV, the other-sources policy and, under "All accounts", `AccountCatalogues` (§12: Home, the Movies and Series screens, the detail and series pages, the next episode) read another account (categories, items, details, now/next, and the stream of a copy). `CatalogueService` (frozen) still follows only the account in use, so no existing screen shows another account's data by accident.
3. **Credentials** come only from the `SecretStore`, read at the open and not kept by the pool. They stay in the worker's memory while a hold or the idle delay lasts; the worker's redactor already gets every secret it holds. Never in a route, a log, the library or a report. An account whose secrets are gone (`STORAGE_LOST`) is left out of lookups, logged once per page with its code only.
4. **Limits.** At most 4 lookup sessions besides the active one: past that, the least recently used session with only `lookup` holds closes. A session with a `play` hold never closes. Every session of an account closes at once when the account is removed or replaced; a replaced account opens again with its new secrets at its next hold. Remove all accounts and Reset close them all. Logs carry the purpose and a code, never a nickname, a host or an `AccountId`.
5. **Which accounts take part** (OD-15 item 3): every saved account, in the Accounts manager's order (US-06), in "All accounts" (§9) and in other sources (§3), except one whose last status is expired, banned or disabled, or whose countdown has run out. An account whose status is `unknown` takes part (OD-10: try first).
   - No per-account "take part" switch: choosing one account in the chooser is how to see one alone (§9).
   - The chooser narrows what the screens list, not where a failed stream looks: with one account chosen, other sources still look in every taking-part account, under their own setting (§3.1). This reads OD-15 item 3 ("every saved account takes part … in other sources"); the owner may correct it.
   - An account that is out is still listed in the chooser, marked, and can still be chosen alone (US-07 AC3: an expired account still switches, and Home shows its banner).

### 2. Matching across accounts
Pure functions in `core/domain/matching/` (L3), built on CORE-18a: `foldWords` (ADR-0019 §7 steps 1–7) and the content-language rules. Their own words and limits are data (`MATCH_RULES`, with a `dataVersion`), tuned in data PRs with fixture tests. **Exact keys only:** a match is never guessed, partial names never merge, and every candidate says how sure it is.

1. **Category key** (grouped Live TV, and the finder's first step):
   1. same kind only; an adult category matches only an adult one;
   2. equal language tags (`Category.langTags`); an untagged category matches only an untagged one;
   3. the **topic words**: the folded words of the name that no classifier rule consumed (prefix, markers, language words, country names), each once, sorted. The classifier returns them (`CategoryClassification.unclaimed`, L3's own type, round 13);
   4. when the topic words hold both Latin-script and Arabic-script words, only the Latin ones count: a bilingual name is a translation (`Sports | رياضة` and `Sports` share a key);
   5. no topic word and no tag: no key, never grouped;
   6. *(2026-12-25, AM-48)* the **places**: the countries and languages that the name says and its tags don't, whatever their spelling (`CategoryClassification.places`). `other` doesn't say which language, nor `ar` which country: `TR | Sports` and `DE | Sports` shared a key, and so did `Tunisia` and `Egypt`. A code that isn't read stays a topic word, so it tells names apart too.

   So `FR | Sports`, `fr - SPORTS`, `French Sports` and, on live only, `France Sports` share one key, and `TR | Sports`, `TR • Sports` and `Turkish Sports` another; `Sports`, `Sports HD`, `DE | Sports` and `Sports [مترجم]` each stay apart.

   A key is stored nowhere: it is made again from the names each time. A hidden category is kept by its ID and its name, a smart category's left-out ones by their names, so both survive a change of the key.
2. **Item facts** (one function for channels, films, series and episodes' series):
   1. **title words:** `foldWords(item.name)` without a leading prefix code (the classifier's prefix rule), the markers (the classifier's), `MATCH_RULES.qualityWords` (`hd`, `fhd`, `4k`, `hevc`, `1080p`, `backup`, …) and `versionWords` (`multi`, `vf`, …), and for films and series the year word (item 2);
   2. **year** (films and series): `item.year`, and its last word in the name is the year word; else the last 4-digit word between `yearMin` and `yearMax`, taken only when another word remains (`1917 (2019)` gives title `1917`, year 2019; `1917` alone keeps its title, with no year). Live items take no year;
   3. **language facts:** the item's own markers, plus its prefix code's tag, or when it has none its category's tags;
   4. **key:** the title words in order, joined by one space; no word left, no key. Digits stay words: `Channel 1` and `Channel 2`, `Channel A +1`, `The Long Film 2` are other items.
3. **Levels,** an origin against a candidate of the same kind:
   - **no candidate:** the keys differ; or both years are known and differ (a remake is another film); or, for an episode, another season or number;
   - **exact:** same key, the years equal or both unknown, and the language facts not in conflict (they share a tag, or both are empty);
   - **likely:** same key, but one year unknown, or one side's language facts empty;
   - **differs:** same key, language facts in conflict (both non-empty with no tag in common: `VOSTFR` against a copy in a category tagged `fr`, `FR:` against `DE:`). `VF` gives no fact: it is a version word (item 2.1).

   **`exact` needs a category of the same key, or facts** (since `CORE-21`). A category of the same key (item 1) vouches for two that don't say their language, or their year; the index (item 4.2) looks in a whole account, where nothing does. What it gives is `exact` only when both give the year and share a tag that names a language (`fr`, `ar`, `en`, `dub-ar`; not `sub`, which says no language, nor `other`, which is any but three) and neither says a second language, or `other`, that the other doesn't (`CORE-21b`: a list `EN-AR` may hold English films with Arabic subtitles, so its copy of an Arabic film isn't sure), or when one of its categories has the key of one of the origin's; else `likely`.

   Automatic switching takes `exact` only. The manual list shows all three, labelled. Ties (`Channel A HD` and `Channel A FHD` in one account) keep the provider's order; none is dropped.
4. **The bounded lookup** (`SourceFinder`, `core/app/sources`, L3). To find an origin item in another account it reads, one at a time (in several accounts at once: item 4bis):
   1. that account's category list of the item's kind (cached 6 h);
   2. *(films, series and episodes; since `CORE-21`)* **its index on the home server, asked once by title** (ADR-0011 §2): the title's words without the year, and without adult titles when the origin isn't one. What the account's library hides is left out on the device, once the account's category list is read (`CORE-21b`). Item 3's levels judge what comes back. An index of at most 24 h has answered for the whole account, unless its answer is full (50 titles or 50 KB), or it has the title in a category that the account's list doesn't have, which nobody can say is hidden or not (so never when that list is empty, as an ill panel gives it);
   3. without an answer from an index, or when one knows no copy and hasn't answered for the whole account: its categories whose key equals the key of one of the origin item's categories, **at most 2** (`maxCategoriesPerAccount`), one at a time, through the byte guard; never one that its library hides (US-63, US-49; since `CORE-20`);
   4. for an episode, the matched series' detail (cached 24 h), then the episode by season and number, never by its title.

   Since `CORE-20` a film or a series is read twice, by its raw name (item 2), then by the title that the lists show, as a card reads it (§13): `[FR]` in the middle of a name hides no copy.

   **Why the index first:** two providers rarely name a category alike, so item 3 alone finds nothing between them (the owner's 22 accounts, 2026-12-24); and one question downloads no list. **The finder never asks for a build:** it runs when something has just failed, and a build has no place beside what plays next (OD-23, OD-27). An account without an index gets one when Search or a smart category opens, and from `US-72` on, Movies or Series (OD-30). Until then, a film that isn't found there is **"not looked at entirely"**, never "not found": the answer says `partly`. A channel's lookup asks no index yet (`CORE-21c`), so it says `partly` each time it finds nothing.

   **"Not in your other accounts" is said only when each of them was looked at whole.** One that was left out makes it untrue too: expired, disabled, its login missing, in use elsewhere or out (§3.3), or silent (item 5).

   No matching category, and no index that is up to date: the finder still never scans other categories and never calls `listAllItems` (non-negotiable 5). A category over the device's limit gives "too big for this device" for that account. A zap, Back or a newer play aborts a lookup.

   **4bis. Who is asked, when, and for how long** (`CORE-21b`; the times are data, `FINDER_LIMITS`). A provider that is down took 47 s to say so, with the data runtime's repeats: in a household of 22 accounts, 4 such accounts hid every copy for 94 s, and 8 for 188 s.
   - **The indexes first,** all together, before any provider: one question for each account, because an index holds one account. One that is up to date and knows no copy has answered for its account, whose provider isn't asked at all. A home server that hangs holds the providers for 1 s.
   - **Then the providers, 3 servers side by side** (`sourceKey`), 2 beside a picture that plays, **one account at a time on each:** some providers refuse two requests at once. First the accounts whose index has the film, then the saved order; last those on the server that has just failed, and those that didn't answer the last time. Requests go in the `visible` lane, after what a person opens, and one of the scheduler's four stays free.
   - **One look for an item, whoever asks for it.** The list that a person opens while a failure's look goes on joins it: it shows what that one has found and what comes, each account is asked for both, and what nobody waits for any more is given up. The three places and the "one at a time" belong to the finder, not to each caller. **Nothing goes on beside a start:** what is being asked is given up when one begins, and asked again, two servers at a time, once it plays, or three when it fails. Only a list that a person opens while something starts is looked for beside it, two servers at a time.
   - **Each request is sent once and has 6 s to begin to be answered** (`LoadOpts.answerWithinMs`, §6), counted from when it is really sent, never in a queue, to the headers. Then it has a list's usual time: an account that answers slowly isn't lost, its copy comes later. A saved list that is past its TTL is asked for again before it is read: nothing is refreshed behind a lookup.
   - **An account that keeps others waiting is left after 1.5 s,** and asked once more after them, with its 6 s. Three silent servers would hold everybody for 6 s otherwise. One that has begun to answer, but whose turn takes more than 6 s, lets the others go first too, whether its category list was saved or not; nothing is said of it. **Nobody is called silent for the others on their server** (`CORE-21d`): a household has accounts of one server that have ended, are cut off or are slow, and the only good copy may be on the slow one. Those on a server that let a whole turn of 6 s go by without an answer have theirs last, one at a time. One that is refused, or cut off, says nothing of its server. The price: with a server of 6 accounts off, "not found" is said after 46 s instead of 16; the copies that are there come as fast as before.
   - **In one failure an account that let a whole turn of 6 s go by isn't asked again,** whatever is tried. Before it, its 1.5 s, in one turn or in several; then its turns come after the others'. One that a start cuts short ends nothing: an account that begins to answer after 2 s may have the only good copy. So one that is silent for good may be asked 3 times in a failure under Switch automatically, and 5 under Ask me, when three choices fail one after the other: a copy that is found is worth more than a request. The list that a person opens by hand asks it, once the failure's look is over.
   - **In a lookup that follows a failure, a copy counts once its account has answered in the last 5 min,** by its category list if by nothing else. An index and saved lists know the films of an account that is dead too, and three of those would take the three tries (§3.3 item 2).
   - Automatic mode ends its lookup 2 s after the first `exact` copy, so that a better one may come, or at once when that one was known already; "Ask me" when three are offered (§3.4); the list when every account has answered. None of them waits for one that is slow.
5. **What is cached:**
   - the lists in each account's `salon-cache` entries, as any category, TTLs unchanged;
   - find results (found, not found, too big) in memory only: at most 200, until that account's contents TTL (12 h) or a `changed` revalidation of its categories; dropped for an account removed or replaced. No sure copy found: until the account has another index. Nothing found: not at all when its index was old, didn't answer or didn't answer for the whole account (`CORE-21`);
   - an account that didn't answer, or refused, isn't asked again for 5 min by the lookup that follows a failure (`CORE-21`): there may be three lookups in a run. Its row is that failure. A list that a person opens asks it; an answer, or a newer check that says Active, ends the 5 min. They count from the end of the lookup, which may have been a long one (`CORE-21b`);
   - category keys, computed when a list is read, memoised per account, kind and `fetchedAt`.

   Nothing new in IndexedDB and no cross-account link map stored: the link map with TMDB ids is later work (ideas list); the seam stays (OD-11 item 3).
6. **Where it runs:** on the main thread, over the compact items the RPC returns anyway. UNVERIFIED on the TVs: folding a 5,000-item film category (tens of milliseconds expected on the Fold 4). If a TV needs it, a worker-side lookup that returns only the matches is a later Data API change of its own.

### 3. Other sources in the player
1. **The setting `playback.otherSources`** (a device `Setting`, 03 §5.2; Settings → Playback, shown with two or more saved accounts): "When a stream fails": **Switch automatically** (`auto`) · **Ask me** (`ask`, the default) · **Do nothing** (`off`).
   - **Why "Ask me" by default:** switching by itself opens a stream on an account another screen of the household may be using. v0.1 can't see the other screens (heartbeats are v0.2, OD-10 item 3), and a panel may cut the older stream instead of refusing the new one (OD-10; UNVERIFIED on real panels). Matching by name can't be perfect either, so the household should first see what was matched. "Ask me" is one tap away from automatic. The default is revisited with the companion's heartbeats (§5).
   - OD-15 item 4 leaves this default to the owner: "Ask me" holds until the owner says otherwise. The setting is a device setting; the chooser's view (§9) doesn't change it.
2. **What starts it:** the `failed` state with a code in `FALLBACK_TRIGGERS` (data): `STREAM_FAILED`, `TITLE_REMOVED`, `ACCOUNT_BUSY`, `ACCOUNT_EXPIRED`, `ACCOUNT_DISABLED`, `AUTH_REFUSED`, `PROVIDER_DOWN`, `PROVIDER_UNREACHABLE`, `FORMAT_UNSUPPORTED` (another provider's copy may have another container). Never `DEVICE_OFFLINE` (no account helps), `UNKNOWN` or a storage code. It runs after the same-source recovery (US-24's three tries, US-46's), which comes first because the person chose that account. Never for another app (VLC, Copy link).
3. **Switch automatically (`auto`):**
   1. **order:** the accounts of §1.5 in saved order, those on a server whose stream has just failed after the others (`CORE-21`: they would most likely play the same one; not after `ACCOUNT_BUSY`, an expired or a refused account), without the failed one, without one that is out (item 8), and without one that answered `ACCOUNT_BUSY` in the last 5 min (in use elsewhere), or that didn't answer the finder in that time (§2.5). The list still offers them. **Several are looked in at once** (§2.4 item 4bis; `CORE-21b`), so the order chooses among the copies that are there when one starts: 2 s after the first one was found, or at once when every account has answered or a try has just failed. Another server than the one that failed first, then a copy named 4K (OD-26), unless one failed already, then the saved order. A copy that isn't `exact` never starts by itself, whoever is still looked in;
   2. per account, `exact` candidates in provider order; at most 2 tries per account and 3 in all per failure. A film's or an episode's copy that failed isn't tried again before the person has left the player (`CHORE-CARDS-18`). One whose account was only busy is left out for item 1's 5 min, no longer (`CHORE-CARDS-19`). *(From `US-71` on, a film or an episode that has a card: the next copy of the account whose copy failed comes first, item 9; each account's copies are in §13 item 6's order.)*
   3. **each try is a normal start** (`PlaybackController.play`) of the copy with `origin` set (§6):
      - through the lease, with the route fallback and the muted retry, without the busy retry (the next source is the retry);
      - its account's session held by `PlayHolds` (§1.1);
      - a film starts at its last position;
      - **the copy's context:** `accountId`, `item`, `itemKey`, `seriesId` and `langHint` are the candidate's (`SourceCandidate`: the copy's series in its own account, the tags of the category it was found in). `zapList` stays the origin's (the same entries and index), so CH± go on from the origin's place in its list. `origin` holds the chosen item: its account, key, summary, series and tags;
   4. any failure, `ACCOUNT_BUSY` included, moves to the next candidate at once; the panel says "Trying ‹nickname›…";
   5. **a copy plays:** a 4 s notice "Now playing from ‹nickname›", and the source line (item 6);
   6. **none plays:** the panel shows the failure the run started from, with "Also tried: ‹nickname›, ‹nickname›", Try again (the origin) and Other sources.
      - The policy records that failure when the run starts (context, error, external kinds) and keeps it in its state (`failure`). By the end, the controller's `failed` state holds the last copy's failure instead, for example account C's `ACCOUNT_BUSY`.
      - While a run lasts, the panel words the policy's `failure`, never the controller's `failed` state;
      - Try again plays the origin (`failure.ctx.origin`, or `failure.ctx` when it has none) from its own account, without an origin, and ends that account's out mark. If it fails again, a new run starts, as for any failure;
   7. a zap, Back, a newer play or a stop cancels the run; nothing is requested after it;
   8. **account-wide failures** (`ACCOUNT_EXPIRED`, `ACCOUNT_DISABLED`, `AUTH_REFUSED`, `PROVIDER_UNREACHABLE`) mark the failed account "out" for 10 min. Each comes only from the account check or the account's own API (a hold's open, a resolve), never from one stream's answer (`classify.ts`). The mark ends sooner when a check answers Active, or when the person asks for that account (Try again, or a choice in the list). In this mode:
      - an out account is left out of the tries (item 1);
      - a later start from it (a zap, previous channel, the next episode, a play from a screen) asks nothing of its provider. The controller asks the policy's `refuse(ctx)` before each start. This is an L7 hook in `PlaybackControllerDeps`, not a contract; recovery tries, reopens and the busy retry don't ask it;
      - `refuse` answers the account's failure. The start fails at once with it, as a resolve failure does: no request, no busy retry, and no 15 s start timeout on an unreachable provider. The run then starts on that `failed` state, so "Looking…" shows at once;
      - why a refusal and not a redirect inside the controller: the controller keeps its one failure path and gets no new waiting state, and the finding stays the policy's.

      **`PROVIDER_DOWN` marks nothing out**, whatever produced it; it stays a trigger (item 2).
      - The classifier gives it for a stream's own 5xx before the account check, without running it (`classify.ts`; DESIGN.md §6.5 step 4). Only hls.js sees a status, and the Fold 4 plays live channels through hls.js.
      - So as an account-wide failure, one dead channel answering 503 to US-24's three tries would block every start from its account for 10 min, often the account in use. Each CH±, previous channel or play from it would go to copies on other accounts, taking connections another screen may use (item 1), and no check would run to end the mark early.
      - The cost when a whole provider is down: each later start from it fails once on its own (a quick 5xx, or the account check's `PROVIDER_DOWN`), then its run goes on as for any trigger. Another run may also spend one of its tries on that account.
      - Why not mark out only a `PROVIDER_DOWN` that the account check produced: the frozen `failed` state can't say where the code came from (both paths set `httpStatus`), so `PLY-28` would need a new fact from the classifier. One quick failure per start isn't worth that. UNVERIFIED with a real provider down; the owner's device test can reopen it.
4. **Ask me (`ask`):** the same lookup runs as the failure shows ("Looking in your other accounts…"). The panel offers up to 3 sources as **Play from ‹nickname›** buttons (`exact` first, then `likely` and `differs` with "Year unknown" or "Other language version"), then **Other sources…**. Nothing plays by itself. Nothing found: "Not in your other accounts", no button. A chosen offer that fails brings the other offers back, without it, and the look goes on.
   **An offer shows as soon as it is found, and never moves** (`CORE-21b`): those found later come after it. While accounts are still looked in, the third place is kept for an `exact` copy; at the end the places left go to the best of the others. The line says that it is still looking, and that Back stops it. Three offers end the look: nothing that comes would be shown. **The panel keeps their room from the start,** so Try again, Back, Details and Other sources… never move while it is there. The failure shown stays the one the run started from (item 3.6). *(From `US-71` on, the first offer is the same account's next copy, when there is one: item 9.)*
5. **Do nothing (`off`):** no lookup on a failure, so no request to another account; the panel is OD-14 item 3's.
6. **The source is always shown:** with two or more saved accounts, the player's top line names the account playing ("‹title› · ‹nickname›"); with one, nothing changes. The nickname is `AccountView.nickname`, masked as every screen shows it (US-10).
7. **The manual list, while something starts or plays:** the player's ⋯ menu gains **Other sources** (films, episodes and live, with two or more saved accounts). Once playback has failed, ⋯ More is hidden (US-51c), and the way to the list is the failure panel's **Other sources…**, under "Ask me" and "Switch automatically"; under "Do nothing" a failure offers none (05 §4.11.7). A sheet lists the source playing ("Playing": not "In use", which the chooser keeps for the account in use, §9), then every other account in saved order with its state: its candidates with their level and the copy's own name (so `HD` or `VOSTFR` shows), "Looking…", "Not found", "Too big for this device", "Didn't answer", "Expired", or "In use elsewhere" (a recent `ACCOUNT_BUSY`; still selectable: try first).
   - Choosing a candidate plays it like an automatic try, and ends its account's out mark (the person asked for it). *(From `US-71` on, a copy of the same card plays without `origin`: item 9.)*
   - Choosing the origin's own account is Try again: the origin plays again, without an origin.
   - On a grouped Live TV row, the sheet lists the row's sources (§4.9), with no find. An account with no source in the row says what the entry's notes say ("Didn't answer", "Too big for this device"), else "Not found".
8. **The lease across accounts:** one stream per screen, as now. A copy starts through the same `StreamLease`, so the failed or playing stream is released and detached before the copy's first request (ADR-0005 §1, G1). Nothing opens a second stream to test a copy (no probe, no preview). `PlayHolds` keeps the copy's session open while it plays (§1.1). ADR-0005 needs no amendment: no feature here uses a second stream.
   - Each account counts its own connections: a copy's `ACCOUNT_BUSY` concerns that account only. The classifier checks `ctx.accountId`, the copy's, through `SessionService.refreshStatus(id, 'play-refused')`, which uses `checkDraft` for an account that isn't active.
   - The `busy` mark waits for a refusal the app can read: a status, which hls.js sees and html5 doesn't (`BUG-PLY-13`; `core/app/playback/DESIGN.md` §6.5). A copy that fails on html5 is a title that isn't playing, and its account stays in the automatic tries.
9. **The library follows the chosen item** (`origin`, §6). So Resume and Continue watching on the account in use keep working.
   - A copy's resume points are saved under `origin.itemKey`, with the origin's snapshot: `origin.item`, `origin.seriesId` and `origin.langHint`, never the copy's series or tags.
   - The player's favourite button toggles the origin.
   - **A copy of the same card (§13) that a person chooses is the chosen item from then on** (OD-25 item 2; from `US-71` on, with `CORE-20`'s PR 4). It plays without `origin`, as an item of another account does (§12.3): its position, its star, Try again and the next episode are its own, so its card opens it the next time. An episode's copy is of the same card when its series is. It counts from its first picture; one that doesn't start is a failed try, as above, and Try again plays the source that was there before it. A copy of another account that automatic switching plays (nobody chose it), one that isn't on the card, and any copy while one account is chosen keep `origin` and the bullets around this one.
   - **The same account's next copy follows one that fails** (OD-26; from `US-71` on, films with `CORE-20`'s PR 4, episodes with its PR 5), because a card opens a copy named 4K first (§13 item 6) and this device may not play it. It is the next one on the card, in the same language, tried before any other account and without a lookup. By the setting: `auto` plays it, `ask` offers it first, `off` does nothing. When only one of the two copies says its language, `ask` offers it with "Language not stated" and `auto` leaves it out. A start that hangs isn't tried a second time when such a copy comes next.
     - It counts as its account's second copy and as one of the 3 tries. `ACCOUNT_BUSY` and the account-wide failures (item 3.8) don't lead to it: the same account would refuse it too.
     - It plays as the copy it follows did: without `origin` when that one had none. So its record is its own, and the card opens it the next time: the title keeps to the copy that played. Under the failed copy's record the card would open that one again, and it would fail again, every time.
     - When it fails too, it has taken that copy's place: item 3.6's failure and Try again are its own, and it is the `origin` of another account's copy that then plays. Not when the copy that it followed had played, here or in an earlier session: that one keeps its place.
   - The next episode comes from `origin.seriesId` in the origin's account, with its own fallback if it fails. An episode's origin is the account its series page reads: the account in use's through `CatalogueService` in round 13; under "All accounts" (round 14) the account of the card the page came from, so the next episode reads the origin's account through `AccountCatalogues.of(origin.accountId)` (§12).
   - **Previous channel and a copy.** The history keeps each live context that reached `starting`, whole: after a switch, the copy's, with its origin. It counts a copy as its origin's channel: it compares `(origin?.accountId ?? accountId, origin?.itemKey ?? itemKey)`, the account too, because two subscriptions on one host share a `libraryKey`, so their `ItemKey`s can be equal. So:
     - a copy that starts takes its failed origin's place: previous channel goes to the channel before the failed one, not back to it;
     - previous channel back to a channel a copy played replays that copy's context whole: from the copy's account, with its origin. The frozen `zapList` doc already says previous channel keeps the previous context whole. The copy is what last played; the origin failed moments before and would likely fail again. If the copy fails now, its run starts as for any failure (A15);
     - a zap (CH±) builds its context from the zap list, with no origin (§6, E4), so CH+ then CH− comes back to the origin's own account;
     - the settle check uses the same comparison: a burst of presses that comes back to the channel a copy plays requests nothing.
   - UNVERIFIED: that two providers' copies of a film share a timeline (±2 s).
10. **The account in use doesn't change:** the header chip still names the view (§9), and playing a copy never calls `SessionService.activate` nor changes the view. "Switch account" stays its own action (`ACC-05`'s v0.1 action in the error panel); since §9 it opens the account chooser.
11. **The words** are settled in docs/05 (`DOC-0020`), English and French side by side: the panel's offers and the notice in §4.11.7 and §4.14.2, the sheet in §4.11.7, the source line in §4.11.1 and §4.11.3, the settings in §4.12, grouped Live TV in §4.6, the chooser in §4.4. ‹name› is the account's nickname as the Accounts manager shows it (US-10). Where this ADR's earlier wording differs, docs/05 wins.

### 4. Grouped Live TV
1. **When:** the chooser's view is "All accounts" (§9), the setting `live.allAccounts` ("Live TV from every account", Settings → Accounts, shown with two or more saved accounts) is on, which is the default, and at least two accounts take part (§1.5). Otherwise Live TV is exactly as today: with one account chosen, that account's; under "All accounts" with the setting off, the account in use's, named on the screen (05 §4.6). On by default because OD-14 and OD-15 item 1 ask for it (open question 4) and its cost is bounded: one cached category list per account, one category per account for each entry opened. `GroupedLive.enabled` (L3's shape) takes the view as a third input in `CORE-19d`.
2. **The rail:** one entry per category key (§2.1) across the accounts. An entry holds every member category of every account, several of one account when their names fold the same. Favourites first. Then the entries with a member of the account in use, in its order; then the others, account by account in saved order, each in its own order.
3. **Visibility per member, under its own library** (ADR-0019 §2): the adult flag and that host's adult switch, its override, its tags against that host's selection. An entry shows when one member is visible; a hidden member gives no channels.
4. **Hiding and showing:** "Hide this category" (⋯ Category options) writes a `hide` override for every visible member, each in its own library (`libraryKey`, `categoryId`, `nameSnapshot` as now). Showing stays in Settings → Content languages (05 §4.12: no Hidden categories row), which gains an **account chooser** with two or more taking part, so another host's categories can be ticked again. An entry hidden in two libraries is shown again in each.
   - Its entries are libraries, not accounts: the content-language choices belong to a host (ADR-0019 §3), so two accounts on one server share one entry, named by their nicknames ("Trial Monday · Backup"), never by the host. Order: the saved order of each library's first account.
   - It starts on the library of the account in use (with one account chosen, that account's). Its words and frames: 05 §4.17.
5. **Opening an entry** reads each visible member's items, one category per account, in the `visible` lane, accounts side by side through the one scheduler. A member that fails or is too big is left out with a quiet line at the list's foot ("‹nickname› didn't answer", "too big for this device"); the others show.
6. **Rows:** channels with equal item keys (§2.2) whose language facts don't conflict become one row with its **sources**: the account in use first, then saved order; within an account, provider order. Row order: the first member's channel order, then the channels only in later members, member by member. A row shows its first source's number, logo and name, and "2 sources" when it has more.
7. **Favourites and the library** stay keyed by each source's account library (OD-11 item 3). A row is a favourite when one of its sources is; the star sets the first source's favourite, or clears every source's. The Favourites entry gathers the live favourites of every taking-part account's library (library reads only, no catalogue), merged into rows the same way. Live creates no progress (US-40 AC5).
8. **Playing a row** plays its first source: a `PlayContext` with that source's account, and no origin (it is the person's choice).
   - Zapping walks the entry's rows, each `ZapEntry` naming its account (§6), so CH± and previous channel cross accounts.
   - `PlayHolds` holds the row's account at each resolve (§1.1). So CH+ to a row of an account whose lookup session has closed (10 min after the list was read, or at once for the limit) still plays.
   - Now/next comes from each row's first source, read from that source's account: `GroupedLive.nowNext` reads it under a `lookup` hold, for the rows and for the zap banner. In `PLY-28` the controller passes the banner's account to its now/next lookup (L7's `NowNextLookup`, not a contract). Never the account in use's catalogue with another provider's channel ID.
   - The same reader serves a live copy's banner (§3), whether grouped Live TV is on or not: the root sends every now/next lookup for an account that isn't active to `GroupedLive.nowNext`, whatever `enabled` says.
9. **A row that fails:** its other sources are the candidates at once, in its order, under the same setting (§3). No lookup is needed: every account with a matching category is already a member.
10. **Focus memory** (05 §5.5) is kept by entry key. Phone and TV layouts are docs/05's (below). Nothing here adds a stream or a full list.

### 5. What waits for the companion (OD-14 step 3)
- ~~**One dashboard:** Movies, Series and Home with **one card per title** across the accounts~~: brought forward by OD-24, and done on the device: §13. Measured, the downloads and the memory that this ADR feared stay within a bound for ordinary categories. A category over the byte guard still waits for the companion's pages.
- ~~**Search across accounts**~~: comes with the search itself (OD-23; `CORE-16`). One request per taking-part account, merged on the device: channels as in §4.6, films and series by §13's rule. An account without an index is searched in its opened categories, and one line says so (05 §4.10). The several indexes in the companion's memory are ADR-0011's amendment.
- ~~Favourites, Continue watching and Up next from every account on Home~~: brought forward by OD-15 item 1 (open question 3). They are library data and need no companion: §10, round 14.
- **The link map** with TMDB ids and "Not this film?" (ideas list), which lifts film matches above names. Until then a card joins only what names and years say (§13).
- **Heartbeats:** which screen plays on which account, so automatic switching skips an account in use and its default can become `auto`.
- **Paged categories** (OD-13 item 4) for a member too big for the device.

### 6. Contract changes needed (round 13's first item, `CORE-01b`, a contract PR; merged as #23)
In `packages/core/src/ports/playback.ts` only:

```ts
/**
 * The item the person chose, when another saved account's copy of it plays instead (ADR-0020 §3).
 */
export interface PlayOrigin {
  readonly accountId: AccountId;
  readonly itemKey: ItemKey;
  readonly item: ItemSummary;
  /**
   * An episode's series, in the origin's account: the progress record's `seriesId` and snapshot,
   * and the next episode. Never the copy's (`PlayContext.seriesId` is the copy's own).
   */
  readonly seriesId?: string;
  /**
   * The origin's category tags: the progress record's snapshot. The copy's own are
   * `PlayContext.langHint`.
   */
  readonly langHint?: readonly LangTag[];
}

export interface ZapEntry {
  readonly itemKey: ItemKey;
  readonly item: ItemSummary;
  /** Its category's tags; per entry, because Favourites mix categories (ADR-0019 §6). */
  readonly langHint?: readonly LangTag[];
  /**
   * The account this entry plays from (grouped Live TV, ADR-0020 §4). Absent: the list's account,
   * `ctx.origin?.accountId ?? ctx.accountId` of the context that holds the list.
   */
  readonly accountId?: AccountId;
}

export interface PlayContext {
  // ...every field as now, then:
  /**
   * Present when this context plays another saved account's copy of what the person chose
   * (ADR-0020 §3). `accountId`, `item`, `itemKey`, `seriesId` and `langHint` are the copy's
   * (resolve, lease, classifier, PlayInfo, banner, track hints); `zapList` stays the origin's;
   * `origin` is the chosen item. The library writes under `origin.itemKey` with the origin's
   * snapshot (`origin.item`, `origin.seriesId`, `origin.langHint`: resume points, the player's
   * favourite), and the next episode comes from `origin.seriesId` in the origin's account. A start
   * with an origin gets no busy retry: the next source is the retry. A zap builds its context from
   * the zap list as before, with no origin, from the entry's account (`ZapEntry.accountId`, else
   * the list's). Previous channel keeps the previous context whole, a copy's with its origin, so it
   * plays that copy again from the copy's account (ADR-0020 §3.9).
   */
  readonly origin?: PlayOrigin;
}
```

*(Since `CORE-21b`, the Data API's `LoadOpts` has `answerWithinMs?: number`, for a look through many accounts: the network is asked once and has this long to begin to answer, else `PROVIDER_UNREACHABLE`; a saved answer that is old is given as it is, with nothing refreshed behind. (1) It counts from the sending to the headers, never in the queue; then the list has its usual time and the byte guard. (2) It is that caller's own: a read on its way for another one is joined, and goes on without the caller whose time is up; another one that joined the caller's read has neither its limit nor its "once", and asks again, with the retries, should that read fail. (3) 0, a negative or a number that isn't finite is ignored, in one place (`answerWait`, the catalogue repository). (4) Without the field, a saved answer that is old is refreshed behind, as before.)*

Nothing else changes: not the Data API, `CatalogueService`, the domain types, the ids or the error codes. Lookups are ordinary sessions (§1.2); the new services, settings and limits are L3's and L7's own (§7); match keys are computed, never stored. The consumers to update with it: `core/app/playback` (`zap.ts`, the zapper's history, `next-episode.ts`, the resume saver, the busy retry), `features/player`, `features/live`.

### 7. Modules and lanes
| Module | Lane | What it holds |
|---|---|---|
| `core/domain/matching/` | L3 BE-2 | `MATCH_RULES` (data), category keys, item facts, levels; the classifier's `unclaimed` words in `core/domain/language/` |
| `core/app/sources/` | L3 BE-2 | `SourceSessionPool`, `PlayHolds` (the `play` holds, around the controller's resolver), `SourceFinder`, `GroupedLive` (and the `live.allAccounts` setting, now/next of any account), the grouped film and series rails (§11); the view (`accounts.view`, §9) and `AccountCatalogues` (§12); `SessionService`, `AccountService` and `ContentLanguageService` (another host's choices for the account chooser) moved onto the pool |
| `core/app/library/` | L3 BE-2 | `LibraryService` across the taking-part libraries (§10): merged rows, a badge index per library |
| `core/app/playback/other-sources.ts` and the controller | L7 PLT | The `playback.otherSources` setting, the trigger tables, automatic, Ask me and the manual list, the out marks and `refuse`. In the controller (L7's own types, not contracts): `origin` and `ZapEntry.accountId`; the `refuse` hook before a start (§3.3 item 8); the banner's account passed to `NowNextLookup` (§4.8); the previous-channel history by the chosen item (§3.9); the next episode read from the origin's account (§3.9, §12) |
| `ui/features/player`, `live`, `settings`, `languages` | L6 FE-2, FE-3 | The panel's offers, the Other sources sheet, the source line; grouped rail and rows; the two setting rows; Content languages' account chooser |
| `ui/features/accounts`, `home`, `browse`, `movie-detail`, `series-detail` | L6 FE-2, FE-3 | The account chooser (US-07's switcher grown, §9); Home across accounts (§10); the rails across accounts and the source switch (§11); detail and series pages of the route's account (§12) |
| `ui/shell/header` | L5 FE-1 (a listed edit by `US-69a`) | The chip names the view; the expiry chip under "All accounts" (§9.6) |
| `apps/web/src/app.ts` | L5 FE-1 (a few lines, by the item that needs them) | The pool, `PlayHolds` around the controller's resolver, the finder, grouped Live TV, `AccountCatalogues` and the policy (bound to the controller's `refuse`) wired once |
| `packages/test-fixtures` (mock provider) | L2 BE-1 | Two or three mock accounts on their own ports with overlapping catalogues (placeholder names), busy and expired modes |

The design PR (#16) added the shapes and their specifications only: `core/domain/matching/{types,rules,matching.test}.ts`, `core/app/sources/{types,limits,sources.test}.ts`, `core/app/playback/{other-sources,other-sources.test}.ts`. No implementation and no contract file. `DOC-0020` changes documents only; §9–§12's new shapes (`accounts.view`, `AccountCatalogues`, the view as an input of `GroupedLive.enabled`) are written by `CORE-19e` and `CORE-19d`.

### 8. Rounds 13 and 14: the work items
Sizes as 07 §4.0 (S ≈ 0.5, M ≈ 1.5, L ≈ 3.5 agent-days). An L is split into PRs of about 400 lines.

**Round 13: step 1 (other sources) and its foundations.**

| Order | ID | Item | Lane, role | Size | Needs |
|---|---|---|---|---|---|
| 1 | `CORE-01b` | Contract PR: `PlayOrigin`, `PlayContext.origin`, `ZapEntry.accountId` (§6); 03 §3.4.5. **Merged (#23)**, before this ADR was accepted | Contracts, TL (+PLT, FE review) | S | This ADR accepted (the Proposed §6 was enough) |
| 1 | `DOC-0020` | This ADR accepted and amended for OD-15 (§9–§12, this table); docs/05 sections for the offers, the sheet, the source line, grouped Live TV, the settings and both choosers, EN and FR words; docs/03 sections; PRD rows (`ACC-05` into v0.1, US-65 to US-69) | TL with FE-1 and the PO's rows | M | This ADR, OD-15 |
| 1 | `CORE-19a` | `SourceSessionPool` and `PlayHolds`; `SessionService` and `AccountService` through it | L3 BE-2 | M | none |
| 1 | `QA-02b` | Mock provider: several accounts, overlapping placeholder catalogues, busy and expired per account | L2 BE-1 | M | none |
| 2 | `CORE-19b` | Matching: `MATCH_RULES`, keys, facts, levels; the classifier's `unclaimed` | L3 BE-2 | M | none (BE-2 after 19a) |
| 3 | `CORE-19c` | `SourceFinder` (bounded lookup, memory cache) | L3 BE-2 | M | 19a, 19b |
| 3 | `PLY-28` | Other sources: the setting, automatic, Ask me, the manual list's model, the out marks; in the controller `origin`, `ZapEntry.accountId`, `refuse`, now/next by account, the history by the chosen item | L7 PLT | L | `CORE-01b`; 19a (`PlayHolds`); 19c (a fake finder until then) |
| 4 | `US-65` | Player: the panel's offers, Other sources sheet, "Now playing from", the source line | L6 FE-2 | M | `PLY-28`, `DOC-0020`, OD-14 item 3's panel (round 12) |
| 4 | `US-66` | Settings → Playback: "When a stream fails" (the row "Live TV from every account" moves to `US-67`) | L6 FE-3 | S | `PLY-28` |

About 13.5 agent-days. It ships alone: other sources don't wait for grouped Live TV or the chooser.

**Round 14: grouped Live TV, the account chooser and "All accounts" (OD-14 step 2, OD-15).**

| Order | ID | Item | Lane, role | Size | Needs |
|---|---|---|---|---|---|
| 1 | `CORE-19e` | The view (`accounts.view`, §9.1), what each choice does (§9.3), the account a library record plays from (§10.4), `AccountCatalogues` (§12.1); the expiry facts across accounts (§9.6) | L3 BE-2 | M | 19a |
| 1 | `CORE-19d` | `GroupedLive`: groups, rows, per-library visibility, favourites across libraries; another host's content-language choices; `enabled` follows the view | L3 BE-2 | L | 19a, 19b, 19e |
| 2 | `CORE-19f` | Grouped film and series rails (§11.1): the same keys and member rules for `movie` and `series`, Favourites across libraries | L3 BE-2 | S | 19b, 19d's grouping |
| 2 | `CORE-11c` | `LibraryService` across the taking-part libraries: merged Continue watching, Up next's records and favourites, a badge index per library (§10) | L3 BE-2 | M | 19e |
| 2 | `US-69a` | The account chooser (05 §4.4): the chip names the view, "All accounts" first, the choices, the focus rules; the expiry chip and Home's banner under "All accounts"; routes with `acc` and the detail, series and player screens of the route's account (§12.2) | L6 FE-2 (+ a listed edit in FE-1's header) | M | 19e |
| 3 | `US-67` | Grouped Live TV screen: rail, rows with sources, zapping across accounts, hide; Settings → Accounts "Live TV from every account" | L6 FE-3 | L | 19d, `CORE-01b`, `DOC-0020`, `US-69a` |
| 3 | `US-68` | Content languages: the account chooser (by library) | L6 FE-3 (or FE-2) | S | 19d |
| 3 | `US-69b` | Home across accounts (05 §4.5): the rows from every library, cards opening their account, the live categories warmed | L6 FE-2 | M | `CORE-11c`, 19e, 19d (favourite channels merged) |
| 4 | `US-69c` | Movies and Series under "All accounts" (05 §4.7): the rail across accounts, one account's grid, the source switch, cards opening their account | L6 FE-3 | M | 19f, `CORE-11c`, `US-69a` |

About 15.5 agent-days; both rounds about 29. Grouped Live TV (`CORE-19d`, `US-67`, `US-68`) can ship before Home and Movies across accounts, after `US-69a` (the view decides when Live TV groups). The plan rows in 07 are the orchestrator's.

**Docs updated by `DOC-0020`** (PR #24):
- **03:** §2.3, §3.3, §3.4.4, §3.4.5 (a note: `CORE-01b` (#23) added `PlayOrigin`, `PlayContext.origin` and `ZapEntry.accountId` to the block), §3.5, §3.6 (routes with `acc`), §4.5, §4.9, the new §4.11 "Several accounts together", §5.1, §5.2, §6.3, §6.4, §7.2.
- **05:** §0.2, §4.0, §4.4 (the chooser), §4.5 (Home), §4.6 (grouped rail and rows), §4.7 (the source switch), §4.8 and §4.9 (the account in the meta line), §4.11.1, §4.11.3, §4.11.4 (gestures, ⋯ Other sources, the source line), §4.11.6, the new §4.11.7 (other sources), §4.12 and the new §4.12.4 (the two rows), §4.14.2 (the panel above the bottom row, the words), §4.16 (the sheet), §4.17 (Content languages' chooser), §5.4, §5.5, §5.8, §5.9, §8.2.
- **02:** `ACC-05` (Later → v0.1), `ACC-14` lite, `NAV-08` lite (OD-14 item 2), the epic E12 with US-65 to US-69, §5.1's CSS row, Appendices A and B.
- **04:** B6's two CSS lines accepted by the tech lead.

### 9. The account chooser and the "All accounts" view (OD-15)
1. **The view.** With two or more saved accounts, Salon shows either **All accounts** (the default, OD-15 item 1) or **one account** (item 2).
   - "All accounts" groups the taking-part accounts (§1.5): Live TV (§4), Home's rows (§10), the Movies and Series rails (§11).
   - "One account" shows only that account, exactly as the app does before this ADR: its Live TV, Home, Movies and Series, through `CatalogueService` and its library.
   - The view is a device `Setting`, `accounts.view`: `'all'` (the default) or `'one'`. The one account is the account in use (the account whose `active` hold is open, §1.1, 03 §4.9), so the setting holds no `AccountId`. It is kept on the device across reloads, like the UI mode, and never in a route or the library.
2. **Where it sits: the header's account chip** and the list it opens. US-07's switcher becomes the chooser; there is no second control.
   - With one saved account the chip and its list are as today: the nickname; the account, Add account and Manage accounts….
   - With two or more, the chip names the view ("All accounts", or the account's nickname). The list starts with **All accounts**, then every saved account in the saved order (US-06), then Add account and Manage accounts… (and Settings on the phone's sheet). A check mark marks the view, "In use" the account in use, and "Left out of All accounts" an account that is out (§1.5). Words, frames and focus: 05 §4.4.
   - Why the chip: it already names the account on every top-level screen, in every mode, and opens its list in 4 presses (US-07). Two controls (one for the view, one for the account in use) would split one question, "whose channels and films am I seeing?", in two.
3. **Choosing in the list:**
   - **an account:** shows it alone and makes it the account in use. When it isn't the account in use already, that is US-07's switch (`SessionService.activate`: playback stops first, US-07 AC2), then the view `one`. When it is, nothing switches: only the view changes, and playback goes on.
   - **All accounts:** the view `all`. The account in use stays as it is: no switch, no session closed, playback goes on.
   - So "switch account" (US-07, the error panel's and the expiry banner's Switch account) is choosing one account in the chooser, which those buttons open.
   - The Accounts manager's **Use this account** makes an account the account in use and keeps the view: under "All accounts" its channels and films then come first. It is the one way to change the account in use without leaving "All accounts".
4. **The account in use under "All accounts"** keeps its jobs. `CatalogueService` (frozen) follows it. It comes first in every grouped order (§4.2, §4.6, §11.1) and is the member a Movies or Series entry shows first (§11.2). Adding or removing another account doesn't change it; removing it moves it as today (US-06: the next account in the saved order). Playing another account's item never changes it (§3.10).
5. **Initial focus in the list** (TV and the desktop's keys): with the view `one`, **All accounts**, so the way back from a screen's first row is Up, Up, OK, OK; with the view `all`, the account in use's row. Another account is one Down per row further: US-07 AC1's "≤ 4 presses" holds for those two targets, and PRD US-69 AC9 records the rest. Touch and pointer: one tap or click on the row, so All accounts is 2 taps away (the chip, then the row).
   - OD-15 item 2 says "'All accounts' comes back with one tap". This ADR reads it as one tap, or one OK, in the open list (2 taps on touch, 4 presses on TV), not as a separate control on every screen. That reading is the owner's to confirm: open question 5.
6. **What the view changes on each screen** (with two or more saved accounts):

   | Where | All accounts (the default) | One account chosen |
   |---|---|---|
   | Header | The chip reads "All accounts". The expiry chip shows the soonest-expiring taking-part account within 7 days, named in its accessible name; none when none expires within 7 days | The chip names the account; its expiry chip, as today (US-09) |
   | Home | The rows from every taking-part library (§10). Banners (US-09 AC4, at most two): the account in use's when it expired (US-07 AC3), and the soonest taking-part account under 6 h; each names its account, with **Replace** for it; no Switch account (the others already show) | That account's library and banners, as today |
   | Live TV | Grouped (§4) when "Live TV from every account" is on and two or more take part; with the setting off, the account in use's channels, with the line "From ‹name›" | That account, as today |
   | Movies, Series | One rail across the accounts, one account's grid at a time, with a source switch (§11) | That account, as today |
   | Detail and series pages, the player | The account of the card or row they came from (§12): the detail page names it in its meta line; the player's source line names the account playing (§3.6) | The account in use; the source line still names it (§3.6: two or more saved accounts) |
   | Other sources (§3) | Every taking-part account but the failed one | The same: the view doesn't narrow where a failed stream looks (§1.5) |
   | Search (v0.2) | Every taking-part account, the same title once (§5, `CORE-16`); channels of the other accounts only while Live TV shows them (§4.1) | That account |
   | Settings → Content languages | Its chooser starts on the account in use's library (§4.4) | Starts on the chosen account's library |
   | Settings → Accounts | "Live TV from every account" (§4.1) | The same row; it acts under "All accounts" only |

7. **One saved account looks exactly as today:** no "All accounts" row, no grouping, no account names on screens, no source line, no setting rows for several accounts; `accounts.view` stays stored and acts again when a second account is added. With two saved accounts of which only one takes part, the screens are that account's as today; only the chooser's list differs (both rows, the out one marked).
8. **The view and focus memory:** changing the view is like an account switch for focus memory (05 §5.5): remembered items of the lists it changes are cleared, and Home opens on its first row.

### 10. Home across accounts (OD-15 item 1)
1. **What reads every library:** with the view `all` and two or more taking part, Home's **Continue watching**, **Up next**, **Favourite channels**, **Favourite films** and **Favourite series** read every taking-part account's library: one read per distinct `libraryKey` (two subscriptions on one host share one library, OD-11 item 3). Library reads only: no catalogue request for the rows (US-16 AC4 holds). Up next's series details, which Home reads in the background today, come from each card's account (§10.4) through `AccountCatalogues` (§12.1), cached 24 h.
2. **Merging:**
   - Continue watching: every library's records in progress, newest first, at most 20 in all (US-40 AC4).
   - Up next: by today's rule (US-34), newest first: for each series of each library, the episode record updated last, **watched or not**. So a series whose last episode is watched offers its next one (US-34 AC2). A series whose last episode is already a Continue watching card isn't repeated.
   - Favourite films and series: every library's, by `addedAt` (US-25 AC2), not merged across libraries: two hosts' records of one film are two cards, until `US-71`: then one, by §13's rule, as in Continue watching. The card's accessible name and its detail page name the account.
   - Favourite channels: merged into rows as grouped Live TV's Favourites entry (§4.7), one tile per row, the row's first source playing.
3. **Visibility:** each record under its own library's rules (ADR-0019 §2: that host's adult switch, overrides and selection), as US-63 AC8 says for one library. (amended 2026-12-24, `CHORE-CARDS-17`) **An adult title stays hidden wherever its record goes.** Once stars and minutes go by title (§13 item 7), an adult title is one that any account says is adult, not only the account of the record. What is written to a library has the adult mark when any copy on the card, or the record that is passed on, has it. And a row judges a record as if it had the mark that any record of its title has, in any saved account's library, one that has ended or hides it included. Which switch decides doesn't change: the record's own library's. (amended 2026-12-25, `CHORE-CARDS-20`) Such a record then gets the mark itself, its date unchanged, and a record once marked keeps it when it is saved again: removing the account that said it doesn't show the title.
4. **The account a card opens or plays from.** A library record names a library, not an account: the account in use when its `libraryKey` is the record's; else the first taking-part account in saved order with that `libraryKey`. A library with no taking-part account (each of its accounts out) gives no card under "All accounts"; its records stay saved and come back with the account, as a favourite that left the catalogue does (US-39 AC3).
5. **Badges and writes stay per library:** the watched tick and the bar come from that library's badge index (`CORE-11c` keeps one per taking-part library, loaded when first needed); removing from Continue watching, the favourite star and resume points write to the record's own library, as today.
6. **Warm-up:** Home loads the live category list of each taking-part account in the `background` lane (one list per account, `lookup` holds), as it loads the account in use's today, so grouped Live TV opens on cached data. The account in use's starts at once; the others' start once Home's rows are drawn, three accounts at a time at most with Up next's details, so one lookup session stays free for what opens in front (`US-69b`).
7. **One account chosen:** Home as today, that account's library only.
8. **Cost:** each taking-part library is read **whole** (its favourites, its positions and its content-language choices), not 20 records per row: the badges (§10.5) and Up next need every record. The app already reads the account in use's library this way; each other one is read once per page load. Then N background category lists, and the up-next details already read today. UNVERIFIED with several large libraries, and on the TVs, which come last (OD-14).

### 11. Movies and Series under "All accounts", before the companion
**Decision: one rail across the accounts, one account's grid at a time.** The rail stays. Since OD-24 the grid of items 2 to 6 is what shows for an account whose films can't be joined; the joined grid is §13 (`CORE-20`, `US-71`).
1. **The rail:** one entry per category key (§2.1) over each taking-part account's film (or series) category list, by grouped Live TV's rules (§4.2–§4.4):
   - Favourites first: every library's favourite films (or series), by `addedAt`, not merged; each card opens its own account (§10.4);
   - then the entries with a member in the account in use, in its order; then the others, account by account in saved order;
   - visibility per member under its own library; "Hide this category" hides every visible member; a category with no key is an entry of its own, never grouped.
2. **The grid shows one member at a time:** the one the person chose (or the route names) while it is visible, else the account in use's member, else the first member.
   - When the entry has **two or more sources**, the toolbar gains a **source switch** ("From: ‹name› ▾"; 05 §4.7). A source is a visible member: two accounts have the category (PRD US-69 AC3), or one account has two categories whose names fold the same, and without the switch the second couldn't be reached. It lists them ("‹name›", or "‹name› · ‹category›" when one account has two). With one source there is no switch; the toolbar names its account when it isn't the account in use.
   - Choosing another member drops the list on screen and loads that one category, through the byte guard. One category of one account is in memory and on the wire, as today (non-negotiable 5).
   - The member chosen is remembered per entry for the session (05 §5.5), and **stays chosen when the account in use changes under "All accounts"** (Use this account, §9.3): the person's choice in that entry wins over the new account in use's member. It is forgotten when the view leaves "All accounts" (§9.8). The route names the member shown (§12.2).
3. **Cards open their member's account:** the detail page, the series page and the player read that account (§12); badges come from its library (§10.5). Sort stays per device and kind (US-26 AC3).
4. **Cost:** one category list per account and kind (cached 6 h, the finder reads the same lists), grouped on the main thread (a few hundred names); the grid loads what it loads today. UNVERIFIED on the TVs.
5. **Why this one:**
   - It keeps non-negotiable 5 to the letter and adds nothing to the device's memory: one category of one account at a time, as today, and the rail costs one small list per account.
   - "All accounts" still means something here: a category that only another account has is in the rail, and every account's copy of a category is one choice away, which the household sees named.
   - One set of rules for the three sections: Live TV, Movies and Series group their rails the same way (§2.1, §4.3, §4.4), and the same code builds them (`CORE-19d`, `CORE-19f`).
   - Home across accounts (§10) needs another account's detail pages anyway (a favourite film's card), so the source switch adds only the toolbar control.
6. **Alternatives rejected:**
   - **The account in use only, labelled:** the cheapest, but a category only another account has disappears under "All accounts", and a film there takes two switches. It would contradict OD-15's grouped default on two of the four sections.
   - **One section per account inside an entry** (grids stacked): N categories at once per entry, each up to the device's limit (12 MB on a TV, 32 MB on a phone), and a new sectioned virtual grid; the second account's section sits after thousands of cards of the first.
   - **One card per title:** needs every account's whole film list matched on the device (non-negotiable 5): the companion's step (§5). *(Reversed by OD-24: §13 joins the lists of one entry, never whole catalogues.)*
7. **One account chosen:** Movies and Series as today.

### 12. Another account's catalogue on a screen
1. **`AccountCatalogues`** (L3, `core/app/sources`, `CORE-19e`): `of(accountId)` returns that account's catalogue reader, of `CatalogueService`'s shape (`Pick<CatalogueRepository, 'categories' | 'items' | 'movieDetail' | 'seriesDetail' | 'nowNext' | 'onRevalidated'>`).
   - For the account in use it is `CatalogueService` itself.
   - For another account it is `DataClient.catalogue(accountId)`, each call under a `lookup` hold (§1.1), and a subscription to `onRevalidated` under one for as long as it lasts. The pool's idle delay keeps the session open between calls.
   - `CatalogueService` (frozen) still follows only the account in use. No contract changes: the type is an existing one, the service is L3's own.
2. **Routes name the account** when it isn't the account in use: `#/movie/:id?acc=‹AccountId›`, `#/show/:id?acc=…`, `#/play/:kind/:id?acc=…`, and the member a rail entry shows, `#/live/c/:catId?acc=…`, `#/movies/c/:catId?acc=…`, `#/series/c/:catId?acc=…`.
   - An `AccountId` is a random ID, not a credential (03 §3.6); routes never name a nickname or a host. Absent: the account in use.
   - A route naming an account that is no longer saved opens Home, as a reload of a removed account's screen would.
   - **A grouped entry's route** (Live TV, and the Movies and Series rails) names one member: its `catId`, with `?acc=` when that member isn't the account in use's. For Live TV it is the entry's first member, the one that names it (the account in use's when it has one, 05 §4.6); for Movies and Series, the member the grid shows (§11.2). The screen groups the rail again and selects the entry that holds that member; when none does (the category is gone, hidden or left out), it selects the rail's first entry, as a removed category does today.
   - **Under the view `one`,** a route naming another saved account (Back history, or a reload, from "All accounts"): a detail, series or player route still reads that account, which the page names (05 §4.8, §4.9); a category route drops `acc` and opens the screen as the one account shows it (its remembered category, else its first), because that account's rail can't show another account's category.
3. **Playing and the library:** an item of another account plays with `PlayContext.accountId` set to that account and no `origin` (the person chose it; §3 sets `origin` only for a copy). `PlayHolds` holds the session (§1.1). Its library records go under its own `ItemKey`, whose `libraryKey` is that account's library, as today.
4. **The next episode** of an episode from another account's series page reads `origin.seriesId` (or `seriesId`) through `AccountCatalogues.of(…)` of that account (§3.9).

### 13. One card per film and per series (OD-24, OD-25, OD-26)
**Decision: under "All accounts", an entry of Movies or Series shows every account's films, each once, joined on the device.** The design, the measures and the rejected ways: `packages/core/src/app/sources/cards/DESIGN.md` (`CORE-20`).
1. **What is one card:** copies of the same kind, the same title and the same known year, whatever the account, the language, the version or the quality; the copies of one account too. The title is the clean one that the lists show (US-29), read by §2.2's words: two copies shown alike are one card. One stream is on one card, whoever gives it: two accounts on one server have the same. Without a year on either side, copies join only across accounts, in the same language, and only from an account that has a single one by that title in that language. A year on one side only, another year, a film and a series: two cards. The same rule for the grids, the search and Home.
2. **It is wider than `exact`** (§2.3), because a person chooses. Automatic switching (§3.3) still takes `exact` copies only, so never another language.
3. **Where:** each account's one category through the byte guard, one list after another, the account in use's first; its films show without waiting for the others. No Data API change, and nothing for the companion, which doesn't learn which accounts belong together.
4. **The bound** that replaces "one category of one account" (US-69 AC7): one entry at a time, of Movies or of Series, at most 10,000 copies on a TV and an iPhone and 20,000 elsewhere, all accounts together. An account that doesn't fit, whose list is over the byte guard, or that fails, isn't joined: §11.2's switch then shows, and leads to its own grid.
5. **Nothing moves** under the focus or a finger: a card keeps its place and its picture; what comes later is added after it, and in a sorted grid what belongs above waits until the grid is left or back at its top.
6. **What a card opens:** among the copies that can be played now, the one begun last; else one in the household's first language; else the account in use's, whatever its language; else one in the next languages, in their order (OD-25 item 2); of one account's in one language, the one whose name says 4K, UHD or 2160p, then the provider's order (OD-26; HEVC, H.265, HDR and 8K count neither way). It is a try: when that copy doesn't start, or a rule for its codecs says that this device can't play it, the same account's next one follows (§3.9). The others are in **Sources** (05 §4.11.7), the one list of the page and of the player, which has them at once; an account that has no copy on the card is looked in as before (§3.7), one that joined the entry too.
7. **The library keeps one record per copy** (§10.5). Records are read by title, and a copy of the card has its own when a person chose it in Sources or when it followed one of its own account that didn't start (§3.9), so the newest record says which copy was begun last; an episode's by its series' title and year, its season and its number, which its record says from `CORE-20`'s first pull request on (an older one joins only when one series of its title is known); Up next by series, from its newest episode. A star, and the minute a film is left at, are also written to one copy in each other library that has the title when its year is known, so an account that goes away takes nothing with it (OD-25 item 3). An account added later gets them too: when a card is opened, starred or played, its title is looked for in the library of every saved account, one that has ended included. No new store, no migration.
8. **A series' page shows one account's seasons.** A place passes to another account by season and number, only while both lists number that season alike; when the account that the series plays from has no next episode, another account's is offered with its name, never started (OD-25 item 5). By the same rule an episode that doesn't start goes on in the same account's next series on the card (§3.9).
9. **One saved account, or one chosen:** nothing of this. **Under "All accounts" with one account taking part, the others ended** (§9.7; a trial's usual life): the lists, the rows and the pages are that account's as today, but a title opened, starred, played or removed there still reads the ended accounts' libraries (item 7), or OD-25 item 3 would be lost in the case it was written for. `AccountsView.together` is false in both cases: the view and the number of saved accounts tell them apart.

## Consequences
- **Positive:**
  - When one account fails, the household gets the same channel or film from another with one tap, or none, and always sees which account plays.
  - No contract change beyond two optional fields; the worker, the cache and the byte guard work as they are.
  - The library stays where it was: favourites and progress keep their keys, Resume and Continue watching keep working after a switch.
  - Every match says how sure it is, and automatic switching never acts on a guess.
  - "All accounts" (OD-15) shows every account's Live TV, Home rows and film and series categories without a second runtime or a full list: the same sessions, one category of one account at a time, the library where it was.
  - One saved account, or one account chosen, is exactly the app before this ADR.
- **Negative:**
  - Exact names miss some copies (`Sports` against `Sport`, a film in categories of other names, until its account has an index: `CORE-21`). The finder says "not found", or "not looked at entirely", rather than scanning: non-negotiable 5 wins. The rules can be tuned as data; the companion's indexes and the link map do better (§5).
  - More credentials in the worker's memory at once (up to 5 accounts), and more calls to other providers when Live TV is grouped.
  - Grouped Live TV merges lists on the main thread; UNVERIFIED on the TVs, which come last (OD-14).
  - A category hidden on two hosts is shown again in each host's review list.
  - Under "All accounts", Movies and Series still show one account's grid at a time, and Home may show one film twice when two hosts have it (§10.2, §11), until `US-71` (§13). After it, films that two providers name or date differently still show twice; a wrong join is possible when two films have the same title and the same year.
  - A joined entry costs one list per account instead of one, and up to about 12 MB on a TV (§13.4, measured on a slowed laptop, UNVERIFIED on the TVs).
  - The account in use matters less to the household under "All accounts" but still decides orders; changing it without leaving "All accounts" is the Accounts manager's Use this account (§9.3).
  - Home reads every taking-part library and warms every account's live categories: more IndexedDB reads and provider calls at start-up. UNVERIFIED on the TVs.
- **Follow-up:** the owner's device test on the Fold 4 with two accounts (what was found, what wasn't); the default of `playback.otherSources` once heartbeats exist; a worker-side lookup if a TV is slow.

## Alternatives considered
- **Switching the account in use when a stream fails** (`SessionService.activate`): rejected. The header, the lists and the library would change under the person, it takes about 2 s, and it closes the session the person browses.
- **A second data runtime per account:** rejected. Memory on the TVs, and the runtime already keeps sessions per account.
- **A lookup-only Data API (`openLookup`) or a scheduler per account:** not needed (§1.2). A worker-side match is kept for later if the TVs need it.
- **Keying lookups by `sourceKey`:** rejected. Two subscriptions on one host share it.
- **Fuzzy matching** (edit distance, word overlap): rejected for now. A wrong channel playing by itself is worse than "not found"; OD-14 asks for matching by normalised name.
- **Scanning more of the other account's categories:** rejected (non-negotiable 5).
- **Automatic by default:** rejected for v0.1 (§3.1); revisited with heartbeats.
- **Saving a copy's progress under its own `ItemKey`:** rejected. Continue watching on the account in use would lose the film.
- **Grouping in the worker:** it would need a Data API call across sessions; for live lists the merge is small.
- **Grouped Live TV off by default:** rejected. The owner asked for it and its cost is bounded.
- **The view apart from the account in use** (a "Show" control beside the account chip, or the view in Settings): rejected (§9.2). Two controls for one question; choosing one account is already "use this account" in US-07.
- **"All accounts" as a separate Home only** (the other sections per account): rejected. OD-15 makes "All accounts" the default view of Live TV, Home, Movies and Series.
- **A per-account "take part" switch:** not offered (OD-15 item 3); choosing one account is how to see one alone.
- **Movies and Series under "All accounts":** the account in use only, stacked sections per account, and one card per title were weighed and rejected (§11.6); the last came back with OD-24 (§13).
- **One card per title, by the companion or in the data worker; one shared library record per title; French and English as two cards:** rejected (§13; the design's §2, §3 and §8).

## Open questions for the owner
Asked in the design PR (#16); the owner answered on 2026-12-20 in OD-15.
1. ~~**Every saved account takes part** in other sources and grouped Live TV (§1.5). Is there an account you would rather keep out?~~ **Answered (OD-15 item 3):** every saved account takes part except the expired or disabled ones; no per-account switch; choosing one account is how to see one alone (§1.5, §9).
2. **"Ask me" is the default** when a stream fails (§3.1). Would you rather have "Switch automatically" from the start, knowing it may take a connection another screen uses? **Not answered yet (OD-15 item 4):** "Ask me" holds until the owner says otherwise. "Do nothing" stays as the third choice (no objection was raised).
3. ~~**Favourites and Continue watching from every account on Home**: bring them forward?~~ **Answered (OD-15 item 1, the orchestrator's reading; the owner may correct it):** yes, with grouping by default, in round 14 (§10).
4. ~~**Grouped Live TV is on by default** with two or more accounts (§4.1). Keep it on?~~ **Answered (OD-15 item 1):** on by default; the setting stays (§4.1). OD-15 adds the chooser (§9).
5. **"'All accounts' comes back with one tap"** (OD-15 item 2). §9.5 reads it as one tap, or one OK, in the chooser's open list: with one account chosen, All accounts is 2 taps on touch (the chip, then the first row) and 4 presses on TV (Up, Up, OK, OK; the list opens focused on All accounts). Is that what you meant? If you want a single tap from any screen, a "Show all accounts" control would sit next to the chip while one account is chosen; it isn't designed here and would cost room in the phone's header. **Open (asked by `DOC-0020`).**

## Amendments
| Date | Change | Reference |
|---|---|---|
| 2026-12-19 | New ADR, Proposed, with the design PR `ADR-0020-SOURCES`. Revised in its review (PLT, round 1): `PlayOrigin` carries the origin's series and tags; `PlayHolds` owns the `play` holds; the policy's state carries the run's failure; the controller's `refuse` hook for an out account; now/next and the history across accounts. | OD-14 item 4, OD-11 item 2 |
| 2026-12-20 | Revised in its review (PLT, round 2): `PROVIDER_DOWN` stays a trigger but marks no account out (a stream's own 5xx gives it without the account check); previous channel keeps the previous context whole, a copy's with its origin, and the history compares the chosen item's account and key; a live copy's banner reads now/next from its account; "the active one" during a switch. | OD-14 item 4, OD-10 |
| 2026-12-20 | **Accepted**, and amended for OD-15 by `DOC-0020` (PR #24): §9 the account chooser and the "All accounts" view (the header's chip, the account in use, kept per device, each screen, one account as today); §10 Home across accounts; §11 Movies and Series before the companion (one rail across the accounts, one account's grid at a time); §12 another account's catalogue on a screen (`AccountCatalogues`, routes with `acc`). §1.2, §1.5, §3.1, §3.7, §3.9–§3.11, §4.1, §4.4, §5, §7, the consequences, the alternatives and the open questions follow; open question 5 asks the owner how to read OD-15 item 2's "one tap". §8 splits round 13 (other sources) from round 14 (grouped Live TV, the chooser, Home and Movies across accounts) and adds round 14's items with sizes. | OD-15, OD-14 item 4 |
| 2026-12-22 | Amended by `DOC-R15` with what `CORE-11c` (#58) and `CORE-19f` (#56) built and their reviews found. §10.2: Up next takes every series with a record, one whose last episode is watched included; the text named only the series with an episode in progress. §10.8: each library is read whole, not 20 records per row. §11.2: the source switch shows from two **sources** on, not two accounts; a chosen source stays chosen when the account in use changes under "All accounts". No decision is reversed. | US-34 AC2, US-69 AC3; #56, #58 |
| 2026-12-22 | Completed by `US-69b` part 2 with what Home does. §10.6: the other accounts' live categories are read once the rows are drawn, three accounts at a time at most. §12.1: a page of another account's server shows that server's content-language choices too (the player's next film comes from its category list). No decision is reversed. | US-69 AC3, AC8; US-63 AC8 |
| 2026-12-23 | **Search covers every account from its first day** (§5, §9.4, §9.6), not the account in use until the companion's step 3 (OD-23 item 1). Its rules are §2.3's and §4.6's, with two of its own: a film or a series groups across accounts only, never two copies of one account; and a card opens the copy that matches the text best, then the account in use's. | `CORE-16`; `packages/core/src/app/search/DESIGN.md` §5, §6; AM-35 |
| 2026-12-23 | **One card per film and per series across the accounts** (new §13), joined on the device within a bound, where the ADR kept it for the companion's step 3 and one account's grid at a time (§3.7, §3.9, §5, §10.2, §11, §11.6, the consequences and the alternatives follow). A copy named 4K is tried first, and the same account's next one follows when it doesn't start (§3.3, §3.4, §3.9). Drafted by the TL with BE-2; accepted when the design PR of `CORE-20` is approved. | OD-24, OD-25, OD-26; `CORE-20`; AM-38 |
| 2026-12-24 | §10.3: an adult title stays hidden wherever its record goes. A film that one account marks adult and another doesn't came back on Home from the other one's record, once adult categories were hidden again. Decided by the orchestrator; no screen shows these rows yet (`US-71` b). | `CHORE-CARDS-17`; the review of #124; US-49 AC1 |
| 2026-12-24 | §3.3 item 2: Switch automatically doesn't start a film's or an episode's copy again once it failed, until the person leaves the player. Two copies that both stop could follow each other without end. Decided by the orchestrator; not for channels. | `CHORE-CARDS-18`; the reviews of #127 and #134 |
| 2026-12-24 | §3.3 item 2: `ACCOUNT_BUSY` says nothing about the copy, so it isn't such a failure; the account's 5 min (item 1) say when its copy may start by itself again. Decided by the orchestrator. | `CHORE-CARDS-19`; the review of #143 |
| 2026-12-25 | §2.1: the key also holds the countries and languages that the tags don't say. Two categories of the same words in two languages that Salon doesn't show became one, and two countries of one language did too. Accepted by the TL. | AM-48; `CORE-18c` |
| 2026-12-25 | §2.4: a film, a series or an episode is looked for by its title in the account's index on the home server, before the categories of the same key; an account without an index that is up to date is "not looked at entirely" instead of "not found". §2.5: what the memory keeps of it. §3.3 item 1: another provider's server is tried before the one that has just failed, and an account that didn't answer isn't asked again for 5 min. §2.3: what the index gives is `exact` only when both give the year and name the same language, or a category has the same key. "Never a full list" doesn't change. Drafted by BE-2; accepted by the tech lead. | `CORE-21`; the owner's test of 2026-12-24; the review of #151; AM-51 |
| 2026-12-25 | §2.4 item 4bis (new): the indexes first, then three servers side by side, one account at a time on each, every request once and with 6 s to begin to be answered; one look for an item, whoever asks, and nothing asked beside a start; an account that keeps others waiting is left after 1.5 s and asked again at the end, once in a failure; a copy counts once its account has answered lately. §2.5: the 5 min count from the end of a lookup. §3.3 item 1: a copy starts 2 s after the first sure one, by server, 4K, then saved order. §3.4: offers show as they are found, and nothing on the panel moves. §6: `LoadOpts.answerWithinMs`. §2.3: without a category of the same key, a copy that says a second language, or `other`, that the other doesn't say isn't sure: an Arabic film and an English one with Arabic subtitles, in a list `EN-AR` (`CORE-18c` reads both tags). The bound on what is read (item 4) doesn't change. Drafted by BE-2; accepted when the pull request of `CORE-21b` is approved. | `CORE-21b`; the owner's test of 2026-12-24; the review of #151; AM-55 |
| 2026-12-25 | §2.4 item 4bis: an account isn't called silent any more because two others of its server are. Each that is asked has its whole turn; those on a server that let one go by without an answer have theirs last. A silent account may be asked 5 times in a failure under Ask me, not 4. Drafted by BE-2 on the TL's request; accepted when the pull request of `CORE-21d` is approved. | `CORE-21d`; the third review of #168; AM-61 |
| 2026-12-25 | §10.3: the mark is stored with each record of an adult title, and kept when the record is saved again. A title came back on Home once the account that marked it was removed, because its library isn't read any more. A provider that takes its mark back doesn't show the title again: its star or its place has to be removed first. Asked for by the orchestrator. | `CHORE-CARDS-20`; US-49 AC1; AM-63 |
